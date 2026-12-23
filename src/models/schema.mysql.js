import { mysqlTable, int, varchar, text, boolean, datetime, decimal, mysqlEnum, json, uniqueIndex, index } from 'drizzle-orm/mysql-core';
import { relations } from 'drizzle-orm';
import { sql } from 'drizzle-orm';

export const userRoleEnum = mysqlEnum('role', ['admin', 'staff', 'viewer', 'moderator', 'seller']);
export const propertyReviewStatusEnum = mysqlEnum('review_status', ['not_submitted', 'pending', 'approved', 'rejected']);
export const propertyTypeEnum = mysqlEnum('type', ['land', 'house', 'apartment', 'commercial']);
export const propertyPurposeEnum = mysqlEnum('purpose', ['sale', 'rent']);
export const propertyStatusEnum = mysqlEnum('status', ['available', 'under_offer', 'sold', 'let']);
export const projectCategoryEnum = mysqlEnum('category', ['residential', 'commercial', 'mixed_use', 'renovation']);
export const projectStatusEnum = mysqlEnum('status', ['planning', 'ongoing', 'completed']);
export const enquiryStatusEnum = mysqlEnum('status', ['new', 'in_progress', 'contacted', 'closed']);
export const serviceTypeEnum = mysqlEnum('service', ['building_design', 'construction', 'real_estate', 'project_support']);

export const users = mysqlTable('users', {
  id: int('id').autoincrement().primaryKey(),
  email: varchar('email', { length: 255 }).notNull(),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  fullName: varchar('full_name', { length: 255 }).notNull(),
  role: userRoleEnum.notNull().default('staff'),
  isActive: boolean('is_active').notNull().default(true),
  emailVerifiedAt: datetime('email_verified_at', { mode: 'date' }),
  emailVerificationTokenHash: varchar('email_verification_token_hash', { length: 64 }),
  emailVerificationExpiresAt: datetime('email_verification_expires_at', { mode: 'date' }),
  emailVerificationLastSentAt: datetime('email_verification_last_sent_at', { mode: 'date' }),
  refreshTokenHash: varchar('refresh_token_hash', { length: 64 }),
  lastLoginAt: datetime('last_login_at', { mode: 'date' }),
  createdAt: datetime('created_at', { mode: 'date' }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: datetime('updated_at', { mode: 'date' }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => ({ emailIdx: uniqueIndex('users_email_idx').on(table.email) }));

export const properties = mysqlTable('properties', {
  id: int('id').autoincrement().primaryKey(),
  slug: varchar('slug', { length: 255 }).notNull(),
  title: varchar('title', { length: 255 }).notNull(),
  type: propertyTypeEnum.notNull(),
  purpose: propertyPurposeEnum.notNull(),
  status: propertyStatusEnum.notNull().default('available'),
  location: varchar('location', { length: 255 }).notNull(),
  size: varchar('size', { length: 100 }),
  price: decimal('price', { precision: 14, scale: 2 }),
  priceLabel: varchar('price_label', { length: 50 }),
  description: text('description'),
  features: json('features').$type(),
  accent: varchar('accent', { length: 50 }),
  sellerId: int('seller_id').references(() => users.id, { onDelete: 'set null' }),
  reviewStatus: propertyReviewStatusEnum.notNull().default('approved'),
  reviewedAt: datetime('reviewed_at', { mode: 'date' }),
  reviewedBy: int('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
  isPublished: boolean('is_published').notNull().default(false),
  publishedAt: datetime('published_at', { mode: 'date' }),
  createdAt: datetime('created_at', { mode: 'date' }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: datetime('updated_at', { mode: 'date' }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => ({
  slugIdx: uniqueIndex('properties_slug_idx').on(table.slug),
  typeIdx: index('properties_type_idx').on(table.type),
  purposeIdx: index('properties_purpose_idx').on(table.purpose),
  statusIdx: index('properties_status_idx').on(table.status),
  publishedIdx: index('properties_published_idx').on(table.isPublished),
  sellerIdIdx: index('properties_seller_id_idx').on(table.sellerId),
}));

export const propertyImages = mysqlTable('property_images', {
  id: int('id').autoincrement().primaryKey(),
  propertyId: int('property_id').notNull().references(() => properties.id, { onDelete: 'cascade' }),
  url: varchar('url', { length: 500 }).notNull(),
  altText: varchar('alt_text', { length: 255 }),
  sortOrder: int('sort_order').notNull().default(0),
  isCover: boolean('is_cover').notNull().default(false),
  createdAt: datetime('created_at', { mode: 'date' }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => ({ propertyIdIdx: index('property_images_property_id_idx').on(table.propertyId) }));

export const projects = mysqlTable('projects', {
  id: int('id').autoincrement().primaryKey(),
  slug: varchar('slug', { length: 255 }).notNull(),
  title: varchar('title', { length: 255 }).notNull(),
  category: projectCategoryEnum.notNull(),
  status: projectStatusEnum.notNull().default('planning'),
  location: varchar('location', { length: 255 }).notNull(),
  year: varchar('year', { length: 50 }),
  size: varchar('size', { length: 100 }),
  value: decimal('value', { precision: 14, scale: 2 }),
  description: text('description'),
  highlights: json('highlights').$type(),
  services: json('services').$type(),
  accent: varchar('accent', { length: 50 }),
  isPublished: boolean('is_published').notNull().default(false),
  publishedAt: datetime('published_at', { mode: 'date' }),
  createdAt: datetime('created_at', { mode: 'date' }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: datetime('updated_at', { mode: 'date' }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => ({
  slugIdx: uniqueIndex('projects_slug_idx').on(table.slug),
  categoryIdx: index('projects_category_idx').on(table.category),
  statusIdx: index('projects_status_idx').on(table.status),
  publishedIdx: index('projects_published_idx').on(table.isPublished),
}));

export const projectImages = mysqlTable('project_images', {
  id: int('id').autoincrement().primaryKey(),
  projectId: int('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  url: varchar('url', { length: 500 }).notNull(),
  altText: varchar('alt_text', { length: 255 }),
  sortOrder: int('sort_order').notNull().default(0),
  isCover: boolean('is_cover').notNull().default(false),
  createdAt: datetime('created_at', { mode: 'date' }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => ({ projectIdIdx: index('project_images_project_id_idx').on(table.projectId) }));

export const enquiries = mysqlTable('enquiries', {
  id: int('id').autoincrement().primaryKey(),
  name: varchar('name', { length: 255 }).notNull(),
  phone: varchar('phone', { length: 50 }).notNull(),
  email: varchar('email', { length: 255 }),
  service: serviceTypeEnum.notNull(),
  message: text('message').notNull(),
  propertyId: int('property_id').references(() => properties.id, { onDelete: 'set null' }),
  projectId: int('project_id').references(() => projects.id, { onDelete: 'set null' }),
  status: enquiryStatusEnum.notNull().default('new'),
  assignedTo: int('assigned_to').references(() => users.id, { onDelete: 'set null' }),
  notes: text('notes'),
  createdAt: datetime('created_at', { mode: 'date' }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: datetime('updated_at', { mode: 'date' }).notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => ({
  statusIdx: index('enquiries_status_idx').on(table.status),
  serviceIdx: index('enquiries_service_idx').on(table.service),
  createdAtIdx: index('enquiries_created_at_idx').on(table.createdAt),
}));

export const siteSettings = mysqlTable('site_settings', {
  id: int('id').autoincrement().primaryKey(),
  key: varchar('key', { length: 100 }).notNull().unique(),
  value: text('value').notNull(),
  description: text('description'),
  createdAt: datetime('created_at', { mode: 'date' }).notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: datetime('updated_at', { mode: 'date' }).notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const propertiesRelations = relations(properties, ({ many, one }) => ({
  images: many(propertyImages), enquiries: many(enquiries),
  seller: one(users, { fields: [properties.sellerId], references: [users.id] }),
}));
export const propertyImagesRelations = relations(propertyImages, ({ one }) => ({
  property: one(properties, { fields: [propertyImages.propertyId], references: [properties.id] }),
}));
export const projectsRelations = relations(projects, ({ many }) => ({ images: many(projectImages), enquiries: many(enquiries) }));
export const projectImagesRelations = relations(projectImages, ({ one }) => ({
  project: one(projects, { fields: [projectImages.projectId], references: [projects.id] }),
}));
export const enquiriesRelations = relations(enquiries, ({ one }) => ({
  property: one(properties, { fields: [enquiries.propertyId], references: [properties.id] }),
  project: one(projects, { fields: [enquiries.projectId], references: [projects.id] }),
  assignee: one(users, { fields: [enquiries.assignedTo], references: [users.id] }),
}));
export const usersRelations = relations(users, ({ many }) => ({
  assignedEnquiries: many(enquiries), sellerProperties: many(properties),
}));

export default { users, properties, propertyImages, projects, projectImages, enquiries, siteSettings };
