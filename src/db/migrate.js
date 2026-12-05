const { pool } = require("../config/db");
require("dotenv").config();

async function migrate() {
  const client = await pool.connect();
  try {
    console.log("Running Kamong v4 PostgreSQL migration...");
    await client.query(`
      ALTER TABLE restaurants
        ADD COLUMN IF NOT EXISTS about_title VARCHAR(180),
        ADD COLUMN IF NOT EXISTS about_title_km VARCHAR(200),
        ADD COLUMN IF NOT EXISTS about_story TEXT,
        ADD COLUMN IF NOT EXISTS about_story_km TEXT,
        ADD COLUMN IF NOT EXISTS about_mission TEXT,
        ADD COLUMN IF NOT EXISTS about_mission_km TEXT,
        ADD COLUMN IF NOT EXISTS about_hero_image TEXT,
        ADD COLUMN IF NOT EXISTS about_highlights JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS about_gallery JSONB NOT NULL DEFAULT '[]'::jsonb;
    `);
    await client.query(`
      ALTER TABLE subscriptions
        ADD COLUMN IF NOT EXISTS currency VARCHAR(10) NOT NULL DEFAULT 'KHR',
        ADD COLUMN IF NOT EXISTS billing_months INT NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS amount_khr BIGINT NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS khqr_md5 VARCHAR(64),
        ADD COLUMN IF NOT EXISTS khqr_payload TEXT,
        ADD COLUMN IF NOT EXISTS receipt_url TEXT,
        ADD COLUMN IF NOT EXISTS payment_notes TEXT,
        ADD COLUMN IF NOT EXISTS verified_by VARCHAR(60),
        ADD COLUMN IF NOT EXISTS bakong_tx_hash VARCHAR(120),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    `);
    await client.query(`
      ALTER TABLE subscriptions ALTER COLUMN starts_at DROP NOT NULL;
      ALTER TABLE subscriptions ALTER COLUMN ends_at DROP NOT NULL;
      ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_status_check;
      ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_status_check
        CHECK (status IN ('pending', 'active', 'rejected', 'expired', 'cancelled'));
    `);
    await client.query(`
      ALTER TABLE customers ALTER COLUMN email DROP NOT NULL;
      ALTER TABLE customers ALTER COLUMN phone DROP NOT NULL;
      ALTER TABLE customers ALTER COLUMN password_hash DROP NOT NULL;
      ALTER TABLE customers ADD COLUMN IF NOT EXISTS google_id VARCHAR(120) UNIQUE;
      ALTER TABLE customers ADD COLUMN IF NOT EXISTS avatar_url TEXT;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_phone_uniq ON customers(phone) WHERE phone IS NOT NULL;
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS customer_otps (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        phone VARCHAR(40) NOT NULL,
        code_hash TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        attempts INT NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS platform_inquiries (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        sender_name VARCHAR(120) NOT NULL,
        sender_email VARCHAR(160) NOT NULL,
        sender_phone VARCHAR(40),
        restaurant_name VARCHAR(160),
        message TEXT NOT NULL,
        is_read BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    console.log("Kamong v5 migration completed safely.");
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
