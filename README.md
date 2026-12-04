# Kamong (កម្ម៉ង់) — Full-Stack Multi-Tenant Restaurant SaaS

**Team:** Mut Soriya (WEP A 2027, ID: 050) & Chit Ta  
**Stack:** Node.js + Express REST API • PostgreSQL (ACID Transactions & `NUMERIC(12,2)`) • Modern HTML5 / Tailwind CSS / Chart.js / Lucide Icons / Modular ES6 Fetch Frontend

---

## Features Overview

### 1. Customer & SaaS Website (`/`)
- **Multi-Tenant Restaurant Switcher** (`?restaurant=kamong-bistro` or `?restaurant=mekong-noodle`)
- **Home Page**: 2D animated restaurant hero, live featured dishes, 3-step ordering flow, and SaaS subscription CTA.
- **Menu Page**: Category filters (`mains`, `drinks`, `sides`, `desserts`), search, **Dine-In** (`?table=T01` auto-detection or table selector) & **Takeaway** ordering, per-item prep notes, cart drawer, and **Live Order Status Tracker** (`pending → cooking → ready → served → paid`).
- **Services Dropdown**:
  1. **Dine-In QR Ordering** — Interactive QR table cards to test scanning directly into table menus.
  2. **Takeaway Pickup** — Fast order-ahead pickup workflow.
  3. **Table Reservation** — Reservation form persisted to PostgreSQL (`reservations`).
  4. **For Restaurants / Subscription Plans** — Starter (`$19/mo`), Pro (`$49/mo`), Enterprise (`$99/mo`) + 2-step onboarding (Register Restaurant + Simulated KHQR/Card Checkout).
- **About Page**: Dynamic restaurant story, culinary standards, and opening hours.
- **Contact Page**: Contact form persisted to PostgreSQL (`contact_messages`) for the Owner's inbox.

### 2. Staff & SaaS Role-Based Dashboard (`/dashboard.html`)
- **Subscription Enforcement**: Unsubscribed restaurants are gated until the Owner activates a package; `max_tables`, `max_staff`, Inventory, and Financial Reports are enforced on the backend API.
- **Super Admin (`super_admin`)**: Platform MRR, active subscribers, GMV, and tenant suspend/activate controls.
- **Owner (`owner`)**: Profit & Analytics (Chart.js revenue vs expenses + category breakdown), Subscription & Billing, Menu CRUD, Tables & QR Links, Staff CRUD, Inventory & Low-Stock Alerts, Operating Expenses, Reservations & Contact Inbox, Restaurant Profile Settings.
- **Cashier (`cashier`)**: Live Table Floor Plan, Open Orders POS (append/remove items, cancel, serve, discount, Cash/KHQR/Card checkout with automatic table release + printable receipt), Sales History, Reservations.
- **Kitchen (`kitchen`)**: Real-time auto-refreshing Kitchen Display System (KDS) ordered FIFO (`created_at ASC`) with prep notes and `pending → cooking → ready` transitions.

---

## Quick Start (Local Development — Windows Git Bash / macOS / Linux)

### 1. Start PostgreSQL
Either use your installed local PostgreSQL / AWS RDS, or start PostgreSQL via Docker:
```bash
docker compose up -d
```

### 2. Configure Environment Variables
```bash
cp .env.example .env
```
Edit `.env` and set your PostgreSQL `DATABASE_URL` (set `DB_SSL=true` if using AWS RDS).

### 3. Install Dependencies & Initialize Database + Demo Data
```bash
npm install
npm run db:init
```
*(Run `npm run db:reset` anytime to wipe and re-seed fresh demo data.)*

### 4. Start the Full-Stack Server
```bash
npm start
# Or for development auto-reload:
npm run dev
```

Open in your browser:
- **Customer Website:** `http://localhost:5000/`
- **QR Table Demo:** `http://localhost:5000/?restaurant=kamong-bistro&table=T01#menu`
- **Staff Role Dashboard:** `http://localhost:5000/dashboard.html`
- **API Health Check:** `http://localhost:5000/api/v1/health`

---

## Pre-Seeded Demo Accounts (Password for all: `Pass1234!`)

| Role | Email | Restaurant / Tenant | Plan |
|---|---|---|---|
| **Super Admin** | `admin@kamong.app` | Kamong SaaS Platform | All |
| **Owner** | `owner@kamong.app` | Kamong Bistro (`kamong-bistro`) | Pro ($49/mo) |
| **Cashier** | `cashier@kamong.app` | Kamong Bistro (`kamong-bistro`) | Pro ($49/mo) |
| **Kitchen** | `kitchen@kamong.app` | Kamong Bistro (`kamong-bistro`) | Pro ($49/mo) |
| **Owner (Starter)** | `mekong@kamong.app` | Mekong Noodle House (`mekong-noodle`) | Starter ($19/mo) |

---

## AWS EC2 + RDS PostgreSQL Deployment with PM2

```bash
# On Ubuntu EC2 server
npm install --production
cp .env.example .env
nano .env   # Set AWS RDS DATABASE_URL and DB_SSL=true
npm run db:init
pm2 start ecosystem.config.js
pm2 save
pm2 startup
```
