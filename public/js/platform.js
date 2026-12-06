(() => {
  const { request, upload, money, khr, escapeHtml, toast, setToken, setStoredUser } = window.KamongAPI;
  const { t, translatePlan, applyDomTranslations, onChange: onLangChange } = window.KamongI18n;

  const state = {
    plans: [],
    activeView: "home",
    onboardingPlan: null,
    onboardingCurrency: "USD",
    appliedPromo: null,
    pendingSubscriptionId: null,
    bakongPollInterval: null
  };

  const VIEWS = ["home", "features", "pricing", "about", "contact"];
  const refreshIcons = () => { if (window.lucide) window.lucide.createIcons(); };
  const formatKhqrAmount = (amount, currency) => (currency === "KHR" ? khr(amount) : money(amount));

  function showView(viewName, updateHash = true) {
    if (viewName === "service-plans") viewName = "pricing";
    if (!VIEWS.includes(viewName)) viewName = "home";
    state.activeView = viewName;

    VIEWS.forEach((v) => document.getElementById(`view-${v}`)?.classList.toggle("hidden", v !== viewName));
    document.querySelectorAll(".nav-link").forEach((btn) => {
      const active = btn.getAttribute("data-nav") === viewName;
      btn.classList.toggle("bg-orange-50", active);
      btn.classList.toggle("text-orange-600", active);
    });
    document.getElementById("mobileNavPanel")?.classList.add("hidden");
    if (updateHash) window.history.replaceState(null, "", `/#${viewName}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
    refreshIcons();
  }

  async function loadPlans() {
    try {
      state.plans = (await request("/plans", { skipAuth: true })).data || [];
      renderPlans();
      renderCompareTable();
    } catch (err) {
      toast(err.message || "Could not load plans", "error");
    }
  }

  function renderPlans() {
    const grid = document.getElementById("saasPlansGrid");
    if (!grid) return;

    grid.innerHTML = state.plans.map((rawPlan) => {
      const plan = translatePlan(rawPlan);
      const isPro = plan.code === "pro";
      return `
      <div class="kamong-card relative rounded-3xl p-7 flex flex-col justify-between border-2 ${isPro ? "border-orange-500 bg-white shadow-xl" : "border-slate-200 bg-white"}">
        ${isPro ? `<span class="absolute -top-3.5 left-1/2 -translate-x-1/2 px-4 py-1 rounded-full bg-orange-500 text-white text-xs font-black shadow whitespace-nowrap">${escapeHtml(t("saas_most_popular"))}</span>` : ""}
        <div class="space-y-4">
          <div>
            <h3 class="text-xl font-extrabold text-slate-900">${escapeHtml(plan.displayName)}</h3>
            <p class="text-xs text-slate-500 mt-1.5 leading-relaxed">${escapeHtml(plan.displayDescription)}</p>
          </div>
          <div>
            <div class="flex items-baseline gap-1.5">
              <span class="text-4xl font-black text-slate-900">${money(plan.priceMonthly)}</span>
              <span class="text-xs font-bold text-slate-500">${escapeHtml(t("saas_per_month"))}</span>
            </div>
            <div class="text-xs font-bold text-rose-600 mt-1">${khr(plan.priceKhr)} • ${escapeHtml(t("saas_via_bakong"))}</div>
          </div>
          <div class="grid grid-cols-2 gap-2 text-xs font-bold">
            <div class="bg-slate-50 rounded-xl p-2.5 border border-slate-100">${escapeHtml(t("saas_lbl_tables"))}: <span class="text-orange-600">${plan.maxTables || escapeHtml(t("saas_unlimited"))}</span></div>
            <div class="bg-slate-50 rounded-xl p-2.5 border border-slate-100">${escapeHtml(t("saas_lbl_staff"))}: <span class="text-orange-600">${plan.maxStaff || escapeHtml(t("saas_unlimited"))}</span></div>
          </div>
          <ul class="space-y-2 pt-2 text-xs font-semibold text-slate-700">
            ${(plan.displayFeatures || []).map((f) => `<li class="flex items-start gap-2"><i data-lucide="check" class="w-4 h-4 text-emerald-600 shrink-0 mt-0.5"></i><span>${escapeHtml(f)}</span></li>`).join("")}
          </ul>
        </div>
        <button data-choose-plan="${escapeHtml(plan.code)}" class="mt-6 w-full py-3.5 rounded-2xl font-extrabold text-sm inline-flex items-center justify-center gap-2 transition ${isPro ? "bg-orange-500 hover:bg-orange-600 text-white btn-3d" : "bg-slate-900 hover:bg-slate-800 text-white"}">
          <span>${escapeHtml(t("saas_btn_select_plan"))} ${escapeHtml(plan.displayName)}</span>
          <i data-lucide="arrow-right" class="w-4 h-4"></i>
        </button>
      </div>`;
    }).join("");
    refreshIcons();
  }

  function renderCompareTable() {
    const wrap = document.getElementById("saasCompareTableWrap");
    if (!wrap) return;
    const upTo = escapeHtml(t("saas_up_to"));
    const unlim = escapeHtml(t("saas_unlimited"));
    const inc = `<span class="text-emerald-700 font-bold">${escapeHtml(t("saas_included"))}</span>`;
    const dash = `<span class="text-slate-400">-</span>`;

    wrap.innerHTML = `
      <table class="w-full text-sm text-left">
        <thead class="bg-slate-50 text-xs text-slate-600 font-extrabold">
          <tr>
            <th class="px-6 py-3.5">${escapeHtml(t("saas_col_capability"))}</th>
            <th class="px-6 py-3.5 text-center">Starter ($19)</th>
            <th class="px-6 py-3.5 text-center text-orange-600">Pro ($49)</th>
            <th class="px-6 py-3.5 text-center">Enterprise ($99)</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100 font-medium text-slate-700">
          <tr><td class="px-6 py-3">${escapeHtml(t("saas_row_tables"))}</td><td class="px-6 py-3 text-center">${upTo} 10</td><td class="px-6 py-3 text-center font-bold text-orange-600">${upTo} 40</td><td class="px-6 py-3 text-center font-bold">${unlim}</td></tr>
          <tr><td class="px-6 py-3">${escapeHtml(t("saas_row_staff"))}</td><td class="px-6 py-3 text-center">${upTo} 3</td><td class="px-6 py-3 text-center font-bold text-orange-600">${upTo} 15</td><td class="px-6 py-3 text-center font-bold">${unlim}</td></tr>
          <tr><td class="px-6 py-3">${escapeHtml(t("saas_row_storefront"))}</td><td class="px-6 py-3 text-center">${inc}</td><td class="px-6 py-3 text-center">${inc}</td><td class="px-6 py-3 text-center">${inc}</td></tr>
          <tr><td class="px-6 py-3">${escapeHtml(t("saas_row_pos"))}</td><td class="px-6 py-3 text-center">${inc}</td><td class="px-6 py-3 text-center">${inc}</td><td class="px-6 py-3 text-center">${inc}</td></tr>
          <tr><td class="px-6 py-3">${escapeHtml(t("saas_row_inv"))}</td><td class="px-6 py-3 text-center">${dash}</td><td class="px-6 py-3 text-center">${inc}</td><td class="px-6 py-3 text-center">${inc}</td></tr>
          <tr><td class="px-6 py-3">${escapeHtml(t("saas_row_fin"))}</td><td class="px-6 py-3 text-center">${dash}</td><td class="px-6 py-3 text-center">${inc}</td><td class="px-6 py-3 text-center">${inc}</td></tr>
          <tr><td class="px-6 py-3">${escapeHtml(t("saas_row_brand"))}</td><td class="px-6 py-3 text-center">${dash}</td><td class="px-6 py-3 text-center">${dash}</td><td class="px-6 py-3 text-center">${inc}</td></tr>
        </tbody>
      </table>`;
  }

  // ==================== ONBOARDING & BAKONG KHQR ====================
  function stopBakongPolling() {
    if (state.bakongPollInterval) { clearInterval(state.bakongPollInterval); state.bakongPollInterval = null; }
  }

  function openOnboarding(planCode) {
    const raw = state.plans.find((p) => p.code === planCode) || state.plans[1] || state.plans[0];
    if (!raw) return;
    const plan = translatePlan(raw);
    state.onboardingPlan = plan;
    state.onboardingCurrency = "USD";
    state.appliedPromo = null;
    state.pendingSubscriptionId = null;
    stopBakongPolling();

    const pIn = document.getElementById("onboardPromoInput");
    if (pIn) pIn.value = "";
    renderOnboardPromoSummary();
    document.getElementById("onboardStep1Form").classList.remove("hidden");
    document.getElementById("onboardStep2Box").classList.add("hidden");
    const m = document.getElementById("onboardingModal");
    m.classList.remove("hidden");
    m.classList.add("flex");
    document.body.classList.add("overflow-hidden");
    refreshIcons();
  }

  function closeOnboarding() {
    stopBakongPolling();
    const m = document.getElementById("onboardingModal");
    m.classList.add("hidden");
    m.classList.remove("flex");
    document.body.classList.remove("overflow-hidden");
  }

  function renderOnboardPromoSummary() {
    const plan = state.onboardingPlan;
    if (!plan) return;
    const lbl = document.getElementById("onboardSelectedPlanLabel");
    const badge = document.getElementById("onboardPromoBadge");
    const btnLbl = document.getElementById("onboardStep1SubmitLabel");
    const btn = document.getElementById("onboardStep1SubmitBtn");

    if (state.appliedPromo) {
      const p = state.appliedPromo;
      if (p.isFree) {
        lbl.innerHTML = `${escapeHtml(plan.displayName)} — <span class="line-through text-slate-400">${money(p.originalUsd)}</span> <span class="text-emerald-700 font-black">$0.00 (${escapeHtml(t("promo_free_badge"))})</span>`;
        if (btnLbl) btnLbl.textContent = t("promo_activate_free_btn");
        if (btn) btn.className = "flex-1 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 transition";
      } else {
        lbl.innerHTML = `${escapeHtml(plan.displayName)} — <span class="line-through text-slate-400">${money(p.originalUsd)}</span> <span class="text-emerald-700 font-black">${money(p.finalUsd)} (${khr(p.finalKhr)})</span>`;
        if (btnLbl) btnLbl.textContent = t("onb_continue_pay");
        if (btn) btn.className = "flex-1 py-3 rounded-2xl bg-slate-900 hover:bg-orange-600 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 transition";
      }
      if (badge) {
        badge.classList.remove("hidden");
        badge.innerHTML = `
          <div>
            <span class="font-mono font-black">${escapeHtml(p.code)}</span>
            <span class="ml-1 font-bold">(-${p.discountPercent}% 1st month)</span>
            <div class="text-[10px] text-emerald-700">${escapeHtml(t("promo_expires_label"))}: ${new Date(p.expiresAt).toLocaleDateString()} (${p.daysRemaining}d left)</div>
          </div>
          <button type="button" id="removeOnboardPromoBtn" class="px-2 py-1 rounded-lg bg-white border border-emerald-200 text-emerald-800 text-[11px] font-extrabold">${escapeHtml(t("promo_remove"))}</button>`;
        document.getElementById("removeOnboardPromoBtn")?.addEventListener("click", () => {
          state.appliedPromo = null;
          const pIn = document.getElementById("onboardPromoInput");
          if (pIn) pIn.value = "";
          renderOnboardPromoSummary();
        });
      }
    } else {
      lbl.textContent = `${plan.displayName} — ${money(plan.priceMonthly)} ${t("saas_per_month")} (${khr(plan.priceKhr)})`;
      if (badge) badge.classList.add("hidden");
      if (btnLbl) btnLbl.textContent = t("onb_continue_pay");
      if (btn) btn.className = "flex-1 py-3 rounded-2xl bg-slate-900 hover:bg-orange-600 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 transition";
    }
  }

  async function applyOnboardPromo() {
    const code = (document.getElementById("onboardPromoInput")?.value || "").trim();
    if (!code) return toast("Please enter a promo code", "warning");
    try {
      const res = await request("/promos/validate", {
        method: "POST",
        skipAuth: true,
        body: { code, planCode: state.onboardingPlan?.code || "pro", billingMonths: 1 }
      });
      state.appliedPromo = res.data;
      renderOnboardPromoSummary();
      toast(res.message, "success");
    } catch (err) {
      state.appliedPromo = null;
      renderOnboardPromoSummary();
      toast(err.message, "error");
    }
  }

  async function initiateSubscriptionInvoice() {
    const plan = state.onboardingPlan;
    if (!plan) return;
    stopBakongPolling();
    const imgWrap = document.getElementById("onboardKhqrImgWrap");
    imgWrap.innerHTML = `<span class="text-xs text-slate-400 font-bold">Loading...</span>`;

    try {
      const res = await request("/subscriptions/initiate", {
        method: "POST",
        body: {
          planCode: plan.code,
          billingMonths: 1,
          currency: state.onboardingCurrency,
          promoCode: state.appliedPromo ? state.appliedPromo.code : ""
        }
      });
      const inv = res.data;

      // 100% Free Promo (e.g. BEYOURLOVE) -> Activated Immediately!
      if (inv.activatedImmediately) {
        stopBakongPolling();
        toast(res.message || "Plan activated for free! Opening your dashboard...", "success");
        setTimeout(() => { window.location.href = "/dashboard.html"; }, 1000);
        return;
      }

      state.pendingSubscriptionId = inv.subscriptionId;
      const origLine = document.getElementById("checkoutOriginalPriceLine");
      const promoPill = document.getElementById("checkoutPromoPill");
      if (inv.promoCode && origLine && promoPill) {
        origLine.textContent = inv.currency === "KHR" ? khr(inv.originalAmountKhr) : money(inv.originalAmountUsd);
        origLine.classList.remove("hidden");
        promoPill.textContent = `${inv.promoCode} • -${inv.discountPercent}% (1st Month)`;
        promoPill.classList.remove("hidden");
      } else {
        origLine?.classList.add("hidden");
        promoPill?.classList.add("hidden");
      }
      document.getElementById("onboardMerchantLabel").textContent = `${inv.merchantName} (${inv.merchantCity})`;
      document.getElementById("checkoutAmountDisplay").textContent = formatKhqrAmount(inv.displayAmount, inv.currency);
      const accInfo = inv.bankAccountNumber
        ? `${inv.acquiringBank || "ABA Bank"} • Acc: ${inv.bankAccountNumber}`
        : `Bakong ID: ${inv.bakongAccountId}`;
      document.getElementById("onboardBakongIdLabel").textContent = `${accInfo} • Ref: ${inv.transactionRef}`;
      imgWrap.innerHTML = `<img src="${inv.qrDataUrl}" alt="ABA KHQR" class="w-full h-full object-contain rounded-xl" />`;

      const abaBtn = document.getElementById("onboardAbaPayLinkBtn");
      if (abaBtn && inv.abaPayLink) {
        abaBtn.href = inv.abaPayLink;
        abaBtn.classList.remove("hidden");
      }

      const checkBtn = document.getElementById("checkBakongNowBtn");
      if (inv.bakongApiEnabled) checkBtn.classList.remove("hidden");
      else checkBtn.classList.add("hidden");

      // Poll subscription status every 4 seconds so Auto-Match or Telegram 1-Tap Approve unlocks immediately!
      state.bakongPollInterval = setInterval(() => pollSubscriptionStatus(), 4000);
      refreshIcons();
    } catch (err) {
      imgWrap.innerHTML = `<span class="text-xs text-rose-600 font-bold">${escapeHtml(err.message)}</span>`;
    }
  }

  async function pollSubscriptionStatus() {
    if (!state.pendingSubscriptionId) return;
    try {
      const res = await request(`/subscriptions/${state.pendingSubscriptionId}/status`);
      if (res.data?.paid) {
        stopBakongPolling();
        toast("Payment matched! Opening your restaurant workspace...", "success");
        setTimeout(() => { window.location.href = "/dashboard.html"; }, 1000);
      }
    } catch (_err) {}
  }

  async function checkBakongPayment(silent = false) {
    if (!state.pendingSubscriptionId) return;
    try {
      const res = await request(`/subscriptions/${state.pendingSubscriptionId}/verify-bakong`, { method: "POST" });
      if (res.data?.paid) {
        stopBakongPolling();
        toast("Payment verified! Redirecting to your restaurant dashboard...", "success");
        setTimeout(() => { window.location.href = "/dashboard.html"; }, 1000);
      } else if (!silent) {
        toast(res.data?.message || "Payment not yet received", "info");
      }
    } catch (err) {
      if (!silent) toast(err.message, "error");
    }
  }

  function bindEvents() {
    document.addEventListener("click", (e) => {
      const navBtn = e.target.closest("[data-nav]");
      if (navBtn) { e.preventDefault(); showView(navBtn.getAttribute("data-nav")); return; }

      const planBtn = e.target.closest("[data-choose-plan]");
      if (planBtn) { openOnboarding(planBtn.getAttribute("data-choose-plan")); return; }

      const cBtn = e.target.closest(".onboard-curr-btn");
      if (cBtn) {
        state.onboardingCurrency = cBtn.getAttribute("data-onboard-curr");
        document.querySelectorAll(".onboard-curr-btn").forEach((b) => {
          b.className = b === cBtn ? "onboard-curr-btn px-2 py-0.5 rounded bg-white text-rose-600" : "onboard-curr-btn px-2 py-0.5 rounded text-white";
        });
        initiateSubscriptionInvoice();
      }
    });

    document.getElementById("mobileMenuToggle")?.addEventListener("click", () => {
      document.getElementById("mobileNavPanel").classList.toggle("hidden");
    });

    document.querySelectorAll("[data-close-onboarding]").forEach((btn) => btn.addEventListener("click", closeOnboarding));
    document.getElementById("onboardingModal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "onboardingModal") closeOnboarding();
    });
    document.addEventListener("keydown", (e) => {
      const m = document.getElementById("onboardingModal");
      if (e.key === "Escape" && m && !m.classList.contains("hidden")) closeOnboarding();
    });

    document.getElementById("onboardApplyPromoBtn")?.addEventListener("click", applyOnboardPromo);

    document.getElementById("onboardStep1Form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await request("/auth/register-restaurant", {
          method: "POST",
          skipAuth: true,
          body: Object.fromEntries(new FormData(e.target).entries())
        });
        setToken(res.data.token);
        setStoredUser(res.data.user);
        if (state.appliedPromo && state.appliedPromo.isFree) {
          toast("Restaurant registered! Activating your free 1st month...", "success");
          await initiateSubscriptionInvoice();
        } else {
          toast("Restaurant registered. Complete ABA KHQR payment to activate.", "success");
          document.getElementById("onboardStep1Form").classList.add("hidden");
          document.getElementById("onboardStep2Box").classList.remove("hidden");
          await initiateSubscriptionInvoice();
        }
      } catch (err) {
        toast(err.message, "error");
      }
    });

    document.getElementById("checkBakongNowBtn")?.addEventListener("click", () => checkBakongPayment(false));

    document.getElementById("onboardReceiptForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.pendingSubscriptionId) return toast("No pending invoice found", "error");
      try {
        const res = await upload(`/subscriptions/${state.pendingSubscriptionId}/receipt`, new FormData(e.target));
        toast(res.message, "success");
        const st = document.getElementById("onboardVerifyStatus");
        st.className = "text-xs font-bold text-sky-900 bg-sky-50 border border-sky-200 rounded-xl px-3 py-2";
        st.textContent = t("onb_status_receipt_sent");
        e.target.reset();
      } catch (err) {
        toast(err.message, "error");
      }
    });

    document.getElementById("platformContactForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await request("/platform-contact", {
          method: "POST",
          skipAuth: true,
          body: Object.fromEntries(new FormData(e.target).entries())
        });
        toast(res.message, "success");
        e.target.reset();
      } catch (err) {
        toast(err.message, "error");
      }
    });

    onLangChange(() => {
      renderPlans();
      renderCompareTable();
    });
  }

  async function init() {
    try { const tg = window.Telegram && window.Telegram.WebApp; if (tg && tg.initData) { tg.ready(); tg.expand(); } } catch (_) {}
    applyDomTranslations();
    bindEvents();
    await loadPlans();
    const hashView = (window.location.hash || "").replace("#", "");
    showView(hashView || "home", false);
    refreshIcons();
  }

  init();
})();
