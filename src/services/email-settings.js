import crypto from 'node:crypto';
import { inArray } from 'drizzle-orm';
import config from '../config/index.js';
import { getDb, isMysql } from '../config/database.js';
import { AppError } from '../middleware/errorHandler.js';
import * as schema from '../models/schema.js';

const db = getDb();
const CIPHER_PREFIX = 'enc:v1:';
const CIPHER_AAD = Buffer.from('otitech:smtp-password:v1');

export const emailSettingKeys = [
  'email_from_name',
  'email_from_address',
  'smtp_host',
  'smtp_port',
  'smtp_username',
  'smtp_password',
  'smtp_encryption',
];

const parseFrom = (value = '') => {
  const match = String(value).trim().match(/^\s*(.*?)\s*<([^<>]+)>\s*$/);
  if (match) {
    return {
      name: match[1].replace(/^['"]|['"]$/g, '').trim() || 'OTI-TECH',
      address: match[2].trim(),
    };
  }
  return { name: 'OTI-TECH', address: String(value).trim() };
};

const encryptionKey = () => {
  const secret = config.email.settingsEncryptionKey;
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('Email settings encryption is not configured on this server.');
  }
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
};

const encryptPassword = (password) => {
  if (!password) return '';
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), nonce);
  cipher.setAAD(CIPHER_AAD);
  const ciphertext = Buffer.concat([cipher.update(password, 'utf8'), cipher.final()]);
  return CIPHER_PREFIX + Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64url');
};

const decryptPassword = (value) => {
  if (!value || !String(value).startsWith(CIPHER_PREFIX)) return String(value || '');
  try {
    const payload = Buffer.from(String(value).slice(CIPHER_PREFIX.length), 'base64url');
    if (payload.length < 29) throw new Error('invalid payload');
    const nonce = payload.subarray(0, 12);
    const tag = payload.subarray(12, 28);
    const ciphertext = payload.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), nonce);
    decipher.setAAD(CIPHER_AAD);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('The saved SMTP password cannot be decrypted. Enter a replacement password in Email settings.');
  }
};

const loadEmailSettings = async ({ includePassword = false } = {}) => {
  const rows = await db.select({ key: schema.siteSettings.key, value: schema.siteSettings.value })
    .from(schema.siteSettings)
    .where(inArray(schema.siteSettings.key, emailSettingKeys));
  const values = new Map(rows.map((row) => [row.key, String(row.value ?? '')]));
  const value = (key, fallback) => values.has(key) ? values.get(key) : String(fallback ?? '');
  const defaultFrom = parseFrom(config.email.from);
  const rawPassword = value('smtp_password', config.email.pass || '');
  const parsedPort = Number.parseInt(value('smtp_port', config.email.port || 587), 10);

  return {
    fromName: value('email_from_name', defaultFrom.name),
    fromAddress: value('email_from_address', defaultFrom.address),
    host: value('smtp_host', config.email.host || ''),
    port: Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 587,
    username: value('smtp_username', config.email.user || ''),
    encryption: value('smtp_encryption', config.email.port === 465 ? 'smtps' : 'starttls'),
    password: includePassword
      ? (values.has('smtp_password') ? decryptPassword(rawPassword) : rawPassword)
      : '',
    passwordConfigured: Boolean(rawPassword),
  };
};

export const getEmailSettingsForAdmin = async () => {
  const settings = await loadEmailSettings();
  return {
    fromName: settings.fromName,
    fromAddress: settings.fromAddress,
    host: settings.host,
    port: settings.port,
    username: settings.username,
    encryption: settings.encryption,
    passwordConfigured: settings.passwordConfigured,
  };
};

export const getEmailSettingsForDelivery = () => loadEmailSettings({ includePassword: true });

export const saveEmailSettings = async (input) => {
  let password;
  if (input.clearSmtpPassword) {
    password = '';
  } else if (input.smtpPassword) {
    password = input.smtpPassword;
  } else {
    const current = await loadEmailSettings({ includePassword: true });
    password = input.smtpUsername ? current.password : '';
  }

  if (input.smtpUsername && !password) {
    throw AppError.badRequest('Enter the SMTP password, or clear the SMTP username if authentication is not required.');
  }
  if (input.smtpPassword && !input.smtpUsername) {
    throw AppError.badRequest('Enter the SMTP username when setting an SMTP password.');
  }

  const now = new Date();
  const settings = [
    ['email_from_name', input.fromName, 'Email sender name'],
    ['email_from_address', input.fromAddress, 'Email sender address'],
    ['smtp_host', input.smtpHost, 'SMTP server host'],
    ['smtp_port', String(input.smtpPort), 'SMTP server port'],
    ['smtp_username', input.smtpUsername, 'SMTP authentication username'],
    ['smtp_password', encryptPassword(password), 'Encrypted SMTP authentication password'],
    ['smtp_encryption', input.smtpEncryption, 'SMTP connection security'],
  ];

  await db.transaction(async (tx) => {
    for (const [key, value, description] of settings) {
      const row = { key, value, description, createdAt: now, updatedAt: now };
      if (isMysql()) {
        await tx.insert(schema.siteSettings).values(row).onDuplicateKeyUpdate({
          set: { value, description, updatedAt: now },
        });
      } else {
        await tx.insert(schema.siteSettings).values(row).onConflictDoUpdate({
          target: schema.siteSettings.key,
          set: { value, description, updatedAt: now },
        });
      }
    }
  });

  return getEmailSettingsForAdmin();
};
