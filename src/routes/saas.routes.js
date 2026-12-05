const express = require("express");
const { pool, withTransaction } = require("../config/db");
const { ok, fail, generateTxRef, toMoney } = require("../utils/response");
const { authenticate, authorize, getActiveSubscription } = require("../middleware/auth");

const router = express.Router();

// GET /api/v1/plans — Public subscription tiers
router.get("/plans", async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, code, name, description, price_monthly, max_tables, max_staff,
              has_inventory, has_finance_reports, has_custom_branding, features
       FROM subscription_plans
       ORDER BY price_monthly ASC`
    );
    const data = rows.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      description: p.description,
      priceMonthly: toMoney(p.price_monthly),
      maxTables: p.max_tables,
      maxStaff: p.max_staff,
      hasInventory: p.has_inventory,
      hasFinanceReports: p.has_finance_reports,
      hasCustomBranding: p.has_custom_branding,
      features: p.features || []
    }));
    return ok(res, data);
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/restaurants/public — Active subscribed restaurants for public customer site
router.get("/restaurants/public", async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT DISTINCT ON (r.id)
              r.id, r.name, r.slug, r.tagline, r.description, r.phone, r.email,
              r.address, r.opening_hours, r.primary_color,
              p.code AS plan_code, p.name AS plan_name
       FROM restaurants r
       JOIN subscriptions s ON s.restaurant_id = r.id AND s.status IN ('active', 'trial') AND s.ends_at > NOW()
       JOIN subscription_plans p ON p.id = s.plan_id
       WHERE r.is_active = TRUE
       ORDER BY r.id, s.ends_at DESC`
    );
    return ok(res, rows);
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/restaurants/public/:slug — Restaurant details for public site
router.get("/restaurants/public/:slug", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT r.id, r.name, r.slug, r.tagline, r.description, r.phone, r.email,
              r.address, r.opening_hours, r.primary_color, r.is_active
       FROM restaurants r
       WHERE r.slug = $1`,
      [req.params.slug.toLowerCase()]
    );
    const restaurant = rows[0];
    if (!restaurant || !restaurant.is_active) {
      return fail(res, 404, "NOT_FOUND", "Restaurant not found");
    }
    const subscription = await getActiveSubscription(restaurant.id);
    return ok(res, {
      ...restaurant,
      hasActiveSubscription: Boolean(subscription),
      planName: subscription ? subscription.plan_name : null
    });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/v1/restaurants/current — Owner updates restaurant info & branding
router.patch("/restaurants/current", authenticate, authorize("owner"), async (req, res, next) => {
  try {
    const {
      name,
      tagline,
      description,
      phone,
      email,
      address,
      openingHours,
      primaryColor,
      bakongAccountId,
      khqrTag,
      khqrBankAccount,
      khqrAcquiringBank,
      khqrMerchantName,
      khqrMerchantCity,
      khqrCurrency,
      khrExchangeRate
    } = req.body || {};

    const validTag = khqrTag && ["29", "30"].includes(String(khqrTag).trim()) ? String(khqrTag).trim() : null;
    const validCurrency = khqrCurrency && ["USD", "KHR"].includes(String(khqrCurrency).toUpperCase())
      ? String(khqrCurrency).toUpperCase()
      : null;
    const rateVal = khrExchangeRate ? Math.max(100, parseInt(khrExchangeRate, 10) || 4100) : null;

    // Allow explicitly clearing bank account / acquiring bank when switching to Bakong Wallet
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
        name || null,
        tagline || null,
        description || null,
        phone || null,
        email || null,
        address || null,
        openingHours || null,
        primaryColor || null,
        bakongAccountId ? String(bakongAccountId).trim() : null,
        validTag,
        bankAccProvided,
        bankAccClean,
        acqBankProvided,
        acqBankClean,
        khqrMerchantName ? String(khqrMerchantName).trim().slice(0, 25) : null,
        khqrMerchantCity ? String(khqrMerchantCity).trim().slice(0, 15) : null,
        validCurrency,
        rateVal,
        req.user.restaurantId
      ]
    );
    return ok(res, rows[0], "Restaurant profile & Bank KHQR settings updated");
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/subscriptions/current — Owner's current plan, usage & history
router.get("/subscriptions/current", authenticate, authorize("owner", "cashier", "kitchen"), async (req, res, next) => {
  try {
    const restaurantId = req.user.restaurantId;
    const active = await getActiveSubscription(restaurantId);
    const restRow = (await pool.query(`SELECT has_used_trial FROM restaurants WHERE id = $1`, [restaurantId])).rows[0];

    const [tablesCount, staffCount, history] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS cnt FROM tables WHERE restaurant_id = $1`, [restaurantId]),
      pool.query(`SELECT COUNT(*)::int AS cnt FROM users WHERE restaurant_id = $1 AND is_active = TRUE`, [restaurantId]),
      pool.query(
        `SELECT s.id, s.status, s.payment_method, s.amount_paid, s.transaction_ref,
                s.starts_at, s.ends_at, s.created_at,
                p.code AS plan_code, p.name AS plan_name
         FROM subscriptions s
         JOIN subscription_plans p ON p.id = s.plan_id
         WHERE s.restaurant_id = $1
         ORDER BY s.created_at DESC
         LIMIT 20`,
        [restaurantId]
      )
    ]);

    return ok(res, {
      active,
      canStartTrial: !active && !(restRow && restRow.has_used_trial),
      hasUsedTrial: Boolean(restRow && restRow.has_used_trial),
      usage: {
        tablesUsed: tablesCount.rows[0].cnt,
        staffUsed: staffCount.rows[0].cnt
      },
      history: history.rows.map((h) => ({
        ...h,
        amount_paid: toMoney(h.amount_paid)
      }))
    });
  } catch (err) {
    return next(err);
  }
});


// POST /api/v1/subscriptions/start-trial
router.post("/subscriptions/start-trial", authenticate, authorize("owner"), async (req, res, next) => {
  try {
    const result = await withTransaction(async (client) => {
      const restRes = await client.query(`SELECT id, name, has_used_trial FROM restaurants WHERE id = $1 FOR UPDATE`, [req.user.restaurantId]);
      const rest = restRes.rows[0];
      if (!rest) { const e = new Error("Restaurant not found"); e.statusCode = 404; e.code = "NOT_FOUND"; throw e; }
      if (rest.has_used_trial) { const e = new Error("This restaurant has already used its 7-day Pro free trial."); e.statusCode = 409; e.code = "TRIAL_ALREADY_USED"; throw e; }
      const proPlan = (await client.query(`SELECT * FROM subscription_plans WHERE code = 'pro'`)).rows[0];
      await client.query(`UPDATE subscriptions SET status = 'cancelled' WHERE restaurant_id = $1 AND status IN ('active', 'trial')`, [rest.id]);
      const txRef = generateTxRef("TRIAL7D");
      const subRes = await client.query(
        `INSERT INTO subscriptions (restaurant_id, plan_id, status, payment_method, amount_paid, transaction_ref, starts_at, ends_at)
         VALUES ($1, $2, 'trial', 'trial', 0.00, $3, NOW(), NOW() + INTERVAL '7 days') RETURNING *`,
        [rest.id, proPlan.id, txRef]
      );
      await client.query(`UPDATE restaurants SET has_used_trial = TRUE, updated_at = NOW() WHERE id = $1`, [rest.id]);
      return { subscription: subRes.rows[0], plan: proPlan };
    });
    const active = await getActiveSubscription(req.user.restaurantId);
    return ok(res, { subscription: active, transactionRef: result.subscription.transaction_ref }, "🎉 7-Day Free Pro Trial activated!", 201);
  } catch (err) {
    if (err.statusCode) return fail(res, err.statusCode, err.code || "ERROR", err.message);
    return next(err);
  }
});

// POST /api/v1/subscriptions/checkout — Simulated KHQR / Card subscription activation or upgrade
router.post("/subscriptions/checkout", authenticate, authorize("owner"), async (req, res, next) => {
  try {
    const { planCode, paymentMethod = "khqr", billingMonths = 1 } = req.body || {};
    const validMethods = ["khqr", "card", "bank_transfer"];
    const months = Math.max(1, Math.min(12, parseInt(billingMonths, 10) || 1));

    if (!planCode) {
      return fail(res, 400, "VALIDATION_ERROR", "planCode ('starter', 'pro', or 'enterprise') is required");
    }
    if (!validMethods.includes(paymentMethod)) {
      return fail(res, 400, "VALIDATION_ERROR", "paymentMethod must be 'khqr', 'card', or 'bank_transfer'");
    }

    const result = await withTransaction(async (client) => {
      const planRes = await client.query(
        `SELECT * FROM subscription_plans WHERE code = $1`,
        [String(planCode).toLowerCase()]
      );
      const plan = planRes.rows[0];
      if (!plan) {
        const err = new Error("Subscription plan not found");
        err.statusCode = 404;
        err.code = "NOT_FOUND";
        throw err;
      }

      // Mark previous active subscriptions as cancelled (upgrade/renewal switch)
      await client.query(
        `UPDATE subscriptions
         SET status = 'cancelled'
         WHERE restaurant_id = $1 AND status IN ('active', 'trial')`,
        [req.user.restaurantId]
      );

      const amountPaid = toMoney(Number(plan.price_monthly) * months);
      const txRef = generateTxRef("KHQR");
      const days = months * 30;

      const subRes = await client.query(
        `INSERT INTO subscriptions
           (restaurant_id, plan_id, status, payment_method, amount_paid, transaction_ref, starts_at, ends_at)
         VALUES ($1, $2, 'active', $3, $4, $5, NOW(), NOW() + ($6 || ' days')::interval)
         RETURNING *`,
        [req.user.restaurantId, plan.id, paymentMethod, amountPaid, txRef, String(days)]
      );

      return { subscription: subRes.rows[0], plan };
    });

    const active = await getActiveSubscription(req.user.restaurantId);
    return ok(
      res,
      {
        subscription: active,
        transactionRef: result.subscription.transaction_ref,
        amountPaid: toMoney(result.subscription.amount_paid)
      },
      `Activated ${result.plan.name} subscription successfully!`,
      201
    );
  } catch (err) {
    if (err.statusCode) return fail(res, err.statusCode, err.code || "ERROR", err.message);
    return next(err);
  }
});

// GET /api/v1/admin/overview — Super Admin SaaS Dashboard
router.get("/admin/overview", authenticate, authorize("super_admin"), async (_req, res, next) => {
  try {
    const [restRes, mrrRes, orderRes] = await Promise.all([
      pool.query(
        `SELECT r.id, r.name, r.slug, r.email, r.phone, r.is_active, r.created_at,
                s.status AS sub_status, s.ends_at, s.payment_method,
                p.code AS plan_code, p.name AS plan_name, p.price_monthly,
                (SELECT COUNT(*)::int FROM tables t WHERE t.restaurant_id = r.id) AS table_count,
                (SELECT COUNT(*)::int FROM users u WHERE u.restaurant_id = r.id) AS staff_count,
                (SELECT COUNT(*)::int FROM orders o WHERE o.restaurant_id = r.id) AS order_count
         FROM restaurants r
         LEFT JOIN LATERAL (
           SELECT * FROM subscriptions
           WHERE restaurant_id = r.id AND status IN ('active', 'trial') AND ends_at > NOW()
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
         WHERE s.status IN ('active', 'trial') AND s.ends_at > NOW()`
      ),
      pool.query(
        `SELECT COUNT(*)::int AS total_orders,
                COALESCE(SUM(amount_paid), 0) AS platform_gmv
         FROM payments`
      )
    ]);

    return ok(res, {
      kpis: {
        totalRestaurants: restRes.rows.length,
        activeSubscribers: mrrRes.rows[0].active_subscribers,
        monthlyRecurringRevenue: toMoney(mrrRes.rows[0].mrr),
        totalPaidOrders: orderRes.rows[0].total_orders,
        platformGmv: toMoney(orderRes.rows[0].platform_gmv)
      },
      restaurants: restRes.rows.map((r) => ({
        ...r,
        price_monthly: r.price_monthly ? toMoney(r.price_monthly) : 0
      }))
    });
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/v1/admin/restaurants/:id/toggle — Super Admin suspend/activate restaurant
router.patch("/admin/restaurants/:id/toggle", authenticate, authorize("super_admin"), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `UPDATE restaurants
       SET is_active = NOT is_active, updated_at = NOW()
       WHERE id = $1
       RETURNING id, name, slug, is_active`,
      [req.params.id]
    );
    if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Restaurant not found");
    return ok(res, rows[0], `Restaurant ${rows[0].is_active ? "activated" : "suspended"}`);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
