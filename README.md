# Kamong (កម្ម៉ង់) v5 — Separated SaaS Platform & Dedicated Restaurant Websites

## Clean 3-Space Architecture
1. **Kamong SaaS Website (`/` — `index.html`, `platform.js`):** Strictly about the Kamong system (Home, Features, Pricing, About Kamong, Contact Kamong, Register & Bakong KHQR Payment). No restaurant switcher, cart, or QR scanner clutter.
2. **Dedicated Restaurant Customer Website (`/r/:slug` — `restaurant.html`, `restaurant.js`):** Each subscribed restaurant receives its own private customer storefront URL (e.g., `/r/ya-restaurant`) with only that restaurant's branding, Menu, Dine-In QR, Takeaway & Delivery (Google + Mobile Phone login), Reservations, Owner-managed About Page, and Contact.
3. **Role-Based Staff & Super Admin Dashboard (`/dashboard.html`, `dashboard.js`):** Once Bakong KHQR payment is verified, Owners see a shareable **Open My Website** banner (`/r/:slug`) and manage Menu Photos, About Page Builder, Tables & Printable QR Cards, Kitchen Queue (KDS), Cashier POS, Inventory, Expenses, and Net Profit reports.

## Full Bilingual English & Khmer (`Kantumruy Pro`)
- Fixed Khmer typography rendering (`letter-spacing: 0`, generous `line-height`) so Khmer vowels and subscripts never clip.
- Translated all SaaS plan cards, feature comparison table, onboarding modal, storefront forms, and dashboard actions cleanly in both English and Khmer.

## Deploy on AWS EC2
```bash
cd ~/kamong
git pull origin main
npm install --omit=dev
npm run db:reset
pm2 restart kamong-saas --update-env
```
