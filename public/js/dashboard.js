(() => {
  const {
    request,
    getToken,
    setToken,
    setStoredUser,
    clearSession,
    money,
    escapeHtml,
    toast,
    formatTimeAgo
  } = window.KamongAPI;
  const { t, applyDomTranslations, onChange: onLangChange } = window.KamongI18n;

  const state = {
    me: null,
    activeTab: "",
    plans: [],
    menuCache: [],
    charts: [],
    kdsInterval: null
  };

  const ROLE_TABS = {
    super_admin: [{ id: "admin-overview", labelKey: "tab_admin_overview", icon: "globe" }],
    owner: [
      { id: "owner-overview", labelKey: "tab_owner_overview", icon: "bar-chart-3" },
      { id: "kitchen-queue", labelKey: "tab_kitchen_queue", icon: "flame" },
      { id: "cashier-pos", labelKey: "tab_cashier_pos", icon: "receipt" },
      { id: "owner-menu", labelKey: "tab_owner_menu", icon: "utensils" },
      { id: "owner-tables", labelKey: "tab_owner_tables", icon: "qr-code" },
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
    kitchen: [{ id: "kitchen-queue", labelKey: "tab_kitchen_queue", icon: "flame" }]
  };

  const tabLabel = (tab) => (tab ? t(tab.labelKey, tab.id) : "Dashboard");

  function renderOrderFulfillmentHtml(o) {
    if (o.orderType === "dine_in") return `<div class="text-xs font-extrabold text-orange-600">🍽️ Table ${escapeHtml(o.tableNumber)}</div>`;
    const isDeliv = o.fulfillmentType === "delivery";
    const mapUrl = o.deliveryLat && o.deliveryLng ? `https://www.google.com/maps?q=${o.deliveryLat},${o.deliveryLng}` : "";
    return `
      <div class="space-y-1 mt-1">
        <div class="text-xs font-extrabold ${isDeliv ? "text-sky-700" : "text-emerald-700"}">
          ${isDeliv ? "🛵 DELIVERY" : "🛍️ PICKUP"} • ${escapeHtml(o.customerName)} ${o.customerPhone ? `(${escapeHtml(o.customerPhone)})` : ""}
        </div>
        ${o.deliveryAddress || o.deliverySangkat || o.deliveryNotes || mapUrl ? `<div class="p-2 rounded-xl bg-sky-50 border border-sky-200 text-[11px] text-sky-900 space-y-0.5">
          ${o.deliveryAddress || o.deliverySangkat ? `<div><strong>📍</strong> ${escapeHtml(o.deliveryAddress)} ${o.deliverySangkat ? "• " + escapeHtml(o.deliverySangkat) : ""}</div>` : ""}
          ${o.deliveryNotes ? `<div class="text-sky-700">📝 ${escapeHtml(o.deliveryNotes)}</div>` : ""}
          ${mapUrl ? `<a href="${mapUrl}" target="_blank" class="inline-block mt-1 px-2 py-0.5 rounded-lg bg-sky-600 text-white font-extrabold hover:bg-sky-700">${escapeHtml(t("pos_open_maps"))}</a>` : ""}
        </div>` : ""}
      </div>`;
  }


  function getOrigin() {
    return window.location.origin;
  }

  function formatKhqrAmount(amount, currency) {
    if (currency === "KHR") return `${Number(amount || 0).toLocaleString()} KHR`;
    return money(amount);
  }

  function destroyCharts() {
    state.charts.forEach((c) => {
      try { c.destroy(); } catch (_e) {}
    });
    state.charts = [];
  }

  function clearKdsTimer() {
    if (state.kdsInterval) {
      clearInterval(state.kdsInterval);
      state.kdsInterval = null;
    }
  }

  // ==================== AUTH & BOOTSTRAP ====================
  async function loadSession() {
    if (!getToken()) {
      showLogin();
      return;
    }
    try {
      const [meRes, plansRes] = await Promise.all([
        request("/auth/me"),
        request("/plans", { skipAuth: true })
      ]);
      state.me = meRes.data;
      state.plans = plansRes.data || [];
      showDashboard();
    } catch (_err) {
      clearSession();
      showLogin();
    }
  }

  function showLogin() {
    clearKdsTimer();
    document.getElementById("loginScreen").classList.remove("hidden");
    document.getElementById("dashboardShell").classList.add("hidden");
    if (window.lucide) window.lucide.createIcons();
  }

  function showDashboard() {
    const me = state.me;
    document.getElementById("loginScreen").classList.add("hidden");
    document.getElementById("dashboardShell").classList.remove("hidden");

    document.getElementById("sidebarUserName").textContent = me.name;
    document.getElementById("sidebarUserEmail").textContent = me.email;
    document.getElementById("sidebarRoleBadge").textContent = me.role.replace("_", " ");
    document.getElementById("sidebarRestaurantName").textContent =
      me.restaurant ? me.restaurant.name : "Kamong SaaS HQ";

    const storefrontLink = document.getElementById("viewStorefrontLink");
    storefrontLink.href = me.restaurant ? `/?restaurant=${encodeURIComponent(me.restaurant.slug)}` : "/";

    const planBox = document.getElementById("sidebarPlanBox");
    const gateBanner = document.getElementById("subscriptionGateBanner");
    const trialBanner = document.getElementById("trialCountdownBanner");
    if (me.role === "super_admin") {
      planBox.classList.add("hidden"); gateBanner.classList.add("hidden"); trialBanner.classList.add("hidden");
    } else {
      planBox.classList.remove("hidden");
      if (me.subscription) {
        const isTrial = me.subscription.status === "trial";
        document.getElementById("sidebarPlanName").textContent = isTrial ? `${me.subscription.plan_name} (7d Trial)` : me.subscription.plan_name;
        document.getElementById("sidebarPlanName").className = isTrial ? "font-black text-amber-300" : "font-black text-emerald-400";
        document.getElementById("sidebarPlanExpiry").textContent = isTrial ? `${me.subscription.days_remaining || 0} day(s) left • Free Trial` : "Valid until " + new Date(me.subscription.ends_at).toLocaleDateString();
        gateBanner.classList.add("hidden");
        if (isTrial && me.role === "owner") {
          trialBanner.classList.remove("hidden");
          document.getElementById("trialCountdownText").textContent = `You have ${me.subscription.days_remaining || 0} day(s) remaining on your free Pro Trial (ends ${new Date(me.subscription.ends_at).toLocaleDateString()}).`;
        } else trialBanner.classList.add("hidden");
      } else {
        document.getElementById("sidebarPlanName").textContent = "Inactive";
        document.getElementById("sidebarPlanName").className = "font-black text-rose-400";
        document.getElementById("sidebarPlanExpiry").textContent = "Trial / Plan required";
        gateBanner.classList.remove("hidden"); trialBanner.classList.add("hidden");
      }
    }

    renderSidebarNav();

    const tabs = ROLE_TABS[me.role] || [];
    if (me.requiresSubscription && me.role === "owner") {
      selectTab("owner-subscription");
    } else if (!state.activeTab || !tabs.some((t) => t.id === state.activeTab)) {
      selectTab(tabs[0]?.id || "");
    } else {
      selectTab(state.activeTab);
    }
  }

  function renderSidebarNav() {
    const nav = document.getElementById("sidebarNav");
    const tabs = ROLE_TABS[state.me.role] || [];
    nav.innerHTML = tabs
      .map(
        (t) => `
      <button data-tab="${t.id}" class="sidebar-tab-btn w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold transition ${
        state.activeTab === t.id
          ? "bg-orange-500 text-white shadow-md"
          : "text-slate-300 hover:bg-slate-800 hover:text-white"
      }">
        <i data-lucide="${t.icon}" class="w-4 h-4 shrink-0"></i>
        <span>${escapeHtml(tabLabel(t))}</span>
      </button>`
      )
      .join("");
    if (window.lucide) window.lucide.createIcons();
  }

  async function selectTab(tabId) {
    state.activeTab = tabId;
    clearKdsTimer();
    destroyCharts();
    renderSidebarNav();

    const tabs = ROLE_TABS[state.me.role] || [];
    const tabMeta = tabs.find((t) => t.id === tabId);
    document.getElementById("workspaceTitle").textContent = tabLabel(tabMeta);
    document.getElementById("workspaceSubtitle").textContent = state.me.restaurant
      ? `${state.me.restaurant.name} • Logged in as ${state.me.name} (${state.me.role})`
      : `Kamong Platform Super Admin • ${state.me.name}`;

    const container = document.getElementById("workspaceContent");
    container.innerHTML = `<div class="bg-white rounded-3xl border border-slate-200 p-10 text-center text-sm font-bold text-slate-400">Loading live data from PostgreSQL...</div>`;

    try {
      switch (tabId) {
        case "admin-overview":
          await renderAdminOverview(container);
          break;
        case "owner-overview":
          await renderOwnerOverview(container);
          break;
        case "kitchen-queue":
          await renderKitchenQueue(container);
          state.kdsInterval = setInterval(() => {
            if (state.activeTab === "kitchen-queue") renderKitchenQueue(container, true);
          }, 8000);
          break;
        case "cashier-pos":
          await renderCashierPos(container);
          break;
        case "sales-history":
          await renderSalesHistory(container);
          break;
        case "owner-menu":
          await renderOwnerMenu(container);
          break;
        case "owner-tables":
          await renderOwnerTables(container);
          break;
        case "owner-inventory":
          await renderOwnerInventory(container);
          break;
        case "owner-expenses":
          await renderOwnerExpenses(container);
          break;
        case "owner-reservations":
          await renderReservationsInbox(container);
          break;
        case "owner-staff":
          await renderOwnerStaff(container);
          break;
        case "owner-subscription":
          await renderOwnerSubscription(container);
          break;
        case "owner-settings":
          renderOwnerSettings(container);
          break;
        default:
          container.innerHTML = `<div class="p-6 text-slate-500">Select a section from the sidebar.</div>`;
      }
    } catch (err) {
      if (err.code === "PLAN_UPGRADE_REQUIRED" || err.code === "SUBSCRIPTION_REQUIRED") {
        container.innerHTML = renderUpgradeGateCard(err.message);
      } else {
        container.innerHTML = `<div class="bg-rose-50 border border-rose-200 rounded-3xl p-6 text-rose-700 font-bold text-sm">${escapeHtml(err.message)}</div>`;
      }
    }
    if (window.lucide) window.lucide.createIcons();
  }

  function renderUpgradeGateCard(message) {
    return `
      <div class="bg-white rounded-3xl border-2 border-amber-300 p-8 text-center max-w-xl mx-auto space-y-4 shadow-sm">
        <div class="w-14 h-14 mx-auto rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center">
          <i data-lucide="lock" class="w-7 h-7"></i>
        </div>
        <h2 class="text-xl font-extrabold text-slate-900">Plan Upgrade Required</h2>
        <p class="text-sm text-slate-600">${escapeHtml(message)}</p>
        ${
          state.me.role === "owner"
            ? `<button data-tab-jump="owner-subscription" class="px-6 py-3 rounded-2xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-sm">Manage Subscription Package →</button>`
            : `<p class="text-xs text-slate-400">Please ask your restaurant Owner to activate or upgrade the subscription plan.</p>`
        }
      </div>`;
  }

  // ==================== 1. SUPER ADMIN VIEW ====================
  async function renderAdminOverview(el) {
    const res = await request("/admin/overview");
    const { kpis, restaurants } = res.data;

    el.innerHTML = `
      <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="bg-white rounded-3xl p-5 border border-slate-200">
          <div class="text-xs font-bold text-slate-500">Total Restaurants</div>
          <div class="text-3xl font-black text-slate-900 mt-1">${kpis.totalRestaurants}</div>
        </div>
        <div class="bg-white rounded-3xl p-5 border border-slate-200">
          <div class="text-xs font-bold text-slate-500">Active Subscribers</div>
          <div class="text-3xl font-black text-emerald-600 mt-1">${kpis.activeSubscribers}</div>
        </div>
        <div class="bg-white rounded-3xl p-5 border border-slate-200">
          <div class="text-xs font-bold text-slate-500">Monthly Recurring Revenue (MRR)</div>
          <div class="text-3xl font-black text-orange-600 mt-1">${money(kpis.monthlyRecurringRevenue)}</div>
        </div>
        <div class="bg-white rounded-3xl p-5 border border-slate-200">
          <div class="text-xs font-bold text-slate-500">Platform Paid GMV (${kpis.totalPaidOrders} orders)</div>
          <div class="text-3xl font-black text-slate-900 mt-1">${money(kpis.platformGmv)}</div>
        </div>
      </div>

      <div class="bg-white rounded-3xl border border-slate-200 overflow-hidden">
        <div class="p-5 border-b border-slate-100 flex items-center justify-between">
          <h2 class="font-extrabold text-base">Tenant Restaurants & Subscription Status</h2>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-sm text-left">
            <thead class="bg-slate-50 text-xs uppercase text-slate-500 font-extrabold">
              <tr>
                <th class="px-5 py-3">Restaurant</th>
                <th class="px-5 py-3">Plan</th>
                <th class="px-5 py-3">Tables / Staff / Orders</th>
                <th class="px-5 py-3">Subscription</th>
                <th class="px-5 py-3">Account</th>
                <th class="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${restaurants
                .map(
                  (r) => `
                <tr>
                  <td class="px-5 py-3.5">
                    <div class="font-extrabold text-slate-900">${escapeHtml(r.name)}</div>
                    <div class="text-xs text-slate-400 font-mono">/${escapeHtml(r.slug)} • ${escapeHtml(r.email || "")}</div>
                  </td>
                  <td class="px-5 py-3.5 font-bold">${r.plan_name ? `${escapeHtml(r.plan_name)} (${money(r.price_monthly)})` : '<span class="text-rose-500">None</span>'}</td>
                  <td class="px-5 py-3.5 text-xs font-semibold text-slate-600">${r.table_count} tables • ${r.staff_count} staff • ${r.order_count} orders</td>
                  <td class="px-5 py-3.5">
                    <span class="px-2.5 py-1 rounded-full text-xs font-bold ${r.sub_status === "active" ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}">
                      ${r.sub_status === "active" ? "Active" : "Unsubscribed"}
                    </span>
                  </td>
                  <td class="px-5 py-3.5">
                    <span class="px-2.5 py-1 rounded-full text-xs font-bold ${r.is_active ? "bg-sky-100 text-sky-700" : "bg-slate-200 text-slate-600"}">
                      ${r.is_active ? "Live" : "Suspended"}
                    </span>
                  </td>
                  <td class="px-5 py-3.5 text-right">
                    <button data-toggle-rest="${r.id}" class="px-3 py-1.5 rounded-xl text-xs font-extrabold ${r.is_active ? "bg-rose-50 text-rose-700 hover:bg-rose-100" : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"}">
                      ${r.is_active ? "Suspend" : "Activate"}
                    </button>
                  </td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    el.querySelectorAll("[data-toggle-rest]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          const r = await request(`/admin/restaurants/${btn.getAttribute("data-toggle-rest")}/toggle`, { method: "PATCH" });
          toast(r.message, "success");
          selectTab("admin-overview");
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });
  }

  // ==================== 2. OWNER PROFIT & ANALYTICS ====================
  async function renderOwnerOverview(el) {
    const today = new Date().toISOString().slice(0, 10);
    const first = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
    const fromVal = el.dataset.from || first;
    const toVal = el.dataset.to || today;

    const [repRes, invRes] = await Promise.all([
      request(`/reports/profit-summary?from=${encodeURIComponent(fromVal)}&to=${encodeURIComponent(toVal)}`),
      request("/inventory").catch(() => ({ data: { lowStockCount: 0 } }))
    ]);
    const r = repRes.data;
    const lowStock = invRes.data?.lowStockCount || 0;

    el.innerHTML = `
      <div class="bg-white rounded-3xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2 text-xs font-bold text-slate-600">
          <span>Date Range:</span>
          <input id="repFrom" type="date" value="${fromVal}" class="px-3 py-1.5 rounded-xl border border-slate-200" />
          <span>to</span>
          <input id="repTo" type="date" value="${toVal}" class="px-3 py-1.5 rounded-xl border border-slate-200" />
          <button id="applyRepFilter" class="px-4 py-1.5 rounded-xl bg-slate-900 text-white font-extrabold">Apply</button>
        </div>
        ${
          lowStock > 0
            ? `<button data-tab-jump="owner-inventory" class="px-3.5 py-1.5 rounded-xl bg-rose-100 text-rose-700 text-xs font-extrabold animate-pulse">⚠️ ${lowStock} Low-Stock Alert(s) — Restock Now</button>`
            : `<span class="px-3 py-1 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-bold">✓ Inventory Healthy</span>`
        }
      </div>

      <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="bg-white rounded-3xl p-5 border border-slate-200">
          <div class="text-xs font-bold text-slate-500">${escapeHtml(t("kpi_revenue"))} (${r.paidOrdersCount})</div>
          <div class="text-3xl font-black text-emerald-600 mt-1">${money(r.totalRevenue)}</div>
        </div>
        <div class="bg-white rounded-3xl p-5 border border-slate-200">
          <div class="text-xs font-bold text-slate-500">${escapeHtml(t("kpi_expenses"))}</div>
          <div class="text-3xl font-black text-rose-600 mt-1">${money(r.totalExpenses)}</div>
        </div>
        <div class="bg-white rounded-3xl p-5 border border-slate-200">
          <div class="text-xs font-bold text-slate-500">${escapeHtml(t("kpi_profit"))}</div>
          <div class="text-3xl font-black ${r.netProfit >= 0 ? "text-slate-900" : "text-rose-600"} mt-1">${money(r.netProfit)}</div>
        </div>
        <div class="bg-white rounded-3xl p-5 border border-slate-200">
          <div class="text-xs font-bold text-slate-500">${escapeHtml(t("kpi_margin"))}</div>
          <div class="text-3xl font-black text-orange-600 mt-1">${r.netProfitMarginPct}%</div>
        </div>
      </div>

      <div class="grid lg:grid-cols-3 gap-6">
        <div class="lg:col-span-2 bg-white rounded-3xl border border-slate-200 p-6">
          <h3 class="font-extrabold text-sm text-slate-900 mb-4">Daily Revenue vs Operating Expenses</h3>
          <canvas id="trendChart" height="120"></canvas>
        </div>
        <div class="bg-white rounded-3xl border border-slate-200 p-6">
          <h3 class="font-extrabold text-sm text-slate-900 mb-4">Expenses by Category</h3>
          <canvas id="expensePieChart" height="190"></canvas>
        </div>
      </div>

      <div class="bg-white rounded-3xl border border-slate-200 p-6">
        <h3 class="font-extrabold text-sm text-slate-900 mb-3">Revenue by Payment Method</h3>
        <div class="grid sm:grid-cols-3 gap-4">
          <div class="p-4 rounded-2xl bg-emerald-50 border border-emerald-100">
            <div class="text-xs font-bold text-emerald-700">Cash</div>
            <div class="text-2xl font-black text-emerald-900">${money(r.revenueByMethod.cash)}</div>
          </div>
          <div class="p-4 rounded-2xl bg-orange-50 border border-orange-100">
            <div class="text-xs font-bold text-orange-700">KHQR / QR Pay</div>
            <div class="text-2xl font-black text-orange-900">${money(r.revenueByMethod.qr)}</div>
          </div>
          <div class="p-4 rounded-2xl bg-sky-50 border border-sky-100">
            <div class="text-xs font-bold text-sky-700">Card</div>
            <div class="text-2xl font-black text-sky-900">${money(r.revenueByMethod.card)}</div>
          </div>
        </div>
      </div>
    `;

    document.getElementById("applyRepFilter").addEventListener("click", () => {
      el.dataset.from = document.getElementById("repFrom").value;
      el.dataset.to = document.getElementById("repTo").value;
      selectTab("owner-overview");
    });

    if (window.Chart) {
      const trendCtx = document.getElementById("trendChart");
      const labels = r.dailyTrend.length ? r.dailyTrend.map((d) => d.day) : [today];
      const revData = r.dailyTrend.length ? r.dailyTrend.map((d) => d.revenue) : [0];
      const expData = r.dailyTrend.length ? r.dailyTrend.map((d) => d.expenses) : [0];

      state.charts.push(
        new Chart(trendCtx, {
          type: "bar",
          data: {
            labels,
            datasets: [
              { label: "Revenue ($)", data: revData, backgroundColor: "#10b981", borderRadius: 8 },
              { label: "Expenses ($)", data: expData, backgroundColor: "#f43f5e", borderRadius: 8 }
            ]
          },
          options: { responsive: true, plugins: { legend: { position: "bottom" } } }
        })
      );

      const catEntries = Object.entries(r.expensesByCategory).filter(([, v]) => v > 0);
      const pieCtx = document.getElementById("expensePieChart");
      state.charts.push(
        new Chart(pieCtx, {
          type: "doughnut",
          data: {
            labels: catEntries.length ? catEntries.map(([k]) => k.toUpperCase()) : ["No Expenses"],
            datasets: [
              {
                data: catEntries.length ? catEntries.map(([, v]) => v) : [1],
                backgroundColor: ["#f97316", "#0ea5e9", "#8b5cf6", "#f59e0b", "#10b981", "#f43f5e"]
              }
            ]
          },
          options: { responsive: true, plugins: { legend: { position: "bottom" } } }
        })
      );
    }
  }

  // ==================== 3. KITCHEN QUEUE (KDS) ====================
  async function renderKitchenQueue(el, silent = false) {
    const res = await request("/orders?status=pending,cooking,ready");
    const orders = res.data || [];

    const pending = orders.filter((o) => o.status === "pending");
    const cooking = orders.filter((o) => o.status === "cooking");
    const ready = orders.filter((o) => o.status === "ready");

    const renderTicket = (o) => {
      const badgeColors = {
        pending: "bg-amber-100 text-amber-800 border-amber-300",
        cooking: "bg-orange-100 text-orange-800 border-orange-300",
        ready: "bg-emerald-100 text-emerald-800 border-emerald-300"
      };
      return `
        <div class="bg-white rounded-3xl border-2 ${o.status === "pending" ? "border-amber-300" : o.status === "cooking" ? "border-orange-400" : "border-emerald-300"} p-5 shadow-sm flex flex-col justify-between gap-4">
          <div class="space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div>
                <div class="font-mono font-black text-base text-slate-900">${escapeHtml(o.orderNumber)}</div>
${renderOrderFulfillmentHtml(o)}
              </div>
              <div class="text-right">
                <span class="px-2.5 py-1 rounded-full text-[11px] font-black uppercase border ${badgeColors[o.status]}">${o.status}</span>
                <div class="text-[11px] text-slate-400 font-semibold mt-1">${formatTimeAgo(o.createdAt)}</div>
              </div>
            </div>

            <div class="divide-y divide-slate-100 border-t border-b border-slate-100 py-2 space-y-2">
              ${(o.items || [])
                .map(
                  (it) => `
                <div class="pt-1.5 first:pt-0">
                  <div class="text-sm font-extrabold text-slate-900">
                    <span class="inline-block px-2 py-0.5 rounded-lg bg-slate-900 text-white text-xs mr-1.5">${it.quantity}×</span>
                    ${escapeHtml(it.name)}
                  </div>
                  ${it.notes ? `<div class="mt-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 text-xs font-bold">📝 Note: ${escapeHtml(it.notes)}</div>` : ""}
                </div>`
                )
                .join("")}
            </div>
          </div>

          <div class="flex gap-2">
            ${
              o.status === "pending"
                ? `<button data-kds-status="${o.id}:cooking" class="flex-1 py-3 rounded-2xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-xs btn-3d">${escapeHtml(t("kds_start_cooking"))}</button>`
                : ""
            }
            ${
              o.status === "cooking"
                ? `<button data-kds-status="${o.id}:ready" class="flex-1 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-md">${escapeHtml(t("kds_mark_ready"))}</button>`
                : ""
            }
            ${
              o.status === "ready"
                ? `<div class="w-full py-2.5 rounded-2xl bg-emerald-50 text-emerald-700 text-center text-xs font-extrabold">${escapeHtml(t("kds_waiting"))}</div>`
                : ""
            }
          </div>
        </div>`;
    };

    el.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-3 bg-slate-900 text-white rounded-3xl p-4">
        <div class="flex items-center gap-3">
          <span class="w-3 h-3 rounded-full bg-emerald-400 animate-ping"></span>
          <span class="font-extrabold text-sm">${escapeHtml(t("kds_header"))}</span>
        </div>
        <div class="flex gap-2 text-xs font-black">
          <span class="px-3 py-1 rounded-full bg-amber-500/20 text-amber-300">Pending: ${pending.length}</span>
          <span class="px-3 py-1 rounded-full bg-orange-500/20 text-orange-300">Cooking: ${cooking.length}</span>
          <span class="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300">Ready: ${ready.length}</span>
        </div>
      </div>

      ${
        orders.length === 0
          ? `<div class="bg-white rounded-3xl border border-slate-200 p-14 text-center space-y-2">
               <div class="text-3xl">👨‍🍳</div>
               <div class="font-extrabold text-slate-800">All Caught Up!</div>
               <div class="text-xs text-slate-500">New customer QR & takeaway orders will appear here automatically.</div>
             </div>`
          : `<div class="grid md:grid-cols-2 xl:grid-cols-3 gap-5">${orders.map(renderTicket).join("")}</div>`
      }
    `;

    el.querySelectorAll("[data-kds-status]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const [orderId, status] = btn.getAttribute("data-kds-status").split(":");
        try {
          await request(`/orders/${orderId}/status`, { method: "PATCH", body: { status } });
          toast(`Ticket moved to ${status.toUpperCase()}`, "success");
          renderKitchenQueue(el);
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });

    if (!silent && window.lucide) window.lucide.createIcons();
  }

  // ==================== 4. CASHIER POS & LIVE TABLES ====================
  async function renderCashierPos(el) {
    const [tablesRes, ordersRes, menuRes] = await Promise.all([
      request("/tables"),
      request("/orders?status=pending,cooking,ready,served"),
      request("/menu?availableOnly=true")
    ]);

    const tables = tablesRes.data || [];
    const orders = ordersRes.data || [];
    state.menuCache = menuRes.data || [];

    el.innerHTML = `
      <!-- Live Table Floor Plan -->
      <div class="space-y-3">
        <h2 class="font-extrabold text-base text-slate-900">${escapeHtml(t("pos_floor_plan"))}</h2>
        <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
          ${tables
            .map((t) => {
              const occupied = t.status !== "available";
              return `
              <div class="rounded-2xl p-4 border-2 ${occupied ? "bg-orange-50 border-orange-400" : "bg-emerald-50 border-emerald-300"} space-y-2">
                <div class="flex items-center justify-between">
                  <span class="font-black text-lg text-slate-900">${escapeHtml(t.tableNumber)}</span>
                  <span class="text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${occupied ? "bg-orange-500 text-white" : "bg-emerald-600 text-white"}">${escapeHtml(t.status)}</span>
                </div>
                <div class="text-xs font-semibold text-slate-600">${t.seats} seats • ${t.openOrders || 0} open</div>
                ${
                  occupied && (t.openOrders || 0) === 0
                    ? `<button data-free-table="${t.id}" class="w-full py-1.5 rounded-xl bg-white border border-slate-200 text-[11px] font-extrabold hover:bg-slate-100">Release Table</button>`
                    : ""
                }
              </div>`;
            })
            .join("")}
        </div>
      </div>

      <!-- Active Unpaid Orders -->
      <div class="space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="font-extrabold text-base text-slate-900">${escapeHtml(t("pos_active_orders"))} (${orders.length})</h2>
        </div>

        ${
          orders.length === 0
            ? `<div class="bg-white rounded-3xl border border-slate-200 p-10 text-center text-sm text-slate-500">No open unpaid orders right now.</div>`
            : `<div class="grid lg:grid-cols-2 gap-5">
                ${orders
                  .map(
                    (o) => `
                  <div class="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-4">
                    <div class="flex items-start justify-between gap-2">
                      <div>
                        <div class="font-mono font-black text-base text-slate-900">${escapeHtml(o.orderNumber)}</div>
${renderOrderFulfillmentHtml(o)}<div class="text-[11px] font-semibold text-slate-400 mt-0.5">${formatTimeAgo(o.createdAt)}</div>
                      </div>
                      <span class="px-3 py-1 rounded-full text-xs font-black uppercase bg-slate-100 text-slate-800">${escapeHtml(o.status)}</span>
                    </div>

                    <div class="bg-slate-50 rounded-2xl p-3 space-y-1.5 text-xs">
                      ${(o.items || [])
                        .map(
                          (it) => `
                        <div class="flex items-center justify-between gap-2">
                          <span><strong>${it.quantity}×</strong> ${escapeHtml(it.name)} ${it.notes ? `<em class="text-slate-400">(${escapeHtml(it.notes)})</em>` : ""}</span>
                          <div class="flex items-center gap-2">
                            <span class="font-bold">${money(it.lineTotal)}</span>
                            ${
                              ["pending", "cooking"].includes(o.status)
                                ? `<button data-remove-item="${o.id}:${it.id}" class="text-rose-500 hover:text-rose-700 font-black" title="Remove item">✕</button>`
                                : ""
                            }
                          </div>
                        </div>`
                        )
                        .join("")}
                      <div class="border-t border-slate-200 pt-2 flex justify-between font-black text-sm text-slate-900">
                        <span>Subtotal</span>
                        <span class="text-orange-600">${money(o.totalAmount)}</span>
                      </div>
                    </div>

                    <!-- Append Item Quick Bar -->
                    <div class="flex gap-2">
                      <select data-append-select="${o.id}" class="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white">
                        ${state.menuCache.map((m) => `<option value="${m.id}">${escapeHtml(m.name)} (${money(m.price)})</option>`).join("")}
                      </select>
                      <button data-append-btn="${o.id}" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-extrabold">+ Add Dish</button>
                    </div>

                    <!-- Actions -->
                    <div class="flex flex-wrap gap-2 pt-1">
                      ${
                        o.status === "ready"
                          ? `<button data-pos-serve="${o.id}" class="px-3.5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold">Mark Served</button>`
                          : ""
                      }
                      ${
                        ["pending", "cooking"].includes(o.status)
                          ? `<button data-pos-cancel="${o.id}" class="px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-extrabold">Cancel Order</button>`
                          : ""
                      }
                      <button data-pos-pay="${o.id}" class="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm">
                        💳 Pay & Settle (${money(o.totalAmount)})
                      </button>
                    </div>
                  </div>`
                  )
                  .join("")}
              </div>`
        }
      </div>
    `;

    // Wire actions
    el.querySelectorAll("[data-free-table]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await request(`/tables/${btn.getAttribute("data-free-table")}`, {
            method: "PATCH",
            body: { status: "available" }
          });
          toast("Table released", "success");
          selectTab("cashier-pos");
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });

    el.querySelectorAll("[data-append-btn]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const oid = btn.getAttribute("data-append-btn");
        const sel = el.querySelector(`[data-append-select="${oid}"]`);
        try {
          await request(`/orders/${oid}/items`, {
            method: "POST",
            body: { items: [{ menuItemId: sel.value, quantity: 1 }] }
          });
          toast("Item added & total recalculated", "success");
          selectTab("cashier-pos");
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });

    el.querySelectorAll("[data-remove-item]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const [oid, itemId] = btn.getAttribute("data-remove-item").split(":");
        try {
          await request(`/orders/${oid}/items/${itemId}`, { method: "DELETE" });
          toast("Item removed from order", "info");
          selectTab("cashier-pos");
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });

    el.querySelectorAll("[data-pos-serve]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await request(`/orders/${btn.getAttribute("data-pos-serve")}/status`, {
            method: "PATCH",
            body: { status: "served" }
          });
          toast("Order marked as SERVED", "success");
          selectTab("cashier-pos");
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });

    el.querySelectorAll("[data-pos-cancel]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Cancel this unpaid order?")) return;
        try {
          await request(`/orders/${btn.getAttribute("data-pos-cancel")}/status`, {
            method: "PATCH",
            body: { status: "cancelled" }
          });
          toast("Order cancelled", "warning");
          selectTab("cashier-pos");
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });

    el.querySelectorAll("[data-pos-pay]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const order = orders.find((o) => o.id === btn.getAttribute("data-pos-pay"));
        if (order) openPosCheckoutModal(order);
      });
    });
  }

  function openPosCheckoutModal(order) {
    const modal = document.getElementById("posCheckoutModal");
    const body = document.getElementById("posModalBody");
    let chosenCurrency = (state.me.restaurant?.khqr_currency || "USD").toUpperCase();
    let currentKhqrString = "";
    let debounceTimer = null;

    body.innerHTML = `
      <div class="bg-slate-50 rounded-2xl p-4 text-xs space-y-1">
        <div class="font-mono font-black text-sm text-slate-900">${escapeHtml(order.orderNumber)}</div>
        <div class="text-slate-500">${order.orderType === "dine_in" ? `Table ${escapeHtml(order.tableNumber)}` : "Takeaway"} • Subtotal: <strong>${money(order.subtotal)}</strong></div>
      </div>
      <form id="settlePaymentForm" class="space-y-3">
        <div>
          <label class="block text-xs font-bold text-slate-600 mb-1">Payment Method</label>
          <select name="method" id="payMethodSelect" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold">
            <option value="qr">Bakong KHQR (Real Scannable QR)</option>
            <option value="cash">Cash</option>
            <option value="card">Card</option>
          </select>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">Discount ($)</label>
            <input name="discountAmount" id="payDiscountInput" type="number" step="0.01" min="0" value="0" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">Amount Received ($)</label>
            <input name="amountPaid" id="payAmountInput" type="number" step="0.01" min="0" value="${order.subtotal.toFixed(2)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold" />
          </div>
        </div>

        <!-- Real Dynamic Bakong KHQR Box -->
        <div id="posKhqrCard" class="rounded-3xl border border-slate-200 overflow-hidden text-center shadow-sm">
          <div class="khqr-red text-white py-2 px-4 flex items-center justify-between">
            <span class="font-black text-xs tracking-widest">KHQR • BAKONG</span>
            <div class="inline-flex rounded-lg bg-black/20 p-0.5 text-[11px] font-extrabold">
              <button type="button" data-pos-curr="USD" class="pos-curr-btn px-2 py-0.5 rounded ${chosenCurrency === "USD" ? "bg-white text-rose-600" : "text-white"}">USD</button>
              <button type="button" data-pos-curr="KHR" class="pos-curr-btn px-2 py-0.5 rounded ${chosenCurrency === "KHR" ? "bg-white text-rose-600" : "text-white"}">KHR</button>
            </div>
          </div>
          <div class="p-3.5 bg-white space-y-2">
            <div class="text-xs font-bold text-slate-500" id="posKhqrMerchant">Generating KHQR...</div>
            <div class="text-xl font-black text-slate-900" id="posKhqrAmt">${money(order.subtotal)}</div>
            <div id="posKhqrImgBox" class="w-44 h-44 mx-auto rounded-2xl border border-slate-200 p-2 bg-white flex items-center justify-center">
              <span class="text-xs text-slate-400 font-bold">Loading QR...</span>
            </div>
            <div class="text-[11px] font-mono text-slate-500" id="posKhqrAccountId"></div>
            <button type="button" id="copyPosKhqrBtn" class="px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700">Copy KHQR Payload</button>
          </div>
        </div>

        <div class="p-3 rounded-xl bg-emerald-50 flex justify-between items-center text-sm font-black text-emerald-900">
          <span>Final Payable (USD)</span>
          <span id="finalPayableLabel">${money(order.subtotal)}</span>
        </div>
        <button type="submit" class="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm">
          Confirm Payment Received & Release Table
        </button>
      </form>
    `;

    const methodSel = document.getElementById("payMethodSelect");
    const discInput = document.getElementById("payDiscountInput");
    const amtInput = document.getElementById("payAmountInput");
    const finalLbl = document.getElementById("finalPayableLabel");
    const khqrCard = document.getElementById("posKhqrCard");

    async function refreshOrderKhqr() {
      if (methodSel.value !== "qr") return;
      const imgBox = document.getElementById("posKhqrImgBox");
      imgBox.innerHTML = `<span class="text-xs text-slate-400 font-bold">Generating Bakong KHQR...</span>`;
      try {
        const res = await request("/qr/khqr/order", {
          method: "POST",
          body: {
            orderId: order.id,
            discountAmount: Number(discInput.value || 0),
            currency: chosenCurrency
          }
        });
        const k = res.data;
        currentKhqrString = k.qrString;
        document.getElementById("posKhqrMerchant").textContent = `${k.merchantName} (${k.merchantCity})`;
        document.getElementById("posKhqrAmt").textContent = formatKhqrAmount(k.amount, k.currency);
        document.getElementById("posKhqrAccountId").textContent = k.bankAccountNumber
          ? `${k.acquiringBank || "Bank"} • Acc: ${k.bankAccountNumber}`
          : `Bakong ID: ${k.bakongAccountId}`;
        imgBox.innerHTML = `<img src="${k.qrDataUrl}" alt="Bakong KHQR" class="w-full h-full object-contain rounded-lg" />`;
      } catch (err) {
        imgBox.innerHTML = `<span class="text-xs text-rose-600 font-bold">${escapeHtml(err.message)}</span>`;
      }
    }

    methodSel.addEventListener("change", () => {
      const isQr = methodSel.value === "qr";
      khqrCard.classList.toggle("hidden", !isQr);
      if (isQr) refreshOrderKhqr();
    });

    discInput.addEventListener("input", () => {
      const finalTotal = Math.max(0, order.subtotal - Number(discInput.value || 0));
      finalLbl.textContent = money(finalTotal);
      amtInput.value = finalTotal.toFixed(2);
      if (methodSel.value === "qr") {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(refreshOrderKhqr, 300);
      }
    });

    body.querySelectorAll(".pos-curr-btn").forEach((b) => {
      b.addEventListener("click", () => {
        chosenCurrency = b.getAttribute("data-pos-curr");
        body.querySelectorAll(".pos-curr-btn").forEach((btn) => {
          btn.className = btn === b
            ? "pos-curr-btn px-2 py-0.5 rounded bg-white text-rose-600"
            : "pos-curr-btn px-2 py-0.5 rounded text-white";
        });
        refreshOrderKhqr();
      });
    });

    document.getElementById("copyPosKhqrBtn").addEventListener("click", async () => {
      if (!currentKhqrString) return;
      try {
        await navigator.clipboard.writeText(currentKhqrString);
        toast("KHQR EMVCo string copied!", "success");
      } catch (_e) {}
    });

    document.getElementById("settlePaymentForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await request("/payments", {
          method: "POST",
          body: {
            orderId: order.id,
            method: fd.get("method"),
            discountAmount: Number(fd.get("discountAmount") || 0),
            amountPaid: Number(fd.get("amountPaid") || 0)
          }
        });
        modal.classList.add("hidden");
        modal.classList.remove("flex");
        toast(`Payment settled! Table is now ${res.data.tableStatus || "updated"}.`, "success");
        openReceiptModal(order, res.data);
        selectTab("cashier-pos");
      } catch (err) {
        toast(err.message, "error");
      }
    });

    modal.classList.remove("hidden");
    modal.classList.add("flex");
    refreshOrderKhqr();
  }

  async function openReceiptModal(order, payment) {
    const area = document.getElementById("receiptPrintArea");
    let orderQrImg = "";
    try {
      const qrRes = await request(
        `/qr/order/${encodeURIComponent(order.orderNumber)}?baseUrl=${encodeURIComponent(getOrigin())}`,
        { skipAuth: true }
      );
      orderQrImg = qrRes.data?.qrDataUrl || "";
    } catch (_e) {}

    area.innerHTML = `
      <div class="text-center border-b border-dashed border-slate-300 pb-3">
        <div class="text-base font-black">${escapeHtml(state.me.restaurant?.name || "Kamong")}</div>
        <div class="text-[11px] text-slate-500">OFFICIAL RECEIPT</div>
        <div class="mt-1">${escapeHtml(order.orderNumber)}</div>
        <div>${new Date(payment.paidAt).toLocaleString()}</div>
      </div>
      <div class="border-b border-dashed border-slate-300 py-3 space-y-1">
        ${(order.items || [])
          .map(
            (i) => `<div class="flex justify-between"><span>${i.quantity}x ${escapeHtml(i.name)}</span><span>${money(i.lineTotal)}</span></div>`
          )
          .join("")}
      </div>
      <div class="space-y-1 pt-2">
        <div class="flex justify-between"><span>Subtotal</span><span>${money(order.subtotal)}</span></div>
        <div class="flex justify-between"><span>Discount</span><span>-${money(payment.discountAmount)}</span></div>
        <div class="flex justify-between font-black text-sm pt-1"><span>TOTAL PAID (${payment.method.toUpperCase()})</span><span>${money(payment.amountPaid)}</span></div>
        ${payment.changeDue > 0 ? `<div class="flex justify-between text-emerald-700"><span>Change Due</span><span>${money(payment.changeDue)}</span></div>` : ""}
      </div>
      ${
        orderQrImg
          ? `<div class="pt-3 border-t border-dashed border-slate-300 text-center space-y-1">
               <img src="${orderQrImg}" alt="Order Tracker QR" class="w-28 h-28 mx-auto rounded-lg" />
               <div class="text-[10px] text-slate-500">Scan to view digital order record</div>
             </div>`
          : ""
      }
      <div class="text-center text-[11px] text-slate-400 pt-2">Thank you for dining with Kamong (កម្ម៉ង់)!</div>
    `;
    const m = document.getElementById("receiptModal");
    m.classList.remove("hidden");
    m.classList.add("flex");
  }

  // ==================== 5. SALES HISTORY ====================
  async function renderSalesHistory(el) {
    const res = await request("/payments");
    const { totalRevenue, byMethod, payments } = res.data;

    el.innerHTML = `
      <div class="grid sm:grid-cols-4 gap-4">
        <div class="bg-white rounded-3xl p-5 border border-slate-200"><div class="text-xs font-bold text-slate-500">Total Collected</div><div class="text-2xl font-black text-slate-900">${money(totalRevenue)}</div></div>
        <div class="bg-white rounded-3xl p-5 border border-slate-200"><div class="text-xs font-bold text-emerald-600">Cash</div><div class="text-2xl font-black">${money(byMethod.cash)}</div></div>
        <div class="bg-white rounded-3xl p-5 border border-slate-200"><div class="text-xs font-bold text-orange-600">KHQR / QR</div><div class="text-2xl font-black">${money(byMethod.qr)}</div></div>
        <div class="bg-white rounded-3xl p-5 border border-slate-200"><div class="text-xs font-bold text-sky-600">Card</div><div class="text-2xl font-black">${money(byMethod.card)}</div></div>
      </div>

      <div class="bg-white rounded-3xl border border-slate-200 overflow-hidden">
        <table class="w-full text-sm text-left">
          <thead class="bg-slate-50 text-xs uppercase text-slate-500 font-extrabold">
            <tr><th class="px-5 py-3">Order #</th><th class="px-5 py-3">Type / Table</th><th class="px-5 py-3">Method</th><th class="px-5 py-3">Cashier</th><th class="px-5 py-3">Paid At</th><th class="px-5 py-3 text-right">Amount</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${payments
              .map(
                (p) => `
              <tr>
                <td class="px-5 py-3 font-mono font-bold">${escapeHtml(p.orderNumber)}</td>
                <td class="px-5 py-3 text-xs font-semibold">${p.tableNumber ? `Table ${escapeHtml(p.tableNumber)}` : escapeHtml(p.orderType)}</td>
                <td class="px-5 py-3 uppercase text-xs font-black">${escapeHtml(p.method)}</td>
                <td class="px-5 py-3 text-xs">${escapeHtml(p.cashierName)}</td>
                <td class="px-5 py-3 text-xs text-slate-500">${new Date(p.paidAt).toLocaleString()}</td>
                <td class="px-5 py-3 text-right font-black text-emerald-600">${money(p.amountPaid)}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  // ==================== 6. OWNER MENU CRUD ====================
  async function renderOwnerMenu(el) {
    const res = await request("/menu");
    const items = res.data || [];

    el.innerHTML = `
      <form id="createMenuForm" class="bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
        <h2 class="font-extrabold text-base">Add New Menu Item</h2>
        <div class="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input name="name" required placeholder="Dish Name (EN) *" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <input name="nameKm" placeholder="ឈ្មោះម្ហូប (ខ្មែរ)" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <select name="category" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm">
            <option value="mains">Mains</option>
            <option value="drinks">Drinks</option>
            <option value="sides">Sides</option>
            <option value="desserts">Desserts</option>
          </select>
          <input name="price" type="number" step="0.01" min="0" required placeholder="Selling Price ($)" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <input name="unitCost" type="number" step="0.01" min="0" value="0" placeholder="Unit Cost ($)" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        </div>
        <div class="grid sm:grid-cols-3 gap-3">
          <input name="description" placeholder="Short description..." class="sm:col-span-2 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          <input name="imageUrl" placeholder="Image URL (optional)" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        </div>
        <button type="submit" class="px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-xs">+ Create Menu Item</button>
      </form>

      <div class="bg-white rounded-3xl border border-slate-200 overflow-hidden">
        <div class="overflow-x-auto">
          <table class="w-full text-sm text-left">
            <thead class="bg-slate-50 text-xs uppercase text-slate-500 font-extrabold">
              <tr><th class="px-5 py-3">Item</th><th class="px-5 py-3">Category</th><th class="px-5 py-3">Price</th><th class="px-5 py-3">Unit Cost</th><th class="px-5 py-3">Status</th><th class="px-5 py-3 text-right">Actions</th></tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${items
                .map(
                  (m) => `
                <tr>
                  <td class="px-5 py-3 font-extrabold">${escapeHtml(m.name)}</td>
                  <td class="px-5 py-3 uppercase text-xs font-bold text-slate-500">${escapeHtml(m.category)}</td>
                  <td class="px-5 py-3 font-black text-orange-600">${money(m.price)}</td>
                  <td class="px-5 py-3 text-slate-500">${money(m.unitCost)}</td>
                  <td class="px-5 py-3">
                    <span class="px-2.5 py-1 rounded-full text-xs font-bold ${m.isAvailable ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}">
                      ${m.isAvailable ? "Available" : "Sold Out"}
                    </span>
                  </td>
                  <td class="px-5 py-3 text-right space-x-1">
                    <button data-toggle-menu="${m.id}:${!m.isAvailable}" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold">
                      ${m.isAvailable ? "Mark Sold Out" : "Mark Available"}
                    </button>
                    <button data-del-menu="${m.id}" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold">Delete</button>
                  </td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    document.getElementById("createMenuForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      try {
        await request("/menu", { method: "POST", body });
        toast("Menu item created!", "success");
        selectTab("owner-menu");
      } catch (err) {
        toast(err.message, "error");
      }
    });

    el.querySelectorAll("[data-toggle-menu]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const [id, nextAvail] = btn.getAttribute("data-toggle-menu").split(":");
        try {
          await request(`/menu/${id}`, { method: "PATCH", body: { isAvailable: nextAvail === "true" } });
          toast("Availability updated", "success");
          selectTab("owner-menu");
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });

    el.querySelectorAll("[data-del-menu]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Delete this menu item?")) return;
        try {
          await request(`/menu/${btn.getAttribute("data-del-menu")}`, { method: "DELETE" });
          toast("Menu item deleted", "info");
          selectTab("owner-menu");
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });
  }

  // ==================== 7. TABLES & REAL QR CODES ====================
  async function renderOwnerTables(el) {
    const baseParam = encodeURIComponent(getOrigin());
    const res = await request(`/qr/tables/batch?baseUrl=${baseParam}`);
    const { restaurantName, restaurantSlug, tables } = res.data;

    el.innerHTML = `
      <div class="flex flex-wrap items-end justify-between gap-4 bg-white rounded-3xl border border-slate-200 p-5">
        <form id="addTableForm" class="flex flex-wrap items-end gap-3">
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">Table Number</label>
            <input name="tableNumber" required placeholder="e.g. T09" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-600 mb-1">Seats</label>
            <input name="seats" type="number" min="1" max="20" value="4" required class="w-24 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
          </div>
          <button type="submit" class="px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-xs">+ Add Table</button>
        </form>

        <button id="openPrintQrSheetBtn" class="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-orange-600 text-white font-extrabold text-xs inline-flex items-center gap-2 transition">
          🖨️ Print All Table QR Cards (${tables.length})
        </button>
      </div>

      <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
        ${tables
          .map(
            (t) => `
          <div class="bg-white rounded-3xl border border-slate-200 p-5 space-y-3 text-center shadow-sm">
            <div class="flex items-center justify-between">
              <div class="text-xl font-black text-slate-900">${escapeHtml(t.tableNumber)}</div>
              <span class="px-2.5 py-1 rounded-full text-xs font-bold ${t.status === "available" ? "bg-emerald-100 text-emerald-700" : "bg-orange-100 text-orange-700"}">${escapeHtml(t.status)}</span>
            </div>
            <div class="w-40 h-40 mx-auto rounded-2xl border-2 border-slate-100 p-2 bg-white flex items-center justify-center">
              <img src="${t.qrDataUrl}" alt="Table ${escapeHtml(t.tableNumber)} QR" class="w-full h-full object-contain rounded-lg" />
            </div>
            <div class="text-xs text-slate-500 font-semibold">${t.seats} seats • Open orders: ${t.openOrders}</div>
            <div class="text-[10px] font-mono text-slate-400 truncate" title="${escapeHtml(t.url)}">${escapeHtml(t.url)}</div>
            <div class="flex gap-1.5">
              <a href="/api/v1/qr/table?restaurant=${encodeURIComponent(restaurantSlug)}&table=${encodeURIComponent(t.tableNumber)}&baseUrl=${baseParam}&download=true" class="flex-1 text-center py-2 rounded-xl bg-orange-50 hover:bg-orange-100 text-orange-700 text-xs font-extrabold">
                PNG ↓
              </a>
              <a href="${escapeHtml(t.url)}" target="_blank" class="flex-1 text-center py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-orange-600 transition">
                Menu ↗
              </a>
              <button data-del-table="${t.id}" class="px-2.5 py-2 rounded-xl bg-rose-50 text-rose-600 text-xs font-bold">Del</button>
            </div>
          </div>`
          )
          .join("")}
      </div>
    `;

    document.getElementById("addTableForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      try {
        await request("/tables", { method: "POST", body });
        toast("Table created with real QR code!", "success");
        selectTab("owner-tables");
      } catch (err) {
        toast(err.message, "error");
      }
    });

    document.getElementById("openPrintQrSheetBtn").addEventListener("click", () => {
      const sheet = document.getElementById("qrSheetPrintArea");
      sheet.innerHTML = tables
        .map(
          (t) => `
        <div class="qr-tent-card rounded-3xl border-2 border-slate-900 p-5 text-center space-y-3 bg-white">
          <div class="text-xs font-black uppercase tracking-widest text-orange-600">${escapeHtml(restaurantName)}</div>
          <div class="text-3xl font-black text-slate-900">TABLE ${escapeHtml(t.tableNumber)}</div>
          <div class="w-48 h-48 mx-auto p-2 rounded-2xl border border-slate-200 bg-white">
            <img src="${t.qrDataUrl}" alt="Table ${escapeHtml(t.tableNumber)}" class="w-full h-full object-contain" />
          </div>
          <div class="text-xs font-extrabold text-slate-800">Scan with your phone camera to order</div>
          <div class="text-[10px] font-semibold text-slate-400">Powered by Kamong (កម្ម៉ង់)</div>
        </div>`
        )
        .join("");
      const m = document.getElementById("qrSheetModal");
      m.classList.remove("hidden");
      m.classList.add("flex");
    });

    el.querySelectorAll("[data-del-table]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Delete this table?")) return;
        try {
          await request(`/tables/${btn.getAttribute("data-del-table")}`, { method: "DELETE" });
          toast("Table deleted", "info");
          selectTab("owner-tables");
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });
  }

  // ==================== 8. INVENTORY & LOW-STOCK ALERTS ====================
  async function renderOwnerInventory(el) {
    const res = await request("/inventory");
    const { items, lowStockCount } = res.data;

    el.innerHTML = `
      <form id="addInvForm" class="bg-white rounded-3xl border border-slate-200 p-5 grid sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
        <input name="itemName" required placeholder="Ingredient Name *" class="lg:col-span-2 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        <input name="unit" required placeholder="Unit (kg, pcs)" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        <input name="currentStock" type="number" step="0.1" min="0" required placeholder="Stock" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        <input name="reorderLevel" type="number" step="0.1" min="0" required placeholder="Reorder Lvl" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        <button type="submit" class="py-2.5 rounded-xl bg-orange-500 text-white font-extrabold text-xs">+ Add Stock</button>
      </form>

      ${
        lowStockCount > 0
          ? `<div class="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-xs font-extrabold text-rose-700">⚠️ ${lowStockCount} ingredient(s) are at or below reorder level! Restock them using +5 below.</div>`
          : ""
      }

      <div class="bg-white rounded-3xl border border-slate-200 overflow-hidden">
        <table class="w-full text-sm text-left">
          <thead class="bg-slate-50 text-xs uppercase text-slate-500 font-extrabold">
            <tr><th class="px-5 py-3">Ingredient</th><th class="px-5 py-3">Stock</th><th class="px-5 py-3">Reorder Level</th><th class="px-5 py-3">Status</th><th class="px-5 py-3 text-right">Quick Adjust</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${items
              .map(
                (i) => `
              <tr>
                <td class="px-5 py-3 font-extrabold">${escapeHtml(i.itemName)}</td>
                <td class="px-5 py-3 font-black">${i.currentStock} ${escapeHtml(i.unit)}</td>
                <td class="px-5 py-3 text-slate-500">${i.reorderLevel} ${escapeHtml(i.unit)}</td>
                <td class="px-5 py-3">
                  <span class="px-2.5 py-1 rounded-full text-xs font-bold ${i.isLowStock ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-700"}">
                    ${i.isLowStock ? "LOW STOCK" : "OK"}
                  </span>
                </td>
                <td class="px-5 py-3 text-right space-x-1">
                  <button data-inv-delta="${i.id}:-1" class="px-2.5 py-1 rounded-lg bg-slate-100 font-black text-xs">-1</button>
                  <button data-inv-delta="${i.id}:5" class="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-700 font-black text-xs">+5 Restock</button>
                  <button data-inv-del="${i.id}" class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-600 font-bold text-xs">Del</button>
                </td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    document.getElementById("addInvForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      try {
        await request("/inventory", { method: "POST", body });
        toast("Inventory item added", "success");
        selectTab("owner-inventory");
      } catch (err) {
        toast(err.message, "error");
      }
    });

    el.querySelectorAll("[data-inv-delta]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const [id, delta] = btn.getAttribute("data-inv-delta").split(":");
        try {
          await request(`/inventory/${id}`, { method: "PATCH", body: { stockDelta: Number(delta) } });
          toast("Stock updated", "success");
          selectTab("owner-inventory");
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });

    el.querySelectorAll("[data-inv-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await request(`/inventory/${btn.getAttribute("data-inv-del")}`, { method: "DELETE" });
          toast("Deleted", "info");
          selectTab("owner-inventory");
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });
  }

  // ==================== 9. OPERATING EXPENSES ====================
  async function renderOwnerExpenses(el) {
    const res = await request("/expenses");
    const expenses = res.data || [];
    const today = new Date().toISOString().slice(0, 10);

    el.innerHTML = `
      <form id="addExpenseForm" class="bg-white rounded-3xl border border-slate-200 p-5 grid sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
        <input name="title" required placeholder="Expense Title *" class="lg:col-span-2 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        <select name="category" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm">
          <option value="cogs">COGS (Ingredients)</option>
          <option value="labor">Labor</option>
          <option value="rent">Rent</option>
          <option value="utility">Utility</option>
          <option value="supplies">Supplies</option>
          <option value="waste">Waste</option>
        </select>
        <input name="amount" type="number" step="0.01" min="0.01" required placeholder="Amount ($)" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        <input name="expenseDate" type="date" value="${today}" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        <button type="submit" class="py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs">+ Log Expense</button>
      </form>

      <div class="bg-white rounded-3xl border border-slate-200 overflow-hidden">
        <table class="w-full text-sm text-left">
          <thead class="bg-slate-50 text-xs uppercase text-slate-500 font-extrabold">
            <tr><th class="px-5 py-3">Date</th><th class="px-5 py-3">Title</th><th class="px-5 py-3">Category</th><th class="px-5 py-3 text-right">Amount</th><th class="px-5 py-3 text-right">Action</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${expenses
              .map(
                (ex) => `
              <tr>
                <td class="px-5 py-3 text-xs font-mono">${String(ex.expenseDate).slice(0, 10)}</td>
                <td class="px-5 py-3 font-bold">${escapeHtml(ex.title)}</td>
                <td class="px-5 py-3 uppercase text-xs font-extrabold text-slate-500">${escapeHtml(ex.category)}</td>
                <td class="px-5 py-3 text-right font-black text-rose-600">${money(ex.amount)}</td>
                <td class="px-5 py-3 text-right"><button data-del-exp="${ex.id}" class="text-xs font-bold text-rose-500 hover:underline">Delete</button></td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    document.getElementById("addExpenseForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      try {
        await request("/expenses", { method: "POST", body });
        toast("Expense recorded", "success");
        selectTab("owner-expenses");
      } catch (err) {
        toast(err.message, "error");
      }
    });

    el.querySelectorAll("[data-del-exp]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await request(`/expenses/${btn.getAttribute("data-del-exp")}`, { method: "DELETE" });
          toast("Expense deleted", "info");
          selectTab("owner-expenses");
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });
  }

  // ==================== 10. RESERVATIONS & CONTACT INBOX ====================
  async function renderReservationsInbox(el) {
    const isOwner = state.me.role === "owner";
    const [resvRes, msgRes] = await Promise.all([
      request("/reservations"),
      isOwner ? request("/contact") : Promise.resolve({ data: [] })
    ]);
    const reservations = resvRes.data || [];
    const messages = msgRes.data || [];

    el.innerHTML = `
      <div class="bg-white rounded-3xl border border-slate-200 overflow-hidden">
        <div class="p-5 border-b border-slate-100 font-extrabold text-base">Table Reservations (${reservations.length})</div>
        <div class="overflow-x-auto">
          <table class="w-full text-sm text-left">
            <thead class="bg-slate-50 text-xs uppercase text-slate-500 font-extrabold">
              <tr><th class="px-5 py-3">Guest</th><th class="px-5 py-3">Date & Time</th><th class="px-5 py-3">Party</th><th class="px-5 py-3">Status</th><th class="px-5 py-3 text-right">Update</th></tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${reservations
                .map(
                  (r) => `
                <tr>
                  <td class="px-5 py-3"><div class="font-bold">${escapeHtml(r.customer_name)}</div><div class="text-xs text-slate-400">${escapeHtml(r.customer_phone)}</div></td>
                  <td class="px-5 py-3 text-xs font-bold">${String(r.reservation_date).slice(0, 10)} at ${escapeHtml(r.reservation_time)}</td>
                  <td class="px-5 py-3 font-extrabold">${r.party_size} guests</td>
                  <td class="px-5 py-3"><span class="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 uppercase">${escapeHtml(r.status)}</span></td>
                  <td class="px-5 py-3 text-right space-x-1">
                    <button data-res-status="${r.id}:confirmed" class="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-700 text-xs font-bold">Confirm</button>
                    <button data-res-status="${r.id}:seated" class="px-2.5 py-1 rounded-lg bg-sky-100 text-sky-700 text-xs font-bold">Seated</button>
                    <button data-res-status="${r.id}:cancelled" class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-600 text-xs font-bold">Cancel</button>
                  </td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>

      ${
        isOwner
          ? `<div class="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
              <div class="font-extrabold text-base">Customer Contact Inbox (${messages.length})</div>
              ${
                messages.length === 0
                  ? `<div class="text-sm text-slate-400">No messages yet.</div>`
                  : messages
                      .map(
                        (m) => `
                      <div class="p-4 rounded-2xl border ${m.is_read ? "border-slate-100 bg-slate-50" : "border-orange-200 bg-orange-50/50"} flex flex-col sm:flex-row justify-between gap-3">
                        <div class="space-y-1">
                          <div class="font-extrabold text-sm">${escapeHtml(m.subject)} ${!m.is_read ? '<span class="px-2 py-0.5 rounded-full bg-orange-500 text-white text-[10px] ml-1">NEW</span>' : ""}</div>
                          <div class="text-xs text-slate-500">From: ${escapeHtml(m.sender_name)} (${escapeHtml(m.sender_email)} ${escapeHtml(m.sender_phone || "")})</div>
                          <p class="text-sm text-slate-700 pt-1">${escapeHtml(m.message)}</p>
                        </div>
                        ${
                          !m.is_read
                            ? `<button data-read-msg="${m.id}" class="self-start px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold shrink-0">Mark Read</button>`
                            : ""
                        }
                      </div>`
                      )
                      .join("")
              }
            </div>`
          : ""
      }
    `;

    el.querySelectorAll("[data-res-status]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const [id, status] = btn.getAttribute("data-res-status").split(":");
        try {
          await request(`/reservations/${id}/status`, { method: "PATCH", body: { status } });
          toast(`Reservation marked ${status}`, "success");
          selectTab("owner-reservations");
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });

    el.querySelectorAll("[data-read-msg]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await request(`/contact/${btn.getAttribute("data-read-msg")}/read`, { method: "PATCH" });
          toast("Message marked as read", "info");
          selectTab("owner-reservations");
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });
  }

  // ==================== 11. STAFF MANAGEMENT ====================
  async function renderOwnerStaff(el) {
    const res = await request("/staff");
    const staff = res.data || [];

    el.innerHTML = `
      <form id="addStaffForm" class="bg-white rounded-3xl border border-slate-200 p-5 grid sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
        <input name="name" required placeholder="Staff Name *" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        <input name="email" type="email" required placeholder="Login Email *" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        <input name="password" type="password" minlength="6" required placeholder="Password *" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
        <select name="role" class="px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold">
          <option value="cashier">Cashier / Waiter</option>
          <option value="kitchen">Kitchen Staff</option>
          <option value="owner">Co-Owner / Manager</option>
        </select>
        <button type="submit" class="py-2.5 rounded-xl bg-slate-900 hover:bg-orange-600 text-white font-extrabold text-xs">+ Add Staff</button>
      </form>

      <div class="bg-white rounded-3xl border border-slate-200 overflow-hidden">
        <table class="w-full text-sm text-left">
          <thead class="bg-slate-50 text-xs uppercase text-slate-500 font-extrabold">
            <tr><th class="px-5 py-3">Name</th><th class="px-5 py-3">Email</th><th class="px-5 py-3">Role</th><th class="px-5 py-3">Status</th><th class="px-5 py-3 text-right">Action</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${staff
              .map(
                (s) => `
              <tr>
                <td class="px-5 py-3 font-extrabold">${escapeHtml(s.name)}</td>
                <td class="px-5 py-3 text-xs text-slate-500">${escapeHtml(s.email)}</td>
                <td class="px-5 py-3 uppercase text-xs font-black text-orange-600">${escapeHtml(s.role)}</td>
                <td class="px-5 py-3"><span class="px-2.5 py-1 rounded-full text-xs font-bold ${s.is_active ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}">${s.is_active ? "Active" : "Disabled"}</span></td>
                <td class="px-5 py-3 text-right">
                  ${
                    s.id !== state.me.id
                      ? `<button data-toggle-staff="${s.id}:${!s.is_active}" class="px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-bold">${s.is_active ? "Disable" : "Enable"}</button>`
                      : `<span class="text-xs text-slate-400">You</span>`
                  }
                </td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    document.getElementById("addStaffForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      try {
        await request("/staff", { method: "POST", body });
        toast("Staff account created!", "success");
        selectTab("owner-staff");
      } catch (err) {
        toast(err.message, "error");
      }
    });

    el.querySelectorAll("[data-toggle-staff]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const [id, active] = btn.getAttribute("data-toggle-staff").split(":");
        try {
          await request(`/staff/${id}`, { method: "PATCH", body: { isActive: active === "true" } });
          toast("Staff updated", "success");
          selectTab("owner-staff");
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });
  }

  // ==================== 12. SUBSCRIPTION & REAL KHQR CHECKOUT ====================
  async function openSubKhqrCheckout(planCode) {
    const plan = state.plans.find((p) => p.code === planCode);
    if (!plan) return;
    let currency = "USD";
    let currentPayload = "";

    const modal = document.getElementById("subKhqrModal");
    const body = document.getElementById("subKhqrModalBody");
    document.getElementById("subKhqrModalTitle").textContent = `Subscribe: ${plan.name} Plan`;

    body.innerHTML = `
      <div class="rounded-3xl border border-slate-200 overflow-hidden text-center shadow-sm">
        <div class="khqr-red text-white py-2.5 px-4 flex items-center justify-between">
          <span class="font-black text-xs tracking-widest">KHQR • KAMONG SAAS</span>
          <div class="inline-flex rounded-lg bg-black/20 p-0.5 text-[11px] font-extrabold">
            <button type="button" data-sub-curr="USD" class="sub-curr-btn px-2 py-0.5 rounded bg-white text-rose-600">USD</button>
            <button type="button" data-sub-curr="KHR" class="sub-curr-btn px-2 py-0.5 rounded text-white">KHR</button>
          </div>
        </div>
        <div class="p-4 bg-white space-y-2">
          <div class="text-xs font-bold text-slate-500" id="subKhqrMerchant">Kamong SaaS Platform</div>
          <div class="text-2xl font-black text-slate-900" id="subKhqrAmt">${money(plan.priceMonthly)}</div>
          <div id="subKhqrImgBox" class="w-48 h-48 mx-auto rounded-2xl border border-slate-200 p-2 bg-white flex items-center justify-center">
            <span class="text-xs text-slate-400 font-bold">Generating Bakong KHQR...</span>
          </div>
          <div class="text-[11px] font-mono text-slate-500" id="subKhqrAcc"></div>
          <button type="button" id="copySubKhqrBtn" class="px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700">Copy KHQR Payload</button>
        </div>
      </div>
      <button id="confirmSubKhqrActivateBtn" class="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm">
        Confirm KHQR Paid & Activate ${escapeHtml(plan.name)}
      </button>
    `;

    async function loadSubQr() {
      const box = document.getElementById("subKhqrImgBox");
      box.innerHTML = `<span class="text-xs text-slate-400 font-bold">Generating KHQR...</span>`;
      try {
        const res = await request("/qr/khqr/subscription", {
          method: "POST",
          body: { planCode, billingMonths: 1, currency }
        });
        const k = res.data;
        currentPayload = k.qrString;
        document.getElementById("subKhqrMerchant").textContent = `${k.merchantName} (${k.merchantCity})`;
        document.getElementById("subKhqrAmt").textContent = formatKhqrAmount(k.amount, k.currency);
        document.getElementById("subKhqrAcc").textContent = k.bankAccountNumber
          ? `${k.acquiringBank || "Bank"} • Acc: ${k.bankAccountNumber} • Ref: ${k.billRef}`
          : `Bakong ID: ${k.bakongAccountId} • Ref: ${k.billRef}`;
        box.innerHTML = `<img src="${k.qrDataUrl}" alt="Bakong KHQR" class="w-full h-full object-contain rounded-lg" />`;
      } catch (err) {
        box.innerHTML = `<span class="text-xs text-rose-600 font-bold">${escapeHtml(err.message)}</span>`;
      }
    }

    body.querySelectorAll(".sub-curr-btn").forEach((b) => {
      b.addEventListener("click", () => {
        currency = b.getAttribute("data-sub-curr");
        body.querySelectorAll(".sub-curr-btn").forEach((btn) => {
          btn.className = btn === b
            ? "sub-curr-btn px-2 py-0.5 rounded bg-white text-rose-600"
            : "sub-curr-btn px-2 py-0.5 rounded text-white";
        });
        loadSubQr();
      });
    });

    document.getElementById("copySubKhqrBtn").addEventListener("click", async () => {
      if (!currentPayload) return;
      try {
        await navigator.clipboard.writeText(currentPayload);
        toast("Subscription KHQR copied!", "success");
      } catch (_e) {}
    });

    document.getElementById("confirmSubKhqrActivateBtn").addEventListener("click", async () => {
      try {
        const r = await request("/subscriptions/checkout", {
          method: "POST",
          body: { planCode, paymentMethod: "khqr", billingMonths: 1 }
        });
        modal.classList.add("hidden");
        modal.classList.remove("flex");
        toast(r.message, "success");
        await loadSession();
      } catch (err) {
        toast(err.message, "error");
      }
    });

    modal.classList.remove("hidden");
    modal.classList.add("flex");
    loadSubQr();
  }

  async function renderOwnerSubscription(el) {
    const res = await request("/subscriptions/current");
    const { active, canStartTrial, usage, history } = res.data;

    el.innerHTML = `
      ${canStartTrial ? `<div class="rounded-3xl bg-gradient-to-r from-emerald-600 to-teal-600 p-6 text-white flex flex-wrap items-center justify-between gap-4 shadow-lg">
        <div class="space-y-1"><div class="text-xs font-black uppercase text-emerald-100">🎁 Free Trial Eligible</div><div class="text-xl font-extrabold">Try the Pro Package Free for 7 Days ($0 Today)</div><div class="text-xs text-emerald-50">Unlock up to 40 tables, 15 staff, Inventory Alerts & Profit Analytics immediately.</div></div>
        <button id="dashStartTrialBtn" class="px-6 py-3 rounded-2xl bg-white hover:bg-emerald-50 text-emerald-800 font-extrabold text-sm shrink-0 shadow">🚀 Start 7-Day Free Pro Trial</button>
      </div>` : ""}
      <div class="grid md:grid-cols-3 gap-4">
        <div class="bg-slate-900 text-white rounded-3xl p-6 space-y-2">
          <div class="text-xs font-bold text-slate-400 uppercase">Current Subscription</div>
          <div class="text-3xl font-black text-amber-400">${active ? escapeHtml(active.plan_name) : "No Active Plan"}</div>
          <div class="text-xs text-slate-300">${active ? `Expires ${new Date(active.ends_at).toLocaleDateString()} • Ref: ${escapeHtml(active.transaction_ref)}` : "Subscribe below to unlock your restaurant!"}</div>
        </div>
        <div class="bg-white rounded-3xl border border-slate-200 p-6 space-y-2">
          <div class="text-xs font-bold text-slate-500">Tables Usage</div>
          <div class="text-2xl font-black">${usage.tablesUsed} / ${active?.max_tables || "∞"}</div>
          <div class="text-xs text-slate-400">Active restaurant dining tables</div>
        </div>
        <div class="bg-white rounded-3xl border border-slate-200 p-6 space-y-2">
          <div class="text-xs font-bold text-slate-500">Staff Usage</div>
          <div class="text-2xl font-black">${usage.staffUsed} / ${active?.max_staff || "∞"}</div>
          <div class="text-xs text-slate-400">Active owner, cashier & kitchen users</div>
        </div>
      </div>

      <div class="grid md:grid-cols-3 gap-5">
        ${state.plans
          .map((p) => {
            const isCurrent = active && active.plan_code === p.code;
            return `
            <div class="bg-white rounded-3xl border-2 ${isCurrent ? "border-emerald-500" : "border-slate-200"} p-6 flex flex-col justify-between space-y-4">
              <div class="space-y-2">
                <div class="flex items-center justify-between">
                  <h3 class="text-lg font-extrabold">${escapeHtml(p.name)}</h3>
                  ${isCurrent ? `<span class="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[11px] font-black">ACTIVE</span>` : ""}
                </div>
                <div class="text-3xl font-black">${money(p.priceMonthly)}<span class="text-xs font-bold text-slate-400">/mo</span></div>
                <ul class="space-y-1.5 text-xs text-slate-600 pt-2">
                  ${(p.features || []).map((f) => `<li>✓ ${escapeHtml(f)}</li>`).join("")}
                </ul>
              </div>
              <div class="flex gap-2">
                <button data-sub-khqr="${p.code}" class="flex-1 py-2.5 rounded-xl khqr-red hover:opacity-95 text-white text-xs font-extrabold">Pay Bakong KHQR</button>
                <button data-sub-card="${p.code}" class="flex-1 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold">Pay Card</button>
              </div>
            </div>`;
          })
          .join("")}
      </div>

      <div class="bg-white rounded-3xl border border-slate-200 overflow-hidden">
        <div class="p-5 border-b border-slate-100 font-extrabold text-sm">Billing History</div>
        <table class="w-full text-xs text-left">
          <thead class="bg-slate-50 uppercase text-slate-500 font-extrabold">
            <tr><th class="px-5 py-3">Transaction Ref</th><th class="px-5 py-3">Plan</th><th class="px-5 py-3">Method</th><th class="px-5 py-3">Status</th><th class="px-5 py-3 text-right">Amount</th></tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${history
              .map(
                (h) => `
              <tr>
                <td class="px-5 py-3 font-mono font-bold">${escapeHtml(h.transaction_ref)}</td>
                <td class="px-5 py-3 font-bold">${escapeHtml(h.plan_name)}</td>
                <td class="px-5 py-3 uppercase">${escapeHtml(h.payment_method)}</td>
                <td class="px-5 py-3 uppercase font-bold">${escapeHtml(h.status)}</td>
                <td class="px-5 py-3 text-right font-black">${money(h.amount_paid)}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    document.getElementById("dashStartTrialBtn")?.addEventListener("click", async () => {
      try { const r = await request("/subscriptions/start-trial", { method: "POST" }); toast(r.message, "success"); await loadSession(); } catch (err) { toast(err.message, "error"); }
    });
    el.querySelectorAll("[data-sub-khqr]").forEach((btn) => {
      btn.addEventListener("click", () => openSubKhqrCheckout(btn.getAttribute("data-sub-khqr")));
    });

    el.querySelectorAll("[data-sub-card]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          const r = await request("/subscriptions/checkout", {
            method: "POST",
            body: { planCode: btn.getAttribute("data-sub-card"), paymentMethod: "card", billingMonths: 1 }
          });
          toast(r.message, "success");
          await loadSession();
        } catch (err) {
          toast(err.message, "error");
        }
      });
    });
  }

  // ==================== 13. RESTAURANT PROFILE & DIRECT ABA/ACLEDA KHQR SETTINGS ====================
  function detectBankPreset(r) {
    const id = String(r.bakong_account_id || "").toLowerCase();
    const hasAcc = Boolean(r.khqr_bank_account);
    if (hasAcc && id === "abaakhppxxx@abaa") return "aba";
    if (hasAcc && id === "aclbkhppxxx@aclb") return "acleda";
    if (hasAcc && id === "wingkhppxxx@wing") return "wing";
    if (hasAcc && id === "chmbkhppxxx@chmb") return "chipmong";
    if (hasAcc && id === "cadikhppxxx@cadi") return "canadia";
    if (hasAcc) return "custom_bank";
    return "bakong";
  }

  function renderOwnerSettings(el) {
    const r = state.me.restaurant || {};
    const currentPreset = detectBankPreset(r);

    const PRESETS = {
      aba: { tag: "29", id: "abaakhppxxx@abaa", bank: "ABA Bank" },
      acleda: { tag: "29", id: "aclbkhppxxx@aclb", bank: "ACLEDA Bank" },
      wing: { tag: "29", id: "wingkhppxxx@wing", bank: "Wing Bank" },
      chipmong: { tag: "29", id: "chmbkhppxxx@chmb", bank: "Chip Mong Bank" },
      canadia: { tag: "29", id: "cadikhppxxx@cadi", bank: "Canadia Bank" }
    };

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
            <div><label class="block text-xs font-bold text-slate-600 mb-1">Description</label><textarea name="description" rows="2" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm">${escapeHtml(r.description)}</textarea></div>
            <div class="grid sm:grid-cols-2 gap-4">
              <div><label class="block text-xs font-bold text-slate-600 mb-1">Opening Hours</label><input name="openingHours" value="${escapeHtml(r.opening_hours)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
              <div><label class="block text-xs font-bold text-slate-600 mb-1">Email</label><input name="email" value="${escapeHtml(r.email)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
            </div>
            <div><label class="block text-xs font-bold text-slate-600 mb-1">Address</label><input name="address" value="${escapeHtml(r.address)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" /></div>
          </div>

          <div class="border-t border-slate-100 pt-5 space-y-4">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <span class="px-2.5 py-1 rounded-full bg-rose-100 text-rose-700 text-[10px] font-black uppercase">Direct ABA / ACLEDA / KHQR</span>
                <h2 class="font-extrabold text-base text-slate-900 mt-1">Receiving Bank Account (No Bakong Wallet Needed)</h2>
                <p class="text-xs text-slate-500 mt-0.5">Receive payments directly into your <strong>ABA</strong> or <strong>ACLEDA</strong> bank account number, or import your existing ABA/ACLEDA QR image in 1 click.</p>
              </div>
            </div>

            <!-- 1-Click Import from Existing ABA / ACLEDA QR Image -->
            <div class="rounded-2xl bg-orange-50/70 border border-orange-200 p-4 space-y-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div class="text-xs font-extrabold text-orange-900">✨ Fastest & 100% Exact: Import Your Existing ABA / ACLEDA QR</div>
                  <div class="text-[11px] text-orange-700">Save your Receive QR from ABA Mobile or ACLEDA Mobile and upload it here—we auto-fill every bank field accurately.</div>
                </div>
                <label class="cursor-pointer px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold shrink-0">
                  Upload QR Image
                  <input type="file" id="importKhqrImageInput" accept="image/*" class="hidden" />
                </label>
              </div>
              <div id="hiddenQrFileDecoder" class="hidden"></div>
              <div class="flex gap-2">
                <input type="text" id="pasteKhqrStringInput" placeholder="Or paste raw KHQR text string (starts with 000201...) here" class="flex-1 px-3 py-2 rounded-xl bg-white border border-orange-200 text-xs font-mono" />
                <button type="button" id="decodeKhqrStringBtn" class="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-extrabold">Auto-Fill</button>
              </div>
            </div>

            <!-- Bank Preset Selector -->
            <div class="grid sm:grid-cols-2 gap-4">
              <div>
                <label class="block text-xs font-bold text-slate-600 mb-1">Receiving Bank / Method</label>
                <select id="bankPresetSelect" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold bg-white">
                  <option value="aba" ${currentPreset === "aba" ? "selected" : ""}>ABA Bank (Direct Bank Account)</option>
                  <option value="acleda" ${currentPreset === "acleda" ? "selected" : ""}>ACLEDA Bank (Direct Bank Account)</option>
                  <option value="wing" ${currentPreset === "wing" ? "selected" : ""}>Wing Bank (Direct Bank Account)</option>
                  <option value="chipmong" ${currentPreset === "chipmong" ? "selected" : ""}>Chip Mong Bank (Direct Bank Account)</option>
                  <option value="canadia" ${currentPreset === "canadia" ? "selected" : ""}>Canadia Bank (Direct Bank Account)</option>
                  <option value="custom_bank" ${currentPreset === "custom_bank" ? "selected" : ""}>Other Bank / Imported Merchant QR</option>
                  <option value="bakong" ${currentPreset === "bakong" ? "selected" : ""}>Bakong Wallet ID (username@bank)</option>
                </select>
              </div>
              <div id="bankAccountFieldWrap" class="${currentPreset === "bakong" ? "hidden" : ""}">
                <label class="block text-xs font-bold text-slate-600 mb-1">Bank Account Number *</label>
                <input name="khqrBankAccount" id="setBankAccount" value="${escapeHtml(r.khqr_bank_account || "")}" placeholder="e.g. 001234567 (ABA / ACLEDA)" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono font-bold" />
              </div>
            </div>

            <div class="grid sm:grid-cols-3 gap-4">
              <div>
                <label class="block text-xs font-bold text-slate-600 mb-1">Bank / Bakong Identifier (Tag 00)</label>
                <input name="bakongAccountId" id="setBakongId" value="${escapeHtml(r.bakong_account_id || "abaakhppxxx@abaa")}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-mono" />
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-600 mb-1">Acquiring Bank Name (Tag 02)</label>
                <input name="khqrAcquiringBank" id="setAcqBank" value="${escapeHtml(r.khqr_acquiring_bank || "")}" placeholder="ABA Bank / ACLEDA Bank" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-600 mb-1">KHQR Account Type</label>
                <select name="khqrTag" id="setKhqrTag" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold">
                  <option value="29" ${(r.khqr_tag || "29") === "29" ? "selected" : ""}>Personal / Individual (Tag 29)</option>
                  <option value="30" ${r.khqr_tag === "30" ? "selected" : ""}>Business Merchant (Tag 30)</option>
                </select>
              </div>
            </div>

            <div class="grid sm:grid-cols-3 gap-4">
              <div>
                <label class="block text-xs font-bold text-slate-600 mb-1">Account Holder Name (max 25)</label>
                <input name="khqrMerchantName" id="setKhqrName" maxlength="25" value="${escapeHtml(r.khqr_merchant_name || r.name || "")}" placeholder="e.g. MUT SORIYA" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-600 mb-1">Account Currency *</label>
                <select name="khqrCurrency" id="setKhqrCurrency" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-bold">
                  <option value="USD" ${(r.khqr_currency || "USD") === "USD" ? "selected" : ""}>USD ($) Account</option>
                  <option value="KHR" ${r.khqr_currency === "KHR" ? "selected" : ""}>KHR (៛) Account</option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-600 mb-1">USD → KHR Rate</label>
                <input name="khrExchangeRate" type="number" min="100" value="${escapeHtml(r.khr_exchange_rate || 4100)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm" />
              </div>
            </div>
            <input type="hidden" name="khqrMerchantCity" id="setKhqrCity" value="${escapeHtml(r.khqr_merchant_city || "Phnom Penh")}" />
            <div class="text-[11px] text-slate-500">
              💡 <strong>Tip:</strong> Match <em>Account Currency</em> to your actual bank account (choose USD for an ABA/ACLEDA USD account, or KHR for a Riel account).
            </div>
          </div>

          <div class="flex flex-wrap gap-3 pt-2">
            <button type="submit" class="px-6 py-3 rounded-2xl bg-slate-900 hover:bg-orange-600 text-white font-extrabold text-xs">Save Profile & Bank KHQR</button>
            <button type="button" id="previewKhqrBtn" class="px-5 py-3 rounded-2xl khqr-red hover:opacity-95 text-white font-extrabold text-xs">Test Scan My KHQR ($1.00)</button>
          </div>
        </form>

        <!-- Live KHQR Preview Panel -->
        <div class="bg-white rounded-3xl border border-slate-200 p-5 space-y-3 text-center">
          <div class="text-xs font-black uppercase tracking-wider text-slate-500">Live Bank KHQR Preview</div>
          <div id="settingsKhqrPreviewBox" class="rounded-3xl border border-slate-200 overflow-hidden">
            <div class="khqr-red text-white py-2 font-black text-xs tracking-widest">KHQR</div>
            <div class="p-5 text-xs text-slate-400 font-semibold">
              Enter your ABA or ACLEDA account number (or upload your QR image) and click <strong>"Test Scan My KHQR"</strong> to scan it directly with ABA Mobile or ACLEDA Mobile!
            </div>
          </div>
        </div>
      </div>
    `;

    // Bank preset change behavior
    const presetSel = document.getElementById("bankPresetSelect");
    const accWrap = document.getElementById("bankAccountFieldWrap");
    const bakongIdEl = document.getElementById("setBakongId");
    const bankAccEl = document.getElementById("setBankAccount");
    const acqBankEl = document.getElementById("setAcqBank");
    const tagEl = document.getElementById("setKhqrTag");

    presetSel.addEventListener("change", () => {
      const val = presetSel.value;
      if (val === "bakong") {
        accWrap.classList.add("hidden");
        bankAccEl.value = "";
        acqBankEl.value = "";
        tagEl.value = "29";
        if (bakongIdEl.value.includes("khppxxx@")) bakongIdEl.value = "";
        bakongIdEl.placeholder = "yourname@abaa";
      } else {
        accWrap.classList.remove("hidden");
        if (PRESETS[val]) {
          bakongIdEl.value = PRESETS[val].id;
          acqBankEl.value = PRESETS[val].bank;
          tagEl.value = PRESETS[val].tag;
        }
      }
    });

    async function applyDecodedKhqr(rawText) {
      try {
        const res = await request("/qr/khqr/decode", { method: "POST", body: { qrString: rawText } });
        const d = res.data;
        bakongIdEl.value = d.bakongAccountId || "";
        bankAccEl.value = d.bankAccountNumber || "";
        acqBankEl.value = d.acquiringBank || "";
        tagEl.value = d.merchantTag || "29";
        if (d.merchantName) document.getElementById("setKhqrName").value = d.merchantName;
        if (d.merchantCity) document.getElementById("setKhqrCity").value = d.merchantCity;
        if (d.currency) document.getElementById("setKhqrCurrency").value = d.currency;

        const detected = detectBankPreset({
          bakong_account_id: d.bakongAccountId,
          khqr_bank_account: d.bankAccountNumber
        });
        presetSel.value = detected;
        accWrap.classList.toggle("hidden", detected === "bakong");

        toast(`Imported ${d.acquiringBank || d.bakongAccountId} (${d.bankAccountNumber || "Bakong Wallet"})! Click Test Scan or Save.`, "success");
        document.getElementById("previewKhqrBtn").click();
      } catch (err) {
        toast(err.message, "error");
      }
    }

    // 1-Click QR Image File Upload Decoder
    document.getElementById("importKhqrImageInput").addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (typeof window.Html5Qrcode === "undefined") {
        toast("QR decoder library not loaded. Paste the raw KHQR text instead.", "error");
        return;
      }
      try {
        const scanner = new window.Html5Qrcode("hiddenQrFileDecoder");
        const decodedText = await scanner.scanFile(file, false);
        scanner.clear();
        document.getElementById("pasteKhqrStringInput").value = decodedText;
        await applyDecodedKhqr(decodedText);
      } catch (_err) {
        toast("Could not read QR from that image. Try cropping closer to the QR square or paste the QR string.", "error");
      } finally {
        e.target.value = "";
      }
    });

    document.getElementById("decodeKhqrStringBtn").addEventListener("click", () => {
      const raw = document.getElementById("pasteKhqrStringInput").value.trim();
      if (!raw) return toast("Please paste a KHQR text string first", "warning");
      applyDecodedKhqr(raw);
    });

    document.getElementById("restSettingsForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      if (presetSel.value === "bakong") {
        body.khqrBankAccount = "";
        body.khqrAcquiringBank = "";
      }
      try {
        await request("/restaurants/current", { method: "PATCH", body });
        toast("Restaurant profile & Bank KHQR settings saved!", "success");
        await loadSession();
      } catch (err) {
        toast(err.message, "error");
      }
    });

    document.getElementById("previewKhqrBtn").addEventListener("click", async () => {
      const box = document.getElementById("settingsKhqrPreviewBox");
      const curr = document.getElementById("setKhqrCurrency").value;
      const testAmt = curr === "KHR" ? 4100 : 1.0;
      const isBakong = presetSel.value === "bakong";
      try {
        const res = await request("/qr/khqr/preview", {
          method: "POST",
          body: {
            merchantTag: tagEl.value,
            bakongAccountId: bakongIdEl.value.trim(),
            bankAccountNumber: isBakong ? "" : bankAccEl.value.trim(),
            acquiringBank: isBakong ? "" : acqBankEl.value.trim(),
            merchantName: document.getElementById("setKhqrName").value.trim(),
            merchantCity: document.getElementById("setKhqrCity").value.trim(),
            currency: curr,
            amount: testAmt
          }
        });
        const k = res.data;
        const subLabel = k.bankAccountNumber
          ? `${k.acquiringBank || "Bank"} • Acc: ${k.bankAccountNumber}`
          : `Bakong ID: ${k.bakongAccountId}`;
        box.innerHTML = `
          <div class="khqr-red text-white py-2 font-black text-xs tracking-widest">KHQR • LIVE TEST</div>
          <div class="p-4 bg-white space-y-2">
            <div class="text-xs font-bold text-slate-500">${escapeHtml(k.merchantName)} (${escapeHtml(k.merchantCity)})</div>
            <div class="text-xl font-black text-slate-900">${formatKhqrAmount(k.amount, k.currency)}</div>
            <img src="${k.qrDataUrl}" alt="Test Bank KHQR" class="w-44 h-44 mx-auto rounded-xl border border-slate-100 p-1" />
            <div class="text-[11px] font-mono text-slate-600 font-bold">${escapeHtml(subLabel)}</div>
          </div>`;
        toast("Real Bank KHQR preview ready — scan with ABA or ACLEDA Mobile!", "success");
      } catch (err) {
        toast(err.message, "error");
      }
    });
  }

  // ==================== GLOBAL EVENTS ====================
  function bindEvents() {
    document.getElementById("loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = document.getElementById("loginSubmitBtn");
      btn.disabled = true;
      btn.textContent = "Signing in...";
      try {
        const res = await request("/auth/login", {
          method: "POST",
          skipAuth: true,
          body: {
            email: document.getElementById("loginEmail").value.trim(),
            password: document.getElementById("loginPassword").value
          }
        });
        setToken(res.data.token);
        setStoredUser(res.data.user);
        toast(`Welcome back, ${res.data.user.name}!`, "success");
        state.activeTab = "";
        await loadSession();
      } catch (err) {
        toast(err.message, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "Sign In to Workspace →";
      }
    });

    document.querySelectorAll(".demo-login-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.getElementById("loginEmail").value = btn.getAttribute("data-demo-email");
        document.getElementById("loginPassword").value = "Pass1234!";
        document.getElementById("loginForm").requestSubmit();
      });
    });

    document.addEventListener("click", (e) => {
      const tabBtn = e.target.closest("[data-tab]");
      if (tabBtn) {
        selectTab(tabBtn.getAttribute("data-tab"));
        return;
      }
      const jumpBtn = e.target.closest("[data-tab-jump]");
      if (jumpBtn) {
        selectTab(jumpBtn.getAttribute("data-tab-jump"));
      }
    });

    document.getElementById("goSubscribeTabBtn")?.addEventListener("click", () => selectTab("owner-subscription"));
    document.getElementById("upgradeFromTrialBtn")?.addEventListener("click", () => selectTab("owner-subscription"));
    document.getElementById("refreshWorkspaceBtn")?.addEventListener("click", () => selectTab(state.activeTab));

    document.getElementById("logoutBtn")?.addEventListener("click", () => {
      clearSession();
      state.me = null;
      state.activeTab = "";
      toast("Signed out", "info");
      showLogin();
    });

    document.getElementById("closePosModalBtn")?.addEventListener("click", () => {
      const m = document.getElementById("posCheckoutModal");
      m.classList.add("hidden");
      m.classList.remove("flex");
    });

    document.getElementById("closeReceiptBtn")?.addEventListener("click", () => {
      const m = document.getElementById("receiptModal");
      m.classList.add("hidden");
      m.classList.remove("flex");
    });

    document.getElementById("closeQrSheetBtn")?.addEventListener("click", () => {
      const m = document.getElementById("qrSheetModal");
      m.classList.add("hidden");
      m.classList.remove("flex");
    });

    document.getElementById("triggerPrintQrSheetBtn")?.addEventListener("click", () => {
      document.body.classList.add("printing-qr-sheet");
      window.print();
      setTimeout(() => document.body.classList.remove("printing-qr-sheet"), 500);
    });

    document.getElementById("closeSubKhqrBtn")?.addEventListener("click", () => {
      const m = document.getElementById("subKhqrModal");
      m.classList.add("hidden");
      m.classList.remove("flex");
    });
  }

  applyDomTranslations();
  onLangChange(() => { if (state.me) { renderSidebarNav(); selectTab(state.activeTab); } });
  bindEvents();
  loadSession();
})();
