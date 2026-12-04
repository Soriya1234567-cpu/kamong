# Kamong (កម្ម៉ង់) v2.2 — Full-Stack Multi-Tenant Restaurant SaaS (Real QR + Direct ABA & ACLEDA Bank Account KHQR)

**Team:** Mut Soriya (WEP A 2027, ID: 050) & Chit Ta  
**Stack:** Node.js + Express REST API • PostgreSQL (ACID Transactions & `NUMERIC(12,2)`) • Real QR (`qrcode` + EMVCo Direct Bank KHQR) • Tailwind CSS / Chart.js / Lucide Icons / `html5-qrcode`

---

## New in v2.2 (Direct ABA & ACLEDA Bank Account KHQR — No Bakong Wallet Needed)

- **Direct Bank Account Payments:** Receive KHQR payments directly into your **ABA Bank**, **ACLEDA Bank**, **Wing Bank**, **Chip Mong Bank**, or **Canadia Bank** account number using standard EMVCo Tag `29` / `30` (`00` Bank Identifier + `01` Bank Account Number + `02` Acquiring Bank).
- **1-Click ABA / ACLEDA QR Image Import:** Inside **Owner Dashboard → Restaurant Profile**, upload the static Receive QR screenshot saved from **ABA Mobile** or **ACLEDA Mobile** (or paste the raw QR string). Kamong decodes your exact bank identifier, account number, account holder name, and currency automatically, then injects dynamic order totals + bill numbers + CRC-16 at checkout!
- **SaaS Subscription Direct Bank Receiving:** Set either `PLATFORM_STATIC_KHQR=<your_aba_or_acleda_qr_string>` OR `PLATFORM_BAKONG_ID` + `PLATFORM_BANK_ACCOUNT` + `PLATFORM_ACQUIRING_BANK` in `.env`.

---

## Upgrade Your Live EC2 Server (Zero Data Loss)

```bash
cd ~/kamong
git pull origin main
npm install --omit=dev
npm run db:migrate
pm2 restart kamong-saas --update-env
```

### Example `.env` for Direct ABA or ACLEDA Subscription Payments

**ABA Bank Account:**
```env
PLATFORM_KHQR_TAG=29
PLATFORM_BAKONG_ID=abaakhppxxx@abaa
PLATFORM_BANK_ACCOUNT=001234567
PLATFORM_ACQUIRING_BANK=ABA Bank
PLATFORM_MERCHANT_NAME=MUT SORIYA
PLATFORM_MERCHANT_CITY=Phnom Penh
PLATFORM_KHQR_CURRENCY=USD
```

**ACLEDA Bank Account:**
```env
PLATFORM_KHQR_TAG=29
PLATFORM_BAKONG_ID=aclbkhppxxx@aclb
PLATFORM_BANK_ACCOUNT=YOUR_ACLEDA_ACCOUNT_NUMBER
PLATFORM_ACQUIRING_BANK=ACLEDA Bank
PLATFORM_MERCHANT_NAME=MUT SORIYA
PLATFORM_MERCHANT_CITY=Phnom Penh
PLATFORM_KHQR_CURRENCY=USD
```
