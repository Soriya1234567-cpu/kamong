const express = require("express");
const { pool, withTransaction } = require("../config/db");
const { ok, fail, generateOrderNumber, toMoney } = require("../utils/response");
const {
  authenticate,
  optionalAuth,
  authorize,
  resolveTenant,
  requireActiveSubscription
} = require("../middleware/auth");

const router = express.Router();

const ALLOWED_TRANSITIONS = {
  pending: ["cooking", "cancelled"],
  cooking: ["ready", "cancelled"],
  ready: ["served"],
  served: ["paid"],
  paid: [],
  cancelled: []
};

async function hydrateOrders(ordersRows) {
  if (!ordersRows.length) return [];
  const ids = ordersRows.map((o) => o.id);
  const itemsRes = await pool.query(
    `SELECT * FROM order_items WHERE order_id = ANY($1::uuid[]) ORDER BY id ASC`,
    [ids]
  );
  const byOrder = {};
  for (const it of itemsRes.rows) {
    if (!byOrder[it.order_id]) byOrder[it.order_id] = [];
    byOrder[it.order_id].push({
      id: it.id,
      menuItemId: it.menu_item_id,
      name: it.name_snapshot,
      unitPrice: toMoney(it.unit_price_snapshot),
      unitCost: toMoney(it.unit_cost_snapshot),
      quantity: it.quantity,
      notes: it.notes || "",
      lineTotal: toMoney(it.line_total)
    });
  }

  return ordersRows.map((o) => ({
    id: o.id,
    orderNumber: o.order_number,
    orderType: o.order_type,
    tableId: o.table_id,
    tableNumber: o.table_number || null,
    customerName: o.customer_name || "",
    customerPhone: o.customer_phone || "",
    status: o.status,
    subtotal: toMoney(o.subtotal),
    discountAmount: toMoney(o.discount_amount),
    totalAmount: toMoney(o.total_amount),
    createdAt: o.created_at,
    updatedAt: o.updated_at,
    items: byOrder[o.id] || []
  }));
}

// POST /api/v1/orders — Public QR / Takeaway OR Cashier/Owner order creation (ACID Transaction)
router.post("/", optionalAuth, resolveTenant, requireActiveSubscription, async (req, res, next) => {
  try {
    const {
      orderType = "dine_in",
      tableNumber,
      customerName = "",
      customerPhone = "",
      items
    } = req.body || {};

    if (!["dine_in", "takeaway"].includes(orderType)) {
      return fail(res, 400, "VALIDATION_ERROR", "orderType must be 'dine_in' or 'takeaway'");
    }
    if (!Array.isArray(items) || items.length === 0) {
      return fail(res, 400, "VALIDATION_ERROR", "Order must contain at least one item");
    }
    if (orderType === "dine_in" && !tableNumber) {
      return fail(res, 400, "VALIDATION_ERROR", "tableNumber is required for dine_in orders");
    }

    const restaurantId = req.restaurant.id;

    const created = await withTransaction(async (client) => {
      let tableRow = null;
      if (orderType === "dine_in") {
        const tRes = await client.query(
          `SELECT * FROM tables WHERE restaurant_id = $1 AND UPPER(table_number) = UPPER($2)`,
          [restaurantId, String(tableNumber).trim()]
        );
        tableRow = tRes.rows[0];
        if (!tableRow) {
          const err = new Error(`Table '${tableNumber}' does not exist in this restaurant`);
          err.statusCode = 404;
          err.code = "NOT_FOUND";
          throw err;
        }
      }

      // Fetch menu items to snapshot price & unit_cost
      const itemIds = items.map((i) => i.menuItemId);
      const menuRes = await client.query(
        `SELECT * FROM menu_items WHERE restaurant_id = $1 AND id = ANY($2::uuid[])`,
        [restaurantId, itemIds]
      );
      const menuById = {};
      for (const m of menuRes.rows) menuById[m.id] = m;

      let subtotal = 0;
      const preparedItems = [];
      for (const line of items) {
        const qty = parseInt(line.quantity, 10);
        if (!qty || qty <= 0) {
          const err = new Error("Each item quantity must be a positive integer");
          err.statusCode = 400;
          err.code = "VALIDATION_ERROR";
          throw err;
        }
        const m = menuById[line.menuItemId];
        if (!m) {
          const err = new Error(`Menu item ${line.menuItemId} not found`);
          err.statusCode = 404;
          err.code = "NOT_FOUND";
          throw err;
        }
        if (!m.is_available) {
          const err = new Error(`Menu item '${m.name}' is currently sold out`);
          err.statusCode = 400;
          err.code = "VALIDATION_ERROR";
          throw err;
        }
        const unitPrice = toMoney(m.price);
        const unitCost = toMoney(m.unit_cost);
        const lineTotal = toMoney(unitPrice * qty);
        subtotal = toMoney(subtotal + lineTotal);

        preparedItems.push({
          menuItemId: m.id,
          name: m.name,
          unitPrice,
          unitCost,
          quantity: qty,
          notes: String(line.notes || "").trim(),
          lineTotal
        });
      }

      const orderNumber = generateOrderNumber();
      const orderRes = await client.query(
        `INSERT INTO orders
           (restaurant_id, order_number, order_type, table_id, customer_name, customer_phone, status, subtotal, discount_amount, total_amount)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, 0.00, $7)
         RETURNING *`,
        [
          restaurantId,
          orderNumber,
          orderType,
          tableRow ? tableRow.id : null,
          String(customerName || (tableRow ? `Table ${tableRow.table_number} Guest` : "Takeaway Guest")).trim(),
          String(customerPhone || "").trim(),
          subtotal
        ]
      );
      const order = orderRes.rows[0];

      for (const it of preparedItems) {
        await client.query(
          `INSERT INTO order_items
             (order_id, menu_item_id, name_snapshot, unit_price_snapshot, unit_cost_snapshot, quantity, notes, line_total)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [order.id, it.menuItemId, it.name, it.unitPrice, it.unitCost, it.quantity, it.notes, it.lineTotal]
        );
      }

      if (tableRow) {
        await client.query(
          `UPDATE tables SET status = 'occupied' WHERE id = $1`,
          [tableRow.id]
        );
      }

      return {
        id: order.id,
        orderNumber: order.order_number,
        orderType: order.order_type,
        tableNumber: tableRow ? tableRow.table_number : null,
        customerName: order.customer_name,
        status: order.status,
        subtotal: toMoney(order.subtotal),
        discountAmount: toMoney(order.discount_amount),
        totalAmount: toMoney(order.total_amount),
        createdAt: order.created_at,
        items: preparedItems
      };
    });

    return ok(res, created, "Order submitted to kitchen", 201);
  } catch (err) {
    if (err.statusCode) return fail(res, err.statusCode, err.code || "ERROR", err.message);
    return next(err);
  }
});

// GET /api/v1/orders/track/:orderNumber — Public live order status tracker
router.get("/track/:orderNumber", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT o.*, t.table_number, r.name AS restaurant_name, r.slug AS restaurant_slug
       FROM orders o
       LEFT JOIN tables t ON t.id = o.table_id
       JOIN restaurants r ON r.id = o.restaurant_id
       WHERE UPPER(o.order_number) = UPPER($1)`,
      [req.params.orderNumber.trim()]
    );
    if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Order number not found");
    const hydrated = await hydrateOrders(rows);
    return ok(res, {
      ...hydrated[0],
      restaurantName: rows[0].restaurant_name,
      restaurantSlug: rows[0].restaurant_slug
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/orders — Staff list orders (?status=pending,cooking&tableNumber=T01&from=...&to=...)
router.get("/", authenticate, requireActiveSubscription, authorize("owner", "cashier", "kitchen"), async (req, res, next) => {
  try {
    const { status, tableNumber, from, to, orderType } = req.query;
    const params = [req.user.restaurantId];
    const where = ["o.restaurant_id = $1"];

    if (status) {
      const list = String(status).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
      if (list.length > 0) {
        params.push(list);
        where.push(`o.status = ANY($${params.length}::text[])`);
      }
    }
    if (tableNumber) {
      params.push(String(tableNumber).trim().toUpperCase());
      where.push(`UPPER(t.table_number) = $${params.length}`);
    }
    if (orderType) {
      params.push(String(orderType).trim().toLowerCase());
      where.push(`o.order_type = $${params.length}`);
    }
    if (from) {
      params.push(from);
      where.push(`o.created_at::date >= $${params.length}::date`);
    }
    if (to) {
      params.push(to);
      where.push(`o.created_at::date <= $${params.length}::date`);
    }

    // Kitchen queue must be ordered ASC so oldest tickets are cooked first
    const sortDir = req.user.role === "kitchen" || (status && status.includes("pending")) ? "ASC" : "DESC";

    const { rows } = await pool.query(
      `SELECT o.*, t.table_number
       FROM orders o
       LEFT JOIN tables t ON t.id = o.table_id
       WHERE ${where.join(" AND ")}
       ORDER BY o.created_at ${sortDir}
       LIMIT 200`,
      params
    );

    const hydrated = await hydrateOrders(rows);
    return ok(res, hydrated);
  } catch (err) {
    return next(err);
  }
});

// PATCH /api/v1/orders/:id/status — Kitchen / Cashier / Owner transition order status
router.patch("/:id/status", authenticate, requireActiveSubscription, authorize("owner", "cashier", "kitchen"), async (req, res, next) => {
  try {
    const nextStatus = String(req.body?.status || "").toLowerCase();
    if (!nextStatus) {
      return fail(res, 400, "VALIDATION_ERROR", "status is required");
    }

    const updated = await withTransaction(async (client) => {
      const oRes = await client.query(
        `SELECT * FROM orders WHERE id = $1 AND restaurant_id = $2 FOR UPDATE`,
        [req.params.id, req.user.restaurantId]
      );
      const order = oRes.rows[0];
      if (!order) {
        const err = new Error("Order not found");
        err.statusCode = 404;
        err.code = "NOT_FOUND";
        throw err;
      }

      const allowed = ALLOWED_TRANSITIONS[order.status] || [];
      if (!allowed.includes(nextStatus)) {
        const err = new Error(`Invalid status transition from '${order.status}' to '${nextStatus}'`);
        err.statusCode = 400;
        err.code = "VALIDATION_ERROR";
        throw err;
      }

      if (nextStatus === "paid") {
        const err = new Error("Use POST /api/v1/payments to mark an order as paid");
        err.statusCode = 400;
        err.code = "VALIDATION_ERROR";
        throw err;
      }

      const upRes = await client.query(
        `UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
        [nextStatus, order.id]
      );

      // If cancelled and linked to a table, free table if no other open orders exist
      if (nextStatus === "cancelled" && order.table_id) {
        const otherOpen = await client.query(
          `SELECT COUNT(*)::int AS cnt FROM orders
           WHERE table_id = $1 AND id <> $2 AND status NOT IN ('paid', 'cancelled')`,
          [order.table_id, order.id]
        );
        if (otherOpen.rows[0].cnt === 0) {
          await client.query(`UPDATE tables SET status = 'available' WHERE id = $1`, [order.table_id]);
        }
      }

      return upRes.rows[0];
    });

    return ok(
      res,
      {
        id: updated.id,
        status: updated.status,
        updatedAt: updated.updated_at
      },
      "Order status updated"
    );
  } catch (err) {
    if (err.statusCode) return fail(res, err.statusCode, err.code || "ERROR", err.message);
    return next(err);
  }
});

// POST /api/v1/orders/:id/items — Cashier/Owner appends additional items to an unpaid order
router.post("/:id/items", authenticate, requireActiveSubscription, authorize("owner", "cashier"), async (req, res, next) => {
  try {
    const { items } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return fail(res, 400, "VALIDATION_ERROR", "items array is required");
    }

    const updated = await withTransaction(async (client) => {
      const oRes = await client.query(
        `SELECT * FROM orders WHERE id = $1 AND restaurant_id = $2 FOR UPDATE`,
        [req.params.id, req.user.restaurantId]
      );
      const order = oRes.rows[0];
      if (!order) {
        const err = new Error("Order not found");
        err.statusCode = 404;
        err.code = "NOT_FOUND";
        throw err;
      }
      if (["paid", "cancelled"].includes(order.status)) {
        const err = new Error("Cannot modify a paid or cancelled order");
        err.statusCode = 409;
        err.code = "CONFLICT";
        throw err;
      }

      const menuIds = items.map((i) => i.menuItemId);
      const mRes = await client.query(
        `SELECT * FROM menu_items WHERE restaurant_id = $1 AND id = ANY($2::uuid[])`,
        [req.user.restaurantId, menuIds]
      );
      const menuById = {};
      for (const m of mRes.rows) menuById[m.id] = m;

      for (const line of items) {
        const qty = parseInt(line.quantity, 10);
        const m = menuById[line.menuItemId];
        if (!m || !qty || qty <= 0) {
          const err = new Error("Invalid menuItemId or quantity");
          err.statusCode = 400;
          err.code = "VALIDATION_ERROR";
          throw err;
        }
        const unitPrice = toMoney(m.price);
        const unitCost = toMoney(m.unit_cost);
        const lineTotal = toMoney(unitPrice * qty);
        await client.query(
          `INSERT INTO order_items
             (order_id, menu_item_id, name_snapshot, unit_price_snapshot, unit_cost_snapshot, quantity, notes, line_total)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [order.id, m.id, m.name, unitPrice, unitCost, qty, String(line.notes || "").trim(), lineTotal]
        );
      }

      const sumRes = await client.query(
        `SELECT COALESCE(SUM(line_total), 0) AS subtotal FROM order_items WHERE order_id = $1`,
        [order.id]
      );
      const newSub = toMoney(sumRes.rows[0].subtotal);
      const newTotal = toMoney(Math.max(0, newSub - Number(order.discount_amount)));

      const upRes = await client.query(
        `UPDATE orders SET subtotal = $1, total_amount = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
        [newSub, newTotal, order.id]
      );
      return upRes.rows[0];
    });

    return ok(
      res,
      {
        id: updated.id,
        subtotal: toMoney(updated.subtotal),
        totalAmount: toMoney(updated.total_amount)
      },
      "Items added to order"
    );
  } catch (err) {
    if (err.statusCode) return fail(res, err.statusCode, err.code || "ERROR", err.message);
    return next(err);
  }
});

// DELETE /api/v1/orders/:id/items/:itemId — Cancel unstarted item & recompute totals
router.delete("/:id/items/:itemId", authenticate, requireActiveSubscription, authorize("owner", "cashier"), async (req, res, next) => {
  try {
    const updated = await withTransaction(async (client) => {
      const oRes = await client.query(
        `SELECT * FROM orders WHERE id = $1 AND restaurant_id = $2 FOR UPDATE`,
        [req.params.id, req.user.restaurantId]
      );
      const order = oRes.rows[0];
      if (!order) {
        const err = new Error("Order not found");
        err.statusCode = 404;
        err.code = "NOT_FOUND";
        throw err;
      }
      if (!["pending", "cooking"].includes(order.status)) {
        const err = new Error("Items can only be removed while order is pending or cooking");
        err.statusCode = 409;
        err.code = "CONFLICT";
        throw err;
      }

      const del = await client.query(
        `DELETE FROM order_items WHERE id = $1 AND order_id = $2 RETURNING id`,
        [req.params.itemId, order.id]
      );
      if (!del.rows[0]) {
        const err = new Error("Order item not found");
        err.statusCode = 404;
        err.code = "NOT_FOUND";
        throw err;
      }

      const sumRes = await client.query(
        `SELECT COALESCE(SUM(line_total), 0) AS subtotal FROM order_items WHERE order_id = $1`,
        [order.id]
      );
      const newSub = toMoney(sumRes.rows[0].subtotal);
      const newTotal = toMoney(Math.max(0, newSub - Number(order.discount_amount)));

      const upRes = await client.query(
        `UPDATE orders SET subtotal = $1, total_amount = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
        [newSub, newTotal, order.id]
      );
      return upRes.rows[0];
    });

    return ok(
      res,
      {
        id: updated.id,
        subtotal: toMoney(updated.subtotal),
        totalAmount: toMoney(updated.total_amount)
      },
      "Item removed and order recalculated"
    );
  } catch (err) {
    if (err.statusCode) return fail(res, err.statusCode, err.code || "ERROR", err.message);
    return next(err);
  }
});

module.exports = router;
