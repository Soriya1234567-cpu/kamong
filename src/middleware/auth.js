const jwt = require("jsonwebtoken");
const { pool } = require("../config/db");
const { fail } = require("../utils/response");

const JWT_SECRET = process.env.JWT_SECRET || "kamong_dev_secret_change_me";

async function getActiveSubscription(restaurantId) {
  if (!restaurantId) return null;
  const { rows } = await pool.query(
    `SELECT s.id, s.restaurant_id, s.status, s.payment_method, s.currency, s.billing_months,
            s.amount_paid, s.amount_khr, s.transaction_ref, s.khqr_md5, s.receipt_url,
            s.verified_by, s.starts_at, s.ends_at,
            p.id AS plan_id, p.code AS plan_code, p.name AS plan_name,
            p.price_monthly, p.max_tables, p.max_staff,
            p.has_inventory, p.has_finance_reports, p.has_custom_branding, p.features
     FROM subscriptions s
     JOIN subscription_plans p ON p.id = s.plan_id
     WHERE s.restaurant_id = $1
       AND s.status = 'active'
       AND s.ends_at > NOW()
     ORDER BY s.ends_at DESC
     LIMIT 1`,
    [restaurantId]
  );
  if (!rows[0]) return null;
  const sub = rows[0];
  const msLeft = Math.max(0, new Date(sub.ends_at).getTime() - Date.now());
  sub.days_remaining = Math.ceil(msLeft / (1000 * 60 * 60 * 24));
  return sub;
}

async function getLatestPendingSubscription(restaurantId) {
  if (!restaurantId) return null;
  const { rows } = await pool.query(
    `SELECT s.id, s.restaurant_id, s.status, s.payment_method, s.currency, s.billing_months,
            s.original_amount_usd, s.promo_code, s.discount_percent, s.amount_paid, s.amount_khr, s.transaction_ref, s.khqr_md5, s.khqr_payload,
            s.receipt_url, s.payment_notes, s.created_at,
            p.code AS plan_code, p.name AS plan_name, p.price_monthly
     FROM subscriptions s
     JOIN subscription_plans p ON p.id = s.plan_id
     WHERE s.restaurant_id = $1 AND s.status = 'pending'
     ORDER BY s.created_at DESC
     LIMIT 1`,
    [restaurantId]
  );
  return rows[0] || null;
}

async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    if (!authHeader.startsWith("Bearer ")) {
      return fail(res, 401, "UNAUTHORIZED", "Missing or invalid Authorization Bearer token");
    }
    const decoded = jwt.verify(authHeader.slice(7).trim(), JWT_SECRET);
    if (decoded.type === "customer") {
      return fail(res, 403, "FORBIDDEN_ROLE", "Customer accounts cannot access staff routes");
    }
    const { rows } = await pool.query(
      `SELECT id, restaurant_id, name, email, role, is_active FROM users WHERE id = $1`,
      [decoded.id]
    );
    const user = rows[0];
    if (!user || !user.is_active) {
      return fail(res, 401, "UNAUTHORIZED", "Account not found or deactivated");
    }
    req.user = {
      id: user.id,
      restaurantId: user.restaurant_id,
      name: user.name,
      email: user.email,
      role: user.role
    };
    return next();
  } catch (_err) {
    return fail(res, 401, "UNAUTHORIZED", "Invalid or expired JWT token");
  }
}

async function optionalAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) return next();
  try {
    const decoded = jwt.verify(authHeader.slice(7).trim(), JWT_SECRET);
    if (decoded.type === "customer") {
      const { rows } = await pool.query(
        `SELECT id, name, email, phone, google_id, avatar_url, address, sangkat, location_notes, latitude, longitude
         FROM customers WHERE id = $1`,
        [decoded.id]
      );
      if (rows[0]) req.customer = rows[0];
    } else {
      const { rows } = await pool.query(
        `SELECT id, restaurant_id, name, email, role, is_active FROM users WHERE id = $1`,
        [decoded.id]
      );
      if (rows[0] && rows[0].is_active) {
        req.user = {
          id: rows[0].id,
          restaurantId: rows[0].restaurant_id,
          name: rows[0].name,
          email: rows[0].email,
          role: rows[0].role
        };
      }
    }
  } catch (_err) {}
  return next();
}

async function authenticateCustomer(req, res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    if (!authHeader.startsWith("Bearer ")) {
      return fail(res, 401, "CUSTOMER_AUTH_REQUIRED", "Please sign in or register as a customer first");
    }
    const decoded = jwt.verify(authHeader.slice(7).trim(), JWT_SECRET);
    if (decoded.type !== "customer") {
      return fail(res, 401, "CUSTOMER_AUTH_REQUIRED", "Valid customer account login is required");
    }
    const { rows } = await pool.query(
      `SELECT id, name, email, phone, google_id, avatar_url, address, sangkat, location_notes, latitude, longitude, created_at
       FROM customers WHERE id = $1`,
      [decoded.id]
    );
    if (!rows[0]) return fail(res, 401, "CUSTOMER_AUTH_REQUIRED", "Customer account not found");
    req.customer = rows[0];
    return next();
  } catch (_err) {
    return fail(res, 401, "CUSTOMER_AUTH_REQUIRED", "Session expired. Please sign in again.");
  }
}

function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) return fail(res, 401, "UNAUTHORIZED", "Authentication required");
    if (!allowedRoles.includes(req.user.role)) {
      return fail(res, 403, "FORBIDDEN_ROLE", `Role '${req.user.role}' is not permitted`);
    }
    return next();
  };
}

async function resolveTenant(req, res, next) {
  try {
    let restaurant = null;
    if (req.user && req.user.restaurantId && !req.query.restaurant) {
      const { rows } = await pool.query(`SELECT * FROM restaurants WHERE id = $1`, [req.user.restaurantId]);
      restaurant = rows[0];
    } else {
      const slug = (req.query.restaurant || req.headers["x-restaurant-slug"] || req.body?.restaurantSlug || "").toString().trim().toLowerCase();
      if (slug) {
        const { rows } = await pool.query(`SELECT * FROM restaurants WHERE slug = $1`, [slug]);
        restaurant = rows[0];
      }
      if (!restaurant) {
        const fallback = await pool.query(
          `SELECT r.* FROM restaurants r
           JOIN subscriptions s ON s.restaurant_id = r.id AND s.status = 'active' AND s.ends_at > NOW()
           WHERE r.is_active = TRUE
           ORDER BY r.created_at ASC LIMIT 1`
        );
        restaurant = fallback.rows[0];
      }
    }
    if (!restaurant) return fail(res, 404, "NO_ACTIVE_RESTAURANT", "No active subscribed restaurant found");
    if (!restaurant.is_active) return fail(res, 403, "RESTAURANT_SUSPENDED", "This restaurant account is currently suspended");
    req.restaurant = restaurant;
    req.subscription = await getActiveSubscription(restaurant.id);
    return next();
  } catch (err) {
    return next(err);
  }
}

async function requireActiveSubscription(req, res, next) {
  try {
    if (req.user && req.user.role === "super_admin") return next();
    const restaurantId = req.user?.restaurantId || req.restaurant?.id;
    if (!restaurantId) return fail(res, 400, "VALIDATION_ERROR", "No restaurant context associated with this request");
    const sub = req.subscription || (await getActiveSubscription(restaurantId));
    if (!sub) {
      return fail(
        res,
        402,
        "SUBSCRIPTION_REQUIRED",
        "Your subscription is not active yet. Please complete Bakong KHQR payment and wait for payment verification."
      );
    }
    req.subscription = sub;
    return next();
  } catch (err) {
    return next(err);
  }
}

function requirePlanFeature(featureField, featureLabel) {
  return (req, res, next) => {
    if (req.user && req.user.role === "super_admin") return next();
    const sub = req.subscription;
    if (!sub || !sub[featureField]) {
      return fail(res, 403, "PLAN_UPGRADE_REQUIRED", `${featureLabel} requires the Pro or Enterprise plan.`);
    }
    return next();
  };
}

module.exports = {
  JWT_SECRET,
  getActiveSubscription,
  getLatestPendingSubscription,
  authenticate,
  optionalAuth,
  authenticateCustomer,
  authorize,
  resolveTenant,
  requireActiveSubscription,
  requirePlanFeature
};
