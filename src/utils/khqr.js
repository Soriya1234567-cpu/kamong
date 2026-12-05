const crypto = require("crypto");
const QRCode = require("qrcode");

const BANK_PRESETS = {
  bakong: { label: "Bakong Wallet (username@bank)", merchantTag: "29", bakongAccountId: "", acquiringBank: "" },
  aba: { label: "ABA Bank (Direct Bank Account)", merchantTag: "29", bakongAccountId: "abaakhppxxx@abaa", acquiringBank: "ABA Bank" },
  acleda: { label: "ACLEDA Bank (Direct Bank Account)", merchantTag: "29", bakongAccountId: "aclbkhppxxx@aclb", acquiringBank: "ACLEDA Bank" },
  wing: { label: "Wing Bank (Direct Bank Account)", merchantTag: "29", bakongAccountId: "wingkhppxxx@wing", acquiringBank: "Wing Bank" },
  chipmong: { label: "Chip Mong Bank (Direct Bank Account)", merchantTag: "29", bakongAccountId: "chmbkhppxxx@chmb", acquiringBank: "Chip Mong Bank" },
  canadia: { label: "Canadia Bank (Direct Bank Account)", merchantTag: "29", bakongAccountId: "cadikhppxxx@cadi", acquiringBank: "Canadia Bank" }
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
  return String(acc || "")
    .replace(/[\s-]+/g, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .trim()
    .slice(0, 32);
}

function crc16CcittFalse(payload) {
  const buf = Buffer.from(payload, "utf8");
  let crc = 0xffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i] << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) crc = ((crc << 1) ^ 0x1021) & 0xffff;
      else crc = (crc << 1) & 0xffff;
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
    if (!Number.isFinite(len) || len < 0 || i + 4 + len > str.length) break;
    map[tag] = str.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return map;
}

function parseKhqrPayload(rawString) {
  const str = String(rawString || "").trim();
  if (!str || !str.startsWith("000201")) {
    throw new Error("Invalid KHQR string. Please scan or paste a real Bakong, ABA, or ACLEDA KHQR.");
  }
  const root = parseTlvMap(str);
  const merchantTag = root["29"] ? "29" : root["30"] ? "30" : null;
  if (!merchantTag) throw new Error("KHQR merchant account tag (29/30) not found.");

  const mai = parseTlvMap(root[merchantTag]);
  const crcIndex = str.lastIndexOf("6304");
  let crcValid = false;
  if (crcIndex !== -1 && crcIndex + 8 === str.length) {
    crcValid = crc16CcittFalse(str.slice(0, crcIndex + 4)) === str.slice(crcIndex + 4).toUpperCase();
  }

  return {
    merchantTag,
    bakongAccountId: mai["00"] || "",
    bankAccountNumber: mai["01"] || "",
    acquiringBank: mai["02"] || "",
    merchantName: root["59"] || "",
    merchantCity: root["60"] || "Phnom Penh",
    currency: root["53"] === "116" ? "KHR" : "USD",
    crcValid,
    rawLength: str.length
  };
}

function buildBakongKHQR({
  merchantTag = "29",
  bakongAccountId,
  bankAccountNumber = "",
  acquiringBank = "",
  merchantName,
  merchantCity = "Phnom Penh",
  amount = 0,
  currency = "KHR",
  billNumber = "",
  storeLabel = "",
  terminalLabel = "KAMONG",
  expirationMinutes = 15
}) {
  const tag = merchantTag === "30" ? "30" : "29";
  const accountId = cleanAscii(bakongAccountId, 32, "soriya_mut@bkrt");
  const cleanAcc = cleanAccountNumber(bankAccountNumber);
  const cleanBank = cleanAscii(acquiringBank, 32, "");
  const safeName = cleanAscii(merchantName, 25, "Soriya Mut");
  const safeCity = cleanAscii(merchantCity, 15, "Phnom Penh");

  const currCode = String(currency || "KHR").toUpperCase() === "KHR" ? "116" : "840";
  const numericAmount = Number(amount || 0);
  const isDynamic = Number.isFinite(numericAmount) && numericAmount > 0;

  let formattedAmount = "";
  if (isDynamic) {
    formattedAmount = currCode === "116"
      ? String(Math.round(numericAmount))
      : numericAmount.toFixed(2).replace(/\.00$/, "");
  }

  let payload = "";
  payload += tlv("00", "01");
  payload += tlv("01", isDynamic ? "12" : "11");

  let mai = tlv("00", accountId);
  if (cleanAcc) mai += tlv("01", cleanAcc);
  if (cleanBank) mai += tlv("02", cleanBank);
  payload += tlv(tag, mai);

  payload += tlv("52", "5999");
  payload += tlv("53", currCode);
  if (isDynamic && formattedAmount) payload += tlv("54", formattedAmount);
  payload += tlv("58", "KH");
  payload += tlv("59", safeName);
  payload += tlv("60", safeCity);

  let addData = "";
  if (billNumber) addData += tlv("01", cleanAscii(billNumber, 25, ""));
  if (storeLabel) addData += tlv("03", cleanAscii(storeLabel, 25, ""));
  if (terminalLabel) addData += tlv("07", cleanAscii(terminalLabel, 25, ""));
  if (addData) payload += tlv("62", addData);

  const createdAtMs = Date.now();
  const expiresAtMs = createdAtMs + Math.max(1, expirationMinutes) * 60 * 1000;
  if (isDynamic) {
    payload += tlv("99", tlv("00", String(createdAtMs)) + tlv("01", String(expiresAtMs)));
  }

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
        merchantName: process.env.PLATFORM_MERCHANT_NAME || parsed.merchantName || "Soriya Mut",
        merchantCity: process.env.PLATFORM_MERCHANT_CITY || parsed.merchantCity || "Phnom Penh",
        defaultCurrency: process.env.PLATFORM_KHQR_CURRENCY || parsed.currency || "KHR",
        khrRate: parseInt(process.env.PLATFORM_KHR_RATE, 10) || 4100,
        abaPayLink: String(process.env.PLATFORM_ABA_PAY_LINK || "https://pay.ababank.com/oRF8/huko534t").trim()
      };
    } catch (_e) {}
  }

  return {
    merchantTag: process.env.PLATFORM_KHQR_TAG === "30" ? "30" : "29",
    bakongAccountId: process.env.PLATFORM_BAKONG_ID || "abaakhppxxx@abaa",
    bankAccountNumber: process.env.PLATFORM_BANK_ACCOUNT !== undefined ? process.env.PLATFORM_BANK_ACCOUNT : "003869603",
    acquiringBank: process.env.PLATFORM_ACQUIRING_BANK !== undefined ? process.env.PLATFORM_ACQUIRING_BANK : "ABA Bank",
    merchantName: process.env.PLATFORM_MERCHANT_NAME || "MUT SORIYA",
    merchantCity: process.env.PLATFORM_MERCHANT_CITY || "Phnom Penh",
    defaultCurrency: (process.env.PLATFORM_KHQR_CURRENCY || "USD").toUpperCase(),
    khrRate: parseInt(process.env.PLATFORM_KHR_RATE, 10) || 4100,
    abaPayLink: String(process.env.PLATFORM_ABA_PAY_LINK || "https://pay.ababank.com/oRF8/huko534t").trim()
  };
}

/**
 * Verify a Bakong KHQR transaction by MD5 hash via NBC Bakong Open API.
 * Returns { enabled, paid, transaction, rawMessage }.
 */
async function verifyBakongTransactionByMd5(md5) {
  const token = String(process.env.BAKONG_API_TOKEN || "").trim();
  if (!token) {
    return {
      enabled: false,
      paid: false,
      rawMessage: "Automatic Bakong Open API token not configured; use receipt upload for Super Admin verification."
    };
  }
  const apiUrl = process.env.BAKONG_API_URL || "https://api-bakong.nbc.gov.kh/v1/check_transaction_by_md5";
  const resp = await fetch(apiUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ md5 })
  });
  const json = await resp.json().catch(() => ({}));
  // NBC Bakong Open API returns responseCode === 0 when the transaction is found and settled
  if (resp.ok && json && json.responseCode === 0 && json.data) {
    return {
      enabled: true,
      paid: true,
      transaction: json.data,
      rawMessage: json.responseMessage || "Payment verified by Bakong"
    };
  }
  return {
    enabled: true,
    paid: false,
    rawMessage: json?.responseMessage || "Payment not yet received in Bakong"
  };
}

async function generateQrDataUrl(text, options = {}) {
  return QRCode.toDataURL(String(text), {
    errorCorrectionLevel: options.errorCorrectionLevel || "M",
    type: "image/png",
    margin: options.margin ?? 2,
    width: options.width || 360,
    color: { dark: options.darkColor || "#0f172a", light: options.lightColor || "#ffffff" }
  });
}

async function generateQrPngBuffer(text, options = {}) {
  return QRCode.toBuffer(String(text), {
    errorCorrectionLevel: options.errorCorrectionLevel || "H",
    type: "png",
    margin: options.margin ?? 2,
    width: options.width || 600,
    color: { dark: options.darkColor || "#0f172a", light: options.lightColor || "#ffffff" }
  });
}

function resolveBaseUrl(req) {
  const fromQuery = String(req.query?.baseUrl || req.body?.baseUrl || "").trim();
  if (/^https?:\/\/[a-zA-Z0-9._:-]+$/i.test(fromQuery)) return fromQuery.replace(/\/+$/, "");
  const fromEnv = String(process.env.PUBLIC_BASE_URL || "").trim();
  if (/^https?:\/\//i.test(fromEnv)) return fromEnv.replace(/\/+$/, "");
  const proto = req.headers["x-forwarded-proto"] ? String(req.headers["x-forwarded-proto"]).split(",")[0].trim() : req.protocol || "http";
  const host = req.headers["x-forwarded-host"] || req.get("host") || "localhost:5000";
  return `${proto}://${host}`.replace(/\/+$/, "");
}

module.exports = {
  BANK_PRESETS,
  buildBakongKHQR,
  parseKhqrPayload,
  resolvePlatformKhqrConfig,
  verifyBakongTransactionByMd5,
  generateQrDataUrl,
  generateQrPngBuffer,
  resolveBaseUrl,
  crc16CcittFalse
};
