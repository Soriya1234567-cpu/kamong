const { pool } = require("../config/db");
require("dotenv").config();

async function migrate() {
  const client = await pool.connect();
  try {
    console.log("🔄 Running Kamong PostgreSQL migration (Real QR & Bakong KHQR)...");

    await client.query(`
      ALTER TABLE restaurants
        ADD COLUMN IF NOT EXISTS bakong_account_id VARCHAR(120) DEFAULT 'kamong_bistro@aba',
        ADD COLUMN IF NOT EXISTS khqr_merchant_name VARCHAR(60),
        ADD COLUMN IF NOT EXISTS khqr_merchant_city VARCHAR(40) DEFAULT 'Phnom Penh',
        ADD COLUMN IF NOT EXISTS khqr_currency VARCHAR(10) DEFAULT 'USD',
        ADD COLUMN IF NOT EXISTS khr_exchange_rate INT DEFAULT 4100;
    `);

    await client.query(`
      UPDATE restaurants
      SET khqr_merchant_name = COALESCE(NULLIF(khqr_merchant_name, ''), LEFT(name, 25)),
          bakong_account_id = COALESCE(NULLIF(bakong_account_id, ''), REPLACE(slug, '-', '_') || '@aba'),
          khqr_merchant_city = COALESCE(NULLIF(khqr_merchant_city, ''), 'Phnom Penh'),
          khqr_currency = COALESCE(NULLIF(khqr_currency, ''), 'USD'),
          khr_exchange_rate = COALESCE(khr_exchange_rate, 4100);
    `);

    console.log("✅ Migration completed safely — all existing restaurant data preserved!");
  } finally {
    client.release();
    await pool.end();
  }
}

migrate().catch((err) => {
  console.error("❌ Migration failed:", err);
  process.exit(1);
});
