const jwt = require("jsonwebtoken");
const { pool } = require("../config/db");
const { fail } = require("../utils/response");

const JWT_SECRET = process.env.JWT_SECRET || "kamong_dev_secret_change_me";

async function getActiveSubscription(restaurantId) {
  if (!restaurantId) return null;
  const { rows } = await pool.query(
    `SELECT s.id, s.restaurant_id, s.status, s.payment_method, s.amount_paid,
            s.transaction_ref, s.starts_at, s.ends_at,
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
  return rows[0] || null;
}

async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    if (!authHeader.startsWith("Bearer ")) {
      return fail(res, 401, "UNAUTHORIZED", "Missing or invalid Authorization Bearer token");
    }
    const token = authHeader.slice(7).trim();
    const decoded = jwt.verify(token, JWT_SECRET);

    const { rows } = await pool.query(
      `SELECT id, restaurant_id, name, email, role, is_active
       FROM users
       WHERE id = $1`,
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
  } catch (err) {
    return fail(res, 401, "UNAUTHORIZED", "Invalid or expired JWT token");
  }
}

async function optionalAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) return next();
  try {
    const token = authHeader.slice(7).trim();
    const decoded = jwt.verify(token, JWT_SECRET);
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
  } catch (_err) {
    // Ignore invalid optional token for public routes
  }
  return next();
}

function authorize(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return fail(res, 401, "UNAUTHORIZED", "Authentication required");
    }
    if (!allowedRoles.includes(req.user.role)) {
      return fail(
        res,
        403,
        "FORBIDDEN_ROLE",
        `Role '${req.user.role}' is not permitted to access this resource`
      );
    }
    return next();
  };
}

/**
 * Resolves tenant restaurant for public or authenticated routes.
 * Priority: authenticated staff restaurantId -> query ?restaurant=slug -> header x-restaurant-slug -> DEFAULT_RESTAURANT_SLUG
 */
async function resolveTenant(req, res, next) {
  try {
    let restaurant = null;

    if (req.user && req.user.restaurantId && !req.query.restaurant) {
      const { rows } = await pool.query(
        `SELECT * FROM restaurants WHERE id = $1`,
        [req.user.restaurantId]
      );
      restaurant = rows[0];
    } else {
      const slug =
        (req.query.restaurant ||
          req.headers["x-restaurant-slug"] ||
          req.body?.restaurantSlug ||
          process.env.DEFAULT_RESTAURANT_SLUG ||
          "kamong-bistro")
          .toString()
          .trim()
          .toLowerCase();

      const { rows } = await pool.query(
        `SELECT * FROM restaurants WHERE slug = $1`,
        [slug]
      );
      restaurant = rows[0];

      if (!restaurant) {
        // Fallback to first active restaurant if default slug was renamed
        const fallback = await pool.query(
          `SELECT * FROM restaurants WHERE is_active = TRUE ORDER BY created_at ASC LIMIT 1`
        );
        restaurant = fallback.rows[0];
      }
    }

    if (!restaurant) {
      return fail(res, 404, "NOT_FOUND", "Restaurant not found");
    }
    if (!restaurant.is_active) {
      return fail(res, 403, "RESTAURANT_SUSPENDED", "This restaurant account is currently suspended");
    }

    req.restaurant = restaurant;
    req.subscription = await getActiveSubscription(restaurant.id);
    return next();
  } catch (err) {
    return next(err);
  }
}

async function requireActiveSubscription(req, res, next) {
  try {
    if (req.user && req.user.role === "super_admin") {
      return next();
    }
    const restaurantId = req.user?.restaurantId || req.restaurant?.id;
    if (!restaurantId) {
      return fail(res, 400, "VALIDATION_ERROR", "No restaurant context associated with this request");
    }
    const sub = req.subscription || (await getActiveSubscription(restaurantId));
    if (!sub) {
      return fail(
        res,
        402,
        "SUBSCRIPTION_REQUIRED",
        "An active Kamong subscription package is required before using this system. Please subscribe to a plan."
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
      return fail(
        res,
        403,
        "PLAN_UPGRADE_REQUIRED",
        `${featureLabel} requires the Pro or Enterprise subscription plan. Please upgrade your package.`
      );
    }
    return next();
  };
}

module.exports = {
  JWT_SECRET,
  getActiveSubscription,
  authenticate,
  optionalAuth,
  authorize,
  resolveTenant,
  requireActiveSubscription,
  requirePlanFeature
};
