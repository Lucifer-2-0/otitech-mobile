import pg from 'pg';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPool, closePool, isMysql } from './config/database.js';
import logger from './config/logger.js';

const tables = [
  { name: 'users', jsonColumns: [] },
  { name: 'properties', jsonColumns: ['features'] },
  { name: 'projects', jsonColumns: ['highlights', 'services'] },
  { name: 'property_images', jsonColumns: [] },
  { name: 'project_images', jsonColumns: [] },
  { name: 'enquiries', jsonColumns: [] },
  { name: 'site_settings', jsonColumns: [] },
];
const batchSize = 100;

const requireSourceUrl = () => {
  const sourceConfig = process.env.SOURCE_DATABASE_CONFIG_FILE
    ? JSON.parse(readFileSync(resolve(process.env.SOURCE_DATABASE_CONFIG_FILE), 'utf8'))
    : {};
  const sourceUrl = process.env.SOURCE_DATABASE_URL || sourceConfig.url;
  if (!sourceUrl) throw new Error('Set SOURCE_DATABASE_URL to the existing PostgreSQL connection string.');
  return { sourceUrl, sourceSsl: process.env.SOURCE_DATABASE_SSL === 'true' || sourceConfig.ssl === true };
};

export const migratePostgresToMysql = async () => {
  if (!isMysql()) throw new Error('Set DB_DIALECT=mysql and the target MySQL connection settings before copying data.');
  const { sourceUrl, sourceSsl } = requireSourceUrl();
  const sourcePool = new pg.Pool({
    connectionString: sourceUrl,
    ...(sourceSsl ? { ssl: { rejectUnauthorized: true } } : {}),
    max: 1,
    connectionTimeoutMillis: 15000,
  });
  let source;
  let target;

  try {
    source = await sourcePool.connect();
    target = await getPool().getConnection();
    await source.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await target.beginTransaction();

    const sourceCounts = new Map();
    for (const { name } of tables) {
      const [{ total }] = (await source.query(`SELECT COUNT(*)::bigint AS total FROM "${name}"`)).rows;
      const [targetRows] = await target.query(`SELECT COUNT(*) AS total FROM \`${name}\``);
      const targetCount = Number(targetRows[0].total);
      if (targetCount !== 0) throw new Error(`Target table ${name} contains ${targetCount} rows. Import requires an empty MySQL database; no data was copied.`);
      sourceCounts.set(name, Number(total));
    }

    for (const { name, jsonColumns } of tables) {
      const expected = sourceCounts.get(name);
      for (let offset = 0; offset < expected; offset += batchSize) {
        const rows = (await source.query(`SELECT * FROM "${name}" ORDER BY id LIMIT $1 OFFSET $2`, [batchSize, offset])).rows;
        if (!rows.length) break;
        const columns = Object.keys(rows[0]);
        const escapedColumns = columns.map((column) => `\`${column}\``).join(', ');
        const rowSql = `(${columns.map(() => '?').join(', ')})`;
        const values = rows.flatMap((row) => columns.map((column) => {
          const value = row[column];
          return jsonColumns.includes(column) && value !== null ? JSON.stringify(value) : value;
        }));
        const placeholders = rows.map(() => rowSql).join(', ');
        await target.execute(`INSERT INTO \`${name}\` (${escapedColumns}) VALUES ${placeholders}`, values);
      }
    }

    for (const { name } of tables) {
      const [rows] = await target.query(`SELECT COUNT(*) AS total FROM \`${name}\``);
      const actual = Number(rows[0].total);
      const expected = sourceCounts.get(name);
      if (actual !== expected) throw new Error(`Row-count check failed for ${name}: source ${expected}, MySQL ${actual}.`);
    }

    await source.query('COMMIT');
    await target.commit();
    logger.info({ rowCounts: Object.fromEntries(sourceCounts) }, 'PostgreSQL data copied to MySQL successfully');
  } catch (error) {
    if (target) await target.rollback().catch(() => {});
    if (source) await source.query('ROLLBACK').catch(() => {});
    logger.error({ errorName: error.name, errorCode: error.code }, 'PostgreSQL to MySQL copy failed; target changes were rolled back');
    throw error;
  } finally {
    if (target) target.release();
    if (source) source.release();
    await sourcePool.end();
    await closePool();
  }
};

const isMainModule = process.argv[1]
  && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMainModule) {
  migratePostgresToMysql().catch(() => process.exit(1));
}

export default migratePostgresToMysql;
