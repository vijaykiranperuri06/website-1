# Saffron & Slate — Complete Restaurant Management System

A modern, full-stack, role-based Restaurant Management System built strictly around the workflow defined in [prompt.md](./prompt.md).

> **Important Business Rule:** Customers can scan table QR codes to browse the digital menu, **but cannot place online orders, add to cart, or check out from their phones**. Only assigned **Captains** enter orders into the system.

## Quick Start

```bash
# Install dependencies (already installed)
npm install

# Run production build (builds dist/)
npm run build

# Start the integrated full-stack server (API + built UI + SQLite)
npm start
# Open http://localhost:3001
```

For production, set `RMS_SECRET` to a securely generated random value in the server environment. Development runs generate an ephemeral secret automatically, so sessions will be invalidated when the server restarts.

For live frontend development:
```bash
npm run dev
# Frontend: http://localhost:5173 (proxies /api to :3001)
```

Reset & re-seed the demo database:
```bash
npm run seed
```

Run the automated end-to-end workflow test suite:
```bash
npm run typecheck
npm run build
# (See scripts/e2e-test.mjs)
```

## Demo Staff Accounts

Password for all demo accounts: **`Welcome@123`**

| Role | Username | Assignment |
| --- | --- | --- |
| **Admin / CEO** | `admin` | Corporate Office (Full Access) |
| **Restaurant Manager** | `manager`, `manager2` | Daily Operations & Oversight |
| **Captain** | `captain1` | Main Dining Hall (T-01 to T-06) |
| **Captain** | `captain2` | Garden Courtyard (T-07 to T-10) |
| **Captain** | `captain3` | Rooftop Lounge (T-11 to T-14) |
| **Steward** | `steward1` | Main Dining Hall |
| **Steward** | `steward2` | Garden Courtyard & Rooftop Lounge |
| **Kitchen (Chinese)** | `kitchen_chinese` | Chinese Department KOTs Only |
| **Kitchen (South Indian)** | `kitchen_south` | South Indian Department KOTs Only |
| **Kitchen (North Indian)** | `kitchen_north` | North Indian Department KOTs Only |
| **Kitchen (Tandoori)** | `kitchen_tandoori` | Tandoori Department KOTs Only |
| **Kitchen (Pantry)** | `kitchen_pantry` | Pantry Department KOTs Only |
| **Pickup Boy** | `pickup1`, `pickup2` | Cross-department Pickup & Table Delivery |

## Public Guest Routes (No Login Required)

- **Digital QR Menu (View-Only):** `/menu/browse` or `/menu/<qr_token>`
- **Post-Billing Feedback & Loyalty Points:** `/feedback/<feedback_token>` (generated automatically when a bill is raised)

## Architecture

- **Backend:** Node.js + Express 5 + built-in `node:sqlite` (`data/restaurant.db`) + Server-Sent Events (SSE) for real-time updates across all dashboards.
- **Auth & RBAC:** `scrypt` salted password hashing + HMAC-SHA256 signed session tokens with strict server-side role, section, and kitchen-department isolation.
- **Automation:** Multi-department KOT routing, real-time status propagation, POS sync adapter + audit logs, WhatsApp notification outbox (sandbox & webhook ready), configurable loyalty points & tier engine, and immutable manager/system activity logs.
- **Frontend:** React 19 + TypeScript + Tailwind CSS v4 + Recharts + Lucide icons.
- **Reports:** All 16 required operational, sales, team, guest, and audit reports with date filters, search, sorting, visual charts, and CSV export.
