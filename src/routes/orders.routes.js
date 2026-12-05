const express = require("express");
const { pool, withTransaction } = require("../config/db");
const { ok, fail, generateOrderNumber, toMoney } = require("../utils/response");
const { authenticate, optionalAuth, authorize, resolveTenant, requireActiveSubscription } = require("../middleware/auth");

const router = express.Router();
const ALLOWED_TRANSITIONS = { pending: ["cooking", "cancelled"], cooking: ["ready", "cancelled"], ready: ["served"], served: ["paid"], paid: [], cancelled: [] };

async function hydrateOrders(ordersRows) {
  if (!ordersRows.length) return [];
  const ids = ordersRows.map((o) => o.id);
  const itemsRes = await pool.query(`SELECT * FROM order_items WHERE order_id = ANY($1::uuid[]) ORDER BY id ASC`, [ids]);
  const byOrder = {};
  for (const it of itemsRes.rows) {
    if (!byOrder[it.order_id]) byOrder[it.order_id] = [];
    byOrder[it.order_id].push({
      id: it.id, menuItemId: it.menu_item_id, name: it.name_snapshot,
      unitPrice: toMoney(it.unit_price_snapshot), unitCost: toMoney(it.unit_cost_snapshot),
      quantity: it.quantity, notes: it.notes || "", lineTotal: toMoney(it.line_total)
    });
  }
  return ordersRows.map((o) => ({
    id: o.id, orderNumber: o.order_number, orderType: o.order_type,
    fulfillmentType: o.fulfillment_type || (o.order_type === "dine_in" ? "dine_in" : "pickup"),
    tableId: o.table_id, tableNumber: o.table_number || null, customerId: o.customer_id || null,
    customerName: o.customer_name || "", customerPhone: o.customer_phone || "",
    deliveryAddress: o.delivery_address || "", deliverySangkat: o.delivery_sangkat || "", deliveryNotes: o.delivery_notes || "",
    deliveryLat: o.delivery_lat !== null && o.delivery_lat !== undefined ? Number(o.delivery_lat) : null,
    deliveryLng: o.delivery_lng !== null && o.delivery_lng !== undefined ? Number(o.delivery_lng) : null,
    status: o.status, subtotal: toMoney(o.subtotal), discountAmount: toMoney(o.discount_amount), totalAmount: toMoney(o.total_amount),
    createdAt: o.created_at, updatedAt: o.updated_at, items: byOrder[o.id] || []
  }));
}

router.post("/", optionalAuth, resolveTenant, requireActiveSubscription, async (req, res, next) => {
  try {
    const { orderType = "dine_in", fulfillmentType, tableNumber, customerName = "", customerPhone = "", deliveryAddress = "", deliverySangkat = "", deliveryNotes = "", deliveryLat = null, deliveryLng = null, items } = req.body || {};
    if (!["dine_in", "takeaway"].includes(orderType)) return fail(res, 400, "VALIDATION_ERROR", "orderType must be 'dine_in' or 'takeaway'");
    if (!Array.isArray(items) || items.length === 0) return fail(res, 400, "VALIDATION_ERROR", "Order must contain at least one item");

    let resolvedFulfillment = "dine_in";
    let finalCustomerName = String(customerName || "").trim();
    let finalCustomerPhone = String(customerPhone || "").trim();
    let finalAddress = String(deliveryAddress || "").trim();
    let finalSangkat = String(deliverySangkat || "").trim();
    let finalNotes = String(deliveryNotes || "").trim();
    let finalLat = deliveryLat !== null && deliveryLat !== "" ? Number(deliveryLat) : null;
    let finalLng = deliveryLng !== null && deliveryLng !== "" ? Number(deliveryLng) : null;
    let customerId = null;

    if (orderType === "dine_in") {
      if (!tableNumber) return fail(res, 400, "VALIDATION_ERROR", "tableNumber is required for dine_in orders");
    } else {
      if (!req.customer && !req.user) return fail(res, 401, "CUSTOMER_AUTH_REQUIRED", "Please register or sign in with your customer account before placing a Takeaway / Delivery order.");
      resolvedFulfillment = fulfillmentType === "delivery" ? "delivery" : "pickup";
      if (req.customer) {
        customerId = req.customer.id;
        if (!finalCustomerName) finalCustomerName = req.customer.name;
        if (!finalCustomerPhone) finalCustomerPhone = req.customer.phone;
        if (!finalAddress) finalAddress = req.customer.address || "";
        if (!finalSangkat) finalSangkat = req.customer.sangkat || "";
        if (!finalNotes) finalNotes = req.customer.location_notes || "";
        if (!Number.isFinite(finalLat) && req.customer.latitude !== null) finalLat = Number(req.customer.latitude);
        if (!Number.isFinite(finalLng) && req.customer.longitude !== null) finalLng = Number(req.customer.longitude);
      }
      if (!finalCustomerName || !finalCustomerPhone) return fail(res, 400, "VALIDATION_ERROR", "Full name and phone number are required for Takeaway / Delivery orders");
      if (resolvedFulfillment === "delivery" && !finalAddress && !finalSangkat) return fail(res, 400, "VALIDATION_ERROR", "Delivery address or Sangkat/District is required for Delivery orders");
    }

    const restaurantId = req.restaurant.id;
    const created = await withTransaction(async (client) => {
      let tableRow = null;
      if (orderType === "dine_in") {
        const tRes = await client.query(`SELECT * FROM tables WHERE restaurant_id = $1 AND UPPER(table_number) = UPPER($2)`, [restaurantId, String(tableNumber).trim()]);
        tableRow = tRes.rows[0];
        if (!tableRow) { const e = new Error(`Table '${tableNumber}' not found`); e.statusCode = 404; e.code = "NOT_FOUND"; throw e; }
      }
      if (customerId) {
        await client.query(
          `UPDATE customers SET name = COALESCE(NULLIF($1,''), name), phone = COALESCE(NULLIF($2,''), phone),
           address = CASE WHEN $3 <> '' THEN $3 ELSE address END, sangkat = CASE WHEN $4 <> '' THEN $4 ELSE sangkat END,
           location_notes = CASE WHEN $5 <> '' THEN $5 ELSE location_notes END, latitude = COALESCE($6, latitude),
           longitude = COALESCE($7, longitude), updated_at = NOW() WHERE id = $8`,
          [finalCustomerName, finalCustomerPhone, finalAddress, finalSangkat, finalNotes, Number.isFinite(finalLat) ? finalLat : null, Number.isFinite(finalLng) ? finalLng : null, customerId]
        );
      }

      const menuRes = await client.query(`SELECT * FROM menu_items WHERE restaurant_id = $1 AND id = ANY($2::uuid[])`, [restaurantId, items.map((i) => i.menuItemId)]);
      const menuById = Object.fromEntries(menuRes.rows.map((m) => [m.id, m]));
      let subtotal = 0;
      const preparedItems = [];
      for (const line of items) {
        const qty = parseInt(line.quantity, 10);
        const m = menuById[line.menuItemId];
        if (!qty || qty <= 0) { const e = new Error("Quantity must be positive"); e.statusCode = 400; e.code = "VALIDATION_ERROR"; throw e; }
        if (!m) { const e = new Error("Menu item not found"); e.statusCode = 404; e.code = "NOT_FOUND"; throw e; }
        if (!m.is_available) { const e = new Error(`'${m.name}' is sold out`); e.statusCode = 400; e.code = "VALIDATION_ERROR"; throw e; }
        const unitPrice = toMoney(m.price), unitCost = toMoney(m.unit_cost), lineTotal = toMoney(unitPrice * qty);
        subtotal = toMoney(subtotal + lineTotal);
        preparedItems.push({ menuItemId: m.id, name: m.name, unitPrice, unitCost, quantity: qty, notes: String(line.notes || "").trim(), lineTotal });
      }

      const orderRes = await client.query(
        `INSERT INTO orders (restaurant_id, order_number, order_type, fulfillment_type, table_id, customer_id, customer_name, customer_phone, delivery_address, delivery_sangkat, delivery_notes, delivery_lat, delivery_lng, status, subtotal, discount_amount, total_amount)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'pending',$14,0.00,$14) RETURNING *`,
        [restaurantId, generateOrderNumber(), orderType, resolvedFulfillment, tableRow ? tableRow.id : null, customerId, finalCustomerName || (tableRow ? `Table ${tableRow.table_number} Guest` : "Takeaway Guest"), finalCustomerPhone, finalAddress || null, finalSangkat || null, finalNotes || null, Number.isFinite(finalLat) ? finalLat : null, Number.isFinite(finalLng) ? finalLng : null, subtotal]
      );
      const order = orderRes.rows[0];
      for (const it of preparedItems) {
        await client.query(`INSERT INTO order_items (order_id, menu_item_id, name_snapshot, unit_price_snapshot, unit_cost_snapshot, quantity, notes, line_total) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [order.id, it.menuItemId, it.name, it.unitPrice, it.unitCost, it.quantity, it.notes, it.lineTotal]);
      }
      if (tableRow) await client.query(`UPDATE tables SET status = 'occupied' WHERE id = $1`, [tableRow.id]);

      return { id: order.id, orderNumber: order.order_number, orderType: order.order_type, fulfillmentType: order.fulfillment_type, tableNumber: tableRow ? tableRow.table_number : null, customerName: order.customer_name, customerPhone: order.customer_phone, deliveryAddress: order.delivery_address || "", deliverySangkat: order.delivery_sangkat || "", deliveryNotes: order.delivery_notes || "", status: order.status, subtotal: toMoney(order.subtotal), discountAmount: toMoney(order.discount_amount), totalAmount: toMoney(order.total_amount), createdAt: order.created_at, items: preparedItems };
    });

    return ok(res, created, "Order submitted to kitchen", 201);
  } catch (err) {
    if (err.statusCode) return fail(res, err.statusCode, err.code || "ERROR", err.message);
    return next(err);
  }
});

router.get("/track/:orderNumber", async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT o.*, t.table_number, r.name AS restaurant_name, r.slug AS restaurant_slug FROM orders o LEFT JOIN tables t ON t.id = o.table_id JOIN restaurants r ON r.id = o.restaurant_id WHERE UPPER(o.order_number) = UPPER($1)`, [req.params.orderNumber.trim()]);
    if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Order number not found");
    const hydrated = await hydrateOrders(rows);
    return ok(res, { ...hydrated[0], restaurantName: rows[0].restaurant_name, restaurantSlug: rows[0].restaurant_slug });
  } catch (err) { return next(err); }
});

router.get("/", authenticate, requireActiveSubscription, authorize("owner", "cashier", "kitchen"), async (req, res, next) => {
  try {
    const { status, tableNumber, from, to, orderType } = req.query;
    const params = [req.user.restaurantId], where = ["o.restaurant_id = $1"];
    if (status) { const list = String(status).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean); if (list.length) { params.push(list); where.push(`o.status = ANY($${params.length}::text[])`); } }
    if (tableNumber) { params.push(String(tableNumber).trim().toUpperCase()); where.push(`UPPER(t.table_number) = $${params.length}`); }
    if (orderType) { params.push(String(orderType).trim().toLowerCase()); where.push(`o.order_type = $${params.length}`); }
    if (from) { params.push(from); where.push(`o.created_at::date >= $${params.length}::date`); }
    if (to) { params.push(to); where.push(`o.created_at::date <= $${params.length}::date`); }
    const sortDir = req.user.role === "kitchen" || (status && status.includes("pending")) ? "ASC" : "DESC";
    const { rows } = await pool.query(`SELECT o.*, t.table_number FROM orders o LEFT JOIN tables t ON t.id = o.table_id WHERE ${where.join(" AND ")} ORDER BY o.created_at ${sortDir} LIMIT 200`, params);
    return ok(res, await hydrateOrders(rows));
  } catch (err) { return next(err); }
});

router.patch("/:id/status", authenticate, requireActiveSubscription, authorize("owner", "cashier", "kitchen"), async (req, res, next) => {
  try {
    const nextStatus = String(req.body?.status || "").toLowerCase();
    if (!nextStatus) return fail(res, 400, "VALIDATION_ERROR", "status is required");
    const updated = await withTransaction(async (client) => {
      const order = (await client.query(`SELECT * FROM orders WHERE id = $1 AND restaurant_id = $2 FOR UPDATE`, [req.params.id, req.user.restaurantId])).rows[0];
      if (!order) { const e = new Error("Order not found"); e.statusCode = 404; e.code = "NOT_FOUND"; throw e; }
      if (!(ALLOWED_TRANSITIONS[order.status] || []).includes(nextStatus)) { const e = new Error(`Invalid transition '${order.status}' -> '${nextStatus}'`); e.statusCode = 400; e.code = "VALIDATION_ERROR"; throw e; }
      if (nextStatus === "paid") { const e = new Error("Use POST /api/v1/payments to mark an order as paid"); e.statusCode = 400; e.code = "VALIDATION_ERROR"; throw e; }
      const up = (await client.query(`UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`, [nextStatus, order.id])).rows[0];
      if (nextStatus === "cancelled" && order.table_id) {
        const other = (await client.query(`SELECT COUNT(*)::int AS cnt FROM orders WHERE table_id = $1 AND id <> $2 AND status NOT IN ('paid','cancelled')`, [order.table_id, order.id])).rows[0].cnt;
        if (other === 0) await client.query(`UPDATE tables SET status = 'available' WHERE id = $1`, [order.table_id]);
      }
      return up;
    });
    return ok(res, { id: updated.id, status: updated.status, updatedAt: updated.updated_at }, "Order status updated");
  } catch (err) { if (err.statusCode) return fail(res, err.statusCode, err.code || "ERROR", err.message); return next(err); }
});

router.post("/:id/items", authenticate, requireActiveSubscription, authorize("owner", "cashier"), async (req, res, next) => {
  try {
    const { items } = req.body || {};
    if (!Array.isArray(items) || !items.length) return fail(res, 400, "VALIDATION_ERROR", "items array is required");
    const updated = await withTransaction(async (client) => {
      const order = (await client.query(`SELECT * FROM orders WHERE id = $1 AND restaurant_id = $2 FOR UPDATE`, [req.params.id, req.user.restaurantId])).rows[0];
      if (!order) { const e = new Error("Order not found"); e.statusCode = 404; e.code = "NOT_FOUND"; throw e; }
      if (["paid", "cancelled"].includes(order.status)) { const e = new Error("Cannot modify paid or cancelled order"); e.statusCode = 409; e.code = "CONFLICT"; throw e; }
      const mRes = await client.query(`SELECT * FROM menu_items WHERE restaurant_id = $1 AND id = ANY($2::uuid[])`, [req.user.restaurantId, items.map((i) => i.menuItemId)]);
      const menuById = Object.fromEntries(mRes.rows.map((m) => [m.id, m]));
      for (const line of items) {
        const qty = parseInt(line.quantity, 10), m = menuById[line.menuItemId];
        if (!m || !qty || qty <= 0) { const e = new Error("Invalid item or quantity"); e.statusCode = 400; e.code = "VALIDATION_ERROR"; throw e; }
        const up = toMoney(m.price), uc = toMoney(m.unit_cost);
        await client.query(`INSERT INTO order_items (order_id, menu_item_id, name_snapshot, unit_price_snapshot, unit_cost_snapshot, quantity, notes, line_total) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [order.id, m.id, m.name, up, uc, qty, String(line.notes || "").trim(), toMoney(up * qty)]);
      }
      const newSub = toMoney((await client.query(`SELECT COALESCE(SUM(line_total),0) AS s FROM order_items WHERE order_id = $1`, [order.id])).rows[0].s);
      const newTot = toMoney(Math.max(0, newSub - Number(order.discount_amount)));
      return (await client.query(`UPDATE orders SET subtotal = $1, total_amount = $2, updated_at = NOW() WHERE id = $3 RETURNING *`, [newSub, newTot, order.id])).rows[0];
    });
    return ok(res, { id: updated.id, subtotal: toMoney(updated.subtotal), totalAmount: toMoney(updated.total_amount) }, "Items added");
  } catch (err) { if (err.statusCode) return fail(res, err.statusCode, err.code || "ERROR", err.message); return next(err); }
});

router.delete("/:id/items/:itemId", authenticate, requireActiveSubscription, authorize("owner", "cashier"), async (req, res, next) => {
  try {
    const updated = await withTransaction(async (client) => {
      const order = (await client.query(`SELECT * FROM orders WHERE id = $1 AND restaurant_id = $2 FOR UPDATE`, [req.params.id, req.user.restaurantId])).rows[0];
      if (!order) { const e = new Error("Order not found"); e.statusCode = 404; e.code = "NOT_FOUND"; throw e; }
      if (!["pending", "cooking"].includes(order.status)) { const e = new Error("Only pending/cooking items can be removed"); e.statusCode = 409; e.code = "CONFLICT"; throw e; }
      const del = await client.query(`DELETE FROM order_items WHERE id = $1 AND order_id = $2 RETURNING id`, [req.params.itemId, order.id]);
      if (!del.rows[0]) { const e = new Error("Order item not found"); e.statusCode = 404; e.code = "NOT_FOUND"; throw e; }
      const newSub = toMoney((await client.query(`SELECT COALESCE(SUM(line_total),0) AS s FROM order_items WHERE order_id = $1`, [order.id])).rows[0].s);
      const newTot = toMoney(Math.max(0, newSub - Number(order.discount_amount)));
      return (await client.query(`UPDATE orders SET subtotal = $1, total_amount = $2, updated_at = NOW() WHERE id = $3 RETURNING *`, [newSub, newTot, order.id])).rows[0];
    });
    return ok(res, { id: updated.id, subtotal: toMoney(updated.subtotal), totalAmount: toMoney(updated.total_amount) }, "Item removed");
  } catch (err) { if (err.statusCode) return fail(res, err.statusCode, err.code || "ERROR", err.message); return next(err); }
});

module.exports = router;
