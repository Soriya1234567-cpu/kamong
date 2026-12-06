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
        ADD COLUMN IF NOT EXISTS about_gallery JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS latitude NUMERIC(10, 7),
        ADD COLUMN IF NOT EXISTS longitude NUMERIC(10, 7),
        ADD COLUMN IF NOT EXISTS google_maps_url TEXT DEFAULT '';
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
      ALTER TABLE customers ADD COLUMN IF NOT EXISTS firebase_uid VARCHAR(128) UNIQUE;
      ALTER TABLE customers ADD COLUMN IF NOT EXISTS telegram_chat_id VARCHAR(64);
      CREATE TABLE IF NOT EXISTS telegram_phone_links (
        phone VARCHAR(40) PRIMARY KEY,
        telegram_chat_id VARCHAR(64) NOT NULL,
        telegram_username VARCHAR(120) DEFAULT '',
        first_name VARCHAR(120) DEFAULT '',
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS telegram_otp_sessions (
        token VARCHAR(40) PRIMARY KEY,
        phone VARCHAR(40) NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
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
    
    await client.query(`
      ALTER TABLE restaurants
        ADD COLUMN IF NOT EXISTS has_used_promo BOOLEAN NOT NULL DEFAULT FALSE;
    `);
    await client.query(`
      ALTER TABLE subscriptions
        ADD COLUMN IF NOT EXISTS original_amount_usd NUMERIC(12, 2),
        ADD COLUMN IF NOT EXISTS promo_code VARCHAR(40),
        ADD COLUMN IF NOT EXISTS discount_percent NUMERIC(6, 2) NOT NULL DEFAULT 0;
    `);
    await client.query(`
      ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_payment_method_check;
      ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_payment_method_check
        CHECK (payment_method IN ('khqr', 'card', 'bank_transfer', 'promo_free'));
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS promo_codes (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        code VARCHAR(40) NOT NULL UNIQUE,
        description VARCHAR(220),
        discount_percent NUMERIC(6, 2) NOT NULL CHECK (discount_percent > 0 AND discount_percent <= 100),
        first_month_only BOOLEAN NOT NULL DEFAULT TRUE,
        max_uses INT CHECK (max_uses IS NULL OR max_uses > 0),
        used_count INT NOT NULL DEFAULT 0 CHECK (used_count >= 0),
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const defaultPromos = [
      ["KAMONG", "99% off first month on any plan (valid 14 days)", 99.00],
      ["SORIYA", "99.99% off first month on any plan (valid 14 days)", 99.99],
      ["CHITTA", "99.99% off first month on any plan (valid 14 days)", 99.99],
      ["BEYOURLOVE", "100% free first month on any plan (valid 14 days)", 100.00]
    ];
    for (const [code, desc, disc] of defaultPromos) {
      await client.query(
        `INSERT INTO promo_codes (code, description, discount_percent, first_month_only, is_active, expires_at)
         VALUES ($1, $2, $3, TRUE, TRUE, NOW() + INTERVAL '14 days')
         ON CONFLICT (code) DO NOTHING`,
        [code, desc, disc]
      );
    }
    console.log("Kamong v6.1 migration completed safely (promo_codes added & 14-day codes seeded).");
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
