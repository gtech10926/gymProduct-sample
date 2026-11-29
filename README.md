# GymFlow by G-TECH

Multi-tenant gym management SaaS: members, memberships and renewals, payments, attendance (with secure QR), automatic expiry reminders, reports, and a G-TECH platform console. An Android member app comes in Phase 7.

## Status

| Phase | What | Where |
|---|---|---|
| 1 ✅ | Requirements, architecture, ERD, API contracts, milestones | [`docs/`](docs) |
| 2 ✅ | Web app (Next.js + TypeScript), every primary screen working on realistic demo data | [`apps/web`](apps/web) |
| 3–8 | Go API + PostgreSQL, scheduler/FCM worker, QR service, Android app, Docker deployment | see [`docs/05-milestones.md`](docs/05-milestones.md) |

## Live demo

**https://gtech10926.github.io/gymProduct-sample/** is deployed automatically by [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) on every push to `main`. The workflow runs the tests, builds a static export (`GITHUB_PAGES=true`, `BASE_PATH=/gymProduct-sample`), and publishes it to GitHub Pages.

One-time setup: **repo Settings → Pages → Build and deployment → Source: GitHub Actions**. On the free plan, Pages requires the repository to be public.

To preview the static build locally: `cd apps/web && GITHUB_PAGES=true BASE_PATH=/gymProduct-sample npx next build`, then serve `out/` under `/gymProduct-sample/`.

## Run the web app locally

Requires Node.js 18.18+ (20 LTS recommended).

```bash
cd apps/web
npm install
npm run dev          # http://localhost:3000
```

Other scripts: `npm test` (domain unit tests), `npm run typecheck`, `npm run build && npm start` (production build).

Pick a demo account on the sign-in page:

| Account | Shows |
|---|---|
| **Alex Sharma** — owner of FitZone (Pune) and IronCore (Bengaluru) | Full owner experience, gym switcher (tenant isolation) |
| **Ravi Verma** — front-desk staff at FitZone | Role-based access: no refunds, settings, reports or exports |
| **Sara Al Mansoori** — owner of Pulse Athletics (Dubai) | Another timezone and currency (AED), multi-branch |
| **G-TECH Admin** — platform super admin | Gyms, SaaS plans, feature flags, delivery health, support, audit log — aggregates only |

Demo data is generated in the browser (deterministic seed, ~480 members across 4 gyms with 45 days of attendance, payments and reminder history) and stored in `localStorage`. Use **user menu → Reset demo data** to start over.

## What works in the web app

- **Dashboard**: 10 KPIs, quick actions (add member, collect payment, mark attendance, renew), expiry alert tiles (today / ≤3 days / ≤7 days / expired) that open the filtered member list, follow-up list, and revenue, registration, plan-distribution and attendance charts.
- **Members**: search, filters, sorting and pagination, all kept in the URL. Duplicate-phone policy (block, warn or allow). Detail page with membership history, payments, attendance heat-strip and streak, reminder log, activity log, and a digital card with a rotating QR.
- **Memberships & plans**: renewals, upgrades and downgrades are new records (history is never overwritten). Overlaps are prevented. Freezes extend expiry. Grace period. Correct month-end and leap-year dates. Plan editor.
- **Payments**: cash, UPI, card, bank and online. Full or partial payments with outstanding balances. Idempotent submits (no double-charge on a double-click). Printable receipts. Refunds are separate adjustment records; the original payment is never edited.
- **Attendance**: manual check-in with an eligibility check and a duplicate window. QR check-in with an HMAC-signed, gym-scoped, 30-second rotating token and replay protection. Works with USB/Bluetooth scanners. Daily report.
- **Reminders**: a scheduler plans and dispatches reminders 7, 3 and 1 days before expiry, on expiry day, and as an optional follow-up. It re-checks the latest state before each send (renewed, frozen, opted out, archived). Each job has an idempotency key. Delivery log, retry for temporary failures, and announcements.
- **Reports**: monthly revenue, daily collections by method, memberships sold and daily attendance, with CSV export (protected against spreadsheet formula injection).
- **Settings**: gym profile, timezone, currency, hours, membership rules, reminder stages, channels and send time, staff and roles, branches, subscription.

## Project layout

```
apps/web/src/
  app/            routes: login, (app)/dashboard|members|members/view?id=|memberships|payments|attendance|notifications|reports|settings|admin, receipt?id=
  components/     AppShell, UI kit, modals (all write actions), charts, QR
  lib/
    types.ts      entities mirroring the PostgreSQL schema
    dates.ts      timezone-safe date-only maths (membership end dates, gym-local "today")
    domain.ts     business rules — tenant scope, renewals, freezes, payments, check-in, reminder planner/dispatcher
    selectors.ts  dashboard/report read models, CSV
    store.tsx     Phase 2 in-browser "API" (atomic: mutations run on a draft and commit only if no rule fails)
    seed.ts       deterministic demo data
    rbac.ts       permission map (mirrors the server)
    qr.ts         signed QR tokens (moves server-side in Phase 6)
docs/             Phase 1 design documents
```

In Phase 4 the `run(...)` calls in `store.tsx` are replaced by REST calls to the Go API. `domain.ts` serves as the executable spec for the server rules.

## Security notes for the demo

The demo has no real authentication. All data stays in your browser. The QR secret is a demo constant. Production behaviour (JWT + refresh rotation, PostgreSQL row-level security per gym, Redis nonce store, secrets from env/secret manager) is specified in [`docs/02-architecture.md`](docs/02-architecture.md) and implemented in Phases 3–6.
