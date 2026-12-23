import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPool, getDb, closePool, isMysql } from './config/database.js';
import logger from './config/logger.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const withRetry = async (fn, maxRetries = 15, baseDelay = 3000) => {
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const isConnectionError = error.code === 'ECONNRESET' || 
                                error.code === 'ETIMEDOUT' || 
                                error.message?.includes('Connection terminated') ||
                                error.message?.includes('ECONNRESET');
      
      if (!isConnectionError || attempt === maxRetries) {
        throw error;
      }
      
      const delay = baseDelay * Math.pow(1.5, attempt);
      logger.warn({ attempt: attempt + 1, maxRetries, delay, errorName: error.name, errorCode: error.code },
        `Connection failed, retrying in ${delay}ms...`);
      await sleep(delay);
    }
  }
  throw lastError;
};

export const runMigrations = async () => {
  if (isMysql()) {
    const pool = getPool();
    const statements = [
      `CREATE TABLE IF NOT EXISTS users (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        email VARCHAR(255) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        full_name VARCHAR(255) NOT NULL,
        role ENUM('admin','staff','viewer','moderator','seller') NOT NULL DEFAULT 'staff',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        email_verified_at DATETIME NULL,
        email_verification_token_hash VARCHAR(64) NULL,
        email_verification_expires_at DATETIME NULL,
        email_verification_last_sent_at DATETIME NULL,
        refresh_token_hash VARCHAR(64) NULL,
        last_login_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY users_email_idx (email)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS properties (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        slug VARCHAR(255) NOT NULL,
        title VARCHAR(255) NOT NULL,
        type ENUM('land','house','apartment','commercial') NOT NULL,
        purpose ENUM('sale','rent') NOT NULL,
        status ENUM('available','under_offer','sold','let') NOT NULL DEFAULT 'available',
        location VARCHAR(255) NOT NULL,
        size VARCHAR(100) NULL,
        price DECIMAL(14,2) NULL,
        price_label VARCHAR(50) NULL,
        description TEXT NULL,
        features JSON NULL,
        accent VARCHAR(50) NULL,
        seller_id INT NULL,
        review_status ENUM('not_submitted','pending','approved','rejected') NOT NULL DEFAULT 'approved',
        reviewed_at DATETIME NULL,
        reviewed_by INT NULL,
        is_published BOOLEAN NOT NULL DEFAULT FALSE,
        published_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY properties_slug_idx (slug), KEY properties_type_idx (type), KEY properties_purpose_idx (purpose), KEY properties_status_idx (status),
        KEY properties_published_idx (is_published), KEY properties_seller_id_idx (seller_id),
        CONSTRAINT properties_seller_fk FOREIGN KEY (seller_id) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT properties_reviewer_fk FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS projects (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        slug VARCHAR(255) NOT NULL,
        title VARCHAR(255) NOT NULL,
        category ENUM('residential','commercial','mixed_use','renovation') NOT NULL,
        status ENUM('planning','ongoing','completed') NOT NULL DEFAULT 'planning',
        location VARCHAR(255) NOT NULL,
        year VARCHAR(50) NULL,
        size VARCHAR(100) NULL,
        value DECIMAL(14,2) NULL,
        description TEXT NULL,
        highlights JSON NULL,
        services JSON NULL,
        accent VARCHAR(50) NULL,
        is_published BOOLEAN NOT NULL DEFAULT FALSE,
        published_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY projects_slug_idx (slug), KEY projects_category_idx (category), KEY projects_status_idx (status), KEY projects_published_idx (is_published)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS property_images (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        property_id INT NOT NULL,
        url VARCHAR(500) NOT NULL,
        alt_text VARCHAR(255) NULL,
        sort_order INT NOT NULL DEFAULT 0,
        is_cover BOOLEAN NOT NULL DEFAULT FALSE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY property_images_property_id_idx (property_id),
        CONSTRAINT property_images_property_fk FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS project_images (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        project_id INT NOT NULL,
        url VARCHAR(500) NOT NULL,
        alt_text VARCHAR(255) NULL,
        sort_order INT NOT NULL DEFAULT 0,
        is_cover BOOLEAN NOT NULL DEFAULT FALSE,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY project_images_project_id_idx (project_id),
        CONSTRAINT project_images_project_fk FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS enquiries (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        phone VARCHAR(50) NOT NULL,
        email VARCHAR(255) NULL,
        service ENUM('building_design','construction','real_estate','project_support') NOT NULL,
        message TEXT NOT NULL,
        property_id INT NULL,
        project_id INT NULL,
        status ENUM('new','in_progress','contacted','closed') NOT NULL DEFAULT 'new',
        assigned_to INT NULL,
        notes TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY enquiries_status_idx (status), KEY enquiries_service_idx (service), KEY enquiries_created_at_idx (created_at),
        CONSTRAINT enquiries_property_fk FOREIGN KEY (property_id) REFERENCES properties(id) ON DELETE SET NULL,
        CONSTRAINT enquiries_project_fk FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
        CONSTRAINT enquiries_assignee_fk FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      `CREATE TABLE IF NOT EXISTS site_settings (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        \`key\` VARCHAR(100) NOT NULL UNIQUE,
        \`value\` TEXT NOT NULL,
        description TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ];
    try {
      logger.info('Running MySQL/MariaDB migrations...');
      for (const statement of statements) await pool.query(statement);
      logger.info('MySQL/MariaDB migrations completed successfully');
    } catch (err) {
      logger.error({ errorName: err.name, errorCode: err.code }, 'MySQL/MariaDB migration failed');
      throw err;
    } finally {
      await closePool();
    }
    return;
  }

  const db = getDb();
  const pool = getPool();

  try {
    logger.info('Running migrations...');
    
    await withRetry(async () => {
      await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email VARCHAR(255) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        full_name VARCHAR(255) NOT NULL,
        role VARCHAR(20) NOT NULL DEFAULT 'staff',
        is_active BOOLEAN NOT NULL DEFAULT true,
        email_verified_at TIMESTAMP,
        email_verification_token_hash VARCHAR(64),
        email_verification_expires_at TIMESTAMP,
        email_verification_last_sent_at TIMESTAMP,
        refresh_token_hash VARCHAR(64),
        last_login_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS properties (
        id SERIAL PRIMARY KEY,
        slug VARCHAR(255) NOT NULL UNIQUE,
        title VARCHAR(255) NOT NULL,
        type VARCHAR(20) NOT NULL,
        purpose VARCHAR(10) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'available',
        location VARCHAR(255) NOT NULL,
        size VARCHAR(100),
        price DECIMAL(14,2),
        price_label VARCHAR(50),
        description TEXT,
        features TEXT[],
        accent VARCHAR(50),
        is_published BOOLEAN NOT NULL DEFAULT false,
        published_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS property_images (
        id SERIAL PRIMARY KEY,
        property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
        url VARCHAR(500) NOT NULL,
        alt_text VARCHAR(255),
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_cover BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS projects (
        id SERIAL PRIMARY KEY,
        slug VARCHAR(255) NOT NULL UNIQUE,
        title VARCHAR(255) NOT NULL,
        category VARCHAR(20) NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'planning',
        location VARCHAR(255) NOT NULL,
        year VARCHAR(50),
        size VARCHAR(100),
        value DECIMAL(14,2),
        description TEXT,
        highlights TEXT[],
        services TEXT[],
        accent VARCHAR(50),
        is_published BOOLEAN NOT NULL DEFAULT false,
        published_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS project_images (
        id SERIAL PRIMARY KEY,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        url VARCHAR(500) NOT NULL,
        alt_text VARCHAR(255),
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_cover BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS enquiries (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        phone VARCHAR(50) NOT NULL,
        email VARCHAR(255),
        service VARCHAR(20) NOT NULL,
        message TEXT NOT NULL,
        property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
        project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'new',
        assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
        notes TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS site_settings (
        id SERIAL PRIMARY KEY,
        key VARCHAR(100) NOT NULL UNIQUE,
        value TEXT NOT NULL,
        description TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );

      ALTER TABLE properties
        ADD COLUMN IF NOT EXISTS seller_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS review_status VARCHAR(20) NOT NULL DEFAULT 'approved',
        ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL;

      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'email_verified_at'
        ) THEN
          ALTER TABLE users ADD COLUMN email_verified_at TIMESTAMP;
        END IF;
      END $$;

      -- Preserve verification only when Supabase Auth confirms the same email.
      -- Other legacy accounts must complete the verification flow after release.
      DO $$
      BEGIN
        IF to_regclass('auth.users') IS NOT NULL THEN
          UPDATE users AS app_user
          SET email_verified_at = auth_user.email_confirmed_at
          FROM auth.users AS auth_user
          WHERE lower(app_user.email) = lower(auth_user.email)
            AND auth_user.email_confirmed_at IS NOT NULL
            AND app_user.email_verified_at IS NULL;
        END IF;
      END $$;

      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS email_verification_token_hash VARCHAR(64),
        ADD COLUMN IF NOT EXISTS email_verification_expires_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS email_verification_last_sent_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS refresh_token_hash VARCHAR(64);

      UPDATE properties
      SET review_status = 'not_submitted'
      WHERE seller_id IS NULL AND is_published = false AND review_status = 'approved';

      CREATE INDEX IF NOT EXISTS properties_seller_id_idx ON properties(seller_id);

      -- These tables are accessed through the trusted API only. RLS with no
      -- anon/authenticated policies blocks direct Supabase Data API access.
      ALTER TABLE users ENABLE ROW LEVEL SECURITY;
      ALTER TABLE properties ENABLE ROW LEVEL SECURITY;
      ALTER TABLE property_images ENABLE ROW LEVEL SECURITY;
      ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
      ALTER TABLE project_images ENABLE ROW LEVEL SECURITY;
      ALTER TABLE enquiries ENABLE ROW LEVEL SECURITY;
      ALTER TABLE site_settings ENABLE ROW LEVEL SECURITY;
      DO $$
      BEGIN
        IF to_regclass('storage.objects') IS NOT NULL THEN
          ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
        END IF;
      END $$;

      DO $$
      DECLARE table_name TEXT;
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
          AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          FOREACH table_name IN ARRAY ARRAY['users', 'properties', 'property_images', 'projects', 'project_images', 'enquiries', 'site_settings'] LOOP
            IF NOT EXISTS (
              SELECT 1 FROM pg_policies
              WHERE schemaname = current_schema() AND tablename = table_name AND policyname = 'otitech_deny_direct_client_access'
            ) THEN
              EXECUTE format(
                'CREATE POLICY otitech_deny_direct_client_access ON %I AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
                table_name
              );
            END IF;
          END LOOP;
          IF to_regclass('storage.objects') IS NOT NULL THEN
            IF NOT EXISTS (
              SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'otitech_deny_direct_client_access'
            ) THEN
              CREATE POLICY otitech_deny_direct_client_access ON storage.objects AS RESTRICTIVE
                FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
            END IF;
          END IF;
        END IF;
      END $$;
    `);
    
    logger.info('Migrations completed successfully');
  });

  logger.info('Migrations completed successfully');
} catch (err) {
    logger.error({ errorName: err.name, errorCode: err.code }, 'Migration failed');
    throw err;
  } finally {
    await closePool();
  }
};

const isMainModule = process.argv[1]
  && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMainModule) {
  runMigrations().catch((err) => {
    logger.error({ errorName: err.name, errorCode: err.code }, 'Migration script failed');
    process.exit(1);
  });
}

export default runMigrations;
