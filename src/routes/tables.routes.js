const express = require("express");
const { pool } = require("../config/db");
const { ok, fail } = require("../utils/response");
const {
  authenticate,
  authorize,
  resolveTenant,
  requireActiveSubscription
} = require("../middleware/auth");

const router = express.Router();

// GET /api/v1/tables/public — Public table numbers for customer QR/dine-in selector
router.get("/public", resolveTenant, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, table_number, seats, status
       FROM tables
       WHERE restaurant_id = $1
       ORDER BY table_number ASC`,
      [req.restaurant.id]
    );
    return ok(
      res,
      rows.map((t) => ({
        id: t.id,
        tableNumber: t.table_number,
        seats: t.seats,
        status: t.status
      }))
    );
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/tables — Staff live table occupancy
router.get("/", authenticate, requireActiveSubscription, authorize("owner", "cashier"), async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT t.id, t.table_number, t.seats, t.status, t.created_at,
              (SELECT COUNT(*)::int FROM orders o
               WHERE o.table_id = t.id AND o.status NOT IN ('paid', 'cancelled')) AS open_orders
       FROM tables t
       WHERE t.restaurant_id = $1
       ORDER BY t.table_number ASC`,
      [req.user.restaurantId]
    );
    return ok(
      res,
      rows.map((t) => ({
        id: t.id,
        tableNumber: t.table_number,
        seats: t.seats,
        status: t.status,
        openOrders: t.open_orders
      }))
    );
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/tables — Owner creates table (enforces subscription max_tables limit)
router.post("/", authenticate, requireActiveSubscription, authorize("owner"), async (req, res, next) => {
  try {
    const { tableNumber, seats = 4 } = req.body || {};
    if (!tableNumber || Number(seats) <= 0) {
      return fail(res, 400, "VALIDATION_ERROR", "tableNumber and positive seats are required");
    }

    // Enforce plan max_tables limit
    const maxTables = req.subscription?.max_tables;
    if (maxTables !== null && maxTables !== undefined) {
      const cntRes = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM tables WHERE restaurant_id = $1`,
        [req.user.restaurantId]
      );
      if (cntRes.rows[0].cnt >= maxTables) {
        return fail(
          res,
          403,
          "PLAN_LIMIT_REACHED",
          `Your ${req.subscription.plan_name} plan allows up to ${maxTables} tables. Upgrade to add more.`
        );
      }
    }

    const { rows } = await pool.query(
      `INSERT INTO tables (restaurant_id, table_number, seats)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [req.user.restaurantId, String(tableNumber).trim().toUpperCase(), parseInt(seats, 10)]
    );
    return ok(
      res,
      {
        id: rows[0].id,
        tableNumber: rows[0].table_number,
        seats: rows[0].seats,
        status: rows[0].status
      },
      "Table created",
      201
    );
  } catch (err) {
    if (err.code === "23505") {
      return fail(res, 409, "CONFLICT", "A table with that tableNumber already exists");
    }
    return next(err);
  }
});

// PATCH /api/v1/tables/:id — Update table or release table (blocked if unpaid order exists)
router.patch("/:id", authenticate, requireActiveSubscription, authorize("owner", "cashier"), async (req, res, next) => {
  try {
    const { tableNumber, seats, status } = req.body || {};

    if (status === "available") {
      const openRes = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM orders
         WHERE table_id = $1 AND restaurant_id = $2 AND status NOT IN ('paid', 'cancelled')`,
        [req.params.id, req.user.restaurantId]
      );
      if (openRes.rows[0].cnt > 0) {
        return fail(res, 409, "CONFLICT", "Cannot release table while an unpaid order is still open");
      }
    }

    const { rows } = await pool.query(
      `UPDATE tables
       SET table_number = COALESCE($1, table_number),
           seats = COALESCE($2, seats),
           status = COALESCE($3, status)
       WHERE id = $4 AND restaurant_id = $5
       RETURNING *`,
      [
        tableNumber ? String(tableNumber).trim().toUpperCase() : null,
        seats ? parseInt(seats, 10) : null,
        status || null,
        req.params.id,
        req.user.restaurantId
      ]
    );
    if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Table not found");
    return ok(
      res,
      {
        id: rows[0].id,
        tableNumber: rows[0].table_number,
        seats: rows[0].seats,
        status: rows[0].status
      },
      "Table updated"
    );
  } catch (err) {
    if (err.code === "23505") {
      return fail(res, 409, "CONFLICT", "Duplicate tableNumber");
    }
    return next(err);
  }
});

// POST /api/v1/tables/bulk-delete — Owner deletes multiple tables (skips tables with active unpaid orders)
router.post("/bulk-delete", authenticate, requireActiveSubscription, authorize("owner"), async (req, res, next) => {
  try {
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))];
    if (ids.length === 0) {
      return fail(res, 400, "VALIDATION_ERROR", "Select at least one table to delete");
    }
    const busyRes = await pool.query(
      `SELECT DISTINCT table_id FROM orders
       WHERE restaurant_id = $1 AND table_id = ANY($2::uuid[]) AND status NOT IN ('paid', 'cancelled')`,
      [req.user.restaurantId, ids]
    );
    const busySet = new Set(busyRes.rows.map((r) => String(r.table_id)));
    const deletableIds = ids.filter((id) => !busySet.has(id));
    let deletedIds = [];
    if (deletableIds.length > 0) {
      const delRes = await pool.query(
        `DELETE FROM tables WHERE restaurant_id = $1 AND id = ANY($2::uuid[]) RETURNING id`,
        [req.user.restaurantId, deletableIds]
      );
      deletedIds = delRes.rows.map((r) => r.id);
    }
    const skippedCount = busySet.size;
    const msg = skippedCount > 0
      ? `Deleted ${deletedIds.length} table(s). Skipped ${skippedCount} table(s) with active unpaid orders.`
      : `Deleted ${deletedIds.length} table(s)`;
    return ok(res, { deletedCount: deletedIds.length, skippedCount, deletedIds }, msg);
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/v1/tables/:id — Owner deletes table if no unpaid order
router.delete("/:id", authenticate, requireActiveSubscription, authorize("owner"), async (req, res, next) => {
  try {
    const openRes = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM orders
       WHERE table_id = $1 AND restaurant_id = $2 AND status NOT IN ('paid', 'cancelled')`,
      [req.params.id, req.user.restaurantId]
    );
    if (openRes.rows[0].cnt > 0) {
      return fail(res, 409, "CONFLICT", "Cannot delete a table that has active unpaid orders");
    }
    const { rows } = await pool.query(
      `DELETE FROM tables WHERE id = $1 AND restaurant_id = $2 RETURNING id`,
      [req.params.id, req.user.restaurantId]
    );
    if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Table not found");
    return ok(res, null, "Table deleted");
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
