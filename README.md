# KOT Billing & Cash Reconciliation System

A production-ready Kitchen Order Ticket (KOT) Billing & Cash Reconciliation System for restaurants and cafes, engineered to eliminate **cash-collection leakage** by anchoring every rupee (QR or Cash) to an immutable KOT, tracking per-cashier shifts, and enforcing blind shift closing.

## Tech Stack
- **Frontend:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Recharts, QRCode
- **Backend:** Next.js Route Handlers (REST APIs) + Custom WebSocket Server (`ws`) for real-time KDS updates
- **Database:** PostgreSQL + Prisma ORM (strict ACID transactions for all billing, payments, and shift ledger operations)
- **Auth & RBAC:** JWT (`jose`) with HTTP-only cookies & 4-digit bcrypt-hashed PINs (`OWNER`, `MANAGER`, `CASHIER`, `WAITER`)

## Setup Instructions

1. **Start PostgreSQL** (using Docker Compose or your local PostgreSQL instance):
   ```bash
   docker compose up -d
   ```
2. **Configure Environment:**
   Copy `.env.example` to `.env` and update `DATABASE_URL` and `JWT_SECRET` if needed.
3. **Push Schema & Seed Database:**
   ```bash
   npx prisma generate
   npx prisma db push
   npm run db:seed
   ```
4. **Run Development Server (with WebSocket KDS):**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

## Demo Accounts (4-Digit PINs)
| Role | Username | PIN |
|------|----------|-----|
| Owner | `owner` | `1111` |
| Manager | `manager` | `2222` |
| Cashier | `cashier` | `3333` |
| Waiter | `waiter` | `4444` |
