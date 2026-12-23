import { Router } from 'express';
import { eq } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { userModel } from '../models/index.js';
import { validate } from '../middleware/validate.js';
import { authenticate, authorize } from '../middleware/auth.js';
import { z } from 'zod';
import config from '../config/index.js';
import { validatePassword } from '../utils/password.js';
import { sendVerificationEmail } from '../services/email.js';
import * as schema from '../models/schema.js';
import {
  authRateLimiter,
  sellerRegistrationRateLimiter,
} from '../middleware/rateLimiter.js';

const router = Router();

const loginSchema = z.object({
  email: z.string().trim().email().max(255).transform((email) => email.toLowerCase()),
  password: z.string().min(1).max(128),
});

const registrationSchema = z.object({
  email: z.string().trim().email().max(255).transform((email) => email.toLowerCase()),
  password: z.string().min(12).max(128).superRefine((password, ctx) => {
    if (Buffer.byteLength(password, 'utf8') > 72) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Password must not exceed 72 UTF-8 bytes.' });
  }),
  fullName: z.string().trim().min(1).max(255),
});

const enforcePasswordPolicy = (schema) => schema.superRefine(async (data, ctx) => {
  const result = await validatePassword(data.password);
  if (!result.valid) {
    result.errors.forEach((error) => {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: error,
        path: ['password'],
      });
    });
  }
});

const registerSchema = enforcePasswordPolicy(registrationSchema.extend({
  role: z.enum(['staff', 'viewer', 'moderator']).optional(),
}));
const sellerRegisterSchema = enforcePasswordPolicy(registrationSchema);
const verificationResendCooldownMs = 5 * 60 * 1000;

const sendVerificationFor = async (user) => {
  if (user.emailVerificationLastSentAt
    && Date.now() - new Date(user.emailVerificationLastSentAt).getTime() < verificationResendCooldownMs) return;
  const token = crypto.randomBytes(32).toString('hex');
  const sentAt = new Date();
  await userModel.update(user.id, {
    emailVerificationTokenHash: crypto.createHash('sha256').update(token).digest('hex'),
    emailVerificationExpiresAt: new Date(sentAt.getTime() + 24 * 60 * 60 * 1000),
    emailVerificationLastSentAt: sentAt,
  });
  try {
    await sendVerificationEmail({ email: user.email, fullName: user.fullName, token });
  } catch (error) {
    await userModel.update(user.id, {
      emailVerificationTokenHash: null,
      emailVerificationExpiresAt: null,
      emailVerificationLastSentAt: null,
    });
    throw error;
  }
};

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const refreshTokenMatches = (presentedToken, storedHash) => {
  if (!storedHash) return false;
  const presentedHash = Buffer.from(hashToken(presentedToken), 'hex');
  const stored = Buffer.from(storedHash, 'hex');
  return presentedHash.length === stored.length && crypto.timingSafeEqual(presentedHash, stored);
};

const createSession = async (user, expectedRefreshTokenHash) => {
  const accessToken = jwt.sign(
    { id: user.id, email: user.email, role: user.role, fullName: user.fullName },
    config.jwt.secret,
    { expiresIn: config.jwt.expiresIn, issuer: 'otitech-api', audience: 'otitech-app', algorithm: 'HS256' },
  );
  const refreshToken = jwt.sign(
    { id: user.id, type: 'refresh', jti: crypto.randomUUID() },
    config.jwt.refreshSecret,
    { expiresIn: config.jwt.refreshExpiresIn, issuer: 'otitech-api', audience: 'otitech-refresh', algorithm: 'HS256' },
  );
  const saved = await userModel.storeRefreshTokenHash(user.id, hashToken(refreshToken), expectedRefreshTokenHash);
  if (!saved) return null;
  return {
    user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role },
    accessToken,
    refreshToken,
  };
};

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(12).max(128).superRefine((password, ctx) => {
    if (Buffer.byteLength(password, 'utf8') > 72) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Password must not exceed 72 UTF-8 bytes.' });
  }),
}).superRefine(async (data, ctx) => {
  const result = await validatePassword(data.newPassword);
  if (!result.valid) {
    result.errors.forEach((error) => {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: error,
        path: ['newPassword'],
      });
    });
  }
});

router.post('/login', authRateLimiter, validate(loginSchema), async (req, res, next) => {
  try {
    const user = await userModel.findByEmail(req.validatedBody.email);

    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
      });
    }

    const isValid = await bcrypt.compare(req.validatedBody.password, user.passwordHash);

    if (!isValid) {
      return res.status(401).json({
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
      });
    }

    if (!user.emailVerifiedAt) {
      return res.status(403).json({
        success: false,
        error: { code: 'EMAIL_NOT_VERIFIED', message: 'Verify your email address before signing in.' },
      });
    }

    await userModel.update(user.id, { lastLoginAt: new Date() });

    const session = await createSession(user);

    res.json({
      success: true,
      data: {
        ...session,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/register-seller', authRateLimiter, sellerRegistrationRateLimiter, validate(sellerRegisterSchema), async (req, res, next) => {
  try {
    const existing = await userModel.findByEmail(req.validatedBody.email);
    if (!existing) {
      const token = crypto.randomBytes(32).toString('hex');
      const sentAt = new Date();
      const user = await userModel.create({
        email: req.validatedBody.email,
        passwordHash: await bcrypt.hash(req.validatedBody.password, 12),
        fullName: req.validatedBody.fullName,
        role: 'seller',
        isActive: true,
        emailVerifiedAt: null,
        emailVerificationTokenHash: crypto.createHash('sha256').update(token).digest('hex'),
        emailVerificationExpiresAt: new Date(sentAt.getTime() + 24 * 60 * 60 * 1000),
        emailVerificationLastSentAt: sentAt,
      });
      await sendVerificationEmail({ email: user.email, fullName: user.fullName, token });
    } else if (existing.role === 'seller' && existing.isActive && !existing.emailVerifiedAt) {
      await sendVerificationFor(existing);
    }
    res.status(202).json({ success: true, message: 'If the account can be created, a verification link has been sent to that email address.' });
  } catch (err) {
    next(err);
  }
});

const verifyEmailSchema = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/i) });
const refreshSchema = z.object({ refreshToken: z.string().min(1).max(4096) }).strict();
router.post('/verify-email', authRateLimiter, validate(verifyEmailSchema), async (req, res, next) => {
  try {
    const tokenHash = crypto.createHash('sha256').update(req.validatedBody.token).digest('hex');
    const user = await userModel.findOne(eq(schema.users.emailVerificationTokenHash, tokenHash));
    if (!user || !user.emailVerificationExpiresAt || user.emailVerificationExpiresAt < new Date() || !user.isActive) {
      return res.status(400).json({ success: false, error: { code: 'INVALID_VERIFICATION_TOKEN', message: 'This verification link is invalid or has expired. Request a new link and try again.' } });
    }
    await userModel.update(user.id, {
      emailVerifiedAt: new Date(),
      emailVerificationTokenHash: null,
      emailVerificationExpiresAt: null,
      emailVerificationLastSentAt: null,
    });
    res.json({ success: true, message: 'Email address verified. You can now sign in.' });
  } catch (err) {
    next(err);
  }
});

const resendVerificationSchema = z.object({ email: z.string().trim().email().max(255).transform((email) => email.toLowerCase()) });
router.post('/resend-verification', authRateLimiter, validate(resendVerificationSchema), async (req, res, next) => {
  try {
    const user = await userModel.findByEmail(req.validatedBody.email);
    if (user?.isActive && !user.emailVerifiedAt) {
      await sendVerificationFor(user);
    }
    res.status(202).json({ success: true, message: 'If the account needs verification, a new link has been sent.' });
  } catch (err) {
    next(err);
  }
});

router.post('/register', authenticate, authorize('admin'), validate(registerSchema), async (req, res, next) => {
  try {
    const existing = await userModel.findByEmail(req.validatedBody.email);

    if (existing) {
      return res.status(409).json({
        success: false,
        error: { code: 'EMAIL_EXISTS', message: 'Email already registered' },
      });
    }

    const passwordHash = await bcrypt.hash(req.validatedBody.password, 12);

    const user = await userModel.create({
      email: req.validatedBody.email,
      passwordHash,
      fullName: req.validatedBody.fullName,
      role: req.validatedBody.role || 'staff',
      emailVerifiedAt: null,
    });
    await sendVerificationFor(user);
    res.status(202).json({ success: true, message: 'User created. A verification link has been sent to the email address.' });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', authRateLimiter, validate(refreshSchema), async (req, res, next) => {
  try {
    const { refreshToken } = req.validatedBody;

    let decoded;
    try {
      decoded = jwt.verify(refreshToken, config.jwt.refreshSecret, {
        algorithms: ['HS256'], issuer: 'otitech-api', audience: 'otitech-refresh',
      });
    } catch (err) {
      return res.status(401).json({
        success: false,
        error: { code: 'INVALID_TOKEN', message: 'Invalid or expired refresh token' },
      });
    }

    if (decoded.type !== 'refresh') {
      return res.status(401).json({
        success: false,
        error: { code: 'INVALID_TOKEN', message: 'Invalid token type' },
      });
    }

    const user = await userModel.findById(decoded.id);

    if (!user || !user.isActive || !user.emailVerifiedAt || !refreshTokenMatches(refreshToken, user.refreshTokenHash)) {
      return res.status(401).json({
        success: false,
        error: { code: 'INVALID_TOKEN', message: 'Invalid or revoked refresh token' },
      });
    }

    const session = await createSession(user, user.refreshTokenHash);
    if (!session) {
      return res.status(401).json({ success: false, error: { code: 'INVALID_TOKEN', message: 'Refresh token has already been used.' } });
    }

    res.json({
      success: true,
      data: {
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', authenticate, async (req, res, next) => {
  try {
    await userModel.update(req.user.id, { refreshTokenHash: null });
    res.json({ success: true, message: 'Signed out.' });
  } catch (err) {
    next(err);
  }
});

router.post('/change-password', authenticate, validate(changePasswordSchema), async (req, res, next) => {
  try {
    const user = await userModel.findById(req.user.id);

    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        error: { code: 'USER_NOT_FOUND', message: 'User not found or inactive' },
      });
    }

    const isValid = await bcrypt.compare(req.validatedBody.currentPassword, user.passwordHash);
    if (!isValid) {
      return res.status(401).json({
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Current password is incorrect' },
      });
    }

    const newPasswordHash = await bcrypt.hash(req.validatedBody.newPassword, 12);
    await userModel.update(user.id, { passwordHash: newPasswordHash, refreshTokenHash: null });

    res.json({ success: true, message: 'Password changed successfully' });
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticate, async (req, res) => {
  // req.user is already populated by authenticate middleware
  res.json({
    success: true,
    data: {
      id: req.user.id,
      email: req.user.email,
      fullName: req.user.fullName,
      role: req.user.role,
    },
  });
});

export const authRoutes = router;
