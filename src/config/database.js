import pg from 'pg';
import mysql from 'mysql2/promise';
import { drizzle as drizzlePostgres } from 'drizzle-orm/node-postgres';
import { drizzle as drizzleMysql } from 'drizzle-orm/mysql2';
import config from '../config/index.js';
import * as schema from '../models/schema.js';
import logger from './logger.js';

const { Pool } = pg;
let pool = null;
let db = null;

if (!['postgres', 'mysql'].includes(config.db.dialect)) {
  throw new Error(`Unsupported DB_DIALECT "${config.db.dialect}". Use postgres or mysql.`);
}

export const isMysql = () => config.db.dialect === 'mysql';

export const getPool = () => {
  if (!pool) {
    if (isMysql()) {
      let mysqlConnection = {
        host: config.db.host,
        port: config.db.port,
        database: config.db.name,
        user: config.db.user,
        password: config.db.password,
      };
      if (config.db.url) {
        const url = new URL(config.db.url);
        mysqlConnection = {
          host: url.hostname,
          port: Number(url.port) || 3306,
          database: decodeURIComponent(url.pathname.replace(/^\//, '')),
          user: decodeURIComponent(url.username),
          password: decodeURIComponent(url.password),
        };
        if (url.searchParams.get('ssl') === 'true' || url.searchParams.get('ssl-mode') === 'REQUIRED') {
          mysqlConnection.ssl = { rejectUnauthorized: true };
        }
      }
      pool = mysql.createPool({ ...mysqlConnection, timezone: 'Z', waitForConnections: true, connectionLimit: 10, queueLimit: 0, dateStrings: false });
      pool.on('error', (err) => {
        logger.error({ errorName: err.name, errorCode: err.code }, 'Unexpected MySQL pool error');
      });
    } else {
      const isSupabase = config.db.url && /supabase\.(co|com)/i.test(config.db.url);
      const isNeon = config.db.url && config.db.url.includes('neon.tech');
      pool = new Pool({
        ...(config.db.url ? { connectionString: config.db.url } : {
          host: config.db.host,
          port: config.db.port,
          database: config.db.name,
          user: config.db.user,
          password: config.db.password,
        }),
        max: 20,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: isSupabase ? 30000 : isNeon ? 60000 : 5000,
        ssl: isSupabase ? { rejectUnauthorized: true } : false,
      });
      pool.on('error', (err) => {
        logger.error({ errorName: err.name, errorCode: err.code }, 'Unexpected PostgreSQL pool error');
      });
    }
  }
  return pool;
};

export const getDb = () => {
  if (!db) {
    db = isMysql() ? drizzleMysql(getPool(), { schema, mode: 'default' }) : drizzlePostgres(getPool(), { schema });
  }
  return db;
};

export const closePool = async () => {
  if (pool) {
    await pool.end();
    pool = null;
    db = null;
  }
};

export const testConnection = async () => {
  try {
    if (isMysql()) {
      const client = await getPool().getConnection();
      await client.ping();
      client.release();
    } else {
      const client = await getPool().connect();
      client.release();
    }
    logger.info({ dialect: config.db.dialect }, 'Database connection successful');
    return true;
  } catch (err) {
    logger.error({ errorName: err.name, errorCode: err.code }, 'Database connection failed');
    return false;
  }
};

export default { getPool, getDb, closePool, testConnection, isMysql };
