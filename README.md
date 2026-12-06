# Kamong (កម្ម៉ង់) v7.1 — Free 6-Digit Telegram Bot Customer OTP + Firebase Google Auth

## What's New in v7.1
1. **Free 6-Digit Customer OTP via Kamong Telegram Bot:** Replaces paid Firebase Phone SMS OTP with your existing `TELEGRAM_BOT_TOKEN` (zero billing card required).
   - First-time customers tap **Open Kamong Telegram Bot** -> **Start** -> **Share My Phone Number** (verified Telegram Contact, spoof-protected) to receive a 6-digit login code valid for 5 minutes.
   - Returning customers receive their 6-digit code in Telegram instantly with 1 click on **Send 6-Digit Telegram Code**.
2. **Firebase Google Sign-In Preserved:** **Continue with Google** still runs on Firebase's free Spark plan alongside **Phone / Email + Password**.
3. **Zero Extra `.env` Setup Required:** Automatically detects your bot's `@username` via Telegram `getMe` and auto-creates `telegram_phone_links` and `telegram_otp_sessions` tables in PostgreSQL.
