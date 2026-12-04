(() => {
  const { request, money, escapeHtml, toast, setToken, setStoredUser } = window.KamongAPI;

  const state = {
    restaurants: [],
    currentSlug: "kamong-bistro",
    restaurant: null,
    menu: [],
    tables: [],
    tableQrBatch: [],
    plans: [],
    category: "all",
    search: "",
    orderType: "dine_in",
    selectedTable: "",
    cart: [],
    activeView: "home",
    trackerOrderNumber: "",
    trackerInterval: null,
    onboardingPlan: null,
    onboardingPayMethod: "khqr",
    onboardingCurrency: "USD",
    onboardingKhqrString: "",
    html5Scanner: null
  };

  const VIEWS = [
    "home",
    "menu",
    "service-dinein",
    "service-takeaway",
    "service-reservation",
    "service-plans",
    "about",
    "contact"
  ];

  function getOrigin() {
    return window.location.origin;
  }

  function formatKhqrAmount(amount, currency) {
    if (currency === "KHR") return `${Number(amount || 0).toLocaleString()} KHR`;
    return money(amount);
  }

  // ==================== NAVIGATION & VIEWS ====================
  function showView(viewName, updateHash = true) {
    if (!VIEWS.includes(viewName)) viewName = "home";
    state.activeView = viewName;

    VIEWS.forEach((v) => {
      const el = document.getElementById(`view-${v}`);
      if (el) el.classList.toggle("hidden", v !== viewName);
    });

    document.querySelectorAll(".nav-link").forEach((btn) => {
      const target = btn.getAttribute("data-nav");
      const isServiceActive = viewName.startsWith("service-") && btn.id === "servicesDropdownBtn";
      const active = target === viewName || isServiceActive;
      btn.classList.toggle("bg-orange-50", active);
      btn.classList.toggle("text-orange-600", active);
    });

    document.getElementById("mobileNavPanel")?.classList.add("hidden");
    document.getElementById("servicesDropdown")?.classList.remove("open");

    if (updateHash) {
      window.history.replaceState(null, "", buildUrl(state.currentSlug, state.selectedTable, viewName));
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (window.lucide) window.lucide.createIcons();
  }

  function buildUrl(slug, table, hashView) {
    const params = new URLSearchParams();
    if (slug) params.set("restaurant", slug);
    if (table) params.set("table", table);
    const qs = params.toString();
    return `${window.location.pathname}${qs ? "?" + qs : ""}#${hashView || "home"}`;
  }

  // ==================== DATA LOADING ====================
  async function loadPublicRestaurants() {
    try {
      const res = await request("/restaurants/public", { skipAuth: true });
      state.restaurants = res.data || [];
      const selectors = [
        document.getElementById("restaurantSwitcher"),
        document.getElementById("mobileRestaurantSwitcher")
      ].filter(Boolean);

      if (state.restaurants.length > 0) {
        const exists = state.restaurants.some((r) => r.slug === state.currentSlug);
        if (!exists) state.currentSlug = state.restaurants[0].slug;

        selectors.forEach((sel) => {
          sel.innerHTML = state.restaurants
            .map(
              (r) =>
                `<option value="${escapeHtml(r.slug)}" ${r.slug === state.currentSlug ? "selected" : ""}>${escapeHtml(r.name)}</option>`
            )
            .join("");
        });
      }
    } catch (err) {
      console.error("Failed loading public restaurants:", err);
    }
  }

  async function loadRestaurantBundle() {
    try {
      const baseParam = encodeURIComponent(getOrigin());
      const slugParam = encodeURIComponent(state.currentSlug);
      const [restRes, menuRes, qrBatchRes] = await Promise.all([
        request(`/restaurants/public/${slugParam}`, { skipAuth: true }),
        request(`/menu?restaurant=${slugParam}`, { skipAuth: true }),
        request(`/qr/tables/batch?restaurant=${slugParam}&baseUrl=${baseParam}`, { skipAuth: true })
      ]);

      state.restaurant = restRes.data;
      state.menu = menuRes.data || [];
      state.tableQrBatch = qrBatchRes.data?.tables || [];
      state.tables = state.tableQrBatch;

      renderRestaurantDetails();
      renderTableControls();
      renderHomeFeatured();
      renderMenuGrid();
      renderPublicQrGrid();
    } catch (err) {
      toast(err.message || "Could not load restaurant data", "error");
    }
  }

  async function loadPlans() {
    try {
      const res = await request("/plans", { skipAuth: true });
      state.plans = res.data || [];
      renderPlans();
    } catch (err) {
      console.error(err);
    }
  }

  // ==================== RENDERING ====================
  function renderRestaurantDetails() {
    const r = state.restaurant;
    if (!r) return;
    document.getElementById("navRestaurantSubtitle").textContent = r.name;
    document.getElementById("heroRestaurantName").textContent = r.name;
    document.getElementById("heroTagline").textContent = r.tagline || r.description || "";
    document.getElementById("heroHours").textContent = r.opening_hours || "Daily 7:00 AM - 10:00 PM";
    document.getElementById("aboutRestaurantName").textContent = r.name;
    document.getElementById("aboutRestaurantDesc").textContent = r.description || r.tagline || "";
    document.getElementById("contactRestName").textContent = r.name;
    document.getElementById("contactAddress").textContent = r.address || "Phnom Penh, Cambodia";
    document.getElementById("contactPhone").textContent = r.phone || "+855 23 888 901";
    document.getElementById("contactEmail").textContent = r.email || "hello@kamong.app";
    document.getElementById("contactHours").textContent = r.opening_hours || "Daily 7:00 AM - 10:00 PM";
    document.getElementById("resInfoHours").textContent = r.opening_hours || "Daily 7:00 AM - 10:00 PM";
    document.getElementById("resInfoPhone").textContent = r.phone || "+855 23 888 901";
    document.getElementById("resInfoAddress").textContent = r.address || "Phnom Penh, Cambodia";
  }

  function renderTableControls() {
    const sel = document.getElementById("customerTableSelect");
    if (!sel) return;
    if (state.tables.length === 0) {
      sel.innerHTML = `<option value="">No tables</option>`;
      return;
    }
    if (!state.selectedTable || !state.tables.some((t) => t.tableNumber === state.selectedTable)) {
      state.selectedTable = state.tables[0].tableNumber;
    }
    sel.innerHTML = state.tables
      .map(
        (t) =>
          `<option value="${escapeHtml(t.tableNumber)}" ${t.tableNumber === state.selectedTable ? "selected" : ""}>${escapeHtml(t.tableNumber)} (${t.seats} seats)</option>`
      )
      .join("");
    updateCartContextLabel();
  }

  function renderHomeFeatured() {
    const grid = document.getElementById("homeFeaturedGrid");
    if (!grid) return;
    const featured = state.menu.filter((m) => m.isAvailable).slice(0, 4);
    if (!featured.length) {
      grid.innerHTML = `<div class="col-span-full text-center py-8 text-slate-500">Menu items coming soon!</div>`;
      return;
    }
    grid.innerHTML = featured
      .map(
        (item) => `
      <div class="kamong-card bg-white rounded-3xl border border-orange-100 overflow-hidden flex flex-col">
        <div class="relative h-44 bg-orange-50 overflow-hidden">
          <img src="${escapeHtml(item.imageUrl || "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=600&q=80")}" alt="${escapeHtml(item.name)}" class="w-full h-full object-cover" onerror="this.src='https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=600&q=80'" />
          <span class="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-white/95 text-[11px] font-extrabold uppercase text-orange-600 shadow-sm">${escapeHtml(item.category)}</span>
        </div>
        <div class="p-4 flex-1 flex flex-col justify-between gap-3">
          <div>
            <h3 class="font-extrabold text-slate-900 text-sm line-clamp-1">${escapeHtml(item.name)}</h3>
            <p class="text-xs text-slate-500 mt-1 line-clamp-2">${escapeHtml(item.description)}</p>
          </div>
          <div class="flex items-center justify-between pt-2 border-t border-slate-100">
            <span class="font-black text-base text-orange-600">${money(item.price)}</span>
            <button data-add-item="${item.id}" class="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-orange-500 text-white text-xs font-extrabold transition">
              + Add
            </button>
          </div>
        </div>
      </div>`
      )
      .join("");
  }

  function renderMenuGrid() {
    const grid = document.getElementById("menuItemsGrid");
    if (!grid) return;

    const filtered = state.menu.filter((m) => {
      const catOk = state.category === "all" || m.category === state.category;
      const q = state.search.trim().toLowerCase();
      const searchOk = !q || m.name.toLowerCase().includes(q) || (m.description || "").toLowerCase().includes(q);
      return catOk && searchOk;
    });

    if (!filtered.length) {
      grid.innerHTML = `<div class="col-span-full bg-white rounded-3xl border border-slate-200 p-10 text-center text-slate-500 font-semibold">No dishes matched your filter.</div>`;
      return;
    }

    grid.innerHTML = filtered
      .map(
        (item) => `
      <div class="kamong-card bg-white rounded-3xl border ${item.isAvailable ? "border-orange-100" : "border-slate-200 opacity-75"} overflow-hidden flex flex-col">
        <div class="relative h-48 bg-orange-50 overflow-hidden">
          <img src="${escapeHtml(item.imageUrl || "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=600&q=80")}" alt="${escapeHtml(item.name)}" class="w-full h-full object-cover" onerror="this.src='https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=600&q=80'" />
          <span class="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-white/95 text-[11px] font-extrabold uppercase text-slate-800 shadow-sm">${escapeHtml(item.category)}</span>
          ${
            !item.isAvailable
              ? `<div class="absolute inset-0 bg-slate-950/60 flex items-center justify-center"><span class="px-4 py-1.5 rounded-full bg-rose-600 text-white text-xs font-black uppercase tracking-wider">Sold Out</span></div>`
              : ""
          }
        </div>
        <div class="p-5 flex-1 flex flex-col justify-between gap-4">
          <div>
            <div class="flex items-start justify-between gap-2">
              <h3 class="font-extrabold text-slate-900 text-base">${escapeHtml(item.name)}</h3>
              <span class="font-black text-lg text-orange-600 shrink-0">${money(item.price)}</span>
            </div>
            <p class="text-xs text-slate-500 mt-1.5 leading-relaxed">${escapeHtml(item.description)}</p>
          </div>
          <div class="flex items-center gap-2 pt-3 border-t border-slate-100">
            <input type="text" data-note-for="${item.id}" placeholder="Note (e.g. no chili, less ice)" class="flex-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs focus:outline-none focus:border-orange-400" ${!item.isAvailable ? "disabled" : ""} />
            <button data-add-item="${item.id}" ${!item.isAvailable ? "disabled" : ""} class="px-4 py-2 rounded-xl ${item.isAvailable ? "bg-orange-500 hover:bg-orange-600 text-white btn-3d" : "bg-slate-200 text-slate-400 cursor-not-allowed"} text-xs font-extrabold shrink-0">
              + Add
            </button>
          </div>
        </div>
      </div>`
      )
      .join("");
  }

  // Real Scannable Table QR Cards on Services -> Dine-In QR Ordering
  function renderPublicQrGrid() {
    const grid = document.getElementById("publicTableQrGrid");
    if (!grid) return;
    const baseParam = encodeURIComponent(getOrigin());
    const slugParam = encodeURIComponent(state.currentSlug);

    grid.innerHTML = state.tableQrBatch
      .map(
        (t) => `
      <div class="kamong-card bg-white rounded-3xl border border-orange-100 p-5 text-center space-y-3">
        <div class="flex items-center justify-between text-xs font-bold">
          <span class="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">${t.seats} Seats</span>
          <span class="px-2.5 py-1 rounded-full ${t.status === "available" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"} capitalize">${escapeHtml(t.status)}</span>
        </div>
        <div class="w-40 h-40 mx-auto rounded-2xl bg-white border-2 border-slate-100 p-2 shadow-inner flex items-center justify-center">
          <img src="${t.qrDataUrl}" alt="QR Code Table ${escapeHtml(t.tableNumber)}" class="w-full h-full object-contain rounded-lg" />
        </div>
        <div>
          <div class="text-lg font-black text-slate-900">Table ${escapeHtml(t.tableNumber)}</div>
          <div class="text-[10px] font-mono text-slate-400 truncate" title="${escapeHtml(t.url)}">${escapeHtml(t.url)}</div>
        </div>
        <div class="flex gap-2">
          <button data-scan-table="${escapeHtml(t.tableNumber)}" class="flex-1 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold transition">
            Open Menu →
          </button>
          <a href="/api/v1/qr/table?restaurant=${slugParam}&table=${encodeURIComponent(t.tableNumber)}&baseUrl=${baseParam}&download=true" class="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold" title="Download PNG QR">
            PNG ↓
          </a>
        </div>
      </div>`
      )
      .join("");
  }

  function renderPlans() {
    const grid = document.getElementById("saasPlansGrid");
    if (!grid) return;
    grid.innerHTML = state.plans
      .map((plan) => {
        const isPro = plan.code === "pro";
        return `
        <div class="kamong-card relative rounded-3xl p-7 flex flex-col justify-between border-2 ${
          isPro ? "border-orange-500 bg-white shadow-xl" : "border-slate-200 bg-white"
        }">
          ${
            isPro
              ? `<span class="absolute -top-3.5 left-1/2 -translate-x-1/2 px-4 py-1 rounded-full bg-orange-500 text-white text-xs font-black uppercase tracking-wider shadow">Most Popular</span>`
              : ""
          }
          <div class="space-y-4">
            <div>
              <h3 class="text-xl font-extrabold text-slate-900">${escapeHtml(plan.name)}</h3>
              <p class="text-xs text-slate-500 mt-1">${escapeHtml(plan.description)}</p>
            </div>
            <div class="flex items-baseline gap-1">
              <span class="text-4xl font-black text-slate-900">${money(plan.priceMonthly)}</span>
              <span class="text-xs font-bold text-slate-500">/ month</span>
            </div>
            <div class="grid grid-cols-2 gap-2 text-xs font-bold">
              <div class="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                Tables: <span class="text-orange-600">${plan.maxTables ? plan.maxTables : "Unlimited"}</span>
              </div>
              <div class="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                Staff: <span class="text-orange-600">${plan.maxStaff ? plan.maxStaff : "Unlimited"}</span>
              </div>
            </div>
            <ul class="space-y-2 pt-2 text-xs font-semibold text-slate-700">
              ${(plan.features || [])
                .map(
                  (f) => `<li class="flex items-start gap-2"><span class="text-emerald-600 font-black">✓</span><span>${escapeHtml(f)}</span></li>`
                )
                .join("")}
            </ul>
          </div>
          <button data-choose-plan="${escapeHtml(plan.code)}" class="mt-6 w-full py-3.5 rounded-2xl font-extrabold text-sm transition ${
            isPro
              ? "bg-orange-500 hover:bg-orange-600 text-white btn-3d"
              : "bg-slate-900 hover:bg-slate-800 text-white"
          }">
            Subscribe ${escapeHtml(plan.name)} →
          </button>
        </div>`;
      })
      .join("");
  }

  // ==================== CART & ORDER SUBMISSION ====================
  function updateCartContextLabel() {
    const lbl = document.getElementById("cartContextLabel");
    if (!lbl) return;
    lbl.textContent =
      state.orderType === "dine_in"
        ? `Dine-In • Table ${state.selectedTable || "Select"}`
        : "Takeaway • Counter Pickup";
  }

  function addToCart(menuItemId, noteText = "") {
    const item = state.menu.find((m) => m.id === menuItemId);
    if (!item || !item.isAvailable) return;

    const existing = state.cart.find((c) => c.menuItemId === menuItemId && c.notes === noteText);
    if (existing) {
      existing.quantity += 1;
    } else {
      state.cart.push({
        menuItemId: item.id,
        name: item.name,
        price: item.price,
        quantity: 1,
        notes: noteText
      });
    }
    renderCart();
    toast(`Added ${item.name} to cart`, "success");
  }

  function renderCart() {
    const count = state.cart.reduce((acc, i) => acc + i.quantity, 0);
    const total = state.cart.reduce((acc, i) => acc + i.price * i.quantity, 0);
    document.getElementById("cartCountBadge").textContent = String(count);
    document.getElementById("cartTotalAmount").textContent = money(total);
    updateCartContextLabel();

    const list = document.getElementById("cartItemsList");
    if (!state.cart.length) {
      list.innerHTML = `<div class="text-center py-14 text-slate-400 text-sm font-semibold">Your cart is empty.<br/>Browse our menu to add dishes!</div>`;
      return;
    }

    list.innerHTML = state.cart
      .map(
        (item, idx) => `
      <div class="bg-slate-50 rounded-2xl p-3.5 border border-slate-200 space-y-2">
        <div class="flex items-start justify-between gap-2">
          <div>
            <div class="font-extrabold text-sm text-slate-900">${escapeHtml(item.name)}</div>
            <div class="text-xs font-bold text-orange-600">${money(item.price)} each</div>
          </div>
          <div class="flex items-center gap-1.5">
            <button data-cart-dec="${idx}" class="w-7 h-7 rounded-lg bg-white border border-slate-200 font-black">-</button>
            <span class="w-6 text-center text-xs font-extrabold">${item.quantity}</span>
            <button data-cart-inc="${idx}" class="w-7 h-7 rounded-lg bg-white border border-slate-200 font-black">+</button>
          </div>
        </div>
        <input type="text" data-cart-note="${idx}" value="${escapeHtml(item.notes)}" placeholder="Special prep note (spice, allergy)..." class="w-full px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs" />
      </div>`
      )
      .join("");
  }

  async function submitOrder() {
    if (!state.cart.length) {
      toast("Your cart is empty", "warning");
      return;
    }
    if (state.orderType === "dine_in" && !state.selectedTable) {
      toast("Please select a table number", "warning");
      return;
    }

    const btn = document.getElementById("submitOrderBtn");
    btn.disabled = true;
    btn.textContent = "Submitting to Kitchen...";

    try {
      const res = await request(`/orders?restaurant=${encodeURIComponent(state.currentSlug)}`, {
        method: "POST",
        skipAuth: true,
        body: {
          orderType: state.orderType,
          tableNumber: state.orderType === "dine_in" ? state.selectedTable : null,
          customerName: document.getElementById("cartCustomerName").value.trim(),
          customerPhone: document.getElementById("cartCustomerPhone").value.trim(),
          items: state.cart.map((c) => ({
            menuItemId: c.menuItemId,
            quantity: c.quantity,
            notes: c.notes
          }))
        }
      });

      const order = res.data;
      state.cart = [];
      renderCart();
      document.getElementById("cartDrawerBackdrop").classList.add("hidden");
      toast(`Order ${order.orderNumber} sent to kitchen!`, "success");

      openTracker(order.orderNumber);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "Submit Order to Kitchen";
    }
  }

  // ==================== LIVE ORDER TRACKER (WITH REAL SCANNABLE QR CODE) ====================
  function openTracker(orderNumber = "") {
    const modal = document.getElementById("trackerModal");
    modal.classList.remove("hidden");
    modal.classList.add("flex");
    if (orderNumber) {
      document.getElementById("trackerOrderInput").value = orderNumber;
      fetchTrackedOrder(orderNumber);
    }
  }

  function closeTracker() {
    const modal = document.getElementById("trackerModal");
    modal.classList.add("hidden");
    modal.classList.remove("flex");
    if (state.trackerInterval) {
      clearInterval(state.trackerInterval);
      state.trackerInterval = null;
    }
  }

  async function fetchTrackedOrder(orderNumber) {
    const box = document.getElementById("trackerResultBox");
    if (!orderNumber) return;
    state.trackerOrderNumber = orderNumber.trim();
    let cachedQrDataUrl = "";

    const load = async () => {
      try {
        const reqs = [
          request(`/orders/track/${encodeURIComponent(state.trackerOrderNumber)}`, { skipAuth: true })
        ];
        if (!cachedQrDataUrl) {
          reqs.push(
            request(
              `/qr/order/${encodeURIComponent(state.trackerOrderNumber)}?baseUrl=${encodeURIComponent(getOrigin())}`,
              { skipAuth: true }
            ).catch(() => null)
          );
        }

        const [orderRes, qrRes] = await Promise.all(reqs);
        if (qrRes?.data?.qrDataUrl) cachedQrDataUrl = qrRes.data.qrDataUrl;

        const o = orderRes.data;
        const steps = ["pending", "cooking", "ready", "served", "paid"];
        const currentIdx = steps.indexOf(o.status);

        box.innerHTML = `
          <div class="space-y-4">
            <div class="flex items-center justify-between gap-3">
              <div>
                <div class="font-mono font-black text-base text-slate-900">${escapeHtml(o.orderNumber)}</div>
                <div class="text-xs text-slate-500">${escapeHtml(o.restaurantName)} • ${o.orderType === "dine_in" ? `Table ${escapeHtml(o.tableNumber)}` : "Takeaway"}</div>
              </div>
              <span class="px-3 py-1 rounded-full text-xs font-black uppercase ${
                o.status === "cancelled" ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-700"
              }">${escapeHtml(o.status)}</span>
            </div>

            ${
              o.status === "cancelled"
                ? `<div class="p-3 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold">This order was cancelled.</div>`
                : `<div class="grid grid-cols-5 gap-1.5 text-center">
                    ${steps
                      .map((st, idx) => {
                        const done = idx <= currentIdx;
                        return `<div class="p-2 rounded-xl text-[10px] font-extrabold uppercase ${
                          done ? "bg-orange-500 text-white" : "bg-white border border-slate-200 text-slate-400"
                        }">${st}</div>`;
                      })
                      .join("")}
                  </div>`
            }

            <div class="bg-white rounded-xl border border-slate-200 p-3 space-y-1.5">
              ${(o.items || [])
                .map(
                  (it) => `<div class="flex justify-between text-xs">
                    <span><strong>${it.quantity}×</strong> ${escapeHtml(it.name)} ${it.notes ? `<em class="text-slate-400">(${escapeHtml(it.notes)})</em>` : ""}</span>
                    <span class="font-bold">${money(it.lineTotal)}</span>
                  </div>`
                )
                .join("")}
              <div class="border-t border-slate-100 pt-2 flex justify-between font-extrabold text-sm text-slate-900">
                <span>Total</span>
                <span class="text-orange-600">${money(o.totalAmount)}</span>
              </div>
            </div>

            ${
              cachedQrDataUrl
                ? `<div class="bg-white rounded-2xl border border-slate-200 p-3 flex items-center gap-3">
                    <img src="${cachedQrDataUrl}" alt="Order Tracker QR" class="w-20 h-20 rounded-xl border border-slate-100 shrink-0" />
                    <div class="text-xs space-y-1">
                      <div class="font-extrabold text-slate-900">Scan to Track on Mobile</div>
                      <div class="text-slate-500">Scan this QR code anytime to open live kitchen updates for <strong>${escapeHtml(o.orderNumber)}</strong>.</div>
                    </div>
                  </div>`
                : ""
            }

            <div class="text-[11px] text-slate-400 text-center">Auto-refreshing live status every 6 seconds...</div>
          </div>
        `;
      } catch (err) {
        box.innerHTML = `<div class="text-rose-600 font-bold text-xs">${escapeHtml(err.message)}</div>`;
      }
    };

    await load();
    if (state.trackerInterval) clearInterval(state.trackerInterval);
    state.trackerInterval = setInterval(load, 6000);
  }

  // ==================== IN-APP CAMERA QR SCANNER ====================
  async function openQrScanner() {
    const modal = document.getElementById("qrScannerModal");
    const statusEl = document.getElementById("qrScannerStatus");
    modal.classList.remove("hidden");
    modal.classList.add("flex");

    const isSecure = window.isSecureContext || ["localhost", "127.0.0.1"].includes(window.location.hostname);
    if (!isSecure) {
      statusEl.innerHTML = `
        <div class="space-y-1.5">
          <div class="font-extrabold text-amber-700">HTTPS Required for In-Browser Camera</div>
          <div>Browsers block webcam access on plain HTTP (<code class="font-mono">${escapeHtml(window.location.origin)}</code>). You can still scan any Kamong Table QR directly using your <strong>native phone camera app</strong>—or enable HTTPS with DuckDNS to unlock the in-app scanner!</div>
        </div>`;
      return;
    }

    if (typeof window.Html5Qrcode === "undefined") {
      statusEl.textContent = "QR scanner library failed to load. Please use your phone's built-in camera app.";
      return;
    }

    statusEl.textContent = "Requesting camera access... point at any Kamong QR code.";
    try {
      state.html5Scanner = new window.Html5Qrcode("qrScannerReader");
      await state.html5Scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        async (decodedText) => {
          await closeQrScanner();
          handleScannedQrText(decodedText);
        },
        () => {}
      );
      statusEl.textContent = "Camera live — hold a Kamong Table QR or Order Tracker QR inside the box.";
    } catch (err) {
      statusEl.innerHTML = `<span class="text-rose-600 font-bold">Camera unavailable:</span> ${escapeHtml(err?.message || err)}. Use your phone's native camera app to scan any Kamong QR code.`;
    }
  }

  async function closeQrScanner() {
    const modal = document.getElementById("qrScannerModal");
    modal.classList.add("hidden");
    modal.classList.remove("flex");
    if (state.html5Scanner) {
      try {
        await state.html5Scanner.stop();
        state.html5Scanner.clear();
      } catch (_e) {}
      state.html5Scanner = null;
    }
  }

  async function handleScannedQrText(text) {
    try {
      const parsed = new URL(text);
      const rest = parsed.searchParams.get("restaurant");
      const table = parsed.searchParams.get("table");
      const track = parsed.searchParams.get("track");

      if (rest && rest !== state.currentSlug) {
        state.currentSlug = rest.toLowerCase();
        await loadRestaurantBundle();
      }
      if (track) {
        toast(`Tracking order ${track}`, "success");
        openTracker(track);
        return;
      }
      if (table) {
        state.orderType = "dine_in";
        state.selectedTable = table.toUpperCase();
        setOrderModeUI("dine_in");
        renderTableControls();
        showTableBanner(state.selectedTable);
        showView("menu");
        toast(`Scanned Table ${state.selectedTable} QR!`, "success");
        return;
      }
      window.location.href = text;
    } catch (_e) {
      toast(`Scanned: ${text}`, "info");
    }
  }

  // ==================== SAAS ONBOARDING + REAL BAKONG KHQR ====================
  async function loadOnboardingKhqr() {
    const plan = state.onboardingPlan;
    if (!plan) return;
    const imgWrap = document.getElementById("onboardKhqrImgWrap");
    imgWrap.innerHTML = `<span class="text-xs text-slate-400 font-bold">Generating Bakong KHQR...</span>`;

    try {
      const res = await request("/qr/khqr/subscription", {
        method: "POST",
        skipAuth: true,
        body: {
          planCode: plan.code,
          billingMonths: 1,
          currency: state.onboardingCurrency
        }
      });
      const khqr = res.data;
      state.onboardingKhqrString = khqr.qrString;
      document.getElementById("onboardMerchantLabel").textContent = `${khqr.merchantName} (${khqr.merchantCity})`;
      document.getElementById("checkoutAmountDisplay").textContent = formatKhqrAmount(khqr.amount, khqr.currency);
      const bankInfo = khqr.bankAccountNumber
        ? `${khqr.acquiringBank || "Bank"} • Acc: ${khqr.bankAccountNumber}`
        : `Bakong ID: ${khqr.bakongAccountId}`;
      document.getElementById("onboardBakongIdLabel").textContent = `${bankInfo} • Ref: ${khqr.billRef}`;
      imgWrap.innerHTML = `<img src="${khqr.qrDataUrl}" alt="Bakong KHQR Code" class="w-full h-full object-contain rounded-xl" />`;
    } catch (err) {
      imgWrap.innerHTML = `<span class="text-xs text-rose-600 font-bold">${escapeHtml(err.message)}</span>`;
    }
  }

  function openOnboarding(planCode) {
    const plan = state.plans.find((p) => p.code === planCode) || state.plans[1] || state.plans[0];
    if (!plan) return;
    state.onboardingPlan = plan;
    state.onboardingPayMethod = "khqr";
    state.onboardingCurrency = "USD";
    document.getElementById("onboardSelectedPlanLabel").textContent = `${plan.name} (${money(plan.priceMonthly)}/mo)`;
    document.getElementById("checkoutAmountDisplay").textContent = money(plan.priceMonthly);
    document.getElementById("onboardStep1Form").classList.remove("hidden");
    document.getElementById("onboardStep2Box").classList.add("hidden");
    document.getElementById("onboardModalTitle").textContent = `Subscribe to ${plan.name} Plan`;

    const modal = document.getElementById("onboardingModal");
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }

  function closeOnboarding() {
    const modal = document.getElementById("onboardingModal");
    modal.classList.add("hidden");
    modal.classList.remove("flex");
  }

  // ==================== EVENT WIRING ====================
  function bindEvents() {
    document.addEventListener("click", (e) => {
      const navBtn = e.target.closest("[data-nav]");
      if (navBtn) {
        e.preventDefault();
        showView(navBtn.getAttribute("data-nav"));
        return;
      }

      const addBtn = e.target.closest("[data-add-item]");
      if (addBtn) {
        const id = addBtn.getAttribute("data-add-item");
        const noteInput = document.querySelector(`[data-note-for="${id}"]`);
        const note = noteInput ? noteInput.value.trim() : "";
        addToCart(id, note);
        if (noteInput) noteInput.value = "";
        return;
      }

      const scanBtn = e.target.closest("[data-scan-table]");
      if (scanBtn) {
        const tbl = scanBtn.getAttribute("data-scan-table");
        state.orderType = "dine_in";
        state.selectedTable = tbl;
        setOrderModeUI("dine_in");
        renderTableControls();
        showTableBanner(tbl);
        showView("menu");
        toast(`Connected to Table ${tbl}!`, "success");
        return;
      }

      const choosePlanBtn = e.target.closest("[data-choose-plan]");
      if (choosePlanBtn) {
        openOnboarding(choosePlanBtn.getAttribute("data-choose-plan"));
        return;
      }

      const decBtn = e.target.closest("[data-cart-dec]");
      if (decBtn) {
        const idx = Number(decBtn.getAttribute("data-cart-dec"));
        state.cart[idx].quantity -= 1;
        if (state.cart[idx].quantity <= 0) state.cart.splice(idx, 1);
        renderCart();
        return;
      }

      const incBtn = e.target.closest("[data-cart-inc]");
      if (incBtn) {
        const idx = Number(incBtn.getAttribute("data-cart-inc"));
        state.cart[idx].quantity += 1;
        renderCart();
        return;
      }

      const payMethodBtn = e.target.closest(".onboard-pay-btn");
      if (payMethodBtn) {
        state.onboardingPayMethod = payMethodBtn.getAttribute("data-pay-method");
        document.querySelectorAll(".onboard-pay-btn").forEach((b) => {
          const active = b === payMethodBtn;
          b.classList.toggle("border-orange-500", active);
          b.classList.toggle("bg-orange-50", active);
          b.classList.toggle("border-slate-200", !active);
          b.classList.toggle("bg-white", !active);
        });
        document.getElementById("khqrPreviewCard")?.classList.toggle("hidden", state.onboardingPayMethod !== "khqr");
        document.getElementById("cardPreviewBox")?.classList.toggle("hidden", state.onboardingPayMethod === "khqr");
        if (state.onboardingPayMethod === "khqr") loadOnboardingKhqr();
        return;
      }

      const currBtn = e.target.closest(".onboard-curr-btn");
      if (currBtn) {
        state.onboardingCurrency = currBtn.getAttribute("data-onboard-curr");
        document.querySelectorAll(".onboard-curr-btn").forEach((b) => {
          const active = b === currBtn;
          b.className = active
            ? "onboard-curr-btn px-2 py-0.5 rounded bg-white text-rose-600"
            : "onboard-curr-btn px-2 py-0.5 rounded text-white";
        });
        loadOnboardingKhqr();
      }
    });

    document.addEventListener("input", (e) => {
      const noteEl = e.target.closest("[data-cart-note]");
      if (noteEl) {
        const idx = Number(noteEl.getAttribute("data-cart-note"));
        if (state.cart[idx]) state.cart[idx].notes = noteEl.value;
      }
    });

    document.getElementById("servicesDropdownBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      document.getElementById("servicesDropdown").classList.toggle("open");
    });

    document.getElementById("mobileMenuToggle")?.addEventListener("click", () => {
      document.getElementById("mobileNavPanel").classList.toggle("hidden");
    });

    ["restaurantSwitcher", "mobileRestaurantSwitcher"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", async (e) => {
        state.currentSlug = e.target.value;
        state.cart = [];
        state.selectedTable = "";
        renderCart();
        document.getElementById("tableDetectedBanner").classList.add("hidden");
        await loadRestaurantBundle();
        window.history.replaceState(null, "", buildUrl(state.currentSlug, "", state.activeView));
        toast(`Switched to ${state.restaurant?.name || state.currentSlug}`, "info");
      });
    });

    document.getElementById("modeDineInBtn")?.addEventListener("click", () => setOrderModeUI("dine_in"));
    document.getElementById("modeTakeawayBtn")?.addEventListener("click", () => setOrderModeUI("takeaway"));
    document.getElementById("startTakeawayBtn")?.addEventListener("click", () => {
      setOrderModeUI("takeaway");
      showView("menu");
    });

    document.getElementById("customerTableSelect")?.addEventListener("change", (e) => {
      state.selectedTable = e.target.value;
      updateCartContextLabel();
    });

    document.querySelectorAll(".cat-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        state.category = pill.getAttribute("data-cat");
        document.querySelectorAll(".cat-pill").forEach((p) => {
          const active = p === pill;
          p.className = `cat-pill px-4 py-2 rounded-full text-xs font-extrabold transition ${
            active
              ? "bg-slate-900 text-white"
              : "bg-white border border-slate-200 text-slate-700 hover:border-orange-300"
          }`;
        });
        renderMenuGrid();
      });
    });

    document.getElementById("menuSearchInput")?.addEventListener("input", (e) => {
      state.search = e.target.value;
      renderMenuGrid();
    });

    // Cart Drawer
    document.getElementById("openCartBtn")?.addEventListener("click", () => {
      renderCart();
      document.getElementById("cartDrawerBackdrop").classList.remove("hidden");
    });
    document.getElementById("closeCartBtn")?.addEventListener("click", () => {
      document.getElementById("cartDrawerBackdrop").classList.add("hidden");
    });
    document.getElementById("submitOrderBtn")?.addEventListener("click", submitOrder);

    // Tracker Modal
    document.getElementById("openTrackerBtn")?.addEventListener("click", () => openTracker());
    document.getElementById("closeTrackerBtn")?.addEventListener("click", closeTracker);
    document.getElementById("trackerSearchBtn")?.addEventListener("click", () => {
      fetchTrackedOrder(document.getElementById("trackerOrderInput").value);
    });

    // Camera Scanner Modal
    document.getElementById("openQrScannerBtn")?.addEventListener("click", openQrScanner);
    document.getElementById("dineInScanCameraBtn")?.addEventListener("click", openQrScanner);
    document.getElementById("closeQrScannerBtn")?.addEventListener("click", closeQrScanner);

    // Copy Onboarding KHQR Payload
    document.getElementById("copyOnboardKhqrBtn")?.addEventListener("click", async () => {
      if (!state.onboardingKhqrString) return;
      try {
        await navigator.clipboard.writeText(state.onboardingKhqrString);
        toast("KHQR EMVCo payload copied!", "success");
      } catch (_e) {
        toast("Copy blocked by browser", "warning");
      }
    });

    // Reservation Form
    document.getElementById("reservationForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      try {
        const res = await request(`/reservations?restaurant=${encodeURIComponent(state.currentSlug)}`, {
          method: "POST",
          skipAuth: true,
          body
        });
        toast(res.message || "Reservation submitted!", "success");
        e.target.reset();
      } catch (err) {
        toast(err.message, "error");
      }
    });

    // Contact Form
    document.getElementById("contactForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      try {
        const res = await request(`/contact?restaurant=${encodeURIComponent(state.currentSlug)}`, {
          method: "POST",
          skipAuth: true,
          body
        });
        toast(res.message || "Message sent!", "success");
        e.target.reset();
      } catch (err) {
        toast(err.message, "error");
      }
    });

    // Onboarding Step 1 -> Register Restaurant
    document.getElementById("closeOnboardingBtn")?.addEventListener("click", closeOnboarding);
    document.getElementById("onboardStep1Form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      try {
        const res = await request("/auth/register-restaurant", {
          method: "POST",
          skipAuth: true,
          body
        });
        setToken(res.data.token);
        setStoredUser(res.data.user);
        toast("Restaurant account created! Scan the KHQR code to activate.", "success");
        document.getElementById("onboardStep1Form").classList.add("hidden");
        document.getElementById("onboardStep2Box").classList.remove("hidden");
        await loadOnboardingKhqr();
      } catch (err) {
        toast(err.message, "error");
      }
    });

    // Onboarding Step 2 -> Confirm Subscription Payment
    document.getElementById("confirmSubscriptionPayBtn")?.addEventListener("click", async () => {
      const btn = document.getElementById("confirmSubscriptionPayBtn");
      btn.disabled = true;
      btn.textContent = "Activating Package...";
      try {
        const res = await request("/subscriptions/checkout", {
          method: "POST",
          body: {
            planCode: state.onboardingPlan?.code || "pro",
            paymentMethod: state.onboardingPayMethod,
            billingMonths: 1
          }
        });
        toast(res.message || "Subscription Activated! Redirecting to Staff Dashboard...", "success");
        setTimeout(() => {
          window.location.href = "/dashboard.html";
        }, 1000);
      } catch (err) {
        toast(err.message, "error");
        btn.disabled = false;
        btn.textContent = "Confirm Payment & Activate Subscription";
      }
    });
  }

  function setOrderModeUI(mode) {
    state.orderType = mode;
    const dineBtn = document.getElementById("modeDineInBtn");
    const takeBtn = document.getElementById("modeTakeawayBtn");
    const tblWrap = document.getElementById("tableSelectWrap");
    const takeBadge = document.getElementById("takeawayBadge");

    if (mode === "dine_in") {
      dineBtn.className = "px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-orange-500 text-white transition";
      takeBtn.className = "px-3.5 py-1.5 rounded-lg text-xs font-extrabold text-slate-600 transition";
      tblWrap.classList.remove("hidden");
      takeBadge.classList.add("hidden");
    } else {
      takeBtn.className = "px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-emerald-600 text-white transition";
      dineBtn.className = "px-3.5 py-1.5 rounded-lg text-xs font-extrabold text-slate-600 transition";
      tblWrap.classList.add("hidden");
      takeBadge.classList.remove("hidden");
    }
    updateCartContextLabel();
  }

  function showTableBanner(tableNum) {
    const banner = document.getElementById("tableDetectedBanner");
    document.getElementById("tableDetectedText").textContent =
      `QR Table ${tableNum} connected — your dine-in orders will be sent straight to the kitchen!`;
    banner.classList.remove("hidden");
  }

  // ==================== BOOTSTRAP ====================
  async function init() {
    const params = new URLSearchParams(window.location.search);
    if (params.get("restaurant")) state.currentSlug = params.get("restaurant").toLowerCase();
    if (params.get("table")) {
      state.selectedTable = params.get("table").toUpperCase();
      state.orderType = "dine_in";
      showTableBanner(state.selectedTable);
    }

    const dateInput = document.querySelector('#reservationForm input[name="reservationDate"]');
    if (dateInput) {
      const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
      dateInput.value = tomorrow;
      dateInput.min = new Date().toISOString().slice(0, 10);
    }

    bindEvents();
    await Promise.all([loadPublicRestaurants(), loadPlans()]);
    await loadRestaurantBundle();
    renderCart();

    const hashView = (window.location.hash || "").replace("#", "");
    if (params.get("table") && !hashView) {
      showView("menu", false);
    } else {
      showView(hashView || "home", false);
    }

    // If customer scanned an Order Tracker QR code (?track=KMG-...)
    if (params.get("track")) {
      openTracker(params.get("track"));
    }

    if (window.lucide) window.lucide.createIcons();
  }

  init();
})();
