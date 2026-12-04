const express = require("express");
const { pool } = require("../config/db");
const { ok, fail, toMoney } = require("../utils/response");
const {
  BANK_PRESETS,
  buildBakongKHQR,
  parseKhqrPayload,
  resolvePlatformKhqrConfig,
  generateQrDataUrl,
  generateQrPngBuffer,
  resolveBaseUrl
} = require("../utils/khqr");
const {
  authenticate,
  optionalAuth,
  authorize,
  resolveTenant,
  requireActiveSubscription
} = require("../middleware/auth");

const router = express.Router();

// GET /api/v1/qr/banks — Bank presets for direct ABA/ACLEDA/Wing/Chip Mong/Canadia KHQR
router.get("/banks", (_req, res) => {
  return ok(res, BANK_PRESETS);
});

// POST /api/v1/qr/khqr/decode — Parse an existing ABA / ACLEDA / Bakong KHQR payload string
router.post("/khqr/decode", authenticate, authorize("owner", "super_admin"), (req, res) => {
  try {
    const { qrString } = req.body || {};
    if (!qrString) {
      return fail(res, 400, "VALIDATION_ERROR", "qrString is required");
    }
    const parsed = parseKhqrPayload(qrString);
    return ok(res, parsed, "KHQR decoded successfully");
  } catch (err) {
    return fail(res, 400, "VALIDATION_ERROR", err.message);
  }
});

// GET /api/v1/qr/table?restaurant=slug&table=T01&baseUrl=...&download=true
router.get("/table", optionalAuth, resolveTenant, async (req, res, next) => {
  try {
    const tableNum = String(req.query.table || "").trim().toUpperCase();
    if (!tableNum) {
      return fail(res, 400, "VALIDATION_ERROR", "table query parameter is required (e.g. ?table=T01)");
    }

    const { rows } = await pool.query(
      `SELECT id, table_number, seats, status FROM tables
       WHERE restaurant_id = $1 AND UPPER(table_number) = $2`,
      [req.restaurant.id, tableNum]
    );
    const table = rows[0];
    if (!table) {
      return fail(res, 404, "NOT_FOUND", `Table '${tableNum}' not found`);
    }

    const baseUrl = resolveBaseUrl(req);
    const url = `${baseUrl}/?restaurant=${encodeURIComponent(req.restaurant.slug)}&table=${encodeURIComponent(table.table_number)}#menu`;

    if (String(req.query.download).toLowerCase() === "true" || req.query.format === "png") {
      const pngBuffer = await generateQrPngBuffer(url, { width: 640, errorCorrectionLevel: "H" });
      res.setHeader("Content-Type", "image/png");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="kamong-${req.restaurant.slug}-${table.table_number}-qr.png"`
      );
      return res.send(pngBuffer);
    }

    const qrDataUrl = await generateQrDataUrl(url, { width: 360, errorCorrectionLevel: "H" });
    return ok(res, {
      tableId: table.id,
      tableNumber: table.table_number,
      seats: table.seats,
      status: table.status,
      restaurantName: req.restaurant.name,
      restaurantSlug: req.restaurant.slug,
      url,
      qrDataUrl
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/qr/tables/batch?restaurant=slug&baseUrl=...
router.get("/tables/batch", optionalAuth, resolveTenant, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT t.id, t.table_number, t.seats, t.status,
              (SELECT COUNT(*)::int FROM orders o
               WHERE o.table_id = t.id AND o.status NOT IN ('paid', 'cancelled')) AS open_orders
       FROM tables t
       WHERE t.restaurant_id = $1
       ORDER BY t.table_number ASC`,
      [req.restaurant.id]
    );

    const baseUrl = resolveBaseUrl(req);
    const results = await Promise.all(
      rows.map(async (t) => {
        const url = `${baseUrl}/?restaurant=${encodeURIComponent(req.restaurant.slug)}&table=${encodeURIComponent(t.table_number)}#menu`;
        const qrDataUrl = await generateQrDataUrl(url, { width: 320, errorCorrectionLevel: "H" });
        return {
          id: t.id,
          tableNumber: t.table_number,
          seats: t.seats,
          status: t.status,
          openOrders: t.open_orders,
          url,
          qrDataUrl
        };
      })
    );

    return ok(res, {
      restaurantName: req.restaurant.name,
      restaurantSlug: req.restaurant.slug,
      baseUrl,
      tables: results
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/v1/qr/order/:orderNumber?baseUrl=...
router.get("/order/:orderNumber", async (req, res, next) => {
  try {
    const orderNumber = String(req.params.orderNumber || "").trim();
    const { rows } = await pool.query(
      `SELECT o.order_number, o.status, r.slug AS restaurant_slug, r.name AS restaurant_name
       FROM orders o
       JOIN restaurants r ON r.id = o.restaurant_id
       WHERE UPPER(o.order_number) = UPPER($1)`,
      [orderNumber]
    );
    if (!rows[0]) {
      return fail(res, 404, "NOT_FOUND", "Order not found");
    }

    const baseUrl = resolveBaseUrl(req);
    const trackUrl = `${baseUrl}/?restaurant=${encodeURIComponent(rows[0].restaurant_slug)}&track=${encodeURIComponent(rows[0].order_number)}`;
    const qrDataUrl = await generateQrDataUrl(trackUrl, { width: 280, errorCorrectionLevel: "M" });

    return ok(res, {
      orderNumber: rows[0].order_number,
      restaurantName: rows[0].restaurant_name,
      trackUrl,
      qrDataUrl
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/qr/khqr/order — Cashier / Owner generates Dynamic KHQR (Direct ABA/ACLEDA Bank Account OR Bakong ID)
router.post(
  "/khqr/order",
  authenticate,
  requireActiveSubscription,
  authorize("owner", "cashier"),
  async (req, res, next) => {
    try {
      const { orderId, discountAmount = 0, currency } = req.body || {};
      if (!orderId) {
        return fail(res, 400, "VALIDATION_ERROR", "orderId is required");
      }

      const [orderRes, restRes] = await Promise.all([
        pool.query(
          `SELECT o.*, t.table_number
           FROM orders o
           LEFT JOIN tables t ON t.id = o.table_id
           WHERE o.id = $1 AND o.restaurant_id = $2`,
          [orderId, req.user.restaurantId]
        ),
        pool.query(
          `SELECT id, name, slug, bakong_account_id, khqr_tag, khqr_bank_account, khqr_acquiring_bank,
                  khqr_merchant_name, khqr_merchant_city, khqr_currency, khr_exchange_rate
           FROM restaurants WHERE id = $1`,
          [req.user.restaurantId]
        )
      ]);

      const order = orderRes.rows[0];
      const restaurant = restRes.rows[0];
      if (!order) return fail(res, 404, "NOT_FOUND", "Order not found");
      if (!restaurant) return fail(res, 404, "NOT_FOUND", "Restaurant not found");

      const disc = Math.max(0, toMoney(discountAmount));
      const finalUsd = toMoney(Math.max(0, Number(order.subtotal) - disc));
      const chosenCurrency = String(currency || restaurant.khqr_currency || "USD").toUpperCase() === "KHR"
        ? "KHR"
        : "USD";
      const rate = Number(restaurant.khr_exchange_rate || 4100);
      const finalAmount = chosenCurrency === "KHR" ? Math.round(finalUsd * rate) : finalUsd;

      const khqr = buildBakongKHQR({
        merchantTag: restaurant.khqr_tag || "29",
        bakongAccountId: restaurant.bakong_account_id || "abaakhppxxx@abaa",
        bankAccountNumber: restaurant.khqr_bank_account || "",
        acquiringBank: restaurant.khqr_acquiring_bank || "",
        merchantName: restaurant.khqr_merchant_name || restaurant.name,
        merchantCity: restaurant.khqr_merchant_city || "Phnom Penh",
        amount: finalAmount,
        currency: chosenCurrency,
        billNumber: order.order_number,
        storeLabel: restaurant.name,
        terminalLabel: order.table_number ? `TBL-${order.table_number}` : "TAKEAWAY"
      });

      const qrDataUrl = await generateQrDataUrl(khqr.qrString, { width: 340, errorCorrectionLevel: "M" });

      return ok(res, {
        ...khqr,
        usdAmount: finalUsd,
        exchangeRate: rate,
        orderNumber: order.order_number,
        tableNumber: order.table_number,
        qrDataUrl
      });
    } catch (err) {
      return next(err);
    }
  }
);

// POST /api/v1/qr/khqr/subscription — SaaS Subscription Dynamic KHQR (Direct ABA/ACLEDA Bank Account OR Bakong ID)
router.post("/khqr/subscription", optionalAuth, async (req, res, next) => {
  try {
    const { planCode, billingMonths = 1, currency } = req.body || {};
    if (!planCode) {
      return fail(res, 400, "VALIDATION_ERROR", "planCode is required");
    }

    const months = Math.max(1, Math.min(12, parseInt(billingMonths, 10) || 1));
    const { rows } = await pool.query(
      `SELECT * FROM subscription_plans WHERE code = $1`,
      [String(planCode).toLowerCase()]
    );
    const plan = rows[0];
    if (!plan) return fail(res, 404, "NOT_FOUND", "Subscription plan not found");

    const platformCfg = resolvePlatformKhqrConfig();
    const usdAmount = toMoney(Number(plan.price_monthly) * months);
    const chosenCurrency = String(currency || platformCfg.defaultCurrency || "USD").toUpperCase() === "KHR" ? "KHR" : "USD";
    const rate = 4100;
    const finalAmount = chosenCurrency === "KHR" ? Math.round(usdAmount * rate) : usdAmount;

    const billRef = `SUB-${plan.code.toUpperCase()}-${Date.now().toString().slice(-6)}`;
    const khqr = buildBakongKHQR({
      merchantTag: platformCfg.merchantTag,
      bakongAccountId: platformCfg.bakongAccountId,
      bankAccountNumber: platformCfg.bankAccountNumber,
      acquiringBank: platformCfg.acquiringBank,
      merchantName: platformCfg.merchantName,
      merchantCity: platformCfg.merchantCity,
      amount: finalAmount,
      currency: chosenCurrency,
      billNumber: billRef,
      storeLabel: "Kamong SaaS",
      terminalLabel: "SAAS-WEB"
    });

    const qrDataUrl = await generateQrDataUrl(khqr.qrString, { width: 340, errorCorrectionLevel: "M" });

    return ok(res, {
      ...khqr,
      planCode: plan.code,
      planName: plan.name,
      billingMonths: months,
      usdAmount,
      exchangeRate: rate,
      billRef,
      qrDataUrl
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/v1/qr/khqr/preview — Owner tests direct ABA/ACLEDA Bank Account or Bakong KHQR live
router.post("/khqr/preview", authenticate, authorize("owner"), async (req, res, next) => {
  try {
    const {
      merchantTag = "29",
      bakongAccountId,
      bankAccountNumber = "",
      acquiringBank = "",
      merchantName,
      merchantCity = "Phnom Penh",
      amount = 1.0,
      currency = "USD"
    } = req.body || {};

    if (!bakongAccountId) {
      return fail(res, 400, "VALIDATION_ERROR", "Bank Identifier / Bakong ID is required");
    }

    const khqr = buildBakongKHQR({
      merchantTag,
      bakongAccountId,
      bankAccountNumber,
      acquiringBank,
      merchantName: merchantName || "Kamong Test",
      merchantCity,
      amount: Number(amount || 1),
      currency,
      billNumber: "TEST-PREVIEW",
      storeLabel: merchantName || "Kamong",
      terminalLabel: "SETTINGS-TEST"
    });

    const qrDataUrl = await generateQrDataUrl(khqr.qrString, { width: 320, errorCorrectionLevel: "M" });
    return ok(res, { ...khqr, qrDataUrl });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
