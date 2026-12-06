# Kamong (កម្ម៉ង់) v7.2 — Interactive Location Maps & Strict Slip-Only Telegram Alerts

## What's New in v7.2
1. **Registered Customer Profile & Map Pin (`public/restaurant.html`, `public/js/restaurant.js`):**
   - Customers who signed in (via Google, Telegram OTP, or Phone/Password) can click their account name to edit their name, phone, street address, sangkat, delivery notes, and pin their exact spot on an interactive OpenStreetMap (Leaflet) map or use **Use My GPS**.
   - Saved coordinates auto-fill Takeaway/Delivery checkout and provide a direct Google Maps link.
2. **Restaurant Owner Map Location (`public/dashboard.html`, `public/js/dashboard.js`, `src/routes/saas.routes.js`):**
   - Owners can pin their restaurant on an interactive map (or paste a Google Maps share link) under **Restaurant Settings**.
   - Saved restaurant locations display automatically on the public **Contact** page with an interactive map and **Google Maps** directions button.
3. **Strict Slip-Only Telegram Payment Notifications (`src/routes/saas.routes.js`, `src/routes/finance.routes.js`, `src/services/telegramAutoMatch.js`):**
   - Removed automatic Telegram payment notifications for POS order settlements and 100% free promos.
   - Added a strict file guard in `notifyReceiptToTelegram`: Telegram will ONLY receive a payment notification when an actual receipt slip image file has been uploaded.
