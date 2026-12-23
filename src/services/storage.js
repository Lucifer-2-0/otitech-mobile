import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import crypto from 'node:crypto';
import config from '../config/index.js';
import logger from '../config/logger.js';

let s3Client = null;

const getS3Client = () => {
  if (!s3Client && config.storage.s3.bucket && config.storage.s3.accessKeyId && config.storage.s3.secretAccessKey) {
    s3Client = new S3Client({
      region: config.storage.s3.region,
      endpoint: config.storage.s3.endpoint,
      credentials: {
        accessKeyId: config.storage.s3.accessKeyId,
        secretAccessKey: config.storage.s3.secretAccessKey,
      },
    });
  }
  return s3Client;
};

export const isManagedStorageConfigured = () => {
  if (config.storage.provider === 'supabase') return Boolean(config.supabase.serviceRoleKey);
  return Boolean(isS3Configured());
};

export const uploadStoredImage = async ({ key, body, contentType }) => {
  if (config.storage.provider === 'supabase') {
    if (!config.supabase.serviceRoleKey) throw new Error('Supabase storage is not configured');
    const objectPath = key.split('/').map(encodeURIComponent).join('/');
    const url = `${config.supabase.url.replace(/\/$/, '')}/storage/v1/object/${encodeURIComponent(config.supabase.storageBucket)}/${objectPath}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        apikey: config.supabase.serviceRoleKey,
        Authorization: `Bearer ${config.supabase.serviceRoleKey}`,
        'Content-Type': contentType,
        'Cache-Control': 'max-age=3600',
        'x-upsert': 'false',
      },
      body,
    });
    if (!response.ok) throw new Error('Supabase image storage rejected the upload');
    return `${config.supabase.url.replace(/\/$/, '')}/storage/v1/object/public/${encodeURIComponent(config.supabase.storageBucket)}/${objectPath}`;
  }

  if (config.storage.provider === 's3') {
    const client = getS3Client();
    if (!client) throw new Error('S3 storage is not configured');
    await client.send(new PutObjectCommand({
      Bucket: config.storage.s3.bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: 'public, max-age=3600',
    }));
    return getObjectUrl(key);
  }
  throw new Error('Image storage is not configured');
};

const getManagedStorageKey = (publicUrl) => {
  let parsed;
  try { parsed = new URL(publicUrl); } catch { return null; }
  if (parsed.protocol !== 'https:') return null;

  if (config.storage.provider === 'supabase') {
    const base = new URL(config.supabase.url);
    const prefix = `/storage/v1/object/public/${config.supabase.storageBucket}/`;
    if (parsed.origin !== base.origin || !parsed.pathname.startsWith(prefix)) return null;
    try { return parsed.pathname.slice(prefix.length).split('/').map(decodeURIComponent).join('/'); } catch { return null; }
  }

  if (config.storage.provider === 's3') {
    if (config.storage.s3.publicUrl) {
      const base = new URL(config.storage.s3.publicUrl);
      const prefix = base.pathname.replace(/\/$/, '') + '/';
      if (parsed.origin !== base.origin || !parsed.pathname.startsWith(prefix)) return null;
      try { return parsed.pathname.slice(prefix.length).split('/').map(decodeURIComponent).join('/'); } catch { return null; }
    }
    const host = `${config.storage.s3.bucket}.s3.${config.storage.s3.region}.amazonaws.com`;
    if (parsed.hostname !== host) return null;
    try { return parsed.pathname.slice(1).split('/').map(decodeURIComponent).join('/'); } catch { return null; }
  }
  return null;
};

export const isManagedImageUrl = (publicUrl, { prefix, parentId } = {}) => {
  const key = getManagedStorageKey(publicUrl);
  if (!key) return false;
  if (!prefix) return true;
  if (!Number.isInteger(Number(parentId)) || Number(parentId) < 1) return false;
  return key.startsWith(`${prefix}/${Number(parentId)}/`);
};

export const deleteStoredImage = async (publicUrl) => {
  const key = getManagedStorageKey(publicUrl);
  if (!key) return;
  if (config.storage.provider === 's3') return deleteObject(key);
  if (!config.supabase.serviceRoleKey) return;
  const objectPath = key.split('/').map(encodeURIComponent).join('/');
  const url = `${config.supabase.url.replace(/\/$/, '')}/storage/v1/object/${encodeURIComponent(config.supabase.storageBucket)}/${objectPath}`;
  const response = await fetch(url, {
    method: 'DELETE',
    headers: {
      apikey: config.supabase.serviceRoleKey,
      Authorization: `Bearer ${config.supabase.serviceRoleKey}`,
    },
  });
  if (!response.ok && response.status !== 404) throw new Error('Stored image could not be removed');
};

export const deleteObject = async (key) => {
  if (config.storage.provider !== 's3') return;

  const client = getS3Client();
  if (!client) return;

  try {
    await client.send(new DeleteObjectCommand({
      Bucket: config.storage.s3.bucket,
      Key: key,
    }));
  } catch (err) {
    logger.warn({ errorName: err.name }, 'Failed to delete stored image');
  }
};

export const getObjectUrl = (key) => {
  if (!config.storage.s3.bucket) return null;
  
  if (config.storage.s3.publicUrl) {
    return `${config.storage.s3.publicUrl}/${key}`;
  }
  
  return `https://${config.storage.s3.bucket}.s3.${config.storage.s3.region}.amazonaws.com/${key}`;
};

export const isS3Configured = () => {
  return config.storage.provider === 's3' 
    && config.storage.s3.bucket 
    && config.storage.s3.accessKeyId 
    && config.storage.s3.secretAccessKey;
};

export default {
  uploadStoredImage,
  deleteStoredImage,
  deleteObject,
  getObjectUrl,
  isS3Configured,
};
