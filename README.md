# Kamong (កម្ម៉ង់) v3 — Full-Stack Bilingual (EN/ខ្មែរ) Restaurant SaaS

**Team:** Mut Soriya (WEP A 2027, ID: 050) & Chit Ta  
**Stack:** Node.js + Express REST API • PostgreSQL (ACID & `NUMERIC(12,2)`) • Real Table QR + Direct ABA/ACLEDA KHQR • Bilingual English & Khmer (`Kantumruy Pro`)

## What's New in v3
1. **Single Demo Restaurant Reset:** `npm run db:reset` wipes all old data and seeds only **Kamong Bistro** pre-configured with your real ABA Bank KHQR (`003869603` — `MUT SORIYA`, USD).
2. **7-Day Free Pro Trial:** New restaurants can click **Start 7-Day Free Pro Trial ($0)** during onboarding or inside **Subscription & Trial** (1 free trial per restaurant, live countdown banner).
3. **Takeaway & Delivery Customer Accounts:** Dine-In QR remains instant without login; Takeaway requires a registered Customer Account with **🛍️ Counter Pickup vs. 🛵 Delivery**, phone, address, Sangkat, landmark notes, **📍 GPS Location**, **My Orders**, and Google Maps links for Kitchen & Cashier.
4. **Cleaner Navbar:** **Scan Table QR** and **Track Order** moved out of the navbar to a floating bottom-left Quick Action Bar + Hero & Menu quick buttons.
5. **Full Bilingual Support (EN / ខ្មែរ with Kantumruy Pro):** Instant toggle across both Customer Website and Staff Dashboard + bilingual Khmer menu items.

## Deploy & Reset Database on AWS EC2
```bash
cd ~/kamong
git pull origin main
npm install --omit=dev
npm run db:reset
pm2 restart kamong-saas --update-env
```

## Demo Accounts (Password for all: `Pass1234!`)
- **Super Admin:** `admin@kamong.app`
- **Owner (Kamong Bistro):** `owner@kamong.app`
- **Cashier:** `cashier@kamong.app`
- **Kitchen (KDS):** `kitchen@kamong.app`
- **Takeaway / Delivery Customer:** `customer@kamong.app`
