# GymFlow — Product Requirements (Phase 1)

GymFlow by **G-TECH** is a multi-tenant SaaS for gyms: registrations, memberships,
renewals, payments, attendance, staff and member communication, plus an Android
app for members.

## 1. Personas & roles

| Role | Scope | Primary goals |
|---|---|---|
| **Platform super admin** (G-TECH) | Platform | Onboard gyms, manage SaaS plans/trials, feature flags, support, system & notification health. Sees **aggregates only** — never member PII or payment rows of a gym. |
| **Gym owner/admin** | One or more gyms | Grow revenue, reduce churn, see the business at a glance, configure plans/rules, manage staff. |
| **Staff / receptionist** | One gym (role per gym) | Register members, collect payments, check members in, renew quickly at the front desk. No refunds, no settings, no reports export. |
| **Member** | Own record in one or more gyms | See status/expiry, digital card + QR, pay/renew, history, announcements. |

A user can hold different roles in different gyms (`gym_user_roles`).

## 2. Key user journeys

1. **Gym onboarding** — owner signs up → creates gym (name, logo, address, timezone, currency, contact, hours) → 14-day trial on a SaaS plan → creates membership plans → invites staff.
2. **Front-desk registration** — staff searches phone (duplicate check) → creates member → picks plan & start date → records payment (full/partial) → receipt → member gets app invite.
3. **Renewal** — reminder fires (7/3/1/0 days, optional follow-up) → member renews in app or at desk → new membership row starts the day after the current one ends (or today if expired) → pending reminders for the old membership are skipped automatically.
4. **Check-in** — member shows rotating QR in app → staff scans → server validates signature, gym scope, freshness, replay, eligibility, duplicate window → attendance recorded.
5. **Owner daily review** — dashboard: collections, expiring today/3d/7d/expired, follow-ups → one click opens the filtered member list.
6. **Freeze** — owner freezes membership for travel/injury; expiry extends by frozen days; reminders are skipped while frozen.
7. **Refund/correction** — owner issues a refund adjustment linked to the original payment (original stays untouched).
8. **Platform ops** — super admin reviews trials ending, suspends non-paying gyms, toggles feature flags, inspects delivery failure rates.

## 3. Functional requirements (summary)

Detailed requirements are those in the product brief (modules A–J). Decisions made in Phase 1:

- **Membership date rule.** Date-only values in the gym's timezone. `end = start + N months − 1 day`, except when the start day does not exist in the target month (e.g. Jan 31 → Feb), in which case `end` = last day of target month. Leap years handled by the same rule (Feb 29 2028 + 12 months → ends Feb 28 2029). Custom plans use days.
- **Effective end** = `end_date + total frozen days`. A membership is *active* while `start ≤ today ≤ effective_end`, in *grace* for `grace_days` after, then *expired*.
- **History is append-only.** Renewals, upgrades and downgrades insert a new `memberships` row (`change_type`, `previous_membership_id`); nothing is overwritten.
- **Payments are immutable.** Refunds/corrections are `payment_adjustments` rows. Balance = `price − discount − Σpayments + Σrefunds`.
- **Expiry windows are cumulative**: "≤3 days" includes today; "≤7 days" includes ≤3. Members who already have a follow-on membership are not counted as expiring.
- **Duplicate members**: per-gym phone uniqueness — `strict` (block), `warn` (allow with confirmation), `off`. Phone normalised to E.164.
- **Check-in duplicate window**: configurable minutes (default 120).
- **SaaS limits**: member limit per plan is enforced when creating members; prices/limits are data, not code.

## 4. Non-functional requirements

- Tenant isolation enforced in the API layer **and** with PostgreSQL Row-Level Security as defence in depth.
- p95 API latency < 300 ms for list endpoints at 10k members/gym.
- Reminder scheduler: at-least-once execution + idempotency key ⇒ effectively-once delivery.
- Availability target 99.5% (single region initially, `ap-south-1`/`asia-south1`).
- Accessibility: WCAG 2.1 AA for the web app; full keyboard navigation.
- Privacy: DPDP Act (India) and GDPR-ready — consent for non-essential messages, export & erasure (archive + PII scrub), retention policy for logs (notification logs 180 days, audit logs 2 years).

## 5. Assumptions (please confirm or correct)

1. Launch market is India (INR, Asia/Kolkata, UPI-heavy); international gyms supported via timezone/currency per gym.
2. Member login is **phone OTP**; staff/owners use email+password or OTP. OTP provider (MSG91/Twilio/Firebase Auth) sits behind an interface.
3. One currency per gym; no multi-currency per gym.
4. Online payment gateway (Razorpay/Stripe) arrives after Phase 8 behind `PaymentProvider`.
5. WhatsApp is an optional paid provider (Meta Cloud API / BSP) — disabled by default.
6. Branches: schema and APIs carry `branch_id`; the Phase 2 UI exposes branch management but reporting is gym-level.
7. GST invoicing for SaaS billing is out of scope until billing is automated.
