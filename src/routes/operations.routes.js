const express = require("express");
const bcrypt = require("bcryptjs");
const { pool } = require("../config/db");
const { ok, fail, toMoney } = require("../utils/response");
const {
  authenticate,
  authorize,
  resolveTenant,
  requireActiveSubscription,
  requirePlanFeature
} = require("../middleware/auth");

const router = express.Router();

// ==================== INVENTORY (Pro / Enterprise) ====================
router.get(
  "/inventory",
  authenticate,
  requireActiveSubscription,
  authorize("owner"),
  requirePlanFeature("has_inventory", "Inventory Stock Tracking"),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `SELECT * FROM inventory_items WHERE restaurant_id = $1 ORDER BY item_name ASC`,
        [req.user.restaurantId]
      );
      const items = rows.map((r) => ({
        id: r.id,
        itemName: r.item_name,
        unit: r.unit,
        currentStock: toMoney(r.current_stock),
        reorderLevel: toMoney(r.reorder_level),
        costPerUnit: toMoney(r.cost_per_unit),
        isLowStock: Number(r.current_stock) <= Number(r.reorder_level),
        updatedAt: r.updated_at
      }));
      return ok(res, {
        items,
        lowStockCount: items.filter((i) => i.isLowStock).length
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  "/inventory",
  authenticate,
  requireActiveSubscription,
  authorize("owner"),
  requirePlanFeature("has_inventory", "Inventory Stock Tracking"),
  async (req, res, next) => {
    try {
      const { itemName, unit, currentStock = 0, reorderLevel = 0, costPerUnit = 0 } = req.body || {};
      if (!itemName || !unit) {
        return fail(res, 400, "VALIDATION_ERROR", "itemName and unit are required");
      }
      const { rows } = await pool.query(
        `INSERT INTO inventory_items (restaurant_id, item_name, unit, current_stock, reorder_level, cost_per_unit)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [
          req.user.restaurantId,
          String(itemName).trim(),
          String(unit).trim(),
          toMoney(currentStock),
          toMoney(reorderLevel),
          toMoney(costPerUnit)
        ]
      );
      const r = rows[0];
      return ok(
        res,
        {
          id: r.id,
          itemName: r.item_name,
          unit: r.unit,
          currentStock: toMoney(r.current_stock),
          reorderLevel: toMoney(r.reorder_level),
          costPerUnit: toMoney(r.cost_per_unit),
          isLowStock: Number(r.current_stock) <= Number(r.reorder_level)
        },
        "Inventory item added",
        201
      );
    } catch (err) {
      if (err.code === "23505") return fail(res, 409, "CONFLICT", "Inventory item already exists");
      return next(err);
    }
  }
);

router.patch(
  "/inventory/:id",
  authenticate,
  requireActiveSubscription,
  authorize("owner"),
  requirePlanFeature("has_inventory", "Inventory Stock Tracking"),
  async (req, res, next) => {
    try {
      const { itemName, unit, currentStock, reorderLevel, costPerUnit, stockDelta } = req.body || {};
      const { rows } = await pool.query(
        `UPDATE inventory_items
         SET item_name = COALESCE($1, item_name),
             unit = COALESCE($2, unit),
             current_stock = CASE
               WHEN $3::numeric IS NOT NULL THEN GREATEST(0, current_stock + $3::numeric)
               ELSE COALESCE($4::numeric, current_stock)
             END,
             reorder_level = COALESCE($5, reorder_level),
             cost_per_unit = COALESCE($6, cost_per_unit),
             updated_at = NOW()
         WHERE id = $7 AND restaurant_id = $8
         RETURNING *`,
        [
          itemName || null,
          unit || null,
          stockDelta !== undefined ? toMoney(stockDelta) : null,
          currentStock !== undefined ? toMoney(currentStock) : null,
          reorderLevel !== undefined ? toMoney(reorderLevel) : null,
          costPerUnit !== undefined ? toMoney(costPerUnit) : null,
          req.params.id,
          req.user.restaurantId
        ]
      );
      if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Inventory item not found");
      const r = rows[0];
      return ok(
        res,
        {
          id: r.id,
          itemName: r.item_name,
          unit: r.unit,
          currentStock: toMoney(r.current_stock),
          reorderLevel: toMoney(r.reorder_level),
          costPerUnit: toMoney(r.cost_per_unit),
          isLowStock: Number(r.current_stock) <= Number(r.reorder_level)
        },
        "Inventory updated"
      );
    } catch (err) {
      return next(err);
    }
  }
);

// POST /api/v1/inventory/bulk-delete — Owner deletes multiple inventory items
router.post(
  "/inventory/bulk-delete",
  authenticate,
  requireActiveSubscription,
  authorize("owner"),
  requirePlanFeature("has_inventory", "Inventory Stock Tracking"),
  async (req, res, next) => {
    try {
      const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
      const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))];
      if (ids.length === 0) {
        return fail(res, 400, "VALIDATION_ERROR", "Select at least one inventory item to delete");
      }
      const { rows } = await pool.query(
        `DELETE FROM inventory_items WHERE restaurant_id = $1 AND id = ANY($2::uuid[]) RETURNING id`,
        [req.user.restaurantId, ids]
      );
      return ok(
        res,
        { deletedCount: rows.length, deletedIds: rows.map((r) => r.id) },
        `Deleted ${rows.length} inventory item(s)`
      );
    } catch (err) {
      return next(err);
    }
  }
);

router.delete(
  "/inventory/:id",
  authenticate,
  requireActiveSubscription,
  authorize("owner"),
  requirePlanFeature("has_inventory", "Inventory Stock Tracking"),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `DELETE FROM inventory_items WHERE id = $1 AND restaurant_id = $2 RETURNING id`,
        [req.params.id, req.user.restaurantId]
      );
      if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Inventory item not found");
      return ok(res, null, "Inventory item deleted");
    } catch (err) {
      return next(err);
    }
  }
);

// ==================== STAFF MANAGEMENT (Enforces max_staff plan limit) ====================
router.get("/staff", authenticate, requireActiveSubscription, authorize("owner"), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, email, role, is_active, created_at
       FROM users
       WHERE restaurant_id = $1
       ORDER BY created_at ASC`,
      [req.user.restaurantId]
    );
    return ok(res, rows);
  } catch (err) {
    return next(err);
  }
});

router.post("/staff", authenticate, requireActiveSubscription, authorize("owner"), async (req, res, next) => {
  try {
    const { name, email, password, role } = req.body || {};
    if (!name || !email || !password || !["cashier", "kitchen", "owner"].includes(role)) {
      return fail(res, 400, "VALIDATION_ERROR", "name, email, password, and valid role ('owner','cashier','kitchen') are required");
    }

    const maxStaff = req.subscription?.max_staff;
    if (maxStaff !== null && maxStaff !== undefined) {
      const cnt = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM users WHERE restaurant_id = $1 AND is_active = TRUE`,
        [req.user.restaurantId]
      );
      if (cnt.rows[0].cnt >= maxStaff) {
        return fail(
          res,
          403,
          "PLAN_LIMIT_REACHED",
          `Your ${req.subscription.plan_name} plan allows up to ${maxStaff} active staff accounts. Upgrade to add more.`
        );
      }
    }

    const hash = await bcrypt.hash(String(password), 10);
    const { rows } = await pool.query(
      `INSERT INTO users (restaurant_id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, email, role, is_active, created_at`,
      [req.user.restaurantId, String(name).trim(), String(email).trim().toLowerCase(), hash, role]
    );
    return ok(res, rows[0], "Staff account created", 201);
  } catch (err) {
    if (err.code === "23505") return fail(res, 409, "CONFLICT", "Email is already registered");
    return next(err);
  }
});

router.patch("/staff/:id", authenticate, requireActiveSubscription, authorize("owner"), async (req, res, next) => {
  try {
    const { isActive, role } = req.body || {};
    if (req.params.id === req.user.id && isActive === false) {
      return fail(res, 400, "VALIDATION_ERROR", "You cannot deactivate your own owner account");
    }
    const { rows } = await pool.query(
      `UPDATE users
       SET is_active = COALESCE($1, is_active),
           role = COALESCE($2, role)
       WHERE id = $3 AND restaurant_id = $4
       RETURNING id, name, email, role, is_active`,
      [isActive !== undefined ? Boolean(isActive) : null, role || null, req.params.id, req.user.restaurantId]
    );
    if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Staff member not found");
    return ok(res, rows[0], "Staff member updated");
  } catch (err) {
    return next(err);
  }
});

// ==================== TABLE RESERVATIONS ====================
router.post("/reservations", resolveTenant, requireActiveSubscription, async (req, res, next) => {
  try {
    const { customerName, customerPhone, customerEmail = "", partySize, reservationDate, reservationTime, specialRequests = "" } = req.body || {};
    if (!customerName || !customerPhone || !partySize || !reservationDate || !reservationTime) {
      return fail(res, 400, "VALIDATION_ERROR", "customerName, customerPhone, partySize, reservationDate, and reservationTime are required");
    }
    const { rows } = await pool.query(
      `INSERT INTO reservations
         (restaurant_id, customer_name, customer_phone, customer_email, party_size, reservation_date, reservation_time, special_requests)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING *`,
      [
        req.restaurant.id,
        String(customerName).trim(),
        String(customerPhone).trim(),
        String(customerEmail).trim(),
        parseInt(partySize, 10),
        reservationDate,
        String(reservationTime).trim(),
        String(specialRequests).trim()
      ]
    );
    return ok(res, rows[0], "Table reservation submitted! We will confirm shortly.", 201);
  } catch (err) {
    return next(err);
  }
});

router.get("/reservations", authenticate, requireActiveSubscription, authorize("owner", "cashier"), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM reservations
       WHERE restaurant_id = $1
       ORDER BY reservation_date DESC, reservation_time ASC`,
      [req.user.restaurantId]
    );
    return ok(res, rows);
  } catch (err) {
    return next(err);
  }
});

router.patch("/reservations/:id/status", authenticate, requireActiveSubscription, authorize("owner", "cashier"), async (req, res, next) => {
  try {
    const status = String(req.body?.status || "").toLowerCase();
    if (!["pending", "confirmed", "seated", "cancelled"].includes(status)) {
      return fail(res, 400, "VALIDATION_ERROR", "Invalid reservation status");
    }
    const { rows } = await pool.query(
      `UPDATE reservations SET status = $1 WHERE id = $2 AND restaurant_id = $3 RETURNING *`,
      [status, req.params.id, req.user.restaurantId]
    );
    if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Reservation not found");
    return ok(res, rows[0], "Reservation updated");
  } catch (err) {
    return next(err);
  }
});

// ==================== CONTACT MESSAGES ====================
router.post("/contact", resolveTenant, async (req, res, next) => {
  try {
    const { senderName, senderEmail, senderPhone = "", subject, message } = req.body || {};
    if (!senderName || !senderEmail || !subject || !message) {
      return fail(res, 400, "VALIDATION_ERROR", "senderName, senderEmail, subject, and message are required");
    }
    const { rows } = await pool.query(
      `INSERT INTO contact_messages (restaurant_id, sender_name, sender_email, sender_phone, subject, message)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING *`,
      [
        req.restaurant.id,
        String(senderName).trim(),
        String(senderEmail).trim(),
        String(senderPhone).trim(),
        String(subject).trim(),
        String(message).trim()
      ]
    );
    return ok(res, rows[0], "Thank you! Your message has been sent to the restaurant.", 201);
  } catch (err) {
    return next(err);
  }
});

router.get("/contact", authenticate, requireActiveSubscription, authorize("owner"), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM contact_messages WHERE restaurant_id = $1 ORDER BY created_at DESC`,
      [req.user.restaurantId]
    );
    return ok(res, rows);
  } catch (err) {
    return next(err);
  }
});

router.patch("/contact/:id/read", authenticate, requireActiveSubscription, authorize("owner"), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `UPDATE contact_messages SET is_read = TRUE WHERE id = $1 AND restaurant_id = $2 RETURNING *`,
      [req.params.id, req.user.restaurantId]
    );
    if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Message not found");
    return ok(res, rows[0], "Marked as read");
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
