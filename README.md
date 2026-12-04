# Kamong (កម្ម៉ង់) v2 — Full-Stack Multi-Tenant Restaurant SaaS (Real QR & Bakong KHQR)

**Team:** Mut Soriya (WEP A 2027, ID: 050) & Chit Ta  
**Stack:** Node.js + Express REST API • PostgreSQL (ACID Transactions & `NUMERIC(12,2)`) • Real QR (`qrcode` + EMVCo Bakong KHQR) • Tailwind CSS / Chart.js / Lucide Icons / `html5-qrcode`

---

## New in v2 (Real Scannable QR Codes & Bakong KHQR)

1. **Real Scannable Table Ordering QR Codes:**
   - Automatically encodes the live site URL (`window.location.origin` — works on `http://13.239.242.62` and switches to `https://...` automatically when you add a domain).
   - Available on both **Services → Dine-In QR Ordering** and **Owner Dashboard → Tables & QR Codes**.
   - Includes **Download PNG** per table and **Print All Table QR Cards** (print-ready table tent layout).
   - Includes a built-in **Scan QR** camera button on the customer site (gracefully guides mobile camera scanning on HTTP and activates live browser camera on HTTPS/localhost).
2. **Real Dynamic Bakong KHQR Payments (EMVCo Standard):**
   - Scannable by **Bakong, ABA Mobile, ACLEDA Mobile, and Wing** with exact USD or KHR totals auto-filled.
   - **Cashier POS Checkout:** Dynamically recalculates the Bakong KHQR whenever discounts change or currency switches between USD and KHR.
   - **SaaS Subscription Checkout:** Uses platform Bakong settings from `.env` (`PLATFORM_BAKONG_ID`) for both new restaurant onboarding and Owner plan upgrades.
   - **Owner Profile Settings:** Each restaurant Owner sets their own Bakong Account ID (e.g., `myshop@aba`, `myshop@aclb`, `myshop@bkrt`), Merchant Name, City, default currency, and KHR exchange rate—plus a **Test Scan My KHQR ($1.00)** live preview!
3. **Real Scannable Order Tracker QR Code:**
   - Displayed inside the **Live Order Status Tracker** modal and embedded onto **printed Cashier receipts** (`/?track=KMG-...`).

---

## Upgrading an Existing Live Deployment on AWS EC2

If you already deployed v1 to `~/kamong` on EC2, push v2 to GitHub and run:

```bash
cd ~/kamong
git pull origin main
npm install --omit=dev
npm run db:migrate
pm2 restart kamong-saas --update-env
```
*(Running `npm run db:migrate` safely adds the new Bakong KHQR columns to `restaurants` without deleting any existing orders, menu items, or accounts.)*

---

## Fresh Installation (Local or New Server)

```bash
cp .env.example .env
# Edit .env to set DATABASE_URL, JWT_SECRET, and PLATFORM_BAKONG_ID
docker compose up -d
npm install
npm run db:init
npm start
```

### Pre-Seeded Demo Accounts (Password: `Pass1234!`)

| Role | Email | Restaurant / Tenant | Plan |
|---|---|---|---|
| **Super Admin** | `admin@kamong.app` | Kamong SaaS Platform | All |
| **Owner** | `owner@kamong.app` | Kamong Bistro (`kamong-bistro`) | Pro ($49/mo) |
| **Cashier** | `cashier@kamong.app` | Kamong Bistro (`kamong-bistro`) | Pro ($49/mo) |
| **Kitchen** | `kitchen@kamong.app` | Kamong Bistro (`kamong-bistro`) | Pro ($49/mo) |
| **Owner (Starter)** | `mekong@kamong.app` | Mekong Noodle House (`mekong-noodle`) | Starter ($19/mo) |
