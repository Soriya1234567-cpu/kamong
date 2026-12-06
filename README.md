# Kamong (កម្ម៉ង់) v7.3 — Telegram Mini App + Auto-Login + Interactive Maps

## What's New in v7.3
1. **Telegram Mini App SDK Integration (`public/restaurant.html`, `public/index.html`, `public/dashboard.html`):**
   - Loads `https://telegram.org/js/telegram-web-app.js`, expands cleanly to full height inside Telegram, and disables `X-Frame-Options` (`frameguard: false` in `src/server.js`) so Telegram Web works smoothly.
2. **Cryptographic Telegram Mini App Auto-Login (`POST /api/v1/customer-auth/telegram-webapp`):**
   - Verifies signed `window.Telegram.WebApp.initData` server-side using HMAC-SHA256 (`WebAppData` + `TELEGRAM_BOT_TOKEN`), constant-time comparison (`crypto.timingSafeEqual`), and 24-hour `auth_date` freshness check.
   - Automatically signs Telegram customers into Kamong without requiring Google Sign-In popups or manual OTP, and links with any previously verified Telegram phone number.
3. **Automatic Bot Menu Button & `/start` Launcher (`src/services/telegramAutoMatch.js`):**
   - Automatically calls Telegram `setChatMenuButton` at startup using `TELEGRAM_MINI_APP_URL` (defaults to `https://kamong-app.duckdns.org/r/mekong-flame-kitchen`) and attaches an inline **Order Now — Open Mini App** button to `/start`.
4. **Includes all v7.2 features:** Customer & Restaurant interactive OpenStreetMap (Leaflet) location pickers, strict slip-only Telegram payment alerts, free Telegram Bot 6-digit OTP, Firebase Google Auth, and bulk-select/delete dashboard tools.
