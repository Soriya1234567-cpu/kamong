const crypto = require("crypto");
const QRCode = require("qrcode");

/**
 * Format EMVCo TLV (Tag-Length-Value) segment.
 */
function tlv(tag, value) {
  const str = String(value ?? "");
  const len = String(Buffer.byteLength(str, "utf8")).padStart(2, "0");
  return `${tag}${len}${str}`;
}

/**
 * Keep merchant strings ASCII-safe and within EMVCo/Bakong max lengths.
 */
function cleanAscii(text, maxLen, fallback) {
  const cleaned = String(text || "")
    .normalize("NFKD")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return (cleaned || fallback).slice(0, maxLen);
}

/**
 * Compute CRC-16/CCITT-FALSE (polynomial 0x1021, initial value 0xFFFF)
 * as required by EMVCo & National Bank of Cambodia (NBC) Bakong KHQR spec.
 */
function crc16CcittFalse(payload) {
  const buf = Buffer.from(payload, "utf8");
  let crc = 0xffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i] << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/**
 * Build a genuine EMVCo / NBC Bakong KHQR Individual payload string.
 * Scannable by Bakong, ABA Mobile, ACLEDA Mobile, Wing, and KHQR-compatible apps.
 */
function buildBakongKHQR({
  bakongAccountId,
  merchantName,
  merchantCity = "Phnom Penh",
  amount = 0,
  currency = "USD",
  billNumber = "",
  storeLabel = "",
  terminalLabel = "KAMONG-POS",
  expirationMinutes = 15
}) {
  const accountId = cleanAscii(bakongAccountId, 32, "kamong_bistro@aba");
  const safeName = cleanAscii(merchantName, 25, "Kamong Restaurant");
  const safeCity = cleanAscii(merchantCity, 15, "Phnom Penh");

  const currCode = String(currency || "USD").toUpperCase() === "KHR" ? "116" : "840";
  const numericAmount = Number(amount || 0);
  const isDynamic = Number.isFinite(numericAmount) && numericAmount > 0;

  let formattedAmount = "";
  if (isDynamic) {
    if (currCode === "116") {
      // KHR has no decimal places in Bakong KHQR
      formattedAmount = String(Math.round(numericAmount));
    } else {
      // USD supports up to 2 decimal places (strip trailing zeros only if needed, keep standard 2dp or clean decimal)
      formattedAmount = numericAmount.toFixed(2).replace(/\.00$/, "");
    }
  }

  let payload = "";
  // 00: Payload Format Indicator
  payload += tlv("00", "01");
  // 01: Point of Initiation Method (12 = Dynamic, 11 = Static)
  payload += tlv("01", isDynamic ? "12" : "11");
  // 29: Merchant Account Information (Bakong Individual Account)
  payload += tlv("29", tlv("00", accountId));
  // 52: Merchant Category Code (5999 is Bakong standard default)
  payload += tlv("52", "5999");
  // 53: Transaction Currency (840 = USD, 116 = KHR)
  payload += tlv("53", currCode);
  // 54: Transaction Amount (Dynamic only)
  if (isDynamic && formattedAmount) {
    payload += tlv("54", formattedAmount);
  }
  // 58: Country Code
  payload += tlv("58", "KH");
  // 59: Merchant Name
  payload += tlv("59", safeName);
  // 60: Merchant City
  payload += tlv("60", safeCity);

  // 62: Additional Data Field Template (Bill Number, Store Label, Terminal Label)
  let addData = "";
  if (billNumber) {
    addData += tlv("01", cleanAscii(billNumber, 25, ""));
  }
  if (storeLabel) {
    addData += tlv("03", cleanAscii(storeLabel, 25, ""));
  }
  if (terminalLabel) {
    addData += tlv("07", cleanAscii(terminalLabel, 25, ""));
  }
  if (addData) {
    payload += tlv("62", addData);
  }

  // 99: Timestamp (Required by NBC Bakong KHQR v1.2+ for Dynamic KHQR)
  const createdAtMs = Date.now();
  const expiresAtMs = createdAtMs + Math.max(1, expirationMinutes) * 60 * 1000;
  if (isDynamic) {
    const tsData = tlv("00", String(createdAtMs)) + tlv("01", String(expiresAtMs));
    payload += tlv("99", tsData);
  }

  // 63: CRC-16/CCITT-FALSE
  const payloadWithCrcTag = payload + "6304";
  const crc = crc16CcittFalse(payloadWithCrcTag);
  const fullQrString = payloadWithCrcTag + crc;

  const md5 = crypto.createHash("md5").update(fullQrString).digest("hex");

  return {
    qrString: fullQrString,
    md5,
    crc,
    bakongAccountId: accountId,
    merchantName: safeName,
    merchantCity: safeCity,
    currency: currCode === "116" ? "KHR" : "USD",
    amount: isDynamic ? (currCode === "116" ? Math.round(numericAmount) : Number(numericAmount.toFixed(2))) : 0,
    isDynamic,
    createdAt: new Date(createdAtMs).toISOString(),
    expiresAt: new Date(expiresAtMs).toISOString()
  };
}

/**
 * Generate a real scannable QR code as a Base64 PNG Data URL.
 */
async function generateQrDataUrl(text, options = {}) {
  return QRCode.toDataURL(String(text), {
    errorCorrectionLevel: options.errorCorrectionLevel || "M",
    type: "image/png",
    margin: options.margin ?? 2,
    width: options.width || 360,
    color: {
      dark: options.darkColor || "#0f172a",
      light: options.lightColor || "#ffffff"
    }
  });
}

/**
 * Generate a real scannable QR code as a PNG Buffer (for direct file download).
 */
async function generateQrPngBuffer(text, options = {}) {
  return QRCode.toBuffer(String(text), {
    errorCorrectionLevel: options.errorCorrectionLevel || "H",
    type: "png",
    margin: options.margin ?? 2,
    width: options.width || 600,
    color: {
      dark: options.darkColor || "#0f172a",
      light: options.lightColor || "#ffffff"
    }
  });
}

/**
 * Resolve public base URL dynamically (respecting PUBLIC_BASE_URL, browser origin, or Nginx proxy headers).
 */
function resolveBaseUrl(req) {
  const fromQuery = String(req.query?.baseUrl || req.body?.baseUrl || "").trim();
  if (/^https?:\/\/[a-zA-Z0-9._:-]+$/i.test(fromQuery)) {
    return fromQuery.replace(/\/+$/, "");
  }
  const fromEnv = String(process.env.PUBLIC_BASE_URL || "").trim();
  if (/^https?:\/\//i.test(fromEnv)) {
    return fromEnv.replace(/\/+$/, "");
  }
  const proto = req.headers["x-forwarded-proto"]
    ? String(req.headers["x-forwarded-proto"]).split(",")[0].trim()
    : req.protocol || "http";
  const host = req.headers["x-forwarded-host"] || req.get("host") || "localhost:5000";
  return `${proto}://${host}`.replace(/\/+$/, "");
}

module.exports = {
  buildBakongKHQR,
  generateQrDataUrl,
  generateQrPngBuffer,
  resolveBaseUrl,
  crc16CcittFalse
};
