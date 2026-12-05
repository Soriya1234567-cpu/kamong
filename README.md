# Kamong (កម្ម៉ង់) v4 — Production Multi-Tenant Restaurant SaaS

**Team:** Mut Soriya & Chit Ta  
**Stack:** Node.js + Express REST API • PostgreSQL (ACID & `NUMERIC(12,2)`) • Multer File Uploads • Real Bakong KHQR (`soriya_mut@bkrt`) • Google Identity Services & Mobile Phone/SMS OTP Auth • Lucide Icons • Bilingual EN / Khmer (`Kantumruy Pro`)

---

## Production Upgrades in v4

1. **Zero Demo Accounts / Clean Production Database:**
   - All demo restaurants, demo staff, demo customers, and 1-click demo buttons have been removed.
   - `npm run db:reset` seeds only the 3 subscription plans and your **Super Admin** account from `.env` (`ADMIN_EMAIL`, `ADMIN_PASSWORD`).
2. **Real Bakong KHQR Payment Verification (Payment Required Immediately):**
   - Free trial removed. New restaurants stay locked (`status = 'pending'`) until paid.
   - Pre-configured with your Bakong KHQR (`soriya_mut@bkrt`, `Soriya Mut`, `Phnom Penh`, default `KHR` with `USD/KHR` toggle).
   - **Auto-Verify Mode:** Set `BAKONG_API_TOKEN` (from NBC Bakong Open API) in `.env` for automatic 5-second MD5 verification.
   - **Receipt + Admin Approval Fallback:** Owners upload their Bakong transfer slip (`public/uploads/receipts/`); Super Admin reviews the slip and clicks **Approve & Activate** inside **Pending Payments**.
3. **Executive Iconography (Zero Emojis):**
   - Every emoji across the customer storefront, dashboard, and translations has been replaced with crisp **Lucide icons**.
4. **Food Photo Uploads (`multer`):**
   - Owners upload real dish photos (`JPG/PNG/WEBP`, up to 5MB) when creating or editing menu items (`POST /api/v1/uploads/menu`).
5. **Editable About Page Builder:**
   - Subscribed Owners manage their public About page in English and Khmer (cover photo upload, headline, story, mission, 3 Lucide-icon highlight cards, and uploaded photo gallery).
6. **Customer Login with Google & Mobile Phone:**
   - Customers can sign in via **Google Sign-In** (when `GOOGLE_CLIENT_ID` is set in `.env`), **Mobile Phone + Password** (auto-normalizes Cambodian numbers like `012 345 678` -> `+85512345678`), **Mobile Phone + SMS OTP** (optional Twilio credentials in `.env`), or **Email + Password**.

---

## Deploy & Clean Reset on AWS EC2

```bash
cd ~/kamong
git pull origin main
npm install --omit=dev

# Configure your production Super Admin password & optional keys in .env
nano .env

# Wipe all old demo data and seed production plans + your Super Admin only
npm run db:reset

pm2 restart kamong-saas --update-env
```
