const fs = require("fs");
const path = require("path");
const bcrypt = require("bcryptjs");
const { pool } = require("../config/db");
require("dotenv").config();

async function initDatabase() {
  const isReset = process.argv.includes("--reset");
  const client = await pool.connect();

  try {
    console.log("Connecting to PostgreSQL...");
    if (isReset) {
      console.log("--reset detected: dropping all existing tables to remove all demo data...");
      await client.query(`
        DROP TABLE IF EXISTS promo_codes CASCADE;
        DROP TABLE IF EXISTS platform_inquiries CASCADE;
        DROP TABLE IF EXISTS contact_messages CASCADE;
        DROP TABLE IF EXISTS reservations CASCADE;
        DROP TABLE IF EXISTS inventory_items CASCADE;
        DROP TABLE IF EXISTS expenses CASCADE;
        DROP TABLE IF EXISTS payments CASCADE;
        DROP TABLE IF EXISTS order_items CASCADE;
        DROP TABLE IF EXISTS orders CASCADE;
        DROP TABLE IF EXISTS menu_items CASCADE;
        DROP TABLE IF EXISTS tables CASCADE;
        DROP TABLE IF EXISTS customer_otps CASCADE;
        DROP TABLE IF EXISTS customers CASCADE;
        DROP TABLE IF EXISTS users CASCADE;
        DROP TABLE IF EXISTS subscriptions CASCADE;
        DROP TABLE IF EXISTS restaurants CASCADE;
        DROP TABLE IF EXISTS subscription_plans CASCADE;
      `);
    }

    const schemaSql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
    await client.query(schemaSql);
    console.log("PostgreSQL v6.1 production schema applied.");

    // Seed Subscription Plans (Paid Only — Immediate Payment Required)
    const plansData = [
      {
        code: "starter",
        name: "Starter",
        description: "Essential QR table ordering, live kitchen tickets, and cashier POS checkout for cafes and eateries.",
        price: 19.00,
        maxTables: 10,
        maxStaff: 3,
        hasInventory: false,
        hasFinance: false,
        hasBranding: false,
        features: [
          "Up to 10 restaurant tables & real printable QR codes",
          "Up to 3 staff accounts (Owner, Cashier, Kitchen)",
          "Customer Storefront + Dine-In QR & Takeaway/Delivery",
          "Editable About Page & Food Photo Uploads",
          "Real-time Kitchen Display Queue (KDS) & Cashier POS"
        ]
      },
      {
        code: "pro",
        name: "Pro",
        description: "Full restaurant operations with ingredient inventory alerts, operating expenses, and net profit reporting.",
        price: 49.00,
        maxTables: 40,
        maxStaff: 15,
        hasInventory: true,
        hasFinance: true,
        hasBranding: false,
        features: [
          "Up to 40 restaurant tables & printable QR tent cards",
          "Up to 15 staff accounts across all roles",
          "Everything in Starter Plan",
          "Inventory Stock Tracking & Low-Stock Alerts",
          "Operating Expense Logging & Net Profit Analytics",
          "Table Reservations & Customer Contact Inbox"
        ]
      },
      {
        code: "enterprise",
        name: "Enterprise",
        description: "Unlimited scale, custom branding, full financial analytics suite, and priority onboarding support.",
        price: 99.00,
        maxTables: null,
        maxStaff: null,
        hasInventory: true,
        hasFinance: true,
        hasBranding: true,
        features: [
          "Unlimited tables & QR ordering stations",
          "Unlimited staff & manager accounts",
          "Everything in Pro Plan",
          "Custom Restaurant Branding & Full About Gallery",
          "Advanced Financial Breakdown & Reporting",
          "Priority Support & Multi-Branch Ready"
        ]
      }
    ];

    for (const p of plansData) {
      await client.query(
        `INSERT INTO subscription_plans
           (code, name, description, price_monthly, max_tables, max_staff, has_inventory, has_finance_reports, has_custom_branding, features)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (code) DO UPDATE SET
           name = EXCLUDED.name, description = EXCLUDED.description, price_monthly = EXCLUDED.price_monthly,
           max_tables = EXCLUDED.max_tables, max_staff = EXCLUDED.max_staff, has_inventory = EXCLUDED.has_inventory,
           has_finance_reports = EXCLUDED.has_finance_reports, has_custom_branding = EXCLUDED.has_custom_branding,
           features = EXCLUDED.features`,
        [p.code, p.name, p.description, p.price, p.maxTables, p.maxStaff, p.hasInventory, p.hasFinance, p.hasBranding, JSON.stringify(p.features)]
      );
    }
    console.log("Subscription plans configured (Starter, Pro, Enterprise).");

    
    // Seed Default 14-Day Launch Promo Codes (First Month Only)
    const defaultPromos = [
      { code: "KAMONG", discount: 99.00, desc: "99% off first month on any plan (valid 14 days)" },
      { code: "SORIYA", discount: 99.99, desc: "99.99% off first month on any plan (valid 14 days)" },
      { code: "CHITTA", discount: 99.99, desc: "99.99% off first month on any plan (valid 14 days)" },
      { code: "BEYOURLOVE", discount: 100.00, desc: "100% free first month on any plan (valid 14 days)" }
    ];

    for (const pr of defaultPromos) {
      await client.query(
        `INSERT INTO promo_codes (code, description, discount_percent, first_month_only, is_active, expires_at)
         VALUES ($1, $2, $3, TRUE, TRUE, NOW() + INTERVAL '14 days')
         ON CONFLICT (code) DO NOTHING`,
        [pr.code, pr.desc, pr.discount]
      );
    }
    console.log("Launch promo codes configured (KAMONG, SORIYA, CHITTA, BEYOURLOVE — 14-day expiry).");

    // Seed ONLY the real Super Admin account from .env (ZERO demo accounts or demo restaurants)
    const adminEmail = (process.env.ADMIN_EMAIL || "mut.soreyagaming@gmail.com").trim().toLowerCase();
    const adminName = (process.env.ADMIN_NAME || "Soriya Mut").trim();
    const adminPassword = process.env.ADMIN_PASSWORD || "AdminKamong2026!";
    const adminHash = await bcrypt.hash(adminPassword, 10);

    await client.query(
      `INSERT INTO users (restaurant_id, name, email, password_hash, role)
       VALUES (NULL, $1, $2, $3, 'super_admin')
       ON CONFLICT (email) DO UPDATE SET
         name = EXCLUDED.name,
         password_hash = EXCLUDED.password_hash,
         role = 'super_admin',
         is_active = TRUE`,
      [adminName, adminEmail, adminHash]
    );

    console.log("Production database ready (all demo accounts & demo restaurants removed).");
    console.log(`Super Admin configured: ${adminEmail} (set ADMIN_PASSWORD in .env to customize).`);
  } finally {
    client.release();
    await pool.end();
  }
}

initDatabase().catch((err) => {
  console.error("Database initialization failed:", err);
  process.exit(1);
});
