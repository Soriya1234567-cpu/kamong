window.KamongI18n = (() => {
  const DICT = {
    en: {
      nav_home: "Home", nav_menu: "Menu", nav_services: "Services", nav_about: "About", nav_contact: "Contact",
      nav_cart: "Cart", nav_staff: "Staff Portal", nav_signin: "Sign In", nav_my_account: "My Account",
      srv_dinein_title: "Dine-In QR Ordering", srv_dinein_sub: "Scan table QR & order directly to kitchen",
      srv_takeaway_title: "Takeaway & Delivery", srv_takeaway_sub: "Order pickup or delivery with live location",
      srv_resv_title: "Table Reservation", srv_resv_sub: "Reserve seats for family & group dining",
      srv_plans_title: "For Restaurants / Pricing", srv_plans_sub: "Subscribe via Bakong KHQR and launch your POS",
      quick_scan_qr: "Scan Table QR", quick_track_order: "Track Order",
      hero_badge: "Real-Time QR Ordering & Restaurant Operating System", hero_prefix: "Fresh Flavors at",
      hero_cta_menu: "Explore Menu & Order", hero_cta_book: "Book a Table", hero_cta_saas: "Launch Your Restaurant",
      stat_prep: "Avg Kitchen Prep", stat_pay: "Cash, Bakong KHQR & Card", stat_live: "Live Order Tracking",
      hours_label: "Opening Hours", try_qr_table: "View Table QRs",
      featured_kicker: "Fresh From Our Kitchen", featured_title: "Signature Favorites", view_full_menu: "View Full Menu",
      how_badge: "Built for Guests & Restaurant Owners", how_title: "One Seamless Flow From Table to Net Profit",
      how_1_title: "1. Scan QR or Order Delivery",
      how_1_desc: "Dine-in guests order instantly via table QR, while takeaway and delivery customers sign in with Google or mobile phone and share their GPS location.",
      how_2_title: "2. Live Kitchen & Cashier Sync",
      how_2_desc: "Kitchen receives instant FIFO tickets; cashiers collect Cash, dynamic Bakong KHQR, or Card and print receipts with Tracker QRs.",
      how_3_title: "3. Real Bakong Billing & Analytics",
      how_3_desc: "Restaurants subscribe with verified Bakong KHQR payments to unlock menu uploads, customizable About pages, inventory alerts, and net profit reports.",
      how_cta: "Own a Restaurant? View Subscription Packages",
      menu_kicker: "Live Digital Menu", menu_title: "Order Your Favorites",
      mode_dinein: "Dine-In", mode_takeaway: "Takeaway / Delivery",
      fulfill_pickup: "Counter Pickup", fulfill_delivery: "Delivery to Location", label_table: "Table:",
      cat_all: "All Items", cat_mains: "Mains", cat_drinks: "Drinks", cat_sides: "Sides", cat_desserts: "Desserts",
      search_dishes: "Search dishes...", btn_add: "Add", sold_out: "Sold Out",
      note_placeholder: "Special note (e.g. less spicy, no ice)",
      login_required_takeaway: "Sign in with Google or Mobile Phone to place Takeaway & Delivery orders",
      btn_customer_signin: "Sign In / Register",
      cart_title: "Your Order Cart", cart_empty: "Your cart is empty. Browse the menu to add items.",
      cart_total: "Total", cart_submit: "Submit Order to Kitchen",
      cart_login_to_order: "Sign In to Place Takeaway / Delivery Order",
      loc_section_title: "Customer Info & Delivery Location",
      loc_name: "Full Name *", loc_phone: "Mobile Phone *", loc_address: "Street / House Number *",
      loc_sangkat: "Sangkat / District (e.g. Tuek Thla, Sen Sok)", loc_notes: "Delivery / Landmark Notes",
      loc_gps_btn: "Use My Current GPS Location", loc_gps_saved: "GPS Pin Saved",
      dinein_badge: "SERVICE • DINE-IN QR ORDERING", dinein_title: "Scan Your Table QR & Order Instantly",
      dinein_desc: "Every table has a real scannable QR code that opens the live menu for your table and routes dishes directly to the kitchen.",
      dinein_grid_title: "Real Scannable Table QR Stations", dinein_grid_sub: "Point your phone camera at any QR code below or open the menu directly.",
      btn_open_menu: "Open Menu",
      takeaway_badge: "SERVICE • TAKEAWAY & DELIVERY", takeaway_title: "Order Pickup or Delivery to Your Door",
      takeaway_desc: "Sign in with Google or your mobile phone, choose Counter Pickup or Delivery, drop your GPS location, and track your meal live.",
      btn_start_takeaway: "Start Takeaway / Delivery",
      resv_badge: "SERVICE • TABLE RESERVATION", resv_title: "Reserve Your Table Ahead",
      resv_form_title: "Reservation Details", btn_confirm_resv: "Confirm Table Reservation",
      plans_badge: "KAMONG MULTI-TENANT SAAS • BAKONG KHQR BILLING", plans_title: "Subscribe & Launch Your Smart Restaurant",
      plans_desc: "Register your restaurant and complete verified Bakong KHQR payment to activate your storefront, Kitchen Display, Cashier POS, and analytics.",
      btn_subscribe: "Subscribe", plans_compare_title: "Package Feature Comparison",
      about_badge: "OUR STORY", about_prefix: "About", about_mission_label: "Our Mission", about_gallery_label: "Inside Our Restaurant",
      contact_badge: "GET IN TOUCH", contact_prefix: "Contact",
      contact_form_title: "Send Us a Message", btn_send_msg: "Send Message to Restaurant",
      status_pending: "Pending", status_cooking: "Cooking", status_ready: "Ready",
      status_served: "Served", status_paid: "Paid", status_cancelled: "Cancelled",
      dash_signin_title: "Staff & Platform Sign In", dash_signin_sub: "Enter your authorized email and password to access your role workspace.",
      dash_back_site: "Back to Storefront", dash_email: "Email Address", dash_password: "Password",
      dash_signin_btn: "Sign In to Workspace", dash_new_rest_link: "New restaurant? Register & subscribe a package",
      dash_package: "Subscription", dash_customer_site: "Storefront", dash_logout: "Logout", dash_refresh: "Refresh",
      dash_sub_req_title: "Complete Bakong KHQR Payment to Activate Your Restaurant",
      dash_sub_req_btn: "Pay & Verify Subscription",
      tab_admin_overview: "Platform Overview", tab_admin_payments: "Pending Payments",
      tab_owner_overview: "Profit & Analytics", tab_kitchen_queue: "Kitchen Queue (KDS)",
      tab_cashier_pos: "Cashier POS & Tables", tab_sales_history: "Sales & Payments",
      tab_owner_menu: "Menu & Food Photos", tab_owner_tables: "Tables & QR Codes",
      tab_owner_about: "About Page Builder", tab_owner_inventory: "Inventory & Alerts",
      tab_owner_expenses: "Operating Expenses", tab_owner_reservations: "Reservations & Inbox",
      tab_owner_staff: "Staff Accounts", tab_owner_subscription: "Subscription & Billing",
      tab_owner_settings: "Restaurant & Bakong KHQR",
      kds_start_cooking: "Start Cooking", kds_mark_ready: "Mark Ready to Serve",
      kds_waiting: "Waiting for Waiter / Pickup", kds_header: "Live Kitchen Display System (FIFO Order) • Auto-refreshes every 8s",
      pos_floor_plan: "Live Restaurant Floor Plan", pos_active_orders: "Active Unpaid Orders",
      pos_pay_settle: "Pay & Settle", pos_mark_served: "Mark Served", pos_cancel: "Cancel Order",
      pos_open_maps: "Open Google Maps",
      kpi_revenue: "Total Revenue", kpi_expenses: "Total Operating Expenses",
      kpi_profit: "Net Profit (PostgreSQL NUMERIC)", kpi_margin: "Net Profit Margin"
    },
    km: {
      nav_home: "ទំព័រដើម", nav_menu: "ម៉ឺនុយ", nav_services: "សេវាកម្ម", nav_about: "អំពីយើង", nav_contact: "ទំនាក់ទំនង",
      nav_cart: "កន្ត្រក", nav_staff: "ផ្ទាំងបុគ្គលិក", nav_signin: "ចូលគណនី", nav_my_account: "គណនីខ្ញុំ",
      srv_dinein_title: "កម្ម៉ង់នៅតុតាម QR", srv_dinein_sub: "ស្កេន QR នៅលើតុ ហើយកម្ម៉ង់ផ្ទាល់ទៅផ្ទះបាយ",
      srv_takeaway_title: "ខ្ចប់យកទៅផ្ទះ និងដឹកជញ្ជូន", srv_takeaway_sub: "កម្ម៉ង់មកយកផ្ទាល់ ឬដឹកជញ្ជូនដល់ទីតាំង",
      srv_resv_title: "កក់តុទុកជាមុន", srv_resv_sub: "កក់កន្លែងសម្រាប់គ្រួសារ និងក្រុមការងារ",
      srv_plans_title: "សម្រាប់ភោជនីយដ្ឋាន / តម្លៃកញ្ចប់", srv_plans_sub: "ជាវកញ្ចប់តាម Bakong KHQR ដើម្បីចាប់ផ្តើម",
      quick_scan_qr: "ស្កេន QR តុ", quick_track_order: "តាមដានការកម្ម៉ង់",
      hero_badge: "ប្រព័ន្ធកម្ម៉ង់អាហារតាម QR និងគ្រប់គ្រងភោជនីយដ្ឋានទំនើប", hero_prefix: "រសជាតិឆ្ងាញ់ស្រស់ៗនៅ",
      hero_cta_menu: "មើលម៉ឺនុយ និងកម្ម៉ង់", hero_cta_book: "កក់តុទុកមុន", hero_cta_saas: "ចុះឈ្មោះភោជនីយដ្ឋាន",
      stat_prep: "រយៈពេលចម្អិនជាមធ្យម", stat_pay: "សាច់ប្រាក់ Bakong KHQR និងកាត", stat_live: "តាមដានការកម្ម៉ង់ផ្ទាល់",
      hours_label: "ម៉ោងបើកបម្រើការ", try_qr_table: "មើល QR តុ",
      featured_kicker: "ម្ហូបពិសេសប្រចាំហាង", featured_title: "មុខម្ហូបពេញនិយម", view_full_menu: "មើលម៉ឺនុយទាំងអស់",
      how_badge: "បង្កើតឡើងសម្រាប់ភ្ញៀវ និងម្ចាស់ភោជនីយដ្ឋាន", how_title: "ដំណើរការរលូនពីតុអាហារដល់របាយការណ៍ប្រាក់ចំណេញ",
      how_1_title: "១. ស្កេន QR ឬកម្ម៉ង់ដឹកជញ្ជូន",
      how_1_desc: "ភ្ញៀវញ៉ាំនៅហាងស្កេន QR កម្ម៉ង់ភ្លាមៗ ចំណែកភ្ញៀវខ្ចប់ ឬដឹកជញ្ជូនចូលគណនីតាម Google ឬលេខទូរស័ព្ទ និងបញ្ជូនទីតាំង GPS។",
      how_2_title: "២. តភ្ជាប់ផ្ទះបាយ និងបេឡាករផ្ទាល់",
      how_2_desc: "ផ្ទះបាយទទួលវិក្កយបត្រភ្លាមៗតាមលំដាប់ ហើយបេឡាករទទួលប្រាក់តាមសាច់ប្រាក់ Bakong KHQR ឬកាត និងបោះពុម្ពវិក្កយបត្រ។",
      how_3_title: "៣. ទូទាត់ Bakong ពិត និងរបាយការណ៍ចំណេញ",
      how_3_desc: "ភោជនីយដ្ឋានជាវកញ្ចប់តាម Bakong KHQR ដើម្បីប្រើប្រាស់ការបង្ហោះរូបម្ហូប កែសម្រួលទំព័រអំពីយើង ស្តុក និងប្រាក់ចំណេញ។",
      how_cta: "មានភោជនីយដ្ឋាន? មើលកញ្ចប់សេវាកម្ម",
      menu_kicker: "ម៉ឺនុយឌីជីថលផ្ទាល់", menu_title: "ជ្រើសរើសមុខម្ហូបដែលអ្នកចូលចិត្ត",
      mode_dinein: "ញ៉ាំនៅហាង", mode_takeaway: "ខ្ចប់ / ដឹកជញ្ជូន",
      fulfill_pickup: "មកយកនៅហាងផ្ទាល់", fulfill_delivery: "ដឹកជញ្ជូនដល់ទីតាំង", label_table: "តុលេខ៖",
      cat_all: "ទាំងអស់", cat_mains: "ម្ហូបគោល", cat_drinks: "ភេសជ្ជៈ", cat_sides: "អាហារសម្រន់", cat_desserts: "បង្អែម",
      search_dishes: "ស្វែងរកមុខម្ហូប...", btn_add: "បន្ថែម", sold_out: "អស់ពីស្តុក",
      note_placeholder: "កំណត់ចំណាំ (ឧ. អត់ម្ទេស ផ្អែមតិច)",
      login_required_takeaway: "សូមចូលគណនីតាម Google ឬលេខទូរស័ព្ទ ដើម្បីកម្ម៉ង់ខ្ចប់ ឬដឹកជញ្ជូន",
      btn_customer_signin: "ចូលគណនី / ចុះឈ្មោះ",
      cart_title: "កន្ត្រកកម្ម៉ង់របស់អ្នក", cart_empty: "កន្ត្រករបស់អ្នកនៅទទេ។ សូមជ្រើសរើសមុខម្ហូបពីម៉ឺនុយ។",
      cart_total: "សរុប", cart_submit: "បញ្ជូនការកម្ម៉ង់ទៅផ្ទះបាយ",
      cart_login_to_order: "សូមចូលគណនីដើម្បីបញ្ជូនការកម្ម៉ង់ខ្ចប់/ដឹកជញ្ជូន",
      loc_section_title: "ព័ត៌មានអតិថិជន និងទីតាំងដឹកជញ្ជូន",
      loc_name: "ឈ្មោះពេញ *", loc_phone: "លេខទូរស័ព្ទ *", loc_address: "ផ្ទះលេខ / ផ្លូវ *",
      loc_sangkat: "សង្កាត់ / ខណ្ឌ (ឧ. ទឹកថ្លា សែនសុខ)", loc_notes: "កំណត់សម្គាល់ទីតាំង",
      loc_gps_btn: "ប្រើទីតាំង GPS បច្ចុប្បន្នរបស់ខ្ញុំ", loc_gps_saved: "បានរក្សាទុកទីតាំង GPS",
      dinein_badge: "សេវាកម្ម • កម្ម៉ង់នៅតុតាម QR", dinein_title: "ស្កេន QR នៅលើតុ ហើយកម្ម៉ង់ភ្លាមៗ",
      dinein_desc: "តុនីមួយៗមាន QR Code ពិតប្រាកដដែលបើកម៉ឺនុយផ្ទាល់សម្រាប់តុរបស់អ្នក និងបញ្ជូនការកម្ម៉ង់ទៅផ្ទះបាយភ្លាមៗ។",
      dinein_grid_title: "ស្ថានីយ QR Code តុអាហារពិតប្រាកដ", dinein_grid_sub: "ប្រើកាមេរ៉ាទូរស័ព្ទស្កេន QR ខាងក្រោម ឬបើកម៉ឺនុយផ្ទាល់។",
      btn_open_menu: "បើកម៉ឺនុយ",
      takeaway_badge: "សេវាកម្ម • ខ្ចប់ និងដឹកជញ្ជូន", takeaway_title: "កម្ម៉ង់មកយកផ្ទាល់ ឬដឹកជញ្ជូនដល់កន្លែង",
      takeaway_desc: "ចូលគណនីតាម Google ឬលេខទូរស័ព្ទ ជ្រើសរើស មកយកផ្ទាល់ ឬ ដឹកជញ្ជូន ផ្តល់ទីតាំង GPS ហើយតាមដានផ្ទាល់។",
      btn_start_takeaway: "ចាប់ផ្តើមកម្ម៉ង់ខ្ចប់ / ដឹកជញ្ជូន",
      resv_badge: "សេវាកម្ម • កក់តុទុកជាមុន", resv_title: "កក់តុអាហាររបស់អ្នកទុកជាមុន",
      resv_form_title: "ព័ត៌មានកក់តុ", btn_confirm_resv: "បញ្ជាក់ការកក់តុ",
      plans_badge: "ប្រព័ន្ធ KAMONG SAAS • ទូទាត់តាម BAKONG KHQR", plans_title: "ជាវកញ្ចប់ និងចាប់ផ្តើមភោជនីយដ្ឋានឆ្លាតវៃ",
      plans_desc: "ចុះឈ្មោះភោជនីយដ្ឋាន ហើយបង់ប្រាក់តាម Bakong KHQR ដើម្បីបើកដំណើរការប្រព័ន្ធគ្រប់គ្រងភោជនីយដ្ឋានពេញលេញ។",
      btn_subscribe: "ជាវកញ្ចប់", plans_compare_title: "ការប្រៀបធៀបមុខងារកញ្ចប់សេវាកម្ម",
      about_badge: "អំពីពួកយើង", about_prefix: "អំពី", about_mission_label: "បេសកកម្មរបស់យើង", about_gallery_label: "រូបភាពភោជនីយដ្ឋាន",
      contact_badge: "ទំនាក់ទំនងមកយើង", contact_prefix: "ទំនាក់ទំនង",
      contact_form_title: "ផ្ញើសារមកកាន់ភោជនីយដ្ឋាន", btn_send_msg: "ផ្ញើសារឥឡូវនេះ",
      status_pending: "រង់ចាំ", status_cooking: "កំពុងចម្អិន", status_ready: "រួចរាល់",
      status_served: "បានបម្រើ", status_paid: "បានទូទាត់", status_cancelled: "បានបោះបង់",
      dash_signin_title: "ចូលគណនីបុគ្គលិក និងអ្នកគ្រប់គ្រង", dash_signin_sub: "បញ្ចូលអ៊ីមែល និងពាក្យសម្ងាត់របស់អ្នកដើម្បីចូលផ្ទាំងការងារ។",
      dash_back_site: "ត្រឡប់ទៅគេហទំព័រ", dash_email: "អ៊ីមែល", dash_password: "ពាក្យសម្ងាត់",
      dash_signin_btn: "ចូលទៅកាន់ផ្ទាំងគ្រប់គ្រង", dash_new_rest_link: "ភោជនីយដ្ឋានថ្មី? ចុះឈ្មោះ និងជាវកញ្ចប់",
      dash_package: "កញ្ចប់ជាវ", dash_customer_site: "គេហទំព័រហាង", dash_logout: "ចាកចេញ", dash_refresh: "ផ្ទុកឡើងវិញ",
      dash_sub_req_title: "សូមបង់ប្រាក់តាម Bakong KHQR ដើម្បីបើកដំណើរការភោជនីយដ្ឋាន",
      dash_sub_req_btn: "បង់ប្រាក់ និងផ្ទៀងផ្ទាត់កញ្ចប់",
      tab_admin_overview: "ទិដ្ឋភាពទូទៅ SaaS", tab_admin_payments: "ការទូទាត់រង់ចាំអនុម័ត",
      tab_owner_overview: "ប្រាក់ចំណេញ និងស្ថិតិ", tab_kitchen_queue: "អេក្រង់ផ្ទះបាយ (KDS)",
      tab_cashier_pos: "បេឡាករ POS និងតុ", tab_sales_history: "ប្រវត្តិលក់ និងទូទាត់",
      tab_owner_menu: "ម៉ឺនុយ និងរូបភាពម្ហូប", tab_owner_tables: "តុអាហារ និង QR Code",
      tab_owner_about: "គ្រប់គ្រងទំព័រអំពីយើង", tab_owner_inventory: "ស្តុកគ្រឿងផ្សំ",
      tab_owner_expenses: "ការចំណាយប្រតិបត្តិការ", tab_owner_reservations: "ការកក់តុ និងសារភ្ញៀវ",
      tab_owner_staff: "គណនីបុគ្គលិក", tab_owner_subscription: "កញ្ចប់ជាវ និងវិក្កយបត្រ",
      tab_owner_settings: "ព័ត៌មានហាង និង Bakong KHQR",
      kds_start_cooking: "ចាប់ផ្តើមចម្អិន", kds_mark_ready: "រួចរាល់សម្រាប់បម្រើ",
      kds_waiting: "កំពុងរង់ចាំបម្រើ / មកយក", kds_header: "អេក្រង់ផ្ទះបាយផ្ទាល់ (FIFO) • ធ្វើបច្ចុប្បន្នភាពរៀងរាល់ ៨ វិនាទី",
      pos_floor_plan: "ស្ថានភាពតុអាហារផ្ទាល់", pos_active_orders: "ការកម្ម៉ង់មិនទាន់ទូទាត់",
      pos_pay_settle: "គិតលុយ និងទូទាត់", pos_mark_served: "បានបម្រើរួច", pos_cancel: "បោះបង់",
      pos_open_maps: "បើក Google Maps",
      kpi_revenue: "ចំណូលសរុប", kpi_expenses: "ចំណាយសរុប",
      kpi_profit: "ប្រាក់ចំណេញសុទ្ធ", kpi_margin: "អត្រាចំណេញសុទ្ធ"
    }
  };

  let currentLang = localStorage.getItem("kamong_lang") === "km" ? "km" : "en";
  const listeners = [];
  const getLang = () => currentLang;
  const t = (key, fallback = "") => DICT[currentLang]?.[key] ?? DICT.en?.[key] ?? fallback ?? key;

  function applyDomTranslations() {
    document.documentElement.lang = currentLang;
    document.body.classList.toggle("lang-km", currentLang === "km");
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const v = t(el.getAttribute("data-i18n"), "");
      if (v) el.textContent = v;
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      const v = t(el.getAttribute("data-i18n-placeholder"), "");
      if (v) el.placeholder = v;
    });
    document.querySelectorAll(".lang-toggle-label").forEach((el) => {
      el.textContent = currentLang === "en" ? "ខ្មែរ" : "EN";
    });
  }

  function setLang(lang) {
    currentLang = lang === "km" ? "km" : "en";
    localStorage.setItem("kamong_lang", currentLang);
    applyDomTranslations();
    listeners.forEach((fn) => { try { fn(currentLang); } catch (_e) {} });
  }

  const toggleLang = () => setLang(currentLang === "en" ? "km" : "en");
  const onChange = (fn) => listeners.push(fn);

  document.addEventListener("click", (e) => {
    if (e.target.closest(".lang-toggle-btn")) toggleLang();
  });

  return { getLang, setLang, toggleLang, t, applyDomTranslations, onChange };
})();
