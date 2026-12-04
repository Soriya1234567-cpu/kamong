function ok(res, data = null, message = "Success", statusCode = 200) {
  const payload = { success: true };
  if (message) payload.message = message;
  if (data !== null && data !== undefined) payload.data = data;
  return res.status(statusCode).json(payload);
}

function fail(res, statusCode, code, message, details = []) {
  return res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
      details
    }
  });
}

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "restaurant";
}

function generateOrderNumber() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const rand = String(Math.floor(1000 + Math.random() * 9000));
  return `KMG-${y}${m}${d}-${rand}`;
}

function generateTxRef(prefix = "SUB") {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `${prefix}-${ts}-${rand}`;
}

function toMoney(val) {
  const n = Number(val || 0);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

module.exports = {
  ok,
  fail,
  slugify,
  generateOrderNumber,
  generateTxRef,
  toMoney
};
