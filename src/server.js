const dns = require("dns");
if (typeof dns.setDefaultResultOrder === "function") dns.setDefaultResultOrder("ipv4first");
const path = require("path");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
require("dotenv").config();

const { pool } = require("./config/db");
const { ok, fail } = require("./utils/response");

const authRoutes = require("./routes/auth.routes");
const customerAuthRoutes = require("./routes/customerAuth.routes");
const saasRoutes = require("./routes/saas.routes");
const menuRoutes = require("./routes/menu.routes");
const tablesRoutes = require("./routes/tables.routes");
const ordersRoutes = require("./routes/orders.routes");
const financeRoutes = require("./routes/finance.routes");
const operationsRoutes = require("./routes/operations.routes");
const qrRoutes = require("./routes/qr.routes");
const uploadsRoutes = require("./routes/uploads.routes");
const importRoutes = require("./routes/import.routes");
const { startTelegramPolling } = require("./services/telegramAutoMatch");

const app = express();
app.set("trust proxy", 1);
const PORT = process.env.PORT || 5000;

app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false, frameguard: false }));
app.use(cors());
app.use(express.json({ limit: "3mb" }));
app.use(morgan("dev"));

app.get("/api/v1/health", async (_req, res) => {
  try {
    const dbRes = await pool.query("SELECT NOW() AS server_time");
    return ok(
      res,
      {
        status: "healthy",
        service: "Kamong Multi-Tenant Restaurant SaaS API v5",
        database: "connected",
        serverTime: dbRes.rows[0].server_time
      },
      "Kamong API is running"
    );
  } catch (err) {
    return fail(res, 500, "DB_OR_SERVER_ERROR", `Database connection failed: ${err.message}`);
  }
});

// Mount All API Routes BEFORE 404 Handler
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/customer-auth", customerAuthRoutes);
app.use("/api/v1", saasRoutes);
app.use("/api/v1/menu", menuRoutes);
app.use("/api/v1/tables", tablesRoutes);
app.use("/api/v1/orders", ordersRoutes);
app.use("/api/v1", financeRoutes);
app.use("/api/v1", operationsRoutes);
app.use("/api/v1/qr", qrRoutes);
app.use("/api/v1/uploads", uploadsRoutes);
app.use("/api/v1/import", importRoutes);

// API 404 Handler
app.use("/api", (_req, res) => fail(res, 404, "NOT_FOUND", "API endpoint not found"));

const publicDir = path.join(__dirname, "..", "public");

// Legacy redirect: /?restaurant=slug&table=T01 -> /r/slug?table=T01
app.get("/", (req, res, next) => {
  if (req.query.restaurant) {
    const slug = encodeURIComponent(String(req.query.restaurant).trim().toLowerCase());
    const qs = new URLSearchParams();
    if (req.query.table) qs.set("table", String(req.query.table));
    if (req.query.track) qs.set("track", String(req.query.track));
    const qStr = qs.toString();
    return res.redirect(302, `/r/${slug}${qStr ? "?" + qStr : ""}`);
  }
  return next();
});

// Static Frontend + Uploaded Images
app.use(express.static(publicDir));

// Dedicated Restaurant Customer Website: /r/:slug
app.get(["/r/:slug", "/r/:slug/*"], (_req, res) => {
  res.sendFile(path.join(publicDir, "restaurant.html"));
});

// Staff & Super Admin Portal
app.get(["/dashboard", "/staff", "/admin"], (_req, res) => {
  res.sendFile(path.join(publicDir, "dashboard.html"));
});

// Kamong SaaS Platform Landing Page
app.get("*", (_req, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

// Global Error Handler
app.use((err, _req, res, _next) => {
  console.error("[Kamong API Error]:", err.message);
  if (err.code === "LIMIT_FILE_SIZE") {
    return fail(res, 400, "FILE_TOO_LARGE", "Image exceeds the 5MB upload limit");
  }
  if (err.code === "22P02") {
    return fail(res, 400, "VALIDATION_ERROR", "Invalid UUID or parameter format");
  }
  return fail(res, err.statusCode || 500, err.code || "DB_OR_SERVER_ERROR", err.message || "Internal server error");
});

app.listen(PORT, () => {
  console.log(`Kamong SaaS v7.3 (Telegram Mini App + Auto-Login + Maps + Slip-Only Alerts) running at http://localhost:${PORT}`);
  startTelegramPolling();
});
