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
  optionalAuth,
  authorize,
  getActiveSubscription,
  getLatestPendingSubscription,
  requireActiveSubscription
} = require("../middleware/auth");
const { uploadReceiptPhoto } = require("../middleware/upload");
const { notifyPendingCheckoutToTelegram, notifyReceiptToTelegram, sendTestTelegramMessage, processPaymentAlertText, sendAdminMessage, getBotConfig } = require("../services/telegramAutoMatch");

const router = express.Router();

let restLocColsEnsured = false;
async function ensureRestaurantLocationColumns() {
  if (restLocColsEnsured) return;
  try {
    await pool.query(`
      ALTER TABLE restaurants
        ADD COLUMN IF NOT EXISTS latitude NUMERIC(10, 7),
        ADD COLUMN IF NOT EXISTS longitude NUMERIC(10, 7),
        ADD COLUMN IF NOT EXISTS google_maps_url TEXT DEFAULT ''
    `);
    restLocColsEnsured = true;
  } catch (err) {
    console.warn("[SaaS] ensureRestaurantLocationColumns warning:", err.message);
  }
}

async function allocateUniqueAmount(baseUsd, baseKhr, currency, allowExactFirst = false) {
  const startStep = allowExactFirst ? 0 : 1;
  if (currency === "USD") {
    const usedRes = await pool.query(
      `SELECT amount_paid FROM subscriptions
       WHERE status = 'pending' AND currency = 'USD'
         AND created_at >= NOW() - INTERVAL '4 hours'`
    );
    const used = new Set(usedRes.rows.map((r) => Number(r.amount_paid).toFixed(2)));
    for (let cents = startStep; cents <= 99; cents++) {
      const candidate = Number((baseUsd + cents / 100).toFixed(2));
      if (candidate > 0 && !used.has(candidate.toFixed(2))) {
        return { uniqueUsd: candidate, uniqueKhr: baseKhr, suffix: cents };
      }
    }
    const fallbackCents = Math.floor(1 + Math.random() * 99);
    return { uniqueUsd: Number((baseUsd + fallbackCents / 100).toFixed(2)), uniqueKhr: baseKhr, suffix: fallbackCents };
  }

  const usedRes = await pool.query(
    `SELECT amount_khr FROM subscriptions
     WHERE status = 'pending' AND currency = 'KHR'
       AND created_at >= NOW() - INTERVAL '4 hours'`
  );
  const used = new Set(usedRes.rows.map((r) => String(r.amount_khr)));
  for (let delta = startStep; delta <= 99; delta++) {
    const candidate = Math.round(baseKhr + delta);
    if (candidate >= 100 && !used.has(String(candidate))) {
      return { uniqueUsd: baseUsd, uniqueKhr: candidate, suffix: delta };
    }
  }
  const fallbackDelta = Math.floor(1 + Math.random() * 99);
  return { uniqueUsd: baseUsd, uniqueKhr: Math.round(baseKhr + fallbackDelta), suffix: fallbackDelta };
}

/**
 * Validate a promo code against 14-day expiry, active flag, max_uses, and 1st-month eligibility.
 * Enforces $0.01 USD / 100 KHR minimum floor for non-100% discounts (e.g. 99.99% SORIYA & CHITTA),
 * and $0.00 FREE instant activation for 100% discounts (BEYOURLOVE).
 */
async function evaluatePromoCode(db, rawCode, plan, billingMonths, restaurantId, khrRate, forUpdate = false) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) return null;

  const lockSql = forUpdate ? " FOR UPDATE" : "";
  const { rows } = await db.query(
    `SELECT * FROM promo_codes WHERE UPPER(code) = $1${lockSql}`,
    [code]
  );
  const promo = rows[0];
  if (!promo) {
    const err = new Error(`Promo code '${code}' is not valid`);
    err.statusCode = 404;
    err.code = "INVALID_PROMO";
    throw err;
  }
  if (!promo.is_active) {
    const err = new Error(`Promo code '${promo.code}' is currently disabled`);
    err.statusCode = 400;
    err.code = "PROMO_DISABLED";
    throw err;
  }
  if (promo.expires_at && new Date(promo.expires_at).getTime() <= Date.now()) {
    const err = new Error(`Promo code '${promo.code}' has expired`);
    err.statusCode = 400;
    err.code = "PROMO_EXPIRED";
    throw err;
  }
  if (promo.max_uses !== null && promo.used_count >= promo.max_uses) {
    const err = new Error(`Promo code '${promo.code}' has reached its maximum redemption limit`);
    err.statusCode = 400;
    err.code = "PROMO_LIMIT_REACHED";
    throw err;
  }

  // Enforce First-Month-Only & 1 Promo per Restaurant
  if (restaurantId) {
    const rCheck = await db.query(
      `SELECT has_used_promo,
              EXISTS (
                SELECT 1 FROM subscriptions
                WHERE restaurant_id = $1 AND status IN ('active', 'expired')
              ) AS has_prior_sub
       FROM restaurants WHERE id = $1`,
      [restaurantId]
    );
    const info = rCheck.rows[0];
    if (info && info.has_used_promo) {
      const err = new Error("Your restaurant has already redeemed a promotion code.");
      err.statusCode = 409;
      err.code = "PROMO_ALREADY_USED";
      throw err;
    }
    if (promo.first_month_only && info && info.has_prior_sub) {
      const err = new Error(`Promo code '${promo.code}' is valid for your first subscription month only.`);
      err.statusCode = 409;
      err.code = "FIRST_MONTH_ONLY";
      throw err;
    }
  }

  const months = Math.max(1, Math.min(12, parseInt(billingMonths, 10) || 1));
  const monthlyUsd = toMoney(plan.price_monthly);
  const originalUsd = toMoney(monthlyUsd * months);
  const originalKhr = Math.round(originalUsd * khrRate);
  const discountPct = Number(promo.discount_percent);

  // Discount applies strictly to month 1 when first_month_only = true
  const remainingMonthsUsd = promo.first_month_only ? toMoney(monthlyUsd * Math.max(0, months - 1)) : 0;
  const discountableUsd = promo.first_month_only ? monthlyUsd : originalUsd;

  let month1FinalUsd = 0;
  let month1FinalKhr = 0;
  const is100Free = discountPct >= 100;

  if (is100Free) {
    month1FinalUsd = 0;
    month1FinalKhr = 0;
  } else {
    const rawUsd = discountableUsd * (1 - discountPct / 100);
    // Minimum payable floor ($0.01 USD / 100 KHR) so 99.99% codes (SORIYA / CHITTA) generate valid ABA KHQR
    month1FinalUsd = Math.max(0.01, Number(rawUsd.toFixed(2)));
    month1FinalKhr = Math.max(100, Math.round(rawUsd * khrRate));
  }

  const finalUsd = toMoney(month1FinalUsd + remainingMonthsUsd);
  const finalKhr = Math.round(month1FinalKhr + remainingMonthsUsd * khrRate);
  const isFree = finalUsd === 0 && finalKhr === 0;
  const msLeft = Math.max(0, new Date(promo.expires_at).getTime() - Date.now());
  const daysRemaining = Math.ceil(msLeft / (1000 * 60 * 60 * 24));

  return {
    id: promo.id,
    code: promo.code,
    description: promo.description || "",
    discountPercent: discountPct,
    firstMonthOnly: promo.first_month_only,
    expiresAt: promo.expires_at,
    daysRemaining,
    originalUsd,
    originalKhr,
    finalUsd,
    finalKhr,
    savingsUsd: toMoney(Math.max(0, originalUsd - finalUsd)),
    isFree
  };
}

// POST /api/v1/promos/validate — Public / Owner live promo preview before checkout
router.post("/promos/validate", optionalAuth, async (req, res, next) => {
  try {
    const { code, planCode = "pro", billingMonths = 1 } = req.body || {};
    if (!code) return fail(res, 400, "VALIDATION_ERROR", "Please enter a promo code");

    const planRes = await pool.query(`SELECT * FROM subscription_plans WHERE code = $1`, [String(planCode).toLowerCase()]);
    const plan = planRes.rows[0];
    if (!plan) return fail(res, 404, "NOT_FOUND", "Subscription plan not found");

    const platform = resolvePlatformKhqrConfig();
    const restaurantId = req.user?.restaurantId || null;
    const result = await evaluatePromoCode(pool, code, plan, billingMonths, restaurantId, platform.khrRate, false);

    return ok(
      res,
      {
        ...result,
        planCode: plan.code,
        planName: plan.name
      },
      result.isFree
        ? `Promo '${result.code}' applied: 1st month is 100% FREE!`
        : `Promo '${result.code}' applied: ${result.discountPercent}% off 1st month!`
    );
  } catch (err) {
    if (err.statusCode) return fail(res, err.statusCode, err.code || "INVALID_PROMO", err.message);
    return next(err);
  }
});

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
              r.address, r.latitude, r.longitude, r.google_maps_url, r.opening_hours, r.primary_color,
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
    await ensureRestaurantLocationColumns();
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
    await ensureRestaurantLocationColumns();
    const {
      name, tagline, description, phone, email, address, openingHours, primaryColor,
      latitude, longitude, googleMapsUrl,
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

    const latProvided = latitude !== undefined;
    const latNum = latitude !== null && latitude !== "" ? Number(latitude) : null;
    const latClean = latProvided && Number.isFinite(latNum) ? latNum : null;

    const lngProvided = longitude !== undefined;
    const lngNum = longitude !== null && longitude !== "" ? Number(longitude) : null;
    const lngClean = lngProvided && Number.isFinite(lngNum) ? lngNum : null;

    const mapUrlProvided = googleMapsUrl !== undefined;
    const mapUrlClean = mapUrlProvided ? String(googleMapsUrl || "").trim() : null;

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
           latitude = CASE WHEN $19::boolean THEN $20::numeric ELSE latitude END,
           longitude = CASE WHEN $21::boolean THEN $22::numeric ELSE longitude END,
           google_maps_url = CASE WHEN $23::boolean THEN $24 ELSE google_maps_url END,
           updated_at = NOW()
       WHERE id = $25
       RETURNING *`,
      [
        name || null, tagline || null, description || null, phone || null, email || null,
        address || null, openingHours || null, primaryColor || null,
        bakongAccountId ? String(bakongAccountId).trim() : null,
        validTag, bankAccProvided, bankAccClean, acqBankProvided, acqBankClean,
        khqrMerchantName ? String(khqrMerchantName).trim().slice(0, 25) : null,
        khqrMerchantCity ? String(khqrMerchantCity).trim().slice(0, 15) : null,
        validCurrency, rateVal,
        latProvided, latClean,
        lngProvided, lngClean,
        mapUrlProvided, mapUrlClean,
        req.user.restaurantId
      ]
    );
    return ok(res, rows[0], "Restaurant profile, location & KHQR settings saved");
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
    const [active, pending, tablesCount, staffCount, history, restFlags] = await Promise.all([
      getActiveSubscription(restaurantId),
      getLatestPendingSubscription(restaurantId),
      pool.query(`SELECT COUNT(*)::int AS cnt FROM tables WHERE restaurant_id = $1`, [restaurantId]),
      pool.query(`SELECT COUNT(*)::int AS cnt FROM users WHERE restaurant_id = $1 AND is_active = TRUE`, [restaurantId]),
      pool.query(
        `SELECT s.id, s.status, s.payment_method, s.currency, s.billing_months, s.amount_paid,
                s.original_amount_usd, s.promo_code, s.discount_percent, s.amount_khr, s.transaction_ref, s.receipt_url, s.verified_by,
                s.starts_at, s.ends_at, s.created_at,
                p.code AS plan_code, p.name AS plan_name
         FROM subscriptions s
         JOIN subscription_plans p ON p.id = s.plan_id
         WHERE s.restaurant_id = $1
         ORDER BY s.created_at DESC LIMIT 20`,
        [restaurantId]
      ),
      pool.query(`SELECT has_used_promo FROM restaurants WHERE id = $1`, [restaurantId])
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
      hasUsedPromo: Boolean(restFlags.rows[0]?.has_used_promo),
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

// POST /api/v1/subscriptions/initiate — Supports Promo Codes (KAMONG 99%, SORIYA/CHITTA 99.99% min $0.01, BEYOURLOVE 100% FREE instant!)
router.post("/subscriptions/initiate", authenticate, authorize("owner"), async (req, res, next) => {
  try {
    const { planCode, billingMonths = 1, currency, promoCode = "" } = req.body || {};
    if (!planCode) return fail(res, 400, "VALIDATION_ERROR", "planCode ('starter', 'pro', or 'enterprise') is required");

    const months = Math.max(1, Math.min(12, parseInt(billingMonths, 10) || 1));
    const planRes = await pool.query(`SELECT * FROM subscription_plans WHERE code = $1`, [String(planCode).toLowerCase()]);
    const plan = planRes.rows[0];
    if (!plan) return fail(res, 404, "NOT_FOUND", "Subscription plan not found");

    const platform = resolvePlatformKhqrConfig();
    const chosenCurrency = String(currency || platform.defaultCurrency || "USD").toUpperCase() === "KHR" ? "KHR" : "USD";
    const baseUsd = toMoney(Number(plan.price_monthly) * months);
    const baseKhr = Math.round(baseUsd * platform.khrRate);

    let promoResult = null;
    if (String(promoCode || "").trim()) {
      promoResult = await evaluatePromoCode(pool, promoCode, plan, months, req.user.restaurantId, platform.khrRate, false);
    }

    // Case A: 100% Free Promo (e.g. BEYOURLOVE) -> Activate IMMEDIATELY inside ACID transaction!
    if (promoResult && promoResult.isFree) {
      const txRef = generateTxRef(`PROMO-${promoResult.code}`);
      const activated = await withTransaction(async (client) => {
        const lockedPromo = await evaluatePromoCode(client, promoCode, plan, months, req.user.restaurantId, platform.khrRate, true);
        if (!lockedPromo || !lockedPromo.isFree) {
          const e = new Error("Promo code is no longer valid for free activation");
          e.statusCode = 409;
          e.code = "INVALID_PROMO";
          throw e;
        }

        await client.query(
          `UPDATE subscriptions SET status = 'cancelled', updated_at = NOW()
           WHERE restaurant_id = $1 AND status IN ('active', 'pending')`,
          [req.user.restaurantId]
        );

        const days = months * 30;
        const subRes = await client.query(
          `INSERT INTO subscriptions (
             restaurant_id, plan_id, status, payment_method, currency, billing_months,
             original_amount_usd, promo_code, discount_percent, amount_paid, amount_khr,
             transaction_ref, verified_by, starts_at, ends_at
           )
           VALUES ($1,$2,'active','promo_free',$3,$4,$5,$6,$7,0.00,0,$8,$9,NOW(),NOW() + ($10 || ' days')::interval)
           RETURNING *`,
          [
            req.user.restaurantId,
            plan.id,
            chosenCurrency,
            months,
            baseUsd,
            lockedPromo.code,
            lockedPromo.discountPercent,
            txRef,
            `promo:${lockedPromo.code}`,
            String(days)
          ]
        );

        await client.query(
          `UPDATE promo_codes SET used_count = used_count + 1, updated_at = NOW() WHERE id = $1`,
          [lockedPromo.id]
        );
        await client.query(
          `UPDATE restaurants SET has_used_promo = TRUE, updated_at = NOW() WHERE id = $1`,
          [req.user.restaurantId]
        );

        const rInfo = (await client.query(`SELECT name, slug FROM restaurants WHERE id = $1`, [req.user.restaurantId])).rows[0];
        return { sub: subRes.rows[0], restaurant: rInfo, promo: lockedPromo };
      });
      // Slip-only Telegram mode: only uploaded receipt slips trigger Telegram payment notifications.

      const activeSub = await getActiveSubscription(req.user.restaurantId);
      return ok(
        res,
        {
          subscriptionId: activated.sub.id,
          status: "active",
          paid: true,
          activatedImmediately: true,
          planCode: plan.code,
          planName: plan.name,
          promoCode: activated.promo.code,
          discountPercent: activated.promo.discountPercent,
          originalAmountUsd: baseUsd,
          amountUsd: 0,
          amountKhr: 0,
          transactionRef: txRef,
          restaurantSlug: activated.restaurant?.slug || "",
          subscription: activeSub
        },
        `Promo '${activated.promo.code}' applied! Your ${plan.name} plan is now active for 30 days.`,
        201
      );
    }

    // Case B: Regular Paid OR Discounted Paid Promo (KAMONG 99%, SORIYA/CHITTA 99.99% floor $0.01/100 KHR)
    const targetUsd = promoResult ? promoResult.finalUsd : baseUsd;
    const targetKhr = promoResult ? promoResult.finalKhr : baseKhr;
    const allowExactFirst = Boolean(promoResult);

    const { uniqueUsd, uniqueKhr } = await allocateUniqueAmount(targetUsd, targetKhr, chosenCurrency, allowExactFirst);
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

    await pool.query(
      `UPDATE subscriptions SET status = 'cancelled', updated_at = NOW()
       WHERE restaurant_id = $1 AND status = 'pending' AND receipt_url IS NULL`,
      [req.user.restaurantId]
    );

    const { rows } = await pool.query(
      `INSERT INTO subscriptions (
         restaurant_id, plan_id, status, payment_method, currency, billing_months,
         original_amount_usd, promo_code, discount_percent,
         amount_paid, amount_khr, transaction_ref, khqr_md5, khqr_payload
       )
       VALUES ($1,$2,'pending','khqr',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [
        req.user.restaurantId,
        plan.id,
        chosenCurrency,
        months,
        baseUsd,
        promoResult ? promoResult.code : null,
        promoResult ? promoResult.discountPercent : 0,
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
        paid: false,
        activatedImmediately: false,
        planCode: plan.code,
        planName: plan.name,
        billingMonths: months,
        currency: chosenCurrency,
        originalAmountUsd: baseUsd,
        originalAmountKhr: baseKhr,
        promoCode: promoResult ? promoResult.code : null,
        discountPercent: promoResult ? promoResult.discountPercent : 0,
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
      promoResult
        ? `Promo '${promoResult.code}' (${promoResult.discountPercent}% off) applied! Scan ABA KHQR to pay.`
        : "ABA KHQR invoice created with unique auto-match amount.",
      201
    );
  } catch (err) {
    if (err.statusCode) return fail(res, err.statusCode, err.code || "ERROR", err.message);
    return next(err);
  }
});

// GET /api/v1/subscriptions/:id/status — Polled by owner browser every 4s to detect instant auto-activation
router.get("/subscriptions/:id/status", authenticate, authorize("owner"), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT s.id, s.status, s.verified_by, s.starts_at, s.ends_at, s.khqr_md5, s.billing_months, s.promo_code, r.slug AS restaurant_slug
       FROM subscriptions s
       JOIN restaurants r ON r.id = s.restaurant_id
       WHERE s.id = $1 AND s.restaurant_id = $2`,
      [req.params.id, req.user.restaurantId]
    );
    let sub = rows[0];
    if (!sub) return fail(res, 404, "NOT_FOUND", "Subscription invoice not found");

    // Optional Bakong Open API check (runs silently only if BAKONG_API_TOKEN is configured)
    if (sub.status === "pending" && sub.khqr_md5 && String(process.env.BAKONG_API_TOKEN || "").trim()) {
      try {
        const check = await verifyBakongTransactionByMd5(sub.khqr_md5);
        if (check.enabled && check.paid) {
          const days = (sub.billing_months || 1) * 30;
          const txHash = check.transaction?.hash || sub.khqr_md5;
          await withTransaction(async (client) => {
            await client.query(
              `UPDATE subscriptions SET status = 'cancelled', updated_at = NOW() WHERE restaurant_id = $1 AND status = 'active' AND id <> $2`,
              [req.user.restaurantId, sub.id]
            );
            const up = await client.query(
              `UPDATE subscriptions SET status = 'active', verified_by = 'bakong_open_api', bakong_tx_hash = $1, starts_at = NOW(), ends_at = NOW() + ($2 || ' days')::interval, updated_at = NOW() WHERE id = $3 AND status = 'pending' RETURNING *`,
              [txHash, String(days), sub.id]
            );
            if (up.rows[0]) {
              sub = { ...sub, status: "active", verified_by: "bakong_open_api", starts_at: up.rows[0].starts_at, ends_at: up.rows[0].ends_at };
              if (sub.promo_code) {
                await client.query(`UPDATE promo_codes SET used_count = used_count + 1, updated_at = NOW() WHERE UPPER(code) = UPPER($1)`, [sub.promo_code]);
                await client.query(`UPDATE restaurants SET has_used_promo = TRUE, updated_at = NOW() WHERE id = $1`, [req.user.restaurantId]);
              }
            }
          });
        }
      } catch (_bakongErr) {
        // Keep Bakong strictly optional — never block status polling if Bakong returns 403/timeout
      }
    }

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
      if (sub.promo_code) {
        await client.query(`UPDATE promo_codes SET used_count = used_count + 1, updated_at = NOW() WHERE UPPER(code) = UPPER($1)`, [sub.promo_code]);
        await client.query(`UPDATE restaurants SET has_used_promo = TRUE, updated_at = NOW() WHERE id = $1`, [sub.restaurant_id]);
      }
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


// ==================== SUPER ADMIN PROMO CODE MANAGEMENT ====================
router.get("/admin/promos", authenticate, authorize("super_admin"), async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, code, description, discount_percent, first_month_only, max_uses, used_count,
              is_active, expires_at, created_at
       FROM promo_codes
       ORDER BY created_at ASC`
    );
    const now = Date.now();
    return ok(
      res,
      rows.map((p) => {
        const expMs = new Date(p.expires_at).getTime();
        const isExpired = expMs <= now;
        const daysLeft = isExpired ? 0 : Math.ceil((expMs - now) / (1000 * 60 * 60 * 24));
        return {
          id: p.id,
          code: p.code,
          description: p.description || "",
          discountPercent: Number(p.discount_percent),
          firstMonthOnly: p.first_month_only,
          maxUses: p.max_uses,
          usedCount: p.used_count,
          isActive: p.is_active,
          isExpired,
          daysLeft,
          expiresAt: p.expires_at,
          createdAt: p.created_at
        };
      })
    );
  } catch (err) {
    return next(err);
  }
});

router.post("/admin/promos", authenticate, authorize("super_admin"), async (req, res, next) => {
  try {
    const { code, description = "", discountPercent, validDays = 14, maxUses = null, firstMonthOnly = true } = req.body || {};
    const cleanCode = String(code || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
    const disc = Number(discountPercent);
    const days = Math.max(1, Math.min(365, parseInt(validDays, 10) || 14));
    const maxU = maxUses !== "" && maxUses !== null && maxUses !== undefined ? Math.max(1, parseInt(maxUses, 10)) : null;

    if (!cleanCode || cleanCode.length < 3) {
      return fail(res, 400, "VALIDATION_ERROR", "Promo code must be at least 3 letters/numbers");
    }
    if (!Number.isFinite(disc) || disc <= 0 || disc > 100) {
      return fail(res, 400, "VALIDATION_ERROR", "discountPercent must be between 0.01 and 100");
    }

    const { rows } = await pool.query(
      `INSERT INTO promo_codes (code, description, discount_percent, first_month_only, max_uses, is_active, expires_at)
       VALUES ($1, $2, $3, $4, $5, TRUE, NOW() + ($6 || ' days')::interval)
       RETURNING *`,
      [cleanCode, String(description).trim() || `${disc}% off first month`, disc, Boolean(firstMonthOnly), maxU, String(days)]
    );
    return ok(res, rows[0], `Promo code '${cleanCode}' created (valid ${days} days)`, 201);
  } catch (err) {
    if (err.code === "23505") return fail(res, 409, "CONFLICT", "A promo code with that name already exists");
    return next(err);
  }
});

router.patch("/admin/promos/:id", authenticate, authorize("super_admin"), async (req, res, next) => {
  try {
    const { isActive, extendDays, maxUses } = req.body || {};
    const extDays = extendDays ? Math.max(1, Math.min(365, parseInt(extendDays, 10))) : null;
    const hasMax = maxUses !== undefined;
    const maxVal = hasMax && maxUses !== "" && maxUses !== null ? Math.max(1, parseInt(maxUses, 10)) : null;

    const { rows } = await pool.query(
      `UPDATE promo_codes
       SET is_active = COALESCE($1, is_active),
           expires_at = CASE WHEN $2::int IS NOT NULL THEN GREATEST(NOW(), expires_at) + ($2::text || ' days')::interval ELSE expires_at END,
           max_uses = CASE WHEN $3::boolean THEN $4 ELSE max_uses END,
           updated_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [
        isActive !== undefined ? Boolean(isActive) : null,
        extDays,
        hasMax,
        maxVal,
        req.params.id
      ]
    );
    if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Promo code not found");
    return ok(res, rows[0], extDays ? `Extended '${rows[0].code}' by +${extDays} days` : `Promo code '${rows[0].code}' updated`);
  } catch (err) {
    return next(err);
  }
});

router.delete("/admin/promos/:id", authenticate, authorize("super_admin"), async (req, res, next) => {
  try {
    const { rows } = await pool.query(`DELETE FROM promo_codes WHERE id = $1 RETURNING code`, [req.params.id]);
    if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Promo code not found");
    return ok(res, rows[0], `Promo code '${rows[0].code}' deleted`);
  } catch (err) {
    return next(err);
  }
});

router.post("/admin/telegram/test", authenticate, authorize("super_admin", "owner"), async (req, res) => {
  try {
    const result = await sendTestTelegramMessage(`${req.user.name} (${req.user.role})`);
    if (!result.ok) {
      return fail(res, 502, "TELEGRAM_ERROR", result.error || result.telegramResponse?.description || "Telegram sendMessage failed");
    }
    return ok(res, result, "Test message sent to Telegram successfully");
  } catch (err) {
    return fail(res, 502, "TELEGRAM_NETWORK_ERROR", `Telegram request failed: ${err.code || err.message}`);
  }
});

module.exports = router;

