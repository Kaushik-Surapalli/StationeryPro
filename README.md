# StationeryPro — Smart Stationery Shop Management System

**StationeryPro** is a full-stack retail POS and shop management platform built for small and medium-sized stationery shops in India. It replaces manual registers with GST-compliant billing, real-time inventory control, customer credit ledgers, supplier purchase tracking, expense management, and **cryptographically verified digital payment confirmation** designed to prevent payment-screenshot fraud.

---

## Key Features

1. **Anti-Screenshot Payment Verification Center**
   - Digital payments (`UPI`, `CARD`, and the digital leg of `SPLIT` bills) **never** start as `SUCCESSFUL`.
   - Generating a QR code or initiating a payment always sets status to `PENDING`.
   - Backend endpoint `POST /api/payments/webhook` validates raw request bytes using **HMAC-SHA256** (`crypto.timingSafeEqual`).
   - **Idempotent event processing**: Duplicate webhooks are safely ignored via unique `eventId`.
   - **Exact paise-level amount & currency checks**: Short-paid or mismatched webhooks are flagged as `MANUAL_REVIEW` and trigger alerts.
   - Modular provider layer supports **Razorpay** (official Orders + Webhooks API) and a clearly labelled **SANDBOX** mode with a real HMAC-signed webhook simulator.

2. **All 17 Functional Modules**
   - Login (with Password Reset flow), Dashboard (live DB KPIs & Recharts), Fast POS & Billing, Products (CRUD + CSV Import/Export), Categories, Inventory (valuation, low-stock alerts, audited stock movements), Transactions (A4 & 80mm thermal GST invoice printing, cancel & refund), Payment Verification, Customers, Credit Management, Suppliers, Purchases (with automatic stock receipt), Expenses, Reports & Analytics (Gross vs Net Profit distinction, CSV/Excel export, print), Notifications (deduplicated), Settings (GSTIN, invoice prefix, backup JSON export), and User Management (RBAC permissions + Audit Logs).

3. **Monetary Accuracy & Database Safety**
   - All monetary columns are stored as **integer paise** (`₹1.00 = 100 paise`) to eliminate IEEE-754 floating-point errors.
   - Sales, stock deductions, invoice numbering, and credit ledger updates execute inside atomic **Prisma database transactions**.
   - Idempotency keys (`Idempotency-Key`) prevent double-billing or duplicate stock deduction on retry/refresh.
   - Negative stock is blocked by default unless explicitly enabled by an Owner.

---

## Demo Accounts (Seeded)

| Role | Email | Password | Access |
| :--- | :--- | :--- | :--- |
| **Owner** | `owner@stationerypro.in` | `Owner@123` | Full access (all 17 modules, settings, users, refunds, reconciliation) |
| **Cashier** | `cashier@stationerypro.in` | `Cashier@123` | POS, products, inventory, transactions, payments, customers, notifications |

> **Security Note:** Change these credentials immediately before deploying to production.

---

## Quick Start (Local Development)

### Prerequisites
- Node.js 20+ and npm

### Setup & Run
```bash
# 1. Install dependencies, push schema, and seed demo data
npm run setup

# 2. Start backend API (http://localhost:4000)
npm run dev:server

# 3. In a second terminal, start frontend (http://localhost:5173)
npm run dev:client
```

### Single-Port Production Build
```bash
npm run build
npm start
# Opens full app + API on http://localhost:4000
```

---

## Automated Testing

Run the full automated QA, business logic, payment-verification, and security test suite:

```bash
npm test
```

Tested scenarios include:
- Authentication (401 on missing/invalid JWT, invalid password rejected)
- RBAC enforcement (Cashier blocked with 403 from Owner settings, users, expenses, reports)
- Cash sale + accurate stock deduction + idempotent duplicate-sale retry protection
- Negative stock prevention
- **UPI payment security:** always starts `PENDING`, invalid HMAC signature rejected (`401`), short-paid amount mismatch flagged `MANUAL_REVIEW`, valid HMAC + exact amount marks `SUCCESSFUL`, duplicate webhook safely ignored
- Unauthorized customer blocked from credit sales (`403`)
- Authorized credit sale + repayment balance accuracy
- Supplier purchase receipt updating inventory
- Reports profit calculation & invoice cancellation stock restoration
- Settings endpoint never leaks backend secrets

---

## Switching to PostgreSQL (Production)

Local development uses **SQLite** via Prisma ORM for zero-config reliability. To deploy with **PostgreSQL**:

1. Start PostgreSQL (e.g. `docker compose up -d` using the included `docker-compose.yml`).
2. Copy `server/.env` from `.env.example` and set:
   ```env
   DATABASE_URL="postgresql://stationerypro:stationerypro_change_me@localhost:5432/stationerypro?schema=public"
   ```
3. In `server/prisma/schema.prisma`, change `provider = "sqlite"` to `provider = "postgresql"`.
4. Run:
   ```bash
   npx prisma generate
   npx prisma db push
   npm run db:seed
   ```

---

## Configuring Live Razorpay Payments

By default, StationeryPro runs in **SANDBOX** mode (zero credentials needed). To switch to Razorpay:

1. Complete Razorpay merchant KYC and obtain API keys from **Razorpay Dashboard → Settings → API Keys**.
2. Create a webhook pointing to `https://<your-domain>/api/payments/webhook` for events `payment.captured`, `payment.failed`, `qr_code.credited`, and `refund.processed`.
3. Set these variables in `server/.env` (never expose them in the frontend):
   ```env
   PAYMENT_PROVIDER="RAZORPAY"
   PAYMENT_MODE="LIVE"
   RAZORPAY_KEY_ID="rzp_live_..."
   RAZORPAY_KEY_SECRET="..."
   RAZORPAY_WEBHOOK_SECRET="..."
   ```

---

## Core REST API Reference

| Module | Endpoints |
| :--- | :--- |
| Auth | `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/auth/change-password`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password` |
| Dashboard | `GET /api/dashboard` |
| Categories | `GET /api/categories`, `POST /api/categories`, `PUT /api/categories/:id`, `DELETE /api/categories/:id` |
| Products | `GET /api/products`, `POST /api/products`, `PUT /api/products/:id`, `DELETE /api/products/:id`, `GET /api/products/export/csv`, `POST /api/products/import/csv` |
| Inventory | `GET /api/inventory`, `GET /api/inventory/movements`, `POST /api/inventory/adjust` |
| Sales / POS | `GET /api/sales`, `GET /api/sales/:id`, `POST /api/sales`, `POST /api/sales/:id/cancel`, `POST /api/sales/:id/refund` |
| Payments | `GET /api/payments`, `GET /api/payments/:id`, `GET /api/payments/provider-info`, `POST /api/payments/webhook`, `POST /api/payments/:id/verify`, `POST /api/payments/:id/sandbox-simulate`, `POST /api/payments/:id/reconcile` |
| Customers & Credit | `GET /api/customers`, `GET /api/customers/:id`, `POST /api/customers`, `PUT /api/customers/:id`, `POST /api/customers/:id/repay` |
| Suppliers | `GET /api/suppliers`, `GET /api/suppliers/:id`, `POST /api/suppliers`, `PUT /api/suppliers/:id`, `POST /api/suppliers/:id/pay` |
| Purchases | `GET /api/purchases`, `POST /api/purchases`, `POST /api/purchases/:id/receive` |
| Expenses | `GET /api/expenses`, `POST /api/expenses`, `DELETE /api/expenses/:id` |
| Reports | `GET /api/reports/summary`, `GET /api/reports/export/sales` |
| Notifications | `GET /api/notifications`, `POST /api/notifications/:id/read`, `POST /api/notifications/read-all` |
| Settings & Backup | `GET /api/settings`, `PUT /api/settings`, `GET /api/settings/backup` |
| Users & Audit | `GET /api/users`, `POST /api/users`, `PUT /api/users/:id`, `GET /api/users/audit-logs` |

---

## Known Limitations

- **Live UPI / Razorpay verification** requires real merchant API keys and a publicly reachable HTTPS webhook URL. Without those keys, the app runs transparently in **SANDBOX** mode.
- **Email delivery for password resets** returns a dev reset token in non-production environments; connect SMTP (e.g., Nodemailer/SES) for production emails.
- **Local database default** is SQLite for zero-config reliability; switch to PostgreSQL for multi-terminal concurrent production deployments.
