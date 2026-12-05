const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { pool, withTransaction } = require("../config/db");
const { ok, fail, slugify } = require("../utils/response");
const { JWT_SECRET, authenticate, getActiveSubscription } = require("../middleware/auth");

const router = express.Router();

function signUserToken(user) {
  return jwt.sign(
    {
      id: user.id,
      role: user.role,
      restaurantId: user.restaurant_id || null
    },
    JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" }
  );
}

// POST /api/v1/auth/register-restaurant
// Creates a new tenant restaurant + owner account (no active subscription yet — must subscribe before full use)
router.post("/register-restaurant", async (req, res, next) => {
  try {
    const {
      restaurantName,
      ownerName,
      email,
      password,
      phone,
      address,
      tagline
    } = req.body || {};

    if (!restaurantName || !ownerName || !email || !password) {
      return fail(
        res,
        400,
        "VALIDATION_ERROR",
        "restaurantName, ownerName, email, and password are required"
      );
    }
    if (String(password).length < 6) {
      return fail(res, 400, "VALIDATION_ERROR", "Password must be at least 6 characters");
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const baseSlug = slugify(restaurantName);

    const result = await withTransaction(async (client) => {
      // Check unique email
      const dupEmail = await client.query(`SELECT id FROM users WHERE email = $1`, [normalizedEmail]);
      if (dupEmail.rows.length > 0) {
        const err = new Error("An account with this email already exists");
        err.statusCode = 409;
        err.code = "CONFLICT";
        throw err;
      }

      // Generate unique slug
      let slug = baseSlug;
      let counter = 1;
      while (true) {
        const check = await client.query(`SELECT id FROM restaurants WHERE slug = $1`, [slug]);
        if (check.rows.length === 0) break;
        slug = `${baseSlug}-${counter++}`;
      }

      const restRes = await client.query(
        `INSERT INTO restaurants (name, slug, tagline, description, phone, email, address, bakong_account_id, khqr_merchant_name)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [
          restaurantName.trim(),
          slug,
          (tagline || "Fresh flavors, smart QR ordering").trim(),
          `Welcome to ${restaurantName.trim()} — powered by Kamong.`,
          (phone || "+855 12 000 000").trim(),
          normalizedEmail,
          (address || "Phnom Penh, Cambodia").trim(),
          `${slug.replace(/-/g, "_")}@aba`,
          restaurantName.trim().slice(0, 25)
        ]
      );
      const restaurant = restRes.rows[0];

      const hash = await bcrypt.hash(String(password), 10);
      const userRes = await client.query(
        `INSERT INTO users (restaurant_id, name, email, password_hash, role)
         VALUES ($1, $2, $3, $4, 'owner')
         RETURNING id, restaurant_id, name, email, role`,
        [restaurant.id, ownerName.trim(), normalizedEmail, hash]
      );
      const user = userRes.rows[0];

      // Seed 2 starter tables so restaurant is ready once subscribed
      await client.query(
        `INSERT INTO tables (restaurant_id, table_number, seats, status)
         VALUES ($1, 'T01', 4, 'available'), ($1, 'T02', 4, 'available')`,
        [restaurant.id]
      );

      return { restaurant, user };
    });

    const token = signUserToken(result.user);

    return ok(
      res,
      {
        token,
        user: {
          id: result.user.id,
          name: result.user.name,
          email: result.user.email,
          role: result.user.role,
          restaurantId: result.user.restaurant_id
        },
        restaurant: {
          id: result.restaurant.id,
          name: result.restaurant.name,
          slug: result.restaurant.slug
        },
        subscription: null,
        requiresSubscription: true
      },
      "Restaurant account created. Please choose a subscription package to activate your system.",
      201
    );
  } catch (err) {
    if (err.statusCode) return fail(res, err.statusCode, err.code || "ERROR", err.message);
    return next(err);
  }
});

// POST /api/v1/auth/login
router.post("/login", async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return fail(res, 400, "VALIDATION_ERROR", "Email and password are required");
    }

    const { rows } = await pool.query(
      `SELECT u.id, u.restaurant_id, u.name, u.email, u.password_hash, u.role, u.is_active,
              r.name AS restaurant_name, r.slug AS restaurant_slug, r.is_active AS restaurant_active
       FROM users u
       LEFT JOIN restaurants r ON r.id = u.restaurant_id
       WHERE LOWER(u.email) = LOWER($1)`,
      [String(email).trim()]
    );

    const user = rows[0];
    if (!user || !user.is_active) {
      return fail(res, 401, "UNAUTHORIZED", "Invalid email or password");
    }

    const valid = await bcrypt.compare(String(password), user.password_hash);
    if (!valid) {
      return fail(res, 401, "UNAUTHORIZED", "Invalid email or password");
    }

    if (user.restaurant_id && user.restaurant_active === false) {
      return fail(res, 403, "RESTAURANT_SUSPENDED", "This restaurant account is suspended");
    }

    const token = signUserToken(user);
    const subscription = user.restaurant_id
      ? await getActiveSubscription(user.restaurant_id)
      : null;

    return ok(
      res,
      {
        token,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          restaurantId: user.restaurant_id
        },
        restaurant: user.restaurant_id
          ? {
              id: user.restaurant_id,
              name: user.restaurant_name,
              slug: user.restaurant_slug
            }
          : null,
        subscription,
        requiresSubscription: user.role !== "super_admin" && !subscription
      },
      "Login successful"
    );
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/auth/me
router.get("/me", authenticate, async (req, res, next) => {
  try {
    let restaurant = null;
    let subscription = null;

    if (req.user.restaurantId) {
      const rRes = await pool.query(
        `SELECT id, name, slug, tagline, description, phone, email, address, opening_hours, primary_color, bakong_account_id, khqr_tag, khqr_bank_account, khqr_acquiring_bank, khqr_merchant_name, khqr_merchant_city, khqr_currency, khr_exchange_rate, has_used_trial, is_active
         FROM restaurants WHERE id = $1`,
        [req.user.restaurantId]
      );
      restaurant = rRes.rows[0] || null;
      subscription = await getActiveSubscription(req.user.restaurantId);
    }

    return ok(res, {
      id: req.user.id,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
      restaurantId: req.user.restaurantId,
      restaurant,
      subscription,
      requiresSubscription: req.user.role !== "super_admin" && !subscription
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
