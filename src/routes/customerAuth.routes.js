const express = require("express");
const https = require("https");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { pool } = require("../config/db");
const { ok, fail, toMoney } = require("../utils/response");
const { JWT_SECRET, authenticateCustomer } = require("../middleware/auth");
const { isTelegramEnabled, getBotUsername, requestCustomerTelegramOtp, verifyTelegramMiniAppInitData } = require("../services/telegramAutoMatch");

const router = express.Router();

// Lazily ensure customers.firebase_uid exists so Firebase works even before manual db:migrate
let firebaseColEnsured = false;
async function ensureFirebaseUidColumn() {
  if (firebaseColEnsured) return;
  try {
    await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS firebase_uid VARCHAR(128) UNIQUE`);
    firebaseColEnsured = true;
  } catch (err) {
    console.warn("[CustomerAuth] ensureFirebaseUidColumn warning:", err.message);
  }
}

function getFirebaseClientConfig() {
  const apiKey = String(process.env.FIREBASE_API_KEY || "").trim();
  const authDomain = String(process.env.FIREBASE_AUTH_DOMAIN || "").trim();
  const projectId = String(process.env.FIREBASE_PROJECT_ID || "").trim();
  const appId = String(process.env.FIREBASE_APP_ID || "").trim();
  const enabled = Boolean(apiKey && authDomain && projectId);
  return {
    enabled,
    config: enabled ? { apiKey, authDomain, projectId, appId: appId || undefined } : null
  };
}

// Fetch and cache Google's official Firebase public X.509 certificates over IPv4
const FIREBASE_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
let cachedFirebaseCerts = null;
let cachedFirebaseCertsExp = 0;

function fetchHttpsJsonIpv4(urlStr) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const req = https.request(
      { hostname: u.hostname, port: 443, path: u.pathname + u.search, method: "GET", family: 4, timeout: 10000 },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          try {
            resolve({
              statusCode: res.statusCode,
              cacheControl: String(res.headers["cache-control"] || ""),
              json: JSON.parse(Buffer.concat(chunks).toString("utf8"))
            });
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error("Firebase certs fetch timeout")));
    req.on("error", reject);
    req.end();
  });
}

async function getFirebasePublicCerts(forceRefresh = false) {
  if (!forceRefresh && cachedFirebaseCerts && Date.now() < cachedFirebaseCertsExp) {
    return cachedFirebaseCerts;
  }
  const resp = await fetchHttpsJsonIpv4(FIREBASE_CERTS_URL);
  if (resp.statusCode !== 200 || !resp.json || typeof resp.json !== "object") {
    throw new Error("Could not fetch Google Firebase public keys");
  }
  const m = resp.cacheControl.match(/max-age=(\d+)/i);
  const ttlSec = m ? Math.max(300, parseInt(m[1], 10)) : 3600;
  cachedFirebaseCerts = resp.json;
  cachedFirebaseCertsExp = Date.now() + ttlSec * 1000;
  return cachedFirebaseCerts;
}

async function verifyFirebaseIdToken(idToken, projectId) {
  const decodedComplete = jwt.decode(idToken, { complete: true });
  if (!decodedComplete || !decodedComplete.header || decodedComplete.header.alg !== "RS256" || !decodedComplete.header.kid) {
    throw new Error("Invalid Firebase token format");
  }
  let certs = await getFirebasePublicCerts(false);
  let cert = certs[decodedComplete.header.kid];
  if (!cert) {
    certs = await getFirebasePublicCerts(true);
    cert = certs[decodedComplete.header.kid];
  }
  if (!cert) {
    throw new Error("Unknown Firebase signing key");
  }
  const payload = jwt.verify(idToken, cert, {
    algorithms: ["RS256"],
    audience: projectId,
    issuer: `https://securetoken.google.com/${projectId}`
  });
  if (!payload || !payload.sub) {
    throw new Error("Invalid Firebase user subject");
  }
  return payload;
}

function signCustomerToken(c) {
  return jwt.sign({ id: c.id, type: "customer" }, JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "30d"
  });
}

/**
 * Normalize Cambodian and international mobile phone numbers to E.164 (+855...) format.
 */
function normalizePhone(raw) {
  if (!raw) return "";
  let cleaned = String(raw).replace(/[\s().-]+/g, "").trim();
  if (!cleaned) return "";
  if (cleaned.startsWith("00")) cleaned = "+" + cleaned.slice(2);
  if (cleaned.startsWith("0") && cleaned.length >= 8 && cleaned.length <= 10) {
    cleaned = "+855" + cleaned.slice(1);
  } else if (/^855[0-9]{7,9}$/.test(cleaned)) {
    cleaned = "+" + cleaned;
  } else if (/^[1-9][0-9]{7,14}$/.test(cleaned)) {
    cleaned = "+" + cleaned;
  }
  return cleaned;
}

function isTwilioEnabled() {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_PHONE_NUMBER
  );
}

async function sendTwilioSms(toPhone, bodyText) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_PHONE_NUMBER;
  const auth = Buffer.from(`${sid}:${token}`).toString("base64");

  const params = new URLSearchParams();
  params.append("To", toPhone);
  params.append("From", from);
  params.append("Body", bodyText);

  const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: params.toString()
  });

  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({}));
    throw new Error(errBody.message || "Failed to send SMS verification code via Twilio");
  }
}

function formatCustomer(c) {
  return {
    id: c.id,
    name: c.name,
    email: c.email || "",
    phone: c.phone || "",
    avatarUrl: c.avatar_url || "",
    hasGoogle: Boolean(c.google_id || c.firebase_uid),
    address: c.address || "",
    sangkat: c.sangkat || "",
    locationNotes: c.location_notes || "",
    latitude: c.latitude !== null && c.latitude !== undefined ? Number(c.latitude) : null,
    longitude: c.longitude !== null && c.longitude !== undefined ? Number(c.longitude) : null
  };
}

// GET /api/v1/customer-auth/config — Tells frontend which auth methods are configured (Firebase, Google, SMS OTP)
router.get("/config", async (_req, res) => {
  const fb = getFirebaseClientConfig();
  const googleClientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
  const telegramOtpEnabled = isTelegramEnabled();
  const telegramBotUsername = telegramOtpEnabled ? await getBotUsername() : "";
  return ok(res, {
    firebaseEnabled: fb.enabled,
    firebaseConfig: fb.config,
    googleClientId,
    googleEnabled: Boolean(googleClientId),
    telegramOtpEnabled,
    telegramBotUsername,
    smsOtpEnabled: telegramOtpEnabled || isTwilioEnabled()
  });
});

// POST /api/v1/customer-auth/telegram-webapp — Cryptographically verified auto-login inside Telegram Mini App
router.post("/telegram-webapp", async (req, res, next) => {
  try {
    if (!isTelegramEnabled()) {
      return fail(res, 503, "TELEGRAM_NOT_CONFIGURED", "Telegram Bot is not configured on this server.");
    }
    const initData = String(req.body?.initData || req.headers["x-telegram-init-data"] || "").trim();
    if (!initData) {
      return fail(res, 400, "VALIDATION_ERROR", "Telegram Mini App initData is required");
    }

    let verified;
    try {
      verified = verifyTelegramMiniAppInitData(initData);
    } catch (verifyErr) {
      return fail(res, 401, "INVALID_TELEGRAM_INIT_DATA", verifyErr.message);
    }

    await pool.query(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS telegram_chat_id VARCHAR(64)`).catch(() => {});

    const tgUser = verified.user;
    const tgId = String(tgUser.id);
    const fullName = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(" ").trim()
      || (tgUser.username ? `@${tgUser.username}` : `Telegram Guest ${tgId.slice(-4)}`);
    const avatarUrl = String(tgUser.photo_url || "").trim();

    // Check if this Telegram user already verified a phone number via Telegram OTP
    let linkedPhone = null;
    try {
      const linkRes = await pool.query(
        `SELECT phone FROM telegram_phone_links WHERE telegram_chat_id = $1 ORDER BY updated_at DESC LIMIT 1`,
        [tgId]
      );
      linkedPhone = linkRes.rows[0]?.phone || null;
    } catch (_) {}

    const { rows } = await pool.query(
      `SELECT * FROM customers
       WHERE telegram_chat_id = $1
          OR ($2::text IS NOT NULL AND phone = $2)
       LIMIT 1`,
      [tgId, linkedPhone]
    );
    let customer = rows[0];

    if (customer) {
      const upd = await pool.query(
        `UPDATE customers
         SET telegram_chat_id = COALESCE(telegram_chat_id, $1),
             phone = COALESCE(phone, $2),
             name = CASE WHEN name IS NULL OR name = '' OR name LIKE 'Guest %' THEN $3 ELSE name END,
             avatar_url = CASE WHEN $4 <> '' THEN $4 ELSE avatar_url END,
             updated_at = NOW()
         WHERE id = $5
         RETURNING *`,
        [tgId, linkedPhone, fullName, avatarUrl, customer.id]
      );
      customer = upd.rows[0];
    } else {
      const ins = await pool.query(
        `INSERT INTO customers (name, phone, telegram_chat_id, avatar_url)
         VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [fullName, linkedPhone, tgId, avatarUrl]
      );
      customer = ins.rows[0];
    }

    return ok(
      res,
      {
        token: signCustomerToken(customer),
        customer: formatCustomer(customer),
        telegramUser: {
          id: tgId,
          username: tgUser.username || "",
          firstName: tgUser.first_name || "",
          lastName: tgUser.last_name || ""
        }
      },
      "Signed in via Telegram Mini App"
    );
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/customer-auth/firebase — Verify Firebase ID Token (Google, Phone SMS OTP, or Email via Firebase Auth)
router.post("/firebase", async (req, res, next) => {
  try {
    const fb = getFirebaseClientConfig();
    if (!fb.enabled) {
      return fail(
        res,
        503,
        "FIREBASE_NOT_CONFIGURED",
        "Firebase Auth is not configured on this server (missing FIREBASE_API_KEY, FIREBASE_AUTH_DOMAIN, or FIREBASE_PROJECT_ID)."
      );
    }
    const idToken = String(req.body?.idToken || "").trim();
    const overrideName = String(req.body?.name || "").trim();
    if (!idToken) {
      return fail(res, 400, "VALIDATION_ERROR", "Firebase idToken is required");
    }

    let payload;
    try {
      payload = await verifyFirebaseIdToken(idToken, fb.config.projectId);
    } catch (verifyErr) {
      return fail(res, 401, "INVALID_FIREBASE_TOKEN", `Firebase verification failed: ${verifyErr.message}`);
    }

    await ensureFirebaseUidColumn();

    const firebaseUid = String(payload.sub);
    const email = payload.email ? String(payload.email).trim().toLowerCase() : null;
    const phone = payload.phone_number ? normalizePhone(payload.phone_number) : null;
    const avatarUrl = String(payload.picture || "").trim();
    const displayName =
      overrideName ||
      String(payload.name || "").trim() ||
      (email ? email.split("@")[0] : "") ||
      (phone ? `Guest ${phone.slice(-4)}` : "Kamong Customer");

    // Find existing customer by firebase_uid, email, or phone
    const { rows } = await pool.query(
      `SELECT * FROM customers
       WHERE firebase_uid = $1
          OR ($2::text IS NOT NULL AND LOWER(email) = $2)
          OR ($3::text IS NOT NULL AND phone = $3)
       LIMIT 1`,
      [firebaseUid, email, phone]
    );
    let customer = rows[0];

    if (customer) {
      const upd = await pool.query(
        `UPDATE customers
         SET firebase_uid = COALESCE(firebase_uid, $1),
             email = COALESCE(email, $2),
             phone = COALESCE(phone, $3),
             name = CASE WHEN $4 <> '' AND (name IS NULL OR name = '' OR name LIKE 'Guest %') THEN $4 ELSE name END,
             avatar_url = CASE WHEN $5 <> '' THEN $5 ELSE avatar_url END,
             updated_at = NOW()
         WHERE id = $6
         RETURNING *`,
        [firebaseUid, email, phone, displayName, avatarUrl, customer.id]
      );
      customer = upd.rows[0];
    } else {
      const ins = await pool.query(
        `INSERT INTO customers (name, email, phone, firebase_uid, avatar_url)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [displayName, email, phone, firebaseUid, avatarUrl]
      );
      customer = ins.rows[0];
    }

    return ok(
      res,
      { token: signCustomerToken(customer), customer: formatCustomer(customer) },
      "Signed in with Firebase"
    );
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/customer-auth/register — Register with Mobile Phone (required) + optional Email + Password + Location
router.post("/register", async (req, res, next) => {
  try {
    const {
      name,
      phone,
      email = "",
      password,
      address = "",
      sangkat = "",
      locationNotes = "",
      latitude = null,
      longitude = null
    } = req.body || {};

    const normPhone = normalizePhone(phone);
    const normEmail = email ? String(email).trim().toLowerCase() : null;

    if (!name || !normPhone || !password) {
      return fail(res, 400, "VALIDATION_ERROR", "Full name, mobile phone number, and password are required");
    }
    if (String(password).length < 6) {
      return fail(res, 400, "VALIDATION_ERROR", "Password must be at least 6 characters");
    }

    const dupPhone = await pool.query(`SELECT id FROM customers WHERE phone = $1`, [normPhone]);
    if (dupPhone.rows.length > 0) {
      return fail(res, 409, "CONFLICT", "An account with this mobile phone number already exists");
    }
    if (normEmail) {
      const dupEmail = await pool.query(`SELECT id FROM customers WHERE LOWER(email) = $1`, [normEmail]);
      if (dupEmail.rows.length > 0) {
        return fail(res, 409, "CONFLICT", "An account with this email address already exists");
      }
    }

    const hash = await bcrypt.hash(String(password), 10);
    const lat = latitude !== null && latitude !== "" ? Number(latitude) : null;
    const lng = longitude !== null && longitude !== "" ? Number(longitude) : null;

    const { rows } = await pool.query(
      `INSERT INTO customers (name, email, phone, password_hash, address, sangkat, location_notes, latitude, longitude)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [
        String(name).trim(),
        normEmail,
        normPhone,
        hash,
        String(address).trim(),
        String(sangkat).trim(),
        String(locationNotes).trim(),
        Number.isFinite(lat) ? lat : null,
        Number.isFinite(lng) ? lng : null
      ]
    );

    const customer = rows[0];
    return ok(res, { token: signCustomerToken(customer), customer: formatCustomer(customer) }, "Customer account created", 201);
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/customer-auth/login — Sign in with Mobile Phone OR Email + Password
router.post("/login", async (req, res, next) => {
  try {
    const identifier = String(req.body?.identifier || req.body?.phone || req.body?.email || "").trim();
    const password = String(req.body?.password || "");

    if (!identifier || !password) {
      return fail(res, 400, "VALIDATION_ERROR", "Mobile phone (or email) and password are required");
    }

    const isEmail = identifier.includes("@");
    let customer = null;
    if (isEmail) {
      const { rows } = await pool.query(`SELECT * FROM customers WHERE LOWER(email) = LOWER($1)`, [identifier]);
      customer = rows[0];
    } else {
      const normPhone = normalizePhone(identifier);
      const { rows } = await pool.query(`SELECT * FROM customers WHERE phone = $1 OR phone = $2`, [normPhone, identifier]);
      customer = rows[0];
    }

    if (!customer || !customer.password_hash) {
      return fail(res, 401, "UNAUTHORIZED", "Invalid credentials. If you signed up with Google, please use Continue with Google.");
    }

    const valid = await bcrypt.compare(password, customer.password_hash);
    if (!valid) {
      return fail(res, 401, "UNAUTHORIZED", "Invalid phone/email or password");
    }

    return ok(res, { token: signCustomerToken(customer), customer: formatCustomer(customer) }, "Signed in successfully");
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/customer-auth/google — Legacy Google Identity Services ID Token verification (fallback)
router.post("/google", async (req, res, next) => {
  try {
    const googleClientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
    if (!googleClientId) {
      return fail(res, 503, "GOOGLE_NOT_CONFIGURED", "Google Sign-In is not configured on this server (missing GOOGLE_CLIENT_ID).");
    }
    const { credential } = req.body || {};
    if (!credential) {
      return fail(res, 400, "VALIDATION_ERROR", "Google ID token credential is required");
    }

    const verifyResp = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    const payload = await verifyResp.json().catch(() => null);
    if (!verifyResp.ok || !payload || !payload.sub || !payload.email) {
      return fail(res, 401, "INVALID_GOOGLE_TOKEN", "Google authentication failed. Please try again.");
    }
    if (payload.aud !== googleClientId) {
      return fail(res, 401, "INVALID_GOOGLE_TOKEN", "Google token audience mismatch.");
    }
    if (String(payload.email_verified) !== "true") {
      return fail(res, 401, "UNVERIFIED_EMAIL", "Please verify your Google email address first.");
    }

    const googleId = String(payload.sub);
    const email = String(payload.email).toLowerCase();
    const name = String(payload.name || email.split("@")[0]).trim();
    const avatarUrl = String(payload.picture || "");

    let { rows } = await pool.query(
      `SELECT * FROM customers WHERE google_id = $1 OR LOWER(email) = $2 LIMIT 1`,
      [googleId, email]
    );
    let customer = rows[0];

    if (customer) {
      const upd = await pool.query(
        `UPDATE customers
         SET google_id = COALESCE(google_id, $1),
             avatar_url = CASE WHEN $2 <> '' THEN $2 ELSE avatar_url END,
             updated_at = NOW()
         WHERE id = $3 RETURNING *`,
        [googleId, avatarUrl, customer.id]
      );
      customer = upd.rows[0];
    } else {
      const ins = await pool.query(
        `INSERT INTO customers (name, email, google_id, avatar_url)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [name, email, googleId, avatarUrl]
      );
      customer = ins.rows[0];
    }

    return ok(
      res,
      { token: signCustomerToken(customer), customer: formatCustomer(customer) },
      "Signed in with Google"
    );
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/customer-auth/otp/request — Sends free 6-digit verification code via Kamong Telegram Bot (or Twilio fallback)
router.post("/otp/request", async (req, res, next) => {
  try {
    const normPhone = normalizePhone(req.body?.phone);
    if (!normPhone || normPhone.length < 10) {
      return fail(res, 400, "VALIDATION_ERROR", "Please enter a valid mobile phone number (e.g. 012 345 678)");
    }

    // Primary: Free 6-digit verification code via Kamong Telegram Bot
    if (isTelegramEnabled()) {
      const result = await requestCustomerTelegramOtp(normPhone);
      const msg = result.needsTelegramLink
        ? "Tap 'Open Kamong Telegram Bot' and share your phone number once to receive your 6-digit code."
        : "6-digit verification code sent to your Telegram!";
      return ok(res, result, msg);
    }

    // Optional fallback: Twilio SMS if configured
    if (!isTwilioEnabled()) {
      return fail(
        res,
        503,
        "OTP_NOT_CONFIGURED",
        "Telegram OTP is not configured on this server (missing TELEGRAM_BOT_TOKEN in .env)."
      );
    }

    const code = String(crypto.randomInt(100000, 999999));
    const codeHash = await bcrypt.hash(code, 10);

    await pool.query(`DELETE FROM customer_otps WHERE phone = $1`, [normPhone]);
    await pool.query(
      `INSERT INTO customer_otps (phone, code_hash, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '5 minutes')`,
      [normPhone, codeHash]
    );

    await sendTwilioSms(normPhone, `Your Kamong verification code is: ${code}. Valid for 5 minutes.`);
    return ok(res, { phone: normPhone, channel: "sms", needsTelegramLink: false, expiresInSec: 300 }, "Verification code sent via SMS");
  } catch (err) {
    if (err.statusCode) return fail(res, err.statusCode, "VALIDATION_ERROR", err.message);
    return next(err);
  }
});

// POST /api/v1/customer-auth/otp/verify — Verifies 6-digit Telegram/SMS OTP and signs in or creates customer
router.post("/otp/verify", async (req, res, next) => {
  try {
    const normPhone = normalizePhone(req.body?.phone);
    const code = String(req.body?.code || "").replace(/\s+/g, "").trim();
    const name = String(req.body?.name || "").trim();

    if (!normPhone || !code) {
      return fail(res, 400, "VALIDATION_ERROR", "Mobile phone and 6-digit code are required");
    }

    const otpRes = await pool.query(
      `SELECT * FROM customer_otps WHERE phone = $1 AND expires_at > NOW() ORDER BY created_at DESC LIMIT 1`,
      [normPhone]
    );
    const otpRow = otpRes.rows[0];
    if (!otpRow || otpRow.attempts >= 5) {
      return fail(res, 401, "INVALID_OTP", "Verification code expired or not found. Tap 'Send 6-Digit Telegram Code' again.");
    }

    const match = await bcrypt.compare(code, otpRow.code_hash);
    if (!match) {
      await pool.query(`UPDATE customer_otps SET attempts = attempts + 1 WHERE id = $1`, [otpRow.id]);
      return fail(res, 401, "INVALID_OTP", "Incorrect 6-digit verification code");
    }

    await pool.query(`DELETE FROM customer_otps WHERE phone = $1`, [normPhone]);

    // Pull linked Telegram profile if available
    let tgLink = null;
    try {
      const linkRes = await pool.query(`SELECT telegram_chat_id, first_name FROM telegram_phone_links WHERE phone = $1 LIMIT 1`, [normPhone]);
      tgLink = linkRes.rows[0] || null;
    } catch (_) {}

    let custRes = await pool.query(`SELECT * FROM customers WHERE phone = $1`, [normPhone]);
    let customer = custRes.rows[0];
    if (!customer) {
      const resolvedName = name || tgLink?.first_name || `Guest ${normPhone.slice(-4)}`;
      const ins = await pool.query(
        `INSERT INTO customers (name, phone, telegram_chat_id) VALUES ($1, $2, $3) RETURNING *`,
        [resolvedName, normPhone, tgLink?.telegram_chat_id || null]
      );
      customer = ins.rows[0];
    } else if (tgLink?.telegram_chat_id || (name && (!customer.name || customer.name.startsWith("Guest ")))) {
      const upd = await pool.query(
        `UPDATE customers
         SET telegram_chat_id = COALESCE(telegram_chat_id, $1),
             name = CASE WHEN $2 <> '' AND (name IS NULL OR name = '' OR name LIKE 'Guest %') THEN $2 ELSE name END,
             updated_at = NOW()
         WHERE id = $3 RETURNING *`,
        [tgLink?.telegram_chat_id || null, name || tgLink?.first_name || "", customer.id]
      );
      customer = upd.rows[0];
    }

    return ok(
      res,
      { token: signCustomerToken(customer), customer: formatCustomer(customer) },
      "Phone verified via Telegram"
    );
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/customer-auth/me
router.get("/me", authenticateCustomer, (req, res) => ok(res, formatCustomer(req.customer)));

// PATCH /api/v1/customer-auth/profile
router.patch("/profile", authenticateCustomer, async (req, res, next) => {
  try {
    const { name, phone, address, sangkat, locationNotes, latitude, longitude } = req.body || {};
    const normPhone = phone ? normalizePhone(phone) : null;
    const lat = latitude !== undefined && latitude !== "" && latitude !== null ? Number(latitude) : null;
    const lng = longitude !== undefined && longitude !== "" && longitude !== null ? Number(longitude) : null;

    const { rows } = await pool.query(
      `UPDATE customers
       SET name = COALESCE($1, name),
           phone = COALESCE($2, phone),
           address = COALESCE($3, address),
           sangkat = COALESCE($4, sangkat),
           location_notes = COALESCE($5, location_notes),
           latitude = COALESCE($6, latitude),
           longitude = COALESCE($7, longitude),
           updated_at = NOW()
       WHERE id = $8 RETURNING *`,
      [
        name ? String(name).trim() : null,
        normPhone,
        address !== undefined ? String(address).trim() : null,
        sangkat !== undefined ? String(sangkat).trim() : null,
        locationNotes !== undefined ? String(locationNotes).trim() : null,
        Number.isFinite(lat) ? lat : null,
        Number.isFinite(lng) ? lng : null,
        req.customer.id
      ]
    );
    return ok(res, formatCustomer(rows[0]), "Profile and location updated");
  } catch (err) {
    if (err.code === "23505") return fail(res, 409, "CONFLICT", "That phone number is already used by another account");
    return next(err);
  }
});

// GET /api/v1/customer-auth/orders
router.get("/orders", authenticateCustomer, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT o.*, r.name AS restaurant_name, r.slug AS restaurant_slug
       FROM orders o
       JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.customer_id = $1
       ORDER BY o.created_at DESC LIMIT 50`,
      [req.customer.id]
    );

    const ids = rows.map((r) => r.id);
    const itemsByOrder = {};
    if (ids.length > 0) {
      const itRes = await pool.query(`SELECT * FROM order_items WHERE order_id = ANY($1::uuid[]) ORDER BY id ASC`, [ids]);
      for (const it of itRes.rows) {
        if (!itemsByOrder[it.order_id]) itemsByOrder[it.order_id] = [];
        itemsByOrder[it.order_id].push({
          name: it.name_snapshot,
          quantity: it.quantity,
          unitPrice: toMoney(it.unit_price_snapshot),
          lineTotal: toMoney(it.line_total),
          notes: it.notes || ""
        });
      }
    }

    return ok(
      res,
      rows.map((o) => ({
        id: o.id,
        orderNumber: o.order_number,
        restaurantName: o.restaurant_name,
        restaurantSlug: o.restaurant_slug,
        orderType: o.order_type,
        fulfillmentType: o.fulfillment_type || "pickup",
        status: o.status,
        totalAmount: toMoney(o.total_amount),
        customerPhone: o.customer_phone || "",
        deliveryAddress: o.delivery_address || "",
        deliverySangkat: o.delivery_sangkat || "",
        deliveryNotes: o.delivery_notes || "",
        createdAt: o.created_at,
        items: itemsByOrder[o.id] || []
      }))
    );
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
