window.KamongAPI = (() => {
  const BASE = "/api/v1";

  function getToken() {
    return localStorage.getItem("kamong_token") || "";
  }

  function setToken(token) {
    if (token) localStorage.setItem("kamong_token", token);
    else localStorage.removeItem("kamong_token");
  }

  function getStoredUser() {
    try {
      return JSON.parse(localStorage.getItem("kamong_user") || "null");
    } catch {
      return null;
    }
  }

  function setStoredUser(user) {
    if (user) localStorage.setItem("kamong_user", JSON.stringify(user));
    else localStorage.removeItem("kamong_user");
  }

  function clearSession() {
    localStorage.removeItem("kamong_token");
    localStorage.removeItem("kamong_user");
  }

  async function request(path, options = {}) {
    const headers = {
      "Content-Type": "application/json",
      ...(options.headers || {})
    };
    const token = getToken();
    if (token && !options.skipAuth) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (options.restaurantSlug) {
      headers["x-restaurant-slug"] = options.restaurantSlug;
    }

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

  function money(n) {
    return "$" + Number(n || 0).toFixed(2);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toast(message, type = "success") {
    let container = document.getElementById("kamongToastContainer");
    if (!container) {
      container = document.createElement("div");
      container.id = "kamongToastContainer";
      container.className = "fixed bottom-5 right-5 z-[9999] flex flex-col gap-2 max-w-sm";
      document.body.appendChild(container);
    }
    const colors = {
      success: "bg-emerald-600 text-white border-emerald-500",
      error: "bg-rose-600 text-white border-rose-500",
      info: "bg-slate-900 text-white border-slate-700",
      warning: "bg-amber-500 text-slate-950 border-amber-400"
    };
    const el = document.createElement("div");
    el.className = `toast-item px-4 py-3 rounded-2xl shadow-xl border text-sm font-semibold flex items-center gap-2 ${colors[type] || colors.info}`;
    el.innerHTML = `<span>${escapeHtml(message)}</span>`;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, 3400);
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
    request,
    getToken,
    setToken,
    getStoredUser,
    setStoredUser,
    clearSession,
    money,
    escapeHtml,
    toast,
    formatTimeAgo
  };
})();
