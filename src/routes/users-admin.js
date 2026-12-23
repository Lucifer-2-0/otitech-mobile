import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { userModel } from '../models/index.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { eq, desc, and, or, sql, count } from 'drizzle-orm';
import * as schema from '../models/schema.js';
import { getDb } from '../config/database.js';
import { validatePassword } from '../utils/password.js';
import { z } from 'zod';
import { validate, validateParams, validateQuery } from '../middleware/validate.js';
import crypto from 'node:crypto';
import { sendVerificationEmail } from '../services/email.js';

const router = Router();

const db = getDb();
const containsInsensitive = (column, value) => sql`lower(${column}) like lower(${`%${value}%`})`;
const allowedRoles = ['admin', 'staff', 'viewer', 'moderator', 'seller'];
const safeUser = ({ passwordHash, emailVerificationTokenHash, emailVerificationExpiresAt, refreshTokenHash, ...user }) => user;
const userIdSchema = z.object({ id: z.coerce.number().int().positive() });
const createUserSchema = z.object({
  email: z.string().trim().email().max(255).transform((email) => email.toLowerCase()),
  password: z.string().min(12).max(128).superRefine((password, ctx) => {
    if (Buffer.byteLength(password, 'utf8') > 72) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Password must not exceed 72 UTF-8 bytes.' });
  }),
  fullName: z.string().trim().min(1).max(255),
  role: z.enum(allowedRoles).default('staff'),
  isActive: z.boolean().default(true),
}).strict();
const updateUserSchema = z.object({
  email: z.string().trim().email().max(255).transform((email) => email.toLowerCase()).optional(),
  fullName: z.string().trim().min(1).max(255).optional(),
  role: z.enum(allowedRoles).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(12).max(128).superRefine((password, ctx) => {
    if (Buffer.byteLength(password, 'utf8') > 72) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Password must not exceed 72 UTF-8 bytes.' });
  }).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one field to update.');
const userListQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(50).default(20),
  search: z.string().trim().max(120).optional(),
  role: z.enum(allowedRoles).optional(),
  isActive: z.enum(['true', 'false']).optional(),
});

router.get('/', authenticate, authorize('admin'), validateQuery(userListQuerySchema), async (req, res, next) => {
  try {
    const { page, limit, search = '', role, isActive: activeFilter } = req.validatedQuery;
    const isActive = activeFilter !== undefined ? activeFilter === 'true' : undefined;

    const offset = (page - 1) * limit;

    const conditions = [];
    if (search) {
      conditions.push(or(containsInsensitive(schema.users.email, search), containsInsensitive(schema.users.fullName, search)));
    }
    if (role) conditions.push(eq(schema.users.role, role));
    if (isActive !== undefined) conditions.push(eq(schema.users.isActive, isActive));

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [users, totalResult] = await Promise.all([
      db.select({
        id: schema.users.id,
        email: schema.users.email,
        fullName: schema.users.fullName,
        role: schema.users.role,
        isActive: schema.users.isActive,
        lastLoginAt: schema.users.lastLoginAt,
        createdAt: schema.users.createdAt,
        updatedAt: schema.users.updatedAt,
      }).from(schema.users).where(whereClause).orderBy(desc(schema.users.createdAt)).limit(limit).offset(offset),
      db.select({ count: count() }).from(schema.users).where(whereClause),
    ]);

    const total = Number(totalResult[0]?.count || 0);

    res.json({
      success: true,
      data: users,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', authenticate, authorize('admin'), validate(createUserSchema), async (req, res, next) => {
  try {
    const { email, password, fullName, role, isActive } = req.validatedBody;
    const passwordPolicy = await validatePassword(password);
    if (!passwordPolicy.valid) throw AppError.badRequest(passwordPolicy.errors.join(' '));

    const existing = await userModel.findByEmail(email.toLowerCase());
    if (existing) {
      throw AppError.conflict('Email already registered');
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const token = crypto.randomBytes(32).toString('hex');
    const sentAt = new Date();
    const user = await userModel.create({
      email: email.toLowerCase(),
      passwordHash,
      fullName,
      role,
      isActive,
      emailVerifiedAt: null,
      emailVerificationTokenHash: crypto.createHash('sha256').update(token).digest('hex'),
      emailVerificationExpiresAt: new Date(sentAt.getTime() + 24 * 60 * 60 * 1000),
      emailVerificationLastSentAt: sentAt,
    });
    try {
      await sendVerificationEmail({ email: user.email, fullName: user.fullName, token });
    } catch (error) {
      await userModel.delete(user.id);
      throw error;
    }
    res.status(201).json({ success: true, data: safeUser(user) });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', authenticate, authorize('admin'), validateParams(userIdSchema), validate(updateUserSchema), async (req, res, next) => {
  try {
    const updates = { ...req.validatedBody };
    const allowedFields = new Set(['email', 'fullName', 'role', 'isActive', 'password']);
    if (Object.keys(updates).some((field) => !allowedFields.has(field))) {
      throw AppError.badRequest('Unsupported user update field');
    }
    if (updates.email) updates.email = updates.email.toLowerCase();
    if (updates.role && !allowedRoles.includes(updates.role)) {
      throw AppError.badRequest(`Role must be one of: ${allowedRoles.join(', ')}`);
    }
    if (updates.isActive !== undefined && typeof updates.isActive !== 'boolean') {
      throw AppError.badRequest('Active status must be a boolean');
    }
    if (updates.password) {
      const passwordPolicy = await validatePassword(updates.password);
      if (!passwordPolicy.valid) throw AppError.badRequest(passwordPolicy.errors.join(' '));
      updates.passwordHash = await bcrypt.hash(updates.password, 12);
      delete updates.password;
    }

    if (req.validatedParams.id === req.user.id && (updates.isActive === false || (updates.role && updates.role !== 'admin'))) {
      throw AppError.badRequest('You cannot disable or demote your own account.');
    }
    let verificationToken;
    if (updates.email) {
      verificationToken = crypto.randomBytes(32).toString('hex');
      updates.emailVerifiedAt = null;
      updates.emailVerificationTokenHash = crypto.createHash('sha256').update(verificationToken).digest('hex');
      updates.emailVerificationExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      updates.emailVerificationLastSentAt = new Date();
    }
    if (updates.password || updates.email || updates.isActive === false) updates.refreshTokenHash = null;
    const user = await userModel.update(req.validatedParams.id, updates);
    if (!user) throw AppError.notFound('User not found');
    if (verificationToken) {
      try {
        await sendVerificationEmail({ email: user.email, fullName: user.fullName, token: verificationToken });
      } catch (error) {
        await userModel.update(user.id, {
          emailVerificationTokenHash: null,
          emailVerificationExpiresAt: null,
          emailVerificationLastSentAt: null,
        });
        throw error;
      }
    }

    res.json({ success: true, data: safeUser(user) });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', authenticate, authorize('admin'), validateParams(userIdSchema), async (req, res, next) => {
  try {
    if (req.validatedParams.id === req.user.id) throw AppError.badRequest('You cannot delete your own account.');
    await userModel.delete(req.validatedParams.id);
    res.json({ success: true, message: 'User deleted' });
  } catch (err) {
    next(err);
  }
});

export const usersAdminRoutes = router;
