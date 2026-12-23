import config from '../config/index.js';

const schema = config.db.dialect === 'mysql'
  ? await import('./schema.mysql.js')
  : await import('./schema.postgres.js');

export const userRoleEnum = schema.userRoleEnum;
export const propertyReviewStatusEnum = schema.propertyReviewStatusEnum;
export const propertyTypeEnum = schema.propertyTypeEnum;
export const propertyPurposeEnum = schema.propertyPurposeEnum;
export const propertyStatusEnum = schema.propertyStatusEnum;
export const projectCategoryEnum = schema.projectCategoryEnum;
export const projectStatusEnum = schema.projectStatusEnum;
export const enquiryStatusEnum = schema.enquiryStatusEnum;
export const serviceTypeEnum = schema.serviceTypeEnum;
export const users = schema.users;
export const properties = schema.properties;
export const propertyImages = schema.propertyImages;
export const projects = schema.projects;
export const projectImages = schema.projectImages;
export const enquiries = schema.enquiries;
export const siteSettings = schema.siteSettings;
export const propertiesRelations = schema.propertiesRelations;
export const propertyImagesRelations = schema.propertyImagesRelations;
export const projectsRelations = schema.projectsRelations;
export const projectImagesRelations = schema.projectImagesRelations;
export const enquiriesRelations = schema.enquiriesRelations;
export const usersRelations = schema.usersRelations;

export default schema.default;
