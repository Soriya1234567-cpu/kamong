# Kamong (កម្ម៉ង់) v6 — Automatic Payment Matching (ABA KHQR + ABA Pay Link + Telegram Bot)

## How Auto-Match Works (Hands-Free Activation)
1. **Unique Exact Amounts:** Each pending subscription gets a unique cent/riel suffix (e.g., `$49.01`, `$49.02`, or `200,901 KHR`) encoded directly into your dynamic **ABA Bank KHQR** (`003869603` — `MUT SORIYA`) alongside your **Pay Directly in ABA Mobile** link (`https://pay.ababank.com/oRF8/huko534t`).
2. **Automatic Matching via Free ABA Merchant App + Telegram Channel:**
   - Activate the free **ABA Merchant** app using your existing personal ABA Mobile account (no company license required).
   - Link ABA Merchant payment notifications to a private **Telegram Channel** and add your Kamong Telegram Bot (`TELEGRAM_BOT_TOKEN`) as Channel Admin.
   - Kamong's long-polling bot reads incoming ABA alerts (works on HTTP & HTTPS), matches the exact unique amount to the pending subscription in PostgreSQL, activates the restaurant automatically within 2 seconds, and sends you a Telegram confirmation.
3. **Alternative Automatic Trigger (Android Notification Forwarder):**
   - Forward ABA Mobile push notifications directly from Android (MacroDroid/Tasker) to `POST /api/v1/webhooks/payment-alert` with header `x-webhook-secret: <PAYMENT_WEBHOOK_SECRET>`.
4. **Backup 1-Tap Approve in Telegram:**
   - If a customer uploads a receipt slip instead, Kamong pushes the slip photo to your personal Telegram (`TELEGRAM_ADMIN_CHAT_ID`) with **Approve & Activate** and **Reject** inline buttons.
