const fs = require("fs");
const path = require("path");
const bcrypt = require("bcryptjs");
const { pool } = require("../config/db");
require("dotenv").config();

async function initDatabase() {
  const isReset = process.argv.includes("--reset");
  const client = await pool.connect();

  try {
    console.log("🚀 Connecting to PostgreSQL...");
    if (isReset) {
      console.log("⚠️  --reset flag detected: dropping all existing tables for a clean reset...");
      await client.query(`
        DROP TABLE IF EXISTS contact_messages CASCADE;
        DROP TABLE IF EXISTS reservations CASCADE;
        DROP TABLE IF EXISTS inventory_items CASCADE;
        DROP TABLE IF EXISTS expenses CASCADE;
        DROP TABLE IF EXISTS payments CASCADE;
        DROP TABLE IF EXISTS order_items CASCADE;
        DROP TABLE IF EXISTS orders CASCADE;
        DROP TABLE IF EXISTS menu_items CASCADE;
        DROP TABLE IF EXISTS tables CASCADE;
        DROP TABLE IF EXISTS customers CASCADE;
        DROP TABLE IF EXISTS users CASCADE;
        DROP TABLE IF EXISTS subscriptions CASCADE;
        DROP TABLE IF EXISTS restaurants CASCADE;
        DROP TABLE IF EXISTS subscription_plans CASCADE;
      `);
    }

    const schemaSql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
    await client.query(schemaSql);
    console.log("✅ PostgreSQL v3 schema applied successfully.");

    const plansData = [
      {
        code: "starter", name: "Starter",
        description: "Essential digital QR ordering, live kitchen tickets, and cashier checkout for small cafes & eateries.",
        price: 19.00, maxTables: 10, maxStaff: 3, hasInventory: false, hasFinance: false, hasBranding: false,
        features: [
          "Up to 10 restaurant tables & real QR codes",
          "Up to 3 staff accounts (Owner, Cashier, Kitchen)",
          "Customer Website + Dine-In QR & Takeaway/Delivery",
          "Real-time Kitchen Display Queue (KDS)",
          "Cashier POS Checkout (Cash, ABA/ACLEDA KHQR, Card)"
        ]
      },
      {
        code: "pro", name: "Pro",
        description: "Complete operations + ingredient inventory alerts, expense logging, and net profit reporting. Includes 7-day free trial for new restaurants!",
        price: 49.00, maxTables: 40, maxStaff: 15, hasInventory: true, hasFinance: true, hasBranding: false,
        features: [
          "7-Day Free Trial available for new restaurants",
          "Up to 40 restaurant tables & printable QR cards",
          "Up to 15 staff accounts across all roles",
          "Inventory Stock Tracking & Low-Stock Alerts",
          "Operating Expense Logging & Net Profit Analytics",
          "Table Reservations & Customer Inbox"
        ]
      },
      {
        code: "enterprise", name: "Enterprise",
        description: "Unlimited scale, custom branding, full analytics suite, and priority onboarding support.",
        price: 99.00, maxTables: null, maxStaff: null, hasInventory: true, hasFinance: true, hasBranding: true,
        features: [
          "Unlimited tables & QR stations",
          "Unlimited staff & manager accounts",
          "Everything in Pro Plan",
          "Custom Restaurant Branding & Accent Themes",
          "Advanced Financial Breakdown & Export",
          "Priority Support & Multi-Branch Ready"
        ]
      }
    ];

    const planIds = {};
    for (const p of plansData) {
      const res = await client.query(
        `INSERT INTO subscription_plans
           (code, name, description, price_monthly, max_tables, max_staff, has_inventory, has_finance_reports, has_custom_branding, features)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (code) DO UPDATE SET
           name = EXCLUDED.name, description = EXCLUDED.description, price_monthly = EXCLUDED.price_monthly,
           max_tables = EXCLUDED.max_tables, max_staff = EXCLUDED.max_staff, has_inventory = EXCLUDED.has_inventory,
           has_finance_reports = EXCLUDED.has_finance_reports, has_custom_branding = EXCLUDED.has_custom_branding,
           features = EXCLUDED.features
         RETURNING id`,
        [p.code, p.name, p.description, p.price, p.maxTables, p.maxStaff, p.hasInventory, p.hasFinance, p.hasBranding, JSON.stringify(p.features)]
      );
      planIds[p.code] = res.rows[0].id;
    }

    const existing = await client.query(`SELECT id FROM restaurants WHERE slug = 'kamong-bistro'`);
    if (existing.rows.length > 0) {
      console.log("ℹ️  Demo restaurant already exists. Run 'npm run db:reset' to wipe and re-seed cleanly.");
      return;
    }

    const passwordHash = await bcrypt.hash("Pass1234!", 10);

    await client.query(
      `INSERT INTO users (restaurant_id, name, email, password_hash, role)
       VALUES (NULL, 'Mut Soriya (Platform Admin)', 'admin@kamong.app', $1, 'super_admin')
       ON CONFLICT (email) DO NOTHING`,
      [passwordHash]
    );

    const r1Res = await client.query(
      `INSERT INTO restaurants (
         name, slug, tagline, description, phone, email, address, opening_hours, primary_color,
         bakong_account_id, khqr_tag, khqr_bank_account, khqr_acquiring_bank,
         khqr_merchant_name, khqr_merchant_city, khqr_currency, khr_exchange_rate, has_used_trial
       )
       VALUES (
         'Kamong Bistro', 'kamong-bistro',
         'Authentic Khmer Comfort Food & Smart QR Ordering',
         'Born in the heart of Phnom Penh, Kamong Bistro blends timeless Cambodian family recipes with fast QR table ordering, takeaway delivery, and instant ABA KHQR checkout.',
         '+855 23 888 901', 'mut.soreyagaming@gmail.com',
         'Street 271, Sangkat Tuek Thla, Khan Sen Sok, Phnom Penh, Cambodia',
         'Daily 7:00 AM - 10:00 PM', '#f97316',
         'abaakhppxxx@abaa', '29', '003869603', 'ABA Bank',
         'MUT SORIYA', 'Phnom Penh', 'USD', 4100, TRUE
       ) RETURNING id`
    );
    const r1Id = r1Res.rows[0].id;

    await client.query(
      `INSERT INTO subscriptions (restaurant_id, plan_id, status, payment_method, amount_paid, transaction_ref, starts_at, ends_at)
       VALUES ($1, $2, 'active', 'khqr', 49.00, 'SUB-DEMO-PRO-001', NOW(), NOW() + INTERVAL '30 days')`,
      [r1Id, planIds.pro]
    );

    const owner1 = await client.query(`INSERT INTO users (restaurant_id, name, email, password_hash, role) VALUES ($1, 'Mut Soriya', 'owner@kamong.app', $2, 'owner') RETURNING id`, [r1Id, passwordHash]);
    const cashier1 = await client.query(`INSERT INTO users (restaurant_id, name, email, password_hash, role) VALUES ($1, 'Chit Ta', 'cashier@kamong.app', $2, 'cashier') RETURNING id`, [r1Id, passwordHash]);
    await client.query(`INSERT INTO users (restaurant_id, name, email, password_hash, role) VALUES ($1, 'Chef Dara', 'kitchen@kamong.app', $2, 'kitchen')`, [r1Id, passwordHash]);

    const cust1 = await client.query(
      `INSERT INTO customers (name, email, phone, password_hash, address, sangkat, location_notes, latitude, longitude)
       VALUES ('Sokha Chan', 'customer@kamong.app', '+855 12 456 789', $1, 'House #18, Street 2004, Sen Sok', 'Sangkat Tuek Thla, Khan Sen Sok, Phnom Penh', 'Near PNC gate, call when arriving', 11.5508000, 104.8831000)
       RETURNING id`,
      [passwordHash]
    );

    const owner1Id = owner1.rows[0].id;
    const cashier1Id = cashier1.rows[0].id;
    const cust1Id = cust1.rows[0].id;

    const tableMap = {};
    for (const [num, seats, status] of [["T01",4,"occupied"],["T02",4,"available"],["T03",2,"available"],["T04",6,"available"],["T05",4,"available"],["T06",2,"available"],["T07",8,"available"],["T08",4,"available"]]) {
      const t = await client.query(`INSERT INTO tables (restaurant_id, table_number, seats, status) VALUES ($1,$2,$3,$4) RETURNING id`, [r1Id, num, seats, status]);
      tableMap[num] = t.rows[0].id;
    }

    const menuDefs = [
      ["Grilled Pork & Broken Rice", "បាយសាច់ជ្រូកអាំង", "mains", "Charcoal-grilled marinated pork over fragrant broken jasmine rice with pickled radish and savory broth.", "សាច់ជ្រូកប្រឡាក់អាំងធ្យូងក្រអូបឈ្ងុយ ជាមួយបាយអង្ករក្រអូប ជ្រក់ឆៃថាវ និងទឹកស៊ុបក្តៅៗ។", "https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=800&q=80", 3.50, 1.25, true],
      ["Beef Lok Lak with Kampot Pepper", "ឡុកឡាក់សាច់គោម្រេចកំពត", "mains", "Tender wok-seared beef cubes tossed in caramelized oyster glaze, served with lime-Kampot pepper dip and fried egg.", "សាច់គោឆាឡុកឡាក់ទន់ផ្អែមជាមួយទឹកជ្រលក់ម្រេចកំពតក្រូចឆ្មារ និងពងមាន់ចៀន។", "https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=800&q=80", 6.50, 2.60, true],
      ["Fish Amok in Banana Leaf", "អាម៉ុកត្រីស្លឹកចេក", "mains", "Silky steamed Mekong fish mousse infused with kroeung lemongrass curry paste and coconut cream.", "អាម៉ុកត្រីទន្លេមេគង្គចំហុយក្នុងកន្ទោងស្លឹកចេក ជាមួយគ្រឿងបុក និងខ្ទិះដូងខាប់ឈ្ងុយ។", "https://images.unsplash.com/photo-1455619452474-d2be8b1e70cd?auto=format&fit=crop&w=800&q=80", 7.00, 2.80, true],
      ["Phnom Penh Noodle Soup (Kuy Teav)", "គុយទាវភ្នំពេញ", "mains", "Clear slow-simmered pork & prawn broth with rice noodles, minced pork, crispy garlic, and fresh herbs.", "ទឹកស៊ុបរម្ងាស់ឆ្អឹងជ្រូក និងបង្គាផ្អែមឈ្ងុយ ជាមួយសាច់ចិញ្ច្រាំ ខ្ទឹមបំពង និងជីស្រស់។", "https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=800&q=80", 4.25, 1.50, true],
      ["Crispy Lemongrass Chicken Rice", "បាយសាច់មាន់បំពងគល់ស្លឹកគ្រៃ", "mains", "Golden fried chicken thigh dusted with aromatic lemongrass & chili over garlic butter rice.", "ភ្លៅមាន់បំពងស្រួយរោយគល់ស្លឹកគ្រៃ និងម្ទេសក្រៀម ជាមួយបាយឆាខ្ទឹម។", "https://images.unsplash.com/photo-1604908176997-125f25cc6f3d?auto=format&fit=crop&w=800&q=80", 5.00, 1.90, true],
      ["Iced Khmer Milk Coffee", "កាហ្វេទឹកដោះគោទឹកកក", "drinks", "Dark-roasted Cambodian coffee brewed strong over condensed milk and crushed ice.", "កាហ្វេលីងខ្មែររសជាតិឈ្ងុយខ្លាំង ឆុងជាមួយទឹកដោះគោខាប់ និងទឹកកកម៉ដ្ឋ។", "https://images.unsplash.com/photo-1461023058943-07fcbe16d735?auto=format&fit=crop&w=800&q=80", 2.25, 0.55, true],
      ["Iced Jasmine Green Tea", "តែបៃតងផ្កាម្លិះទឹកកក", "drinks", "Chilled fragrant jasmine green tea lightly sweetened with palm sugar syrup.", "តែបៃតងផ្កាម្លិះត្រជាក់ក្រអូប លាយស្ករត្នោតផ្អែមល្មម។", "https://images.unsplash.com/photo-1556679343-c7306c1976bc?auto=format&fit=crop&w=800&q=80", 2.00, 0.45, true],
      ["Fresh Passion Fruit Soda", "ផាសិនសូដាស្រស់", "drinks", "Sparkling soda shaken with freshly scooped Kampot passion fruit and mint leaves.", "ទឹកសូដាត្រជាក់ក្រឡុកជាមួយផ្លែផាសិនស្រស់ និងស្លឹកជីអង្កាម។", "https://images.unsplash.com/photo-1513558161293-cdaf765ed2fd?auto=format&fit=crop&w=800&q=80", 2.50, 0.65, true],
      ["Crispy Spring Rolls (4 pcs)", "ចៃយ៉បំពងស្រួយ (៤ ដុំ)", "sides", "Golden taro, glass noodle, and pork rolls served with sweet chili peanut dipping sauce.", "ចៃយ៉បំពងស្រួយស្នូលត្រាវ មីសួ និងសាច់ជ្រូក ជាមួយទឹកជ្រលក់ម្ទេសផ្អែមសណ្តែកដី។", "https://images.unsplash.com/photo-1541696490-8744a5dc0228?auto=format&fit=crop&w=800&q=80", 3.25, 1.00, true],
      ["Green Mango Salad", "ញាំស្វាយខ្ចីត្រីឆ្អើរ", "sides", "Crunchy julienned green mango tossed with dried shrimp, roasted peanuts, and tangy dressing.", "ស្វាយខ្ចីឈូសស្រួយៗ លាយបង្គាក្រៀម សណ្តែកដីលីង និងទឹកត្រីកោះកុងជូរហឹរ។", "https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=800&q=80", 3.75, 1.15, true],
      ["Mango Sticky Rice", "បាយដំណើបស្វាយទុំ", "desserts", "Sweet ripe Phnom Penh mango paired with warm pandan coconut glutinous rice and toasted sesame.", "ស្វាយទុំផ្អែមឆ្ងាញ់ ជាមួយបាយដំណើបខ្ទិះដូងស្លឹកតើយ និងល្ងលីងក្រអូប។", "https://images.unsplash.com/photo-1563805042-7684c019e1cb?auto=format&fit=crop&w=800&q=80", 3.50, 1.10, true],
      ["Pumpkin Coconut Custard", "សង់ខ្យាល្ពៅ", "desserts", "Traditional rich palm-sugar coconut custard steamed inside tender golden kabocha squash.", "សង់ខ្យាស្ករត្នោតខ្ទិះដូងបុរាណចំហុយក្នុងផ្លែល្ពៅទន់ល្មួត។", "https://images.unsplash.com/photo-1551024601-bec78aea704b?auto=format&fit=crop&w=800&q=80", 3.00, 0.95, true]
    ];

    const menuMap = {};
    for (const [name, nameKm, cat, desc, descKm, img, price, cost, avail] of menuDefs) {
      const m = await client.query(
        `INSERT INTO menu_items (restaurant_id, name, name_km, category, description, description_km, image_url, price, unit_cost, is_available)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
        [r1Id, name, nameKm, cat, desc, descKm, img, price, cost, avail]
      );
      menuMap[name] = { id: m.rows[0].id, price, cost };
    }

    for (const [item, unit, stock, reorder, cpu] of [
      ["Jasmine Broken Rice", "kg", 45.00, 15.00, 1.10],
      ["Pork Shoulder", "kg", 6.50, 10.00, 5.20],
      ["Beef Tenderloin", "kg", 14.00, 8.00, 11.50],
      ["Kampot Black Pepper", "kg", 1.20, 2.00, 18.00],
      ["Fresh Coconut Cream", "liters", 18.00, 6.00, 2.40],
      ["Condensed Milk Cans", "cans", 32.00, 12.00, 1.25],
      ["Takeaway Eco Boxes", "pcs", 180.00, 50.00, 0.18]
    ]) {
      await client.query(`INSERT INTO inventory_items (restaurant_id, item_name, unit, current_stock, reorder_level, cost_per_unit) VALUES ($1,$2,$3,$4,$5,$6)`, [r1Id, item, unit, stock, reorder, cpu]);
    }

    const o1 = await client.query(`INSERT INTO orders (restaurant_id, order_number, order_type, fulfillment_type, table_id, customer_name, status, subtotal, discount_amount, total_amount) VALUES ($1, 'KMG-20261204-001', 'dine_in', 'dine_in', $2, 'Table T01 Guest', 'pending', 13.50, 0.00, 13.50) RETURNING id`, [r1Id, tableMap["T01"]]);
    await client.query(`INSERT INTO order_items (order_id, menu_item_id, name_snapshot, unit_price_snapshot, unit_cost_snapshot, quantity, notes, line_total) VALUES ($1,$2,'Grilled Pork & Broken Rice',3.50,1.25,2,'Extra pickled veggies, no chili',7.00), ($1,$3,'Beef Lok Lak with Kampot Pepper',6.50,2.60,1,'Medium rare, runny fried egg',6.50)`, [o1.rows[0].id, menuMap["Grilled Pork & Broken Rice"].id, menuMap["Beef Lok Lak with Kampot Pepper"].id]);

    const o2 = await client.query(
      `INSERT INTO orders (restaurant_id, order_number, order_type, fulfillment_type, table_id, customer_id, customer_name, customer_phone, delivery_address, delivery_sangkat, delivery_notes, delivery_lat, delivery_lng, status, subtotal, discount_amount, total_amount)
       VALUES ($1, 'KMG-20261204-002', 'takeaway', 'delivery', NULL, $2, 'Sokha Chan', '+855 12 456 789', 'House #18, Street 2004, Sen Sok', 'Sangkat Tuek Thla, Khan Sen Sok, Phnom Penh', 'Near PNC gate, call when arriving', 11.5508000, 104.8831000, 'cooking', 11.50, 0.00, 11.50) RETURNING id`,
      [r1Id, cust1Id]
    );
    await client.query(`INSERT INTO order_items (order_id, menu_item_id, name_snapshot, unit_price_snapshot, unit_cost_snapshot, quantity, notes, line_total) VALUES ($1,$2,'Fish Amok in Banana Leaf',7.00,2.80,1,'Less spicy',7.00), ($1,$3,'Iced Khmer Milk Coffee',2.25,0.55,2,'Less sweet',4.50)`, [o2.rows[0].id, menuMap["Fish Amok in Banana Leaf"].id, menuMap["Iced Khmer Milk Coffee"].id]);

    for (const [num, type, fulfill, amt, method, ago] of [
      ["KMG-20261201-101", "dine_in", "dine_in", 42.50, "qr", "3 days"],
      ["KMG-20261202-102", "dine_in", "dine_in", 68.00, "cash", "2 days"],
      ["KMG-20261203-103", "takeaway", "pickup", 54.75, "card", "1 day"],
      ["KMG-20261204-104", "dine_in", "dine_in", 89.25, "qr", "3 hours"]
    ]) {
      const po = await client.query(`INSERT INTO orders (restaurant_id, order_number, order_type, fulfillment_type, table_id, status, subtotal, discount_amount, total_amount, created_at, updated_at) VALUES ($1,$2,$3,$4,NULL,'paid',$5,0.00,$5,NOW()-$6::interval,NOW()-$6::interval) RETURNING id`, [r1Id, num, type, fulfill, amt, ago]);
      await client.query(`INSERT INTO payments (restaurant_id, order_id, method, amount_paid, received_by, paid_at) VALUES ($1,$2,$3,$4,$5,NOW()-$6::interval)`, [r1Id, po.rows[0].id, method, amt, cashier1Id, ago]);
    }

    for (const [title, cat, amt, notes] of [
      ["Morning Market Meat & Herbs", "cogs", 65.00, "Fresh pork, beef, and kroeung herbs"],
      ["Staff Weekly Shift Allowance", "labor", 55.00, "Kitchen & cashier team"],
      ["Electricity & Water Utility", "utility", 28.50, "Monthly utility share"],
      ["Eco Takeaway Packaging", "supplies", 16.00, "Compostable bowls and cups"]
    ]) {
      await client.query(`INSERT INTO expenses (restaurant_id, title, category, amount, expense_date, notes, logged_by) VALUES ($1,$2,$3,$4,CURRENT_DATE,$5,$6)`, [r1Id, title, cat, amt, notes, owner1Id]);
    }

    await client.query(`INSERT INTO reservations (restaurant_id, customer_name, customer_phone, customer_email, party_size, reservation_date, reservation_time, special_requests, status) VALUES ($1, 'Sokha Chan', '+855 12 456 789', 'customer@kamong.app', 4, CURRENT_DATE + 1, '19:00', 'Window table near garden if possible', 'confirmed')`, [r1Id]);
    await client.query(`INSERT INTO contact_messages (restaurant_id, sender_name, sender_email, sender_phone, subject, message) VALUES ($1, 'Sreymom Meas', 'sreymom@example.com', '+855 77 334 556', 'Private Group Catering Inquiry', 'Hi Kamong team! Do you offer set menus for a 20-person office lunch next Friday?')`, [r1Id]);

    console.log("✅ Seeded SINGLE Demo Restaurant (Kamong Bistro) with Real ABA KHQR (003869603 — MUT SORIYA)!");
    console.log("🔑 Demo accounts (Password for all: Pass1234!):");
    console.log("   • Super Admin:       admin@kamong.app");
    console.log("   • Owner (Pro):       owner@kamong.app    (Kamong Bistro)");
    console.log("   • Cashier (Pro):     cashier@kamong.app  (Kamong Bistro)");
    console.log("   • Kitchen (Pro):     kitchen@kamong.app  (Kamong Bistro)");
    console.log("   • Takeaway Customer: customer@kamong.app (Sokha Chan)");
  } finally {
    client.release();
    await pool.end();
  }
}

initDatabase().catch((err) => { console.error("❌ Database initialization failed:", err); process.exit(1); });
