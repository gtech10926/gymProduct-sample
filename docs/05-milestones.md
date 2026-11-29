# GymFlow — Implementation milestones

| Phase | Deliverable | Exit criteria | Status |
|---|---|---|---|
| 1 | Requirements, architecture, ERD, API contracts, repo structure | Docs in `docs/` reviewed | **Done** |
| 2 | Next.js web app with realistic demo data, every primary screen working | All actions work against the in-browser demo store; type-check + unit tests pass | **Done** |
| 3 | Go API skeleton, config, logging, Postgres migrations + RLS, auth (OTP/password, JWT + refresh), tenancy + RBAC middleware, OpenAPI | Cross-tenant integration test suite green | Next |
| 4 | Members, plans, memberships (renew/upgrade/freeze), payments + adjustments + receipts; web store swapped to API client | Concurrent renewal & idempotency tests green | |
| 5 | Worker: planner, dispatcher, FCM + email providers, retry/backoff, logs, preferences | Duplicate-run test proves single delivery | |
| 6 | Attendance, QR token issue/verify, Redis nonce store, duplicate window | Replay & cross-gym token tests green | |
| 7 | Android member app (Compose, MVVM, Hilt, Retrofit, EncryptedDataStore, FCM) | Login→card→QR→history on device | |
| 8 | Security review, load test, Dockerfiles + compose, CI, runbooks, docs | `docker compose up` brings up the full stack | |

## Open questions (only the essential ones)
1. OTP provider preference (MSG91 vs Twilio vs Firebase Auth)?
2. Should staff be able to apply discounts, or owners only? (Phase 2 default: both, audited.)
3. Do gyms need GST-compliant member receipts at launch (GSTIN on receipt)?
4. Hosting preference: AWS (`ap-south-1`) or GCP (`asia-south1`)?
