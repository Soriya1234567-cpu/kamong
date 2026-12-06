CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. SaaS Subscription Plans
CREATE TABLE IF NOT EXISTS subscription_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(30) NOT NULL UNIQUE CHECK (code IN ('starter', 'pro', 'enterprise')),
    name VARCHAR(80) NOT NULL,
    description TEXT,
    price_monthly NUMERIC(12, 2) NOT NULL CHECK (price_monthly >= 0),
    max_tables INT CHECK (max_tables IS NULL OR max_tables > 0),
    max_staff INT CHECK (max_staff IS NULL OR max_staff > 0),
    has_inventory BOOLEAN NOT NULL DEFAULT FALSE,
    has_finance_reports BOOLEAN NOT NULL DEFAULT FALSE,
    has_custom_branding BOOLEAN NOT NULL DEFAULT FALSE,
    features JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Restaurants (Tenants + Bakong KHQR + Editable About Page CMS)
CREATE TABLE IF NOT EXISTS restaurants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(160) NOT NULL,
    slug VARCHAR(100) NOT NULL UNIQUE,
    tagline VARCHAR(220),
    description TEXT,
    phone VARCHAR(40),
    email VARCHAR(160),
    address TEXT,
    latitude NUMERIC(10, 7),
    longitude NUMERIC(10, 7),
    google_maps_url TEXT DEFAULT '',
    opening_hours VARCHAR(160) DEFAULT 'Daily 7:00 AM - 10:00 PM',
    logo_url TEXT,
    primary_color VARCHAR(20) DEFAULT '#f97316',
    bakong_account_id VARCHAR(120) DEFAULT 'soriya_mut@bkrt',
    khqr_tag VARCHAR(4) NOT NULL DEFAULT '29' CHECK (khqr_tag IN ('29', '30')),
    khqr_bank_account VARCHAR(50),
    khqr_acquiring_bank VARCHAR(60),
    khqr_merchant_name VARCHAR(60),
    khqr_merchant_city VARCHAR(40) DEFAULT 'Phnom Penh',
    khqr_currency VARCHAR(10) NOT NULL DEFAULT 'KHR' CHECK (khqr_currency IN ('USD', 'KHR')),
    khr_exchange_rate INT NOT NULL DEFAULT 4100 CHECK (khr_exchange_rate > 0),
    about_title VARCHAR(180),
    about_title_km VARCHAR(200),
    about_story TEXT,
    about_story_km TEXT,
    about_mission TEXT,
    about_mission_km TEXT,
    about_hero_image TEXT,
    about_highlights JSONB NOT NULL DEFAULT '[]'::jsonb,
    about_gallery JSONB NOT NULL DEFAULT '[]'::jsonb,
    has_used_promo BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Restaurant Subscriptions (Strictly 'pending' until verified by Bakong Open API or approved by Super Admin)
CREATE TABLE IF NOT EXISTS subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    plan_id UUID NOT NULL REFERENCES subscription_plans(id) ON DELETE RESTRICT,
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'rejected', 'expired', 'cancelled')),
    payment_method VARCHAR(30) NOT NULL DEFAULT 'khqr'
        CHECK (payment_method IN ('khqr', 'bank_transfer', 'promo_free')),
    currency VARCHAR(10) NOT NULL DEFAULT 'KHR' CHECK (currency IN ('USD', 'KHR')),
    billing_months INT NOT NULL DEFAULT 1 CHECK (billing_months > 0),
    original_amount_usd NUMERIC(12, 2),
    promo_code VARCHAR(40),
    discount_percent NUMERIC(6, 2) NOT NULL DEFAULT 0,
    amount_paid NUMERIC(12, 2) NOT NULL CHECK (amount_paid >= 0),
    amount_khr BIGINT NOT NULL DEFAULT 0,
    transaction_ref VARCHAR(80) NOT NULL UNIQUE,
    khqr_md5 VARCHAR(64),
    khqr_payload TEXT,
    receipt_url TEXT,
    payment_notes TEXT,
    verified_by VARCHAR(60),
    bakong_tx_hash VARCHAR(120),
    starts_at TIMESTAMPTZ,
    ends_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Staff, Owner & Super Admin Users
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID REFERENCES restaurants(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL,
    email VARCHAR(160) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('super_admin', 'owner', 'cashier', 'kitchen')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Registered Customers (Supports Mobile Phone, Google Sign-In, and Email)
CREATE TABLE IF NOT EXISTS customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(120) NOT NULL,
    email VARCHAR(160) UNIQUE,
    phone VARCHAR(40) UNIQUE,
    google_id VARCHAR(120) UNIQUE,
    firebase_uid VARCHAR(128) UNIQUE,
    telegram_chat_id VARCHAR(64),
    avatar_url TEXT,
    password_hash TEXT,
    address TEXT DEFAULT '',
    sangkat VARCHAR(120) DEFAULT '',
    location_notes TEXT DEFAULT '',
    latitude NUMERIC(10, 7),
    longitude NUMERIC(10, 7),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Customer Mobile Phone SMS OTPs
CREATE TABLE IF NOT EXISTS customer_otps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone VARCHAR(40) NOT NULL,
    code_hash TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6b. Customer Telegram Bot Phone Links & OTP Sessions (Free 6-Digit Telegram OTP)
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

-- 7. Restaurant Tables
CREATE TABLE IF NOT EXISTS tables (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    table_number VARCHAR(20) NOT NULL,
    seats INT NOT NULL DEFAULT 4 CHECK (seats > 0),
    status VARCHAR(20) NOT NULL DEFAULT 'available'
        CHECK (status IN ('available', 'occupied', 'billing')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (restaurant_id, table_number)
);

-- 8. Menu Items (Bilingual EN + KM + Uploaded Photos)
CREATE TABLE IF NOT EXISTS menu_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    name VARCHAR(160) NOT NULL,
    name_km VARCHAR(180),
    category VARCHAR(30) NOT NULL
        CHECK (category IN ('mains', 'drinks', 'sides', 'desserts')),
    description TEXT,
    description_km TEXT,
    image_url TEXT,
    price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
    unit_cost NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
    is_available BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Orders
CREATE TABLE IF NOT EXISTS orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    order_number VARCHAR(40) NOT NULL UNIQUE,
    order_type VARCHAR(20) NOT NULL DEFAULT 'dine_in'
        CHECK (order_type IN ('dine_in', 'takeaway')),
    fulfillment_type VARCHAR(20) NOT NULL DEFAULT 'dine_in'
        CHECK (fulfillment_type IN ('dine_in', 'pickup', 'delivery')),
    table_id UUID REFERENCES tables(id) ON DELETE SET NULL,
    customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    customer_name VARCHAR(120),
    customer_phone VARCHAR(40),
    delivery_address TEXT,
    delivery_sangkat VARCHAR(120),
    delivery_notes TEXT,
    delivery_lat NUMERIC(10, 7),
    delivery_lng NUMERIC(10, 7),
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'cooking', 'ready', 'served', 'paid', 'cancelled')),
    subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
    discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Order Line Items
CREATE TABLE IF NOT EXISTS order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    menu_item_id UUID REFERENCES menu_items(id) ON DELETE SET NULL,
    name_snapshot VARCHAR(160) NOT NULL,
    unit_price_snapshot NUMERIC(12, 2) NOT NULL CHECK (unit_price_snapshot >= 0),
    unit_cost_snapshot NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_cost_snapshot >= 0),
    quantity INT NOT NULL CHECK (quantity > 0),
    notes TEXT,
    line_total NUMERIC(12, 2) NOT NULL CHECK (line_total >= 0)
);

-- 11. Payments (Revenue Inflow)
CREATE TABLE IF NOT EXISTS payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    order_id UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
    method VARCHAR(20) NOT NULL CHECK (method IN ('cash', 'qr', 'card')),
    amount_paid NUMERIC(12, 2) NOT NULL CHECK (amount_paid >= 0),
    received_by UUID REFERENCES users(id) ON DELETE SET NULL,
    paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Operating Expenses
CREATE TABLE IF NOT EXISTS expenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    title VARCHAR(160) NOT NULL,
    category VARCHAR(30) NOT NULL
        CHECK (category IN ('cogs', 'labor', 'rent', 'utility', 'supplies', 'waste')),
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
    notes TEXT,
    logged_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. Inventory Stock Items
CREATE TABLE IF NOT EXISTS inventory_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    item_name VARCHAR(140) NOT NULL,
    unit VARCHAR(30) NOT NULL,
    current_stock NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (current_stock >= 0),
    reorder_level NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
    cost_per_unit NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (cost_per_unit >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (restaurant_id, item_name)
);

-- 14. Customer Table Reservations
CREATE TABLE IF NOT EXISTS reservations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    customer_name VARCHAR(120) NOT NULL,
    customer_phone VARCHAR(40) NOT NULL,
    customer_email VARCHAR(160),
    party_size INT NOT NULL CHECK (party_size > 0 AND party_size <= 50),
    reservation_date DATE NOT NULL,
    reservation_time VARCHAR(20) NOT NULL,
    special_requests TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'confirmed', 'seated', 'cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. Customer Contact Messages
CREATE TABLE IF NOT EXISTS contact_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    sender_name VARCHAR(120) NOT NULL,
    sender_email VARCHAR(160) NOT NULL,
    sender_phone VARCHAR(40),
    subject VARCHAR(180) NOT NULL,
    message TEXT NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_restaurant_status ON subscriptions(restaurant_id, status, ends_at);
CREATE INDEX IF NOT EXISTS idx_subscriptions_md5 ON subscriptions(khqr_md5);
CREATE INDEX IF NOT EXISTS idx_users_restaurant_role ON users(restaurant_id, role);
CREATE INDEX IF NOT EXISTS idx_customers_email ON customers(email);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);
CREATE INDEX IF NOT EXISTS idx_customers_google ON customers(google_id);
CREATE INDEX IF NOT EXISTS idx_otps_phone ON customer_otps(phone, expires_at);
CREATE INDEX IF NOT EXISTS idx_tables_restaurant ON tables(restaurant_id, status);
CREATE INDEX IF NOT EXISTS idx_menu_restaurant_cat ON menu_items(restaurant_id, category, is_available);
CREATE INDEX IF NOT EXISTS idx_orders_status_created ON orders(restaurant_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_table_id ON orders(table_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_payments_paid_at ON payments(restaurant_id, paid_at);
CREATE INDEX IF NOT EXISTS idx_expenses_date_category ON expenses(restaurant_id, expense_date, category);
CREATE INDEX IF NOT EXISTS idx_reservations_restaurant_date ON reservations(restaurant_id, reservation_date);
CREATE INDEX IF NOT EXISTS idx_contact_restaurant_read ON contact_messages(restaurant_id, is_read);


-- 16. Kamong SaaS Platform Contact Inquiries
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


-- 17. Subscription Promotion Codes (14-Day Expiry, First Month Discounts)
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

CREATE INDEX IF NOT EXISTS idx_promo_codes_code ON promo_codes(UPPER(code));
