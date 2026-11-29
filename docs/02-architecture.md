# GymFlow — Architecture (Phase 1)

## 1. System overview

```mermaid
flowchart LR
  subgraph Clients
    W[Owner/Staff Web<br/>Next.js + TS]
    A[Member Android<br/>Kotlin + Compose]
    S[Super Admin<br/>same Next.js app, /admin]
  end
  W & S -->|HTTPS JSON + JWT| API
  A -->|HTTPS JSON + JWT| API
  subgraph Backend [Go services - one repo, two binaries]
    API[api: REST, OpenAPI,<br/>auth, RBAC, tenant scope]
    WK[worker: scheduler +<br/>notification dispatcher]
  end
  API --> PG[(PostgreSQL 16<br/>RLS per gym)]
  WK --> PG
  API --> R[(Redis<br/>rate limit, OTP, QR nonces)]
  WK --> R
  WK --> FCM[Firebase Cloud Messaging]
  WK --> MAIL[Email provider<br/>SES / SMTP]
  WK -.optional.-> WA[WhatsApp BSP]
  API --> OBJ[(S3 / GCS<br/>logos, photos, receipts)]
```

**Why two binaries, one codebase:** the API stays stateless and horizontally scalable; the worker owns time-based jobs so reminders never depend on a phone being online. Both share the domain packages.

## 2. Backend (Go) layout

```
services/api/
  cmd/api/main.go          # HTTP server
  cmd/worker/main.go       # scheduler + dispatcher
  internal/
    platform/              # config (env), logger (slog JSON), db pool, redis, http middleware
    auth/                  # JWT access (15 min) + rotating refresh (30 d, hashed in DB), OTP provider iface
    tenancy/               # resolves gym from token claim + X-Gym-ID, sets `app.gym_id` for RLS
    rbac/                  # permission map, middleware `Require(perm)`
    members/ plans/ memberships/ payments/ attendance/ notifications/ announcements/ platformadmin/
       handler.go service.go repo.go (sqlc-generated queries) *_test.go
  migrations/              # golang-migrate SQL files
  openapi/openapi.yaml
```

Key libraries: `chi` router, `pgx/v5`, `sqlc`, `golang-migrate`, `go-playground/validator`, `firebase.google.com/go/v4/messaging`, `testcontainers-go` for integration tests.

## 3. Tenant isolation (defence in depth)

1. **Token** carries `sub` (user id). Every gym-scoped request sends `X-Gym-ID`; middleware verifies the user has a role in that gym (cached 60 s in Redis) and loads permissions.
2. **Repository layer** requires a `TenantCtx{GymID}` argument — there is no query function without it; every SQL statement includes `gym_id = $1`.
3. **PostgreSQL RLS**: each tenant table has `USING (gym_id = current_setting('app.gym_id')::uuid)`. The API connects as role `gymflow_app` (no `BYPASSRLS`); each transaction runs `SET LOCAL app.gym_id = …`.
4. Composite foreign keys `(gym_id, member_id)` prevent cross-gym references even through bugs.
5. Super-admin endpoints use a separate role `gymflow_platform` and read **aggregate views** only.
6. Integration tests: a test suite seeds two gyms and asserts every endpoint returns 404 for the other gym's IDs.

## 4. Expiry reminder pipeline (core)

```mermaid
sequenceDiagram
  participant Cron as worker: planner (every 15 min)
  participant DB as PostgreSQL
  participant D as worker: dispatcher
  participant P as FCM / Email
  Cron->>DB: for each gym where local time passed 06:00:<br/>find memberships with effective_end in [today-7, today+7]
  Cron->>DB: INSERT notification_jobs ... ON CONFLICT (idempotency_key) DO NOTHING
  D->>DB: SELECT ... WHERE status='pending' AND scheduled_for<=now()<br/>FOR UPDATE SKIP LOCKED LIMIT 100
  D->>DB: re-check latest membership (renewed? frozen? archived? opted out?)
  alt still relevant
    D->>P: send
    P-->>D: ok / transient error / permanent error
    D->>DB: UPDATE job status, attempts, next_attempt_at (exp. backoff), INSERT notification_logs
  else no longer relevant
    D->>DB: status='skipped', skip_reason
  end
```

- **Idempotency key**: `membership_id:effective_end:stage:channel:recipient`. Unique index guarantees a stage is sent at most once even if the planner runs twice or two workers race. Including the effective end date means a freeze (which moves expiry) produces fresh jobs while the old ones are skipped with reason *Expiry moved*.
- **Scheduled time** = `(effective_end − stage days)` at the gym's configured send hour in the gym's timezone, stored as `timestamptz`.
- **Retry**: transient errors (HTTP 5xx, 429, timeouts, `UNAVAILABLE`) → backoff 1 m, 5 m, 30 m, max 4 attempts. Permanent (`UNREGISTERED` token, invalid email) → `failed`, token deactivated.
- **Preferences**: `notification_preferences` per gym (stages, channels, send hour, staff digest) and per member (opt-out of non-essential = post-expiry follow-ups & marketing). Expiry notices are service messages and remain enabled.

## 5. QR check-in (anti-replay)

- Member app requests a **short-lived token** from the API: `v1.<gym_id>.<member_id>.<window>.<nonce>.<HMAC-SHA256(gym_secret, …)>`, window = 30 s; app refreshes it continuously (also works offline for one window using a per-device key — Phase 6 decision).
- Scanner (staff web/tablet) posts token → server verifies HMAC with the gym's secret, gym matches the staff's tenant, window within ±1, nonce unused (`SETNX qr:nonce:<n>` TTL 90 s in Redis), member eligible, not within duplicate window. Client-generated QR alone is never trusted.

## 6. Web app (Next.js) layout

```
apps/web/src/
  app/(auth)/login         # demo account picker → later OTP/password
  app/(app)/dashboard|members|members/[id]|memberships|payments|attendance|notifications|reports|settings|admin
  app/receipt/[id]         # printable receipt (no app chrome)
  components/              # AppShell, UI kit, charts, modals
  lib/
    types.ts               # mirrors API DTOs
    dates.ts money.ts      # timezone-safe date-only maths, money in minor units
    domain.ts              # pure business rules (shared semantics with Go service)
    rbac.ts                # permission map (mirrors server)
    store.tsx              # Phase 2: in-browser demo store (localStorage). Phase 3+: swapped for API client
    seed.ts                # deterministic realistic demo data, 3 gyms
```

In Phase 2 the browser store plays the API's role so every button works. Every read goes through `scoped(state, gymId)`, which mirrors the server's tenant filter. In Phase 3 `store.tsx` actions are replaced with calls to the REST API; component code stays the same.

## 7. Android (Phase 7)

`app/` (Compose UI, navigation) · `feature-*` modules · `core-domain` (use cases) · `core-data` (Retrofit + Kotlinx serialization, Room cache, repositories) · `core-security` (EncryptedDataStore / Android Keystore for tokens). MVVM with `StateFlow` UI state, Hilt DI, WorkManager **only** for refreshing cache — reminders come from the server via FCM.

## 8. Deployment

Docker images: `gymflow-web` (Next standalone), `gymflow-api`, `gymflow-worker`. `docker-compose.yml` for local (Postgres, Redis, MinIO, Mailpit). Config purely via env vars (`DATABASE_URL`, `REDIS_URL`, `JWT_SIGNING_KEY`, `FCM_CREDENTIALS_JSON`, …); secrets from the cloud secret manager in staging/prod. Structured JSON logs with `request_id`, `gym_id`, `user_id`.

## 9. Repository structure

```
gymflow/
  apps/web/            # Next.js owner/staff/admin app  (Phase 2 — done)
  apps/android/        # Kotlin member app             (Phase 7)
  services/api/        # Go API + worker               (Phase 3–6)
  deploy/              # docker-compose, Dockerfiles, k8s later (Phase 8)
  docs/                # requirements, architecture, ERD, API contracts, milestones
```
