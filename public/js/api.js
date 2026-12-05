window.KamongAPI = (() => {
  const BASE = "/api/v1";

  const getToken = () => localStorage.getItem("kamong_token") || "";
  const setToken = (t) => (t ? localStorage.setItem("kamong_token", t) : localStorage.removeItem("kamong_token"));
  const getStoredUser = () => { try { return JSON.parse(localStorage.getItem("kamong_user") || "null"); } catch { return null; } };
  const setStoredUser = (u) => (u ? localStorage.setItem("kamong_user", JSON.stringify(u)) : localStorage.removeItem("kamong_user"));
  const clearSession = () => { localStorage.removeItem("kamong_token"); localStorage.removeItem("kamong_user"); };

  const getCustomerToken = () => localStorage.getItem("kamong_customer_token") || "";
  const setCustomerToken = (t) => (t ? localStorage.setItem("kamong_customer_token", t) : localStorage.removeItem("kamong_customer_token"));
  const getStoredCustomer = () => { try { return JSON.parse(localStorage.getItem("kamong_customer") || "null"); } catch { return null; } };
  const setStoredCustomer = (c) => (c ? localStorage.setItem("kamong_customer", JSON.stringify(c)) : localStorage.removeItem("kamong_customer"));
  const clearCustomerSession = () => { localStorage.removeItem("kamong_customer_token"); localStorage.removeItem("kamong_customer"); };

  async function request(path, options = {}) {
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    if (options.useCustomerAuth) {
      const cTok = getCustomerToken();
      if (cTok) headers.Authorization = `Bearer ${cTok}`;
    } else if (!options.skipAuth) {
      const token = getToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    if (options.restaurantSlug) headers["x-restaurant-slug"] = options.restaurantSlug;

    const res = await fetch(`${BASE}${path}`, {
      method: options.method || "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined
    });
    const json = await res.json().catch(() => ({
      success: false,
      error: { code: "PARSE_ERROR", message: "Invalid JSON response from server" }
    }));
    if (!res.ok || !json.success) {
      const err = new Error(json?.error?.message || `Request failed (${res.status})`);
      err.status = res.status;
      err.code = json?.error?.code || "ERROR";
      err.payload = json;
      throw err;
    }
    return json;
  }

  async function upload(path, formData, options = {}) {
    const headers = {};
    if (options.useCustomerAuth) {
      const cTok = getCustomerToken();
      if (cTok) headers.Authorization = `Bearer ${cTok}`;
    } else if (!options.skipAuth) {
      const token = getToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(`${BASE}${path}`, {
      method: options.method || "POST",
      headers,
      body: formData
    });
    const json = await res.json().catch(() => ({
      success: false,
      error: { code: "PARSE_ERROR", message: "Upload failed" }
    }));
    if (!res.ok || !json.success) {
      const err = new Error(json?.error?.message || `Upload failed (${res.status})`);
      err.status = res.status;
      err.code = json?.error?.code || "UPLOAD_ERROR";
      throw err;
    }
    return json;
  }

  const money = (n) => "$" + Number(n || 0).toFixed(2);
  const khr = (n) => Number(n || 0).toLocaleString() + " KHR";
  const escapeHtml = (str) =>
    String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  function toast(message, type = "success") {
    let c = document.getElementById("kamongToastContainer");
    if (!c) {
      c = document.createElement("div");
      c.id = "kamongToastContainer";
      c.className = "fixed bottom-5 right-5 z-[9999] flex flex-col gap-2 max-w-sm";
      document.body.appendChild(c);
    }
    const colors = {
      success: "bg-emerald-700 text-white border-emerald-600",
      error: "bg-rose-700 text-white border-rose-600",
      info: "bg-slate-900 text-white border-slate-700",
      warning: "bg-amber-500 text-slate-950 border-amber-400"
    };
    const el = document.createElement("div");
    el.className = `toast-item px-4 py-3 rounded-2xl shadow-xl border text-sm font-semibold flex items-center gap-2 ${colors[type] || colors.info}`;
    el.innerHTML = `<span>${escapeHtml(message)}</span>`;
    c.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, 3600);
  }

  function formatTimeAgo(iso) {
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffSec < 60) return `${diffSec}s ago`;
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ${mins % 60}m ago`;
    return new Date(iso).toLocaleDateString();
  }

  return {
    request, upload, getToken, setToken, getStoredUser, setStoredUser, clearSession,
    getCustomerToken, setCustomerToken, getStoredCustomer, setStoredCustomer, clearCustomerSession,
    money, khr, escapeHtml, toast, formatTimeAgo
  };
})();
