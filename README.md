# Kamong (កម្ម៉ង់) v6.9 — Filters, Multi-Select & Bulk Delete Across All Data Tabs

## What's New in v6.9
1. **Menu & Food Photos (`owner-menu`):** Live search (EN/Khmer), Category & Status filters, row checkboxes, **Select All (Visible)** checkbox, and **Delete Selected (N)** powered by `POST /api/v1/menu/bulk-delete`.
2. **Tables & QR Codes (`owner-tables`):** Table search, Available/Occupied filter, card checkboxes, **Select All**, and **Delete Selected (N)** powered by `POST /api/v1/tables/bulk-delete` (safely skips tables with active unpaid orders).
3. **Inventory & Alerts (`owner-inventory`):** Search, Low-Stock/OK filter, row checkboxes, **Select All**, and **Delete Selected (N)** powered by `POST /api/v1/inventory/bulk-delete`.
4. **Operating Expenses (`owner-expenses`):** Search, Category & Date Range filters with live filtered total, row checkboxes, **Select All**, and **Delete Selected (N)** powered by `POST /api/v1/expenses/bulk-delete`.
5. **Includes all v6.8 fixes:** Profit & Analytics (`/reports/profit-summary`), About Page Builder, Menu Edit Modal, mobile/tablet sidebar drawer, and IPv4 Telegram Bot photo & alert delivery.
