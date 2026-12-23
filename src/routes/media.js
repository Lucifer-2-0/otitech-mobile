import express, { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';
import { validate, validateParams } from '../middleware/validate.js';
import { z } from 'zod';
import { deleteStoredImage, isManagedImageUrl, isManagedStorageConfigured, uploadStoredImage } from '../services/storage.js';
import { AppError } from '../middleware/errorHandler.js';
import * as schema from '../models/schema.js';
import { getDb, isMysql } from '../config/database.js';
import { eq, and, ne } from 'drizzle-orm';
import sharp from 'sharp';
import crypto from 'node:crypto';
import { mediaUploadRateLimiter } from '../middleware/rateLimiter.js';

const router = Router();

const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
const extensionByType = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' };
const uploadParamsSchema = z.object({
  prefix: z.enum(['properties', 'projects']),
  parentId: z.coerce.number().int().positive(),
});

const hasValidImageSignature = (buffer, contentType) => {
  if (contentType === 'image/jpeg') return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (contentType === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (contentType === 'image/webp') return buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  if (contentType === 'image/avif') return buffer.toString('ascii', 4, 8) === 'ftyp'
    && /avif|avis/.test(buffer.toString('ascii', 8, Math.min(buffer.length, 32)));
  return false;
};

const imageMetadataSchema = z.object({
  url: z.string().url().max(500).refine(isManagedImageUrl, 'Image must come from configured OTI-TECH storage.'),
  altText: z.string().trim().max(255).optional().nullable(),
  isCover: z.boolean().optional().default(false),
});

router.post('/uploads/:prefix/:parentId', authenticate, authorize('admin', 'staff', 'seller'), mediaUploadRateLimiter,
  validateParams(uploadParamsSchema), (req, res, next) => express.raw({ type: [...imageTypes], limit: '5mb' })(req, res, next), async (req, res, next) => {
  try {
    const { prefix, parentId } = req.validatedParams;
    if (req.user.role === 'seller' && prefix !== 'properties') {
      throw AppError.forbidden('Seller accounts can only upload property images.');
    }
    if (!isManagedStorageConfigured()) throw AppError.internal('Image storage is not configured.');
    const contentType = req.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (!imageTypes.has(contentType) || !Buffer.isBuffer(req.body) || !req.body.length || !hasValidImageSignature(req.body, contentType)) {
      throw AppError.badRequest('Upload a valid JPG, PNG, WebP, or AVIF image.');
    }
    const parentTable = prefix === 'properties' ? schema.properties : schema.projects;
    const db = getDb();
    const parentRows = prefix === 'properties'
      ? await db.select({ id: schema.properties.id, sellerId: schema.properties.sellerId,
        isPublished: schema.properties.isPublished, reviewStatus: schema.properties.reviewStatus })
        .from(schema.properties).where(eq(schema.properties.id, parentId)).limit(1)
      : await db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.id, parentId)).limit(1);
    const [parent] = parentRows;
    if (!parent) throw AppError.notFound(`${prefix === 'properties' ? 'Property' : 'Project'} not found`);
    if (req.user.role === 'seller') {
      if (parent.sellerId !== req.user.id) throw AppError.notFound('Property not found');
      if (parent.reviewStatus === 'approved' && parent.isPublished) throw AppError.conflict('Contact OTI-TECH to change images on a published listing.');
    }

    const normalized = await sharp(req.body, { limitInputPixels: 25_000_000 })
      .rotate().resize({ width: 3000, height: 3000, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 }).toBuffer();
    const key = `${prefix}/${parentId}/${crypto.randomUUID()}.webp`;
    const url = await uploadStoredImage({ key, body: normalized, contentType: 'image/webp' });
    res.status(201).json({ success: true, data: { url } });
  } catch (err) {
    next(err);
  }
});

router.get('/storage/status', authenticate, authorize('admin', 'staff', 'viewer', 'seller'), async (req, res, next) => {
  try {
    res.json({
      success: true,
      data: {
        provider: process.env.STORAGE_PROVIDER || 'local',
        configured: isManagedStorageConfigured(),
      },
    });
  } catch (err) {
    next(err);
  }
});

// Backward compatibility functions for properties.js and projects.js
export const findStoredImages = async (kind, id) => {
  const table = kind === 'property' ? schema.propertyImages : schema.projectImages;
  const idField = kind === 'property' ? schema.propertyImages.propertyId : schema.projectImages.projectId;
  
  const db = getDb();
  const imageQuery = kind === 'property' ? db.query.propertyImages : db.query.projectImages;
  return imageQuery.findMany({
    where: eq(idField, id),
    orderBy: (t, { asc }) => [asc(t.sortOrder)],
  });
};

export const removeStoredImages = async (kind, id, imageId) => {
  const table = kind === 'property' ? schema.propertyImages : schema.projectImages;
  const idField = kind === 'property' ? schema.propertyImages.id : schema.projectImages.id;
  const fkField = kind === 'property' ? schema.propertyImages.propertyId : schema.projectImages.projectId;
  
  const db = getDb();
  const imageQuery = kind === 'property' ? db.query.propertyImages : db.query.projectImages;
  
  // Get the image to check ownership
  const image = await imageQuery.findFirst({
    where: and(eq(idField, imageId), eq(fkField, id)),
  });
  
  if (!image) {
    throw AppError.notFound('Image not found');
  }
  
  // If deleting cover image, we might want to set another as cover
  if (image.isCover || image.is_cover) {
    const otherImages = await imageQuery.findMany({
      where: and(eq(fkField, id), ne(idField, imageId)),
    });
    
    if (otherImages.length > 0) {
      // This would need to be handled by the caller
      throw AppError.badRequest('Cannot delete cover image directly. Set another image as cover first.');
    }
  }
  
  await deleteStoredImage(image.url);
  await db.delete(table).where(and(eq(idField, imageId), eq(fkField, id)));
  
  return { success: true };
};

export const createImageRoutes = (kind) => {
  const imageRouter = Router({ mergeParams: true });

  const assertSellerOwnsProperty = async (req, forWrite = false) => {
    if (req.user.role !== 'seller') return;
    if (kind !== 'property') throw AppError.forbidden('Seller accounts can only manage their own property images.');
    const [property] = await getDb().select({
      sellerId: schema.properties.sellerId,
      isPublished: schema.properties.isPublished,
      reviewStatus: schema.properties.reviewStatus,
    })
      .from(schema.properties).where(eq(schema.properties.id, Number(req.params.id))).limit(1);
    if (!property || property.sellerId !== req.user.id) throw AppError.notFound('Property not found');
    if (forWrite && property.reviewStatus === 'approved' && property.isPublished) {
      throw AppError.conflict('Contact OTI-TECH to change images on a published listing.');
    }
  };
  
  // GET images for a record
  const imageParamsSchema = z.object({ id: z.coerce.number().int().positive() });
  const imageIdParamsSchema = imageParamsSchema.extend({ imageId: z.coerce.number().int().positive() });
  const updateImageSchema = z.object({
    altText: z.string().trim().max(255).nullable().optional(),
    sortOrder: z.coerce.number().int().min(0).max(10000).optional(),
    isCover: z.boolean().optional(),
  }).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one image field to update.');

  imageRouter.get('/', authenticate, authorize('admin', 'staff', 'viewer', 'seller'), validateParams(imageParamsSchema), async (req, res, next) => {
    try {
      await assertSellerOwnsProperty(req);
      const images = await findStoredImages(kind, req.validatedParams.id);
      res.json({ success: true, data: images });
    } catch (err) {
      next(err);
    }
  });
  
  // POST upload image
  imageRouter.post('/', authenticate, authorize('admin', 'staff', 'seller'), validateParams(z.object({ id: z.coerce.number().int().positive() })), validate(imageMetadataSchema), async (req, res, next) => {
    try {
      await assertSellerOwnsProperty(req, true);
      const db = getDb();
      const parentId = req.validatedParams.id;
      const storagePrefix = kind === 'property' ? 'properties' : 'projects';
      if (!isManagedImageUrl(req.validatedBody.url, { prefix: storagePrefix, parentId })) {
        throw AppError.badRequest('Image URL does not belong to this listing.');
      }
      const table = kind === 'property' ? schema.propertyImages : schema.projectImages;
      const fkField = kind === 'property' ? schema.propertyImages.propertyId : schema.projectImages.projectId;
      const parentTable = kind === 'property' ? schema.properties : schema.projects;
      const [parent] = await db.select({ id: parentTable.id }).from(parentTable)
        .where(eq(parentTable.id, parentId)).limit(1);
      if (!parent) throw AppError.notFound(`${kind === 'property' ? 'Property' : 'Project'} not found`);

      const existingImages = await db.select({ sortOrder: table.sortOrder }).from(table).where(eq(fkField, parentId));
      const sortOrder = existingImages.reduce((highest, image) => Math.max(highest, image.sortOrder), -1) + 1;
      const isCover = req.validatedBody.isCover || existingImages.length === 0;

      const image = await db.transaction(async (tx) => {
        if (isCover) await tx.update(table).set({ isCover: false }).where(eq(fkField, parentId));
        const values = kind === 'property'
          ? { propertyId: parentId, ...req.validatedBody, sortOrder, isCover }
          : { projectId: parentId, ...req.validatedBody, sortOrder, isCover };
        if (isMysql()) {
          const insertResult = await tx.insert(table).values(values);
          const [created] = await tx.select().from(table)
            .where(eq(table.id, Number(insertResult[0].insertId))).limit(1);
          return created;
        }
        const [created] = await tx.insert(table).values(values).returning();
        return created;
      });

      res.status(201).json({ success: true, data: image, message: 'Image uploaded.' });
    } catch (err) {
      next(err);
    }
  });
  
  // PATCH update image (alt text, order, cover)
  imageRouter.patch('/:imageId', authenticate, authorize('admin', 'staff', 'seller'), validateParams(imageIdParamsSchema), validate(updateImageSchema), async (req, res, next) => {
    try {
      await assertSellerOwnsProperty(req, true);
      const { altText, sortOrder, isCover } = req.validatedBody;
      const { id: parentId, imageId } = req.validatedParams;
      const table = kind === 'property' ? schema.propertyImages : schema.projectImages;
      const idField = kind === 'property' ? schema.propertyImages.id : schema.projectImages.id;
      const fkField = kind === 'property' ? schema.propertyImages.propertyId : schema.projectImages.projectId;
      
      const db = getDb();
      const imageQuery = kind === 'property' ? db.query.propertyImages : db.query.projectImages;
      
      // Verify ownership
      const image = await imageQuery.findFirst({
        where: and(eq(table.id, imageId), eq(fkField, parentId)),
      });
      
      if (!image) {
        throw AppError.notFound('Image not found');
      }
      
      // If setting as cover, unset current cover
      if (isCover) {
        await db.update(table)
          .set({ isCover: false })
          .where(and(eq(fkField, parentId), eq(table.isCover || table.is_cover, true)));
      }
      
      const updates = {};
      if (altText !== undefined) updates.altText = altText;
      if (sortOrder !== undefined) updates.sortOrder = sortOrder;
      if (isCover !== undefined) updates.isCover = isCover;
      
      let updated;
      if (isMysql()) {
        await db.update(table).set(updates).where(and(eq(table.id, imageId), eq(fkField, parentId)));
        [updated] = await db.select().from(table)
          .where(and(eq(table.id, imageId), eq(fkField, parentId))).limit(1);
      } else {
        [updated] = await db.update(table)
          .set(updates)
          .where(and(eq(table.id, imageId), eq(fkField, parentId)))
          .returning();
      }
      
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  });
  
  // DELETE image
  imageRouter.delete('/:imageId', authenticate, authorize('admin', 'staff', 'seller'), validateParams(imageIdParamsSchema), async (req, res, next) => {
    try {
      await assertSellerOwnsProperty(req, true);
      await removeStoredImages(kind, req.validatedParams.id, req.validatedParams.imageId);
      res.json({ success: true, message: 'Image removed' });
    } catch (err) {
      next(err);
    }
  });
  
  return imageRouter;
};

export const mediaRoutes = router;
