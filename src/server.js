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

const app = express();
app.set("trust proxy", 1);
const PORT = process.env.PORT || 5000;

// Security & Middleware (CSP configured to allow Tailwind CDN, Lucide, Chart.js, Google Fonts & food imagery)
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false
  })
);
app.use(cors());
app.use(express.json({ limit: "2mb" }));
app.use(morgan("dev"));

// 1. Health Endpoint
app.get("/api/v1/health", async (_req, res) => {
  try {
    const dbRes = await pool.query("SELECT NOW() AS server_time");
    return ok(
      res,
      {
        status: "healthy",
        service: "Kamong (កម្ម៉ង់) Multi-Tenant Restaurant SaaS API",
        database: "connected",
        serverTime: dbRes.rows[0].server_time
      },
      "Kamong API is running"
    );
  } catch (err) {
    return fail(res, 500, "DB_OR_SERVER_ERROR", `Database connection failed: ${err.message}`);
  }
});

// 2. Mount All API Routes BEFORE 404 Handler
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/customer-auth", customerAuthRoutes);
app.use("/api/v1", saasRoutes);
app.use("/api/v1/menu", menuRoutes);
app.use("/api/v1/tables", tablesRoutes);
app.use("/api/v1/orders", ordersRoutes);
app.use("/api/v1", financeRoutes);
app.use("/api/v1", operationsRoutes);
app.use("/api/v1/qr", qrRoutes);

// 3. API 404 Handler
app.use("/api", (_req, res) => {
  return fail(res, 404, "NOT_FOUND", "API endpoint not found");
});

// 4. Static Frontend Files
const publicDir = path.join(__dirname, "..", "public");
app.use(express.static(publicDir));

// Friendly route aliases for dashboard
app.get(["/dashboard", "/staff", "/admin"], (_req, res) => {
  res.sendFile(path.join(publicDir, "dashboard.html"));
});

// Fallback to Customer Web App
app.get("*", (_req, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

// 5. Global Error Handler
app.use((err, _req, res, _next) => {
  console.error("[Kamong API Error]:", err);
  if (err.code === "22P02") {
    return fail(res, 400, "VALIDATION_ERROR", "Invalid UUID or parameter format");
  }
  return fail(
    res,
    err.statusCode || 500,
    err.code || "DB_OR_SERVER_ERROR",
    err.message || "Internal server error"
  );
});

app.listen(PORT, () => {
  console.log(`🍜 Kamong (កម្ម៉ង់) Full-Stack SaaS running at http://localhost:${PORT}`);
  console.log(`   • Customer Storefront:  http://localhost:${PORT}/`);
  console.log(`   • Staff Role Dashboard: http://localhost:${PORT}/dashboard.html`);
  console.log(`   • REST API Health:      http://localhost:${PORT}/api/v1/health`);
});
