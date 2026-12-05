# Kamong (កម្ម៉ង់) v6.2 — Post-Payment Onboarding & Bulk Excel Import

## What's New in v6.2
1. **Post-Payment Welcome Banner & 5-Step Launch Checklist:** Immediately after subscription payment or a 100% promo activation (`BEYOURLOVE`), restaurant owners see a welcome card with their `/r/:slug` website link and a 5-step setup checklist (`Restaurant Profile & KHQR`, `Menu Items`, `Tables & QR Cards`, `About Page`, `Staff Accounts`).
2. **Download Example Excel + Bulk Import (`.xlsx` & `.csv`):** Available on **Menu & Food Photos**, **Tables & QR Codes**, **Inventory & Alerts**, and **Operating Expenses**. Each downloadable `.xlsx` template includes formatted headers, Khmer UTF-8 support, and pre-filled sample rows. Defaults to **Update Existing + Add New** (with optional **Skip Duplicates Only**) and imports valid rows while reporting any row errors clearly.

## Deploy on AWS EC2
```bash
cd ~/kamong
git pull origin main
npm install --omit=dev
npm run db:migrate
pm2 restart kamong-saas --update-env
```
