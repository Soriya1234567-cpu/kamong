(() => {
  try { const tg = window.Telegram && window.Telegram.WebApp; if (tg && tg.initData) { tg.ready(); tg.expand(); } } catch (_) {}
  const {
    request, upload, getToken, setToken, setStoredUser, clearSession,
    money, khr, escapeHtml, toast, formatTimeAgo
  } = window.KamongAPI;
  const { t, translatePlan, applyDomTranslations, onChange: onLangChange } = window.KamongI18n;

  const state = {
    me: null,
    activeTab: "",
    plans: [],
    menuCache: [],
    charts: [],
    kdsInterval: null,
    bakongPollInterval: null,
    appliedPromo: null
  };

  const ROLE_TABS = {
    super_admin: [
      { id: "admin-overview", labelKey: "tab_admin_overview", icon: "globe" },
      { id: "admin-payments", labelKey: "tab_admin_payments", icon: "shield-check" },
      { id: "admin-promos", labelKey: "tab_admin_promos", icon: "tag" }
    ],
    owner: [
      { id: "owner-overview", labelKey: "tab_owner_overview", icon: "bar-chart-3" },
      { id: "kitchen-queue", labelKey: "tab_kitchen_queue", icon: "flame" },
      { id: "cashier-pos", labelKey: "tab_cashier_pos", icon: "receipt" },
      { id: "owner-menu", labelKey: "tab_owner_menu", icon: "utensils" },
      { id: "owner-tables", labelKey: "tab_owner_tables", icon: "qr-code" },
      { id: "owner-about", labelKey: "tab_owner_about", icon: "file-text" },
      { id: "owner-inventory", labelKey: "tab_owner_inventory", icon: "package" },
      { id: "owner-expenses", labelKey: "tab_owner_expenses", icon: "wallet" },
      { id: "owner-reservations", labelKey: "tab_owner_reservations", icon: "mail" },
      { id: "owner-staff", labelKey: "tab_owner_staff", icon: "users" },
      { id: "owner-subscription", labelKey: "tab_owner_subscription", icon: "crown" },
      { id: "owner-settings", labelKey: "tab_owner_settings", icon: "settings" }
    ],
    cashier: [
      { id: "cashier-pos", labelKey: "tab_cashier_pos", icon: "receipt" },
      { id: "sales-history", labelKey: "tab_sales_history", icon: "credit-card" },
      { id: "owner-reservations", labelKey: "tab_owner_reservations", icon: "calendar-check" }
    ],
    kitchen: [
      { id: "kitchen-queue", labelKey: "tab_kitchen_queue", icon: "flame" }
    ]
  };

  const getOrigin = () => window.location.origin;
  const formatKhqrAmount = (amount, currency) => (currency === "KHR" ? khr(amount) : money(amount));
  const tabLabel = (tab) => (tab ? t(tab.labelKey, tab.id) : "Dashboard");
  const refreshIcons = () => { if (window.lucide) window.lucide.createIcons(); };

  function destroyCharts() { state.charts.forEach((c) => { try { c.destroy(); } catch (_e) {} }); state.charts = []; }
  function clearTimers() {
    if (state.kdsInterval) { clearInterval(state.kdsInterval); state.kdsInterval = null; }
    if (state.bakongPollInterval) { clearInterval(state.bakongPollInterval); state.bakongPollInterval = null; }
  }

  function renderOrderFulfillmentHtml(o) {
    if (o.orderType === "dine_in") {
      return `<div class="text-xs font-extrabold text-orange-600 inline-flex items-center gap-1.5"><i data-lucide="utensils" class="w-3.5 h-3.5"></i><span>Table ${escapeHtml(o.tableNumber)}</span></div>`;
    }
    const isDeliv = o.fulfillmentType === "delivery";
    const mapUrl = o.deliveryLat && o.deliveryLng ? `https://www.google.com/maps?q=${o.deliveryLat},${o.deliveryLng}` : "";
    return `
      <div class="space-y-1 mt-1">
        <div class="text-xs font-extrabold inline-flex items-center gap-1.5 ${isDeliv ? "text-sky-700" : "text-emerald-700"}">
          <i data-lucide="${isDeliv ? "bike" : "shopping-bag"}" class="w-3.5 h-3.5"></i>
          <span>${isDeliv ? "DELIVERY" : "PICKUP"} • ${escapeHtml(o.customerName)} ${o.customerPhone ? `(${escapeHtml(o.customerPhone)})` : ""}</span>
        </div>
        ${o.deliveryAddress || o.deliverySangkat || o.deliveryNotes || mapUrl ? `<div class="p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-[11px] text-sky-900 space-y-1">
          ${o.deliveryAddress || o.deliverySangkat ? `<div class="flex items-start gap-1.5"><i data-lucide="map-pin" class="w-3.5 h-3.5 shrink-0 mt-0.5 text-sky-600"></i><span>${escapeHtml(o.deliveryAddress)} ${o.deliverySangkat ? "• " + escapeHtml(o.deliverySangkat) : ""}</span></div>` : ""}
          ${o.deliveryNotes ? `<div class="text-sky-700">Note: ${escapeHtml(o.deliveryNotes)}</div>` : ""}
          ${mapUrl ? `<a href="${mapUrl}" target="_blank" class="inline-flex items-center gap-1 mt-1 px-2.5 py-1 rounded-lg bg-sky-600 text-white font-extrabold hover:bg-sky-700"><span>${escapeHtml(t("pos_open_maps"))}</span><i data-lucide="external-link" class="w-3 h-3"></i></a>` : ""}
        </div>` : ""}
      </div>`;
  }

  // ==================== AUTH & BOOTSTRAP ====================
  async function loadSession() {
    if (!getToken()) return showLogin();
    try {
      const [meRes, plansRes] = await Promise.all([request("/auth/me"), request("/plans", { skipAuth: true })]);
      state.me = meRes.data;
      state.plans = plansRes.data || [];
      showDashboard();
    } catch (_err) {
      clearSession();
      showLogin();
    }
  }

  function showLogin() {
    clearTimers();
    document.getElementById("loginScreen").classList.remove("hidden");
    document.getElementById("dashboardShell").classList.add("hidden");
    refreshIcons();
  }

  function showDashboard() {
    const me = state.me;
    document.getElementById("loginScreen").classList.add("hidden");
    document.getElementById("dashboardShell").classList.remove("hidden");

    document.getElementById("sidebarUserName").textContent = me.name;
    document.getElementById("sidebarUserEmail").textContent = me.email;
    document.getElementById("sidebarRoleBadge").textContent = me.role.replace("_", " ");
    document.getElementById("sidebarRestaurantName").textContent = me.restaurant ? me.restaurant.name : "Kamong Platform HQ";

    const storefrontLink = document.getElementById("viewStorefrontLink");
    const restPath = me.restaurant ? `/r/${encodeURIComponent(me.restaurant.slug)}` : "/";
    storefrontLink.href = restPath;
    const liveBanner = document.getElementById("liveWebsiteBanner");
    if (me.role !== "super_admin" && me.restaurant && me.subscription) {
      const fullRestUrl = `${window.location.origin}${restPath}`;
      liveBanner?.classList.remove("hidden");
      const urlTxt = document.getElementById("liveWebsiteUrlText");
      const openBtn = document.getElementById("openLiveWebsiteBtn");
      if (urlTxt) urlTxt.textContent = fullRestUrl;
      if (openBtn) openBtn.href = restPath;
    } else {
      liveBanner?.classList.add("hidden");
    }

    const planBox = document.getElementById("sidebarPlanBox");
    const gateBanner = document.getElementById("subscriptionGateBanner");
    if (me.role === "super_admin") {
      planBox.classList.add("hidden");
      gateBanner.classList.add("hidden");
    } else {
      planBox.classList.remove("hidden");
      if (me.subscription) {
        document.getElementById("sidebarPlanName").textContent = me.subscription.plan_name;
        document.getElementById("sidebarPlanName").className = "font-black text-emerald-400";
        document.getElementById("sidebarPlanExpiry").textContent = "Active until " + new Date(me.subscription.ends_at).toLocaleDateString();
        gateBanner.classList.add("hidden");
      } else {
        document.getElementById("sidebarPlanName").textContent = me.pendingSubscription ? "Pending Payment" : "Inactive";
        document.getElementById("sidebarPlanName").className = "font-black text-amber-400";
        document.getElementById("sidebarPlanExpiry").textContent = me.pendingSubscription ? "Awaiting Bakong verification" : "Payment required";
        gateBanner.classList.remove("hidden");
      }
    }

    renderSidebarNav();
    const tabs = ROLE_TABS[me.role] || [];
    if (me.requiresSubscription && me.role === "owner") {
      selectTab("owner-subscription");
    } else if (!state.activeTab || !tabs.some((tb) => tb.id === state.activeTab)) {
      selectTab(tabs[0]?.id || "");
    } else {
      selectTab(state.activeTab);
    }
  }

  function renderSidebarNav() {
    const nav = document.getElementById("sidebarNav");
    const tabs = ROLE_TABS[state.me.role] || [];
    nav.innerHTML = tabs.map((tb) => `
      <button data-tab="${tb.id}" class="sidebar-tab-btn w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold transition ${
        state.activeTab === tb.id ? "bg-orange-500 text-white shadow-md" : "text-slate-300 hover:bg-slate-800 hover:text-white"
      }">
        <i data-lucide="${tb.icon}" class="w-4 h-4 shrink-0"></i>
        <span>${escapeHtml(tabLabel(tb))}</span>
      </button>`).join("");
    refreshIcons();
  }

  async function selectTab(tabId) {
    state.activeTab = tabId;
    clearTimers();
    destroyCharts();
    renderSidebarNav();

    const tabs = ROLE_TABS[state.me.role] || [];
    const tabMeta = tabs.find((tb) => tb.id === tabId);
    document.getElementById("workspaceTitle").textContent = tabLabel(tabMeta);
    document.getElementById("workspaceSubtitle").textContent = state.me.restaurant
      ? `${state.me.restaurant.name} • ${state.me.name} (${state.me.role})`
      : `Kamong Platform Administrator • ${state.me.name}`;

    const container = document.getElementById("workspaceContent");
    container.innerHTML = `<div class="bg-white rounded-3xl border border-slate-200 p-10 text-center text-sm font-bold text-slate-400">Loading workspace data...</div>`;

    try {
      switch (tabId) {
        case "admin-overview": await renderAdminOverview(container, "overview"); break;
        case "admin-payments": await renderAdminOverview(container, "payments"); break;
        case "admin-promos": await renderAdminPromos(container); break;
        case "owner-overview": await renderOwnerOverview(container); break;
        case "kitchen-queue":
          await renderKitchenQueue(container);
          state.kdsInterval = setInterval(() => { if (state.activeTab === "kitchen-queue") renderKitchenQueue(container, true); }, 8000);
          break;
        case "cashier-pos": await renderCashierPos(container); break;
        case "sales-history": await renderSalesHistory(container); break;
        case "owner-menu": await renderOwnerMenu(container); break;
        case "owner-tables": await renderOwnerTables(container); break;
        case "owner-about": renderOwnerAboutBuilder(container); break;
        case "owner-inventory": await renderOwnerInventory(container); break;
        case "owner-expenses": await renderOwnerExpenses(container); break;
        case "owner-reservations": await renderReservationsInbox(container); break;
        case "owner-staff": await renderOwnerStaff(container); break;
        case "owner-subscription": await renderOwnerSubscription(container); break;
        case "owner-settings": renderOwnerSettings(container); break;
        default: container.innerHTML = `<div class="p-6 text-slate-500">Select a section from the sidebar.</div>`;
      }
    } catch (err) {
      if (err.code === "PLAN_UPGRADE_REQUIRED" || err.code === "SUBSCRIPTION_REQUIRED") {
        container.innerHTML = renderUpgradeGateCard(err.message);
      } else {
        container.innerHTML = `<div class="bg-rose-50 border border-rose-200 rounded-3xl p-6 text-rose-700 font-bold text-sm">${escapeHtml(err.message)}</div>`;
      }
    }
    refreshIcons();
  }

  function renderUpgradeGateCard(message) {
    return `
      <div class="bg-white rounded-3xl border-2 border-amber-300 p-8 text-center max-w-xl mx-auto space-y-4 shadow-sm">
        <div class="w-14 h-14 mx-auto rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center"><i data-lucide="lock" class="w-7 h-7"></i></div>
        <h2 class="text-xl font-extrabold text-slate-900">Active Subscription Required</h2>
        <p class="text-sm text-slate-600">${escapeHtml(message)}</p>
        ${state.me.role === "owner" ? `<button data-tab-jump="owner-subscription" class="px-6 py-3 rounded-2xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-sm">Go to Subscription & Billing</button>` : `<p class="text-xs text-slate-400">Ask your restaurant Owner to complete subscription payment.</p>`}
      </div>`;
  }


  function triggerExcelDownload(type) {
    const token = getToken();
    if (!token) return toast("Please sign in first", "warning");
    fetch(`/api/v1/import/template/${encodeURIComponent(type)}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(async (resp) => {
        if (!resp.ok) {
          const j = await resp.json().catch(() => ({}));
          throw new Error(j.error?.message || "Failed to download Excel template");
        }
        return resp.blob();
      })
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `kamong-${type}-template.xlsx`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        toast(`Downloaded kamong-${type}-template.xlsx`, "success");
      })
      .catch((err) => toast(err.message, "error"));
  }

  function openExcelImportPicker(type) {
    state.pendingImportType = type;
    const inp = document.getElementById("excelImportFileInput");
    if (!inp) return toast("File picker not ready", "error");
    inp.value = "";
    inp.click();
  }

  async function handleExcelFileSelected(file) {
    const type = state.pendingImportType;
    if (!file || !type) return;
    const modeSel = document.getElementById(`importMode_${type}`);
    const mode = modeSel ? modeSel.value : "upsert";
    const fd = new FormData();
    fd.append("file", file);
    fd.append("mode", mode);

    try {
      toast("Importing spreadsheet rows...", "info");
      const res = await upload(`/import/${encodeURIComponent(type)}`, fd);
      const d = res.data || {};
      toast(res.message || "Import complete", "success");

      if (Array.isArray(d.errors) && d.errors.length > 0) {
        const preview = d.errors.slice(0, 4).map((e) => `Row ${e.row}: ${e.message}`).join(" | ");
        toast(`${d.errors.length} row(s) skipped — ${preview}`, "warning");
      }

      if (type === "menu") selectTab("owner-menu");
      else if (type === "tables") selectTab("owner-tables");
      else if (type === "inventory") selectTab("owner-inventory");
      else if (type === "expenses") selectTab("owner-expenses");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      state.pendingImportType = null;
    }
  }

  function renderExcelToolbar(type, tabTarget) {
    return `
      <div class="flex flex-wrap items-center gap-1.5">
        <select id="importMode_${escapeHtml(type)}" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700">
          <option value="upsert">${escapeHtml(t("import_mode_upsert"))}</option>
          <option value="skip_duplicates">${escapeHtml(t("import_mode_skip"))}</option>
        </select>
        <button type="button" data-dl-excel="${escapeHtml(type)}" class="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-extrabold inline-flex items-center gap-1 transition">
          <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5"></i>
          <span>${escapeHtml(t("btn_dl_excel"))}</span>
        </button>
        <button type="button" data-imp-excel="${escapeHtml(type)}" data-imp-tab="${escapeHtml(tabTarget || "")}" class="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-orange-600 text-white text-xs font-extrabold inline-flex items-center gap-1 transition">
          <i data-lucide="upload" class="w-3.5 h-3.5"></i>
          <span>${escapeHtml(t("btn_import_excel"))}</span>
        </button>
      </div>`;
  }

  // ==================== 1. SUPER ADMIN OVERVIEW & PENDING PAYMENTS QUEUE ====================
  async function renderAdminOverview(el, mode = "overview") {
    const res = await request("/admin/overview");
    const { kpis, pendingSubscriptions, restaurants } = res.data;

    const pendingTableHtml = `
      <div class="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
        <div class="p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <i data-lucide="zap" class="w-5 h-5 text-emerald-600"></i>
            <h2 class="font-extrabold text-base">Pending ABA / Bakong Payments (${pendingSubscriptions.length})</h2>
          </div>
          <form id="adminTestAutoMatchForm" class="flex items-center gap-2">
            <input name="text" required placeholder="Test alert (e.g. $49.01 paid by SOKHA)" class="px-3 py-1.5 rounded-xl border border-slate-200 text-xs w-64" />
            <button type="submit" class="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-emerald-600 text-white text-xs font-extrabold transition">Test Auto-Match</button>
          </form>
        </div>
        ${pendingSubscriptions.length === 0
          ? `<div class="p-10 text-center text-sm text-slate-500 font-semibold">No pending payments waiting for approval.</div>`
          : `<div class="divide-y divide-slate-100">
              ${pendingSubscriptions.map((s) => `
                <div class="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div class="space-y-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-extrabold text-slate-900">${escapeHtml(s.restaurant_name)}</span>
                      <span class="px-2.5 py-0.5 rounded-full bg-orange-100 text-orange-800 text-xs font-extrabold">${escapeHtml(s.plan_name)} (${s.billing_months} mo)</span>
                      <span class="font-mono text-xs text-slate-500">${escapeHtml(s.transaction_ref)}</span>
                    </div>
                    <div class="text-xs text-slate-600">
                      Amount: <strong>${s.currency === "KHR" ? khr(s.amount_khr) : money(s.amount_paid)}</strong> (${money(s.amount_paid)}) • Owner: ${escapeHtml(s.restaurant_email || "")} ${escapeHtml(s.restaurant_phone || "")}
                    </div>
                    ${s.payment_notes ? `<div class="text-xs text-slate-500">Note: ${escapeHtml(s.payment_notes)}</div>` : ""}
                    <div class="text-[11px] text-slate-400">Created ${new Date(s.created_at).toLocaleString()}</div>
                  </div>
                  <div class="flex flex-wrap items-center gap-2">
                    ${s.receipt_url
                      ? `<a href="${escapeHtml(s.receipt_url)}" target="_blank" class="px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-800 text-xs font-extrabold inline-flex items-center gap-1.5"><i data-lucide="image" class="w-3.5 h-3.5"></i><span>${escapeHtml(t("btn_view_slip"))}</span></a>`
                      : `<span class="px-3 py-2 rounded-xl bg-amber-50 text-amber-700 text-xs font-bold">No receipt uploaded yet</span>`}
                    <button data-approve-sub="${s.id}" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5"><i data-lucide="check-circle-2" class="w-3.5 h-3.5"></i><span>${escapeHtml(t("btn_approve_activate"))}</span></button>
                    <button data-reject-sub="${s.id}" class="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-extrabold">Reject</button>
                  </div>
                </div>`).join("")}
            </div>`}
      </div>`;

    if (mode === "payments") {
      el.innerHTML = pendingTableHtml;
    } else {
      el.innerHTML = `
        <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div class="bg-white rounded-3xl p-5 border border-slate-200"><div class="text-xs font-bold text-slate-500">${escapeHtml(t("kpi_rest_total"))}</div><div class="text-3xl font-black text-slate-900 mt-1">${kpis.totalRestaurants}</div></div>
          <div class="bg-white rounded-3xl p-5 border border-slate-200"><div class="text-xs font-bold text-slate-500">${escapeHtml(t("kpi_active_subs"))}</div><div class="text-3xl font-black text-emerald-600 mt-1">${kpis.activeSubscribers}</div></div>
          <div class="bg-white rounded-3xl p-5 border border-slate-200"><div class="text-xs font-bold text-slate-500">${escapeHtml(t("kpi_pending_pay"))}</div><div class="text-3xl font-black text-amber-600 mt-1">${kpis.pendingPayments}</div></div>
          <div class="bg-white rounded-3xl p-5 border border-slate-200"><div class="text-xs font-bold text-slate-500">${escapeHtml(t("kpi_mrr"))}</div><div class="text-3xl font-black text-orange-600 mt-1">${money(kpis.monthlyRecurringRevenue)}</div></div>
        </div>
        ${pendingTableHtml}
        <div class="bg-white rounded-3xl border border-slate-200 overflow-hidden">
          <div class="p-5 border-b border-slate-100"><h2 class="font-extrabold text-base">Tenant Restaurants (${restaurants.length})</h2></div>
          <div class="overflow-x-auto">
            <table class="w-full text-sm text-left">
              <thead class="bg-slate-50 text-xs uppercase text-slate-500 font-extrabold">
                <tr><th class="px-5 py-3">Restaurant</th><th class="px-5 py-3">Active Plan</th><th class="px-5 py-3">Usage</th><th class="px-5 py-3">Status</th><th class="px-5 py-3 text-right">Action</th></tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                ${restaurants.length === 0
                  ? `<tr><td colspan="5" class="px-5 py-10 text-center text-slate-400 font-semibold">No restaurants have registered yet.</td></tr>`
                  : restaurants.map((r) => `
                    <tr>
                      <td class="px-5 py-3.5"><div class="font-extrabold text-slate-900">${escapeHtml(r.name)}</div><div class="text-xs text-slate-400 font-mono">/${escapeHtml(r.slug)} • ${escapeHtml(r.email || "")}</div></td>
                      <td class="px-5 py-3.5 font-bold">${r.plan_name ? `${escapeHtml(r.plan_name)} (${money(r.price_monthly)})` : '<span class="text-rose-600">Unpaid / Pending</span>'}</td>
                      <td class="px-5 py-3.5 text-xs font-semibold text-slate-600">${r.table_count} tables • ${r.staff_count} staff • ${r.order_count} orders</td>
                      <td class="px-5 py-3.5"><span class="px-2.5 py-1 rounded-full text-xs font-bold ${r.is_active ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}">${r.is_active ? "Live" : "Suspended"}</span></td>
                      <td class="px-5 py-3.5 text-right"><button data-toggle-rest="${r.id}" class="px-3 py-1.5 rounded-xl text-xs font-extrabold ${r.is_active ? "bg-rose-50 text-rose-700 hover:bg-rose-100" : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"}">${r.is_active ? "Suspend" : "Activate"}</button></td>
                    </tr>`).join("")}
              </tbody>
            </table>
          </div>
        </div>`;
    }

    document.getElementById("adminTestAutoMatchForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = new FormData(e.target).get("text");
      try {
        const r = await request("/admin/test-auto-match", { method: "POST", body: { text } });
        toast(r.message, r.data?.matched ? "success" : "warning");
        if (r.data?.matched) selectTab(state.activeTab);
      } catch (err) { toast(err.message, "error"); }
    });
    el.querySelectorAll("[data-approve-sub]").forEach((btn) => btn.addEventListener("click", async () => {
      if (!confirm("Confirm that Bakong payment was received and activate this restaurant's plan?")) return;
      try { const r = await request(`/admin/subscriptions/${btn.getAttribute("data-approve-sub")}/approve`, { method: "PATCH" }); toast(r.message, "success"); selectTab(state.activeTab); }
      catch (err) { toast(err.message, "error"); }
    }));
    el.querySelectorAll("[data-reject-sub]").forEach((btn) => btn.addEventListener("click", async () => {
      const reason = prompt("Reason for rejection:", "Transfer not found in Bakong"); if (reason === null) return;
      try { const r = await request(`/admin/subscriptions/${btn.getAttribute("data-reject-sub")}/reject`, { method: "PATCH", body: { reason } }); toast(r.message, "info"); selectTab(state.activeTab); }
      catch (err) { toast(err.message, "error"); }
    }));
    el.querySelectorAll("[data-toggle-rest]").forEach((btn) => btn.addEventListener("click", async () => {
      try { const r = await request(`/admin/restaurants/${btn.getAttribute("data-toggle-rest")}/toggle`, { method: "PATCH" }); toast(r.message, "success"); selectTab(state.activeTab); }
      catch (err) { toast(err.message, "error"); }
    }));
  }


  // ==================== 1B. SUPER ADMIN PROMO CODES MANAGEMENT ====================
  async function renderAdminPromos(el) {
    const promos = (await request("/admin/promos")).data || [];

    el.innerHTML = `
      <form id="createPromoForm" class="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-extrabold text-base text-slate-900">Create New Promotion Code</h2>
            <p class="text-xs text-slate-500">All promo codes default to 1st month only and 14-day validity. Set 100% for instant free 1st-month activation.</p>
          </div>
        </div>
        <div class="grid sm:grid-cols-2 lg:grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input name="code" required placeholder="Code (e.g. LAUNCH50) *" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono uppercase font-bold" />
          <input name="discountPercent" type="number" step="0.01" min="1" max="100" required placeholder="Discount % (1-100) *" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <input name="validDays" type="number" min="1" max="365" value="14" required placeholder="Valid Days (14)" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <input name="maxUses" type="number" min="1" placeholder="Max Uses (blank = unlimited)" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <button type="submit" class="py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-xs">+ Create Promo Code</button>
        </div>
        <input name="description" placeholder="Short description (e.g. 99% off first month launch offer)" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
      </form>

      <div class="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
        <div class="p-5 border-b border-slate-100 flex items-center justify-between">
          <h2 class="font-extrabold text-base text-slate-900">Active & Historical Promo Codes (${promos.length})</h2>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-sm text-left">
            <thead class="bg-slate-50 text-xs uppercase text-slate-500 font-extrabold">
              <tr>
                <th class="px-5 py-3">Promo Code</th>
                <th class="px-5 py-3">Discount (1st Mo)</th>
                <th class="px-5 py-3">Redemptions</th>
                <th class="px-5 py-3">Expires</th>
                <th class="px-5 py-3">Status</th>
                <th class="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${promos.map((p) => {
                const statusBadge = p.isExpired
                  ? `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-700">Expired</span>`
                  : p.isActive
                  ? `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700">Active (${p.daysLeft}d left)</span>`
                  : `<span class="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-200 text-slate-600">Disabled</span>`;
                return `
                <tr>
                  <td class="px-5 py-3.5">
                    <div class="font-mono font-black text-slate-900">${escapeHtml(p.code)}</div>
                    <div class="text-xs text-slate-500">${escapeHtml(p.description)}</div>
                  </td>
                  <td class="px-5 py-3.5 font-black ${p.discountPercent >= 100 ? "text-emerald-600" : "text-orange-600"}">
                    ${p.discountPercent >= 100 ? "100% FREE" : `${p.discountPercent}% OFF`}
                  </td>
                  <td class="px-5 py-3.5 font-bold text-slate-700">${p.usedCount} / ${p.maxUses || "Unlimited"}</td>
                  <td class="px-5 py-3.5 text-xs text-slate-600">${new Date(p.expiresAt).toLocaleDateString()}</td>
                  <td class="px-5 py-3.5">${statusBadge}</td>
                  <td class="px-5 py-3.5 text-right space-x-1 whitespace-nowrap">
                    <button data-extend-promo="${p.id}" class="px-2.5 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-extrabold">+14 Days</button>
                    <button data-toggle-promo="${p.id}:${!p.isActive}" class="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold">${p.isActive ? "Disable" : "Enable"}</button>
                    <button data-del-promo="${p.id}" class="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold">Delete</button>
                  </td>
                </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>`;

    document.getElementById("createPromoForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await request("/admin/promos", { method: "POST", body: Object.fromEntries(new FormData(e.target).entries()) });
        toast(res.message, "success");
        selectTab("admin-promos");
      } catch (err) { toast(err.message, "error"); }
    });

    el.querySelectorAll("[data-extend-promo]").forEach((b) => b.addEventListener("click", async () => {
      try { const r = await request(`/admin/promos/${b.getAttribute("data-extend-promo")}`, { method: "PATCH", body: { extendDays: 14 } }); toast(r.message, "success"); selectTab("admin-promos"); }
      catch (err) { toast(err.message, "error"); }
    }));
    el.querySelectorAll("[data-toggle-promo]").forEach((b) => b.addEventListener("click", async () => {
      const [id, nextAct] = b.getAttribute("data-toggle-promo").split(":");
      try { const r = await request(`/admin/promos/${id}`, { method: "PATCH", body: { isActive: nextAct === "true" } }); toast(r.message, "success"); selectTab("admin-promos"); }
      catch (err) { toast(err.message, "error"); }
    }));
    el.querySelectorAll("[data-del-promo]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("Delete this promo code?")) return;
      try { const r = await request(`/admin/promos/${b.getAttribute("data-del-promo")}`, { method: "DELETE" }); toast(r.message, "info"); selectTab("admin-promos"); }
      catch (err) { toast(err.message, "error"); }
    }));
  }

  // ==================== 2. OWNER PROFIT & ANALYTICS ====================
  async function renderOwnerOverview(el) {
    const today = new Date().toISOString().slice(0, 10);
    const first = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
    const fromVal = el.dataset.from || first;
    const toVal = el.dataset.to || today;

    const [repRes, invRes, menuRes, tablesRes, staffRes] = await Promise.all([
      request(`/reports/profit-summary?from=${encodeURIComponent(fromVal)}&to=${encodeURIComponent(toVal)}`).catch((err) => ({ error: err.message, data: null })),
      request("/inventory").catch(() => ({ data: { lowStockCount: 0 } })),
      request("/menu").catch(() => ({ data: [] })),
      request("/tables").catch(() => ({ data: [] })),
      request("/staff").catch(() => ({ data: [] }))
    ]);

    const r = repRes?.data || {
      paidOrdersCount: 0, totalRevenue: 0, totalExpenses: 0, netProfit: 0, netProfitMarginPct: 0,
      expensesByCategory: { cogs: 0, labor: 0, rent: 0, utility: 0, supplies: 0, waste: 0 },
      revenueByMethod: { cash: 0, qr: 0, card: 0 }, dailyTrend: []
    };
    const lowStock = invRes?.data?.lowStockCount || 0;
    const menuItems = Array.isArray(menuRes?.data) ? menuRes.data : [];
    const tableItems = Array.isArray(tablesRes?.data) ? tablesRes.data : [];
    const staffItems = Array.isArray(staffRes?.data) ? staffRes.data : [];
    const rObj = state.me?.restaurant || {};

    const steps = [
      { done: Boolean(rObj.phone && rObj.opening_hours), label: t("step_profile"), tab: "owner-settings", icon: "settings" },
      { done: menuItems.length > 0, label: `${t("step_menu")} (${menuItems.length})`, tab: "owner-menu", icon: "utensils" },
      { done: tableItems.length > 0, label: `${t("step_tables")} (${tableItems.length})`, tab: "owner-tables", icon: "qr-code" },
      { done: Boolean((rObj.about_story && rObj.about_story.length > 40) || rObj.about_hero_image), label: t("step_about"), tab: "owner-about", icon: "book-open" },
      { done: staffItems.length > 1, label: `${t("step_staff")} (${staffItems.length})`, tab: "owner-staff", icon: "users" }
    ];
    const doneCount = steps.filter((s) => s.done).length;
    const pctDone = Math.round((doneCount / steps.length) * 100);

    const checklistHtml = (!state.checklistDismissed && doneCount < steps.length) ? `
      <div class="bg-white rounded-3xl border border-orange-200 p-4 sm:p-6 shadow-sm space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div class="flex items-center gap-2">
              <span class="px-2.5 py-0.5 rounded-full bg-orange-100 text-orange-700 text-xs font-black">${doneCount} / ${steps.length}</span>
              <h2 class="font-extrabold text-base text-slate-900">${escapeHtml(t("checklist_title"))}</h2>
            </div>
            <p class="text-xs text-slate-500 mt-1">${escapeHtml(t("checklist_sub"))}</p>
          </div>
          <button type="button" id="dismissChecklistBtn" class="self-start sm:self-auto text-xs font-bold text-slate-400 hover:text-slate-700">${escapeHtml(t("checklist_dismiss"))}</button>
        </div>
        <div class="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden"><div class="h-full bg-gradient-to-r from-orange-500 to-emerald-500 transition-all" style="width:${pctDone}%"></div></div>
        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
          ${steps.map((s, idx) => `
            <div class="rounded-2xl border ${s.done ? "border-emerald-200 bg-emerald-50/50" : "border-slate-200 bg-slate-50"} p-3.5 flex flex-col justify-between gap-2.5">
              <div class="flex items-start gap-2">
                <i data-lucide="${s.done ? "check-circle-2" : s.icon}" class="w-4 h-4 ${s.done ? "text-emerald-600" : "text-orange-500"} shrink-0 mt-0.5"></i>
                <div class="text-xs font-extrabold ${s.done ? "text-emerald-950 line-through opacity-75" : "text-slate-900"}">${idx + 1}. ${escapeHtml(s.label)}</div>
              </div>
              <button type="button" data-jump-tab="${s.tab}" class="w-full py-1.5 rounded-xl ${s.done ? "bg-white border border-emerald-200 text-emerald-700" : "bg-slate-900 hover:bg-orange-600 text-white"} text-[11px] font-extrabold transition">${escapeHtml(t("btn_go_step"))}</button>
            </div>`).join("")}
        </div>
      </div>` : "";

    el.innerHTML = `
      <div class="space-y-5">
        ${repRes?.error ? `<div class="bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl px-4 py-3 text-xs font-semibold flex flex-wrap items-center justify-between gap-2"><span>${escapeHtml(repRes.error)}</span><button type="button" data-jump-tab="owner-subscription" class="px-3 py-1.5 rounded-xl bg-amber-600 text-white font-extrabold">View Plan</button></div>` : ""}
        ${checklistHtml}

        <div class="bg-white rounded-3xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-sm">
          <div class="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-600">
            <span>Date Range:</span>
            <input id="repFrom" type="date" value="${escapeHtml(fromVal)}" class="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold" />
            <span>to</span>
            <input id="repTo" type="date" value="${escapeHtml(toVal)}" class="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold" />
            <button type="button" id="applyRepFilter" class="px-4 py-2 rounded-xl bg-slate-900 hover:bg-orange-600 text-white font-extrabold transition">Apply</button>
          </div>
          ${lowStock > 0
            ? `<button type="button" data-jump-tab="owner-inventory" class="self-start md:self-auto px-3.5 py-2 rounded-xl bg-rose-100 text-rose-700 text-xs font-extrabold inline-flex items-center gap-1.5"><i data-lucide="alert-triangle" class="w-4 h-4"></i><span>${lowStock} Low-Stock Alert(s)</span></button>`
            : `<span class="self-start md:self-auto px-3.5 py-2 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-bold inline-flex items-center gap-1.5"><i data-lucide="check-circle-2" class="w-4 h-4"></i><span>Inventory Healthy</span></span>`}
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm"><div class="text-xs font-bold text-slate-500">${escapeHtml(t("kpi_revenue"))} (${r.paidOrdersCount || 0} orders)</div><div class="text-2xl sm:text-3xl font-black text-emerald-600 mt-1">${money(r.totalRevenue || 0)}</div><div class="text-xs font-semibold text-slate-400 mt-1">${khr(Math.round((r.totalRevenue || 0) * 4100))}</div></div>
          <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm"><div class="text-xs font-bold text-slate-500">${escapeHtml(t("kpi_expenses"))}</div><div class="text-2xl sm:text-3xl font-black text-rose-600 mt-1">${money(r.totalExpenses || 0)}</div><div class="text-xs font-semibold text-slate-400 mt-1">${khr(Math.round((r.totalExpenses || 0) * 4100))}</div></div>
          <div class="bg-white rounded-3xl p-5 border ${(r.netProfit || 0) >= 0 ? "border-emerald-200" : "border-rose-200"} shadow-sm"><div class="text-xs font-bold text-slate-500">${escapeHtml(t("kpi_profit"))}</div><div class="text-2xl sm:text-3xl font-black ${(r.netProfit || 0) >= 0 ? "text-slate-900" : "text-rose-600"} mt-1">${money(r.netProfit || 0)}</div><div class="text-xs font-semibold text-slate-400 mt-1">${khr(Math.round((r.netProfit || 0) * 4100))}</div></div>
          <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm"><div class="text-xs font-bold text-slate-500">${escapeHtml(t("kpi_margin"))}</div><div class="text-2xl sm:text-3xl font-black text-orange-600 mt-1">${r.netProfitMarginPct || 0}%</div><div class="text-xs font-semibold text-slate-400 mt-1">${menuItems.length} dishes • ${tableItems.length} tables</div></div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div class="lg:col-span-2 bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-sm"><h3 class="font-extrabold text-sm text-slate-900 mb-4">Daily Revenue vs Operating Expenses</h3><div class="relative w-full h-64 sm:h-72"><canvas id="trendChart"></canvas></div></div>
          <div class="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-sm"><h3 class="font-extrabold text-sm text-slate-900 mb-4">Expenses by Category</h3><div class="relative w-full h-64 sm:h-72 flex items-center justify-center"><canvas id="expensePieChart"></canvas></div></div>
        </div>

        <div class="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-sm">
          <h3 class="font-extrabold text-sm text-slate-900 mb-3">Revenue by Payment Method</h3>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div class="p-4 rounded-2xl bg-emerald-50 border border-emerald-100"><div class="text-xs font-bold text-emerald-700">Cash</div><div class="text-2xl font-black text-emerald-900 mt-1">${money(r.revenueByMethod?.cash || 0)}</div></div>
            <div class="p-4 rounded-2xl bg-orange-50 border border-orange-100"><div class="text-xs font-bold text-orange-700">Bakong KHQR</div><div class="text-2xl font-black text-orange-900 mt-1">${money(r.revenueByMethod?.qr || 0)}</div></div>
            <div class="p-4 rounded-2xl bg-sky-50 border border-sky-100"><div class="text-xs font-bold text-sky-700">Card</div><div class="text-2xl font-black text-sky-900 mt-1">${money(r.revenueByMethod?.card || 0)}</div></div>
          </div>
        </div>
      </div>`;

    document.getElementById("applyRepFilter")?.addEventListener("click", () => {
      el.dataset.from = document.getElementById("repFrom").value;
      el.dataset.to = document.getElementById("repTo").value;
      selectTab("owner-overview");
    });
    document.getElementById("dismissChecklistBtn")?.addEventListener("click", () => {
      state.checklistDismissed = true;
      localStorage.setItem("kamong_checklist_dismissed", "1");
      selectTab("owner-overview");
    });
    el.querySelectorAll("[data-jump-tab]").forEach((b) => b.addEventListener("click", () => selectTab(b.getAttribute("data-jump-tab"))));

    if (window.Chart) {
      const trend = Array.isArray(r.dailyTrend) ? r.dailyTrend : [];
      const labels = trend.length ? trend.map((d) => d.day) : [today];
      state.charts.push(new Chart(document.getElementById("trendChart"), {
        type: "bar",
        data: { labels, datasets: [
          { label: "Revenue ($)", data: trend.length ? trend.map((d) => d.revenue) : [0], backgroundColor: "#10b981", borderRadius: 8 },
          { label: "Expenses ($)", data: trend.length ? trend.map((d) => d.expenses) : [0], backgroundColor: "#f43f5e", borderRadius: 8 }
        ] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" } } }
      }));
      const catEntries = Object.entries(r.expensesByCategory || {}).filter(([, v]) => Number(v) > 0);
      state.charts.push(new Chart(document.getElementById("expensePieChart"), {
        type: "doughnut",
        data: { labels: catEntries.length ? catEntries.map(([k]) => k.toUpperCase()) : ["No Expenses"], datasets: [{ data: catEntries.length ? catEntries.map(([, v]) => v) : [1], backgroundColor: ["#f97316", "#0ea5e9", "#8b5cf6", "#f59e0b", "#10b981", "#f43f5e"] }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" } } }
      }));
    }
  }

  // ==================== 3. KITCHEN QUEUE (KDS) ====================
  async function renderKitchenQueue(el, silent = false) {
    const orders = (await request("/orders?status=pending,cooking,ready")).data || [];
    const pending = orders.filter((o) => o.status === "pending"), cooking = orders.filter((o) => o.status === "cooking"), ready = orders.filter((o) => o.status === "ready");
    const badgeColors = { pending: "bg-amber-100 text-amber-800 border-amber-300", cooking: "bg-orange-100 text-orange-800 border-orange-300", ready: "bg-emerald-100 text-emerald-800 border-emerald-300" };

    el.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-3 bg-slate-900 text-white rounded-3xl p-4">
        <div class="flex items-center gap-3"><span class="w-3 h-3 rounded-full bg-emerald-400 animate-ping"></span><span class="font-extrabold text-sm">${escapeHtml(t("kds_header"))}</span></div>
        <div class="flex gap-2 text-xs font-black"><span class="px-3 py-1 rounded-full bg-amber-500/20 text-amber-300">Pending: ${pending.length}</span><span class="px-3 py-1 rounded-full bg-orange-500/20 text-orange-300">Cooking: ${cooking.length}</span><span class="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300">Ready: ${ready.length}</span></div>
      </div>
      ${orders.length === 0
        ? `<div class="bg-white rounded-3xl border border-slate-200 p-14 text-center space-y-2"><div class="w-12 h-12 mx-auto rounded-2xl bg-slate-100 text-slate-600 flex items-center justify-center"><i data-lucide="chef-hat" class="w-6 h-6"></i></div><div class="font-extrabold text-slate-800">${escapeHtml(t("kds_empty"))}</div><div class="text-xs text-slate-500">New Dine-In QR, Pickup, and Delivery orders will appear here automatically.</div></div>`
        : `<div class="grid md:grid-cols-2 xl:grid-cols-3 gap-5">${orders.map((o) => `
          <div class="bg-white rounded-3xl border-2 ${o.status === "pending" ? "border-amber-300" : o.status === "cooking" ? "border-orange-400" : "border-emerald-300"} p-5 shadow-sm flex flex-col justify-between gap-4">
            <div class="space-y-3">
              <div class="flex items-start justify-between gap-2">
                <div><div class="font-mono font-black text-base text-slate-900">${escapeHtml(o.orderNumber)}</div>${renderOrderFulfillmentHtml(o)}</div>
                <div class="text-right"><span class="px-2.5 py-1 rounded-full text-[11px] font-black uppercase border ${badgeColors[o.status]}">${escapeHtml(o.status)}</span><div class="text-[11px] text-slate-400 font-semibold mt-1">${formatTimeAgo(o.createdAt)}</div></div>
              </div>
              <div class="divide-y divide-slate-100 border-t border-b border-slate-100 py-2 space-y-2">
                ${(o.items || []).map((it) => `<div class="pt-1.5 first:pt-0"><div class="text-sm font-extrabold text-slate-900"><span class="inline-block px-2 py-0.5 rounded-lg bg-slate-900 text-white text-xs mr-1.5">${it.quantity}x</span>${escapeHtml(it.name)}</div>${it.notes ? `<div class="mt-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold">Note: ${escapeHtml(it.notes)}</div>` : ""}</div>`).join("")}
              </div>
            </div>
            <div class="flex gap-2">
              ${o.status === "pending" ? `<button data-kds-status="${o.id}:cooking" class="flex-1 py-3 rounded-2xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-xs inline-flex items-center justify-center gap-1.5 btn-3d"><i data-lucide="flame" class="w-4 h-4"></i><span>${escapeHtml(t("kds_start_cooking"))}</span></button>` : ""}
              ${o.status === "cooking" ? `<button data-kds-status="${o.id}:ready" class="flex-1 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs inline-flex items-center justify-center gap-1.5 shadow-md"><i data-lucide="check-circle-2" class="w-4 h-4"></i><span>${escapeHtml(t("kds_mark_ready"))}</span></button>` : ""}
              ${o.status === "ready" ? `<div class="w-full py-2.5 rounded-2xl bg-emerald-50 text-emerald-700 text-center text-xs font-extrabold">${escapeHtml(t("kds_waiting"))}</div>` : ""}
            </div>
          </div>`).join("")}</div>`}`;

    el.querySelectorAll("[data-kds-status]").forEach((btn) => btn.addEventListener("click", async () => {
      const [id, status] = btn.getAttribute("data-kds-status").split(":");
      try { await request(`/orders/${id}/status`, { method: "PATCH", body: { status } }); toast(`Ticket moved to ${status.toUpperCase()}`, "success"); renderKitchenQueue(el); } catch (err) { toast(err.message, "error"); }
    }));
    if (!silent) refreshIcons();
  }

  // ==================== 4. CASHIER POS & LIVE TABLES ====================
  async function renderCashierPos(el) {
    const [tablesRes, ordersRes, menuRes] = await Promise.all([request("/tables"), request("/orders?status=pending,cooking,ready,served"), request("/menu?availableOnly=true")]);
    const tables = tablesRes.data || [], orders = ordersRes.data || [];
    state.menuCache = menuRes.data || [];

    el.innerHTML = `
      <div class="space-y-3">
        <h2 class="font-extrabold text-base text-slate-900">${escapeHtml(t("pos_floor_plan"))}</h2>
        <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
          ${tables.map((tb) => {
            const occ = tb.status !== "available";
            return `<div class="rounded-2xl p-4 border-2 ${occ ? "bg-orange-50 border-orange-400" : "bg-emerald-50 border-emerald-300"} space-y-2">
              <div class="flex items-center justify-between"><span class="font-black text-lg text-slate-900">${escapeHtml(tb.tableNumber)}</span><span class="text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${occ ? "bg-orange-500 text-white" : "bg-emerald-600 text-white"}">${escapeHtml(tb.status)}</span></div>
              <div class="text-xs font-semibold text-slate-600">${tb.seats} seats • ${tb.openOrders || 0} open</div>
              ${occ && (tb.openOrders || 0) === 0 ? `<button data-free-table="${tb.id}" class="w-full py-1.5 rounded-xl bg-white border border-slate-200 text-[11px] font-extrabold hover:bg-slate-100">Release Table</button>` : ""}
            </div>`;
          }).join("")}
        </div>
      </div>
      <div class="space-y-3">
        <h2 class="font-extrabold text-base text-slate-900">${escapeHtml(t("pos_active_orders"))} (${orders.length})</h2>
        ${orders.length === 0 ? `<div class="bg-white rounded-3xl border border-slate-200 p-10 text-center text-sm text-slate-500">No open unpaid orders right now.</div>` : `<div class="grid lg:grid-cols-2 gap-5">${orders.map((o) => `
          <div class="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div class="flex items-start justify-between gap-2">
              <div><div class="font-mono font-black text-base text-slate-900">${escapeHtml(o.orderNumber)}</div>${renderOrderFulfillmentHtml(o)}<div class="text-[11px] font-semibold text-slate-400 mt-0.5">${formatTimeAgo(o.createdAt)}</div></div>
              <span class="px-3 py-1 rounded-full text-xs font-black uppercase bg-slate-100 text-slate-800">${escapeHtml(o.status)}</span>
            </div>
            <div class="bg-slate-50 rounded-2xl p-3 space-y-1.5 text-xs">
              ${(o.items || []).map((it) => `<div class="flex items-center justify-between gap-2"><span><strong>${it.quantity}x</strong> ${escapeHtml(it.name)} ${it.notes ? `<em class="text-slate-400">(${escapeHtml(it.notes)})</em>` : ""}</span><div class="flex items-center gap-2"><span class="font-bold">${money(it.lineTotal)}</span>${["pending", "cooking"].includes(o.status) ? `<button data-remove-item="${o.id}:${it.id}" class="text-rose-500 hover:text-rose-700 font-black">x</button>` : ""}</div></div>`).join("")}
              <div class="border-t border-slate-200 pt-2 flex justify-between font-black text-sm text-slate-900"><span>Subtotal</span><span class="text-orange-600">${money(o.totalAmount)}</span></div>
            </div>
            ${state.menuCache.length ? `<div class="flex gap-2"><select data-append-select="${o.id}" class="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white">${state.menuCache.map((m) => `<option value="${m.id}">${escapeHtml(m.name)} (${money(m.price)})</option>`).join("")}</select><button data-append-btn="${o.id}" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-extrabold">+ Add Dish</button></div>` : ""}
            <div class="flex flex-wrap gap-2 pt-1">
              ${o.status === "ready" ? `<button data-pos-serve="${o.id}" class="px-3.5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold">${escapeHtml(t("pos_mark_served"))}</button>` : ""}
              ${["pending", "cooking"].includes(o.status) ? `<button data-pos-cancel="${o.id}" class="px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-extrabold">${escapeHtml(t("pos_cancel"))}</button>` : ""}
              <button data-pos-pay="${o.id}" class="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-sm"><i data-lucide="credit-card" class="w-4 h-4"></i><span>${escapeHtml(t("pos_pay_settle"))} (${money(o.totalAmount)})</span></button>
            </div>
          </div>`).join("")}</div>`}
      </div>`;

    el.querySelectorAll("[data-free-table]").forEach((b) => b.addEventListener("click", async () => { try { await request(`/tables/${b.getAttribute("data-free-table")}`, { method: "PATCH", body: { status: "available" } }); toast("Table released", "success"); selectTab("cashier-pos"); } catch (e) { toast(e.message, "error"); } }));
    el.querySelectorAll("[data-append-btn]").forEach((b) => b.addEventListener("click", async () => { const oid = b.getAttribute("data-append-btn"), sel = el.querySelector(`[data-append-select="${oid}"]`); try { await request(`/orders/${oid}/items`, { method: "POST", body: { items: [{ menuItemId: sel.value, quantity: 1 }] } }); toast("Item added", "success"); selectTab("cashier-pos"); } catch (e) { toast(e.message, "error"); } }));
    el.querySelectorAll("[data-remove-item]").forEach((b) => b.addEventListener("click", async () => { const [oid, itemId] = b.getAttribute("data-remove-item").split(":"); try { await request(`/orders/${oid}/items/${itemId}`, { method: "DELETE" }); toast("Item removed", "info"); selectTab("cashier-pos"); } catch (e) { toast(e.message, "error"); } }));
    el.querySelectorAll("[data-pos-serve]").forEach((b) => b.addEventListener("click", async () => { try { await request(`/orders/${b.getAttribute("data-pos-serve")}/status`, { method: "PATCH", body: { status: "served" } }); toast("Marked served", "success"); selectTab("cashier-pos"); } catch (e) { toast(e.message, "error"); } }));
    el.querySelectorAll("[data-pos-cancel]").forEach((b) => b.addEventListener("click", async () => { if (!confirm("Cancel this unpaid order?")) return; try { await request(`/orders/${b.getAttribute("data-pos-cancel")}/status`, { method: "PATCH", body: { status: "cancelled" } }); toast("Order cancelled", "warning"); selectTab("cashier-pos"); } catch (e) { toast(e.message, "error"); } }));
    el.querySelectorAll("[data-pos-pay]").forEach((b) => b.addEventListener("click", () => { const order = orders.find((o) => o.id === b.getAttribute("data-pos-pay")); if (order) openPosCheckoutModal(order); }));
  }

  function openPosCheckoutModal(order) {
    const modal = document.getElementById("posCheckoutModal"), body = document.getElementById("posModalBody");
    let chosenCurrency = (state.me.restaurant?.khqr_currency || "KHR").toUpperCase();
    let currentKhqrString = "", debounceTimer = null;

    body.innerHTML = `
      <div class="bg-slate-50 rounded-2xl p-4 text-xs space-y-1"><div class="font-mono font-black text-sm text-slate-900">${escapeHtml(order.orderNumber)}</div><div class="text-slate-500">${order.orderType === "dine_in" ? `Table ${escapeHtml(order.tableNumber)}` : "Takeaway"} • Subtotal: <strong>${money(order.subtotal)}</strong></div></div>
      <form id="settlePaymentForm" class="space-y-3">
        <div><label class="block text-xs font-bold text-slate-600 mb-1">Payment Method</label><select name="method" id="payMethodSelect" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold"><option value="qr">Bakong KHQR</option><option value="cash">Cash</option><option value="card">Card</option></select></div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="block text-xs font-bold text-slate-600 mb-1">Discount ($)</label><input name="discountAmount" id="payDiscountInput" type="number" step="0.01" min="0" value="0" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
          <div><label class="block text-xs font-bold text-slate-600 mb-1">Amount Received ($)</label><input name="amountPaid" id="payAmountInput" type="number" step="0.01" min="0" value="${order.subtotal.toFixed(2)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold" /></div>
        </div>
        <div id="posKhqrCard" class="rounded-3xl border border-slate-200 overflow-hidden text-center shadow-sm">
          <div class="khqr-red text-white py-2 px-4 flex items-center justify-between"><span class="font-black text-xs tracking-widest">KHQR • BAKONG</span><div class="inline-flex rounded-lg bg-black/20 p-0.5 text-[11px] font-extrabold"><button type="button" data-pos-curr="KHR" class="pos-curr-btn px-2 py-0.5 rounded ${chosenCurrency === "KHR" ? "bg-white text-rose-600" : "text-white"}">KHR</button><button type="button" data-pos-curr="USD" class="pos-curr-btn px-2 py-0.5 rounded ${chosenCurrency === "USD" ? "bg-white text-rose-600" : "text-white"}">USD</button></div></div>
          <div class="p-3.5 bg-white space-y-2"><div class="text-xs font-bold text-slate-500" id="posKhqrMerchant">Generating KHQR...</div><div class="text-xl font-black text-slate-900" id="posKhqrAmt">${money(order.subtotal)}</div><div id="posKhqrImgBox" class="w-44 h-44 mx-auto rounded-2xl border border-slate-200 p-2 bg-white flex items-center justify-center"><span class="text-xs text-slate-400 font-bold">Loading QR...</span></div><div class="text-[11px] font-mono text-slate-500" id="posKhqrAccountId"></div></div>
        </div>
        <div class="p-3 rounded-xl bg-emerald-50 flex justify-between items-center text-sm font-black text-emerald-900"><span>Final Payable (USD)</span><span id="finalPayableLabel">${money(order.subtotal)}</span></div>
        <button type="submit" class="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm">Confirm Payment Received & Release Table</button>
      </form>`;

    const methodSel = document.getElementById("payMethodSelect"), discInput = document.getElementById("payDiscountInput"), amtInput = document.getElementById("payAmountInput"), finalLbl = document.getElementById("finalPayableLabel"), khqrCard = document.getElementById("posKhqrCard");

    async function refreshOrderKhqr() {
      if (methodSel.value !== "qr") return;
      const imgBox = document.getElementById("posKhqrImgBox");
      try {
        const res = await request("/qr/khqr/order", { method: "POST", body: { orderId: order.id, discountAmount: Number(discInput.value || 0), currency: chosenCurrency } });
        const k = res.data; currentKhqrString = k.qrString;
        document.getElementById("posKhqrMerchant").textContent = `${k.merchantName} (${k.merchantCity})`;
        document.getElementById("posKhqrAmt").textContent = formatKhqrAmount(k.amount, k.currency);
        document.getElementById("posKhqrAccountId").textContent = k.bankAccountNumber ? `${k.acquiringBank || "Bank"} • Acc: ${k.bankAccountNumber}` : `Bakong ID: ${k.bakongAccountId}`;
        imgBox.innerHTML = `<img src="${k.qrDataUrl}" alt="Bakong KHQR" class="w-full h-full object-contain rounded-lg" />`;
      } catch (err) { imgBox.innerHTML = `<span class="text-xs text-rose-600 font-bold">${escapeHtml(err.message)}</span>`; }
    }

    methodSel.addEventListener("change", () => { const isQr = methodSel.value === "qr"; khqrCard.classList.toggle("hidden", !isQr); if (isQr) refreshOrderKhqr(); });
    discInput.addEventListener("input", () => { const f = Math.max(0, order.subtotal - Number(discInput.value || 0)); finalLbl.textContent = money(f); amtInput.value = f.toFixed(2); if (methodSel.value === "qr") { clearTimeout(debounceTimer); debounceTimer = setTimeout(refreshOrderKhqr, 300); } });
    body.querySelectorAll(".pos-curr-btn").forEach((b) => b.addEventListener("click", () => { chosenCurrency = b.getAttribute("data-pos-curr"); body.querySelectorAll(".pos-curr-btn").forEach((btn) => { btn.className = btn === b ? "pos-curr-btn px-2 py-0.5 rounded bg-white text-rose-600" : "pos-curr-btn px-2 py-0.5 rounded text-white"; }); refreshOrderKhqr(); }));

    document.getElementById("settlePaymentForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await request("/payments", { method: "POST", body: { orderId: order.id, method: fd.get("method"), discountAmount: Number(fd.get("discountAmount") || 0), amountPaid: Number(fd.get("amountPaid") || 0) } });
        modal.classList.add("hidden"); modal.classList.remove("flex");
        toast("Payment settled", "success"); openReceiptModal(order, res.data); selectTab("cashier-pos");
      } catch (err) { toast(err.message, "error"); }
    });
    modal.classList.remove("hidden"); modal.classList.add("flex"); refreshOrderKhqr();
  }

  async function openReceiptModal(order, payment) {
    const area = document.getElementById("receiptPrintArea");
    let orderQrImg = "";
    try { orderQrImg = (await request(`/qr/order/${encodeURIComponent(order.orderNumber)}?baseUrl=${encodeURIComponent(getOrigin())}`, { skipAuth: true })).data?.qrDataUrl || ""; } catch (_e) {}
    area.innerHTML = `
      <div class="text-center border-b border-dashed border-slate-300 pb-3"><div class="text-base font-black">${escapeHtml(state.me.restaurant?.name || "Kamong")}</div><div class="text-[11px] text-slate-500">OFFICIAL RECEIPT</div><div class="mt-1">${escapeHtml(order.orderNumber)}</div><div>${new Date(payment.paidAt).toLocaleString()}</div></div>
      <div class="border-b border-dashed border-slate-300 py-3 space-y-1">${(order.items || []).map((i) => `<div class="flex justify-between"><span>${i.quantity}x ${escapeHtml(i.name)}</span><span>${money(i.lineTotal)}</span></div>`).join("")}</div>
      <div class="space-y-1 pt-2"><div class="flex justify-between"><span>Subtotal</span><span>${money(order.subtotal)}</span></div><div class="flex justify-between"><span>Discount</span><span>-${money(payment.discountAmount)}</span></div><div class="flex justify-between font-black text-sm pt-1"><span>TOTAL PAID (${payment.method.toUpperCase()})</span><span>${money(payment.amountPaid)}</span></div></div>
      ${orderQrImg ? `<div class="pt-3 border-t border-dashed border-slate-300 text-center space-y-1"><img src="${orderQrImg}" class="w-28 h-28 mx-auto rounded-lg" /><div class="text-[10px] text-slate-500">Scan to view digital order record</div></div>` : ""}
      <div class="text-center text-[11px] text-slate-400 pt-2">Thank you for dining with us.</div>`;
    const m = document.getElementById("receiptModal"); m.classList.remove("hidden"); m.classList.add("flex");
  }

  // ==================== 5. SALES HISTORY ====================
  async function renderSalesHistory(el) {
    const { totalRevenue, byMethod, payments } = (await request("/payments")).data;
    el.innerHTML = `
      <div class="grid sm:grid-cols-4 gap-4">
        <div class="bg-white rounded-3xl p-5 border border-slate-200"><div class="text-xs font-bold text-slate-500">Total Collected</div><div class="text-2xl font-black text-slate-900">${money(totalRevenue)}</div></div>
        <div class="bg-white rounded-3xl p-5 border border-slate-200"><div class="text-xs font-bold text-emerald-600">Cash</div><div class="text-2xl font-black">${money(byMethod.cash)}</div></div>
        <div class="bg-white rounded-3xl p-5 border border-slate-200"><div class="text-xs font-bold text-orange-600">Bakong KHQR</div><div class="text-2xl font-black">${money(byMethod.qr)}</div></div>
        <div class="bg-white rounded-3xl p-5 border border-slate-200"><div class="text-xs font-bold text-sky-600">Card</div><div class="text-2xl font-black">${money(byMethod.card)}</div></div>
      </div>
      <div class="bg-white rounded-3xl border border-slate-200 overflow-hidden"><table class="w-full text-sm text-left"><thead class="bg-slate-50 text-xs uppercase text-slate-500 font-extrabold"><tr><th class="px-5 py-3">Order #</th><th class="px-5 py-3">Type / Table</th><th class="px-5 py-3">Method</th><th class="px-5 py-3">Cashier</th><th class="px-5 py-3">Paid At</th><th class="px-5 py-3 text-right">Amount</th></tr></thead><tbody class="divide-y divide-slate-100">${payments.map((p) => `<tr><td class="px-5 py-3 font-mono font-bold">${escapeHtml(p.orderNumber)}</td><td class="px-5 py-3 text-xs font-semibold">${p.tableNumber ? `Table ${escapeHtml(p.tableNumber)}` : escapeHtml(p.orderType)}</td><td class="px-5 py-3 uppercase text-xs font-black">${escapeHtml(p.method)}</td><td class="px-5 py-3 text-xs">${escapeHtml(p.cashierName)}</td><td class="px-5 py-3 text-xs text-slate-500">${new Date(p.paidAt).toLocaleString()}</td><td class="px-5 py-3 text-right font-black text-emerald-600">${money(p.amountPaid)}</td></tr>`).join("")}</tbody></table></div>`;
  }

  // ==================== 6. OWNER MENU CRUD WITH REAL FOOD PHOTO UPLOADS ====================
  async function renderOwnerMenu(el) {
    const items = (await request("/menu")).data || [];
    let uploadedPhotoUrl = "";
    const selectedIds = new Set();
    let searchTerm = "";
    let filterCat = "all";
    let filterStatus = "all";

    el.innerHTML = `
      <div class="space-y-5">
        <form id="createMenuForm" class="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
          <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 class="font-extrabold text-base text-slate-900">Add New Food / Drink Item</h2>
              <p class="text-xs text-slate-500 mt-0.5">Add dishes below or bulk import from Excel (.xlsx / .csv).</p>
            </div>
            ${renderExcelToolbar("menu", "owner-menu")}
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div><label class="block text-xs font-bold text-slate-600 mb-1">Dish Name (EN) *</label><input name="name" required placeholder="e.g. Beef Lok Lak" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
            <div><label class="block text-xs font-bold text-slate-600 mb-1">Dish Name (Khmer)</label><input name="nameKm" placeholder="ឡុកឡាក់សាច់គោ" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
            <div><label class="block text-xs font-bold text-slate-600 mb-1">Category</label><select name="category" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-bold"><option value="mains">Mains</option><option value="drinks">Drinks</option><option value="sides">Sides</option><option value="desserts">Desserts</option></select></div>
            <div><label class="block text-xs font-bold text-slate-600 mb-1">Selling Price ($) *</label><input name="price" type="number" step="0.01" min="0" required placeholder="4.50" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
            <div><label class="block text-xs font-bold text-slate-600 mb-1">Unit Cost ($)</label><input name="unitCost" type="number" step="0.01" min="0" value="0" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label class="block text-xs font-bold text-slate-600 mb-1">Description (English)</label><input name="description" placeholder="Short description..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
            <div><label class="block text-xs font-bold text-slate-600 mb-1">Description (Khmer)</label><input name="descriptionKm" placeholder="ពិពណ៌នាមុខម្ហូបជាភាសាខ្មែរ..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
          </div>
          <div class="grid grid-cols-1 lg:grid-cols-3 gap-3 items-center">
            <div class="lg:col-span-2 flex flex-wrap items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-dashed border-slate-300">
              <img id="newMenuPhotoPreview" src="" class="hidden w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0" />
              <div class="flex flex-wrap items-center gap-2 flex-1">
                <label class="cursor-pointer inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-orange-600 text-white text-xs font-extrabold transition">
                  <i data-lucide="upload" class="w-3.5 h-3.5"></i><span>${escapeHtml(t("btn_upload_photo"))}</span>
                  <input type="file" id="newMenuPhotoFile" accept="image/jpeg,image/png,image/webp" class="hidden" />
                </label>
                <span id="newMenuPhotoStatus" class="text-xs text-slate-500">JPG, PNG, WEBP up to 5MB</span>
              </div>
            </div>
            <input name="imageUrl" id="newMenuImageUrl" placeholder="Or paste image URL (https://...)" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs" />
          </div>
          <button type="submit" class="px-6 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-xs inline-flex items-center gap-1.5 shadow-sm transition"><i data-lucide="plus" class="w-4 h-4"></i><span>${escapeHtml(t("btn_create_item"))}</span></button>
        </form>

        <!-- Filter & Bulk Select Toolbar -->
        <div class="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2 flex-1">
            <div class="relative flex-1 min-w-[180px] max-w-xs">
              <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"></i>
              <input id="menuFilterSearch" type="text" placeholder="Search dish (EN / Khmer)..." class="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold focus:bg-white" />
            </div>
            <select id="menuFilterCategory" class="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700">
              <option value="all">All Categories</option>
              <option value="mains">Mains</option>
              <option value="drinks">Drinks</option>
              <option value="sides">Sides</option>
              <option value="desserts">Desserts</option>
            </select>
            <select id="menuFilterStatus" class="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700">
              <option value="all">All Status</option>
              <option value="available">Available</option>
              <option value="sold_out">Sold Out</option>
            </select>
            <span id="menuFilterCount" class="text-xs font-bold text-slate-500 px-1"></span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" id="menuClearSelectionBtn" class="hidden px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition">Clear</button>
            <button type="button" id="menuBulkDeleteBtn" disabled class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              <span id="menuBulkDeleteLabel">Delete Selected (0)</span>
            </button>
          </div>
        </div>

        <div class="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
          <div class="overflow-x-auto">
            <table class="w-full min-w-[740px] text-sm text-left">
              <thead class="bg-slate-50 text-xs uppercase text-slate-500 font-extrabold">
                <tr>
                  <th class="px-4 py-3.5 w-10"><input type="checkbox" id="menuSelectAll" aria-label="Select all visible menu items" class="w-4 h-4 rounded accent-orange-500 cursor-pointer" /></th>
                  <th class="px-4 py-3.5">Photo & Dish</th>
                  <th class="px-4 py-3.5">Category</th>
                  <th class="px-4 py-3.5">Price</th>
                  <th class="px-4 py-3.5">Unit Cost</th>
                  <th class="px-4 py-3.5">Status</th>
                  <th class="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody id="menuTableBody" class="divide-y divide-slate-100"></tbody>
            </table>
          </div>
        </div>
      </div>`;

    function getFilteredMenu() {
      const q = searchTerm.trim().toLowerCase();
      return items.filter((m) => {
        if (filterCat !== "all" && String(m.category).toLowerCase() !== filterCat) return false;
        if (filterStatus === "available" && !m.isAvailable) return false;
        if (filterStatus === "sold_out" && m.isAvailable) return false;
        if (q) {
          const hay = `${m.name || ""} ${m.nameKm || ""} ${m.description || ""} ${m.category || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }

    function syncMenuBulkBar(filtered) {
      const count = selectedIds.size;
      const delBtn = document.getElementById("menuBulkDeleteBtn");
      const delLbl = document.getElementById("menuBulkDeleteLabel");
      const clrBtn = document.getElementById("menuClearSelectionBtn");
      const selAll = document.getElementById("menuSelectAll");
      const cntEl = document.getElementById("menuFilterCount");
      if (cntEl) cntEl.textContent = `Showing ${filtered.length} of ${items.length}`;
      if (delBtn) delBtn.disabled = count === 0;
      if (delLbl) delLbl.textContent = `Delete Selected (${count})`;
      if (clrBtn) clrBtn.classList.toggle("hidden", count === 0);
      if (selAll) {
        const allVisSelected = filtered.length > 0 && filtered.every((m) => selectedIds.has(String(m.id)));
        const someVisSelected = filtered.some((m) => selectedIds.has(String(m.id)));
        selAll.checked = allVisSelected;
        selAll.indeterminate = someVisSelected && !allVisSelected;
      }
    }

    function renderMenuRows() {
      const tbody = document.getElementById("menuTableBody");
      if (!tbody) return;
      const filtered = getFilteredMenu();
      tbody.innerHTML = filtered.length === 0
        ? `<tr><td colspan="7" class="px-5 py-10 text-center text-slate-400 font-semibold">${items.length === 0 ? "No menu items yet. Add your first dish above." : "No dishes match your current filter."}</td></tr>`
        : filtered.map((m) => {
            const isSel = selectedIds.has(String(m.id));
            return `
              <tr class="${isSel ? "bg-orange-50/60" : "hover:bg-slate-50/70"} transition">
                <td class="px-4 py-3.5"><input type="checkbox" data-sel-menu="${escapeHtml(m.id)}" ${isSel ? "checked" : ""} class="w-4 h-4 rounded accent-orange-500 cursor-pointer" /></td>
                <td class="px-4 py-3.5">
                  <div class="flex items-center gap-3">
                    <img src="${escapeHtml(m.imageUrl || "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=160&q=60")}" class="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0" />
                    <div><div class="font-extrabold text-slate-900">${escapeHtml(m.name)}</div><div class="text-xs text-slate-500">${escapeHtml(m.nameKm || "")}</div></div>
                  </div>
                </td>
                <td class="px-4 py-3.5 uppercase text-xs font-bold text-slate-500">${escapeHtml(m.category)}</td>
                <td class="px-4 py-3.5 font-black text-orange-600">${money(m.price)}</td>
                <td class="px-4 py-3.5 text-slate-500">${money(m.unitCost)}</td>
                <td class="px-4 py-3.5"><span class="px-2.5 py-1 rounded-full text-xs font-bold ${m.isAvailable ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}">${m.isAvailable ? "Available" : "Sold Out"}</span></td>
                <td class="px-5 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                  <button type="button" data-edit-menu="${escapeHtml(m.id)}" class="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-bold transition">Edit</button>
                  <button type="button" data-toggle-menu="${escapeHtml(m.id)}:${!m.isAvailable}" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition">${m.isAvailable ? "Sold Out" : "Available"}</button>
                  <button type="button" data-del-menu="${escapeHtml(m.id)}" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold transition">Delete</button>
                </td>
              </tr>`;
          }).join("");

      tbody.querySelectorAll("[data-sel-menu]").forEach((cb) => cb.addEventListener("change", () => {
        const id = String(cb.getAttribute("data-sel-menu"));
        if (cb.checked) selectedIds.add(id); else selectedIds.delete(id);
        renderMenuRows();
      }));
      tbody.querySelectorAll("[data-edit-menu]").forEach((btn) => btn.addEventListener("click", () => {
        const item = items.find((i) => String(i.id) === String(btn.getAttribute("data-edit-menu")));
        if (item) openEditMenuModal(item);
      }));
      tbody.querySelectorAll("[data-toggle-menu]").forEach((btn) => btn.addEventListener("click", async () => {
        const [id, nextAvail] = btn.getAttribute("data-toggle-menu").split(":");
        try { await request(`/menu/${id}`, { method: "PATCH", body: { isAvailable: nextAvail === "true" } }); toast("Availability updated", "success"); selectTab("owner-menu"); }
        catch (err) { toast(err.message, "error"); }
      }));
      tbody.querySelectorAll("[data-del-menu]").forEach((btn) => btn.addEventListener("click", async () => {
        if (!confirm("Delete this menu item?")) return;
        try { await request(`/menu/${btn.getAttribute("data-del-menu")}`, { method: "DELETE" }); toast("Menu item deleted", "info"); selectTab("owner-menu"); }
        catch (err) { toast(err.message, "error"); }
      }));

      syncMenuBulkBar(filtered);
    }

    renderMenuRows();

    document.getElementById("menuFilterSearch")?.addEventListener("input", (e) => { searchTerm = e.target.value; renderMenuRows(); });
    document.getElementById("menuFilterCategory")?.addEventListener("change", (e) => { filterCat = e.target.value; renderMenuRows(); });
    document.getElementById("menuFilterStatus")?.addEventListener("change", (e) => { filterStatus = e.target.value; renderMenuRows(); });
    document.getElementById("menuSelectAll")?.addEventListener("change", (e) => {
      const filtered = getFilteredMenu();
      filtered.forEach((m) => { if (e.target.checked) selectedIds.add(String(m.id)); else selectedIds.delete(String(m.id)); });
      renderMenuRows();
    });
    document.getElementById("menuClearSelectionBtn")?.addEventListener("click", () => { selectedIds.clear(); renderMenuRows(); });
    document.getElementById("menuBulkDeleteBtn")?.addEventListener("click", async () => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return;
      if (!confirm(`Delete ${ids.length} selected menu item(s)? This cannot be undone.`)) return;
      try {
        const res = await request("/menu/bulk-delete", { method: "POST", body: { ids } });
        toast(res.message || `Deleted ${ids.length} menu item(s)`, "info");
        selectTab("owner-menu");
      } catch (err) { toast(err.message, "error"); }
    });

    document.getElementById("newMenuPhotoFile")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0]; if (!file) return;
      const fd = new FormData(); fd.append("photo", file);
      document.getElementById("newMenuPhotoStatus").textContent = "Uploading...";
      try {
        const res = await upload("/uploads/menu", fd);
        uploadedPhotoUrl = res.data.imageUrl;
        document.getElementById("newMenuImageUrl").value = uploadedPhotoUrl;
        const prev = document.getElementById("newMenuPhotoPreview");
        prev.src = uploadedPhotoUrl; prev.classList.remove("hidden");
        document.getElementById("newMenuPhotoStatus").textContent = "Photo uploaded";
        toast("Food photo uploaded", "success");
      } catch (err) { document.getElementById("newMenuPhotoStatus").textContent = "Upload failed"; toast(err.message, "error"); }
    });

    document.getElementById("createMenuForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      if (uploadedPhotoUrl && !body.imageUrl) body.imageUrl = uploadedPhotoUrl;
      try { await request("/menu", { method: "POST", body }); toast("Menu item created", "success"); selectTab("owner-menu"); }
      catch (err) { toast(err.message, "error"); }
    });
  }

  function openEditMenuModal(item) {
    const modal = document.getElementById("editMenuModal"), body = document.getElementById("editMenuModalBody");
    if (!modal || !body) return;
    body.innerHTML = `
      <form id="editMenuForm" class="space-y-3.5">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label class="block text-xs font-bold text-slate-600 mb-1">Name (EN) *</label><input name="name" value="${escapeHtml(item.name)}" required class="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm" /></div>
          <div><label class="block text-xs font-bold text-slate-600 mb-1">Name (Khmer)</label><input name="nameKm" value="${escapeHtml(item.nameKm || "")}" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm" /></div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div><label class="block text-xs font-bold text-slate-600 mb-1">Category</label><select name="category" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm font-semibold"><option value="mains" ${item.category === "mains" ? "selected" : ""}>Mains</option><option value="drinks" ${item.category === "drinks" ? "selected" : ""}>Drinks</option><option value="sides" ${item.category === "sides" ? "selected" : ""}>Sides</option><option value="desserts" ${item.category === "desserts" ? "selected" : ""}>Desserts</option></select></div>
          <div><label class="block text-xs font-bold text-slate-600 mb-1">Price ($) *</label><input name="price" type="number" step="0.01" min="0" value="${item.price}" required class="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm" /></div>
          <div><label class="block text-xs font-bold text-slate-600 mb-1">Unit Cost ($)</label><input name="unitCost" type="number" step="0.01" min="0" value="${item.unitCost || 0}" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm" /></div>
        </div>
        <div><label class="block text-xs font-bold text-slate-600 mb-1">Description (EN)</label><input name="description" value="${escapeHtml(item.description || "")}" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm" /></div>
        <div><label class="block text-xs font-bold text-slate-600 mb-1">Description (Khmer)</label><input name="descriptionKm" value="${escapeHtml(item.descriptionKm || "")}" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm" /></div>
        <div class="flex flex-col sm:flex-row items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200">
          <img id="editMenuPhotoPreview" src="${escapeHtml(item.imageUrl || "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=160&q=60")}" class="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0" />
          <div class="flex-1 w-full space-y-1.5">
            <label class="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-orange-600 text-white text-xs font-bold transition">
              <i data-lucide="upload" class="w-3.5 h-3.5"></i><span>Change Food Photo</span>
              <input type="file" id="editMenuPhotoFile" accept="image/jpeg,image/png,image/webp" class="hidden" />
            </label>
            <input name="imageUrl" id="editMenuImageUrl" value="${escapeHtml(item.imageUrl || "")}" placeholder="Or paste image URL" class="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white" />
          </div>
        </div>
        <label class="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer"><input type="checkbox" name="isAvailable" ${item.isAvailable !== false ? "checked" : ""} class="w-4 h-4 rounded accent-orange-500" /><span>Available for customer ordering</span></label>
        <div class="flex items-center justify-end gap-2 pt-2">
          <button type="button" id="cancelEditMenuBtn" class="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs">Cancel</button>
          <button type="submit" class="px-6 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-xs shadow-sm transition">Save Changes</button>
        </div>
      </form>`;

    document.getElementById("cancelEditMenuBtn")?.addEventListener("click", () => { modal.classList.add("hidden"); modal.classList.remove("flex"); });
    document.getElementById("editMenuPhotoFile")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0]; if (!file) return;
      const fd = new FormData(); fd.append("photo", file);
      try {
        const res = await upload("/uploads/menu", fd);
        document.getElementById("editMenuImageUrl").value = res.data.imageUrl;
        document.getElementById("editMenuPhotoPreview").src = res.data.imageUrl;
        toast("Photo uploaded", "success");
      } catch (err) { toast(err.message, "error"); }
    });
    document.getElementById("editMenuForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await request(`/menu/${item.id}`, {
          method: "PATCH",
          body: {
            name: fd.get("name"), nameKm: fd.get("nameKm"), category: fd.get("category"),
            price: Number(fd.get("price")), unitCost: Number(fd.get("unitCost") || 0),
            description: fd.get("description"), descriptionKm: fd.get("descriptionKm"),
            imageUrl: fd.get("imageUrl"), isAvailable: e.target.querySelector('[name="isAvailable"]')?.checked ?? true
          }
        });
        modal.classList.add("hidden"); modal.classList.remove("flex");
        toast("Menu item updated", "success"); selectTab("owner-menu");
      } catch (err) { toast(err.message, "error"); }
    });
    modal.classList.remove("hidden"); modal.classList.add("flex"); refreshIcons();
  }

  // ==================== 7. TABLES & REAL QR CODES ====================
  async function renderOwnerTables(el) {
    const baseParam = encodeURIComponent(getOrigin());
    const { restaurantName, restaurantSlug, tables } = (await request(`/qr/tables/batch?baseUrl=${baseParam}`)).data;
    const selectedIds = new Set();
    let searchTerm = "";
    let filterStatus = "all";

    el.innerHTML = `
      <div class="space-y-5">
        <div class="bg-white rounded-2xl border border-slate-200 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-sm">
          <span class="text-xs font-black uppercase tracking-wide text-slate-700">Tables Bulk Excel</span>
          ${renderExcelToolbar("tables", "owner-tables")}
        </div>

        <div class="flex flex-wrap items-end justify-between gap-4 bg-white rounded-3xl border border-slate-200 p-5 shadow-sm">
          <form id="addTableForm" class="flex flex-wrap items-end gap-3">
            <div><label class="block text-xs font-bold text-slate-600 mb-1">Table Number</label><input name="tableNumber" required placeholder="e.g. T09" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
            <div><label class="block text-xs font-bold text-slate-600 mb-1">Seats</label><input name="seats" type="number" min="1" max="20" value="4" required class="w-24 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
            <button type="submit" class="px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-xs transition">+ Add Table</button>
          </form>
          <button type="button" id="openPrintQrSheetBtn" class="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-orange-600 text-white font-extrabold text-xs inline-flex items-center gap-2 transition"><i data-lucide="printer" class="w-4 h-4"></i><span>${escapeHtml(t("btn_print_qr_cards"))} (${tables.length})</span></button>
        </div>

        <!-- Filter & Bulk Select Bar -->
        <div class="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2.5 flex-1">
            <label class="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer">
              <input type="checkbox" id="tablesSelectAll" class="w-4 h-4 rounded accent-orange-500 cursor-pointer" />
              <span>Select All</span>
            </label>
            <div class="relative flex-1 min-w-[160px] max-w-xs">
              <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"></i>
              <input id="tablesFilterSearch" type="text" placeholder="Search table (e.g. T01)..." class="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold focus:bg-white" />
            </div>
            <select id="tablesFilterStatus" class="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700">
              <option value="all">All Status</option>
              <option value="available">Available</option>
              <option value="occupied">Occupied</option>
            </select>
            <span id="tablesFilterCount" class="text-xs font-bold text-slate-500"></span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" id="tablesClearSelBtn" class="hidden px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">Clear</button>
            <button type="button" id="tablesBulkDeleteBtn" disabled class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              <span id="tablesBulkDeleteLabel">Delete Selected (0)</span>
            </button>
          </div>
        </div>

        <div id="tablesCardsGrid" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5"></div>
      </div>`;

    function getFilteredTables() {
      const q = searchTerm.trim().toLowerCase();
      return tables.filter((tb) => {
        if (filterStatus !== "all" && String(tb.status).toLowerCase() !== filterStatus) return false;
        if (q && !String(tb.tableNumber || "").toLowerCase().includes(q)) return false;
        return true;
      });
    }

    function renderTableCards() {
      const grid = document.getElementById("tablesCardsGrid");
      if (!grid) return;
      const filtered = getFilteredTables();
      grid.innerHTML = filtered.length === 0
        ? `<div class="col-span-full bg-white rounded-3xl border border-slate-200 p-10 text-center text-sm font-semibold text-slate-400">${tables.length === 0 ? "No tables yet. Add one above or import from Excel." : "No tables match your filter."}</div>`
        : filtered.map((tb) => {
            const isSel = selectedIds.has(String(tb.id));
            return `
              <div class="bg-white rounded-3xl border-2 ${isSel ? "border-orange-400 bg-orange-50/30" : "border-slate-200"} p-5 space-y-3 text-center shadow-sm transition">
                <div class="flex items-center justify-between gap-2">
                  <label class="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" data-sel-table="${escapeHtml(tb.id)}" ${isSel ? "checked" : ""} class="w-4 h-4 rounded accent-orange-500 cursor-pointer" />
                    <span class="text-xl font-black text-slate-900">${escapeHtml(tb.tableNumber)}</span>
                  </label>
                  <span class="px-2.5 py-1 rounded-full text-xs font-bold ${tb.status === "available" ? "bg-emerald-100 text-emerald-700" : "bg-orange-100 text-orange-700"}">${escapeHtml(tb.status)}</span>
                </div>
                <div class="w-40 h-40 mx-auto rounded-2xl border-2 border-slate-100 p-2 bg-white flex items-center justify-center"><img src="${tb.qrDataUrl}" alt="Table ${escapeHtml(tb.tableNumber)}" class="w-full h-full object-contain rounded-lg" /></div>
                <div class="text-xs text-slate-500 font-semibold">${tb.seats} seats • Open: ${tb.openOrders}</div>
                <div class="flex gap-1.5">
                  <a href="/api/v1/qr/table?restaurant=${encodeURIComponent(restaurantSlug)}&table=${encodeURIComponent(tb.tableNumber)}&baseUrl=${baseParam}&download=true" class="flex-1 text-center py-2 rounded-xl bg-orange-50 hover:bg-orange-100 text-orange-700 text-xs font-extrabold">PNG</a>
                  <a href="${escapeHtml(tb.url)}" target="_blank" class="flex-1 text-center py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-orange-600">Menu</a>
                  <button type="button" data-del-table="${escapeHtml(tb.id)}" class="px-2.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold">Del</button>
                </div>
              </div>`;
          }).join("");

      const cnt = selectedIds.size;
      const delBtn = document.getElementById("tablesBulkDeleteBtn");
      const delLbl = document.getElementById("tablesBulkDeleteLabel");
      const clrBtn = document.getElementById("tablesClearSelBtn");
      const selAll = document.getElementById("tablesSelectAll");
      const fc = document.getElementById("tablesFilterCount");
      if (fc) fc.textContent = `Showing ${filtered.length} of ${tables.length}`;
      if (delBtn) delBtn.disabled = cnt === 0;
      if (delLbl) delLbl.textContent = `Delete Selected (${cnt})`;
      if (clrBtn) clrBtn.classList.toggle("hidden", cnt === 0);
      if (selAll) {
        const allVis = filtered.length > 0 && filtered.every((tb) => selectedIds.has(String(tb.id)));
        const someVis = filtered.some((tb) => selectedIds.has(String(tb.id)));
        selAll.checked = allVis;
        selAll.indeterminate = someVis && !allVis;
      }

      grid.querySelectorAll("[data-sel-table]").forEach((cb) => cb.addEventListener("change", () => {
        const id = String(cb.getAttribute("data-sel-table"));
        if (cb.checked) selectedIds.add(id); else selectedIds.delete(id);
        renderTableCards();
      }));
      grid.querySelectorAll("[data-del-table]").forEach((btn) => btn.addEventListener("click", async () => {
        if (!confirm("Delete this table?")) return;
        try { await request(`/tables/${btn.getAttribute("data-del-table")}`, { method: "DELETE" }); toast("Table deleted", "info"); selectTab("owner-tables"); }
        catch (err) { toast(err.message, "error"); }
      }));
    }

    renderTableCards();

    document.getElementById("tablesFilterSearch")?.addEventListener("input", (e) => { searchTerm = e.target.value; renderTableCards(); });
    document.getElementById("tablesFilterStatus")?.addEventListener("change", (e) => { filterStatus = e.target.value; renderTableCards(); });
    document.getElementById("tablesSelectAll")?.addEventListener("change", (e) => {
      getFilteredTables().forEach((tb) => { if (e.target.checked) selectedIds.add(String(tb.id)); else selectedIds.delete(String(tb.id)); });
      renderTableCards();
    });
    document.getElementById("tablesClearSelBtn")?.addEventListener("click", () => { selectedIds.clear(); renderTableCards(); });
    document.getElementById("tablesBulkDeleteBtn")?.addEventListener("click", async () => {
      const ids = Array.from(selectedIds);
      if (!ids.length || !confirm(`Delete ${ids.length} selected table(s)? Tables with active unpaid orders will be safely skipped.`)) return;
      try {
        const res = await request("/tables/bulk-delete", { method: "POST", body: { ids } });
        toast(res.message || `Deleted ${ids.length} table(s)`, "info");
        selectTab("owner-tables");
      } catch (err) { toast(err.message, "error"); }
    });

    document.getElementById("addTableForm")?.addEventListener("submit", async (e) => { e.preventDefault(); try { await request("/tables", { method: "POST", body: Object.fromEntries(new FormData(e.target).entries()) }); toast("Table created", "success"); selectTab("owner-tables"); } catch (err) { toast(err.message, "error"); } });
    document.getElementById("openPrintQrSheetBtn")?.addEventListener("click", () => {
      document.getElementById("qrSheetPrintArea").innerHTML = tables.map((tb) => `<div class="qr-tent-card rounded-3xl border-2 border-slate-900 p-5 text-center space-y-3 bg-white"><div class="text-xs font-black uppercase tracking-widest text-orange-600">${escapeHtml(restaurantName)}</div><div class="text-3xl font-black text-slate-900">TABLE ${escapeHtml(tb.tableNumber)}</div><div class="w-48 h-48 mx-auto p-2 rounded-2xl border border-slate-200 bg-white"><img src="${tb.qrDataUrl}" class="w-full h-full object-contain" /></div><div class="text-xs font-extrabold text-slate-800">Scan with your phone camera to order</div><div class="text-[10px] font-semibold text-slate-400">Powered by Kamong</div></div>`).join("");
      const m = document.getElementById("qrSheetModal"); m.classList.remove("hidden"); m.classList.add("flex");
    });
  }

  // ==================== 8. OWNER EDITABLE ABOUT PAGE BUILDER (Gated by Active Subscription) ====================
  function renderOwnerAboutBuilder(el) {
    if (!state.me.subscription) {
      el.innerHTML = renderUpgradeGateCard("An active paid subscription is required to customize and publish your restaurant's About Page.");
      return;
    }
    const r = state.me.restaurant || {};
    const highlights = Array.isArray(r.about_highlights) && r.about_highlights.length >= 3
      ? r.about_highlights
      : [
          { icon: "flame", title: "Cooked to Order", titleKm: "ចម្អិនភ្លាមៗ", desc: "Every dish is prepared fresh with quality ingredients.", descKm: "មុខម្ហូបនីមួយៗត្រូវបានចម្អិនស្រស់ៗថ្មីៗ។" },
          { icon: "leaf", title: "Local Ingredients", titleKm: "គ្រឿងផ្សំក្នុងស្រុក", desc: "Sourced daily from trusted Cambodian farms and markets.", descKm: "ជ្រើសរើសគ្រឿងផ្សំស្រស់ៗប្រចាំថ្ងៃ។" },
          { icon: "award", title: "Warm Hospitality", titleKm: "សេវាកម្មកក់ក្តៅ", desc: "Fast QR ordering and attentive service for every guest.", descKm: "សេវាកម្មរហ័ស និងរួសរាយរាក់ទាក់។" }
        ];
    let gallery = Array.isArray(r.about_gallery) ? [...r.about_gallery] : [];
    let heroImgUrl = r.about_hero_image || "";

    function renderGalleryPreviews() {
      const box = document.getElementById("aboutGalleryManageGrid");
      if (!box) return;
      box.innerHTML = gallery.length === 0
        ? `<div class="col-span-full text-xs text-slate-400 font-semibold py-4">No gallery photos uploaded yet.</div>`
        : gallery.map((url, idx) => `
          <div class="relative rounded-2xl overflow-hidden border border-slate-200 h-28 bg-slate-100 group">
            <img src="${escapeHtml(url)}" class="w-full h-full object-cover" />
            <button type="button" data-rm-gal="${idx}" class="absolute top-2 right-2 p-1.5 rounded-lg bg-rose-600 text-white text-[10px] font-black shadow">Remove</button>
          </div>`).join("");
      box.querySelectorAll("[data-rm-gal]").forEach((btn) => btn.addEventListener("click", () => {
        gallery.splice(Number(btn.getAttribute("data-rm-gal")), 1);
        renderGalleryPreviews();
      }));
    }

    el.innerHTML = `
      <form id="aboutBuilderForm" class="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-6 w-full max-w-5xl">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 class="font-extrabold text-lg text-slate-900">About Page Builder</h2>
            <p class="text-xs text-slate-500 mt-0.5">Customize your restaurant's public About page in English and Khmer, including cover photo, highlights, and gallery.</p>
          </div>
          <a href="/r/${encodeURIComponent(r.slug || "")}#about" target="_blank" class="self-start sm:self-auto px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-extrabold text-slate-800 inline-flex items-center gap-1.5 shrink-0 transition"><span>${escapeHtml(t("btn_preview_about"))}</span><i data-lucide="external-link" class="w-3.5 h-3.5"></i></a>
        </div>

        <!-- Cover Hero Image Upload -->
        <div class="flex flex-col sm:flex-row items-center gap-4 p-4 rounded-2xl bg-slate-50 border border-slate-200">
          <img id="aboutHeroPreview" src="${escapeHtml(heroImgUrl || "https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=600&q=80")}" class="w-40 h-28 rounded-2xl object-cover border border-slate-200 shrink-0" />
          <div class="space-y-2 flex-1">
            <div class="text-xs font-extrabold text-slate-800">About Page Cover Photo</div>
            <label class="cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-orange-600 text-white text-xs font-extrabold transition">
              <i data-lucide="upload" class="w-3.5 h-3.5"></i><span>Upload Cover Photo</span>
              <input type="file" id="aboutHeroFileInput" accept="image/jpeg,image/png,image/webp" class="hidden" />
            </label>
          </div>
        </div>

        <!-- Titles & Story (EN + KM) -->
        <div class="grid sm:grid-cols-2 gap-4">
          <div><label class="block text-xs font-bold text-slate-600 mb-1">Headline (English)</label><input name="aboutTitle" value="${escapeHtml(r.about_title || "")}" placeholder="Our Story at ..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
          <div><label class="block text-xs font-bold text-slate-600 mb-1">Headline (Khmer)</label><input name="aboutTitleKm" value="${escapeHtml(r.about_title_km || "")}" placeholder="អំពីភោជនីយដ្ឋានយើង..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
        </div>
        <div class="grid sm:grid-cols-2 gap-4">
          <div><label class="block text-xs font-bold text-slate-600 mb-1">Restaurant Story (English)</label><textarea name="aboutStory" rows="4" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm">${escapeHtml(r.about_story || "")}</textarea></div>
          <div><label class="block text-xs font-bold text-slate-600 mb-1">Restaurant Story (Khmer)</label><textarea name="aboutStoryKm" rows="4" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm">${escapeHtml(r.about_story_km || "")}</textarea></div>
        </div>
        <div class="grid sm:grid-cols-2 gap-4">
          <div><label class="block text-xs font-bold text-slate-600 mb-1">Our Mission (English)</label><input name="aboutMission" value="${escapeHtml(r.about_mission || "")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
          <div><label class="block text-xs font-bold text-slate-600 mb-1">Our Mission (Khmer)</label><input name="aboutMissionKm" value="${escapeHtml(r.about_mission_km || "")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
        </div>

        <!-- 3 Highlights Cards -->
        <div class="space-y-3 border-t border-slate-100 pt-4">
          <div class="text-xs font-extrabold uppercase text-slate-500">3 Restaurant Highlight Cards</div>
          <div class="grid md:grid-cols-3 gap-3">
            ${[0, 1, 2].map((i) => {
              const h = highlights[i] || { icon: "award", title: "", titleKm: "", desc: "", descKm: "" };
              return `<div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <select name="h_icon_${i}" class="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold bg-white">
                  <option value="flame" ${h.icon === "flame" ? "selected" : ""}>Icon: Flame / Kitchen</option>
                  <option value="leaf" ${h.icon === "leaf" ? "selected" : ""}>Icon: Leaf / Fresh</option>
                  <option value="award" ${h.icon === "award" ? "selected" : ""}>Icon: Award / Quality</option>
                  <option value="shield-check" ${h.icon === "shield-check" ? "selected" : ""}>Icon: Shield / Hygiene</option>
                  <option value="heart" ${h.icon === "heart" ? "selected" : ""}>Icon: Heart / Hospitality</option>
                  <option value="qr-code" ${h.icon === "qr-code" ? "selected" : ""}>Icon: QR / Smart</option>
                </select>
                <input name="h_title_${i}" value="${escapeHtml(h.title)}" placeholder="Title (EN)" class="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold bg-white" />
                <input name="h_title_km_${i}" value="${escapeHtml(h.titleKm || "")}" placeholder="Title (Khmer)" class="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white" />
                <textarea name="h_desc_${i}" rows="2" placeholder="Description (EN)" class="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white">${escapeHtml(h.desc)}</textarea>
                <textarea name="h_desc_km_${i}" rows="2" placeholder="Description (Khmer)" class="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white">${escapeHtml(h.descKm || "")}</textarea>
              </div>`;
            }).join("")}
          </div>
        </div>

        <!-- Photo Gallery Upload -->
        <div class="space-y-3 border-t border-slate-100 pt-4">
          <div class="flex items-center justify-between">
            <div class="text-xs font-extrabold uppercase text-slate-500">Restaurant Photo Gallery</div>
            <label class="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-orange-50 hover:bg-orange-100 text-orange-700 text-xs font-extrabold">
              <i data-lucide="image-plus" class="w-4 h-4"></i><span>Add Gallery Photo</span>
              <input type="file" id="aboutGalleryFileInput" accept="image/jpeg,image/png,image/webp" class="hidden" />
            </label>
          </div>
          <div id="aboutGalleryManageGrid" class="grid grid-cols-2 sm:grid-cols-4 gap-3"></div>
        </div>

        <button type="submit" class="px-7 py-3.5 rounded-2xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-sm inline-flex items-center gap-2 btn-3d">
          <i data-lucide="save" class="w-4 h-4"></i><span>${escapeHtml(t("btn_publish_about"))}</span>
        </button>
      </form>`;

    renderGalleryPreviews();

    document.getElementById("aboutHeroFileInput").addEventListener("change", async (e) => {
      const file = e.target.files?.[0]; if (!file) return;
      const fd = new FormData(); fd.append("photo", file);
      try {
        const res = await upload("/uploads/about", fd);
        heroImgUrl = res.data.imageUrl;
        document.getElementById("aboutHeroPreview").src = heroImgUrl;
        toast("Cover photo uploaded", "success");
      } catch (err) { toast(err.message, "error"); }
    });

    document.getElementById("aboutGalleryFileInput").addEventListener("change", async (e) => {
      const file = e.target.files?.[0]; if (!file) return;
      const fd = new FormData(); fd.append("photo", file);
      try {
        const res = await upload("/uploads/about", fd);
        gallery.push(res.data.imageUrl);
        renderGalleryPreviews();
        toast("Gallery photo added", "success");
      } catch (err) { toast(err.message, "error"); }
      e.target.value = "";
    });

    document.getElementById("aboutBuilderForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const aboutHighlights = [0, 1, 2].map((i) => ({
        icon: fd.get(`h_icon_${i}`),
        title: fd.get(`h_title_${i}`),
        titleKm: fd.get(`h_title_km_${i}`),
        desc: fd.get(`h_desc_${i}`),
        descKm: fd.get(`h_desc_km_${i}`)
      })).filter((h) => h.title);

      try {
        const res = await request("/restaurants/about", {
          method: "PATCH",
          body: {
            aboutTitle: fd.get("aboutTitle"),
            aboutTitleKm: fd.get("aboutTitleKm"),
            aboutStory: fd.get("aboutStory"),
            aboutStoryKm: fd.get("aboutStoryKm"),
            aboutMission: fd.get("aboutMission"),
            aboutMissionKm: fd.get("aboutMissionKm"),
            aboutHeroImage: heroImgUrl,
            aboutHighlights,
            aboutGallery: gallery
          }
        });
        toast(res.message, "success");
        await loadSession();
      } catch (err) { toast(err.message, "error"); }
    });
  }

  // ==================== 9. INVENTORY, 10. EXPENSES, 11. RESERVATIONS, 12. STAFF ====================
  async function renderOwnerInventory(el) {
    const { items = [], lowStockCount = 0 } = (await request("/inventory")).data || {};
    const selectedIds = new Set();
    let searchTerm = "";
    let filterStock = "all";

    el.innerHTML = `
      <div class="space-y-5">
        <div class="bg-white rounded-2xl border border-slate-200 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-sm">
          <span class="text-xs font-black uppercase tracking-wide text-slate-700">Inventory Bulk Excel</span>
          ${renderExcelToolbar("inventory", "owner-inventory")}
        </div>

        <form id="addInvForm" class="bg-white rounded-3xl border border-slate-200 p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end shadow-sm">
          <input name="itemName" required placeholder="Ingredient Name *" class="lg:col-span-2 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <input name="unit" required placeholder="Unit (kg, pcs)" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <input name="currentStock" type="number" step="0.1" min="0" required placeholder="Stock" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <input name="reorderLevel" type="number" step="0.1" min="0" required placeholder="Reorder Lvl" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <button type="submit" class="py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-xs transition">+ Add Stock</button>
        </form>

        ${lowStockCount > 0 ? `<div class="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-xs font-extrabold text-rose-700 flex items-center gap-2"><i data-lucide="alert-triangle" class="w-4 h-4"></i><span>${lowStockCount} ingredient(s) are at or below reorder level.</span></div>` : ""}

        <!-- Filter & Bulk Select Toolbar -->
        <div class="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2 flex-1">
            <div class="relative flex-1 min-w-[180px] max-w-xs">
              <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"></i>
              <input id="invFilterSearch" type="text" placeholder="Search ingredient or unit..." class="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold focus:bg-white" />
            </div>
            <select id="invFilterStock" class="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700">
              <option value="all">All Stock Levels</option>
              <option value="low">Low Stock Only</option>
              <option value="ok">Healthy (OK)</option>
            </select>
            <span id="invFilterCount" class="text-xs font-bold text-slate-500"></span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" id="invClearSelBtn" class="hidden px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">Clear</button>
            <button type="button" id="invBulkDeleteBtn" disabled class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              <span id="invBulkDeleteLabel">Delete Selected (0)</span>
            </button>
          </div>
        </div>

        <div class="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
          <div class="overflow-x-auto">
            <table class="w-full min-w-[660px] text-sm text-left">
              <thead class="bg-slate-50 text-xs uppercase text-slate-500 font-extrabold">
                <tr>
                  <th class="px-4 py-3.5 w-10"><input type="checkbox" id="invSelectAll" class="w-4 h-4 rounded accent-orange-500 cursor-pointer" /></th>
                  <th class="px-4 py-3.5">Ingredient</th>
                  <th class="px-4 py-3.5">Stock</th>
                  <th class="px-4 py-3.5">Reorder</th>
                  <th class="px-4 py-3.5">Status</th>
                  <th class="px-5 py-3.5 text-right">Adjust</th>
                </tr>
              </thead>
              <tbody id="invTableBody" class="divide-y divide-slate-100"></tbody>
            </table>
          </div>
        </div>
      </div>`;

    function getFilteredInv() {
      const q = searchTerm.trim().toLowerCase();
      return items.filter((i) => {
        if (filterStock === "low" && !i.isLowStock) return false;
        if (filterStock === "ok" && i.isLowStock) return false;
        if (q && !`${i.itemName || ""} ${i.unit || ""}`.toLowerCase().includes(q)) return false;
        return true;
      });
    }

    function renderInvRows() {
      const tbody = document.getElementById("invTableBody");
      if (!tbody) return;
      const filtered = getFilteredInv();
      tbody.innerHTML = filtered.length === 0
        ? `<tr><td colspan="6" class="px-5 py-10 text-center text-slate-400 font-semibold">${items.length === 0 ? "No inventory items yet." : "No ingredients match your filter."}</td></tr>`
        : filtered.map((i) => {
            const isSel = selectedIds.has(String(i.id));
            return `
              <tr class="${isSel ? "bg-orange-50/60" : "hover:bg-slate-50/70"} transition">
                <td class="px-4 py-3.5"><input type="checkbox" data-sel-inv="${escapeHtml(i.id)}" ${isSel ? "checked" : ""} class="w-4 h-4 rounded accent-orange-500 cursor-pointer" /></td>
                <td class="px-4 py-3.5 font-extrabold">${escapeHtml(i.itemName)}</td>
                <td class="px-4 py-3.5 font-black">${i.currentStock} ${escapeHtml(i.unit)}</td>
                <td class="px-4 py-3.5 text-slate-500">${i.reorderLevel} ${escapeHtml(i.unit)}</td>
                <td class="px-4 py-3.5"><span class="px-2.5 py-1 rounded-full text-xs font-bold ${i.isLowStock ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-700"}">${i.isLowStock ? "LOW STOCK" : "OK"}</span></td>
                <td class="px-5 py-3.5 text-right space-x-1 whitespace-nowrap">
                  <button type="button" data-inv-delta="${escapeHtml(i.id)}:-1" class="px-2.5 py-1 rounded-lg bg-slate-100 font-black text-xs">-1</button>
                  <button type="button" data-inv-delta="${escapeHtml(i.id)}:5" class="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-700 font-black text-xs">+5</button>
                  <button type="button" data-inv-del="${escapeHtml(i.id)}" class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-600 font-bold text-xs">Del</button>
                </td>
              </tr>`;
          }).join("");

      const cnt = selectedIds.size;
      const delBtn = document.getElementById("invBulkDeleteBtn");
      const delLbl = document.getElementById("invBulkDeleteLabel");
      const clrBtn = document.getElementById("invClearSelBtn");
      const selAll = document.getElementById("invSelectAll");
      const fc = document.getElementById("invFilterCount");
      if (fc) fc.textContent = `Showing ${filtered.length} of ${items.length}`;
      if (delBtn) delBtn.disabled = cnt === 0;
      if (delLbl) delLbl.textContent = `Delete Selected (${cnt})`;
      if (clrBtn) clrBtn.classList.toggle("hidden", cnt === 0);
      if (selAll) {
        const allVis = filtered.length > 0 && filtered.every((i) => selectedIds.has(String(i.id)));
        const someVis = filtered.some((i) => selectedIds.has(String(i.id)));
        selAll.checked = allVis;
        selAll.indeterminate = someVis && !allVis;
      }

      tbody.querySelectorAll("[data-sel-inv]").forEach((cb) => cb.addEventListener("change", () => {
        const id = String(cb.getAttribute("data-sel-inv"));
        if (cb.checked) selectedIds.add(id); else selectedIds.delete(id);
        renderInvRows();
      }));
      tbody.querySelectorAll("[data-inv-delta]").forEach((b) => b.addEventListener("click", async () => { const [id, d] = b.getAttribute("data-inv-delta").split(":"); try { await request(`/inventory/${id}`, { method: "PATCH", body: { stockDelta: Number(d) } }); selectTab("owner-inventory"); } catch (err) { toast(err.message, "error"); } }));
      tbody.querySelectorAll("[data-inv-del]").forEach((b) => b.addEventListener("click", async () => { if (!confirm("Delete this inventory item?")) return; try { await request(`/inventory/${b.getAttribute("data-inv-del")}`, { method: "DELETE" }); selectTab("owner-inventory"); } catch (err) { toast(err.message, "error"); } }));
    }

    renderInvRows();

    document.getElementById("invFilterSearch")?.addEventListener("input", (e) => { searchTerm = e.target.value; renderInvRows(); });
    document.getElementById("invFilterStock")?.addEventListener("change", (e) => { filterStock = e.target.value; renderInvRows(); });
    document.getElementById("invSelectAll")?.addEventListener("change", (e) => {
      getFilteredInv().forEach((i) => { if (e.target.checked) selectedIds.add(String(i.id)); else selectedIds.delete(String(i.id)); });
      renderInvRows();
    });
    document.getElementById("invClearSelBtn")?.addEventListener("click", () => { selectedIds.clear(); renderInvRows(); });
    document.getElementById("invBulkDeleteBtn")?.addEventListener("click", async () => {
      const ids = Array.from(selectedIds);
      if (!ids.length || !confirm(`Delete ${ids.length} selected inventory item(s)?`)) return;
      try {
        const res = await request("/inventory/bulk-delete", { method: "POST", body: { ids } });
        toast(res.message || `Deleted ${ids.length} item(s)`, "info");
        selectTab("owner-inventory");
      } catch (err) { toast(err.message, "error"); }
    });
    document.getElementById("addInvForm")?.addEventListener("submit", async (e) => { e.preventDefault(); try { await request("/inventory", { method: "POST", body: Object.fromEntries(new FormData(e.target).entries()) }); toast("Added", "success"); selectTab("owner-inventory"); } catch (err) { toast(err.message, "error"); } });
  }

  async function renderOwnerExpenses(el) {
    const expenses = (await request("/expenses")).data || [];
    const today = new Date().toISOString().slice(0, 10);
    const selectedIds = new Set();
    let searchTerm = "";
    let filterCat = "all";
    let filterFrom = "";
    let filterTo = "";

    el.innerHTML = `
      <div class="space-y-5">
        <div class="bg-white rounded-2xl border border-slate-200 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-sm">
          <span class="text-xs font-black uppercase tracking-wide text-slate-700">Expenses Bulk Excel</span>
          ${renderExcelToolbar("expenses", "owner-expenses")}
        </div>

        <form id="addExpenseForm" class="bg-white rounded-3xl border border-slate-200 p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end shadow-sm">
          <input name="title" required placeholder="Expense Title *" class="lg:col-span-2 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <select name="category" class="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm"><option value="cogs">COGS</option><option value="labor">Labor</option><option value="rent">Rent</option><option value="utility">Utility</option><option value="supplies">Supplies</option><option value="waste">Waste</option></select>
          <input name="amount" type="number" step="0.01" min="0.01" required placeholder="Amount ($)" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <input name="expenseDate" type="date" value="${today}" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <button type="submit" class="py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs transition">+ Log Expense</button>
        </form>

        <!-- Filter & Bulk Select Toolbar -->
        <div class="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2 flex-1">
            <div class="relative flex-1 min-w-[160px] max-w-xs">
              <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"></i>
              <input id="expFilterSearch" type="text" placeholder="Search expense title..." class="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold focus:bg-white" />
            </div>
            <select id="expFilterCategory" class="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700">
              <option value="all">All Categories</option>
              <option value="cogs">COGS</option>
              <option value="labor">Labor</option>
              <option value="rent">Rent</option>
              <option value="utility">Utility</option>
              <option value="supplies">Supplies</option>
              <option value="waste">Waste</option>
            </select>
            <input id="expFilterFrom" type="date" title="From Date" class="px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold" />
            <input id="expFilterTo" type="date" title="To Date" class="px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold" />
            <span id="expFilterCount" class="text-xs font-bold text-slate-500"></span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" id="expClearSelBtn" class="hidden px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">Clear</button>
            <button type="button" id="expBulkDeleteBtn" disabled class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              <span id="expBulkDeleteLabel">Delete Selected (0)</span>
            </button>
          </div>
        </div>

        <div class="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
          <div class="overflow-x-auto">
            <table class="w-full min-w-[660px] text-sm text-left">
              <thead class="bg-slate-50 text-xs uppercase text-slate-500 font-extrabold">
                <tr>
                  <th class="px-4 py-3.5 w-10"><input type="checkbox" id="expSelectAll" class="w-4 h-4 rounded accent-orange-500 cursor-pointer" /></th>
                  <th class="px-4 py-3.5">Date</th>
                  <th class="px-4 py-3.5">Title</th>
                  <th class="px-4 py-3.5">Category</th>
                  <th class="px-4 py-3.5 text-right">Amount</th>
                  <th class="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody id="expTableBody" class="divide-y divide-slate-100"></tbody>
            </table>
          </div>
        </div>
      </div>`;

    function getFilteredExpenses() {
      const q = searchTerm.trim().toLowerCase();
      return expenses.filter((ex) => {
        const dStr = String(ex.expenseDate || "").slice(0, 10);
        if (filterCat !== "all" && String(ex.category).toLowerCase() !== filterCat) return false;
        if (filterFrom && dStr < filterFrom) return false;
        if (filterTo && dStr > filterTo) return false;
        if (q && !`${ex.title || ""} ${ex.notes || ""} ${ex.category || ""}`.toLowerCase().includes(q)) return false;
        return true;
      });
    }

    function renderExpRows() {
      const tbody = document.getElementById("expTableBody");
      if (!tbody) return;
      const filtered = getFilteredExpenses();
      const filteredTotal = filtered.reduce((acc, row) => acc + Number(row.amount || 0), 0);

      tbody.innerHTML = filtered.length === 0
        ? `<tr><td colspan="6" class="px-5 py-10 text-center text-slate-400 font-semibold">${expenses.length === 0 ? "No operating expenses logged yet." : "No expenses match your filter."}</td></tr>`
        : filtered.map((ex) => {
            const isSel = selectedIds.has(String(ex.id));
            return `
              <tr class="${isSel ? "bg-orange-50/60" : "hover:bg-slate-50/70"} transition">
                <td class="px-4 py-3.5"><input type="checkbox" data-sel-exp="${escapeHtml(ex.id)}" ${isSel ? "checked" : ""} class="w-4 h-4 rounded accent-orange-500 cursor-pointer" /></td>
                <td class="px-4 py-3.5 text-xs font-mono">${String(ex.expenseDate).slice(0, 10)}</td>
                <td class="px-4 py-3.5 font-bold">${escapeHtml(ex.title)}</td>
                <td class="px-4 py-3.5 uppercase text-xs font-extrabold text-slate-500">${escapeHtml(ex.category)}</td>
                <td class="px-4 py-3.5 text-right font-black text-rose-600">${money(ex.amount)}</td>
                <td class="px-5 py-3.5 text-right"><button type="button" data-del-exp="${escapeHtml(ex.id)}" class="text-xs font-bold text-rose-500 hover:underline">Delete</button></td>
              </tr>`;
          }).join("");

      const cnt = selectedIds.size;
      const delBtn = document.getElementById("expBulkDeleteBtn");
      const delLbl = document.getElementById("expBulkDeleteLabel");
      const clrBtn = document.getElementById("expClearSelBtn");
      const selAll = document.getElementById("expSelectAll");
      const fc = document.getElementById("expFilterCount");
      if (fc) fc.textContent = `Showing ${filtered.length} of ${expenses.length} (${money(filteredTotal)})`;
      if (delBtn) delBtn.disabled = cnt === 0;
      if (delLbl) delLbl.textContent = `Delete Selected (${cnt})`;
      if (clrBtn) clrBtn.classList.toggle("hidden", cnt === 0);
      if (selAll) {
        const allVis = filtered.length > 0 && filtered.every((ex) => selectedIds.has(String(ex.id)));
        const someVis = filtered.some((ex) => selectedIds.has(String(ex.id)));
        selAll.checked = allVis;
        selAll.indeterminate = someVis && !allVis;
      }

      tbody.querySelectorAll("[data-sel-exp]").forEach((cb) => cb.addEventListener("change", () => {
        const id = String(cb.getAttribute("data-sel-exp"));
        if (cb.checked) selectedIds.add(id); else selectedIds.delete(id);
        renderExpRows();
      }));
      tbody.querySelectorAll("[data-del-exp]").forEach((b) => b.addEventListener("click", async () => { if (!confirm("Delete this expense?")) return; try { await request(`/expenses/${b.getAttribute("data-del-exp")}`, { method: "DELETE" }); selectTab("owner-expenses"); } catch (err) { toast(err.message, "error"); } }));
    }

    renderExpRows();

    document.getElementById("expFilterSearch")?.addEventListener("input", (e) => { searchTerm = e.target.value; renderExpRows(); });
    document.getElementById("expFilterCategory")?.addEventListener("change", (e) => { filterCat = e.target.value; renderExpRows(); });
    document.getElementById("expFilterFrom")?.addEventListener("change", (e) => { filterFrom = e.target.value; renderExpRows(); });
    document.getElementById("expFilterTo")?.addEventListener("change", (e) => { filterTo = e.target.value; renderExpRows(); });
    document.getElementById("expSelectAll")?.addEventListener("change", (e) => {
      getFilteredExpenses().forEach((ex) => { if (e.target.checked) selectedIds.add(String(ex.id)); else selectedIds.delete(String(ex.id)); });
      renderExpRows();
    });
    document.getElementById("expClearSelBtn")?.addEventListener("click", () => { selectedIds.clear(); renderExpRows(); });
    document.getElementById("expBulkDeleteBtn")?.addEventListener("click", async () => {
      const ids = Array.from(selectedIds);
      if (!ids.length || !confirm(`Delete ${ids.length} selected expense(s)?`)) return;
      try {
        const res = await request("/expenses/bulk-delete", { method: "POST", body: { ids } });
        toast(res.message || `Deleted ${ids.length} expense(s)`, "info");
        selectTab("owner-expenses");
      } catch (err) { toast(err.message, "error"); }
    });
    document.getElementById("addExpenseForm")?.addEventListener("submit", async (e) => { e.preventDefault(); try { await request("/expenses", { method: "POST", body: Object.fromEntries(new FormData(e.target).entries()) }); toast("Expense logged", "success"); selectTab("owner-expenses"); } catch (err) { toast(err.message, "error"); } });
  }

  async function renderReservationsInbox(el) {
    const isOwner = state.me.role === "owner";
    const [resvRes, msgRes] = await Promise.all([request("/reservations"), isOwner ? request("/contact") : Promise.resolve({ data: [] })]);
    const reservations = resvRes.data || [], messages = msgRes.data || [];
    el.innerHTML = `
      <div class="bg-white rounded-3xl border border-slate-200 overflow-hidden"><div class="p-5 border-b border-slate-100 font-extrabold text-base">Table Reservations (${reservations.length})</div><div class="overflow-x-auto"><table class="w-full text-sm text-left"><thead class="bg-slate-50 text-xs uppercase text-slate-500 font-extrabold"><tr><th class="px-5 py-3">Guest</th><th class="px-5 py-3">Date & Time</th><th class="px-5 py-3">Party</th><th class="px-5 py-3">Status</th><th class="px-5 py-3 text-right">Update</th></tr></thead><tbody class="divide-y divide-slate-100">${reservations.map((r) => `<tr><td class="px-5 py-3"><div class="font-bold">${escapeHtml(r.customer_name)}</div><div class="text-xs text-slate-400">${escapeHtml(r.customer_phone)}</div></td><td class="px-5 py-3 text-xs font-bold">${String(r.reservation_date).slice(0, 10)} at ${escapeHtml(r.reservation_time)}</td><td class="px-5 py-3 font-extrabold">${r.party_size} guests</td><td class="px-5 py-3"><span class="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 uppercase">${escapeHtml(r.status)}</span></td><td class="px-5 py-3 text-right space-x-1"><button data-res-status="${r.id}:confirmed" class="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-700 text-xs font-bold">Confirm</button><button data-res-status="${r.id}:seated" class="px-2.5 py-1 rounded-lg bg-sky-100 text-sky-700 text-xs font-bold">Seated</button><button data-res-status="${r.id}:cancelled" class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-600 text-xs font-bold">Cancel</button></td></tr>`).join("")}</tbody></table></div></div>
      ${isOwner ? `<div class="bg-white rounded-3xl border border-slate-200 p-5 space-y-3"><div class="font-extrabold text-base">Customer Contact Inbox (${messages.length})</div>${messages.length === 0 ? `<div class="text-sm text-slate-400">No messages yet.</div>` : messages.map((m) => `<div class="p-4 rounded-2xl border ${m.is_read ? "border-slate-100 bg-slate-50" : "border-orange-200 bg-orange-50/50"} flex flex-col sm:flex-row justify-between gap-3"><div class="space-y-1"><div class="font-extrabold text-sm">${escapeHtml(m.subject)} ${!m.is_read ? '<span class="px-2 py-0.5 rounded-full bg-orange-500 text-white text-[10px] ml-1">NEW</span>' : ""}</div><div class="text-xs text-slate-500">From: ${escapeHtml(m.sender_name)} (${escapeHtml(m.sender_email)} ${escapeHtml(m.sender_phone || "")})</div><p class="text-sm text-slate-700 pt-1">${escapeHtml(m.message)}</p></div>${!m.is_read ? `<button data-read-msg="${m.id}" class="self-start px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold shrink-0">Mark Read</button>` : ""}</div>`).join("")}</div>` : ""}`;
    el.querySelectorAll("[data-res-status]").forEach((b) => b.addEventListener("click", async () => { const [id, st] = b.getAttribute("data-res-status").split(":"); try { await request(`/reservations/${id}/status`, { method: "PATCH", body: { status: st } }); selectTab("owner-reservations"); } catch (e) { toast(e.message, "error"); } }));
    el.querySelectorAll("[data-read-msg]").forEach((b) => b.addEventListener("click", async () => { try { await request(`/contact/${b.getAttribute("data-read-msg")}/read`, { method: "PATCH" }); selectTab("owner-reservations"); } catch (e) { toast(e.message, "error"); } }));
  }

  async function renderOwnerStaff(el) {
    const staff = (await request("/staff")).data || [];
    el.innerHTML = `
      <form id="addStaffForm" class="bg-white rounded-3xl border border-slate-200 p-5 grid sm:grid-cols-2 lg:grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
        <input name="name" required placeholder="Staff Name *" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        <input name="email" type="email" required placeholder="Login Email *" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        <input name="password" type="password" minlength="6" required placeholder="Password *" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        <select name="role" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold"><option value="cashier">Cashier / Waiter</option><option value="kitchen">Kitchen Staff</option><option value="owner">Co-Owner / Manager</option></select>
        <button type="submit" class="py-2.5 rounded-xl bg-slate-900 hover:bg-orange-600 text-white font-extrabold text-xs">+ Add Staff</button>
      </form>
      <div class="bg-white rounded-3xl border border-slate-200 overflow-hidden"><table class="w-full text-sm text-left"><thead class="bg-slate-50 text-xs uppercase text-slate-500 font-extrabold"><tr><th class="px-5 py-3">Name</th><th class="px-5 py-3">Email</th><th class="px-5 py-3">Role</th><th class="px-5 py-3">Status</th><th class="px-5 py-3 text-right">Action</th></tr></thead><tbody class="divide-y divide-slate-100">${staff.map((s) => `<tr><td class="px-5 py-3 font-extrabold">${escapeHtml(s.name)}</td><td class="px-5 py-3 text-xs text-slate-500">${escapeHtml(s.email)}</td><td class="px-5 py-3 uppercase text-xs font-black text-orange-600">${escapeHtml(s.role)}</td><td class="px-5 py-3"><span class="px-2.5 py-1 rounded-full text-xs font-bold ${s.is_active ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}">${s.is_active ? "Active" : "Disabled"}</span></td><td class="px-5 py-3 text-right">${s.id !== state.me.id ? `<button data-toggle-staff="${s.id}:${!s.is_active}" class="px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-bold">${s.is_active ? "Disable" : "Enable"}</button>` : `<span class="text-xs text-slate-400">You</span>`}</td></tr>`).join("")}</tbody></table></div>`;
    document.getElementById("addStaffForm").addEventListener("submit", async (e) => { e.preventDefault(); try { await request("/staff", { method: "POST", body: Object.fromEntries(new FormData(e.target).entries()) }); toast("Staff account created", "success"); selectTab("owner-staff"); } catch (err) { toast(err.message, "error"); } });
    el.querySelectorAll("[data-toggle-staff]").forEach((b) => b.addEventListener("click", async () => { const [id, act] = b.getAttribute("data-toggle-staff").split(":"); try { await request(`/staff/${id}`, { method: "PATCH", body: { isActive: act === "true" } }); selectTab("owner-staff"); } catch (e) { toast(e.message, "error"); } }));
  }

  // ==================== 13. OWNER SUBSCRIPTION & REAL BAKONG KHQR PAYMENT ====================
  async function renderOwnerSubscription(el) {
    const { active, pending, hasUsedPromo, bakongApiEnabled, usage, history } = (await request("/subscriptions/current")).data;
    if (hasUsedPromo || active) state.appliedPromo = null;

    el.innerHTML = `
      <div class="grid md:grid-cols-3 gap-4">
        <div class="bg-slate-900 text-white rounded-3xl p-6 space-y-2">
          <div class="text-xs font-bold text-slate-400 uppercase">Current Plan</div>
          <div class="text-3xl font-black ${active ? "text-emerald-400" : "text-amber-400"}">${active ? escapeHtml(active.plan_name) : (pending ? "Pending Payment" : "Inactive")}</div>
          <div class="text-xs text-slate-300">${active ? `Active until ${new Date(active.ends_at).toLocaleDateString()} • Ref: ${escapeHtml(active.transaction_ref)}` : "Complete Bakong KHQR payment below to activate."}</div>
        </div>
        <div class="bg-white rounded-3xl border border-slate-200 p-6 space-y-2"><div class="text-xs font-bold text-slate-500">Tables Usage</div><div class="text-2xl font-black">${usage.tablesUsed} / ${active?.max_tables || "Unlimited"}</div></div>
        <div class="bg-white rounded-3xl border border-slate-200 p-6 space-y-2"><div class="text-xs font-bold text-slate-500">Staff Accounts</div><div class="text-2xl font-black">${usage.staffUsed} / ${active?.max_staff || "Unlimited"}</div></div>
      </div>

      <!-- Active Pending Bakong KHQR Payment Box (When awaiting verification) -->
      ${pending ? `
        <div class="bg-white rounded-3xl border-2 border-amber-400 p-6 shadow-md grid lg:grid-cols-2 gap-6 items-center">
          <div class="rounded-3xl border border-slate-200 overflow-hidden text-center">
            <div class="khqr-red text-white py-2.5 font-black text-xs tracking-widest">KHQR • BAKONG PAYMENT</div>
            <div class="p-4 bg-white space-y-2.5">
              <div class="text-xs font-bold text-slate-500">${escapeHtml(pending.plan_name)} Plan (${pending.billing_months} mo) • ${escapeHtml(pending.merchantName || "MUT SORIYA")}</div>
              <div class="text-3xl font-black text-slate-900">${pending.currency === "KHR" ? khr(pending.amount_khr) : money(pending.amount_paid)}</div>
              <div class="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-1.5">Pay this EXACT amount (including cents) for instant automatic activation.</div>
              <img src="${pending.qrDataUrl}" alt="ABA KHQR" class="w-48 h-48 mx-auto rounded-xl border border-slate-200 p-1" />
              <div class="text-[11px] font-mono text-slate-500">${pending.bankAccountNumber ? `${escapeHtml(pending.acquiringBank || "ABA Bank")} • Acc: ${escapeHtml(pending.bankAccountNumber)} • ` : ""}Ref: ${escapeHtml(pending.transaction_ref)}</div>
              ${pending.abaPayLink ? `<a href="${escapeHtml(pending.abaPayLink)}" target="_blank" class="w-full py-2.5 px-4 rounded-xl bg-sky-700 hover:bg-sky-800 text-white font-extrabold text-xs inline-flex items-center justify-center gap-2 transition"><i data-lucide="smartphone" class="w-4 h-4"></i><span>Pay Directly in ABA Mobile</span><i data-lucide="external-link" class="w-3.5 h-3.5"></i></a>` : ""}
            </div>
          </div>
          <div class="space-y-4">
            <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-black uppercase">
              <i data-lucide="clock" class="w-3.5 h-3.5"></i><span>Pending Verification</span>
            </div>
            <h3 class="text-xl font-extrabold text-slate-900">Complete Payment to Unlock Your System</h3>
            <p class="text-xs text-slate-600 leading-relaxed">
              Scan this dynamic Bakong KHQR using Bakong, ABA Mobile, ACLEDA Mobile, or Wing.
              ${bakongApiEnabled ? "Automatic Bakong verification is active and checks every 5 seconds." : "After paying, upload your transfer receipt slip below so the platform admin can verify and activate your account."}
            </p>
            ${bakongApiEnabled ? `<button id="dashVerifyBakongBtn" class="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs inline-flex items-center justify-center gap-2"><i data-lucide="refresh-cw" class="w-4 h-4"></i><span>Check Bakong Payment Status Now</span></button>` : ""}
            ${pending.receipt_url
              ? `<div class="p-3.5 rounded-2xl bg-sky-50 border border-sky-200 text-xs text-sky-900 font-bold flex items-center justify-between gap-2"><span>Receipt slip submitted — awaiting Super Admin approval.</span><a href="${escapeHtml(pending.receipt_url)}" target="_blank" class="underline shrink-0">View Slip</a></div>`
              : `<form id="dashUploadReceiptForm" class="space-y-2.5 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                   <div class="text-xs font-extrabold text-slate-800">Upload Bakong Transfer Receipt Slip</div>
                   <input type="file" name="receipt" accept="image/jpeg,image/png,image/webp" required class="w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-900 file:text-white file:font-bold" />
                   <input type="text" name="paymentNotes" placeholder="Optional note (sender name / time)" class="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white" />
                   <button type="submit" class="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-orange-600 text-white font-extrabold text-xs">Submit Receipt for Approval</button>
                 </form>`}
          </div>
        </div>` : ""}

      <!-- Promo Code Bar (Available on 1st Subscription Month Only) -->
      ${!active && !hasUsedPromo ? `
        <div class="bg-white rounded-3xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <div class="w-10 h-10 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center shrink-0"><i data-lucide="tag" class="w-5 h-5"></i></div>
            <div>
              <div class="text-sm font-extrabold text-slate-900">${escapeHtml(t("promo_label"))}</div>
              <div class="text-xs text-slate-500">${state.appliedPromo ? `Active Promo: ${escapeHtml(state.appliedPromo.code)} (-${state.appliedPromo.discountPercent}% 1st month • Expires ${new Date(state.appliedPromo.expiresAt).toLocaleDateString()})` : "Enter a valid launch promo code to discount your first month."}</div>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <input id="dashPromoInput" value="${escapeHtml(state.appliedPromo?.code || "")}" placeholder="${escapeHtml(t("promo_placeholder"))}" class="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-mono uppercase font-bold w-48" />
            <button type="button" id="dashApplyPromoBtn" class="px-4 py-2 rounded-xl bg-slate-900 hover:bg-orange-600 text-white text-xs font-extrabold">${escapeHtml(t("promo_apply"))}</button>
            ${state.appliedPromo ? `<button type="button" id="dashRemovePromoBtn" class="px-3 py-2 rounded-xl bg-rose-50 text-rose-700 text-xs font-extrabold">${escapeHtml(t("promo_remove"))}</button>` : ""}
          </div>
        </div>` : ""}

      <!-- Plan Selector Cards -->
      <div class="grid md:grid-cols-3 gap-5">
        ${state.plans.map((rawP) => {
          const p = translatePlan(rawP);
          const isCurrent = active && active.plan_code === p.code;
          return `
          <div class="bg-white rounded-3xl border-2 ${isCurrent ? "border-emerald-500" : "border-slate-200"} p-6 flex flex-col justify-between space-y-4">
            <div class="space-y-2">
              <div class="flex items-center justify-between"><h3 class="text-lg font-extrabold">${escapeHtml(p.displayName)}</h3>${isCurrent ? `<span class="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[11px] font-black">${escapeHtml(t("status_active"))}</span>` : ""}</div>
              ${(() => {
                if (!state.appliedPromo) {
                  return `<div class="text-3xl font-black">${money(p.priceMonthly)}<span class="text-xs font-bold text-slate-400"> ${escapeHtml(t("saas_per_month"))}</span></div>
                          <div class="text-xs font-bold text-rose-600">${khr(p.priceKhr)} • ${escapeHtml(t("saas_via_bakong"))}</div>`;
                }
                const pct = state.appliedPromo.discountPercent;
                if (pct >= 100) {
                  return `<div class="text-xs font-bold text-slate-400 line-through">${money(p.priceMonthly)}</div>
                          <div class="text-3xl font-black text-emerald-600">$0.00 <span class="text-xs font-extrabold uppercase">FREE 1ST MO</span></div>
                          <div class="text-xs font-bold text-emerald-700">Promo: ${escapeHtml(state.appliedPromo.code)} (-100%)</div>`;
                }
                const rawUsd = p.priceMonthly * (1 - pct / 100);
                const dUsd = Math.max(0.01, Number(rawUsd.toFixed(2)));
                const dKhr = Math.max(100, Math.round(rawUsd * 4100));
                return `<div class="text-xs font-bold text-slate-400 line-through">${money(p.priceMonthly)}</div>
                        <div class="text-3xl font-black text-emerald-600">${money(dUsd)}<span class="text-xs font-bold text-slate-500"> (1st mo)</span></div>
                        <div class="text-xs font-bold text-rose-600">${khr(dKhr)} • Promo ${escapeHtml(state.appliedPromo.code)} (-${pct}%)</div>`;
              })()}
              <ul class="space-y-1.5 text-xs text-slate-600 pt-2">${(p.displayFeatures || []).map((f) => `<li class="flex items-start gap-1.5"><i data-lucide="check" class="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5"></i><span>${escapeHtml(f)}</span></li>`).join("")}</ul>
            </div>
            ${state.appliedPromo && state.appliedPromo.isFree
              ? `<button data-init-sub="${p.code}:USD" class="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow">${escapeHtml(t("promo_dash_activate_free"))}</button>`
              : `<div class="flex gap-2">
                   <button data-init-sub="${p.code}:USD" class="flex-1 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold">${escapeHtml(t("btn_pay_usd"))}</button>
                   <button data-init-sub="${p.code}:KHR" class="flex-1 py-2.5 rounded-xl khqr-red hover:opacity-95 text-white text-xs font-extrabold">${escapeHtml(t("btn_pay_khr"))}</button>
                 </div>`}
          </div>`;
        }).join("")}
      </div>

      <div class="bg-white rounded-3xl border border-slate-200 overflow-hidden">
        <div class="p-5 border-b border-slate-100 font-extrabold text-sm">Billing History</div>
        <table class="w-full text-xs text-left">
          <thead class="bg-slate-50 uppercase text-slate-500 font-extrabold"><tr><th class="px-5 py-3">Reference</th><th class="px-5 py-3">Plan</th><th class="px-5 py-3">Status</th><th class="px-5 py-3">Verified By</th><th class="px-5 py-3 text-right">Amount</th></tr></thead>
          <tbody class="divide-y divide-slate-100">${history.map((h) => `<tr><td class="px-5 py-3 font-mono font-bold">${escapeHtml(h.transaction_ref)}</td><td class="px-5 py-3 font-bold">${escapeHtml(h.plan_name)}</td><td class="px-5 py-3 uppercase font-black ${h.status === "active" ? "text-emerald-600" : h.status === "pending" ? "text-amber-600" : "text-slate-400"}">${escapeHtml(h.status)}</td><td class="px-5 py-3 text-slate-500">${escapeHtml(h.verified_by || "-")}</td><td class="px-5 py-3 text-right font-black">${h.currency === "KHR" ? khr(h.amount_khr) : money(h.amount_paid)}</td></tr>`).join("")}</tbody>
        </table>
      </div>`;

    if (pending) {
      const checkStatus = async () => {
        try {
          const r = await request(`/subscriptions/${pending.id}/status`);
          if (r.data?.paid) {
            clearTimers();
            toast("Payment auto-matched! Your restaurant workspace is now unlocked.", "success");
            await loadSession();
          }
        } catch (_e) {}
      };
      state.bakongPollInterval = setInterval(checkStatus, 4000);

      if (bakongApiEnabled) {
        document.getElementById("dashVerifyBakongBtn")?.addEventListener("click", async () => {
          try {
            const r = await request(`/subscriptions/${pending.id}/verify-bakong`, { method: "POST" });
            if (r.data?.paid) { clearTimers(); toast("Verified!", "success"); await loadSession(); }
            else toast(r.data?.message || "Waiting for payment", "info");
          } catch (err) { toast(err.message, "error"); }
        });
      }
    }

    document.getElementById("dashUploadReceiptForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await upload(`/subscriptions/${pending.id}/receipt`, new FormData(e.target));
        toast(res.message, "success");
        selectTab("owner-subscription");
      } catch (err) { toast(err.message, "error"); }
    });

    document.getElementById("dashApplyPromoBtn")?.addEventListener("click", async () => {
      const code = (document.getElementById("dashPromoInput")?.value || "").trim();
      if (!code) return toast("Enter a promo code first", "warning");
      try {
        const res = await request("/promos/validate", { method: "POST", body: { code, planCode: "pro", billingMonths: 1 } });
        state.appliedPromo = res.data;
        toast(res.message, "success");
        selectTab("owner-subscription");
      } catch (err) { state.appliedPromo = null; toast(err.message, "error"); }
    });

    document.getElementById("dashRemovePromoBtn")?.addEventListener("click", () => {
      state.appliedPromo = null;
      selectTab("owner-subscription");
    });

    el.querySelectorAll("[data-init-sub]").forEach((btn) => btn.addEventListener("click", async () => {
      const [planCode, currency] = btn.getAttribute("data-init-sub").split(":");
      try {
        const res = await request("/subscriptions/initiate", {
          method: "POST",
          body: { planCode, billingMonths: 1, currency, promoCode: state.appliedPromo ? state.appliedPromo.code : "" }
        });
        toast(res.message, "success");
        if (res.data?.activatedImmediately) {
          state.appliedPromo = null;
          await loadSession();
          return;
        }
        await loadSession();
        selectTab("owner-subscription");
      } catch (err) { toast(err.message, "error"); }
    }));
  }

  // ==================== 14. RESTAURANT PROFILE & BAKONG KHQR SETTINGS ====================
  function detectBankPreset(r) {
    const id = String(r.bakong_account_id || "").toLowerCase(), hasAcc = Boolean(r.khqr_bank_account);
    if (!hasAcc) return "bakong";
    if (id === "abaakhppxxx@abaa") return "aba";
    if (id === "aclbkhppxxx@aclb") return "acleda";
    if (id === "wingkhppxxx@wing") return "wing";
    if (id === "chmbkhppxxx@chmb") return "chipmong";
    if (id === "cadikhppxxx@cadi") return "canadia";
    return "custom_bank";
  }

  function renderOwnerSettings(el) {
    const r = state.me.restaurant || {}, currentPreset = detectBankPreset(r);
    const PRESETS = { aba: { tag: "29", id: "abaakhppxxx@abaa", bank: "ABA Bank" }, acleda: { tag: "29", id: "aclbkhppxxx@aclb", bank: "ACLEDA Bank" }, wing: { tag: "29", id: "wingkhppxxx@wing", bank: "Wing Bank" }, chipmong: { tag: "29", id: "chmbkhppxxx@chmb", bank: "Chip Mong Bank" }, canadia: { tag: "29", id: "cadikhppxxx@cadi", bank: "Canadia Bank" } };

    el.innerHTML = `
      <div class="grid lg:grid-cols-3 gap-6 items-start">
        <form id="restSettingsForm" class="lg:col-span-2 bg-white rounded-3xl border border-slate-200 p-6 space-y-5">
          <div class="space-y-4">
            <h2 class="font-extrabold text-base text-slate-900">Public Storefront Profile</h2>
            <div class="grid sm:grid-cols-2 gap-4">
              <div><label class="block text-xs font-bold text-slate-600 mb-1">Restaurant Name</label><input name="name" value="${escapeHtml(r.name)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
              <div><label class="block text-xs font-bold text-slate-600 mb-1">Phone</label><input name="phone" value="${escapeHtml(r.phone)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
            </div>
            <div><label class="block text-xs font-bold text-slate-600 mb-1">Tagline</label><input name="tagline" value="${escapeHtml(r.tagline)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
            <div><label class="block text-xs font-bold text-slate-600 mb-1">Short Summary</label><textarea name="description" rows="2" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm">${escapeHtml(r.description)}</textarea></div>
            <div class="grid sm:grid-cols-2 gap-4">
              <div><label class="block text-xs font-bold text-slate-600 mb-1">Opening Hours</label><input name="openingHours" value="${escapeHtml(r.opening_hours)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
              <div><label class="block text-xs font-bold text-slate-600 mb-1">Email</label><input name="email" value="${escapeHtml(r.email)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
            </div>
            <div><label class="block text-xs font-bold text-slate-600 mb-1">Address</label><input name="address" value="${escapeHtml(r.address)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
            <div class="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div class="text-xs font-extrabold text-slate-900 inline-flex items-center gap-1.5"><i data-lucide="map-pin" class="w-3.5 h-3.5 text-orange-600"></i><span>Restaurant Map Location (Shown on Public Contact Page)</span></div>
                  <div class="text-[11px] text-slate-500">Tap the map or drag the pin to place your restaurant, or paste a Google Maps share link.</div>
                </div>
                <div class="flex flex-wrap items-center gap-1.5">
                  <button type="button" id="ownerUseGpsBtn" class="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-orange-600 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition"><i data-lucide="locate-fixed" class="w-3.5 h-3.5"></i><span>Use My GPS</span></button>
                  <a id="ownerGoogleMapsPreviewLink" href="${escapeHtml(r.google_maps_url || (r.latitude && r.longitude ? `https://www.google.com/maps?q=${r.latitude},${r.longitude}` : "#"))}" target="_blank" rel="noopener" class="${(r.google_maps_url || (r.latitude && r.longitude)) ? "" : "hidden"} px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-extrabold inline-flex items-center gap-1 transition"><span>Google Maps</span><i data-lucide="external-link" class="w-3 h-3"></i></a>
                </div>
              </div>
              <div id="ownerLocationMapCanvas" class="w-full h-56 rounded-2xl border border-slate-200 overflow-hidden z-0"></div>
              <div class="grid sm:grid-cols-3 gap-3">
                <div><label class="block text-[11px] font-bold text-slate-600 mb-1">Latitude</label><input id="ownerLatInput" name="latitude" type="number" step="any" value="${escapeHtml(r.latitude ?? "")}" placeholder="11.5564" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono" /></div>
                <div><label class="block text-[11px] font-bold text-slate-600 mb-1">Longitude</label><input id="ownerLngInput" name="longitude" type="number" step="any" value="${escapeHtml(r.longitude ?? "")}" placeholder="104.9282" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono" /></div>
                <div><label class="block text-[11px] font-bold text-slate-600 mb-1">Google Maps Link (optional)</label><input id="ownerMapsUrlInput" name="googleMapsUrl" value="${escapeHtml(r.google_maps_url || "")}" placeholder="https://maps.app.goo.gl/..." class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs" /></div>
              </div>
            </div>
          </div>

          <div class="border-t border-slate-100 pt-5 space-y-4">
            <div><span class="px-2.5 py-1 rounded-full bg-rose-100 text-rose-700 text-[10px] font-black uppercase">Bakong & Bank KHQR</span><h2 class="font-extrabold text-base text-slate-900 mt-1">Cashier POS Receiving Account</h2><p class="text-xs text-slate-500 mt-0.5">Configure your Bakong Wallet ID (e.g. <code class="font-mono">name@bkrt</code>) or direct ABA/ACLEDA bank account, or import your Receive QR image.</p></div>
            <div class="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div><div class="text-xs font-extrabold text-slate-900">Import Existing Bakong / ABA / ACLEDA QR</div><div class="text-[11px] text-slate-500">Upload your Receive QR screenshot to auto-fill all fields accurately.</div></div>
                <label class="cursor-pointer px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-orange-600 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0"><i data-lucide="upload" class="w-3.5 h-3.5"></i><span>Upload QR Image</span><input type="file" id="importKhqrImageInput" accept="image/*" class="hidden" /></label>
              </div>
              <div id="hiddenQrFileDecoder" class="hidden"></div>
              <div class="flex gap-2"><input type="text" id="pasteKhqrStringInput" placeholder="Or paste raw KHQR string (000201...)" class="flex-1 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-mono" /><button type="button" id="decodeKhqrStringBtn" class="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-extrabold">Auto-Fill</button></div>
            </div>
            <div class="grid sm:grid-cols-2 gap-4">
              <div><label class="block text-xs font-bold text-slate-600 mb-1">Receiving Method</label><select id="bankPresetSelect" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold bg-white"><option value="bakong" ${currentPreset === "bakong" ? "selected" : ""}>Bakong Wallet ID (username@bkrt)</option><option value="aba" ${currentPreset === "aba" ? "selected" : ""}>ABA Bank (Direct Account)</option><option value="acleda" ${currentPreset === "acleda" ? "selected" : ""}>ACLEDA Bank (Direct Account)</option><option value="wing" ${currentPreset === "wing" ? "selected" : ""}>Wing Bank</option><option value="chipmong" ${currentPreset === "chipmong" ? "selected" : ""}>Chip Mong Bank</option><option value="canadia" ${currentPreset === "canadia" ? "selected" : ""}>Canadia Bank</option><option value="custom_bank" ${currentPreset === "custom_bank" ? "selected" : ""}>Other Bank / Imported</option></select></div>
              <div id="bankAccountFieldWrap" class="${currentPreset === "bakong" ? "hidden" : ""}"><label class="block text-xs font-bold text-slate-600 mb-1">Bank Account Number</label><input name="khqrBankAccount" id="setBankAccount" value="${escapeHtml(r.khqr_bank_account || "")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono font-bold" /></div>
            </div>
            <div class="grid sm:grid-cols-3 gap-4">
              <div><label class="block text-xs font-bold text-slate-600 mb-1">Bakong / Bank ID (Tag 00)</label><input name="bakongAccountId" id="setBakongId" value="${escapeHtml(r.bakong_account_id || "")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-mono" /></div>
              <div><label class="block text-xs font-bold text-slate-600 mb-1">Acquiring Bank (Tag 02)</label><input name="khqrAcquiringBank" id="setAcqBank" value="${escapeHtml(r.khqr_acquiring_bank || "")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
              <div><label class="block text-xs font-bold text-slate-600 mb-1">KHQR Type</label><select name="khqrTag" id="setKhqrTag" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold"><option value="29" ${(r.khqr_tag || "29") === "29" ? "selected" : ""}>Individual (Tag 29)</option><option value="30" ${r.khqr_tag === "30" ? "selected" : ""}>Merchant (Tag 30)</option></select></div>
            </div>
            <div class="grid sm:grid-cols-3 gap-4">
              <div><label class="block text-xs font-bold text-slate-600 mb-1">Account Holder Name</label><input name="khqrMerchantName" id="setKhqrName" maxlength="25" value="${escapeHtml(r.khqr_merchant_name || r.name || "")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
              <div><label class="block text-xs font-bold text-slate-600 mb-1">Currency</label><select name="khqrCurrency" id="setKhqrCurrency" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold"><option value="KHR" ${(r.khqr_currency || "KHR") === "KHR" ? "selected" : ""}>KHR</option><option value="USD" ${r.khqr_currency === "USD" ? "selected" : ""}>USD</option></select></div>
              <div><label class="block text-xs font-bold text-slate-600 mb-1">USD to KHR Rate</label><input name="khrExchangeRate" type="number" min="100" value="${escapeHtml(r.khr_exchange_rate || 4100)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
            </div>
            <input type="hidden" name="khqrMerchantCity" id="setKhqrCity" value="${escapeHtml(r.khqr_merchant_city || "Phnom Penh")}" />
          </div>
          <div class="flex flex-wrap gap-3 pt-2">
            <button type="submit" class="px-6 py-3 rounded-2xl bg-slate-900 hover:bg-orange-600 text-white font-extrabold text-xs">${escapeHtml(t("btn_save_profile"))}</button>
            <button type="button" id="previewKhqrBtn" class="px-5 py-3 rounded-2xl khqr-red hover:opacity-95 text-white font-extrabold text-xs">${escapeHtml(t("btn_test_khqr"))}</button>
          </div>
        </form>

        <div class="bg-white rounded-3xl border border-slate-200 p-5 space-y-3 text-center">
          <div class="text-xs font-black uppercase tracking-wider text-slate-500">Live KHQR Preview</div>
          <div id="settingsKhqrPreviewBox" class="rounded-3xl border border-slate-200 overflow-hidden"><div class="khqr-red text-white py-2 font-black text-xs tracking-widest">KHQR</div><div class="p-5 text-xs text-slate-400 font-semibold">Click Test Generate KHQR to verify scanning with Bakong, ABA, or ACLEDA Mobile.</div></div>
        </div>
      </div>`;

    const presetSel = document.getElementById("bankPresetSelect"), accWrap = document.getElementById("bankAccountFieldWrap"), bakongIdEl = document.getElementById("setBakongId"), bankAccEl = document.getElementById("setBankAccount"), acqBankEl = document.getElementById("setAcqBank"), tagEl = document.getElementById("setKhqrTag");
    presetSel.addEventListener("change", () => {
      const v = presetSel.value;
      if (v === "bakong") { accWrap.classList.add("hidden"); bankAccEl.value = ""; acqBankEl.value = ""; tagEl.value = "29"; }
      else { accWrap.classList.remove("hidden"); if (PRESETS[v]) { bakongIdEl.value = PRESETS[v].id; acqBankEl.value = PRESETS[v].bank; tagEl.value = PRESETS[v].tag; } }
    });

    async function applyDecodedKhqr(rawText) {
      try {
        const d = (await request("/qr/khqr/decode", { method: "POST", body: { qrString: rawText } })).data;
        bakongIdEl.value = d.bakongAccountId || ""; bankAccEl.value = d.bankAccountNumber || ""; acqBankEl.value = d.acquiringBank || ""; tagEl.value = d.merchantTag || "29";
        if (d.merchantName) document.getElementById("setKhqrName").value = d.merchantName;
        if (d.merchantCity) document.getElementById("setKhqrCity").value = d.merchantCity;
        if (d.currency) document.getElementById("setKhqrCurrency").value = d.currency;
        const det = detectBankPreset({ bakong_account_id: d.bakongAccountId, khqr_bank_account: d.bankAccountNumber });
        presetSel.value = det; accWrap.classList.toggle("hidden", det === "bakong");
        toast("KHQR settings imported. Click Save or Test Generate.", "success");
        document.getElementById("previewKhqrBtn").click();
      } catch (err) { toast(err.message, "error"); }
    }

    document.getElementById("importKhqrImageInput").addEventListener("change", async (e) => {
      const file = e.target.files?.[0]; if (!file) return;
      try { const scanner = new window.Html5Qrcode("hiddenQrFileDecoder"); const decoded = await scanner.scanFile(file, false); scanner.clear(); document.getElementById("pasteKhqrStringInput").value = decoded; await applyDecodedKhqr(decoded); }
      catch (_err) { toast("Could not decode QR from image. Try cropping closer to the QR square.", "error"); }
      e.target.value = "";
    });
    document.getElementById("decodeKhqrStringBtn").addEventListener("click", () => { const raw = document.getElementById("pasteKhqrStringInput").value.trim(); if (raw) applyDecodedKhqr(raw); });
    // Interactive Restaurant Location Map Picker (Leaflet + OpenStreetMap)
    (function initOwnerMap() {
      const mapEl = document.getElementById("ownerLocationMapCanvas");
      const latIn = document.getElementById("ownerLatInput");
      const lngIn = document.getElementById("ownerLngInput");
      const urlIn = document.getElementById("ownerMapsUrlInput");
      const previewLink = document.getElementById("ownerGoogleMapsPreviewLink");
      if (!mapEl || !window.L) return;

      const hasCoords = r.latitude !== null && r.latitude !== undefined && r.latitude !== "" && r.longitude !== null && r.longitude !== undefined && r.longitude !== "";
      const startLat = hasCoords && Number.isFinite(Number(r.latitude)) ? Number(r.latitude) : 11.5564;
      const startLng = hasCoords && Number.isFinite(Number(r.longitude)) ? Number(r.longitude) : 104.9282;

      const map = window.L.map(mapEl).setView([startLat, startLng], hasCoords ? 15 : 13);
      window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap"
      }).addTo(map);
      const marker = window.L.marker([startLat, startLng], { draggable: true }).addTo(map);

      const syncOwnerCoords = (lat, lng, pan = true) => {
        const nLat = Number(lat), nLng = Number(lng);
        if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return;
        if (latIn) latIn.value = nLat.toFixed(6);
        if (lngIn) lngIn.value = nLng.toFixed(6);
        marker.setLatLng([nLat, nLng]);
        if (pan) map.setView([nLat, nLng], Math.max(map.getZoom(), 15));
        if (previewLink) {
          previewLink.href = (urlIn && urlIn.value.trim()) ? urlIn.value.trim() : `https://www.google.com/maps?q=${nLat.toFixed(6)},${nLng.toFixed(6)}`;
          previewLink.classList.remove("hidden");
        }
      };

      marker.on("dragend", () => { const p = marker.getLatLng(); syncOwnerCoords(p.lat, p.lng, false); });
      map.on("click", (ev) => syncOwnerCoords(ev.latlng.lat, ev.latlng.lng, false));
      const onManual = () => {
        const la = Number(latIn?.value), lo = Number(lngIn?.value);
        if (Number.isFinite(la) && Number.isFinite(lo)) syncOwnerCoords(la, lo, true);
      };
      latIn?.addEventListener("change", onManual);
      lngIn?.addEventListener("change", onManual);
      urlIn?.addEventListener("input", () => {
        if (!previewLink) return;
        const u = urlIn.value.trim();
        if (u) { previewLink.href = u; previewLink.classList.remove("hidden"); }
      });
      document.getElementById("ownerUseGpsBtn")?.addEventListener("click", () => {
        if (!navigator.geolocation) return toast("GPS not supported in this browser", "warning");
        toast("Detecting GPS location...", "info");
        navigator.geolocation.getCurrentPosition(
          (pos) => { syncOwnerCoords(pos.coords.latitude, pos.coords.longitude, true); toast("Restaurant GPS pin updated", "success"); },
          () => toast("Could not detect GPS. Tap the map to place your pin.", "warning"),
          { enableHighAccuracy: true, timeout: 10000 }
        );
      });
      setTimeout(() => map.invalidateSize(), 150);
    })();

    document.getElementById("restSettingsForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      if (presetSel.value === "bakong") { body.khqrBankAccount = ""; body.khqrAcquiringBank = ""; }
      try { await request("/restaurants/current", { method: "PATCH", body }); toast("Profile & KHQR settings saved", "success"); await loadSession(); } catch (err) { toast(err.message, "error"); }
    });
    document.getElementById("previewKhqrBtn").addEventListener("click", async () => {
      const box = document.getElementById("settingsKhqrPreviewBox"), curr = document.getElementById("setKhqrCurrency").value, isBakong = presetSel.value === "bakong";
      try {
        const k = (await request("/qr/khqr/preview", { method: "POST", body: { merchantTag: tagEl.value, bakongAccountId: bakongIdEl.value.trim(), bankAccountNumber: isBakong ? "" : bankAccEl.value.trim(), acquiringBank: isBakong ? "" : acqBankEl.value.trim(), merchantName: document.getElementById("setKhqrName").value.trim(), merchantCity: document.getElementById("setKhqrCity").value.trim(), currency: curr, amount: curr === "KHR" ? 4100 : 1.0 } })).data;
        box.innerHTML = `<div class="khqr-red text-white py-2 font-black text-xs tracking-widest">KHQR • LIVE TEST</div><div class="p-4 bg-white space-y-2"><div class="text-xs font-bold text-slate-500">${escapeHtml(k.merchantName)} (${escapeHtml(k.merchantCity)})</div><div class="text-xl font-black text-slate-900">${formatKhqrAmount(k.amount, k.currency)}</div><img src="${k.qrDataUrl}" class="w-44 h-44 mx-auto rounded-xl border border-slate-100 p-1" /><div class="text-[11px] font-mono text-slate-600 font-bold">${escapeHtml(k.bankAccountNumber ? `${k.acquiringBank || "Bank"} • ${k.bankAccountNumber}` : k.bakongAccountId)}</div></div>`;
        toast("KHQR preview generated", "success");
      } catch (err) { toast(err.message, "error"); }
    });
  }

  // ==================== GLOBAL EVENTS ====================
  function bindEvents() {
    document.getElementById("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = document.getElementById("loginSubmitBtn"); btn.disabled = true;
      try {
        const res = await request("/auth/login", { method: "POST", skipAuth: true, body: { email: document.getElementById("loginEmail").value.trim(), password: document.getElementById("loginPassword").value } });
        setToken(res.data.token); setStoredUser(res.data.user);
        toast(`Welcome, ${res.data.user.name}`, "success"); state.activeTab = ""; await loadSession();
      } catch (err) { toast(err.message, "error"); } finally { btn.disabled = false; }
    });

    document.addEventListener("click", (e) => {
      const tb = e.target.closest("[data-tab]"); if (tb) return selectTab(tb.getAttribute("data-tab"));
      const jp = e.target.closest("[data-tab-jump]"); if (jp) return selectTab(jp.getAttribute("data-tab-jump"));
    });

    document.getElementById("goSubscribeTabBtn")?.addEventListener("click", () => selectTab("owner-subscription"));
    document.getElementById("copyLiveWebsiteBtn")?.addEventListener("click", async () => {
      const txt = document.getElementById("liveWebsiteUrlText")?.textContent || "";
      if (!txt) return;
      try { await navigator.clipboard.writeText(txt); toast("Restaurant website link copied", "success"); } catch (_e) { toast(txt, "info"); }
    });
    document.getElementById("refreshWorkspaceBtn")?.addEventListener("click", () => selectTab(state.activeTab));
    document.getElementById("excelImportFileInput")?.addEventListener("change", (e) => {
      const f = e.target.files?.[0];
      if (f) handleExcelFileSelected(f);
    });
    document.addEventListener("click", (e) => {
      const dlBtn = e.target.closest("[data-dl-excel]");
      if (dlBtn) { triggerExcelDownload(dlBtn.getAttribute("data-dl-excel")); return; }
      const impBtn = e.target.closest("[data-imp-excel]");
      if (impBtn) { openExcelImportPicker(impBtn.getAttribute("data-imp-excel")); return; }
    });
    const mobBtn = document.getElementById("mobileMenuBtn");
    const mobClose = document.getElementById("closeMobileSidebarBtn");
    const mobSide = document.getElementById("dashSidebar");
    const mobBack = document.getElementById("mobileSidebarBackdrop");
    const toggleMob = (open) => {
      if (!mobSide || !mobBack) return;
      mobSide.classList.toggle("-translate-x-full", !open);
      mobBack.classList.toggle("hidden", !open);
    };
    mobBtn?.addEventListener("click", () => toggleMob(true));
    mobClose?.addEventListener("click", () => toggleMob(false));
    mobBack?.addEventListener("click", () => toggleMob(false));
    document.getElementById("sidebarNav")?.addEventListener("click", (e) => {
      if (window.innerWidth < 1024 && e.target.closest("button")) toggleMob(false);
    });
    document.getElementById("logoutBtn")?.addEventListener("click", () => { clearSession(); state.me = null; state.activeTab = ""; toast("Signed out", "info"); showLogin(); });
    document.getElementById("closePosModalBtn")?.addEventListener("click", () => { const m = document.getElementById("posCheckoutModal"); m.classList.add("hidden"); m.classList.remove("flex"); });
    document.getElementById("closeReceiptBtn")?.addEventListener("click", () => { const m = document.getElementById("receiptModal"); m.classList.add("hidden"); m.classList.remove("flex"); });
    document.getElementById("closeQrSheetBtn")?.addEventListener("click", () => { const m = document.getElementById("qrSheetModal"); m.classList.add("hidden"); m.classList.remove("flex"); });
    document.getElementById("closeEditMenuBtn")?.addEventListener("click", () => { const m = document.getElementById("editMenuModal"); m.classList.add("hidden"); m.classList.remove("flex"); });
    document.getElementById("triggerPrintQrSheetBtn")?.addEventListener("click", () => { document.body.classList.add("printing-qr-sheet"); window.print(); setTimeout(() => document.body.classList.remove("printing-qr-sheet"), 500); });
  }

  applyDomTranslations();
  onLangChange(() => { if (state.me) { renderSidebarNav(); selectTab(state.activeTab); } });
  bindEvents();
  loadSession();
})();
