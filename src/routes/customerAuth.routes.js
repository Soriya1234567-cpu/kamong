const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { pool } = require("../config/db");
const { ok, fail, toMoney } = require("../utils/response");
const { JWT_SECRET, authenticateCustomer } = require("../middleware/auth");

const router = express.Router();

function signCustomerToken(c) {
  return jwt.sign({ id: c.id, type: "customer" }, JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || "30d" });
}

function formatCustomer(c) {
  return {
    id: c.id, name: c.name, email: c.email, phone: c.phone,
    address: c.address || "", sangkat: c.sangkat || "", locationNotes: c.location_notes || "",
    latitude: c.latitude !== null && c.latitude !== undefined ? Number(c.latitude) : null,
    longitude: c.longitude !== null && c.longitude !== undefined ? Number(c.longitude) : null
  };
}

router.post("/register", async (req, res, next) => {
  try {
    const { name, email, phone, password, address = "", sangkat = "", locationNotes = "", latitude = null, longitude = null } = req.body || {};
    if (!name || !email || !phone || !password) return fail(res, 400, "VALIDATION_ERROR", "Name, email, phone, and password are required");
    if (String(password).length < 6) return fail(res, 400, "VALIDATION_ERROR", "Password must be at least 6 characters");
    const normEmail = String(email).trim().toLowerCase();
    const dup = await pool.query(`SELECT id FROM customers WHERE LOWER(email) = $1`, [normEmail]);
    if (dup.rows.length > 0) return fail(res, 409, "CONFLICT", "A customer account with this email already exists");
    const hash = await bcrypt.hash(String(password), 10);
    const lat = latitude !== null && latitude !== "" ? Number(latitude) : null;
    const lng = longitude !== null && longitude !== "" ? Number(longitude) : null;
    const { rows } = await pool.query(
      `INSERT INTO customers (name, email, phone, password_hash, address, sangkat, location_notes, latitude, longitude)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [String(name).trim(), normEmail, String(phone).trim(), hash, String(address).trim(), String(sangkat).trim(), String(locationNotes).trim(), Number.isFinite(lat) ? lat : null, Number.isFinite(lng) ? lng : null]
    );
    return ok(res, { token: signCustomerToken(rows[0]), customer: formatCustomer(rows[0]) }, "Customer account created!", 201);
  } catch (err) { return next(err); }
});

router.post("/login", async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return fail(res, 400, "VALIDATION_ERROR", "Email and password are required");
    const { rows } = await pool.query(`SELECT * FROM customers WHERE LOWER(email) = LOWER($1)`, [String(email).trim()]);
    const customer = rows[0];
    if (!customer || !(await bcrypt.compare(String(password), customer.password_hash))) return fail(res, 401, "UNAUTHORIZED", "Invalid email or password");
    return ok(res, { token: signCustomerToken(customer), customer: formatCustomer(customer) }, "Signed in successfully");
  } catch (err) { return next(err); }
});

router.get("/me", authenticateCustomer, (req, res) => ok(res, formatCustomer(req.customer)));

router.patch("/profile", authenticateCustomer, async (req, res, next) => {
  try {
    const { name, phone, address, sangkat, locationNotes, latitude, longitude } = req.body || {};
    const lat = latitude !== undefined && latitude !== "" && latitude !== null ? Number(latitude) : null;
    const lng = longitude !== undefined && longitude !== "" && longitude !== null ? Number(longitude) : null;
    const { rows } = await pool.query(
      `UPDATE customers SET name = COALESCE($1, name), phone = COALESCE($2, phone), address = COALESCE($3, address),
       sangkat = COALESCE($4, sangkat), location_notes = COALESCE($5, location_notes), latitude = COALESCE($6, latitude),
       longitude = COALESCE($7, longitude), updated_at = NOW() WHERE id = $8 RETURNING *`,
      [name ? String(name).trim() : null, phone ? String(phone).trim() : null, address !== undefined ? String(address).trim() : null, sangkat !== undefined ? String(sangkat).trim() : null, locationNotes !== undefined ? String(locationNotes).trim() : null, Number.isFinite(lat) ? lat : null, Number.isFinite(lng) ? lng : null, req.customer.id]
    );
    return ok(res, formatCustomer(rows[0]), "Profile & location updated");
  } catch (err) { return next(err); }
});

router.get("/orders", authenticateCustomer, async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT o.*, r.name AS restaurant_name, r.slug AS restaurant_slug FROM orders o JOIN restaurants r ON r.id = o.restaurant_id WHERE o.customer_id = $1 ORDER BY o.created_at DESC LIMIT 50`, [req.customer.id]);
    const ids = rows.map((r) => r.id);
    const itemsByOrder = {};
    if (ids.length > 0) {
      const itRes = await pool.query(`SELECT * FROM order_items WHERE order_id = ANY($1::uuid[]) ORDER BY id ASC`, [ids]);
      for (const it of itRes.rows) {
        if (!itemsByOrder[it.order_id]) itemsByOrder[it.order_id] = [];
        itemsByOrder[it.order_id].push({ name: it.name_snapshot, quantity: it.quantity, unitPrice: toMoney(it.unit_price_snapshot), lineTotal: toMoney(it.line_total), notes: it.notes || "" });
      }
    }
    return ok(res, rows.map((o) => ({
      id: o.id, orderNumber: o.order_number, restaurantName: o.restaurant_name, restaurantSlug: o.restaurant_slug,
      orderType: o.order_type, fulfillmentType: o.fulfillment_type || "pickup", status: o.status, totalAmount: toMoney(o.total_amount),
      customerPhone: o.customer_phone || "", deliveryAddress: o.delivery_address || "", deliverySangkat: o.delivery_sangkat || "",
      deliveryNotes: o.delivery_notes || "", createdAt: o.created_at, items: itemsByOrder[o.id] || []
    })));
  } catch (err) { return next(err); }
});

module.exports = router;
