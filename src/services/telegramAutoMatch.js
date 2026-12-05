const fs = require("fs");
const path = require("path");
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

async function tgApi(method, payload = {}) {
  const { token } = getBotConfig();
  if (!token) return null;
  const resp = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  return resp.json().catch(() => null);
}

async function sendAdminMessage(text, extra = {}) {
  const { token, adminChatId } = getBotConfig();
  if (!token || !adminChatId) return null;
  return tgApi("sendMessage", {
    chat_id: adminChatId,
    text,
    parse_mode: "HTML",
    ...extra
  });
}

/**
 * Send uploaded payment receipt slip to Admin Telegram with 1-Tap Approve & Reject buttons.
 */
async function notifyReceiptToTelegram({ subscription, restaurant, planName }) {
  const { token, adminChatId } = getBotConfig();
  if (!token || !adminChatId) return false;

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

  // Try sending the actual receipt photo file via multipart FormData
  if (subscription.receipt_url) {
    const absPath = path.join(UPLOAD_ROOT, subscription.receipt_url.replace(/^\/+/, ""));
    if (fs.existsSync(absPath)) {
      try {
        const buf = fs.readFileSync(absPath);
        const form = new FormData();
        form.append("chat_id", adminChatId);
        form.append("caption", caption);
        form.append("parse_mode", "HTML");
        form.append("reply_markup", JSON.stringify(replyMarkup));
        form.append("photo", new Blob([buf]), path.basename(absPath));

        const resp = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
          method: "POST",
          body: form
        });
        const json = await resp.json().catch(() => null);
        if (json && json.ok) return true;
      } catch (err) {
        console.warn("[Telegram] sendPhoto failed, falling back to text:", err.message);
      }
    }
  }

  await sendAdminMessage(caption, { reply_markup: replyMarkup });
  return true;
}

function escapeTg(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Parse ABA Merchant / ABA Mobile / Bakong payment alert text (English or Khmer)
 * Examples supported:
 *  - "$49.01 paid by SOKHA CHAN (*123) on Dec 05, 2026..."
 *  - "USD 49.01 received from ..."
 *  - "You have received $19.02 from ..."
 *  - "KHR 200,901 paid by ..."
 *  - "200,901 KHR received..."
 *  - "បានទទួលប្រាក់ 200,901 ៛ ពី..."
 */
function parsePaymentAlertText(rawText) {
  const text = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!text) return null;

  // Ignore outgoing/sent/debit alerts so we only match incoming received payments
  if (/\b(transferred to|you paid|sent to|withdrawn|debit|purchase at)\b/i.test(text)) {
    return null;
  }

  const candidates = [];

  // 1. USD formats: $49.01 | USD 49.01 | 49.01 USD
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

  // 2. KHR formats: KHR 200,901 | 200,901 KHR | 200,901 ៛ | ៛ 200,901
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

  // Also check if a Kamong transaction ref (e.g. KMG-SUB-...) was included in remark
  const refMatch = text.match(/KMG-SUB-[A-Z0-9-]+/i);

  return {
    candidates,
    transactionRef: refMatch ? refMatch[0].toUpperCase() : null,
    rawText: text.slice(0, 500)
  };
}

/**
 * Activate a pending subscription inside an ACID transaction.
 */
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

/**
 * Core Auto-Match Engine: matches an incoming ABA/Bakong notification text against recent PENDING subscriptions.
 * Matches by exact transactionRef first, then by exact unique USD or KHR amount (within last 2 hours).
 */
async function processPaymentAlertText(rawText, sourceLabel = "telegram_auto_match") {
  const parsed = parsePaymentAlertText(rawText);
  if (!parsed) {
    return { matched: false, reason: "No incoming USD/KHR payment amount detected in text" };
  }

  let matchedRow = null;

  // Priority 1: Exact invoice reference in transfer remark
  if (parsed.transactionRef) {
    const r = await pool.query(
      `SELECT id FROM subscriptions WHERE status = 'pending' AND UPPER(transaction_ref) = $1 LIMIT 1`,
      [parsed.transactionRef]
    );
    matchedRow = r.rows[0] || null;
  }

  // Priority 2: Exact unique amount + currency among recent pending invoices (last 4 hours)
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

/**
 * Handle Telegram inline button clicks (Approve / Reject) and Channel/Group payment posts.
 */
async function handleTelegramUpdate(update) {
  const { adminChatId, channelId } = getBotConfig();

  // 1. Handle 1-Tap Approve / Reject button clicks from Admin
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
        await sendAdminMessage(`<b>Approved & Activated</b>\nRestaurant: <b>${escapeTg(s.restaurant_name)}</b>\nPlan: <b>${escapeTg(s.plan_name)}</b>\nLive URL: /r/${escapeTg(s.restaurant_slug)}`);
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

  // 2. Handle Incoming ABA Payment Alerts posted to the configured Telegram Channel or Admin Chat
  const msg = update.channel_post || update.message;
  if (!msg) return;

  const chatId = String(msg.chat?.id || "");
  const text = String(msg.text || msg.caption || "").trim();
  if (!text) return;

  // Helpful /id command so user can discover their Channel ID or Chat ID effortlessly
  if (text === "/id" || text === "/start") {
    await tgApi("sendMessage", {
      chat_id: chatId,
      text: `Kamong Payment Bot is connected.\nChat / Channel ID: <code>${chatId}</code>`,
      parse_mode: "HTML"
    });
    return;
  }

  // Only process payment alert messages from the designated payment channel (or forwarded to admin chat)
  const allowedChats = [channelId, adminChatId].filter(Boolean);
  if (allowedChats.length > 0 && !allowedChats.includes(chatId)) {
    return;
  }

  const matchRes = await processPaymentAlertText(text, "telegram_auto_match");
  if (matchRes.matched) {
    console.log(`[Telegram Auto-Match] Activated ${matchRes.subscription.restaurant_name} (${matchRes.subscription.transaction_ref})`);
  }
}

// Long-Polling Worker (works on both HTTP and HTTPS with zero webhook SSL issues!)
let pollingRunning = false;
let lastUpdateOffset = 0;

function startTelegramPolling() {
  const { token } = getBotConfig();
  if (!token || pollingRunning) return;
  pollingRunning = true;
  console.log("Telegram Auto-Match Bot polling started.");

  const pollLoop = async () => {
    while (pollingRunning) {
      try {
        const url = `https://api.telegram.org/bot${token}/getUpdates?timeout=25&offset=${lastUpdateOffset}&allowed_updates=${encodeURIComponent(JSON.stringify(["message", "channel_post", "callback_query"]))}`;
        const resp = await fetch(url);
        const json = await resp.json().catch(() => null);
        if (json && json.ok && Array.isArray(json.result)) {
          for (const upd of json.result) {
            lastUpdateOffset = Math.max(lastUpdateOffset, upd.update_id + 1);
            await handleTelegramUpdate(upd).catch((e) => console.error("[Telegram Update Error]:", e.message));
          }
        } else {
          await new Promise((r) => setTimeout(r, 4000));
        }
      } catch (err) {
        console.warn("[Telegram Poll Retry]:", err.message);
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
  notifyReceiptToTelegram,
  parsePaymentAlertText,
  processPaymentAlertText,
  activatePendingSubscription,
  startTelegramPolling
};
