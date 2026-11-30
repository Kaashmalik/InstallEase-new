# InstalEase Setup Guide

## Current setup — 30 November 2026

Use Node **24.x**, npm, and the committed `package-lock.json`. The application lives in the repository's `instalease/` directory. Local checks do not certify hosted authentication, database policies, or real-money workflows.

See the [dated delivery plan](./docs/DELIVERY_PLAN_2026-11-30.md), [Phase 1 discovery](./docs/PHASE_1_DISCOVERY.md), and [database guide](./supabase/README.md). The structure and feature notes below are a historical overview, not a verified release manifest.

## 📁 Project Structure

```
instalease/
├── src/
│   ├── app/                    # Next.js App Router pages
│   │   ├── auth/
│   │   │   ├── login/page.tsx  # Login page
│   │   │   └── signup/page.tsx # Signup page
│   │   ├── dashboard/page.tsx  # Dashboard page
│   │   ├── layout.tsx          # Root layout with providers
│   │   └── page.tsx            # Home page (redirects)
│   ├── components/
│   │   ├── auth/
│   │   │   ├── Login.tsx       # Login component
│   │   │   └── Signup.tsx     # Signup component
│   │   └── ui/                 # shadcn/ui components
│   ├── lib/
│   │   ├── supabase/
│   │   │   ├── client.ts       # Client-side Supabase client
│   │   │   └── server.ts       # Server-side Supabase client
│   │   └── utils.ts            # Utility functions
│   ├── providers/
│   │   ├── AuthProvider.tsx    # Auth state provider
│   │   └── QueryProvider.tsx   # React Query provider
│   ├── store/
│   │   └── auth-store.ts       # Zustand auth store
│   ├── proxy.ts                # Request authentication/navigation safeguard
│   └── __tests__/              # Unit tests
├── supabase/
│   └── migrations/
│       └── 20261130120000_phase1_security_hardening.sql  # Requires existing schema
├── e2e/                         # Playwright E2E tests
├── jest.config.js               # Jest configuration
├── playwright.config.ts         # Playwright configuration
└── env.example                  # Environment variables template
```

## 🚀 Quick Start

### 1. Install Dependencies

From a new checkout:

```bash
git clone https://github.com/Kaashmalik/InstallEase-new.git
cd InstallEase-new/instalease
npm ci
```

For an existing checkout, enter `instalease/` before running npm commands. Confirm `node --version` reports 24.x; `.nvmrc` declares the target but does not install Node.

### 2. Set Up Environment Variables
```bash
cp env.example .env.local
```

Edit `.env.local` and add your Supabase credentials:
- Get your Supabase URL and keys from: https://app.supabase.com/project/_/settings/api
- Add `NEXT_PUBLIC_SUPABASE_URL`
- Add `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- Optionally add `SUPABASE_SERVICE_ROLE_KEY` (for server-side operations)

### 3. Review Database Prerequisites

1. Use a separate, authorized staging project with synthetic test records.
2. Follow [the database guide](./supabase/README.md), beginning with backup and deployed-schema discovery.
3. **Do not run `legacy-sql/` against a real database.** It contains destructive reset scripts.
4. The current timestamped migration assumes existing tables; a reviewed fresh-database baseline is still required.
5. Until that baseline and the application/schema mismatch are resolved, an empty Supabase project is not a working end-to-end environment.

### 4. Run Development Server
```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## 🧪 Testing

### Unit Tests
```bash
npm run test              # Run tests once
npm run test:watch        # Watch mode
npm run test:coverage     # With coverage
```

Before submitting code, also run:

```bash
npm run lint
npm run type-check
npm run build
```

### E2E Tests
```bash
npx playwright install chromium
npm run test:e2e -- --project=chromium
npm run test:e2e:ui       # Interactive UI mode
```

Use isolated non-production Supabase configuration. Authenticated customer tests still need seeded users/login fixtures. The full Playwright configuration includes other browser projects, whose binaries must be installed separately. Never point these tests at production.

## 📝 Key Features Implemented

### ✅ Authentication
- Email/password and phone/password authentication
- Session management with automatic refresh
- Protected routes via middleware
- Role-based access control (RBAC)

### ✅ Multi-Tenancy
- Shop isolation via Row Level Security (RLS)
- User profiles with shop associations
- Role-based permissions (admin, shop_owner, sales_rep, etc.)

### ✅ State Management
- Zustand for global auth state
- TanStack Query for server state
- React Context for providers

### ✅ UI Components
- shadcn/ui components (Button, Input, Card, Form, Label)
- Responsive design with Tailwind CSS
- Mobile-first approach

### ✅ Testing Infrastructure
- Jest for unit tests
- Playwright for E2E tests
- Sample tests included

## 🔐 Authentication Flow

1. User visits `/auth/login` or `/auth/signup`
2. Supabase Auth handles authentication
3. User profile is created/updated in `users` table
4. Session stored in Zustand store
5. Middleware protects routes based on auth status and role
6. Authenticated users redirected to `/dashboard`

## 📊 Database Schema

The database includes:
- **shops**: Tenant information
- **users**: User profiles with roles
- **customers**: Customer data (CNIC, contact info)
- **guarantors**: Guarantor details
- **contracts**: Installment agreements
- **installments**: Payment schedules
- **payments**: Transaction records
- **reminders_log**: Notification logs
- **late_fees**: Late fee tracking

Checked-in schemas include RLS definitions, but the deployed policies, grants, and tenant isolation must be inspected and tested independently.

## 🛠️ Next Steps

### Phase 2: Core Features (To Implement)
- [ ] Customer & Guarantor Management UI
- [ ] Installment Applications & Contracts
- [ ] Payment Integration (JazzCash, EasyPaisa, Raast ID)
- [ ] OCR for CNIC verification
- [ ] Automated Reminders (SMS/WhatsApp/Email)

### Phase 3: Polish (To Implement)
- [ ] Advanced Dashboards
- [ ] Analytics & Reporting
- [ ] Real-time Updates
- [ ] UI/UX Refinements

## 📚 Documentation

- All code includes JSDoc comments
- TypeScript types for type safety
- Component-level documentation
- README.md for project overview

## 🐛 Troubleshooting

### Build Errors
- Ensure `.env.local` exists with valid Supabase credentials
- Run `npm ci` to reproduce the committed dependencies

### Database Errors
- Compare the deployed schema with the [Phase 1 inventory](./docs/PHASE_1_DISCOVERY.md); do not rerun historical reset scripts
- Check RLS policies are enabled
- Ensure user has proper permissions

### Authentication Issues
- Check Supabase Auth is enabled in dashboard
- Verify email/password provider is enabled
- Check environment variables are correct

## 📞 Support

For issues or questions:
- Email: support@maliktech.com
- Documentation: https://docs.instalease.com

---

**Project status, 30 November 2026:** delivery Phase 1 in progress. Schema discovery, financial-policy approval, and release acceptance remain open.

