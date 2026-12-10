# InstalEase — Project Overview

## Project Name / Title

**InstalEase** — Streamline Your Installment Business

---

## Short Description

InstalEase is a multi-tenant SaaS platform for managing installment plans in retail businesses (home appliances, mobile phones, electronics, furniture). It enables shop owners to track contracts, payments, and customers — all from a single dashboard with real-time analytics.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | Next.js 16 (React 19), TypeScript, Tailwind CSS v4 |
| **UI Components** | shadcn/ui (Radix UI primitives) |
| **State Management** | Zustand (global), TanStack Query v5 (server state) |
| **Backend / Database** | Supabase (PostgreSQL, Auth, Storage, Realtime) |
| **Authentication** | Supabase Auth + Row Level Security (RLS) |
| **Charts / Analytics** | Recharts |
| **Forms** | React Hook Form + Zod validation |
| **Notifications** | Twilio (SMS/WhatsApp), Nodemailer (Email) |
| **PDF Generation** | pdf-lib |
| **OCR** | Tesseract.js |
| **Error Monitoring** | Sentry |
| **Testing** | Jest (unit), Playwright (E2E), Artillery (load) |
| **CI/CD** | GitHub Actions |
| **Deployment** | Vercel |
| **Responsive** | React Responsive (mobile-first) |

---

## Live URL

**Deployed:** [https://instalease.mtkcodex.tech](https://instalease.mtkcodex.tech)

---

## GitHub Repo

**Public:** [https://github.com/Kaashmalik/MTK-instalease](https://github.com/Kaashmalik/MTK-instalease)

---

## Key Highlights / Features

1. **Multi-Tenant Architecture with Enterprise Security** — One platform serves unlimited shops, each with complete data isolation via PostgreSQL Row Level Security (RLS) and 6-tier role-based access control (super_admin → customer).

2. **Real-Time Dashboard & Analytics** — Live-updating dashboards powered by Supabase Realtime subscriptions, with interactive charts (line, bar, pie) for revenue tracking, contract status distribution, and payment method breakdowns.

3. **End-to-End Installment Workflow** — Full lifecycle management: customer onboarding with CNIC verification → contract creation → automated installment scheduling → payment recording with receipt generation → guarantor management → overdue/late-fee tracking.

4. **SaaS Subscription Model with Super Admin Portal** — Tiered plans (Basic, Professional, Enterprise), multi-step shop registration with payment slip upload and manual verification, and a centralized Super Admin dashboard for platform-wide management.

---

## SaaS Details

- **Business Model:** Subscription-based SaaS — shops pay monthly/annual plans to use the platform
- **Plans:** Basic, Professional, Enterprise
- **Onboarding Flow:** Multi-step shop registration → plan selection → payment slip upload → admin verification → account activation
- **Platform Roles:**
  - `super_admin` — Platform-wide management, approves shops, verifies payments
  - `admin` — Shop administration
  - `shop_owner` — Shop management and analytics
  - `credit_manager` — Credit operations
  - `sales_rep` — Sales operations (limited dashboard view)
  - `customer` — Customer portal access

---

## Developer Information

- **Developed by:** MALIK TECH (MTKCODEX.SITE)
- **Developer:** Malik Kashif
- **Website:** [https://mtkcodex.tech](https://mtkcodex.tech)
- **Email:** contact@mtkcodex.tech
- **GitHub:** [@Kaashmalik](https://github.com/Kaashmalik)
- **Version:** 1.1.0
- **License:** Proprietary

---

## Project Phases Completed

| Phase | Focus | Status |
|---|---|---|
| Phase 1 | Foundation — Auth, RLS, multi-tenancy, responsive design | ✅ Complete |
| Phase 2 | Core Features — Customers, contracts, installments, payments, guarantors | ✅ Complete |
| Phase 3 | Advanced — Super Admin, shop applications, subscriptions, notifications, themes | ✅ Complete |
| Phase 4 | Production Ready — Security hardening, RBAC, storage, error handling, deployment | ✅ Complete |

---

## Database Schema (Key Tables)

- **shops** — Shop/tenant information
- **users** — User profiles with roles and shop associations
- **customers** — Customer information
- **guarantors** — Guarantor details
- **contracts** — Installment contracts
- **installments** — Payment schedule
- **payments** — Payment transactions
- **reminders_log** — Notification logs
- **late_fees** — Late fee tracking

All tables have RLS enabled for data isolation between shops.

---

## Repository Structure

```
.
├── .github/workflows/      CI pipeline (lint, type-check, tests, build)
├── instalease/             Next.js application
│   ├── src/                App source (app router, components, lib, hooks)
│   ├── public/             Static assets
│   ├── supabase/
│   │   ├── migrations/         Active database migrations (applied by Supabase CLI)
│   │   ├── functions/          Edge functions
│   │   ├── tests/              Database tests
│   │   └── legacy-sql/         Archived SQL from the original schema (never run)
│   ├── e2e/                Playwright end-to-end tests
│   ├── load-tests/         Artillery load tests
│   ├── scripts/            Smoke and production verification scripts
│   └── env.example         Environment variable template
├── docs/
│   ├── setup/              Environment, auth, email, Supabase and realtime setup
│   ├── deployment/         Deployment guides
│   ├── product/            Roadmap, product blueprint, beta testing
│   └── security/           Security audit checklist
└── CHANGELOG.md
```

## Getting Started

```bash
cd instalease
cp env.example .env.local   # fill in Supabase URL and keys
npm ci
npm run dev
```

See [instalease/README.md](instalease/README.md) for full developer documentation and
[docs/setup/SETUP.md](docs/setup/SETUP.md) for detailed setup.
