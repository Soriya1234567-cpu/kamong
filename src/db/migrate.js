const { pool } = require("../config/db");
require("dotenv").config();

async function migrate() {
  const client = await pool.connect();
  try {
    console.log("🔄 Running Kamong v3 PostgreSQL migration...");
    await client.query(`
      ALTER TABLE restaurants
        ADD COLUMN IF NOT EXISTS bakong_account_id VARCHAR(120) DEFAULT 'abaakhppxxx@abaa',
        ADD COLUMN IF NOT EXISTS khqr_tag VARCHAR(4) DEFAULT '29',
        ADD COLUMN IF NOT EXISTS khqr_bank_account VARCHAR(50),
        ADD COLUMN IF NOT EXISTS khqr_acquiring_bank VARCHAR(60),
        ADD COLUMN IF NOT EXISTS khqr_merchant_name VARCHAR(60),
        ADD COLUMN IF NOT EXISTS khqr_merchant_city VARCHAR(40) DEFAULT 'Phnom Penh',
        ADD COLUMN IF NOT EXISTS khqr_currency VARCHAR(10) DEFAULT 'USD',
        ADD COLUMN IF NOT EXISTS khr_exchange_rate INT DEFAULT 4100,
        ADD COLUMN IF NOT EXISTS has_used_trial BOOLEAN NOT NULL DEFAULT FALSE;
    `);
    await client.query(`
      ALTER TABLE menu_items
        ADD COLUMN IF NOT EXISTS name_km VARCHAR(180),
        ADD COLUMN IF NOT EXISTS description_km TEXT;
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS customers (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name VARCHAR(120) NOT NULL,
        email VARCHAR(160) NOT NULL UNIQUE,
        phone VARCHAR(40) NOT NULL,
        password_hash TEXT NOT NULL,
        address TEXT DEFAULT '',
        sangkat VARCHAR(120) DEFAULT '',
        location_notes TEXT DEFAULT '',
        latitude NUMERIC(10, 7),
        longitude NUMERIC(10, 7),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await client.query(`
      ALTER TABLE orders
        ADD COLUMN IF NOT EXISTS fulfillment_type VARCHAR(20) NOT NULL DEFAULT 'dine_in',
        ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS delivery_address TEXT,
        ADD COLUMN IF NOT EXISTS delivery_sangkat VARCHAR(120),
        ADD COLUMN IF NOT EXISTS delivery_notes TEXT,
        ADD COLUMN IF NOT EXISTS delivery_lat NUMERIC(10, 7),
        ADD COLUMN IF NOT EXISTS delivery_lng NUMERIC(10, 7);
    `);
    await client.query(`
      ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_status_check;
      ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_status_check
        CHECK (status IN ('pending', 'trial', 'active', 'expired', 'cancelled'));
      ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_payment_method_check;
      ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_payment_method_check
        CHECK (payment_method IN ('khqr', 'card', 'bank_transfer', 'trial'));
    `);
    console.log("✅ Kamong v3 migration completed safely!");
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch((err) => {
  console.error("❌ Migration failed:", err);
  process.exit(1);
});
