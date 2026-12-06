(() => {
  const {
    request, money, escapeHtml, toast,
    getCustomerToken, setCustomerToken, setStoredCustomer, clearCustomerSession
  } = window.KamongAPI;
  const { t, getLang, applyDomTranslations, onChange: onLangChange } = window.KamongI18n;

  const slugMatch = window.location.pathname.match(/^\/r\/([^/]+)/i);
  const initialSlug = slugMatch ? decodeURIComponent(slugMatch[1]).toLowerCase() : "";

  const state = {
    slug: initialSlug,
    restaurant: null,
    menu: [],
    tables: [],
    tableQrBatch: [],
    category: "all",
    search: "",
    orderType: "dine_in",
    fulfillmentType: "pickup",
    selectedTable: "",
    customer: null,
    authConfig: { firebaseEnabled: false, firebaseConfig: null, googleClientId: "", googleEnabled: false, telegramOtpEnabled: false, telegramBotUsername: "", smsOtpEnabled: false },
    firebaseReady: false,
    firebaseConfirmation: null,
    firebaseRecaptcha: null,
    googleRendered: false,
    isTelegramMiniApp: false,
    deliveryLat: null,
    deliveryLng: null,
    cart: [],
    activeView: "home",
    trackerOrderNumber: "",
    trackerInterval: null,
    html5Scanner: null
  };

  const VIEWS = ["home", "menu", "service-dinein", "service-takeaway", "service-reservation", "about", "contact"];
  const getOrigin = () => window.location.origin;
  const dishName = (item) => (getLang() === "km" && item.nameKm ? item.nameKm : item.name);
  const dishDesc = (item) => (getLang() === "km" && item.descriptionKm ? item.descriptionKm : item.description);
  const statusLabel = (st) => t(`status_${st}`, st);
  const refreshIcons = () => { if (window.lucide) window.lucide.createIcons(); };

  function buildUrl(table, hashView) {
    const params = new URLSearchParams();
    if (table) params.set("table", table);
    const qs = params.toString();
    return `/r/${encodeURIComponent(state.slug)}${qs ? "?" + qs : ""}#${hashView || "home"}`;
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
    document.querySelectorAll(".mob-tab-btn").forEach((btn) => {
      const active = btn.getAttribute("data-nav") === viewName;
      btn.classList.toggle("text-orange-600", active);
      btn.classList.toggle("text-slate-500", !active);
    });
    document.getElementById("mobileNavPanel")?.classList.add("hidden");
    document.getElementById("servicesDropdown")?.classList.remove("open");
    if (updateHash && state.slug) window.history.replaceState(null, "", buildUrl(state.selectedTable, viewName));
    if (viewName === "contact") setTimeout(() => renderContactMap(), 120);
    window.scrollTo({ top: 0, behavior: "smooth" });
    refreshIcons();
  }

  // ==================== CUSTOMER AUTH ====================
  async function loadAuthConfig() {
    try { state.authConfig = (await request("/customer-auth/config", { skipAuth: true })).data || state.authConfig; } catch (_e) {}
  }

  function ensureFirebaseInitialized() {
    if (!state.authConfig.firebaseEnabled || !state.authConfig.firebaseConfig) return false;
    if (!window.firebase || typeof window.firebase.initializeApp !== "function") return false;
    if (!state.firebaseReady) {
      if (!window.firebase.apps || window.firebase.apps.length === 0) {
        window.firebase.initializeApp(state.authConfig.firebaseConfig);
      }
      state.firebaseReady = true;
    }
    return true;
  }

  function normalizeClientPhone(raw) {
    let cleaned = String(raw || "").replace(/[\s().-]+/g, "").trim();
    if (!cleaned) return "";
    if (cleaned.startsWith("00")) cleaned = "+" + cleaned.slice(2);
    if (cleaned.startsWith("0") && cleaned.length >= 8 && cleaned.length <= 10) cleaned = "+855" + cleaned.slice(1);
    else if (/^855[0-9]{7,9}$/.test(cleaned)) cleaned = "+" + cleaned;
    else if (/^[1-9][0-9]{7,14}$/.test(cleaned)) cleaned = "+" + cleaned;
    return cleaned;
  }

  async function completeFirebaseLogin(fbUser, overrideName = "") {
    const idToken = await fbUser.getIdToken(true);
    const res = await request("/customer-auth/firebase", {
      method: "POST",
      skipAuth: true,
      body: { idToken, name: overrideName }
    });
    setCustomerToken(res.data.token);
    state.customer = res.data.customer;
    setStoredCustomer(res.data.customer);
    prefillCartCustomerFields();
    updateCustomerAuthUI();
    closeCustomerAuthModal();
    toast(`Signed in as ${state.customer.name}`, "success");
  }

  async function signInWithFirebaseGoogle() {
    if (!ensureFirebaseInitialized()) {
      return toast("Firebase SDK is still loading. Please try again.", "warning");
    }
    try {
      const provider = new window.firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      const cred = await window.firebase.auth().signInWithPopup(provider);
      await completeFirebaseLogin(cred.user);
    } catch (err) {
      if (err && err.code === "auth/popup-blocked") {
        toast("Popup was blocked by browser — redirecting to Google Sign-In...", "info");
        const provider = new window.firebase.auth.GoogleAuthProvider();
        await window.firebase.auth().signInWithRedirect(provider);
      } else if (err && err.code !== "auth/popup-closed-by-user") {
        toast(err.message || "Firebase Google Sign-In failed", "error");
      }
    }
  }

  async function handlePendingFirebaseRedirect() {
    if (!ensureFirebaseInitialized()) return;
    try {
      const res = await window.firebase.auth().getRedirectResult();
      if (res && res.user) {
        await completeFirebaseLogin(res.user);
      }
    } catch (err) {
      if (err && err.message) toast(err.message, "error");
    }
  }

  function initGoogleButtonIfReady() {
    const slot = document.getElementById("googleSignInBtnSlot"), note = document.getElementById("googleNotConfiguredNote");
    if (!slot || !note) return;

    // Priority 0: Inside Telegram Mini App WebView (Google OAuth popups are blocked by Google inside WebViews)
    if (state.isTelegramMiniApp) {
      note.classList.add("hidden");
      slot.innerHTML = `
        <button type="button" id="tgMiniAppSignInBtn" class="w-full py-3 px-4 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-sm transition">
          <i data-lucide="send" class="w-4 h-4"></i>
          <span>Continue with Telegram</span>
        </button>`;
      document.getElementById("tgMiniAppSignInBtn")?.addEventListener("click", () => authenticateTelegramMiniApp(false));
      refreshIcons();
      return;
    }

    // Priority 1: Firebase Auth Google Sign-In
    if (state.authConfig.firebaseEnabled) {
      note.classList.add("hidden");
      if (!document.getElementById("firebaseGoogleSignInBtn")) {
        slot.innerHTML = `
          <button type="button" id="firebaseGoogleSignInBtn" class="w-full py-3 px-4 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-extrabold text-sm inline-flex items-center justify-center gap-2.5 shadow-sm transition">
            <svg class="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.28 14.29A7.19 7.19 0 0 1 4.9 12c0-.79.14-1.56.38-2.29v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.1z"/><path fill="#EA4335" d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.1C6.23 6.87 8.88 4.76 12 4.76z"/></svg>
            <span>Continue with Google</span>
          </button>`;
        document.getElementById("firebaseGoogleSignInBtn")?.addEventListener("click", signInWithFirebaseGoogle);
      }
      ensureFirebaseInitialized();
      return;
    }

    // Priority 2: Legacy Google Identity Services fallback
    if (!state.authConfig.googleEnabled) { slot.innerHTML = ""; note.classList.remove("hidden"); return; }
    note.classList.add("hidden");
    if (state.googleRendered) return;
    const tryInit = () => {
      if (window.google && window.google.accounts && window.google.accounts.id) {
        window.google.accounts.id.initialize({ client_id: state.authConfig.googleClientId, callback: handleGoogleCredentialResponse });
        slot.innerHTML = "";
        window.google.accounts.id.renderButton(slot, { theme: "outline", size: "large", shape: "pill", width: 320, text: "continue_with" });
        state.googleRendered = true;
      } else setTimeout(tryInit, 400);
    };
    tryInit();
  }

  async function handleGoogleCredentialResponse(response) {
    try {
      const res = await request("/customer-auth/google", { method: "POST", skipAuth: true, body: { credential: response.credential } });
      setCustomerToken(res.data.token); state.customer = res.data.customer; setStoredCustomer(res.data.customer);
      prefillCartCustomerFields(); updateCustomerAuthUI(); closeCustomerAuthModal();
      toast(`Signed in as ${state.customer.name}`, "success");
    } catch (err) { toast(err.message, "error"); }
  }

  function getTelegramWebApp() {
    const tg = window.Telegram && window.Telegram.WebApp;
    return tg && typeof tg.initData === "string" && tg.initData.length > 0 ? tg : null;
  }

  async function authenticateTelegramMiniApp(silent = true) {
    const tg = getTelegramWebApp();
    if (!tg) return false;
    try {
      const res = await request("/customer-auth/telegram-webapp", {
        method: "POST",
        skipAuth: true,
        body: { initData: tg.initData }
      });
      setCustomerToken(res.data.token);
      state.customer = res.data.customer;
      setStoredCustomer(res.data.customer);
      prefillCartCustomerFields();
      updateCustomerAuthUI();
      if (!silent) {
        closeCustomerAuthModal();
        toast(`Signed in as ${state.customer.name}`, "success");
      }
      return true;
    } catch (err) {
      if (!silent) toast(err.message || "Telegram Mini App login failed", "error");
      return false;
    }
  }

  async function initTelegramMiniApp() {
    const tg = getTelegramWebApp();
    if (!tg) return;
    state.isTelegramMiniApp = true;
    try {
      tg.ready();
      tg.expand();
      if (typeof tg.setHeaderColor === "function") tg.setHeaderColor("#ffffff");
      if (typeof tg.setBackgroundColor === "function") tg.setBackgroundColor("#f8fafc");
    } catch (_) {}

    // Support start_param deep links like ?startapp=table_T01
    const startParam = String(tg.initDataUnsafe?.start_param || "").trim();
    if (/^table_[a-zA-Z0-9_-]+$/i.test(startParam) && !state.selectedTable) {
      state.selectedTable = startParam.replace(/^table_/i, "").toUpperCase();
      state.orderType = "dine_in";
      showTableBanner(state.selectedTable);
    }

    // Auto-authenticate inside Telegram (also handles iOS WebView where localStorage can reset)
    await authenticateTelegramMiniApp(true);
  }

  async function loadCustomerSession() {
    if (!getCustomerToken()) { state.customer = null; updateCustomerAuthUI(); return; }
    try {
      const res = await request("/customer-auth/me", { useCustomerAuth: true });
      state.customer = res.data; setStoredCustomer(res.data); prefillCartCustomerFields();
    } catch (_e) { clearCustomerSession(); state.customer = null; }
    updateCustomerAuthUI();
  }

  function prefillCartCustomerFields() {
    const c = state.customer; if (!c) return;
    const setVal = (id, v) => { const el = document.getElementById(id); if (el && v != null) el.value = v; };
    setVal("cartCustName", c.name); setVal("cartCustPhone", c.phone);
    setVal("cartCustAddress", c.address); setVal("cartCustSangkat", c.sangkat); setVal("cartCustNotes", c.locationNotes);
    state.deliveryLat = c.latitude; state.deliveryLng = c.longitude;
    updateGpsIndicator();
  }

  function updateGpsIndicator() {
    const mapLink = document.getElementById("cartGpsMapLink"), gpsBtn = document.getElementById("cartUseGpsBtn");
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
    const lbl = document.getElementById("customerAccountBtnLabel"), mobLbl = document.getElementById("mobileCustomerAccountLabel"), botLbl = document.getElementById("bottomAccountLabel");
    if (state.customer) {
      const first = state.customer.name.split(" ")[0];
      if (lbl) lbl.textContent = first;
      if (mobLbl) mobLbl.textContent = `${state.customer.name} (${t("nav_my_account")})`;
      if (botLbl) botLbl.textContent = first;
    } else {
      if (lbl) lbl.textContent = t("nav_signin");
      if (mobLbl) mobLbl.textContent = t("btn_customer_signin");
      if (botLbl) botLbl.textContent = t("nav_signin");
    }

    const banner = document.getElementById("takeawayAuthBanner");
    if (banner) {
      if (state.orderType === "takeaway") {
        banner.classList.remove("hidden");
        if (state.customer) {
          banner.className = "mb-6 rounded-2xl p-4 border border-emerald-200 bg-emerald-50/80 flex flex-wrap items-center justify-between gap-3";
          const modeIcon = state.fulfillmentType === "delivery" ? "bike" : "shopping-bag";
          const modeText = state.fulfillmentType === "delivery" ? t("fulfill_delivery") : t("fulfill_pickup");
          banner.innerHTML = `
            <div class="text-xs text-emerald-950 space-y-1">
              <div class="font-extrabold inline-flex items-center gap-1.5"><i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-600"></i><span>${escapeHtml(state.customer.name)} ${state.customer.phone ? "(" + escapeHtml(state.customer.phone) + ")" : ""}</span><span class="text-slate-400">|</span><i data-lucide="${modeIcon}" class="w-3.5 h-3.5 text-emerald-700"></i><span>${escapeHtml(modeText)}</span></div>
              <div class="text-emerald-800 inline-flex items-center gap-1.5"><i data-lucide="map-pin" class="w-3.5 h-3.5"></i><span>${escapeHtml(state.customer.address || state.customer.sangkat || "Add location in cart")}</span></div>
            </div>
            <button type="button" id="bannerMyOrdersBtn" class="px-3.5 py-2 rounded-xl bg-white border border-emerald-200 text-emerald-800 text-xs font-extrabold hover:bg-emerald-100 inline-flex items-center gap-1.5"><i data-lucide="clipboard-list" class="w-3.5 h-3.5"></i><span>${escapeHtml(t("nav_my_account"))}</span></button>`;
          document.getElementById("bannerMyOrdersBtn")?.addEventListener("click", openCustomerProfile);
        } else {
          banner.className = "mb-6 rounded-2xl p-4 border border-amber-300 bg-amber-50 flex flex-wrap items-center justify-between gap-3";
          banner.innerHTML = `<div class="text-xs font-extrabold text-amber-950 inline-flex items-center gap-2"><i data-lucide="lock" class="w-4 h-4 text-amber-700"></i><span>${escapeHtml(t("login_required_takeaway"))}</span></div><button type="button" id="bannerSignInBtn" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5"><i data-lucide="log-in" class="w-3.5 h-3.5"></i><span>${escapeHtml(t("btn_customer_signin"))}</span></button>`;
          document.getElementById("bannerSignInBtn")?.addEventListener("click", () => openCustomerAuthModal("login"));
        }
      } else banner.classList.add("hidden");
    }

    const dineFields = document.getElementById("cartDineInFields"), takeSec = document.getElementById("cartTakeawaySection");
    const loginPrompt = document.getElementById("cartTakeawayLoginPrompt"), takeFields = document.getElementById("cartTakeawayFields");
    const delivBox = document.getElementById("cartDeliveryLocationBox"), submitBtn = document.getElementById("submitOrderBtn");

    if (state.orderType === "dine_in") {
      dineFields?.classList.remove("hidden"); takeSec?.classList.add("hidden");
      if (submitBtn) submitBtn.textContent = t("cart_submit");
    } else {
      dineFields?.classList.add("hidden"); takeSec?.classList.remove("hidden");
      if (state.customer) {
        loginPrompt?.classList.add("hidden"); takeFields?.classList.remove("hidden");
        delivBox?.classList.toggle("hidden", state.fulfillmentType !== "delivery");
        if (submitBtn) submitBtn.textContent = t("cart_submit");
      } else {
        loginPrompt?.classList.remove("hidden"); takeFields?.classList.add("hidden");
        if (submitBtn) submitBtn.textContent = t("cart_login_to_order");
      }
    }
    updateCartContextLabel();
    refreshIcons();
  }

  function openCustomerAuthModal(tab = "login") {
    switchCustAuthTab(tab); initGoogleButtonIfReady();
    document.getElementById("otpNotConfiguredBanner")?.classList.toggle("hidden", state.authConfig.smsOtpEnabled);
    const m = document.getElementById("customerAuthModal"); m.classList.remove("hidden"); m.classList.add("flex");
    refreshIcons();
  }
  function closeCustomerAuthModal() { const m = document.getElementById("customerAuthModal"); m.classList.add("hidden"); m.classList.remove("flex"); }
  function switchCustAuthTab(tab) {
    document.getElementById("custLoginForm").classList.toggle("hidden", tab !== "login");
    document.getElementById("custOtpBox").classList.toggle("hidden", tab !== "otp");
    document.getElementById("custRegisterForm").classList.toggle("hidden", tab !== "register");
    document.getElementById("custAuthModalTitle").textContent = t(tab === "login" ? "cauth_title_login" : tab === "otp" ? "cauth_title_otp" : "cauth_title_register");
    ["Login", "Otp", "Register"].forEach((name) => {
      const btn = document.getElementById(`custTab${name}`);
      btn.className = name.toLowerCase() === tab ? "py-2 rounded-lg bg-white text-slate-900 shadow-sm" : "py-2 rounded-lg text-slate-500";
    });
  }

  let profileMap = null;
  let profileMarker = null;
  let profileListenersBound = false;
  let contactMap = null;
  let contactMarker = null;

  function renderContactMap() {
    const r = state.restaurant;
    const card = document.getElementById("contactMapCard");
    const canvas = document.getElementById("contactMapCanvas");
    const link = document.getElementById("contactDirectionsLink");
    if (!r || !card || !canvas) return;

    const lat = r.latitude !== null && r.latitude !== undefined && r.latitude !== "" ? Number(r.latitude) : null;
    const lng = r.longitude !== null && r.longitude !== undefined && r.longitude !== "" ? Number(r.longitude) : null;
    const hasCoords = Number.isFinite(lat) && Number.isFinite(lng);
    const customUrl = String(r.google_maps_url || "").trim();

    if (!hasCoords && !customUrl) {
      card.classList.add("hidden");
      return;
    }

    card.classList.remove("hidden");
    if (link) {
      link.href = customUrl || `https://www.google.com/maps?q=${lat},${lng}`;
    }

    if (hasCoords && window.L) {
      canvas.classList.remove("hidden");
      if (!contactMap) {
        contactMap = window.L.map(canvas).setView([lat, lng], 15);
        window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: "&copy; OpenStreetMap"
        }).addTo(contactMap);
        contactMarker = window.L.marker([lat, lng]).addTo(contactMap).bindPopup(escapeHtml(r.name || "Restaurant"));
      } else {
        contactMarker.setLatLng([lat, lng]);
        contactMap.setView([lat, lng], 15);
      }
      setTimeout(() => contactMap && contactMap.invalidateSize(), 150);
    } else {
      canvas.classList.add("hidden");
    }
    refreshIcons();
  }

  function syncProfileCoords(lat, lng, panMap = true) {
    const latEl = document.getElementById("profCustLat");
    const lngEl = document.getElementById("profCustLng");
    const gLink = document.getElementById("profGoogleMapsLink");
    const nLat = Number(lat), nLng = Number(lng);
    if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) {
      if (gLink) gLink.classList.add("hidden");
      return;
    }
    if (latEl) latEl.value = nLat.toFixed(6);
    if (lngEl) lngEl.value = nLng.toFixed(6);
    if (gLink) {
      gLink.href = `https://www.google.com/maps?q=${nLat.toFixed(6)},${nLng.toFixed(6)}`;
      gLink.classList.remove("hidden");
    }
    if (profileMap && profileMarker) {
      profileMarker.setLatLng([nLat, nLng]);
      if (panMap) profileMap.setView([nLat, nLng], Math.max(profileMap.getZoom(), 15));
    }
  }

  function initCustomerProfileMap() {
    const el = document.getElementById("custProfileMapCanvas");
    if (!el || !window.L) return;
    const hasLat = state.customer?.latitude !== null && state.customer?.latitude !== undefined && state.customer?.latitude !== "";
    const hasLng = state.customer?.longitude !== null && state.customer?.longitude !== undefined && state.customer?.longitude !== "";
    const startLat = hasLat && Number.isFinite(Number(state.customer.latitude)) ? Number(state.customer.latitude) : 11.5564;
    const startLng = hasLng && Number.isFinite(Number(state.customer.longitude)) ? Number(state.customer.longitude) : 104.9282;

    if (!profileMap) {
      profileMap = window.L.map(el).setView([startLat, startLng], hasLat ? 15 : 13);
      window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap"
      }).addTo(profileMap);
      profileMarker = window.L.marker([startLat, startLng], { draggable: true }).addTo(profileMap);
      profileMarker.on("dragend", () => {
        const pos = profileMarker.getLatLng();
        syncProfileCoords(pos.lat, pos.lng, false);
      });
      profileMap.on("click", (ev) => syncProfileCoords(ev.latlng.lat, ev.latlng.lng, false));
    } else {
      profileMarker.setLatLng([startLat, startLng]);
      profileMap.setView([startLat, startLng], hasLat ? 15 : 13);
    }
    setTimeout(() => profileMap && profileMap.invalidateSize(), 150);
  }

  function switchProfileTab(tab) {
    const infoForm = document.getElementById("custProfileForm");
    const ordersBox = document.getElementById("custOrdersListBox");
    const tInfo = document.getElementById("custProfileTabInfo");
    const tOrders = document.getElementById("custProfileTabOrders");
    infoForm?.classList.toggle("hidden", tab !== "info");
    ordersBox?.classList.toggle("hidden", tab !== "orders");
    if (tInfo) tInfo.className = tab === "info" ? "py-2 rounded-xl bg-white text-slate-900 shadow-sm inline-flex items-center justify-center gap-1.5 transition" : "py-2 rounded-xl text-slate-500 hover:text-slate-900 inline-flex items-center justify-center gap-1.5 transition";
    if (tOrders) tOrders.className = tab === "orders" ? "py-2 rounded-xl bg-white text-slate-900 shadow-sm inline-flex items-center justify-center gap-1.5 transition" : "py-2 rounded-xl text-slate-500 hover:text-slate-900 inline-flex items-center justify-center gap-1.5 transition";
    if (tab === "info") setTimeout(() => initCustomerProfileMap(), 80);
  }

  function bindProfileFormOnce() {
    if (profileListenersBound) return;
    profileListenersBound = true;
    document.getElementById("custProfileTabInfo")?.addEventListener("click", () => switchProfileTab("info"));
    document.getElementById("custProfileTabOrders")?.addEventListener("click", () => switchProfileTab("orders"));
    document.getElementById("profUseGpsBtn")?.addEventListener("click", () => {
      requestGpsLocation((lat, lng) => { syncProfileCoords(lat, lng, true); toast("GPS pin updated", "success"); });
    });
    const onManualCoord = () => {
      const lat = Number(document.getElementById("profCustLat")?.value);
      const lng = Number(document.getElementById("profCustLng")?.value);
      if (Number.isFinite(lat) && Number.isFinite(lng)) syncProfileCoords(lat, lng, true);
    };
    document.getElementById("profCustLat")?.addEventListener("change", onManualCoord);
    document.getElementById("profCustLng")?.addEventListener("change", onManualCoord);
    document.getElementById("customerProfileModal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "customerProfileModal") {
        e.target.classList.add("hidden");
        e.target.classList.remove("flex");
      }
    });
    document.getElementById("custProfileForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      try {
        const res = await request("/customer-auth/profile", { method: "PATCH", useCustomerAuth: true, body });
        state.customer = res.data;
        setStoredCustomer(res.data);
        prefillCartCustomerFields();
        updateCustomerAuthUI();
        document.getElementById("custProfileNameHeader").textContent = `${state.customer.name}${state.customer.phone ? " • " + state.customer.phone : ""}`;
        document.getElementById("custProfileEmailHeader").textContent = `${state.customer.email || "Mobile Account"}${state.customer.address ? " • " + state.customer.address : ""}`;
        toast("Information & location saved", "success");
      } catch (err) { toast(err.message, "error"); }
    });
  }

  async function openCustomerProfile() {
    if (!state.customer) return openCustomerAuthModal("login");
    bindProfileFormOnce();
    const c = state.customer;
    const m = document.getElementById("customerProfileModal");
    document.getElementById("custProfileNameHeader").textContent = `${c.name}${c.phone ? " • " + c.phone : ""}`;
    document.getElementById("custProfileEmailHeader").textContent = `${c.email || "Mobile Account"}${c.address ? " • " + c.address : ""}`;
    document.getElementById("profCustName").value = c.name || "";
    document.getElementById("profCustPhone").value = c.phone || "";
    document.getElementById("profCustAddress").value = c.address || "";
    document.getElementById("profCustSangkat").value = c.sangkat || "";
    document.getElementById("profCustNotes").value = c.locationNotes || "";
    document.getElementById("profCustLat").value = c.latitude !== null && c.latitude !== undefined ? c.latitude : "";
    document.getElementById("profCustLng").value = c.longitude !== null && c.longitude !== undefined ? c.longitude : "";
    const gLink = document.getElementById("profGoogleMapsLink");
    if (c.latitude !== null && c.longitude !== null && c.latitude !== undefined && c.longitude !== undefined) {
      if (gLink) { gLink.href = `https://www.google.com/maps?q=${c.latitude},${c.longitude}`; gLink.classList.remove("hidden"); }
    } else if (gLink) {
      gLink.classList.add("hidden");
    }
    switchProfileTab("info");
    m.classList.remove("hidden"); m.classList.add("flex");
    refreshIcons();

    const listBox = document.getElementById("custOrdersListBox");
    listBox.innerHTML = `<div class="text-center py-8 text-xs text-slate-400 font-bold">Loading...</div>`;
    try {
      const orders = (await request("/customer-auth/orders", { useCustomerAuth: true })).data || [];
      if (!orders.length) { listBox.innerHTML = `<div class="text-center py-10 text-xs text-slate-500 font-semibold">No Takeaway or Delivery orders yet.</div>`; return; }
      listBox.innerHTML = orders.map((o) => `
        <div class="rounded-2xl border border-slate-200 p-4 bg-slate-50 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <div><div class="font-mono font-black text-sm text-slate-900">${escapeHtml(o.orderNumber)}</div><div class="text-[11px] font-bold text-slate-500">${escapeHtml(o.restaurantName)} • ${o.fulfillmentType === "delivery" ? escapeHtml(t("fulfill_delivery")) : escapeHtml(t("fulfill_pickup"))}</div></div>
            <span class="px-2.5 py-1 rounded-full text-[11px] font-black uppercase bg-emerald-100 text-emerald-800">${escapeHtml(statusLabel(o.status))}</span>
          </div>
          <div class="text-xs space-y-1 border-t border-slate-200 pt-2">${(o.items || []).map((i) => `<div class="flex justify-between"><span>${i.quantity}x ${escapeHtml(i.name)}</span><span class="font-bold">${money(i.lineTotal)}</span></div>`).join("")}</div>
          <div class="flex items-center justify-between pt-2 border-t border-slate-200"><span class="font-black text-sm text-orange-600">${money(o.totalAmount)}</span><button type="button" data-track-direct="${escapeHtml(o.orderNumber)}" class="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-extrabold">${escapeHtml(t("quick_track_order"))}</button></div>
        </div>`).join("");
      listBox.querySelectorAll("[data-track-direct]").forEach((b) => b.addEventListener("click", () => {
        m.classList.add("hidden"); m.classList.remove("flex"); openTracker(b.getAttribute("data-track-direct"));
      }));
    } catch (err) { listBox.innerHTML = `<div class="text-xs text-rose-600 font-bold">${escapeHtml(err.message)}</div>`; }
  }

  function requestGpsLocation(onSuccess) {
    if (!navigator.geolocation) return toast("Geolocation not supported", "warning");
    toast("Detecting GPS location...", "info");
    navigator.geolocation.getCurrentPosition(
      (pos) => { const lat = Number(pos.coords.latitude.toFixed(6)), lng = Number(pos.coords.longitude.toFixed(6)); onSuccess(lat, lng); toast(`GPS attached (${lat}, ${lng})`, "success"); },
      () => toast("Could not detect GPS. Please type your address manually.", "warning"),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  // ==================== RESTAURANT BUNDLE ====================
  async function loadRestaurantBundle() {
    if (!state.slug) return showUnavailable("Restaurant Not Specified", "Please use a valid restaurant link (/r/restaurant-name).");
    try {
      const baseParam = encodeURIComponent(getOrigin()), slugParam = encodeURIComponent(state.slug);
      const [restRes, menuRes, qrBatchRes] = await Promise.all([
        request(`/restaurants/public/${slugParam}`, { skipAuth: true }),
        request(`/menu?restaurant=${slugParam}`, { skipAuth: true }),
        request(`/qr/tables/batch?restaurant=${slugParam}&baseUrl=${baseParam}`, { skipAuth: true })
      ]);
      state.restaurant = restRes.data;
      state.menu = menuRes.data || [];
      state.tableQrBatch = qrBatchRes.data?.tables || [];
      state.tables = state.tableQrBatch;

      document.title = `${state.restaurant.name} — Online Menu & Ordering`;
      renderRestaurantDetails();
      renderAboutPage();
      renderTableControls();
      renderHomeFeatured();
      renderMenuGrid();
      renderPublicQrGrid();
    } catch (err) {
      showUnavailable("Restaurant Storefront Unavailable", err.message || "This restaurant is not active yet.");
    }
  }

  function showUnavailable(title, desc) {
    document.getElementById("restaurantAppShell").classList.add("hidden");
    document.getElementById("restaurantUnavailableScreen").classList.remove("hidden");
    document.getElementById("unavailTitle").textContent = title;
    document.getElementById("unavailDesc").textContent = desc;
    refreshIcons();
  }

  function renderRestaurantDetails() {
    const r = state.restaurant; if (!r) return;
    document.getElementById("navRestaurantBrand").textContent = r.name;
    document.getElementById("heroRestaurantName").textContent = r.name;
    document.getElementById("footerRestName").textContent = r.name;
    document.getElementById("heroTagline").textContent = r.tagline || r.description || "";
    document.getElementById("heroHours").textContent = r.opening_hours || "Daily 7:00 AM - 10:00 PM";
    if (r.about_hero_image) document.getElementById("homeHeroCoverImg").src = r.about_hero_image;
    document.getElementById("contactRestName").textContent = r.name;
    document.getElementById("contactAddress").textContent = r.address || "Phnom Penh, Cambodia";
    document.getElementById("contactPhone").textContent = r.phone || "-";
    document.getElementById("contactEmail").textContent = r.email || "-";
    document.getElementById("contactHours").textContent = r.opening_hours || "Daily 7:00 AM - 10:00 PM";
    document.getElementById("resInfoHours").textContent = r.opening_hours || "Daily 7:00 AM - 10:00 PM";
    document.getElementById("resInfoPhone").textContent = r.phone || "-";
    document.getElementById("resInfoAddress").textContent = r.address || "Phnom Penh, Cambodia";
    renderContactMap();
  }

  function renderAboutPage() {
    const r = state.restaurant; if (!r) return;
    const km = getLang() === "km";
    document.getElementById("aboutHeadline").textContent = (km && r.about_title_km) ? r.about_title_km : (r.about_title || `${t("about_prefix")} ${r.name}`);
    document.getElementById("aboutStoryBody").textContent = (km && r.about_story_km) ? r.about_story_km : (r.about_story || r.description || "");
    const mission = (km && r.about_mission_km) ? r.about_mission_km : (r.about_mission || "");
    const mBox = document.getElementById("aboutMissionBox");
    if (mission) { mBox.classList.remove("hidden"); document.getElementById("aboutMissionBody").textContent = mission; } else mBox.classList.add("hidden");
    document.getElementById("aboutHeroImg").src = r.about_hero_image || "https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=1000&q=80";

    const highlights = Array.isArray(r.about_highlights) ? r.about_highlights : [];
    document.getElementById("aboutHighlightsGrid").innerHTML = highlights.map((h) => `
      <div class="bg-white rounded-3xl p-6 border border-slate-200 space-y-2.5 shadow-sm">
        <div class="w-11 h-11 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center"><i data-lucide="${escapeHtml(h.icon || "award")}" class="w-5 h-5"></i></div>
        <h3 class="font-extrabold text-lg text-slate-900">${escapeHtml(km && h.titleKm ? h.titleKm : h.title)}</h3>
        <p class="text-sm text-slate-600 leading-relaxed">${escapeHtml(km && h.descKm ? h.descKm : h.desc)}</p>
      </div>`).join("");

    const gallery = Array.isArray(r.about_gallery) ? r.about_gallery.filter(Boolean) : [];
    const gSec = document.getElementById("aboutGallerySection");
    if (gallery.length > 0) {
      gSec.classList.remove("hidden");
      document.getElementById("aboutGalleryGrid").innerHTML = gallery.map((url) => `<div class="rounded-3xl overflow-hidden border border-slate-200 bg-slate-100 h-56 shadow-sm"><img src="${escapeHtml(url)}" alt="${escapeHtml(r.name)}" class="w-full h-full object-cover" /></div>`).join("");
    } else gSec.classList.add("hidden");
    refreshIcons();
  }

  function renderTableControls() {
    const sel = document.getElementById("customerTableSelect"); if (!sel) return;
    if (!state.tables.length) { sel.innerHTML = `<option value="">-</option>`; return; }
    if (!state.selectedTable || !state.tables.some((tb) => tb.tableNumber === state.selectedTable)) state.selectedTable = state.tables[0].tableNumber;
    sel.innerHTML = state.tables.map((tb) => `<option value="${escapeHtml(tb.tableNumber)}" ${tb.tableNumber === state.selectedTable ? "selected" : ""}>${escapeHtml(tb.tableNumber)} (${tb.seats})</option>`).join("");
    updateCartContextLabel();
  }

  function getItemCartQty(menuItemId) {
    return state.cart.reduce((sum, c) => sum + (c.menuItemId === menuItemId ? c.quantity : 0), 0);
  }

  function renderDishActionControls(item) {
    if (!item.isAvailable) {
      return `<button type="button" disabled class="px-3 py-2 rounded-xl bg-slate-200 text-slate-400 cursor-not-allowed text-xs font-extrabold shrink-0">${escapeHtml(t("sold_out"))}</button>`;
    }
    const qty = getItemCartQty(item.id);
    if (qty > 0) {
      return `
        <div class="inline-flex items-center gap-1 bg-orange-50 border border-orange-200 rounded-xl p-1 shrink-0">
          <button type="button" data-dec-item="${escapeHtml(item.id)}" aria-label="Remove one" class="w-8 h-8 rounded-lg bg-white text-orange-600 border border-orange-200 font-black text-base flex items-center justify-center active:scale-95 transition">-</button>
          <span class="min-w-[24px] text-center text-xs font-black text-slate-900">${qty}</span>
          <button type="button" data-add-item="${escapeHtml(item.id)}" aria-label="Add one" class="w-8 h-8 rounded-lg bg-orange-500 text-white font-black text-base flex items-center justify-center active:scale-95 transition">+</button>
        </div>`;
    }
    return `<button type="button" data-add-item="${escapeHtml(item.id)}" class="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white btn-3d text-xs font-extrabold inline-flex items-center gap-1 shrink-0 active:scale-95 transition"><i data-lucide="plus" class="w-3.5 h-3.5"></i><span>${escapeHtml(t("btn_add"))}</span></button>`;
  }

  function renderHomeFeatured() {
    const grid = document.getElementById("homeFeaturedGrid"); if (!grid) return;
    const featured = state.menu.filter((m) => m.isAvailable).slice(0, 4);
    grid.innerHTML = featured.length ? featured.map((item) => `
      <div class="kamong-card bg-white rounded-2xl sm:rounded-3xl border border-slate-200 overflow-hidden flex flex-row sm:flex-col shadow-sm">
        <div class="relative w-28 sm:w-full h-28 sm:h-44 shrink-0 bg-slate-100 overflow-hidden">
          <img src="${escapeHtml(item.imageUrl || "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=600&q=80")}" alt="${escapeHtml(dishName(item))}" loading="lazy" class="w-full h-full object-cover" />
          <span class="hidden sm:inline-block absolute top-3 left-3 px-2.5 py-1 rounded-full bg-white/95 text-[11px] font-extrabold text-orange-600 shadow-sm">${escapeHtml(t("cat_" + item.category, item.category))}</span>
        </div>
        <div class="p-3 sm:p-4 flex-1 min-w-0 flex flex-col justify-between gap-2">
          <div class="min-w-0">
            <h3 class="font-extrabold text-slate-900 text-sm line-clamp-1">${escapeHtml(dishName(item))}</h3>
            <p class="text-xs text-slate-500 mt-0.5 line-clamp-2">${escapeHtml(dishDesc(item))}</p>
          </div>
          <div class="flex items-center justify-between gap-2 pt-1.5 sm:pt-2 border-t border-slate-100">
            <span class="font-black text-base text-orange-600">${money(item.price)}</span>
            ${renderDishActionControls(item)}
          </div>
        </div>
      </div>`).join("") : `<div class="col-span-full text-center py-8 text-slate-500 text-sm font-semibold">Menu items coming soon.</div>`;
    refreshIcons();
  }

  function renderMenuGrid() {
    const grid = document.getElementById("menuItemsGrid"); if (!grid || !state.restaurant) return;
    const q = state.search.trim().toLowerCase();
    const filtered = state.menu.filter((m) => (state.category === "all" || m.category === state.category) && (!q || m.name.toLowerCase().includes(q) || (m.nameKm || "").toLowerCase().includes(q) || (m.description || "").toLowerCase().includes(q)));
    if (!filtered.length) { grid.innerHTML = `<div class="col-span-full bg-white rounded-3xl border border-slate-200 p-10 text-center text-slate-500 font-semibold">No dishes found.</div>`; return; }
    grid.innerHTML = filtered.map((item) => `
      <div class="kamong-card bg-white rounded-2xl sm:rounded-3xl border border-slate-200 ${item.isAvailable ? "" : "opacity-75"} overflow-hidden flex flex-row sm:flex-col shadow-sm">
        <div class="relative w-28 sm:w-full min-h-[116px] sm:h-48 shrink-0 bg-slate-100 overflow-hidden">
          <img src="${escapeHtml(item.imageUrl || "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=600&q=80")}" alt="${escapeHtml(dishName(item))}" loading="lazy" class="w-full h-full object-cover" />
          <span class="hidden sm:inline-block absolute top-3 left-3 px-2.5 py-1 rounded-full bg-white/95 text-[11px] font-extrabold text-slate-800 shadow-sm">${escapeHtml(t("cat_" + item.category, item.category))}</span>
          ${!item.isAvailable ? `<div class="absolute inset-0 bg-slate-950/60 flex items-center justify-center"><span class="px-2.5 py-1 rounded-full bg-rose-600 text-white text-[10px] sm:text-xs font-black">${escapeHtml(t("sold_out"))}</span></div>` : ""}
        </div>
        <div class="p-3 sm:p-5 flex-1 min-w-0 flex flex-col justify-between gap-2.5 sm:gap-4">
          <div class="min-w-0">
            <div class="flex items-start justify-between gap-2">
              <h3 class="font-extrabold text-slate-900 text-sm sm:text-base leading-snug line-clamp-2">${escapeHtml(dishName(item))}</h3>
              <span class="hidden sm:inline font-black text-lg text-orange-600 shrink-0">${money(item.price)}</span>
            </div>
            <p class="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">${escapeHtml(dishDesc(item))}</p>
          </div>
          <div class="flex items-center justify-between sm:justify-start gap-2 pt-2 sm:pt-3 border-t border-slate-100">
            <span class="sm:hidden font-black text-base text-orange-600">${money(item.price)}</span>
            <input type="text" data-note-for="${escapeHtml(item.id)}" placeholder="${escapeHtml(t("note_placeholder"))}" class="hidden sm:block flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs focus:outline-none focus:border-orange-400" ${!item.isAvailable ? "disabled" : ""} />
            ${renderDishActionControls(item)}
          </div>
        </div>
      </div>`).join("");
    refreshIcons();
  }

  function renderPublicQrGrid() {
    const grid = document.getElementById("publicTableQrGrid"); if (!grid || !state.restaurant) return;
    const baseParam = encodeURIComponent(getOrigin()), slugParam = encodeURIComponent(state.slug);
    grid.innerHTML = state.tableQrBatch.map((tb) => `
      <div class="kamong-card bg-white rounded-3xl border border-slate-200 p-5 text-center space-y-3">
        <div class="flex items-center justify-between text-xs font-bold"><span class="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">${tb.seats} Seats</span><span class="px-2.5 py-1 rounded-full ${tb.status === "available" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"}">${escapeHtml(statusLabel(tb.status))}</span></div>
        <div class="w-40 h-40 mx-auto rounded-2xl bg-white border-2 border-slate-100 p-2 shadow-inner flex items-center justify-center"><img src="${tb.qrDataUrl}" alt="Table ${escapeHtml(tb.tableNumber)}" class="w-full h-full object-contain rounded-lg" /></div>
        <div><div class="text-lg font-black text-slate-900">Table ${escapeHtml(tb.tableNumber)}</div><div class="text-[10px] font-mono text-slate-400 truncate">${escapeHtml(tb.url)}</div></div>
        <div class="flex gap-2">
          <button data-scan-table="${escapeHtml(tb.tableNumber)}" class="flex-1 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1 transition"><span>${escapeHtml(t("btn_open_menu"))}</span><i data-lucide="arrow-right" class="w-3.5 h-3.5"></i></button>
          <a href="/api/v1/qr/table?restaurant=${slugParam}&table=${encodeURIComponent(tb.tableNumber)}&baseUrl=${baseParam}&download=true" class="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold inline-flex items-center"><i data-lucide="download" class="w-3.5 h-3.5"></i></a>
        </div>
      </div>`).join("");
    refreshIcons();
  }

  // ==================== CART & ORDER ====================
  function updateCartContextLabel() {
    const lbl = document.getElementById("cartContextLabel"); if (!lbl) return;
    lbl.textContent = state.orderType === "dine_in" ? `${t("mode_dinein")} • Table ${state.selectedTable || "-"}` : (state.fulfillmentType === "delivery" ? t("fulfill_delivery") : t("fulfill_pickup"));
  }
  function addToCart(id, note = "") {
    const item = state.menu.find((m) => m.id === id); if (!item || !item.isAvailable) return;
    const ex = state.cart.find((c) => c.menuItemId === id && c.notes === note);
    if (ex) ex.quantity += 1; else state.cart.push({ menuItemId: item.id, name: item.name, nameKm: item.nameKm, price: item.price, quantity: 1, notes: note });
    renderCart(); toast(`+ ${dishName(item)}`, "success");
  }
  function removeOneFromCart(id) {
    const idx = state.cart.findIndex((c) => c.menuItemId === id);
    if (idx === -1) return;
    state.cart[idx].quantity -= 1;
    if (state.cart[idx].quantity <= 0) state.cart.splice(idx, 1);
    renderCart();
  }

  function renderCart() {
    const totalQty = state.cart.reduce((a, i) => a + i.quantity, 0);
    const totalPrice = state.cart.reduce((a, i) => a + i.price * i.quantity, 0);
    document.getElementById("cartCountBadge").textContent = String(totalQty);
    document.getElementById("cartTotalAmount").textContent = money(totalPrice);

    // Sync mobile floating "View Cart" bar
    const floatBar = document.getElementById("mobileFloatingCartBar");
    const floatCnt = document.getElementById("mobileFloatCartCount");
    const floatTot = document.getElementById("mobileFloatCartTotal");
    if (floatBar) floatBar.classList.toggle("hidden", totalQty === 0);
    if (floatCnt) floatCnt.textContent = String(totalQty);
    if (floatTot) floatTot.textContent = money(totalPrice);

    // Refresh inline quantity steppers on Menu & Home cards
    if (state.restaurant && state.menu.length) {
      renderHomeFeatured();
      renderMenuGrid();
    }

    updateCustomerAuthUI();
    const list = document.getElementById("cartItemsList");
    if (!state.cart.length) { list.innerHTML = `<div class="text-center py-14 text-slate-400 text-sm font-semibold">${escapeHtml(t("cart_empty"))}</div>`; return; }
    list.innerHTML = state.cart.map((item, idx) => `
      <div class="bg-slate-50 rounded-2xl p-3.5 border border-slate-200 space-y-2.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0"><div class="font-extrabold text-sm text-slate-900">${escapeHtml(dishName(item))}</div><div class="text-xs font-bold text-orange-600">${money(item.price)}</div></div>
          <div class="flex items-center gap-1.5 shrink-0"><button type="button" data-cart-dec="${idx}" class="w-9 h-9 rounded-xl bg-white border border-slate-200 font-black text-base active:scale-95">-</button><span class="w-6 text-center text-xs font-extrabold">${item.quantity}</span><button type="button" data-cart-inc="${idx}" class="w-9 h-9 rounded-xl bg-white border border-slate-200 font-black text-base active:scale-95">+</button></div>
        </div>
        <input type="text" data-cart-note="${idx}" value="${escapeHtml(item.notes)}" placeholder="${escapeHtml(t("note_placeholder"))}" class="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs" />
      </div>`).join("");
  }

  async function submitOrder() {
    if (!state.cart.length) return toast(t("cart_empty"), "warning");
    if (state.orderType === "takeaway" && !state.customer) return openCustomerAuthModal("login");
    if (state.orderType === "dine_in" && !state.selectedTable) return toast("Select a table", "warning");

    const body = { orderType: state.orderType, fulfillmentType: state.orderType === "dine_in" ? "dine_in" : state.fulfillmentType, items: state.cart.map((c) => ({ menuItemId: c.menuItemId, quantity: c.quantity, notes: c.notes })) };
    if (state.orderType === "dine_in") {
      body.tableNumber = state.selectedTable;
      body.customerName = document.getElementById("cartDineInName").value.trim();
      body.customerPhone = document.getElementById("cartDineInPhone").value.trim();
    } else {
      const name = document.getElementById("cartCustName").value.trim(), phone = document.getElementById("cartCustPhone").value.trim();
      const address = document.getElementById("cartCustAddress").value.trim(), sangkat = document.getElementById("cartCustSangkat").value.trim(), notes = document.getElementById("cartCustNotes").value.trim();
      if (!name || !phone) return toast("Full name and phone are required", "warning");
      if (state.fulfillmentType === "delivery" && !address && !sangkat) return toast("Delivery address or Sangkat is required", "warning");
      Object.assign(body, { customerName: name, customerPhone: phone, deliveryAddress: address, deliverySangkat: sangkat, deliveryNotes: notes, deliveryLat: state.deliveryLat, deliveryLng: state.deliveryLng });
    }

    const btn = document.getElementById("submitOrderBtn"); btn.disabled = true;
    try {
      const res = await request(`/orders?restaurant=${encodeURIComponent(state.slug)}`, { method: "POST", skipAuth: state.orderType === "dine_in", useCustomerAuth: state.orderType === "takeaway", body });
      state.cart = [];
      if (state.orderType === "takeaway") await loadCustomerSession();
      renderCart(); document.getElementById("cartDrawerBackdrop").classList.add("hidden");
      toast(`Order ${res.data.orderNumber} sent to kitchen`, "success");
      openTracker(res.data.orderNumber);
    } catch (err) {
      if (err.code === "CUSTOMER_AUTH_REQUIRED") openCustomerAuthModal("login");
      toast(err.message, "error");
    } finally { btn.disabled = false; updateCustomerAuthUI(); }
  }

  // ==================== TRACKER & SCANNER ====================
  function openTracker(orderNumber = "") {
    const m = document.getElementById("trackerModal"); m.classList.remove("hidden"); m.classList.add("flex");
    if (orderNumber) { document.getElementById("trackerOrderInput").value = orderNumber; fetchTrackedOrder(orderNumber); }
  }
  function closeTracker() {
    const m = document.getElementById("trackerModal"); m.classList.add("hidden"); m.classList.remove("flex");
    if (state.trackerInterval) { clearInterval(state.trackerInterval); state.trackerInterval = null; }
  }
  async function fetchTrackedOrder(orderNumber) {
    const box = document.getElementById("trackerResultBox"); if (!orderNumber) return;
    state.trackerOrderNumber = orderNumber.trim(); let cachedQr = "";
    const load = async () => {
      try {
        const reqs = [request(`/orders/track/${encodeURIComponent(state.trackerOrderNumber)}`, { skipAuth: true })];
        if (!cachedQr) reqs.push(request(`/qr/order/${encodeURIComponent(state.trackerOrderNumber)}?baseUrl=${encodeURIComponent(getOrigin())}`, { skipAuth: true }).catch(() => null));
        const [orderRes, qrRes] = await Promise.all(reqs);
        if (qrRes?.data?.qrDataUrl) cachedQr = qrRes.data.qrDataUrl;
        const o = orderRes.data, steps = ["pending", "cooking", "ready", "served", "paid"], cur = steps.indexOf(o.status);
        box.innerHTML = `
          <div class="space-y-4">
            <div class="flex items-center justify-between gap-3">
              <div><div class="font-mono font-black text-base text-slate-900">${escapeHtml(o.orderNumber)}</div><div class="text-xs text-slate-500">${escapeHtml(o.restaurantName)} • ${o.orderType === "dine_in" ? `Table ${escapeHtml(o.tableNumber)}` : (o.fulfillmentType === "delivery" ? escapeHtml(t("fulfill_delivery")) : escapeHtml(t("fulfill_pickup")))}</div></div>
              <span class="px-3 py-1 rounded-full text-xs font-black ${o.status === "cancelled" ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-700"}">${escapeHtml(statusLabel(o.status))}</span>
            </div>
            ${o.status === "cancelled" ? "" : `<div class="grid grid-cols-5 gap-1.5 text-center">${steps.map((st, idx) => `<div class="p-2 rounded-xl text-[10px] font-extrabold ${idx <= cur ? "bg-orange-500 text-white" : "bg-white border border-slate-200 text-slate-400"}">${escapeHtml(statusLabel(st))}</div>`).join("")}</div>`}
            <div class="bg-white rounded-xl border border-slate-200 p-3 space-y-1.5">${(o.items || []).map((it) => `<div class="flex justify-between text-xs"><span><strong>${it.quantity}x</strong> ${escapeHtml(it.name)}</span><span class="font-bold">${money(it.lineTotal)}</span></div>`).join("")}<div class="border-t border-slate-100 pt-2 flex justify-between font-extrabold text-sm"><span>${escapeHtml(t("cart_total"))}</span><span class="text-orange-600">${money(o.totalAmount)}</span></div></div>
            ${cachedQr ? `<div class="bg-white rounded-2xl border border-slate-200 p-3 flex items-center gap-3"><img src="${cachedQr}" class="w-20 h-20 rounded-xl border border-slate-100 shrink-0" /><div class="text-xs"><div class="font-extrabold text-slate-900">${escapeHtml(t("quick_track_order"))}</div><div class="text-slate-500 font-mono">${escapeHtml(o.orderNumber)}</div></div></div>` : ""}
          </div>`;
      } catch (err) { box.innerHTML = `<div class="text-rose-600 font-bold text-xs">${escapeHtml(err.message)}</div>`; }
    };
    await load();
    if (state.trackerInterval) clearInterval(state.trackerInterval);
    state.trackerInterval = setInterval(load, 6000);
  }

  async function openQrScanner() {
    const m = document.getElementById("qrScannerModal"), statusEl = document.getElementById("qrScannerStatus");
    m.classList.remove("hidden"); m.classList.add("flex");
    const isSecure = window.isSecureContext || ["localhost", "127.0.0.1"].includes(window.location.hostname);
    if (!isSecure) { statusEl.innerHTML = `<div><strong>HTTPS Required:</strong> Use your native phone camera to scan any Table QR on HTTP, or open this site via HTTPS.</div>`; return; }
    if (typeof window.Html5Qrcode === "undefined") { statusEl.textContent = "QR scanner library unavailable."; return; }
    try {
      state.html5Scanner = new window.Html5Qrcode("qrScannerReader");
      await state.html5Scanner.start({ facingMode: "environment" }, { fps: 10, qrbox: { width: 220, height: 220 } }, async (text) => { await closeQrScanner(); window.location.href = text; }, () => {});
      statusEl.textContent = "Camera live — point at any Table QR code.";
    } catch (err) { statusEl.textContent = `Camera error: ${err?.message || err}`; }
  }
  async function closeQrScanner() {
    const m = document.getElementById("qrScannerModal"); m.classList.add("hidden"); m.classList.remove("flex");
    if (state.html5Scanner) { try { await state.html5Scanner.stop(); state.html5Scanner.clear(); } catch (_e) {} state.html5Scanner = null; }
  }

  function setOrderModeUI(mode) {
    state.orderType = mode;
    const dBtn = document.getElementById("modeDineInBtn"), tBtn = document.getElementById("modeTakeawayBtn");
    const tblWrap = document.getElementById("tableSelectWrap"), fWrap = document.getElementById("takeawayFulfillmentWrap");
    if (mode === "dine_in") {
      dBtn.className = "px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-orange-500 text-white transition";
      tBtn.className = "px-3.5 py-1.5 rounded-lg text-xs font-extrabold text-slate-600 transition";
      tblWrap.classList.remove("hidden"); fWrap.classList.add("hidden");
    } else {
      tBtn.className = "px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-emerald-600 text-white transition";
      dBtn.className = "px-3.5 py-1.5 rounded-lg text-xs font-extrabold text-slate-600 transition";
      tblWrap.classList.add("hidden"); fWrap.classList.remove("hidden");
      if (!state.customer) openCustomerAuthModal("login");
    }
    setFulfillmentUI(state.fulfillmentType); updateCustomerAuthUI();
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

  function showTableBanner(tb) {
    const b = document.getElementById("tableDetectedBanner");
    document.getElementById("tableDetectedText").textContent = `Table ${tb} QR connected`;
    b.classList.remove("hidden");
  }

  function bindEvents() {
    document.addEventListener("click", (e) => {
      const navBtn = e.target.closest("[data-nav]"); if (navBtn) { e.preventDefault(); showView(navBtn.getAttribute("data-nav")); return; }
      if (e.target.closest("[data-open-scanner]")) return openQrScanner();
      if (e.target.closest("[data-open-tracker]")) return openTracker();
      const addBtn = e.target.closest("[data-add-item]"); if (addBtn) { const id = addBtn.getAttribute("data-add-item"), ni = document.querySelector(`[data-note-for="${id}"]`); addToCart(id, ni ? ni.value.trim() : ""); if (ni) ni.value = ""; return; }
      const decItemBtn = e.target.closest("[data-dec-item]"); if (decItemBtn) { removeOneFromCart(decItemBtn.getAttribute("data-dec-item")); return; }
      const scanBtn = e.target.closest("[data-scan-table]"); if (scanBtn) { const tb = scanBtn.getAttribute("data-scan-table"); state.orderType = "dine_in"; state.selectedTable = tb; setOrderModeUI("dine_in"); renderTableControls(); showTableBanner(tb); showView("menu"); toast(`Table ${tb}`, "success"); return; }
      const decBtn = e.target.closest("[data-cart-dec]"); if (decBtn) { const i = Number(decBtn.getAttribute("data-cart-dec")); state.cart[i].quantity -= 1; if (state.cart[i].quantity <= 0) state.cart.splice(i, 1); return renderCart(); }
      const incBtn = e.target.closest("[data-cart-inc]"); if (incBtn) { state.cart[Number(incBtn.getAttribute("data-cart-inc"))].quantity += 1; return renderCart(); }
    });
    document.addEventListener("input", (e) => { const n = e.target.closest("[data-cart-note]"); if (n && state.cart[Number(n.getAttribute("data-cart-note"))]) state.cart[Number(n.getAttribute("data-cart-note"))].notes = n.value; });
    document.getElementById("servicesDropdownBtn")?.addEventListener("click", (e) => { e.stopPropagation(); document.getElementById("servicesDropdown").classList.toggle("open"); });
    document.getElementById("mobileMenuToggle")?.addEventListener("click", () => document.getElementById("mobileNavPanel").classList.toggle("hidden"));
    document.getElementById("modeDineInBtn")?.addEventListener("click", () => setOrderModeUI("dine_in"));
    document.getElementById("modeTakeawayBtn")?.addEventListener("click", () => setOrderModeUI("takeaway"));
    document.getElementById("fulfillPickupBtn")?.addEventListener("click", () => setFulfillmentUI("pickup"));
    document.getElementById("fulfillDeliveryBtn")?.addEventListener("click", () => setFulfillmentUI("delivery"));
    document.getElementById("cartPickupToggle")?.addEventListener("click", () => setFulfillmentUI("pickup"));
    document.getElementById("cartDeliveryToggle")?.addEventListener("click", () => setFulfillmentUI("delivery"));
    document.getElementById("startTakeawayBtn")?.addEventListener("click", () => { showView("menu"); setOrderModeUI("takeaway"); });
    document.getElementById("customerTableSelect")?.addEventListener("change", (e) => { state.selectedTable = e.target.value; updateCartContextLabel(); });

    document.getElementById("customerAccountBtn")?.addEventListener("click", () => (state.customer ? openCustomerProfile() : openCustomerAuthModal("login")));
    document.getElementById("mobileCustomerAccountBtn")?.addEventListener("click", () => { document.getElementById("mobileNavPanel").classList.add("hidden"); state.customer ? openCustomerProfile() : openCustomerAuthModal("login"); });
    document.getElementById("bottomAccountBtn")?.addEventListener("click", () => (state.customer ? openCustomerProfile() : openCustomerAuthModal("login")));
    document.getElementById("mobileFloatingCartBtn")?.addEventListener("click", () => { renderCart(); document.getElementById("cartDrawerBackdrop").classList.remove("hidden"); });
    document.getElementById("cartOpenCustomerAuthBtn")?.addEventListener("click", () => openCustomerAuthModal("login"));
    document.getElementById("closeCustAuthBtn")?.addEventListener("click", closeCustomerAuthModal);
    document.getElementById("customerAuthModal")?.addEventListener("click", (e) => { if (e.target && e.target.id === "customerAuthModal") closeCustomerAuthModal(); });
    document.getElementById("custTabLogin")?.addEventListener("click", () => switchCustAuthTab("login"));
    document.getElementById("custTabOtp")?.addEventListener("click", () => switchCustAuthTab("otp"));
    document.getElementById("custTabRegister")?.addEventListener("click", () => switchCustAuthTab("register"));
    document.getElementById("closeCustProfileBtn")?.addEventListener("click", () => { const m = document.getElementById("customerProfileModal"); m.classList.add("hidden"); m.classList.remove("flex"); });
    document.getElementById("custLogoutBtn")?.addEventListener("click", () => { clearCustomerSession(); state.customer = null; const m = document.getElementById("customerProfileModal"); m.classList.add("hidden"); m.classList.remove("flex"); updateCustomerAuthUI(); toast("Signed out", "info"); });

    document.getElementById("custLoginForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try { const res = await request("/customer-auth/login", { method: "POST", skipAuth: true, body: Object.fromEntries(new FormData(e.target).entries()) }); setCustomerToken(res.data.token); state.customer = res.data.customer; setStoredCustomer(res.data.customer); prefillCartCustomerFields(); updateCustomerAuthUI(); closeCustomerAuthModal(); toast(`Welcome, ${state.customer.name}`, "success"); } catch (err) { toast(err.message, "error"); }
    });
    document.getElementById("custOtpRequestForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button[type="submit"]');
      const rawPhone = document.getElementById("otpPhoneInput").value.trim();
      if (!rawPhone) return toast("Enter your mobile phone number", "warning");
      if (btn) btn.disabled = true;
      try {
        const res = await request("/customer-auth/otp/request", { method: "POST", skipAuth: true, body: { phone: rawPhone } });
        const data = res.data || {};
        const linkBox = document.getElementById("telegramBotLinkBox");
        const linkBtn = document.getElementById("telegramBotDeepLinkBtn");
        if (data.needsTelegramLink && data.botLink && linkBox && linkBtn) {
          linkBtn.href = data.botLink;
          linkBox.classList.remove("hidden");
        } else if (linkBox) {
          linkBox.classList.add("hidden");
        }
        document.getElementById("custOtpVerifyForm")?.classList.remove("hidden");
        toast(res.message || "Verification code sent to Telegram", "success");
        refreshIcons();
      } catch (err) {
        toast(err.message, "error");
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    document.getElementById("custOtpVerifyForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target).entries());
      fd.phone = document.getElementById("otpPhoneInput").value.trim();
      try {
        const res = await request("/customer-auth/otp/verify", { method: "POST", skipAuth: true, body: fd });
        setCustomerToken(res.data.token);
        state.customer = res.data.customer;
        setStoredCustomer(res.data.customer);
        prefillCartCustomerFields();
        updateCustomerAuthUI();
        closeCustomerAuthModal();
        toast(`Welcome, ${state.customer.name}`, "success");
      } catch (err) {
        toast(err.message, "error");
      }
    });
    document.getElementById("regUseGpsBtn")?.addEventListener("click", () => requestGpsLocation((lat, lng) => { document.getElementById("regLatInput").value = lat; document.getElementById("regLngInput").value = lng; }));
    document.getElementById("custRegisterForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try { const res = await request("/customer-auth/register", { method: "POST", skipAuth: true, body: Object.fromEntries(new FormData(e.target).entries()) }); setCustomerToken(res.data.token); state.customer = res.data.customer; setStoredCustomer(res.data.customer); prefillCartCustomerFields(); updateCustomerAuthUI(); closeCustomerAuthModal(); toast("Account registered", "success"); } catch (err) { toast(err.message, "error"); }
    });
    document.getElementById("cartUseGpsBtn")?.addEventListener("click", () => requestGpsLocation((lat, lng) => { state.deliveryLat = lat; state.deliveryLng = lng; updateGpsIndicator(); }));

    document.querySelectorAll(".cat-pill").forEach((pill) => pill.addEventListener("click", () => {
      state.category = pill.getAttribute("data-cat");
      document.querySelectorAll(".cat-pill").forEach((p) => { p.className = `cat-pill shrink-0 whitespace-nowrap px-4 py-2.5 sm:py-2 rounded-full text-xs font-extrabold transition ${p === pill ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-700 hover:border-orange-300"}`; });
      renderMenuGrid();
    }));
    document.getElementById("menuSearchInput")?.addEventListener("input", (e) => { state.search = e.target.value; renderMenuGrid(); });
    document.getElementById("openCartBtn")?.addEventListener("click", () => { renderCart(); document.getElementById("cartDrawerBackdrop").classList.remove("hidden"); });
    document.getElementById("closeCartBtn")?.addEventListener("click", () => document.getElementById("cartDrawerBackdrop").classList.add("hidden"));
    document.getElementById("cartDrawerBackdrop")?.addEventListener("click", (e) => { if (e.target && e.target.id === "cartDrawerBackdrop") e.target.classList.add("hidden"); });
    document.getElementById("trackerModal")?.addEventListener("click", (e) => { if (e.target && e.target.id === "trackerModal") closeTracker(); });
    document.getElementById("qrScannerModal")?.addEventListener("click", (e) => { if (e.target && e.target.id === "qrScannerModal") closeQrScanner(); });
    document.getElementById("submitOrderBtn")?.addEventListener("click", submitOrder);
    document.getElementById("closeTrackerBtn")?.addEventListener("click", closeTracker);
    document.getElementById("trackerSearchBtn")?.addEventListener("click", () => fetchTrackedOrder(document.getElementById("trackerOrderInput").value));
    document.getElementById("closeQrScannerBtn")?.addEventListener("click", closeQrScanner);
    document.getElementById("reservationForm")?.addEventListener("submit", async (e) => { e.preventDefault(); try { const res = await request(`/reservations?restaurant=${encodeURIComponent(state.slug)}`, { method: "POST", skipAuth: true, body: Object.fromEntries(new FormData(e.target).entries()) }); toast(res.message || "Submitted", "success"); e.target.reset(); } catch (err) { toast(err.message, "error"); } });
    document.getElementById("contactForm")?.addEventListener("submit", async (e) => { e.preventDefault(); try { const res = await request(`/contact?restaurant=${encodeURIComponent(state.slug)}`, { method: "POST", skipAuth: true, body: Object.fromEntries(new FormData(e.target).entries()) }); toast(res.message || "Sent", "success"); e.target.reset(); } catch (err) { toast(err.message, "error"); } });

    onLangChange(() => { renderAboutPage(); renderHomeFeatured(); renderMenuGrid(); renderPublicQrGrid(); renderCart(); updateGpsIndicator(); });
  }

  async function init() {
    applyDomTranslations();
    const params = new URLSearchParams(window.location.search);
    if (params.get("table")) { state.selectedTable = params.get("table").toUpperCase(); state.orderType = "dine_in"; showTableBanner(state.selectedTable); }
    const dateInput = document.querySelector('#reservationForm input[name="reservationDate"]');
    if (dateInput) { dateInput.value = new Date(Date.now() + 86400000).toISOString().slice(0, 10); dateInput.min = new Date().toISOString().slice(0, 10); }
    bindEvents();
    await initTelegramMiniApp();
    await Promise.all([loadAuthConfig(), loadCustomerSession()]);
    await loadRestaurantBundle();
    renderCart();
    const hashView = (window.location.hash || "").replace("#", "");
    showView(params.get("table") && !hashView ? "menu" : (hashView || "home"), false);
    if (params.get("track")) openTracker(params.get("track"));
    refreshIcons();
  }

  init();
})();
