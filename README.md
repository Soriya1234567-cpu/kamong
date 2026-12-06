# Kamong (កម្ម៉ង់) v7.4 — Mobile-First Responsive Storefront & Full-Stack Restaurant SaaS

## What's New in v7.4
1. **Native-Style Mobile Bottom Navigation Bar (`public/restaurant.html`):** Fixed 5-tab bar on phones (**Home**, **Menu**, elevated **Scan QR**, **Track**, **Account**) with iOS safe-area support.
2. **Sticky Mobile "View Cart" Bar:** Appears right above the bottom nav whenever items are in the cart, showing live item count and total price for one-thumb checkout.
3. **Foodpanda/GrabFood-Style Mobile Dish Cards + Inline Quantity Steppers (`public/js/restaurant.js`):** Compact horizontal cards on phones (`flex-row sm:flex-col`) with live `- [qty] +` buttons directly on every dish card, switching automatically to vertical cards on tablets and desktops.
4. **Swipeable Category Pills & iOS Zoom Prevention (`public/css/styles.css`):** Smooth horizontal category pill strip, `16px` mobile inputs to stop iOS Safari auto-zoom, `100dvh` bottom-safe Cart Drawer, and tap-to-close backdrops on all modals.
5. **Includes all v7.3 features:** Telegram Mini App SDK + signed auto-login, interactive OpenStreetMap (Leaflet) location pickers for customers and owners, strict slip-only Telegram alerts, free Telegram OTP, and Firebase Google Auth.
