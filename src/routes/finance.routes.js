const express = require("express");
const { pool, withTransaction } = require("../config/db");
const { ok, fail, toMoney } = require("../utils/response");
const { notifyOrderPaymentToTelegram } = require("../services/telegramAutoMatch");
const {
  authenticate,
  authorize,
  requireActiveSubscription,
  requirePlanFeature
} = require("../middleware/auth");

const router = express.Router();
const VALID_PAY_METHODS = ["cash", "qr", "card"];
const VALID_EXPENSE_CATS = ["cogs", "labor", "rent", "utility", "supplies", "waste"];

// POST /api/v1/payments — Record payment, set order 'paid', and free table (ACID Transaction)
router.post("/payments", authenticate, requireActiveSubscription, authorize("owner", "cashier"), async (req, res, next) => {
  try {
    const { orderId, method, amountPaid, discountAmount = 0 } = req.body || {};
    if (!orderId || !method) {
      return fail(res, 400, "VALIDATION_ERROR", "orderId and method ('cash', 'qr', 'card') are required");
    }
    if (!VALID_PAY_METHODS.includes(String(method).toLowerCase())) {
      return fail(res, 400, "VALIDATION_ERROR", "method must be 'cash', 'qr', or 'card'");
    }
    const disc = toMoney(discountAmount);
    if (disc < 0) {
      return fail(res, 400, "VALIDATION_ERROR", "discountAmount cannot be negative");
    }

    const settled = await withTransaction(async (client) => {
      const oRes = await client.query(
        `SELECT * FROM orders WHERE id = $1 AND restaurant_id = $2 FOR UPDATE`,
        [orderId, req.user.restaurantId]
      );
      const order = oRes.rows[0];
      if (!order) {
        const err = new Error("Order not found");
        err.statusCode = 404;
        err.code = "NOT_FOUND";
        throw err;
      }
      if (order.status === "paid") {
        const err = new Error("This order has already been paid");
        err.statusCode = 409;
        err.code = "CONFLICT";
        throw err;
      }
      if (order.status === "cancelled") {
        const err = new Error("Cannot record payment for a cancelled order");
        err.statusCode = 409;
        err.code = "CONFLICT";
        throw err;
      }

      const finalTotal = toMoney(Math.max(0, Number(order.subtotal) - disc));
      const paidVal = amountPaid !== undefined ? toMoney(amountPaid) : finalTotal;
      if (paidVal < finalTotal) {
        const err = new Error(`Amount paid ($${paidVal.toFixed(2)}) is less than order total ($${finalTotal.toFixed(2)})`);
        err.statusCode = 400;
        err.code = "VALIDATION_ERROR";
        throw err;
      }

      await client.query(
        `UPDATE orders
         SET discount_amount = $1, total_amount = $2, status = 'paid', updated_at = NOW()
         WHERE id = $3`,
        [disc, finalTotal, order.id]
      );

      const pRes = await client.query(
        `INSERT INTO payments (restaurant_id, order_id, method, amount_paid, received_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [req.user.restaurantId, order.id, String(method).toLowerCase(), finalTotal, req.user.id]
      );

      let tableStatus = null;
      if (order.table_id) {
        const openOther = await client.query(
          `SELECT COUNT(*)::int AS cnt FROM orders
           WHERE table_id = $1 AND id <> $2 AND status NOT IN ('paid', 'cancelled')`,
          [order.table_id, order.id]
        );
        if (openOther.rows[0].cnt === 0) {
          await client.query(`UPDATE tables SET status = 'available' WHERE id = $1`, [order.table_id]);
          tableStatus = "available";
        } else {
          tableStatus = "occupied";
        }
      }

      return {
        paymentId: pRes.rows[0].id,
        orderId: order.id,
        orderNumber: order.order_number,
        orderStatus: "paid",
        tableStatus,
        method: pRes.rows[0].method,
        discountAmount: disc,
        amountPaid: toMoney(pRes.rows[0].amount_paid),
        changeDue: toMoney(paidVal - finalTotal),
        paidAt: pRes.rows[0].paid_at
      };
    });

    pool.query(
      `SELECT r.name AS restaurant_name, o.order_number, o.order_type, t.table_number
       FROM orders o
       JOIN restaurants r ON r.id = o.restaurant_id
       LEFT JOIN tables t ON t.id = o.table_id
       WHERE o.id = $1`,
      [orderId]
    ).then((info) => {
      const row = info.rows[0] || {};
      return notifyOrderPaymentToTelegram({
        restaurantName: row.restaurant_name,
        orderNumber: settled.orderNumber || row.order_number || orderId,
        orderType: row.order_type,
        tableNumber: row.table_number,
        method: settled.method || method,
        amountPaid: settled.amountPaid,
        cashierName: req.user.name
      });
    }).catch((e) => console.warn("[Telegram Order Payment Notify Error]:", e.code || e.message));

    return ok(res, settled, "Payment settled", 201);
  } catch (err) {
    if (err.statusCode) return fail(res, err.statusCode, err.code || "ERROR", err.message);
    return next(err);
  }
});

// GET /api/v1/payments — Sales & payment breakdown
router.get("/payments", authenticate, requireActiveSubscription, authorize("owner", "cashier"), async (req, res, next) => {
  try {
    const { from, to } = req.query;
    const params = [req.user.restaurantId];
    const where = ["p.restaurant_id = $1"];
    if (from) {
      params.push(from);
      where.push(`p.paid_at::date >= $${params.length}::date`);
    }
    if (to) {
      params.push(to);
      where.push(`p.paid_at::date <= $${params.length}::date`);
    }

    const { rows } = await pool.query(
      `SELECT p.id, p.order_id, p.method, p.amount_paid, p.paid_at,
              o.order_number, o.order_type, t.table_number, u.name AS cashier_name
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       LEFT JOIN tables t ON t.id = o.table_id
       LEFT JOIN users u ON u.id = p.received_by
       WHERE ${where.join(" AND ")}
       ORDER BY p.paid_at DESC
       LIMIT 200`,
      params
    );

    const byMethod = { cash: 0, qr: 0, card: 0 };
    let total = 0;
    const items = rows.map((r) => {
      const amt = toMoney(r.amount_paid);
      byMethod[r.method] = toMoney((byMethod[r.method] || 0) + amt);
      total = toMoney(total + amt);
      return {
        id: r.id,
        orderId: r.order_id,
        orderNumber: r.order_number,
        orderType: r.order_type,
        tableNumber: r.table_number,
        method: r.method,
        amountPaid: amt,
        cashierName: r.cashier_name || "Staff",
        paidAt: r.paid_at
      };
    });

    return ok(res, { totalRevenue: total, byMethod, payments: items });
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/expenses — Owner lists expenses (Pro/Enterprise plan)
router.get(
  "/expenses",
  authenticate,
  requireActiveSubscription,
  authorize("owner"),
  requirePlanFeature("has_finance_reports", "Operating Expense Logging"),
  async (req, res, next) => {
    try {
      const { from, to, category } = req.query;
      const params = [req.user.restaurantId];
      const where = ["restaurant_id = $1"];

      if (from) {
        params.push(from);
        where.push(`expense_date >= $${params.length}::date`);
      }
      if (to) {
        params.push(to);
        where.push(`expense_date <= $${params.length}::date`);
      }
      if (category && category !== "all") {
        params.push(String(category).toLowerCase());
        where.push(`category = $${params.length}`);
      }

      const { rows } = await pool.query(
        `SELECT * FROM expenses WHERE ${where.join(" AND ")} ORDER BY expense_date DESC, created_at DESC`,
        params
      );

      return ok(
        res,
        rows.map((e) => ({
          id: e.id,
          title: e.title,
          category: e.category,
          amount: toMoney(e.amount),
          expenseDate: e.expense_date,
          notes: e.notes || "",
          createdAt: e.created_at
        }))
      );
    } catch (err) {
      return next(err);
    }
  }
);

// POST /api/v1/expenses — Owner logs operating expense (Pro/Enterprise)
router.post(
  "/expenses",
  authenticate,
  requireActiveSubscription,
  authorize("owner"),
  requirePlanFeature("has_finance_reports", "Operating Expense Logging"),
  async (req, res, next) => {
    try {
      const { title, category, amount, expenseDate, notes = "" } = req.body || {};
      if (!title || !category || !amount || Number(amount) <= 0) {
        return fail(res, 400, "VALIDATION_ERROR", "title, category, and positive amount are required");
      }
      if (!VALID_EXPENSE_CATS.includes(String(category).toLowerCase())) {
        return fail(res, 400, "VALIDATION_ERROR", `category must be one of: ${VALID_EXPENSE_CATS.join(", ")}`);
      }

      const { rows } = await pool.query(
        `INSERT INTO expenses (restaurant_id, title, category, amount, expense_date, notes, logged_by)
         VALUES ($1, $2, $3, $4, COALESCE($5::date, CURRENT_DATE), $6, $7)
         RETURNING *`,
        [
          req.user.restaurantId,
          String(title).trim(),
          String(category).toLowerCase(),
          toMoney(amount),
          expenseDate || null,
          String(notes).trim(),
          req.user.id
        ]
      );
      const e = rows[0];
      return ok(
        res,
        {
          id: e.id,
          title: e.title,
          category: e.category,
          amount: toMoney(e.amount),
          expenseDate: e.expense_date,
          notes: e.notes || ""
        },
        "Expense recorded",
        201
      );
    } catch (err) {
      return next(err);
    }
  }
);

// POST /api/v1/expenses/bulk-delete — Owner deletes multiple expenses at once
router.post(
  "/expenses/bulk-delete",
  authenticate,
  requireActiveSubscription,
  authorize("owner"),
  requirePlanFeature("has_finance_reports", "Operating Expense Logging"),
  async (req, res, next) => {
    try {
      const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
      const ids = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))];
      if (ids.length === 0) {
        return fail(res, 400, "VALIDATION_ERROR", "Select at least one expense to delete");
      }
      const { rows } = await pool.query(
        `DELETE FROM expenses WHERE restaurant_id = $1 AND id = ANY($2::uuid[]) RETURNING id`,
        [req.user.restaurantId, ids]
      );
      return ok(
        res,
        { deletedCount: rows.length, deletedIds: rows.map((r) => r.id) },
        `Deleted ${rows.length} expense(s)`
      );
    } catch (err) {
      return next(err);
    }
  }
);

// DELETE /api/v1/expenses/:id
router.delete(
  "/expenses/:id",
  authenticate,
  requireActiveSubscription,
  authorize("owner"),
  requirePlanFeature("has_finance_reports", "Operating Expense Logging"),
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        `DELETE FROM expenses WHERE id = $1 AND restaurant_id = $2 RETURNING id`,
        [req.params.id, req.user.restaurantId]
      );
      if (!rows[0]) return fail(res, 404, "NOT_FOUND", "Expense not found");
      return ok(res, null, "Expense deleted");
    } catch (err) {
      return next(err);
    }
  }
);

// GET /api/v1/reports/profit-summary — Revenue, Expenses, Net Profit & Charts (Pro/Enterprise)
router.get(
  "/reports/profit-summary",
  authenticate,
  requireActiveSubscription,
  authorize("owner"),
  requirePlanFeature("has_finance_reports", "Profit & Financial Reports"),
  async (req, res, next) => {
    try {
      const now = new Date();
      const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
      const today = now.toISOString().slice(0, 10);
      const from = req.query.from || firstOfMonth;
      const to = req.query.to || today;
      const restId = req.user.restaurantId;

      const [revRes, expRes, methodRes, catRes, dailyRevRes, dailyExpRes] = await Promise.all([
        pool.query(
          `SELECT COALESCE(SUM(amount_paid), 0) AS total_revenue, COUNT(*)::int AS paid_orders
           FROM payments
           WHERE restaurant_id = $1 AND paid_at::date BETWEEN $2::date AND $3::date`,
          [restId, from, to]
        ),
        pool.query(
          `SELECT COALESCE(SUM(amount), 0) AS total_expenses
           FROM expenses
           WHERE restaurant_id = $1 AND expense_date BETWEEN $2::date AND $3::date`,
          [restId, from, to]
        ),
        pool.query(
          `SELECT method, COALESCE(SUM(amount_paid), 0) AS total
           FROM payments
           WHERE restaurant_id = $1 AND paid_at::date BETWEEN $2::date AND $3::date
           GROUP BY method`,
          [restId, from, to]
        ),
        pool.query(
          `SELECT category, COALESCE(SUM(amount), 0) AS total
           FROM expenses
           WHERE restaurant_id = $1 AND expense_date BETWEEN $2::date AND $3::date
           GROUP BY category`,
          [restId, from, to]
        ),
        pool.query(
          `SELECT TO_CHAR(paid_at::date, 'YYYY-MM-DD') AS day, COALESCE(SUM(amount_paid), 0) AS revenue
           FROM payments
           WHERE restaurant_id = $1 AND paid_at::date BETWEEN $2::date AND $3::date
           GROUP BY paid_at::date ORDER BY paid_at::date ASC`,
          [restId, from, to]
        ),
        pool.query(
          `SELECT TO_CHAR(expense_date, 'YYYY-MM-DD') AS day, COALESCE(SUM(amount), 0) AS expenses
           FROM expenses
           WHERE restaurant_id = $1 AND expense_date BETWEEN $2::date AND $3::date
           GROUP BY expense_date ORDER BY expense_date ASC`,
          [restId, from, to]
        )
      ]);

      const totalRevenue = toMoney(revRes.rows[0].total_revenue);
      const totalExpenses = toMoney(expRes.rows[0].total_expenses);
      const netProfit = toMoney(totalRevenue - totalExpenses);
      const netProfitMarginPct =
        totalRevenue > 0 ? Number(((netProfit / totalRevenue) * 100).toFixed(2)) : 0;

      const expensesByCategory = { cogs: 0, labor: 0, rent: 0, utility: 0, supplies: 0, waste: 0 };
      for (const r of catRes.rows) expensesByCategory[r.category] = toMoney(r.total);

      const revenueByMethod = { cash: 0, qr: 0, card: 0 };
      for (const r of methodRes.rows) revenueByMethod[r.method] = toMoney(r.total);

      // Merge daily series
      const daySet = new Set([
        ...dailyRevRes.rows.map((r) => r.day),
        ...dailyExpRes.rows.map((r) => r.day)
      ]);
      const revMap = Object.fromEntries(dailyRevRes.rows.map((r) => [r.day, toMoney(r.revenue)]));
      const expMap = Object.fromEntries(dailyExpRes.rows.map((r) => [r.day, toMoney(r.expenses)]));
      const dailyTrend = Array.from(daySet)
        .sort()
        .map((day) => ({
          day,
          revenue: revMap[day] || 0,
          expenses: expMap[day] || 0,
          profit: toMoney((revMap[day] || 0) - (expMap[day] || 0))
        }));

      return ok(res, {
        period: { from, to },
        paidOrdersCount: revRes.rows[0].paid_orders,
        totalRevenue,
        totalExpenses,
        netProfit,
        netProfitMarginPct,
        expensesByCategory,
        revenueByMethod,
        dailyTrend
      });
    } catch (err) {
      return next(err);
    }
  }
);

module.exports = router;
