const crypto = require("crypto");
const QRCode = require("qrcode");

const BANK_PRESETS = {
  aba: {
    label: "ABA Bank (Direct Bank Account)",
    merchantTag: "29",
    bakongAccountId: "abaakhppxxx@abaa",
    acquiringBank: "ABA Bank"
  },
  acleda: {
    label: "ACLEDA Bank (Direct Bank Account)",
    merchantTag: "29",
    bakongAccountId: "aclbkhppxxx@aclb",
    acquiringBank: "ACLEDA Bank"
  },
  wing: {
    label: "Wing Bank (Direct Bank Account)",
    merchantTag: "29",
    bakongAccountId: "wingkhppxxx@wing",
    acquiringBank: "Wing Bank"
  },
  chipmong: {
    label: "Chip Mong Bank (Direct Bank Account)",
    merchantTag: "29",
    bakongAccountId: "chmbkhppxxx@chmb",
    acquiringBank: "Chip Mong Bank"
  },
  canadia: {
    label: "Canadia Bank (Direct Bank Account)",
    merchantTag: "29",
    bakongAccountId: "cadikhppxxx@cadi",
    acquiringBank: "Canadia Bank"
  },
  bakong: {
    label: "Bakong Wallet ID (username@bank)",
    merchantTag: "29",
    bakongAccountId: "",
    acquiringBank: ""
  }
};

function tlv(tag, value) {
  const str = String(value ?? "");
  const len = String(Buffer.byteLength(str, "utf8")).padStart(2, "0");
  return `${tag}${len}${str}`;
}

function cleanAscii(text, maxLen, fallback = "") {
  const cleaned = String(text || "")
    .normalize("NFKD")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return (cleaned || fallback).slice(0, maxLen);
}

function cleanAccountNumber(acc) {
  // Strip spaces, dashes, and formatting characters from bank account numbers (e.g. "001 234 567" -> "001234567")
  return String(acc || "")
    .replace(/[\s-]+/g, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .trim()
    .slice(0, 32);
}

/**
 * CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) per EMVCo & NBC Bakong KHQR spec.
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

function parseTlvMap(str) {
  const map = {};
  let i = 0;
  while (i + 4 <= str.length) {
    const tag = str.slice(i, i + 2);
    const len = parseInt(str.slice(i + 2, i + 4), 10);
    if (!Number.isFinite(len) || len < 0 || i + 4 + len > str.length) {
      break;
    }
    const val = str.slice(i + 4, i + 4 + len);
    map[tag] = val;
    i += 4 + len;
  }
  return map;
}

/**
 * Parse an existing static or dynamic KHQR string from ABA Mobile, ACLEDA Mobile, Wing, or Bakong.
 * Extracts Tag 29/30 sub-tags (00 Bank/Bakong ID, 01 Bank Account Number / MID, 02 Acquiring Bank),
 * Merchant Name (59), City (60), and Currency (53).
 */
function parseKhqrPayload(rawString) {
  const str = String(rawString || "").trim();
  if (!str || !str.startsWith("000201")) {
    throw new Error("Invalid KHQR string. Make sure you scanned or pasted a real ABA, ACLEDA, or Bakong KHQR.");
  }

  const root = parseTlvMap(str);
  const merchantTag = root["29"] ? "29" : root["30"] ? "30" : null;
  if (!merchantTag) {
    throw new Error("Could not find KHQR Merchant Account block (Tag 29 or Tag 30) in this QR.");
  }

  const mai = parseTlvMap(root[merchantTag]);
  const bakongAccountId = mai["00"] || "";
  const bankAccountNumber = mai["01"] || "";
  const acquiringBank = mai["02"] || "";

  const crcIndex = str.lastIndexOf("6304");
  let crcValid = false;
  if (crcIndex !== -1 && crcIndex + 8 === str.length) {
    const expected = crc16CcittFalse(str.slice(0, crcIndex + 4));
    crcValid = expected === str.slice(crcIndex + 4).toUpperCase();
  }

  const currency = root["53"] === "116" ? "KHR" : "USD";
  const merchantName = root["59"] || "";
  const merchantCity = root["60"] || "Phnom Penh";

  return {
    merchantTag,
    bakongAccountId,
    bankAccountNumber,
    acquiringBank,
    merchantName,
    merchantCity,
    currency,
    crcValid,
    rawLength: str.length
  };
}

/**
 * Build a genuine EMVCo / NBC Bakong KHQR payload supporting BOTH:
 *  - Direct Bank Accounts (ABA Bank, ACLEDA Bank, Wing, Chip Mong, Canadia) via Tag 29/30 sub-tags 00 + 01 + 02
 *  - Bakong Wallet IDs via Tag 29 sub-tag 00
 */
function buildBakongKHQR({
  merchantTag = "29",
  bakongAccountId,
  bankAccountNumber = "",
  acquiringBank = "",
  merchantName,
  merchantCity = "Phnom Penh",
  amount = 0,
  currency = "USD",
  billNumber = "",
  storeLabel = "",
  terminalLabel = "KAMONG-POS",
  expirationMinutes = 15
}) {
  const tag = merchantTag === "30" ? "30" : "29";
  const accountId = cleanAscii(bakongAccountId, 32, "abaakhppxxx@abaa");
  const cleanAcc = cleanAccountNumber(bankAccountNumber);
  const cleanBank = cleanAscii(acquiringBank, 32, "");
  const safeName = cleanAscii(merchantName, 25, "Kamong Restaurant");
  const safeCity = cleanAscii(merchantCity, 15, "Phnom Penh");

  const currCode = String(currency || "USD").toUpperCase() === "KHR" ? "116" : "840";
  const numericAmount = Number(amount || 0);
  const isDynamic = Number.isFinite(numericAmount) && numericAmount > 0;

  let formattedAmount = "";
  if (isDynamic) {
    if (currCode === "116") {
      formattedAmount = String(Math.round(numericAmount));
    } else {
      formattedAmount = numericAmount.toFixed(2).replace(/\.00$/, "");
    }
  }

  let payload = "";
  // 00: Payload Format Indicator
  payload += tlv("00", "01");
  // 01: Point of Initiation Method (12 = Dynamic, 11 = Static)
  payload += tlv("01", isDynamic ? "12" : "11");

  // 29 (Individual / Direct Bank Account) or 30 (Corporate Merchant)
  let mai = tlv("00", accountId);
  if (cleanAcc) {
    mai += tlv("01", cleanAcc);
  }
  if (cleanBank) {
    mai += tlv("02", cleanBank);
  }
  payload += tlv(tag, mai);

  // 52: Merchant Category Code
  payload += tlv("52", "5999");
  // 53: Transaction Currency (840 = USD, 116 = KHR)
  payload += tlv("53", currCode);
  // 54: Transaction Amount
  if (isDynamic && formattedAmount) {
    payload += tlv("54", formattedAmount);
  }
  // 58: Country Code
  payload += tlv("58", "KH");
  // 59: Merchant / Account Holder Name
  payload += tlv("59", safeName);
  // 60: Merchant City
  payload += tlv("60", safeCity);

  // 62: Additional Data Field Template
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

  // 99: Dynamic KHQR Timestamp (Creation + Expiration in ms)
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
    merchantTag: tag,
    bakongAccountId: accountId,
    bankAccountNumber: cleanAcc,
    acquiringBank: cleanBank,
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
 * Resolve SaaS Platform KHQR receiving settings from .env.
 * Supports pasting an existing ABA/ACLEDA QR string (PLATFORM_STATIC_KHQR) OR explicit bank fields.
 */
function resolvePlatformKhqrConfig() {
  const staticQr = String(process.env.PLATFORM_STATIC_KHQR || "").trim();
  if (staticQr) {
    try {
      const parsed = parseKhqrPayload(staticQr);
      return {
        merchantTag: parsed.merchantTag,
        bakongAccountId: parsed.bakongAccountId,
        bankAccountNumber: parsed.bankAccountNumber,
        acquiringBank: parsed.acquiringBank,
        merchantName: process.env.PLATFORM_MERCHANT_NAME || parsed.merchantName || "Kamong SaaS",
        merchantCity: process.env.PLATFORM_MERCHANT_CITY || parsed.merchantCity || "Phnom Penh",
        defaultCurrency: process.env.PLATFORM_KHQR_CURRENCY || parsed.currency || "USD"
      };
    } catch (_e) {
      // Fall through to explicit env variables
    }
  }

  return {
    merchantTag: process.env.PLATFORM_KHQR_TAG === "30" ? "30" : "29",
    bakongAccountId: process.env.PLATFORM_BAKONG_ID || "abaakhppxxx@abaa",
    bankAccountNumber: process.env.PLATFORM_BANK_ACCOUNT || "",
    acquiringBank: process.env.PLATFORM_ACQUIRING_BANK || (process.env.PLATFORM_BANK_ACCOUNT ? "ABA Bank" : ""),
    merchantName: process.env.PLATFORM_MERCHANT_NAME || "Kamong SaaS Platform",
    merchantCity: process.env.PLATFORM_MERCHANT_CITY || "Phnom Penh",
    defaultCurrency: process.env.PLATFORM_KHQR_CURRENCY || "USD"
  };
}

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
  BANK_PRESETS,
  buildBakongKHQR,
  parseKhqrPayload,
  resolvePlatformKhqrConfig,
  generateQrDataUrl,
  generateQrPngBuffer,
  resolveBaseUrl,
  crc16CcittFalse
};
