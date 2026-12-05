const express = require("express");
const { pool, withTransaction } = require("../config/db");
const { ok, fail, generateTxRef, toMoney } = require("../utils/response");
const {
  buildBakongKHQR,
  resolvePlatformKhqrConfig,
  verifyBakongTransactionByMd5,
  generateQrDataUrl
} = require("../utils/khqr");
const {
  authenticate,
  authorize,
  getActiveSubscription,
  getLatestPendingSubscription,
  requireActiveSubscription
} = require("../middleware/auth");
const { uploadReceiptPhoto } = require("../middleware/upload");
const { notifyReceiptToTelegram, processPaymentAlertText, getBotConfig } = require("../services/telegramAutoMatch");

const router = express.Router();

async function allocateUniqueAmount(baseUsd, baseKhr, currency) {
  if (currency === "USD") {
    const usedRes = await pool.query(
      `SELECT amount_paid FROM subscriptions
       WHERE status = 'pending' AND currency = 'USD'
         AND created_at >= NOW() - INTERVAL '4 hours'`
    );
    const used = new Set(usedRes.rows.map((r) => Number(r.amount_paid).toFixed(2)));
    for (let cents = 1; cents <= 99; cents++) {
      const candidate = Number((baseUsd + cents / 100).toFixed(2));
      if (!used.has(candidate.toFixed(2))) {
        return { uniqueUsd: candidate, uniqueKhr: baseKhr, suffix: cents };
      }
    }
    const fallbackCents = Math.floor(1 + Math.random() * 99);
    return { uniqueUsd: Number((baseUsd + fallbackCents / 100).toFixed(2)), uniqueKhr: baseKhr, suffix: fallbackCents };
  }

  // KHR unique suffix (+1 to +99 KHR)
  const usedRes = await pool.query(
    `SELECT amount_khr FROM subscriptions
     WHERE status = 'pending' AND currency = 'KHR'
       AND created_at >= NOW() - INTERVAL '4 hours'`
  );
  const used = new Set(usedRes.rows.map((r) => String(r.amount_khr)));
  for (let delta = 1; delta <= 99; delta++) {
    const candidate = Math.round(baseKhr + delta);
    if (!used.has(String(candidate))) {
      return { uniqueUsd: baseUsd, uniqueKhr: candidate, suffix: delta };
    }
  }
  const fallbackDelta = Math.floor(1 + Math.random() * 99);
  return { uniqueUsd: baseUsd, uniqueKhr: Math.round(baseKhr + fallbackDelta), suffix: fallbackDelta };
}


// GET /api/v1/plans — Public subscription tiers (Paid only, immediate payment required)
router.get("/plans", async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, code, name, description, price_monthly, max_tables, max_staff,
              has_inventory, has_finance_reports, has_custom_branding, features
       FROM subscription_plans
       ORDER BY price_monthly ASC`
    );
    const platform = resolvePlatformKhqrConfig();
    return ok(
      res,
      rows.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        description: p.description,
        priceMonthly: toMoney(p.price_monthly),
        priceKhr: Math.round(Number(p.price_monthly) * platform.khrRate),
        maxTables: p.max_tables,
        maxStaff: p.max_staff,
        hasInventory: p.has_inventory,
        hasFinanceReports: p.has_finance_reports,
        hasCustomBranding: p.has_custom_branding,
        features: p.features || []
      }))
    );
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/restaurants/public — Only actively PAID restaurants
router.get("/restaurants/public", async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT DISTINCT ON (r.id)
              r.id, r.name, r.slug, r.tagline, r.description, r.phone, r.email,
              r.address, r.opening_hours, r.primary_color,
              p.code AS plan_code, p.name AS plan_name
       FROM restaurants r
       JOIN subscriptions s ON s.restaurant_id = r.id AND s.status = 'active' AND s.ends_at > NOW()
       JOIN subscription_plans p ON p.id = s.plan_id
       WHERE r.is_active = TRUE
       ORDER BY r.id, s.ends_at DESC`
    );
    return ok(res, rows);
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/restaurants/public/:slug — Restaurant details + custom About Page content
router.get("/restaurants/public/:slug", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT r.id, r.name, r.slug, r.tagline, r.description, r.phone, r.email,
              r.address, r.opening_hours, r.primary_color,
              r.about_title, r.about_title_km, r.about_story, r.about_story_km,
              r.about_mission, r.about_mission_km, r.about_hero_image,
              r.about_highlights, r.about_gallery, r.is_active
       FROM restaurants r
       WHERE r.slug = $1`,
      [req.params.slug.toLowerCase()]
    );
    const restaurant = rows[0];
    if (!restaurant || !restaurant.is_active) {
      return fail(res, 404, "NOT_FOUND", "Restaurant not found");
    }
    const subscription = await getActiveSubscription(restaurant.id);
    if (!subscription) {
      return fail(res, 402, "SUBSCRIPTION_REQUIRED", "This restaurant's subscription is currently inactive");
    }
    return ok(res, {
      ...restaurant,
      hasActiveSubscription: true,
      planName: subscription.plan_name
    });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/v1/restaurants/current — Owner updates restaurant profile & Bank/Bakong KHQR settings
router.patch("/restaurants/current", authenticate, authorize("owner"), async (req, res, next) => {
  try {
    const {
      name, tagline, description, phone, email, address, openingHours, primaryColor,
      bakongAccountId, khqrTag, khqrBankAccount, khqrAcquiringBank,
      khqrMerchantName, khqrMerchantCity, khqrCurrency, khrExchangeRate
    } = req.body || {};

    const validTag = khqrTag && ["29", "30"].includes(String(khqrTag).trim()) ? String(khqrTag).trim() : null;
    const validCurrency = khqrCurrency && ["USD", "KHR"].includes(String(khqrCurrency).toUpperCase())
      ? String(khqrCurrency).toUpperCase()
      : null;
    const rateVal = khrExchangeRate ? Math.max(100, parseInt(khrExchangeRate, 10) || 4100) : null;
    const bankAccProvided = khqrBankAccount !== undefined;
    const bankAccClean = bankAccProvided ? String(khqrBankAccount || "").replace(/[\s-]+/g, "").trim() : null;
    const acqBankProvided = khqrAcquiringBank !== undefined;
    const acqBankClean = acqBankProvided ? String(khqrAcquiringBank || "").trim() : null;

    const { rows } = await pool.query(
      `UPDATE restaurants
       SET name = COALESCE($1, name),
           tagline = COALESCE($2, tagline),
           description = COALESCE($3, description),
           phone = COALESCE($4, phone),
           email = COALESCE($5, email),
           address = COALESCE($6, address),
           opening_hours = COALESCE($7, opening_hours),
           primary_color = COALESCE($8, primary_color),
           bakong_account_id = COALESCE($9, bakong_account_id),
           khqr_tag = COALESCE($10, khqr_tag),
           khqr_bank_account = CASE WHEN $11::boolean THEN NULLIF($12, '') ELSE khqr_bank_account END,
           khqr_acquiring_bank = CASE WHEN $13::boolean THEN NULLIF($14, '') ELSE khqr_acquiring_bank END,
           khqr_merchant_name = COALESCE($15, khqr_merchant_name),
           khqr_merchant_city = COALESCE($16, khqr_merchant_city),
           khqr_currency = COALESCE($17, khqr_currency),
           khr_exchange_rate = COALESCE($18, khr_exchange_rate),
           updated_at = NOW()
       WHERE id = $19
       RETURNING *`,
      [
        name || null, tagline || null, description || null, phone || null, email || null,
        address || null, openingHours || null, primaryColor || null,
        bakongAccountId ? String(bakongAccountId).trim() : null,
        validTag, bankAccProvided, bankAccClean, acqBankProvided, acqBankClean,
        khqrMerchantName ? String(khqrMerchantName).trim().slice(0, 25) : null,
        khqrMerchantCity ? String(khqrMerchantCity).trim().slice(0, 15) : null,
        validCurrency, rateVal, req.user.restaurantId
      ]
    );
    return ok(res, rows[0], "Restaurant profile and Bakong KHQR settings saved");
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/v1/restaurants/about — Subscribed Owner customizes their public About Page (Story, Mission, Highlights, Photos)
router.patch(
  "/restaurants/about",
  authenticate,
  requireActiveSubscription,
  authorize("owner"),
  async (req, res, next) => {
    try {
      const {
        aboutTitle,
        aboutTitleKm,
        aboutStory,
        aboutStoryKm,
        aboutMission,
        aboutMissionKm,
        aboutHeroImage,
        aboutHighlights,
        aboutGallery
      } = req.body || {};

      const safeHighlights = Array.isArray(aboutHighlights) ? JSON.stringify(aboutHighlights.slice(0, 6)) : null;
      const safeGallery = Array.isArray(aboutGallery) ? JSON.stringify(aboutGallery.slice(0, 12)) : null;

      const { rows } = await pool.query(
        `UPDATE restaurants
         SET about_title = COALESCE($1, about_title),
             about_title_km = COALESCE($2, about_title_km),
             about_story = COALESCE($3, about_story),
             about_story_km = COALESCE($4, about_story_km),
             about_mission = COALESCE($5, about_mission),
             about_mission_km = COALESCE($6, about_mission_km),
             about_hero_image = COALESCE($7, about_hero_image),
             about_highlights = COALESCE($8::jsonb, about_highlights),
             about_gallery = COALESCE($9::jsonb, about_gallery),
             updated_at = NOW()
         WHERE id = $10
         RETURNING id, name, slug, about_title, about_title_km, about_story, about_story_km,
                   about_mission, about_mission_km, about_hero_image, about_highlights, about_gallery`,
        [
          aboutTitle !== undefined ? String(aboutTitle).trim() : null,
          aboutTitleKm !== undefined ? String(aboutTitleKm).trim() : null,
          aboutStory !== undefined ? String(aboutStory).trim() : null,
          aboutStoryKm !== undefined ? String(aboutStoryKm).trim() : null,
          aboutMission !== undefined ? String(aboutMission).trim() : null,
          aboutMissionKm !== undefined ? String(aboutMissionKm).trim() : null,
          aboutHeroImage !== undefined ? String(aboutHeroImage).trim() : null,
          safeHighlights,
          safeGallery,
          req.user.restaurantId
        ]
      );
      return ok(res, rows[0], "About page content published to your restaurant website");
    } catch (err) {
      return next(err);
    }
  }
);

// GET /api/v1/subscriptions/current
router.get("/subscriptions/current", authenticate, authorize("owner", "cashier", "kitchen"), async (req, res, next) => {
  try {
    const restaurantId = req.user.restaurantId;
    const [active, pending, tablesCount, staffCount, history] = await Promise.all([
      getActiveSubscription(restaurantId),
      getLatestPendingSubscription(restaurantId),
      pool.query(`SELECT COUNT(*)::int AS cnt FROM tables WHERE restaurant_id = $1`, [restaurantId]),
      pool.query(`SELECT COUNT(*)::int AS cnt FROM users WHERE restaurant_id = $1 AND is_active = TRUE`, [restaurantId]),
      pool.query(
        `SELECT s.id, s.status, s.payment_method, s.currency, s.billing_months, s.amount_paid,
                s.amount_khr, s.transaction_ref, s.receipt_url, s.verified_by,
                s.starts_at, s.ends_at, s.created_at,
                p.code AS plan_code, p.name AS plan_name
         FROM subscriptions s
         JOIN subscription_plans p ON p.id = s.plan_id
         WHERE s.restaurant_id = $1
         ORDER BY s.created_at DESC LIMIT 20`,
        [restaurantId]
      )
    ]);

    const platform = resolvePlatformKhqrConfig();
    const botCfg = getBotConfig();

    let pendingWithQr = null;
    if (pending && pending.khqr_payload) {
      const qrDataUrl = await generateQrDataUrl(pending.khqr_payload, { width: 340, errorCorrectionLevel: "M" });
      pendingWithQr = {
        ...pending,
        amount_paid: toMoney(pending.amount_paid),
        qrDataUrl,
        abaPayLink: platform.abaPayLink,
        merchantName: platform.merchantName,
        bankAccountNumber: platform.bankAccountNumber,
        acquiringBank: platform.acquiringBank,
        bakongAccountId: platform.bakongAccountId
      };
    }

    return ok(res, {
      active,
      pending: pendingWithQr,
      abaPayLink: platform.abaPayLink,
      autoMatchEnabled: Boolean((botCfg.token && botCfg.channelId) || process.env.PAYMENT_WEBHOOK_SECRET),
      bakongApiEnabled: Boolean(String(process.env.BAKONG_API_TOKEN || "").trim()),
      usage: {
        tablesUsed: tablesCount.rows[0].cnt,
        staffUsed: staffCount.rows[0].cnt
      },
      history: history.rows.map((h) => ({ ...h, amount_paid: toMoney(h.amount_paid) }))
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/subscriptions/initiate — Creates PENDING invoice with UNIQUE exact amount for Auto-Match + ABA KHQR + ABA Pay Link
router.post("/subscriptions/initiate", authenticate, authorize("owner"), async (req, res, next) => {
  try {
    const { planCode, billingMonths = 1, currency } = req.body || {};
    if (!planCode) return fail(res, 400, "VALIDATION_ERROR", "planCode ('starter', 'pro', or 'enterprise') is required");

    const months = Math.max(1, Math.min(12, parseInt(billingMonths, 10) || 1));
    const planRes = await pool.query(`SELECT * FROM subscription_plans WHERE code = $1`, [String(planCode).toLowerCase()]);
    const plan = planRes.rows[0];
    if (!plan) return fail(res, 404, "NOT_FOUND", "Subscription plan not found");

    const platform = resolvePlatformKhqrConfig();
    const chosenCurrency = String(currency || platform.defaultCurrency || "USD").toUpperCase() === "KHR" ? "KHR" : "USD";
    const baseUsd = toMoney(Number(plan.price_monthly) * months);
    const baseKhr = Math.round(baseUsd * platform.khrRate);

    // Allocate unique cent / riel suffix so incoming ABA alert auto-matches 100% accurately
    const { uniqueUsd, uniqueKhr } = await allocateUniqueAmount(baseUsd, baseKhr, chosenCurrency);
    const khqrAmount = chosenCurrency === "KHR" ? uniqueKhr : uniqueUsd;
    const txRef = generateTxRef("KMG-SUB");

    const khqr = buildBakongKHQR({
      merchantTag: platform.merchantTag,
      bakongAccountId: platform.bakongAccountId,
      bankAccountNumber: platform.bankAccountNumber,
      acquiringBank: platform.acquiringBank,
      merchantName: platform.merchantName,
      merchantCity: platform.merchantCity,
      amount: khqrAmount,
      currency: chosenCurrency,
      billNumber: txRef,
      storeLabel: "Kamong SaaS",
      terminalLabel: "SAAS-SUB",
      expirationMinutes: 30
    });

    const qrDataUrl = await generateQrDataUrl(khqr.qrString, { width: 340, errorCorrectionLevel: "M" });

    // Cancel old unsubmitted pending invoices for this restaurant
    await pool.query(
      `UPDATE subscriptions SET status = 'cancelled', updated_at = NOW()
       WHERE restaurant_id = $1 AND status = 'pending' AND receipt_url IS NULL`,
      [req.user.restaurantId]
    );

    const { rows } = await pool.query(
      `INSERT INTO subscriptions (
         restaurant_id, plan_id, status, payment_method, currency, billing_months,
         amount_paid, amount_khr, transaction_ref, khqr_md5, khqr_payload
       )
       VALUES ($1,$2,'pending','khqr',$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [
        req.user.restaurantId,
        plan.id,
        chosenCurrency,
        months,
        uniqueUsd,
        uniqueKhr,
        txRef,
        khqr.md5,
        khqr.qrString
      ]
    );

    const sub = rows[0];
    const botCfg = getBotConfig();

    return ok(
      res,
      {
        subscriptionId: sub.id,
        status: "pending",
        planCode: plan.code,
        planName: plan.name,
        billingMonths: months,
        currency: chosenCurrency,
        amountUsd: uniqueUsd,
        amountKhr: uniqueKhr,
        displayAmount: khqrAmount,
        transactionRef: txRef,
        bakongAccountId: khqr.bakongAccountId,
        bankAccountNumber: khqr.bankAccountNumber,
        acquiringBank: khqr.acquiringBank,
        merchantName: khqr.merchantName,
        merchantCity: khqr.merchantCity,
        abaPayLink: platform.abaPayLink,
        md5: khqr.md5,
        qrString: khqr.qrString,
        qrDataUrl,
        autoMatchEnabled: Boolean((botCfg.token && botCfg.channelId) || process.env.PAYMENT_WEBHOOK_SECRET),
        bakongApiEnabled: Boolean(String(process.env.BAKONG_API_TOKEN || "").trim())
      },
      "ABA KHQR invoice created with unique auto-match amount.",
      201
    );
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/subscriptions/:id/status — Polled by owner browser every 4s to detect instant auto-activation
router.get("/subscriptions/:id/status", authenticate, authorize("owner"), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT s.id, s.status, s.verified_by, s.starts_at, s.ends_at, r.slug AS restaurant_slug
       FROM subscriptions s
       JOIN restaurants r ON r.id = s.restaurant_id
       WHERE s.id = $1 AND s.restaurant_id = $2`,
      [req.params.id, req.user.restaurantId]
    );
    const sub = rows[0];
    if (!sub) return fail(res, 404, "NOT_FOUND", "Subscription invoice not found");
    return ok(res, {
      id: sub.id,
      status: sub.status,
      paid: sub.status === "active",
      verifiedBy: sub.verified_by || null,
      restaurantSlug: sub.restaurant_slug,
      endsAt: sub.ends_at
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/subscriptions/:id/verify-bakong — Optional Bakong Open API check
router.post("/subscriptions/:id/verify-bakong", authenticate, authorize("owner"), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT s.*, p.name AS plan_name FROM subscriptions s
       JOIN subscription_plans p ON p.id = s.plan_id
       WHERE s.id = $1 AND s.restaurant_id = $2`,
      [req.params.id, req.user.restaurantId]
    );
    const sub = rows[0];
    if (!sub) return fail(res, 404, "NOT_FOUND", "Subscription invoice not found");
    if (sub.status === "active") {
      return ok(res, { paid: true, status: "active", subscription: await getActiveSubscription(req.user.restaurantId) }, "Subscription is active");
    }
    const check = await verifyBakongTransactionByMd5(sub.khqr_md5);
    if (!check.enabled || !check.paid) {
      return ok(res, { paid: false, bakongApiEnabled: check.enabled, status: "pending", message: check.rawMessage });
    }
    const days = (sub.billing_months || 1) * 30;
    const txHash = check.transaction?.hash || sub.khqr_md5;
    await withTransaction(async (client) => {
      await client.query(`UPDATE subscriptions SET status = 'cancelled', updated_at = NOW() WHERE restaurant_id = $1 AND status = 'active' AND id <> $2`, [req.user.restaurantId, sub.id]);
      await client.query(`UPDATE subscriptions SET status = 'active', verified_by = 'bakong_open_api', bakong_tx_hash = $1, starts_at = NOW(), ends_at = NOW() + ($2 || ' days')::interval, updated_at = NOW() WHERE id = $3`, [txHash, String(days), sub.id]);
    });
    return ok(res, { paid: true, bakongApiEnabled: true, status: "active", subscription: await getActiveSubscription(req.user.restaurantId) }, "Payment verified");
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/subscriptions/:id/receipt — Upload transfer slip (also pushes to Admin Telegram with 1-Tap Approve/Reject)
router.post(
  "/subscriptions/:id/receipt",
  authenticate,
  authorize("owner"),
  uploadReceiptPhoto.single("receipt"),
  async (req, res, next) => {
    try {
      if (!req.file) return fail(res, 400, "VALIDATION_ERROR", "Please select a payment receipt image (JPG, PNG, or WEBP)");
      const receiptUrl = `/uploads/receipts/${req.file.filename}`;
      const notes = String(req.body?.paymentNotes || "").trim();

      const { rows } = await pool.query(
        `UPDATE subscriptions
         SET receipt_url = $1, payment_notes = $2, updated_at = NOW()
         WHERE id = $3 AND restaurant_id = $4 AND status = 'pending'
         RETURNING *`,
        [receiptUrl, notes, req.params.id, req.user.restaurantId]
      );
      if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Pending subscription invoice not found");

      const sub = rows[0];
      const [restRes, planRes] = await Promise.all([
        pool.query(`SELECT name, slug FROM restaurants WHERE id = $1`, [req.user.restaurantId]),
        pool.query(`SELECT name FROM subscription_plans WHERE id = $1`, [sub.plan_id])
      ]);

      // Push receipt image + 1-Tap Approve/Reject buttons to Admin Telegram (non-blocking)
      notifyReceiptToTelegram({
        subscription: sub,
        restaurant: restRes.rows[0],
        planName: planRes.rows[0]?.name || "Plan"
      }).catch((e) => console.warn("[Telegram Notify Error]:", e.message));

      return ok(
        res,
        { id: sub.id, status: sub.status, transaction_ref: sub.transaction_ref, receipt_url: sub.receipt_url },
        "Receipt uploaded and sent for fast verification."
      );
    } catch (err) {
      return next(err);
    }
  }
);

// POST /api/v1/webhooks/payment-alert — Android Notification Forwarder (MacroDroid/Tasker) -> Auto-Match Engine
router.post("/webhooks/payment-alert", async (req, res, next) => {
  try {
    const expectedSecret = String(process.env.PAYMENT_WEBHOOK_SECRET || "").trim();
    if (!expectedSecret) {
      return fail(res, 503, "WEBHOOK_NOT_CONFIGURED", "PAYMENT_WEBHOOK_SECRET is not set in .env");
    }
    const provided = String(req.headers["x-webhook-secret"] || req.query.secret || req.body?.secret || "").trim();
    if (provided !== expectedSecret) {
      return fail(res, 401, "UNAUTHORIZED", "Invalid webhook secret");
    }

    const alertText = String(req.body?.text || req.body?.message || req.body?.notification || "").trim();
    if (!alertText) {
      return fail(res, 400, "VALIDATION_ERROR", "text or message field is required");
    }

    const result = await processPaymentAlertText(alertText, "android_webhook_auto_match");
    return ok(res, result, result.matched ? "Subscription auto-matched and activated!" : result.reason);
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/admin/test-auto-match — Super Admin live test of Auto-Match parser
router.post("/admin/test-auto-match", authenticate, authorize("super_admin"), async (req, res, next) => {
  try {
    const text = String(req.body?.text || "").trim();
    if (!text) return fail(res, 400, "VALIDATION_ERROR", "text is required (e.g. '$49.01 paid by SOKHA')");
    const result = await processPaymentAlertText(text, "admin_auto_match_test");
    return ok(res, result, result.matched ? "Matched & activated subscription!" : result.reason);
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/platform-contact — Public Contact Kamong SaaS inquiry form
router.post("/platform-contact", async (req, res, next) => {
  try {
    const { senderName, senderEmail, senderPhone = "", restaurantName = "", message } = req.body || {};
    if (!senderName || !senderEmail || !message) {
      return fail(res, 400, "VALIDATION_ERROR", "Name, email, and message are required");
    }
    const { rows } = await pool.query(
      `INSERT INTO platform_inquiries (sender_name, sender_email, sender_phone, restaurant_name, message)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [
        String(senderName).trim(),
        String(senderEmail).trim().toLowerCase(),
        String(senderPhone).trim(),
        String(restaurantName).trim(),
        String(message).trim()
      ]
    );
    return ok(res, rows[0], "Thank you! Our Kamong team has received your inquiry.", 201);
  } catch (err) {
    return next(err);
  }
});

// ==================== SUPER ADMIN OVERVIEW & PAYMENT VERIFICATION QUEUE ====================
router.get("/admin/overview", authenticate, authorize("super_admin"), async (_req, res, next) => {
  try {
    const [restRes, mrrRes, orderRes, pendingRes, inqRes] = await Promise.all([
      pool.query(
        `SELECT r.id, r.name, r.slug, r.email, r.phone, r.is_active, r.created_at,
                s.status AS sub_status, s.ends_at, s.payment_method, s.verified_by,
                p.code AS plan_code, p.name AS plan_name, p.price_monthly,
                (SELECT COUNT(*)::int FROM tables t WHERE t.restaurant_id = r.id) AS table_count,
                (SELECT COUNT(*)::int FROM users u WHERE u.restaurant_id = r.id) AS staff_count,
                (SELECT COUNT(*)::int FROM orders o WHERE o.restaurant_id = r.id) AS order_count
         FROM restaurants r
         LEFT JOIN LATERAL (
           SELECT * FROM subscriptions
           WHERE restaurant_id = r.id AND status = 'active' AND ends_at > NOW()
           ORDER BY ends_at DESC LIMIT 1
         ) s ON TRUE
         LEFT JOIN subscription_plans p ON p.id = s.plan_id
         ORDER BY r.created_at DESC`
      ),
      pool.query(
        `SELECT COALESCE(SUM(p.price_monthly), 0) AS mrr,
                COUNT(DISTINCT s.restaurant_id)::int AS active_subscribers
         FROM subscriptions s
         JOIN subscription_plans p ON p.id = s.plan_id
         WHERE s.status = 'active' AND s.ends_at > NOW()`
      ),
      pool.query(
        `SELECT COUNT(*)::int AS total_orders, COALESCE(SUM(amount_paid), 0) AS platform_gmv FROM payments`
      ),
      pool.query(
        `SELECT s.id, s.restaurant_id, s.status, s.currency, s.billing_months, s.amount_paid,
                s.amount_khr, s.transaction_ref, s.khqr_md5, s.receipt_url, s.payment_notes, s.created_at,
                r.name AS restaurant_name, r.slug AS restaurant_slug, r.email AS restaurant_email, r.phone AS restaurant_phone,
                p.code AS plan_code, p.name AS plan_name
         FROM subscriptions s
         JOIN restaurants r ON r.id = s.restaurant_id
         JOIN subscription_plans p ON p.id = s.plan_id
         WHERE s.status = 'pending'
         ORDER BY (s.receipt_url IS NOT NULL) DESC, s.created_at DESC`
      ),
      pool.query(`SELECT * FROM platform_inquiries ORDER BY created_at DESC LIMIT 30`)
    ]);

    return ok(res, {
      kpis: {
        totalRestaurants: restRes.rows.length,
        activeSubscribers: mrrRes.rows[0].active_subscribers,
        pendingPayments: pendingRes.rows.length,
        monthlyRecurringRevenue: toMoney(mrrRes.rows[0].mrr),
        totalPaidOrders: orderRes.rows[0].total_orders,
        platformGmv: toMoney(orderRes.rows[0].platform_gmv)
      },
      pendingSubscriptions: pendingRes.rows.map((s) => ({ ...s, amount_paid: toMoney(s.amount_paid) })),
      platformInquiries: inqRes.rows,
      restaurants: restRes.rows.map((r) => ({ ...r, price_monthly: r.price_monthly ? toMoney(r.price_monthly) : 0 }))
    });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/v1/admin/subscriptions/:id/approve — Super Admin verifies Bakong payment and activates plan
router.patch("/admin/subscriptions/:id/approve", authenticate, authorize("super_admin"), async (req, res, next) => {
  try {
    const activated = await withTransaction(async (client) => {
      const sRes = await client.query(`SELECT * FROM subscriptions WHERE id = $1 FOR UPDATE`, [req.params.id]);
      const sub = sRes.rows[0];
      if (!sub) {
        const err = new Error("Subscription invoice not found");
        err.statusCode = 404;
        err.code = "NOT_FOUND";
        throw err;
      }
      if (sub.status !== "pending") {
        const err = new Error(`Subscription is already '${sub.status}'`);
        err.statusCode = 409;
        err.code = "CONFLICT";
        throw err;
      }

      const days = (sub.billing_months || 1) * 30;
      await client.query(
        `UPDATE subscriptions SET status = 'cancelled', updated_at = NOW()
         WHERE restaurant_id = $1 AND status = 'active' AND id <> $2`,
        [sub.restaurant_id, sub.id]
      );
      const up = await client.query(
        `UPDATE subscriptions
         SET status = 'active',
             verified_by = $1,
             starts_at = NOW(),
             ends_at = NOW() + ($2 || ' days')::interval,
             updated_at = NOW()
         WHERE id = $3 RETURNING *`,
        [`admin:${req.user.email}`, String(days), sub.id]
      );
      return up.rows[0];
    });

    return ok(res, activated, "Payment approved and restaurant subscription activated");
  } catch (err) {
    if (err.statusCode) return fail(res, err.statusCode, err.code || "ERROR", err.message);
    return next(err);
  }
});

// PATCH /api/v1/admin/subscriptions/:id/reject — Super Admin rejects invalid/unpaid slip
router.patch("/admin/subscriptions/:id/reject", authenticate, authorize("super_admin"), async (req, res, next) => {
  try {
    const reason = String(req.body?.reason || "Payment not verified in Bakong").trim();
    const { rows } = await pool.query(
      `UPDATE subscriptions
       SET status = 'rejected', payment_notes = $1, verified_by = $2, updated_at = NOW()
       WHERE id = $3 AND status = 'pending'
       RETURNING id, status, transaction_ref`,
      [reason, `admin:${req.user.email}`, req.params.id]
    );
    if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Pending subscription not found");
    return ok(res, rows[0], "Pending payment rejected");
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/v1/admin/restaurants/:id/toggle
router.patch("/admin/restaurants/:id/toggle", authenticate, authorize("super_admin"), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `UPDATE restaurants SET is_active = NOT is_active, updated_at = NOW()
       WHERE id = $1 RETURNING id, name, slug, is_active`,
      [req.params.id]
    );
    if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Restaurant not found");
    return ok(res, rows[0], `Restaurant ${rows[0].is_active ? "activated" : "suspended"}`);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
