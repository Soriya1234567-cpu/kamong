# Kamong (កម្ម៉ង់) v7.0 — Firebase Customer Login, Receipt-Only Telegram & Responsive Pricing Modal

## What's Fixed in v7.0
1. **Receipt-Only Telegram Notifications:** Removed premature Telegram checkout notifications from `POST /api/v1/subscriptions/initiate` so Telegram only notifies when an owner actually uploads a payment receipt slip (or activates a 100% free promo / auto-matched bank alert).
2. **Bakong Open API Strictly Optional:** Leaving `BAKONG_API_TOKEN` empty disables Bakong API calls cleanly; if configured, errors never interrupt checkout or status polling.
3. **Pricing Subscription Modal Fixed (`/#pricing`):** Rebuilt `#onboardingModal` with a sticky header, internal scrolling (`max-h-[92vh]`), explicit **Cancel** buttons on Step 1 & Step 2, backdrop-click close, and `Escape` key support.
4. **Firebase Customer Authentication:** Added zero-dependency RS256 Firebase ID token verification (`POST /api/v1/customer-auth/firebase`) plus Firebase Google Sign-In and Firebase Phone SMS OTP in `public/restaurant.html` & `public/js/restaurant.js` (configured via 4 `FIREBASE_*` keys in `.env`).
