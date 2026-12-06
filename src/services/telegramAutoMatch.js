const fs = require("fs");
const path = require("path");
const https = require("https");
const crypto = require("crypto");
const { pool, withTransaction } = require("../config/db");
const { toMoney } = require("../utils/response");

const UPLOAD_ROOT = path.join(__dirname, "..", "..", "public");

function getBotConfig() {
  return {
    token: String(process.env.TELEGRAM_BOT_TOKEN || "").trim(),
    adminChatId: String(process.env.TELEGRAM_ADMIN_CHAT_ID || "").trim(),
    channelId: String(process.env.TELEGRAM_PAYMENT_CHANNEL_ID || "").trim()
  };
}

function isTelegramEnabled() {
  return Boolean(getBotConfig().token);
}

function escapeTg(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function tgHttpsRequest(methodPath, { method = "POST", headers = {}, bodyBuffer = null, timeoutMs = 15000 } = {}) {
  return new Promise((resolve, reject) => {
    const reqHeaders = { ...headers };
    if (bodyBuffer) {
      reqHeaders["Content-Length"] = Buffer.byteLength(bodyBuffer);
    }
    const req = https.request(
      {
        hostname: "api.telegram.org",
        port: 443,
        path: methodPath,
        method,
        family: 4,
        headers: reqHeaders,
        timeout: timeoutMs
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const raw = Buffer.concat(chunks).toString("utf8");
          try {
            const parsed = JSON.parse(raw);
            if (!parsed.ok) {
              console.warn(`[Telegram API Warning] ${methodPath.split("/").pop()}: ${parsed.description || raw.slice(0, 200)}`);
            }
            resolve(parsed);
          } catch {
            resolve({ ok: false, statusCode: res.statusCode, raw: raw.slice(0, 300) });
          }
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error(`Telegram HTTPS timeout after ${timeoutMs}ms`));
    });
    req.on("error", (err) => {
      reject(err);
    });

    if (bodyBuffer) req.write(bodyBuffer);
    req.end();
  });
}

async function tgApi(method, payload = {}, timeoutMs = 15000) {
  const { token } = getBotConfig();
  if (!token) return null;
  const bodyBuffer = Buffer.from(JSON.stringify(payload), "utf8");
  return tgHttpsRequest(`/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    bodyBuffer,
    timeoutMs
  });
}

async function tgSendPhotoBuffer({ chatId, caption, replyMarkup, fileBuffer, filename }) {
  const { token } = getBotConfig();
  if (!token) return null;
  const ext = path.extname(filename || "").toLowerCase();
  const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
  const boundary = "----KamongTG" + crypto.randomBytes(8).toString("hex");
  const CRLF = "\r\n";
  const parts = [];
  const pushField = (name, val) => {
    parts.push(Buffer.from("--" + boundary + CRLF + 'Content-Disposition: form-data; name="' + name + '"' + CRLF + CRLF + val + CRLF, "utf8"));
  };
  pushField("chat_id", String(chatId));
  pushField("caption", String(caption));
  pushField("parse_mode", "HTML");
  if (replyMarkup) pushField("reply_markup", JSON.stringify(replyMarkup));
  parts.push(Buffer.from("--" + boundary + CRLF + 'Content-Disposition: form-data; name="photo"; filename="' + filename + '"' + CRLF + "Content-Type: " + mime + CRLF + CRLF, "utf8"));
  parts.push(fileBuffer);
  parts.push(Buffer.from(CRLF + "--" + boundary + "--" + CRLF, "utf8"));
  return tgHttpsRequest(`/bot${token}/sendPhoto`, {
    method: "POST",
    headers: { "Content-Type": `multipart/form-data; boundary=${boundary}` },
    bodyBuffer: Buffer.concat(parts),
    timeoutMs: 25000
  });
}

async function sendAdminMessage(text, extra = {}) {
  const { token, adminChatId, channelId } = getBotConfig();
  const targetChat = adminChatId || channelId;
  if (!token || !targetChat) {
    console.warn("[Telegram] Skipped sendAdminMessage: TELEGRAM_BOT_TOKEN or TELEGRAM_ADMIN_CHAT_ID is empty in .env");
    return null;
  }
  return tgApi("sendMessage", {
    chat_id: targetChat,
    text,
    parse_mode: "HTML",
    ...extra
  });
}

async function notifyPendingCheckoutToTelegram({ subscription, restaurant, planName }) {
  const { token, adminChatId, channelId } = getBotConfig();
  if (!token || (!adminChatId && !channelId)) return false;

  const amountStr =
    subscription.currency === "KHR"
      ? `${Number(subscription.amount_khr || 0).toLocaleString()} KHR`
      : `$${Number(subscription.amount_paid || 0).toFixed(2)} USD`;

  const lines = [
    `<b>New Kamong Subscription Payment Initiated</b>`,
    `Restaurant: <b>${escapeTg(restaurant?.name || "Unknown")}</b>`,
    `Plan: <b>${escapeTg(planName)} (${subscription.billing_months || 1} mo)</b>`,
    `Exact KHQR Amount: <b>${escapeTg(amountStr)}</b>`,
    subscription.promo_code ? `Promo: <code>${escapeTg(subscription.promo_code)}</code> (${subscription.discount_percent || 0}% off)` : "",
    `Ref: <code>${escapeTg(subscription.transaction_ref)}</code>`,
    `Status: Waiting for Bakong KHQR transfer or 1-Tap Approve below.`
  ].filter(Boolean);

  const replyMarkup = {
    inline_keyboard: [
      [
        { text: "Approve & Activate", callback_data: `approve:${subscription.id}` },
        { text: "Reject", callback_data: `reject:${subscription.id}` }
      ]
    ]
  };

  await sendAdminMessage(lines.join("\n"), { reply_markup: replyMarkup });
  return true;
}

async function notifyReceiptToTelegram({ subscription, restaurant, planName }) {
  const { token, adminChatId, channelId } = getBotConfig();
  const targetChat = adminChatId || channelId;
  if (!token || !targetChat) return false;

  const amountStr =
    subscription.currency === "KHR"
      ? `${Number(subscription.amount_khr || 0).toLocaleString()} KHR`
      : `$${Number(subscription.amount_paid || 0).toFixed(2)} USD`;

  const caption = [
    `<b>Kamong Payment Receipt Uploaded</b>`,
    `Restaurant: <b>${escapeTg(restaurant?.name || "Unknown")}</b>`,
    `Plan: <b>${escapeTg(planName)} (${subscription.billing_months || 1} mo)</b>`,
    `Exact Amount: <b>${escapeTg(amountStr)}</b>`,
    `Ref: <code>${escapeTg(subscription.transaction_ref)}</code>`,
    subscription.payment_notes ? `Note: ${escapeTg(subscription.payment_notes)}` : ""
  ]
    .filter(Boolean)
    .join("\n");

  const replyMarkup = {
    inline_keyboard: [
      [
        { text: "Approve & Activate", callback_data: `approve:${subscription.id}` },
        { text: "Reject", callback_data: `reject:${subscription.id}` }
      ]
    ]
  };

  if (subscription.receipt_url) {
    const absPath = path.join(UPLOAD_ROOT, subscription.receipt_url.replace(/^\/+/, ""));
    if (fs.existsSync(absPath)) {
      try {
        const buf = fs.readFileSync(absPath);
        const json = await tgSendPhotoBuffer({
          chatId: targetChat,
          caption,
          replyMarkup,
          fileBuffer: buf,
          filename: path.basename(absPath)
        });
        if (json && json.ok) return true;
      } catch (err) {
        console.warn("[Telegram] sendPhoto failed, falling back to text:", err.code || err.message);
      }
    }
  }

  await sendAdminMessage(caption, { reply_markup: replyMarkup });
  return true;
}

async function notifyOrderPaymentToTelegram({ restaurantName, orderNumber, orderType, tableNumber, method, amountPaid, cashierName }) {
  const { token, adminChatId, channelId } = getBotConfig();
  if (!token || (!adminChatId && !channelId)) return false;

  const lines = [
    `<b>Order Payment Received</b>`,
    restaurantName ? `Restaurant: <b>${escapeTg(restaurantName)}</b>` : "",
    `Order: <code>${escapeTg(orderNumber)}</code>`,
    tableNumber ? `Table: <b>${escapeTg(tableNumber)}</b>` : `Type: <b>${escapeTg(orderType || "dine_in")}</b>`,
    `Method: <b>${escapeTg(String(method || "").toUpperCase())}</b>`,
    `Amount Paid: <b>$${Number(amountPaid || 0).toFixed(2)}</b>`,
    cashierName ? `Cashier: ${escapeTg(cashierName)}` : ""
  ].filter(Boolean);

  await sendAdminMessage(lines.join("\n"));
  return true;
}

async function sendTestTelegramMessage(triggeredBy = "Admin") {
  const cfg = getBotConfig();
  if (!cfg.token) {
    return { ok: false, error: "TELEGRAM_BOT_TOKEN is missing in .env" };
  }
  const target = cfg.adminChatId || cfg.channelId;
  if (!target) {
    return { ok: false, error: "TELEGRAM_ADMIN_CHAT_ID is missing in .env" };
  }
  const resp = await tgApi("sendMessage", {
    chat_id: target,
    text: `<b>Kamong Telegram Bot Connected</b>
IPv4 delivery verified.
Triggered by: ${escapeTg(triggeredBy)}
Time: ${new Date().toISOString()}`,
    parse_mode: "HTML"
  });
  return { ok: Boolean(resp && resp.ok), targetChatId: target, telegramResponse: resp };
}

function parsePaymentAlertText(rawText) {
  const text = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!text) return null;

  if (/\b(transferred to|you paid|sent to|withdrawn|debit|purchase at)\b/i.test(text)) {
    return null;
  }

  const candidates = [];

  const usdPatterns = [
    /\$\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})|[0-9]+\.[0-9]{1,2})/g,
    /\bUSD\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?)/gi,
    /([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})|[0-9]+\.[0-9]{1,2})\s*USD\b/gi
  ];
  for (const regex of usdPatterns) {
    let m;
    while ((m = regex.exec(text)) !== null) {
      const val = toMoney(Number(m[1].replace(/,/g, "")));
      if (val > 0) candidates.push({ currency: "USD", amountUsd: val, amountKhr: 0 });
    }
  }

  const khrPatterns = [
    /\bKHR\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{4,9})/gi,
    /([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{4,9})\s*(?:KHR|៛|រៀល)/gi,
    /៛\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{4,9})/g
  ];
  for (const regex of khrPatterns) {
    let m;
    while ((m = regex.exec(text)) !== null) {
      const val = Math.round(Number(m[1].replace(/,/g, "")));
      if (val >= 100) candidates.push({ currency: "KHR", amountUsd: 0, amountKhr: val });
    }
  }

  if (candidates.length === 0) return null;

  const refMatch = text.match(/KMG-SUB-[A-Z0-9-]+/i);

  return {
    candidates,
    transactionRef: refMatch ? refMatch[0].toUpperCase() : null,
    rawText: text.slice(0, 500)
  };
}

async function activatePendingSubscription(subscriptionId, verifiedBy, txNote = "") {
  return withTransaction(async (client) => {
    const sRes = await client.query(
      `SELECT s.*, r.name AS restaurant_name, r.slug AS restaurant_slug, p.name AS plan_name
       FROM subscriptions s
       JOIN restaurants r ON r.id = s.restaurant_id
       JOIN subscription_plans p ON p.id = s.plan_id
       WHERE s.id = $1 FOR UPDATE`,
      [subscriptionId]
    );
    const sub = sRes.rows[0];
    if (!sub) return { activated: false, reason: "Subscription not found" };
    if (sub.status === "active") return { activated: false, alreadyActive: true, sub };
    if (sub.status !== "pending") return { activated: false, reason: `Already ${sub.status}` };

    const days = (sub.billing_months || 1) * 30;
    await client.query(
      `UPDATE subscriptions SET status = 'cancelled', updated_at = NOW()
       WHERE restaurant_id = $1 AND status = 'active' AND id <> $2`,
      [sub.restaurant_id, sub.id]
    );
    const up = await client.query(
      `UPDATE subscriptions
       SET status = 'active',
           verified_by = $1,
           bakong_tx_hash = COALESCE(NULLIF($2, ''), bakong_tx_hash),
           starts_at = NOW(),
           ends_at = NOW() + ($3 || ' days')::interval,
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [verifiedBy, txNote.slice(0, 110), String(days), sub.id]
    );
    if (sub.promo_code) {
      await client.query(
        `UPDATE promo_codes SET used_count = used_count + 1, updated_at = NOW() WHERE UPPER(code) = UPPER($1)`,
        [sub.promo_code]
      );
      await client.query(
        `UPDATE restaurants SET has_used_promo = TRUE, updated_at = NOW() WHERE id = $1`,
        [sub.restaurant_id]
      );
    }

    return {
      activated: true,
      sub: {
        ...up.rows[0],
        restaurant_name: sub.restaurant_name,
        restaurant_slug: sub.restaurant_slug,
        plan_name: sub.plan_name
      }
    };
  });
}

async function processPaymentAlertText(rawText, sourceLabel = "telegram_auto_match") {
  const parsed = parsePaymentAlertText(rawText);
  if (!parsed) {
    return { matched: false, reason: "No incoming USD/KHR payment amount detected in text" };
  }

  let matchedRow = null;

  if (parsed.transactionRef) {
    const r = await pool.query(
      `SELECT id FROM subscriptions WHERE status = 'pending' AND UPPER(transaction_ref) = $1 LIMIT 1`,
      [parsed.transactionRef]
    );
    matchedRow = r.rows[0] || null;
  }

  if (!matchedRow) {
    for (const c of parsed.candidates) {
      if (c.currency === "USD") {
        const r = await pool.query(
          `SELECT id FROM subscriptions
           WHERE status = 'pending'
             AND currency = 'USD'
             AND amount_paid = $1
             AND created_at >= NOW() - INTERVAL '4 hours'
           ORDER BY created_at DESC LIMIT 1`,
          [c.amountUsd]
        );
        if (r.rows[0]) { matchedRow = r.rows[0]; break; }
      } else if (c.currency === "KHR") {
        const r = await pool.query(
          `SELECT id FROM subscriptions
           WHERE status = 'pending'
             AND currency = 'KHR'
             AND amount_khr = $1
             AND created_at >= NOW() - INTERVAL '4 hours'
           ORDER BY created_at DESC LIMIT 1`,
          [c.amountKhr]
        );
        if (r.rows[0]) { matchedRow = r.rows[0]; break; }
      }
    }
  }

  if (!matchedRow) {
    return { matched: false, parsed, reason: "No pending subscription matched this exact amount" };
  }

  const res = await activatePendingSubscription(matchedRow.id, sourceLabel, parsed.rawText);
  if (res.activated) {
    const s = res.sub;
    const amtText = s.currency === "KHR" ? `${Number(s.amount_khr).toLocaleString()} KHR` : `$${Number(s.amount_paid).toFixed(2)} USD`;
    await sendAdminMessage(
      [
        `<b>AUTO-MATCHED & ACTIVATED</b>`,
        `Restaurant: <b>${escapeTg(s.restaurant_name)}</b>`,
        `Plan: <b>${escapeTg(s.plan_name)} (${s.billing_months || 1} mo)</b>`,
        `Amount: <b>${escapeTg(amtText)}</b>`,
        `Ref: <code>${escapeTg(s.transaction_ref)}</code>`,
        `Storefront: /r/${escapeTg(s.restaurant_slug)}`,
        `Verified via: <code>${escapeTg(sourceLabel)}</code>`
      ].join("\n")
    );
    return { matched: true, subscription: s };
  }
  return { matched: false, reason: res.reason || "Already active" };
}

async function handleTelegramUpdate(update) {
  const { adminChatId, channelId } = getBotConfig();

  if (update.callback_query) {
    const cq = update.callback_query;
    const fromId = String(cq.from?.id || "");
    const data = String(cq.data || "");

    if (adminChatId && fromId !== adminChatId) {
      await tgApi("answerCallbackQuery", { callback_query_id: cq.id, text: "Unauthorized admin", show_alert: true });
      return;
    }

    const [action, subId] = data.split(":");
    if (action === "approve" && subId) {
      const result = await activatePendingSubscription(subId, `telegram_admin:${fromId}`, "Approved via Telegram");
      if (result.activated) {
        const s = result.sub;
        await tgApi("answerCallbackQuery", { callback_query_id: cq.id, text: "Approved and activated!" });
        await sendAdminMessage(`<b>Approved & Activated</b>
Restaurant: <b>${escapeTg(s.restaurant_name)}</b>
Plan: <b>${escapeTg(s.plan_name)}</b>
Live URL: /r/${escapeTg(s.restaurant_slug)}`);
      } else {
        await tgApi("answerCallbackQuery", { callback_query_id: cq.id, text: result.reason || "Already active" });
      }
      return;
    }

    if (action === "reject" && subId) {
      await pool.query(
        `UPDATE subscriptions SET status = 'rejected', payment_notes = 'Rejected via Telegram', verified_by = $1, updated_at = NOW()
         WHERE id = $2 AND status = 'pending'`,
        [`telegram_admin:${fromId}`, subId]
      );
      await tgApi("answerCallbackQuery", { callback_query_id: cq.id, text: "Marked as rejected" });
      await sendAdminMessage(`Subscription <code>${escapeTg(subId)}</code> was rejected.`);
      return;
    }
  }

  const msg = update.channel_post || update.message;
  if (!msg) return;

  const chatId = String(msg.chat?.id || "");
  const text = String(msg.text || msg.caption || "").trim();
  if (!text) return;

  if (text === "/id" || text === "/start") {
    await tgApi("sendMessage", {
      chat_id: chatId,
      text: `Kamong Payment Bot is connected.
Chat / Channel ID: <code>${chatId}</code>`,
      parse_mode: "HTML"
    });
    return;
  }

  const allowedChats = [channelId, adminChatId].filter(Boolean);
  if (allowedChats.length > 0 && !allowedChats.includes(chatId)) {
    return;
  }

  const matchRes = await processPaymentAlertText(text, "telegram_auto_match");
  if (matchRes.matched) {
    console.log(`[Telegram Auto-Match] Activated ${matchRes.subscription.restaurant_name} (${matchRes.subscription.transaction_ref})`);
  }
}

let pollingRunning = false;
let lastUpdateOffset = 0;

function startTelegramPolling() {
  const { token } = getBotConfig();
  if (!token || pollingRunning) return;
  pollingRunning = true;
  console.log("Telegram Auto-Match Bot polling started (IPv4 forced).");

  const pollLoop = async () => {
    while (pollingRunning) {
      try {
        const qs = `timeout=25&offset=${lastUpdateOffset}&allowed_updates=${encodeURIComponent(JSON.stringify(["message", "channel_post", "callback_query"]))}`;
        const json = await tgHttpsRequest(`/bot${token}/getUpdates?${qs}`, {
          method: "GET",
          timeoutMs: 35000
        });
        if (json && json.ok && Array.isArray(json.result)) {
          for (const upd of json.result) {
            lastUpdateOffset = Math.max(lastUpdateOffset, upd.update_id + 1);
            await handleTelegramUpdate(upd).catch((e) => console.error("[Telegram Update Error]:", e.message));
          }
        } else {
          await new Promise((r) => setTimeout(r, 4000));
        }
      } catch (err) {
        console.warn("[Telegram Poll Retry]:", err.code || err.message);
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  };

  pollLoop();
}

module.exports = {
  getBotConfig,
  isTelegramEnabled,
  sendAdminMessage,
  notifyPendingCheckoutToTelegram,
  notifyReceiptToTelegram,
  notifyOrderPaymentToTelegram,
  sendTestTelegramMessage,
  parsePaymentAlertText,
  processPaymentAlertText,
  activatePendingSubscription,
  startTelegramPolling
};
