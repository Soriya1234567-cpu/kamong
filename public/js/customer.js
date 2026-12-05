(() => {
  const {
    request, upload, money, khr, escapeHtml, toast, setToken, setStoredUser,
    getCustomerToken, setCustomerToken, setStoredCustomer, clearCustomerSession
  } = window.KamongAPI;
  const { t, getLang, applyDomTranslations, onChange: onLangChange } = window.KamongI18n;

  const state = {
    restaurants: [],
    currentSlug: "",
    restaurant: null,
    menu: [],
    tables: [],
    tableQrBatch: [],
    plans: [],
    category: "all",
    search: "",
    orderType: "dine_in",
    fulfillmentType: "pickup",
    selectedTable: "",
    customer: null,
    authConfig: { googleClientId: "", googleEnabled: false, smsOtpEnabled: false },
    googleRendered: false,
    deliveryLat: null,
    deliveryLng: null,
    cart: [],
    activeView: "home",
    trackerOrderNumber: "",
    trackerInterval: null,
    onboardingPlan: null,
    onboardingCurrency: "KHR",
    pendingSubscriptionId: null,
    bakongPollInterval: null,
    html5Scanner: null
  };

  const VIEWS = ["home", "menu", "service-dinein", "service-takeaway", "service-reservation", "service-plans", "about", "contact"];
  const getOrigin = () => window.location.origin;
  const formatKhqrAmount = (amount, currency) => (currency === "KHR" ? khr(amount) : money(amount));
  const dishName = (item) => (getLang() === "km" && item.nameKm ? item.nameKm : item.name);
  const dishDesc = (item) => (getLang() === "km" && item.descriptionKm ? item.descriptionKm : item.description);
  const statusLabel = (st) => t(`status_${st}`, st);
  const refreshIcons = () => { if (window.lucide) window.lucide.createIcons(); };

  function buildUrl(slug, table, hashView) {
    const params = new URLSearchParams();
    if (slug) params.set("restaurant", slug);
    if (table) params.set("table", table);
    const qs = params.toString();
    return `${window.location.pathname}${qs ? "?" + qs : ""}#${hashView || "home"}`;
  }

  function showView(viewName, updateHash = true) {
    if (!VIEWS.includes(viewName)) viewName = "home";
    state.activeView = viewName;
    VIEWS.forEach((v) => document.getElementById(`view-${v}`)?.classList.toggle("hidden", v !== viewName));
    document.querySelectorAll(".nav-link").forEach((btn) => {
      const target = btn.getAttribute("data-nav");
      const active = target === viewName || (viewName.startsWith("service-") && btn.id === "servicesDropdownBtn");
      btn.classList.toggle("bg-orange-50", active);
      btn.classList.toggle("text-orange-600", active);
    });
    document.getElementById("mobileNavPanel")?.classList.add("hidden");
    document.getElementById("servicesDropdown")?.classList.remove("open");
    if (updateHash) window.history.replaceState(null, "", buildUrl(state.currentSlug, state.selectedTable, viewName));
    window.scrollTo({ top: 0, behavior: "smooth" });
    refreshIcons();
  }

  // ==================== CUSTOMER AUTH (GOOGLE + MOBILE PHONE + OTP) ====================
  async function loadAuthConfig() {
    try {
      const res = await request("/customer-auth/config", { skipAuth: true });
      state.authConfig = res.data || state.authConfig;
    } catch (_e) {}
  }

  function initGoogleButtonIfReady() {
    const slot = document.getElementById("googleSignInBtnSlot");
    const note = document.getElementById("googleNotConfiguredNote");
    if (!slot || !note) return;

    if (!state.authConfig.googleEnabled) {
      slot.innerHTML = "";
      note.classList.remove("hidden");
      return;
    }
    note.classList.add("hidden");
    if (state.googleRendered) return;

    const tryInit = () => {
      if (window.google && window.google.accounts && window.google.accounts.id) {
        window.google.accounts.id.initialize({
          client_id: state.authConfig.googleClientId,
          callback: handleGoogleCredentialResponse
        });
        slot.innerHTML = "";
        window.google.accounts.id.renderButton(slot, {
          theme: "outline",
          size: "large",
          shape: "pill",
          width: 320,
          text: "continue_with"
        });
        state.googleRendered = true;
      } else {
        setTimeout(tryInit, 400);
      }
    };
    tryInit();
  }

  async function handleGoogleCredentialResponse(response) {
    try {
      const res = await request("/customer-auth/google", {
        method: "POST",
        skipAuth: true,
        body: { credential: response.credential }
      });
      setCustomerToken(res.data.token);
      state.customer = res.data.customer;
      setStoredCustomer(res.data.customer);
      prefillCartCustomerFields();
      updateCustomerAuthUI();
      closeCustomerAuthModal();
      toast(`Signed in as ${state.customer.name}`, "success");
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function loadCustomerSession() {
    if (!getCustomerToken()) {
      state.customer = null;
      updateCustomerAuthUI();
      return;
    }
    try {
      const res = await request("/customer-auth/me", { useCustomerAuth: true });
      state.customer = res.data;
      setStoredCustomer(res.data);
      prefillCartCustomerFields();
    } catch (_e) {
      clearCustomerSession();
      state.customer = null;
    }
    updateCustomerAuthUI();
  }

  function prefillCartCustomerFields() {
    const c = state.customer;
    if (!c) return;
    const setVal = (id, v) => { const el = document.getElementById(id); if (el && v != null) el.value = v; };
    setVal("cartCustName", c.name);
    setVal("cartCustPhone", c.phone);
    setVal("cartCustAddress", c.address);
    setVal("cartCustSangkat", c.sangkat);
    setVal("cartCustNotes", c.locationNotes);
    state.deliveryLat = c.latitude;
    state.deliveryLng = c.longitude;
    updateGpsIndicator();
  }

  function updateGpsIndicator() {
    const mapLink = document.getElementById("cartGpsMapLink");
    const gpsBtn = document.getElementById("cartUseGpsBtn");
    if (!mapLink || !gpsBtn) return;
    if (state.deliveryLat && state.deliveryLng) {
      mapLink.href = `https://www.google.com/maps?q=${state.deliveryLat},${state.deliveryLng}`;
      mapLink.classList.remove("hidden");
      gpsBtn.innerHTML = `<i data-lucide="check-circle-2" class="w-3.5 h-3.5 text-emerald-600"></i><span>${escapeHtml(t("loc_gps_saved"))} (${Number(state.deliveryLat).toFixed(4)}, ${Number(state.deliveryLng).toFixed(4)})</span>`;
    } else {
      mapLink.classList.add("hidden");
      gpsBtn.innerHTML = `<i data-lucide="locate-fixed" class="w-3.5 h-3.5"></i><span>${escapeHtml(t("loc_gps_btn"))}</span>`;
    }
    refreshIcons();
  }

  function updateCustomerAuthUI() {
    const lbl = document.getElementById("customerAccountBtnLabel");
    const mobLbl = document.getElementById("mobileCustomerAccountLabel");
    if (state.customer) {
      if (lbl) lbl.textContent = state.customer.name.split(" ")[0];
      if (mobLbl) mobLbl.textContent = `${state.customer.name} (${t("nav_my_account")})`;
    } else {
      if (lbl) lbl.textContent = t("nav_signin");
      if (mobLbl) mobLbl.textContent = t("btn_customer_signin");
    }

    const banner = document.getElementById("takeawayAuthBanner");
    if (banner) {
      if (state.orderType === "takeaway") {
        banner.classList.remove("hidden");
        if (state.customer) {
          banner.className = "mb-6 rounded-2xl p-4 border border-emerald-200 bg-emerald-50/80 flex flex-wrap items-center justify-between gap-3";
          const locText = state.customer.address || state.customer.sangkat || "Add your delivery address in the cart";
          const modeIcon = state.fulfillmentType === "delivery" ? "bike" : "shopping-bag";
          const modeText = state.fulfillmentType === "delivery" ? t("fulfill_delivery") : t("fulfill_pickup");
          banner.innerHTML = `
            <div class="text-xs text-emerald-950 space-y-1">
              <div class="font-extrabold inline-flex items-center gap-1.5">
                <i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-600"></i>
                <span>${escapeHtml(state.customer.name)} ${state.customer.phone ? "(" + escapeHtml(state.customer.phone) + ")" : ""}</span>
                <span class="text-slate-400">|</span>
                <i data-lucide="${modeIcon}" class="w-3.5 h-3.5 text-emerald-700"></i>
                <span>${escapeHtml(modeText)}</span>
              </div>
              <div class="text-emerald-800 inline-flex items-center gap-1.5">
                <i data-lucide="map-pin" class="w-3.5 h-3.5"></i>
                <span>${escapeHtml(locText)} ${state.customer.sangkat ? "• " + escapeHtml(state.customer.sangkat) : ""}</span>
              </div>
            </div>
            <button type="button" id="bannerMyOrdersBtn" class="px-3.5 py-2 rounded-xl bg-white border border-emerald-200 text-emerald-800 text-xs font-extrabold hover:bg-emerald-100 inline-flex items-center gap-1.5">
              <i data-lucide="clipboard-list" class="w-3.5 h-3.5"></i>
              <span>${escapeHtml(t("nav_my_account"))}</span>
            </button>`;
          document.getElementById("bannerMyOrdersBtn")?.addEventListener("click", openCustomerProfile);
        } else {
          banner.className = "mb-6 rounded-2xl p-4 border border-amber-300 bg-amber-50 flex flex-wrap items-center justify-between gap-3";
          banner.innerHTML = `
            <div class="text-xs font-extrabold text-amber-950 inline-flex items-center gap-2">
              <i data-lucide="lock" class="w-4 h-4 text-amber-700"></i>
              <span>${escapeHtml(t("login_required_takeaway"))}</span>
            </div>
            <button type="button" id="bannerSignInBtn" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5">
              <i data-lucide="log-in" class="w-3.5 h-3.5"></i>
              <span>${escapeHtml(t("btn_customer_signin"))}</span>
            </button>`;
          document.getElementById("bannerSignInBtn")?.addEventListener("click", () => openCustomerAuthModal("login"));
        }
      } else {
        banner.classList.add("hidden");
      }
    }

    const dineFields = document.getElementById("cartDineInFields");
    const takeSec = document.getElementById("cartTakeawaySection");
    const loginPrompt = document.getElementById("cartTakeawayLoginPrompt");
    const takeFields = document.getElementById("cartTakeawayFields");
    const delivBox = document.getElementById("cartDeliveryLocationBox");
    const submitBtn = document.getElementById("submitOrderBtn");

    if (state.orderType === "dine_in") {
      dineFields?.classList.remove("hidden");
      takeSec?.classList.add("hidden");
      if (submitBtn) submitBtn.textContent = t("cart_submit");
    } else {
      dineFields?.classList.add("hidden");
      takeSec?.classList.remove("hidden");
      if (state.customer) {
        loginPrompt?.classList.add("hidden");
        takeFields?.classList.remove("hidden");
        delivBox?.classList.toggle("hidden", state.fulfillmentType !== "delivery");
        if (submitBtn) submitBtn.textContent = t("cart_submit");
      } else {
        loginPrompt?.classList.remove("hidden");
        takeFields?.classList.add("hidden");
        if (submitBtn) submitBtn.textContent = t("cart_login_to_order");
      }
    }
    updateCartContextLabel();
    refreshIcons();
  }

  function openCustomerAuthModal(tab = "login") {
    switchCustAuthTab(tab);
    initGoogleButtonIfReady();
    document.getElementById("otpNotConfiguredBanner")?.classList.toggle("hidden", state.authConfig.smsOtpEnabled);
    const m = document.getElementById("customerAuthModal");
    m.classList.remove("hidden");
    m.classList.add("flex");
    refreshIcons();
  }

  function closeCustomerAuthModal() {
    const m = document.getElementById("customerAuthModal");
    m.classList.add("hidden");
    m.classList.remove("flex");
  }

  function switchCustAuthTab(tab) {
    document.getElementById("custLoginForm").classList.toggle("hidden", tab !== "login");
    document.getElementById("custOtpBox").classList.toggle("hidden", tab !== "otp");
    document.getElementById("custRegisterForm").classList.toggle("hidden", tab !== "register");
    document.getElementById("custAuthModalTitle").textContent =
      tab === "login" ? "Sign In to Order" : tab === "otp" ? "Mobile SMS Verification" : "Register Customer Account";
    ["Login", "Otp", "Register"].forEach((name) => {
      const btn = document.getElementById(`custTab${name}`);
      const active = name.toLowerCase() === tab;
      btn.className = active ? "py-2 rounded-lg bg-white text-slate-900 shadow-sm" : "py-2 rounded-lg text-slate-500";
    });
  }

  async function openCustomerProfile() {
    if (!state.customer) return openCustomerAuthModal("login");
    const m = document.getElementById("customerProfileModal");
    document.getElementById("custProfileNameHeader").textContent = `${state.customer.name}${state.customer.phone ? " • " + state.customer.phone : ""}`;
    document.getElementById("custProfileEmailHeader").textContent = `${state.customer.email || "Mobile Account"}${state.customer.address ? " • " + state.customer.address : ""}`;
    const listBox = document.getElementById("custOrdersListBox");
    listBox.innerHTML = `<div class="text-center py-8 text-xs text-slate-400 font-bold">Loading your orders...</div>`;
    m.classList.remove("hidden");
    m.classList.add("flex");

    try {
      const res = await request("/customer-auth/orders", { useCustomerAuth: true });
      const orders = res.data || [];
      if (!orders.length) {
        listBox.innerHTML = `<div class="text-center py-10 text-xs text-slate-500 font-semibold">No Takeaway or Delivery orders yet.</div>`;
        return;
      }
      listBox.innerHTML = orders.map((o) => `
        <div class="rounded-2xl border border-slate-200 p-4 bg-slate-50 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <div>
              <div class="font-mono font-black text-sm text-slate-900">${escapeHtml(o.orderNumber)}</div>
              <div class="text-[11px] font-bold text-slate-500">${escapeHtml(o.restaurantName)} • ${o.fulfillmentType === "delivery" ? "Delivery" : "Counter Pickup"} • ${new Date(o.createdAt).toLocaleString()}</div>
            </div>
            <span class="px-2.5 py-1 rounded-full text-[11px] font-black uppercase bg-emerald-100 text-emerald-800">${escapeHtml(statusLabel(o.status))}</span>
          </div>
          ${o.deliveryAddress ? `<div class="text-xs text-slate-600 flex items-center gap-1.5"><i data-lucide="map-pin" class="w-3.5 h-3.5 text-sky-600"></i><span>${escapeHtml(o.deliveryAddress)} ${o.deliverySangkat ? "• " + escapeHtml(o.deliverySangkat) : ""}</span></div>` : ""}
          <div class="text-xs space-y-1 border-t border-slate-200 pt-2">${(o.items || []).map((i) => `<div class="flex justify-between"><span>${i.quantity}x ${escapeHtml(i.name)}</span><span class="font-bold">${money(i.lineTotal)}</span></div>`).join("")}</div>
          <div class="flex items-center justify-between pt-2 border-t border-slate-200">
            <span class="font-black text-sm text-orange-600">${money(o.totalAmount)}</span>
            <button data-track-direct="${escapeHtml(o.orderNumber)}" class="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-extrabold inline-flex items-center gap-1"><span>Live Tracker</span><i data-lucide="arrow-right" class="w-3.5 h-3.5"></i></button>
          </div>
        </div>`).join("");
      listBox.querySelectorAll("[data-track-direct]").forEach((b) => b.addEventListener("click", () => { m.classList.add("hidden"); m.classList.remove("flex"); openTracker(b.getAttribute("data-track-direct")); }));
      refreshIcons();
    } catch (err) {
      listBox.innerHTML = `<div class="text-xs text-rose-600 font-bold">${escapeHtml(err.message)}</div>`;
    }
  }

  function requestGpsLocation(onSuccess) {
    if (!navigator.geolocation) return toast("Geolocation is not supported by this browser", "warning");
    toast("Detecting your current GPS location...", "info");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        onSuccess(lat, lng);
        toast(`GPS pin attached (${lat}, ${lng})`, "success");
      },
      () => toast("Could not detect GPS (browsers require HTTPS or location permission). Type your address manually.", "warning"),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  // ==================== DATA LOADING ====================
  async function loadPublicRestaurants() {
    try {
      const res = await request("/restaurants/public", { skipAuth: true });
      state.restaurants = res.data || [];
      const multi = state.restaurants.length > 1;
      document.getElementById("restaurantSwitcherWrap")?.classList.toggle("hidden", !multi);
      document.getElementById("restaurantSwitcherWrap")?.classList.toggle("xl:flex", multi);
      document.getElementById("mobileSwitcherWrap")?.classList.toggle("hidden", !multi);
      document.getElementById("mobileSwitcherWrap")?.classList.toggle("flex", multi);

      if (state.restaurants.length > 0) {
        if (!state.currentSlug || !state.restaurants.some((r) => r.slug === state.currentSlug)) {
          state.currentSlug = state.restaurants[0].slug;
        }
        [document.getElementById("restaurantSwitcher"), document.getElementById("mobileRestaurantSwitcher")].filter(Boolean).forEach((sel) => {
          sel.innerHTML = state.restaurants.map((r) => `<option value="${escapeHtml(r.slug)}" ${r.slug === state.currentSlug ? "selected" : ""}>${escapeHtml(r.name)}</option>`).join("");
        });
      }
    } catch (err) {
      console.error(err);
    }
  }

  async function loadRestaurantBundle() {
    const emptyHero = document.getElementById("platformEmptyHero");
    const restHero = document.getElementById("restaurantHeroSection");
    const featWrap = document.getElementById("homeFeaturedWrapper");

    if (!state.restaurants.length || !state.currentSlug) {
      state.restaurant = null;
      state.menu = [];
      state.tables = [];
      state.tableQrBatch = [];
      emptyHero?.classList.remove("hidden");
      restHero?.classList.add("hidden");
      featWrap?.classList.add("hidden");
      renderEmptyStorefrontSections();
      return;
    }

    emptyHero?.classList.add("hidden");
    restHero?.classList.remove("hidden");
    featWrap?.classList.remove("hidden");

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
      renderAboutPage();
      renderTableControls();
      renderHomeFeatured();
      renderMenuGrid();
      renderPublicQrGrid();
    } catch (err) {
      toast(err.message || "Could not load restaurant data", "error");
    }
  }

  function renderEmptyStorefrontSections() {
    document.getElementById("navRestaurantSubtitle").textContent = "SaaS Platform";
    const emptyMsg = `<div class="col-span-full bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-3">
      <div class="w-12 h-12 mx-auto rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center"><i data-lucide="store" class="w-6 h-6"></i></div>
      <div class="font-extrabold text-slate-900">No Active Restaurant Published Yet</div>
      <div class="text-xs text-slate-500 max-w-md mx-auto">Register your restaurant and complete Bakong KHQR subscription payment to publish your live menu, QR tables, and About page here.</div>
      <button data-nav="service-plans" class="px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold">Register Restaurant & Subscribe</button>
    </div>`;
    const mg = document.getElementById("menuItemsGrid"); if (mg) mg.innerHTML = emptyMsg;
    const qg = document.getElementById("publicTableQrGrid"); if (qg) qg.innerHTML = emptyMsg;
    document.getElementById("aboutHeadline").textContent = "About Kamong Restaurant OS";
    document.getElementById("aboutStoryBody").textContent = "Kamong is a production-ready multi-tenant restaurant operating system built in Cambodia with real QR table ordering, Bakong KHQR billing, Kitchen Display queues, Cashier POS, and PostgreSQL financial reporting.";
    document.getElementById("aboutMissionBox").classList.add("hidden");
    document.getElementById("aboutGallerySection").classList.add("hidden");
    refreshIcons();
  }

  async function loadPlans() {
    try {
      state.plans = (await request("/plans", { skipAuth: true })).data || [];
      renderPlans();
    } catch (err) { console.error(err); }
  }

  function renderRestaurantDetails() {
    const r = state.restaurant;
    if (!r) return;
    document.getElementById("navRestaurantSubtitle").textContent = r.name;
    document.getElementById("heroRestaurantName").textContent = r.name;
    document.getElementById("heroTagline").textContent = r.tagline || r.description || "";
    document.getElementById("heroHours").textContent = r.opening_hours || "Daily 7:00 AM - 10:00 PM";
    document.getElementById("contactRestName").textContent = r.name;
    document.getElementById("contactAddress").textContent = r.address || "Phnom Penh, Cambodia";
    document.getElementById("contactPhone").textContent = r.phone || "-";
    document.getElementById("contactEmail").textContent = r.email || "-";
    document.getElementById("contactHours").textContent = r.opening_hours || "Daily 7:00 AM - 10:00 PM";
    document.getElementById("resInfoHours").textContent = r.opening_hours || "Daily 7:00 AM - 10:00 PM";
    document.getElementById("resInfoPhone").textContent = r.phone || "-";
    document.getElementById("resInfoAddress").textContent = r.address || "Phnom Penh, Cambodia";
  }

  // Dynamic Owner-Editable About Page
  function renderAboutPage() {
    const r = state.restaurant;
    if (!r) return;
    const km = getLang() === "km";

    const title = (km && r.about_title_km) ? r.about_title_km : (r.about_title || `${t("about_prefix")} ${r.name}`);
    const story = (km && r.about_story_km) ? r.about_story_km : (r.about_story || r.description || r.tagline || "");
    const mission = (km && r.about_mission_km) ? r.about_mission_km : (r.about_mission || "");

    document.getElementById("aboutHeadline").textContent = title;
    document.getElementById("aboutStoryBody").textContent = story;

    const missionBox = document.getElementById("aboutMissionBox");
    if (mission) {
      missionBox.classList.remove("hidden");
      document.getElementById("aboutMissionBody").textContent = mission;
    } else {
      missionBox.classList.add("hidden");
    }

    const heroImg = document.getElementById("aboutHeroImg");
    heroImg.src = r.about_hero_image || "https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=1000&q=80";

    const highlights = Array.isArray(r.about_highlights) ? r.about_highlights : [];
    const hGrid = document.getElementById("aboutHighlightsGrid");
    hGrid.innerHTML = highlights.map((h) => `
      <div class="bg-white rounded-3xl p-6 border border-slate-200 space-y-2.5 shadow-sm">
        <div class="w-11 h-11 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center">
          <i data-lucide="${escapeHtml(h.icon || "award")}" class="w-5 h-5"></i>
        </div>
        <h3 class="font-extrabold text-lg text-slate-900">${escapeHtml(km && h.titleKm ? h.titleKm : h.title)}</h3>
        <p class="text-sm text-slate-600 leading-relaxed">${escapeHtml(km && h.descKm ? h.descKm : h.desc)}</p>
      </div>`).join("");

    const gallery = Array.isArray(r.about_gallery) ? r.about_gallery.filter(Boolean) : [];
    const galSec = document.getElementById("aboutGallerySection");
    const galGrid = document.getElementById("aboutGalleryGrid");
    if (gallery.length > 0) {
      galSec.classList.remove("hidden");
      galGrid.innerHTML = gallery.map((url) => `
        <div class="rounded-3xl overflow-hidden border border-slate-200 bg-slate-100 h-56 shadow-sm">
          <img src="${escapeHtml(url)}" alt="${escapeHtml(r.name)}" class="w-full h-full object-cover hover:scale-105 transition duration-300" />
        </div>`).join("");
    } else {
      galSec.classList.add("hidden");
    }
    refreshIcons();
  }

  function renderTableControls() {
    const sel = document.getElementById("customerTableSelect");
    if (!sel) return;
    if (!state.tables.length) { sel.innerHTML = `<option value="">No tables</option>`; return; }
    if (!state.selectedTable || !state.tables.some((tb) => tb.tableNumber === state.selectedTable)) {
      state.selectedTable = state.tables[0].tableNumber;
    }
    sel.innerHTML = state.tables.map((tb) => `<option value="${escapeHtml(tb.tableNumber)}" ${tb.tableNumber === state.selectedTable ? "selected" : ""}>${escapeHtml(tb.tableNumber)} (${tb.seats})</option>`).join("");
    updateCartContextLabel();
  }

  function renderHomeFeatured() {
    const grid = document.getElementById("homeFeaturedGrid");
    if (!grid) return;
    const featured = state.menu.filter((m) => m.isAvailable).slice(0, 4);
    grid.innerHTML = featured.length
      ? featured.map((item) => `
      <div class="kamong-card bg-white rounded-3xl border border-slate-200 overflow-hidden flex flex-col">
        <div class="relative h-44 bg-slate-100 overflow-hidden">
          <img src="${escapeHtml(item.imageUrl || "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=600&q=80")}" alt="${escapeHtml(dishName(item))}" class="w-full h-full object-cover" />
          <span class="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-white/95 text-[11px] font-extrabold uppercase text-orange-600 shadow-sm">${escapeHtml(t("cat_" + item.category, item.category))}</span>
        </div>
        <div class="p-4 flex-1 flex flex-col justify-between gap-3">
          <div><h3 class="font-extrabold text-slate-900 text-sm line-clamp-1">${escapeHtml(dishName(item))}</h3><p class="text-xs text-slate-500 mt-1 line-clamp-2">${escapeHtml(dishDesc(item))}</p></div>
          <div class="flex items-center justify-between pt-2 border-t border-slate-100">
            <span class="font-black text-base text-orange-600">${money(item.price)}</span>
            <button data-add-item="${item.id}" class="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-orange-500 text-white text-xs font-extrabold inline-flex items-center gap-1 transition"><i data-lucide="plus" class="w-3.5 h-3.5"></i><span>${escapeHtml(t("btn_add"))}</span></button>
          </div>
        </div>
      </div>`).join("")
      : `<div class="col-span-full text-center py-8 text-slate-500 text-sm font-semibold">The owner has not added menu items yet.</div>`;
    refreshIcons();
  }

  function renderMenuGrid() {
    const grid = document.getElementById("menuItemsGrid");
    if (!grid || !state.restaurant) return;
    const q = state.search.trim().toLowerCase();
    const filtered = state.menu.filter((m) => (state.category === "all" || m.category === state.category) && (!q || m.name.toLowerCase().includes(q) || (m.nameKm || "").toLowerCase().includes(q) || (m.description || "").toLowerCase().includes(q)));
    if (!filtered.length) {
      grid.innerHTML = `<div class="col-span-full bg-white rounded-3xl border border-slate-200 p-10 text-center text-slate-500 font-semibold">No dishes matched your filter.</div>`;
      return;
    }
    grid.innerHTML = filtered.map((item) => `
      <div class="kamong-card bg-white rounded-3xl border ${item.isAvailable ? "border-slate-200" : "border-slate-200 opacity-75"} overflow-hidden flex flex-col">
        <div class="relative h-48 bg-slate-100 overflow-hidden">
          <img src="${escapeHtml(item.imageUrl || "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=600&q=80")}" alt="${escapeHtml(dishName(item))}" class="w-full h-full object-cover" />
          <span class="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-white/95 text-[11px] font-extrabold uppercase text-slate-800 shadow-sm">${escapeHtml(t("cat_" + item.category, item.category))}</span>
          ${!item.isAvailable ? `<div class="absolute inset-0 bg-slate-950/60 flex items-center justify-center"><span class="px-4 py-1.5 rounded-full bg-rose-600 text-white text-xs font-black uppercase">${escapeHtml(t("sold_out"))}</span></div>` : ""}
        </div>
        <div class="p-5 flex-1 flex flex-col justify-between gap-4">
          <div>
            <div class="flex items-start justify-between gap-2"><h3 class="font-extrabold text-slate-900 text-base">${escapeHtml(dishName(item))}</h3><span class="font-black text-lg text-orange-600 shrink-0">${money(item.price)}</span></div>
            <p class="text-xs text-slate-500 mt-1.5 leading-relaxed">${escapeHtml(dishDesc(item))}</p>
          </div>
          <div class="flex items-center gap-2 pt-3 border-t border-slate-100">
            <input type="text" data-note-for="${item.id}" placeholder="${escapeHtml(t("note_placeholder"))}" class="flex-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs focus:outline-none focus:border-orange-400" ${!item.isAvailable ? "disabled" : ""} />
            <button data-add-item="${item.id}" ${!item.isAvailable ? "disabled" : ""} class="px-4 py-2 rounded-xl ${item.isAvailable ? "bg-orange-500 hover:bg-orange-600 text-white btn-3d" : "bg-slate-200 text-slate-400 cursor-not-allowed"} text-xs font-extrabold inline-flex items-center gap-1 shrink-0"><i data-lucide="plus" class="w-3.5 h-3.5"></i><span>${escapeHtml(t("btn_add"))}</span></button>
          </div>
        </div>
      </div>`).join("");
    refreshIcons();
  }

  function renderPublicQrGrid() {
    const grid = document.getElementById("publicTableQrGrid");
    if (!grid || !state.restaurant) return;
    const baseParam = encodeURIComponent(getOrigin());
    const slugParam = encodeURIComponent(state.currentSlug);
    grid.innerHTML = state.tableQrBatch.map((tb) => `
      <div class="kamong-card bg-white rounded-3xl border border-slate-200 p-5 text-center space-y-3">
        <div class="flex items-center justify-between text-xs font-bold"><span class="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">${tb.seats} Seats</span><span class="px-2.5 py-1 rounded-full ${tb.status === "available" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"} capitalize">${escapeHtml(tb.status)}</span></div>
        <div class="w-40 h-40 mx-auto rounded-2xl bg-white border-2 border-slate-100 p-2 shadow-inner flex items-center justify-center"><img src="${tb.qrDataUrl}" alt="QR Table ${escapeHtml(tb.tableNumber)}" class="w-full h-full object-contain rounded-lg" /></div>
        <div><div class="text-lg font-black text-slate-900">Table ${escapeHtml(tb.tableNumber)}</div><div class="text-[10px] font-mono text-slate-400 truncate">${escapeHtml(tb.url)}</div></div>
        <div class="flex gap-2">
          <button data-scan-table="${escapeHtml(tb.tableNumber)}" class="flex-1 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1 transition"><span>${escapeHtml(t("btn_open_menu"))}</span><i data-lucide="arrow-right" class="w-3.5 h-3.5"></i></button>
          <a href="/api/v1/qr/table?restaurant=${slugParam}&table=${encodeURIComponent(tb.tableNumber)}&baseUrl=${baseParam}&download=true" class="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold inline-flex items-center gap-1"><i data-lucide="download" class="w-3.5 h-3.5"></i></a>
        </div>
      </div>`).join("");
    refreshIcons();
  }

  function renderPlans() {
    const grid = document.getElementById("saasPlansGrid");
    if (!grid) return;
    grid.innerHTML = state.plans.map((plan) => {
      const isPro = plan.code === "pro";
      return `
      <div class="kamong-card relative rounded-3xl p-7 flex flex-col justify-between border-2 ${isPro ? "border-orange-500 bg-white shadow-xl" : "border-slate-200 bg-white"}">
        ${isPro ? `<span class="absolute -top-3.5 left-1/2 -translate-x-1/2 px-4 py-1 rounded-full bg-orange-500 text-white text-xs font-black uppercase shadow whitespace-nowrap">Most Popular</span>` : ""}
        <div class="space-y-4">
          <div><h3 class="text-xl font-extrabold text-slate-900">${escapeHtml(plan.name)}</h3><p class="text-xs text-slate-500 mt-1">${escapeHtml(plan.description)}</p></div>
          <div>
            <div class="flex items-baseline gap-1"><span class="text-4xl font-black text-slate-900">${money(plan.priceMonthly)}</span><span class="text-xs font-bold text-slate-500">/ month</span></div>
            <div class="text-xs font-bold text-rose-600 mt-0.5">${khr(plan.priceKhr)} via Bakong KHQR</div>
          </div>
          <div class="grid grid-cols-2 gap-2 text-xs font-bold"><div class="bg-slate-50 rounded-xl p-2.5 border border-slate-100">Tables: <span class="text-orange-600">${plan.maxTables || "Unlimited"}</span></div><div class="bg-slate-50 rounded-xl p-2.5 border border-slate-100">Staff: <span class="text-orange-600">${plan.maxStaff || "Unlimited"}</span></div></div>
          <ul class="space-y-2 pt-2 text-xs font-semibold text-slate-700">${(plan.features || []).map((f) => `<li class="flex items-start gap-2"><i data-lucide="check" class="w-4 h-4 text-emerald-600 shrink-0 mt-0.5"></i><span>${escapeHtml(f)}</span></li>`).join("")}</ul>
        </div>
        <button data-choose-plan="${escapeHtml(plan.code)}" class="mt-6 w-full py-3.5 rounded-2xl font-extrabold text-sm inline-flex items-center justify-center gap-2 transition ${isPro ? "bg-orange-500 hover:bg-orange-600 text-white btn-3d" : "bg-slate-900 hover:bg-slate-800 text-white"}">
          <span>${escapeHtml(t("btn_subscribe"))} ${escapeHtml(plan.name)}</span><i data-lucide="arrow-right" class="w-4 h-4"></i>
        </button>
      </div>`;
    }).join("");
    refreshIcons();
  }

  // ==================== CART & ORDER SUBMISSION ====================
  function updateCartContextLabel() {
    const lbl = document.getElementById("cartContextLabel");
    if (!lbl) return;
    lbl.textContent = state.orderType === "dine_in"
      ? `${t("mode_dinein")} • Table ${state.selectedTable || "Select"}`
      : (state.fulfillmentType === "delivery" ? t("fulfill_delivery") : t("fulfill_pickup"));
  }

  function addToCart(menuItemId, noteText = "") {
    const item = state.menu.find((m) => m.id === menuItemId);
    if (!item || !item.isAvailable) return;
    const existing = state.cart.find((c) => c.menuItemId === menuItemId && c.notes === noteText);
    if (existing) existing.quantity += 1;
    else state.cart.push({ menuItemId: item.id, name: item.name, nameKm: item.nameKm, price: item.price, quantity: 1, notes: noteText });
    renderCart();
    toast(`Added ${dishName(item)}`, "success");
  }

  function renderCart() {
    document.getElementById("cartCountBadge").textContent = String(state.cart.reduce((a, i) => a + i.quantity, 0));
    document.getElementById("cartTotalAmount").textContent = money(state.cart.reduce((a, i) => a + i.price * i.quantity, 0));
    updateCustomerAuthUI();
    const list = document.getElementById("cartItemsList");
    if (!state.cart.length) {
      list.innerHTML = `<div class="text-center py-14 text-slate-400 text-sm font-semibold">${escapeHtml(t("cart_empty"))}</div>`;
      return;
    }
    list.innerHTML = state.cart.map((item, idx) => `
      <div class="bg-slate-50 rounded-2xl p-3.5 border border-slate-200 space-y-2">
        <div class="flex items-start justify-between gap-2">
          <div><div class="font-extrabold text-sm text-slate-900">${escapeHtml(dishName(item))}</div><div class="text-xs font-bold text-orange-600">${money(item.price)}</div></div>
          <div class="flex items-center gap-1.5"><button data-cart-dec="${idx}" class="w-7 h-7 rounded-lg bg-white border border-slate-200 font-black">-</button><span class="w-6 text-center text-xs font-extrabold">${item.quantity}</span><button data-cart-inc="${idx}" class="w-7 h-7 rounded-lg bg-white border border-slate-200 font-black">+</button></div>
        </div>
        <input type="text" data-cart-note="${idx}" value="${escapeHtml(item.notes)}" placeholder="${escapeHtml(t("note_placeholder"))}" class="w-full px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs" />
      </div>`).join("");
  }

  async function submitOrder() {
    if (!state.restaurant) return toast("No active restaurant selected", "warning");
    if (!state.cart.length) return toast("Your cart is empty", "warning");
    if (state.orderType === "takeaway" && !state.customer) return openCustomerAuthModal("login");
    if (state.orderType === "dine_in" && !state.selectedTable) return toast("Please select a table number", "warning");

    const body = { orderType: state.orderType, fulfillmentType: state.orderType === "dine_in" ? "dine_in" : state.fulfillmentType, items: state.cart.map((c) => ({ menuItemId: c.menuItemId, quantity: c.quantity, notes: c.notes })) };
    if (state.orderType === "dine_in") {
      body.tableNumber = state.selectedTable;
      body.customerName = document.getElementById("cartDineInName").value.trim();
      body.customerPhone = document.getElementById("cartDineInPhone").value.trim();
    } else {
      const name = document.getElementById("cartCustName").value.trim();
      const phone = document.getElementById("cartCustPhone").value.trim();
      const address = document.getElementById("cartCustAddress").value.trim();
      const sangkat = document.getElementById("cartCustSangkat").value.trim();
      const notes = document.getElementById("cartCustNotes").value.trim();
      if (!name || !phone) return toast("Full name and mobile phone number are required", "warning");
      if (state.fulfillmentType === "delivery" && !address && !sangkat) return toast("Please enter your delivery address or Sangkat/District", "warning");
      Object.assign(body, { customerName: name, customerPhone: phone, deliveryAddress: address, deliverySangkat: sangkat, deliveryNotes: notes, deliveryLat: state.deliveryLat, deliveryLng: state.deliveryLng });
    }

    const btn = document.getElementById("submitOrderBtn");
    btn.disabled = true;
    btn.textContent = "Submitting...";
    try {
      const res = await request(`/orders?restaurant=${encodeURIComponent(state.currentSlug)}`, {
        method: "POST",
        skipAuth: state.orderType === "dine_in",
        useCustomerAuth: state.orderType === "takeaway",
        body
      });
      state.cart = [];
      if (state.orderType === "takeaway") await loadCustomerSession();
      renderCart();
      document.getElementById("cartDrawerBackdrop").classList.add("hidden");
      toast(`Order ${res.data.orderNumber} sent to kitchen`, "success");
      openTracker(res.data.orderNumber);
    } catch (err) {
      if (err.code === "CUSTOMER_AUTH_REQUIRED") openCustomerAuthModal("login");
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
      updateCustomerAuthUI();
    }
  }

  // ==================== TRACKER & CAMERA SCANNER ====================
  function openTracker(orderNumber = "") {
    const m = document.getElementById("trackerModal");
    m.classList.remove("hidden");
    m.classList.add("flex");
    if (orderNumber) {
      document.getElementById("trackerOrderInput").value = orderNumber;
      fetchTrackedOrder(orderNumber);
    }
  }
  function closeTracker() {
    const m = document.getElementById("trackerModal");
    m.classList.add("hidden");
    m.classList.remove("flex");
    if (state.trackerInterval) { clearInterval(state.trackerInterval); state.trackerInterval = null; }
  }

  async function fetchTrackedOrder(orderNumber) {
    const box = document.getElementById("trackerResultBox");
    if (!orderNumber) return;
    state.trackerOrderNumber = orderNumber.trim();
    let cachedQrDataUrl = "";
    const load = async () => {
      try {
        const reqs = [request(`/orders/track/${encodeURIComponent(state.trackerOrderNumber)}`, { skipAuth: true })];
        if (!cachedQrDataUrl) reqs.push(request(`/qr/order/${encodeURIComponent(state.trackerOrderNumber)}?baseUrl=${encodeURIComponent(getOrigin())}`, { skipAuth: true }).catch(() => null));
        const [orderRes, qrRes] = await Promise.all(reqs);
        if (qrRes?.data?.qrDataUrl) cachedQrDataUrl = qrRes.data.qrDataUrl;
        const o = orderRes.data, steps = ["pending", "cooking", "ready", "served", "paid"], cur = steps.indexOf(o.status);
        box.innerHTML = `
          <div class="space-y-4">
            <div class="flex items-center justify-between gap-3">
              <div><div class="font-mono font-black text-base text-slate-900">${escapeHtml(o.orderNumber)}</div><div class="text-xs text-slate-500">${escapeHtml(o.restaurantName)} • ${o.orderType === "dine_in" ? `Table ${escapeHtml(o.tableNumber)}` : (o.fulfillmentType === "delivery" ? "Delivery" : "Counter Pickup")}</div></div>
              <span class="px-3 py-1 rounded-full text-xs font-black uppercase ${o.status === "cancelled" ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-700"}">${escapeHtml(statusLabel(o.status))}</span>
            </div>
            ${o.deliveryAddress ? `<div class="p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-900 flex items-start gap-2"><i data-lucide="map-pin" class="w-4 h-4 shrink-0 mt-0.5"></i><div><strong>Delivery:</strong> ${escapeHtml(o.deliveryAddress)} ${o.deliverySangkat ? "• " + escapeHtml(o.deliverySangkat) : ""}</div></div>` : ""}
            ${o.status === "cancelled" ? `<div class="p-3 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold">Order Cancelled</div>` : `<div class="grid grid-cols-5 gap-1.5 text-center">${steps.map((st, idx) => `<div class="p-2 rounded-xl text-[10px] font-extrabold uppercase ${idx <= cur ? "bg-orange-500 text-white" : "bg-white border border-slate-200 text-slate-400"}">${escapeHtml(statusLabel(st))}</div>`).join("")}</div>`}
            <div class="bg-white rounded-xl border border-slate-200 p-3 space-y-1.5">
              ${(o.items || []).map((it) => `<div class="flex justify-between text-xs"><span><strong>${it.quantity}x</strong> ${escapeHtml(it.name)}</span><span class="font-bold">${money(it.lineTotal)}</span></div>`).join("")}
              <div class="border-t border-slate-100 pt-2 flex justify-between font-extrabold text-sm"><span>${escapeHtml(t("cart_total"))}</span><span class="text-orange-600">${money(o.totalAmount)}</span></div>
            </div>
            ${cachedQrDataUrl ? `<div class="bg-white rounded-2xl border border-slate-200 p-3 flex items-center gap-3"><img src="${cachedQrDataUrl}" class="w-20 h-20 rounded-xl border border-slate-100 shrink-0" /><div class="text-xs"><div class="font-extrabold text-slate-900">Scan to Track on Mobile</div><div class="text-slate-500">Live updates for <strong>${escapeHtml(o.orderNumber)}</strong></div></div></div>` : ""}
          </div>`;
        refreshIcons();
      } catch (err) {
        box.innerHTML = `<div class="text-rose-600 font-bold text-xs">${escapeHtml(err.message)}</div>`;
      }
    };
    await load();
    if (state.trackerInterval) clearInterval(state.trackerInterval);
    state.trackerInterval = setInterval(load, 6000);
  }

  async function openQrScanner() {
    const m = document.getElementById("qrScannerModal"), statusEl = document.getElementById("qrScannerStatus");
    m.classList.remove("hidden");
    m.classList.add("flex");
    const isSecure = window.isSecureContext || ["localhost", "127.0.0.1"].includes(window.location.hostname);
    if (!isSecure) {
      statusEl.innerHTML = `<div class="space-y-1.5"><div class="font-extrabold text-amber-700">HTTPS Required for In-Browser Camera</div><div>Scan any Kamong Table QR using your <strong>native phone camera</strong> on HTTP (<code class="font-mono">${escapeHtml(window.location.origin)}</code>), or enable HTTPS for the in-app scanner.</div></div>`;
      return;
    }
    if (typeof window.Html5Qrcode === "undefined") { statusEl.textContent = "QR scanner library unavailable."; return; }
    statusEl.textContent = "Requesting camera access...";
    try {
      state.html5Scanner = new window.Html5Qrcode("qrScannerReader");
      await state.html5Scanner.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 220, height: 220 } }, async (decodedText) => { await closeQrScanner(); handleScannedQrText(decodedText); }, () => {});
      statusEl.textContent = "Camera live — point at any Kamong QR code.";
    } catch (err) {
      statusEl.innerHTML = `<span class="text-rose-600 font-bold">Camera unavailable:</span> ${escapeHtml(err?.message || err)}`;
    }
  }
  async function closeQrScanner() {
    const m = document.getElementById("qrScannerModal");
    m.classList.add("hidden");
    m.classList.remove("flex");
    if (state.html5Scanner) { try { await state.html5Scanner.stop(); state.html5Scanner.clear(); } catch (_e) {} state.html5Scanner = null; }
  }
  async function handleScannedQrText(text) {
    try {
      const parsed = new URL(text), rest = parsed.searchParams.get("restaurant"), table = parsed.searchParams.get("table"), track = parsed.searchParams.get("track");
      if (rest && rest !== state.currentSlug) { state.currentSlug = rest.toLowerCase(); await loadRestaurantBundle(); }
      if (track) return openTracker(track);
      if (table) { state.orderType = "dine_in"; state.selectedTable = table.toUpperCase(); setOrderModeUI("dine_in"); renderTableControls(); showTableBanner(state.selectedTable); showView("menu"); toast(`Scanned Table ${state.selectedTable}`, "success"); return; }
      window.location.href = text;
    } catch (_e) { toast(`Scanned: ${text}`, "info"); }
  }

  // ==================== REAL BAKONG KHQR SUBSCRIPTION ONBOARDING ====================
  function stopBakongPolling() {
    if (state.bakongPollInterval) { clearInterval(state.bakongPollInterval); state.bakongPollInterval = null; }
  }

  async function initiateSubscriptionInvoice() {
    const plan = state.onboardingPlan;
    if (!plan) return;
    stopBakongPolling();
    const imgWrap = document.getElementById("onboardKhqrImgWrap");
    const statusBox = document.getElementById("onboardVerifyStatus");
    imgWrap.innerHTML = `<span class="text-xs text-slate-400 font-bold">Generating Bakong KHQR...</span>`;

    try {
      const res = await request("/subscriptions/initiate", {
        method: "POST",
        body: { planCode: plan.code, billingMonths: 1, currency: state.onboardingCurrency }
      });
      const inv = res.data;
      state.pendingSubscriptionId = inv.subscriptionId;
      document.getElementById("onboardMerchantLabel").textContent = `${inv.merchantName} (${inv.merchantCity})`;
      document.getElementById("checkoutAmountDisplay").textContent = formatKhqrAmount(inv.displayAmount, inv.currency);
      document.getElementById("onboardBakongIdLabel").textContent = `Bakong ID: ${inv.bakongAccountId} • Ref: ${inv.transactionRef}`;
      imgWrap.innerHTML = `<img src="${inv.qrDataUrl}" alt="Bakong KHQR" class="w-full h-full object-contain rounded-xl" />`;

      const checkBtn = document.getElementById("checkBakongNowBtn");
      if (inv.bakongApiEnabled) {
        checkBtn.classList.remove("hidden");
        statusBox.textContent = "Waiting for Bakong payment... checking automatically every 5 seconds.";
        state.bakongPollInterval = setInterval(() => checkBakongPayment(true), 5000);
      } else {
        checkBtn.classList.add("hidden");
        statusBox.textContent = "Pending Payment: Scan this Bakong KHQR, then upload your transfer receipt slip below for verification.";
      }
    } catch (err) {
      imgWrap.innerHTML = `<span class="text-xs text-rose-600 font-bold">${escapeHtml(err.message)}</span>`;
    }
  }

  async function checkBakongPayment(silent = false) {
    if (!state.pendingSubscriptionId) return;
    try {
      const res = await request(`/subscriptions/${state.pendingSubscriptionId}/verify-bakong`, { method: "POST" });
      if (res.data?.paid) {
        stopBakongPolling();
        document.getElementById("onboardVerifyStatus").className = "text-xs font-extrabold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2";
        document.getElementById("onboardVerifyStatus").textContent = "Payment verified by Bakong! Redirecting to your Owner Dashboard...";
        toast("Payment verified! Subscription is now active.", "success");
        setTimeout(() => { window.location.href = "/dashboard.html"; }, 1200);
      } else if (!silent) {
        toast(res.data?.message || "Payment not yet received in Bakong", "info");
      }
    } catch (err) {
      if (!silent) toast(err.message, "error");
    }
  }

  function openOnboarding(planCode) {
    const plan = state.plans.find((p) => p.code === planCode) || state.plans[1] || state.plans[0];
    if (!plan) return;
    state.onboardingPlan = plan;
    state.onboardingCurrency = "KHR";
    state.pendingSubscriptionId = null;
    stopBakongPolling();
    document.getElementById("onboardSelectedPlanLabel").textContent = `Selected: ${plan.name} — ${money(plan.priceMonthly)}/mo (${khr(plan.priceKhr)}) via Bakong KHQR`;
    document.getElementById("onboardStep1Form").classList.remove("hidden");
    document.getElementById("onboardStep2Box").classList.add("hidden");
    const m = document.getElementById("onboardingModal");
    m.classList.remove("hidden");
    m.classList.add("flex");
    refreshIcons();
  }

  function closeOnboarding() {
    stopBakongPolling();
    const m = document.getElementById("onboardingModal");
    m.classList.add("hidden");
    m.classList.remove("flex");
  }

  function setOrderModeUI(mode) {
    state.orderType = mode;
    const dineBtn = document.getElementById("modeDineInBtn"), takeBtn = document.getElementById("modeTakeawayBtn");
    const tblWrap = document.getElementById("tableSelectWrap"), fulfillWrap = document.getElementById("takeawayFulfillmentWrap");
    if (mode === "dine_in") {
      dineBtn.className = "px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-orange-500 text-white transition";
      takeBtn.className = "px-3.5 py-1.5 rounded-lg text-xs font-extrabold text-slate-600 transition";
      tblWrap.classList.remove("hidden"); fulfillWrap.classList.add("hidden");
    } else {
      takeBtn.className = "px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-emerald-600 text-white transition";
      dineBtn.className = "px-3.5 py-1.5 rounded-lg text-xs font-extrabold text-slate-600 transition";
      tblWrap.classList.add("hidden"); fulfillWrap.classList.remove("hidden");
      if (!state.customer) openCustomerAuthModal("login");
    }
    setFulfillmentUI(state.fulfillmentType);
    updateCustomerAuthUI();
  }

  function setFulfillmentUI(type) {
    state.fulfillmentType = type === "delivery" ? "delivery" : "pickup";
    const d = state.fulfillmentType === "delivery";
    const mp = document.getElementById("fulfillPickupBtn"), md = document.getElementById("fulfillDeliveryBtn");
    if (mp && md) {
      mp.className = !d ? "inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-extrabold bg-emerald-600 text-white" : "inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-extrabold text-emerald-800";
      md.className = d ? "inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-extrabold bg-emerald-600 text-white" : "inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-extrabold text-emerald-800";
    }
    const cp = document.getElementById("cartPickupToggle"), cd = document.getElementById("cartDeliveryToggle");
    if (cp && cd) {
      cp.className = !d ? "px-2 py-0.5 rounded bg-emerald-600 text-white" : "px-2 py-0.5 rounded text-slate-600";
      cd.className = d ? "px-2 py-0.5 rounded bg-emerald-600 text-white" : "px-2 py-0.5 rounded text-slate-600";
    }
    updateCustomerAuthUI();
  }

  function showTableBanner(tableNum) {
    const b = document.getElementById("tableDetectedBanner");
    document.getElementById("tableDetectedText").textContent = `Table ${tableNum} QR connected — orders route straight to the kitchen`;
    b.classList.remove("hidden");
  }

  function bindEvents() {
    document.addEventListener("click", (e) => {
      const navBtn = e.target.closest("[data-nav]"); if (navBtn) { e.preventDefault(); showView(navBtn.getAttribute("data-nav")); return; }
      if (e.target.closest("[data-open-scanner]")) return openQrScanner();
      if (e.target.closest("[data-open-tracker]")) return openTracker();
      const addBtn = e.target.closest("[data-add-item]");
      if (addBtn) { const id = addBtn.getAttribute("data-add-item"), ni = document.querySelector(`[data-note-for="${id}"]`); addToCart(id, ni ? ni.value.trim() : ""); if (ni) ni.value = ""; return; }
      const scanBtn = e.target.closest("[data-scan-table]");
      if (scanBtn) { const tb = scanBtn.getAttribute("data-scan-table"); state.orderType = "dine_in"; state.selectedTable = tb; setOrderModeUI("dine_in"); renderTableControls(); showTableBanner(tb); showView("menu"); toast(`Connected to Table ${tb}`, "success"); return; }
      const planBtn = e.target.closest("[data-choose-plan]"); if (planBtn) return openOnboarding(planBtn.getAttribute("data-choose-plan"));
      const decBtn = e.target.closest("[data-cart-dec]"); if (decBtn) { const i = Number(decBtn.getAttribute("data-cart-dec")); state.cart[i].quantity -= 1; if (state.cart[i].quantity <= 0) state.cart.splice(i, 1); return renderCart(); }
      const incBtn = e.target.closest("[data-cart-inc]"); if (incBtn) { state.cart[Number(incBtn.getAttribute("data-cart-inc"))].quantity += 1; return renderCart(); }
      const cBtn = e.target.closest(".onboard-curr-btn");
      if (cBtn) {
        state.onboardingCurrency = cBtn.getAttribute("data-onboard-curr");
        document.querySelectorAll(".onboard-curr-btn").forEach((b) => { b.className = b === cBtn ? "onboard-curr-btn px-2 py-0.5 rounded bg-white text-rose-600" : "onboard-curr-btn px-2 py-0.5 rounded text-white"; });
        initiateSubscriptionInvoice();
      }
    });

    document.addEventListener("input", (e) => { const n = e.target.closest("[data-cart-note]"); if (n && state.cart[Number(n.getAttribute("data-cart-note"))]) state.cart[Number(n.getAttribute("data-cart-note"))].notes = n.value; });
    document.getElementById("servicesDropdownBtn")?.addEventListener("click", (e) => { e.stopPropagation(); document.getElementById("servicesDropdown").classList.toggle("open"); });
    document.getElementById("mobileMenuToggle")?.addEventListener("click", () => document.getElementById("mobileNavPanel").classList.toggle("hidden"));
    ["restaurantSwitcher", "mobileRestaurantSwitcher"].forEach((id) => document.getElementById(id)?.addEventListener("change", async (e) => { state.currentSlug = e.target.value; state.cart = []; state.selectedTable = ""; renderCart(); document.getElementById("tableDetectedBanner").classList.add("hidden"); await loadRestaurantBundle(); }));
    document.getElementById("modeDineInBtn")?.addEventListener("click", () => setOrderModeUI("dine_in"));
    document.getElementById("modeTakeawayBtn")?.addEventListener("click", () => setOrderModeUI("takeaway"));
    document.getElementById("fulfillPickupBtn")?.addEventListener("click", () => setFulfillmentUI("pickup"));
    document.getElementById("fulfillDeliveryBtn")?.addEventListener("click", () => setFulfillmentUI("delivery"));
    document.getElementById("cartPickupToggle")?.addEventListener("click", () => setFulfillmentUI("pickup"));
    document.getElementById("cartDeliveryToggle")?.addEventListener("click", () => setFulfillmentUI("delivery"));
    document.getElementById("startTakeawayBtn")?.addEventListener("click", () => { showView("menu"); setOrderModeUI("takeaway"); });
    document.getElementById("customerTableSelect")?.addEventListener("change", (e) => { state.selectedTable = e.target.value; updateCartContextLabel(); });

    // Customer Auth Modal triggers
    document.getElementById("customerAccountBtn")?.addEventListener("click", () => (state.customer ? openCustomerProfile() : openCustomerAuthModal("login")));
    document.getElementById("mobileCustomerAccountBtn")?.addEventListener("click", () => { document.getElementById("mobileNavPanel").classList.add("hidden"); state.customer ? openCustomerProfile() : openCustomerAuthModal("login"); });
    document.getElementById("cartOpenCustomerAuthBtn")?.addEventListener("click", () => openCustomerAuthModal("login"));
    document.getElementById("closeCustAuthBtn")?.addEventListener("click", closeCustomerAuthModal);
    document.getElementById("custTabLogin")?.addEventListener("click", () => switchCustAuthTab("login"));
    document.getElementById("custTabOtp")?.addEventListener("click", () => switchCustAuthTab("otp"));
    document.getElementById("custTabRegister")?.addEventListener("click", () => switchCustAuthTab("register"));
    document.getElementById("closeCustProfileBtn")?.addEventListener("click", () => { const m = document.getElementById("customerProfileModal"); m.classList.add("hidden"); m.classList.remove("flex"); });
    document.getElementById("custLogoutBtn")?.addEventListener("click", () => { clearCustomerSession(); state.customer = null; const m = document.getElementById("customerProfileModal"); m.classList.add("hidden"); m.classList.remove("flex"); updateCustomerAuthUI(); toast("Signed out", "info"); });

    // Customer Login (Phone or Email + Password)
    document.getElementById("custLoginForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await request("/customer-auth/login", { method: "POST", skipAuth: true, body: Object.fromEntries(new FormData(e.target).entries()) });
        setCustomerToken(res.data.token); state.customer = res.data.customer; setStoredCustomer(res.data.customer);
        prefillCartCustomerFields(); updateCustomerAuthUI(); closeCustomerAuthModal();
        toast(`Welcome back, ${state.customer.name}`, "success");
      } catch (err) { toast(err.message, "error"); }
    });

    // Customer SMS OTP Request & Verify
    document.getElementById("custOtpRequestForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const phone = document.getElementById("otpPhoneInput").value.trim();
      try {
        const res = await request("/customer-auth/otp/request", { method: "POST", skipAuth: true, body: { phone } });
        toast(res.message, "success");
        document.getElementById("custOtpVerifyForm").classList.remove("hidden");
      } catch (err) { toast(err.message, "error"); }
    });

    document.getElementById("custOtpVerifyForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target).entries());
      fd.phone = document.getElementById("otpPhoneInput").value.trim();
      try {
        const res = await request("/customer-auth/otp/verify", { method: "POST", skipAuth: true, body: fd });
        setCustomerToken(res.data.token); state.customer = res.data.customer; setStoredCustomer(res.data.customer);
        prefillCartCustomerFields(); updateCustomerAuthUI(); closeCustomerAuthModal();
        toast(`Signed in as ${state.customer.name}`, "success");
      } catch (err) { toast(err.message, "error"); }
    });

    // Customer Register (Mobile Phone + Location)
    document.getElementById("regUseGpsBtn")?.addEventListener("click", () => requestGpsLocation((lat, lng) => {
      document.getElementById("regLatInput").value = lat;
      document.getElementById("regLngInput").value = lng;
      document.getElementById("regUseGpsBtn").innerHTML = `<i data-lucide="check-circle-2" class="w-3.5 h-3.5 text-emerald-600"></i><span>GPS Attached (${lat}, ${lng})</span>`;
      refreshIcons();
    }));

    document.getElementById("custRegisterForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await request("/customer-auth/register", { method: "POST", skipAuth: true, body: Object.fromEntries(new FormData(e.target).entries()) });
        setCustomerToken(res.data.token); state.customer = res.data.customer; setStoredCustomer(res.data.customer);
        prefillCartCustomerFields(); updateCustomerAuthUI(); closeCustomerAuthModal();
        toast("Customer account registered", "success");
      } catch (err) { toast(err.message, "error"); }
    });

    document.getElementById("cartUseGpsBtn")?.addEventListener("click", () => requestGpsLocation((lat, lng) => { state.deliveryLat = lat; state.deliveryLng = lng; updateGpsIndicator(); }));

    document.querySelectorAll(".cat-pill").forEach((pill) => pill.addEventListener("click", () => {
      state.category = pill.getAttribute("data-cat");
      document.querySelectorAll(".cat-pill").forEach((p) => { p.className = `cat-pill px-4 py-2 rounded-full text-xs font-extrabold transition ${p === pill ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-700 hover:border-orange-300"}`; });
      renderMenuGrid();
    }));
    document.getElementById("menuSearchInput")?.addEventListener("input", (e) => { state.search = e.target.value; renderMenuGrid(); });
    document.getElementById("openCartBtn")?.addEventListener("click", () => { renderCart(); document.getElementById("cartDrawerBackdrop").classList.remove("hidden"); });
    document.getElementById("closeCartBtn")?.addEventListener("click", () => document.getElementById("cartDrawerBackdrop").classList.add("hidden"));
    document.getElementById("submitOrderBtn")?.addEventListener("click", submitOrder);
    document.getElementById("closeTrackerBtn")?.addEventListener("click", closeTracker);
    document.getElementById("trackerSearchBtn")?.addEventListener("click", () => fetchTrackedOrder(document.getElementById("trackerOrderInput").value));
    document.getElementById("closeQrScannerBtn")?.addEventListener("click", closeQrScanner);

    document.getElementById("reservationForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.restaurant) return toast("No active restaurant available", "warning");
      try { const res = await request(`/reservations?restaurant=${encodeURIComponent(state.currentSlug)}`, { method: "POST", skipAuth: true, body: Object.fromEntries(new FormData(e.target).entries()) }); toast(res.message || "Reservation submitted", "success"); e.target.reset(); } catch (err) { toast(err.message, "error"); }
    });
    document.getElementById("contactForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.restaurant) return toast("No active restaurant available", "warning");
      try { const res = await request(`/contact?restaurant=${encodeURIComponent(state.currentSlug)}`, { method: "POST", skipAuth: true, body: Object.fromEntries(new FormData(e.target).entries()) }); toast(res.message || "Message sent", "success"); e.target.reset(); } catch (err) { toast(err.message, "error"); }
    });

    // Onboarding Step 1 -> Register Restaurant -> Step 2 Bakong KHQR Invoice
    document.getElementById("closeOnboardingBtn")?.addEventListener("click", closeOnboarding);
    document.getElementById("onboardStep1Form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await request("/auth/register-restaurant", { method: "POST", skipAuth: true, body: Object.fromEntries(new FormData(e.target).entries()) });
        setToken(res.data.token);
        setStoredUser(res.data.user);
        toast("Restaurant registered. Complete Bakong KHQR payment to activate.", "success");
        document.getElementById("onboardStep1Form").classList.add("hidden");
        document.getElementById("onboardStep2Box").classList.remove("hidden");
        await initiateSubscriptionInvoice();
      } catch (err) { toast(err.message, "error"); }
    });

    document.getElementById("checkBakongNowBtn")?.addEventListener("click", () => checkBakongPayment(false));

    // Upload Bakong Receipt Slip during Onboarding
    document.getElementById("onboardReceiptForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.pendingSubscriptionId) return toast("No pending invoice found", "error");
      const fd = new FormData(e.target);
      try {
        const res = await upload(`/subscriptions/${state.pendingSubscriptionId}/receipt`, fd);
        toast(res.message, "success");
        document.getElementById("onboardVerifyStatus").className = "text-xs font-bold text-sky-900 bg-sky-50 border border-sky-200 rounded-xl px-3 py-2";
        document.getElementById("onboardVerifyStatus").textContent = "Receipt uploaded! Pending Super Admin approval. You can check status inside the Owner Dashboard.";
        e.target.reset();
      } catch (err) { toast(err.message, "error"); }
    });

    onLangChange(() => {
      renderAboutPage();
      renderHomeFeatured();
      renderMenuGrid();
      renderPublicQrGrid();
      renderPlans();
      renderCart();
      updateGpsIndicator();
    });
  }

  async function init() {
    applyDomTranslations();
    const params = new URLSearchParams(window.location.search);
    if (params.get("restaurant")) state.currentSlug = params.get("restaurant").toLowerCase();
    if (params.get("table")) { state.selectedTable = params.get("table").toUpperCase(); state.orderType = "dine_in"; showTableBanner(state.selectedTable); }
    const dateInput = document.querySelector('#reservationForm input[name="reservationDate"]');
    if (dateInput) { dateInput.value = new Date(Date.now() + 86400000).toISOString().slice(0, 10); dateInput.min = new Date().toISOString().slice(0, 10); }

    bindEvents();
    await Promise.all([loadAuthConfig(), loadPublicRestaurants(), loadPlans(), loadCustomerSession()]);
    await loadRestaurantBundle();
    renderCart();

    const hashView = (window.location.hash || "").replace("#", "");
    showView(params.get("table") && !hashView ? "menu" : (hashView || "home"), false);
    if (params.get("track")) openTracker(params.get("track"));
    refreshIcons();
  }

  init();
})();
