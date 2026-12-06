const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { pool, withTransaction } = require("../config/db");
const { ok, fail, slugify } = require("../utils/response");
const { JWT_SECRET, authenticate, getActiveSubscription, getLatestPendingSubscription } = require("../middleware/auth");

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
    console.warn("[Auth] ensureRestaurantLocationColumns warning:", err.message);
  }
}

function signUserToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role, restaurantId: user.restaurant_id || null },
    JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" }
  );
}

// POST /api/v1/auth/register-restaurant
router.post("/register-restaurant", async (req, res, next) => {
  try {
    const { restaurantName, ownerName, email, password, phone, address, tagline } = req.body || {};
    if (!restaurantName || !ownerName || !email || !password) {
      return fail(res, 400, "VALIDATION_ERROR", "restaurantName, ownerName, email, and password are required");
    }
    if (String(password).length < 6) {
      return fail(res, 400, "VALIDATION_ERROR", "Password must be at least 6 characters");
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const baseSlug = slugify(restaurantName);

    const result = await withTransaction(async (client) => {
      const dupEmail = await client.query(`SELECT id FROM users WHERE LOWER(email) = $1`, [normalizedEmail]);
      if (dupEmail.rows.length > 0) {
        const err = new Error("An account with this email already exists");
        err.statusCode = 409;
        err.code = "CONFLICT";
        throw err;
      }

      let slug = baseSlug;
      let counter = 1;
      while (true) {
        const check = await client.query(`SELECT id FROM restaurants WHERE slug = $1`, [slug]);
        if (check.rows.length === 0) break;
        slug = `${baseSlug}-${counter++}`;
      }

      const defaultHighlights = [
        { icon: "flame", title: "Freshly Prepared", titleKm: "ចម្អិនស្រស់ៗថ្មីៗ", desc: "Every dish is cooked to order with daily market ingredients.", descKm: "មុខម្ហូបនីមួយៗត្រូវបានចម្អិនភ្លាមៗជាមួយគ្រឿងផ្សំស្រស់ៗប្រចាំថ្ងៃ។" },
        { icon: "qr-code", title: "Smart QR Ordering", titleKm: "កម្ម៉ង់រហ័សតាម QR", desc: "Scan your table QR to browse, customize, and track live kitchen updates.", descKm: "ស្កេន QR នៅលើតុដើម្បីមើលម៉ឺនុយ និងតាមដានស្ថានភាពចម្អិនផ្ទាល់។" },
        { icon: "shield-check", title: "Warm Hospitality", titleKm: "សេវាកម្មរួសរាយរាក់ទាក់", desc: "Dedicated service for dine-in guests, takeaway pickup, and delivery.", descKm: "សេវាកម្មយកចិត្តទុកដាក់សម្រាប់ភ្ញៀវញ៉ាំនៅហាង ខ្ចប់ និងដឹកជញ្ជូន។" }
      ];

      const restRes = await client.query(
        `INSERT INTO restaurants (
           name, slug, tagline, description, phone, email, address,
           bakong_account_id, khqr_merchant_name,
           about_title, about_story, about_mission, about_highlights
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         RETURNING *`,
        [
          restaurantName.trim(),
          slug,
          (tagline || "Fresh flavors and smart QR dining").trim(),
          `Welcome to ${restaurantName.trim()}.`,
          (phone || "").trim(),
          normalizedEmail,
          (address || "Phnom Penh, Cambodia").trim(),
          `${slug.replace(/-/g, "_")}@bkrt`,
          restaurantName.trim().slice(0, 25),
          `Our Story at ${restaurantName.trim()}`,
          `Welcome to ${restaurantName.trim()}. Customize this story anytime from your Owner Dashboard under About Page.`,
          "To serve memorable meals with modern, seamless hospitality.",
          JSON.stringify(defaultHighlights)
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

      // Seed 2 starter tables so once paid they can test immediately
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
        user: { id: result.user.id, name: result.user.name, email: result.user.email, role: result.user.role, restaurantId: result.user.restaurant_id },
        restaurant: { id: result.restaurant.id, name: result.restaurant.name, slug: result.restaurant.slug },
        subscription: null,
        requiresSubscription: true
      },
      "Restaurant registered. Complete Bakong KHQR payment to activate your subscription.",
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
    if (!email || !password) return fail(res, 400, "VALIDATION_ERROR", "Email and password are required");

    const { rows } = await pool.query(
      `SELECT u.id, u.restaurant_id, u.name, u.email, u.password_hash, u.role, u.is_active,
              r.name AS restaurant_name, r.slug AS restaurant_slug, r.is_active AS restaurant_active
       FROM users u
       LEFT JOIN restaurants r ON r.id = u.restaurant_id
       WHERE LOWER(u.email) = LOWER($1)`,
      [String(email).trim()]
    );
    const user = rows[0];
    if (!user || !user.is_active) return fail(res, 401, "UNAUTHORIZED", "Invalid email or password");

    const valid = await bcrypt.compare(String(password), user.password_hash);
    if (!valid) return fail(res, 401, "UNAUTHORIZED", "Invalid email or password");
    if (user.restaurant_id && user.restaurant_active === false) {
      return fail(res, 403, "RESTAURANT_SUSPENDED", "This restaurant account is currently suspended");
    }

    const token = signUserToken(user);
    const subscription = user.restaurant_id ? await getActiveSubscription(user.restaurant_id) : null;
    const pendingSubscription = user.restaurant_id && !subscription ? await getLatestPendingSubscription(user.restaurant_id) : null;

    return ok(
      res,
      {
        token,
        user: { id: user.id, name: user.name, email: user.email, role: user.role, restaurantId: user.restaurant_id },
        restaurant: user.restaurant_id ? { id: user.restaurant_id, name: user.restaurant_name, slug: user.restaurant_slug } : null,
        subscription,
        pendingSubscription,
        requiresSubscription: user.role !== "super_admin" && !subscription
      },
      "Signed in successfully"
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
    let pendingSubscription = null;

    if (req.user.restaurantId) {
      await ensureRestaurantLocationColumns();
      const rRes = await pool.query(
        `SELECT id, name, slug, tagline, description, phone, email, address, latitude, longitude, google_maps_url, opening_hours, primary_color,
                bakong_account_id, khqr_tag, khqr_bank_account, khqr_acquiring_bank,
                khqr_merchant_name, khqr_merchant_city, khqr_currency, khr_exchange_rate,
                about_title, about_title_km, about_story, about_story_km,
                about_mission, about_mission_km, about_hero_image, about_highlights, about_gallery,
                has_used_promo, is_active
         FROM restaurants WHERE id = $1`,
        [req.user.restaurantId]
      );
      restaurant = rRes.rows[0] || null;
      subscription = await getActiveSubscription(req.user.restaurantId);
      if (!subscription) {
        pendingSubscription = await getLatestPendingSubscription(req.user.restaurantId);
      }
    }

    return ok(res, {
      id: req.user.id,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
      restaurantId: req.user.restaurantId,
      restaurant,
      subscription,
      pendingSubscription,
      bakongApiEnabled: Boolean(String(process.env.BAKONG_API_TOKEN || "").trim()),
      requiresSubscription: req.user.role !== "super_admin" && !subscription
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
