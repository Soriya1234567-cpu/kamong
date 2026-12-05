# Kamong (កម្ម៉ង់) v6.1 — ABA Auto-Match + 14-Day Launch Promo Codes

## Built-In 14-Day Promo Codes (First Month Only)
All four promo codes are stored in PostgreSQL (`promo_codes`), expire automatically after **14 days**, apply once per restaurant on their first subscription month, and can be extended or managed from **Super Admin → Promo Codes**:

| Code | Discount (1st Month) | Starter ($19) | Pro ($49) | Enterprise ($99) |
| :--- | :--- | :--- | :--- | :--- |
| `KAMONG` | 99% off | $0.19 | $0.49 | $0.99 |
| `SORIYA` | 99.99% off ($0.01 / 100 KHR min) | $0.01 | $0.01 | $0.01 |
| `CHITTA` | 99.99% off ($0.01 / 100 KHR min) | $0.01 | $0.01 | $0.01 |
| `BEYOURLOVE` | 100% Free (Instant Activation) | $0.00 (Free) | $0.00 (Free) | $0.00 (Free) |

## Zero-Data-Loss Upgrade on AWS EC2
```bash
cd ~/kamong
git pull origin main
npm install --omit=dev
npm run db:migrate
pm2 restart kamong-saas --update-env
```
