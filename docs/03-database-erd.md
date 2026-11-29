# GymFlow — Database design & ERD (Phase 1)

PostgreSQL 16. All PKs are `uuid` (UUIDv7 generated in Go for index locality). Every table has `created_at timestamptz not null default now()` and `updated_at timestamptz not null default now()` (trigger-maintained). Money is `bigint` in **minor units** (paise/fils) with the gym's `currency`. Calendar dates that are meaningful in gym-local time (`start_date`, `end_date`, `freeze` ranges) are `date`; instants are `timestamptz`.

## ERD

```mermaid
erDiagram
  gyms ||--o{ gym_branches : has
  gyms ||--o{ gym_user_roles : grants
  users ||--o{ gym_user_roles : holds
  gyms ||--o{ members : owns
  users |o--o{ members : "app login (optional)"
  gyms ||--o{ membership_plans : defines
  members ||--o{ memberships : has
  membership_plans ||--o{ memberships : "priced by"
  memberships ||--o{ membership_freezes : paused_by
  memberships |o--o| memberships : "previous_membership_id"
  members ||--o{ payments : pays
  memberships |o--o{ payments : "settles"
  payments ||--o{ payment_adjustments : "refunded/corrected by"
  members ||--o{ attendance : checks_in
  gyms ||--|| notification_preferences : configures
  members ||--o{ member_devices : registers
  memberships ||--o{ notification_jobs : triggers
  notification_jobs ||--o{ notification_logs : attempts
  gyms ||--o{ announcements : publishes
  gyms ||--o{ gym_subscriptions : billed_by
  saas_plans ||--o{ gym_subscriptions : "plan of"
  gyms |o--o{ audit_logs : records

  gyms {
    uuid id PK
    text name
    text slug UK
    text timezone
    char3 currency
    text status
    jsonb working_hours
    text qr_secret_ref
  }
  gym_branches {
    uuid id PK
    uuid gym_id FK
    text name
    bool is_primary
  }
  users {
    uuid id PK
    citext email UK
    text phone_e164 UK
    text password_hash
    bool is_platform_admin
  }
  gym_user_roles {
    uuid id PK
    uuid gym_id FK
    uuid user_id FK
    text role
    uuid branch_id FK
  }
  members {
    uuid id PK
    uuid gym_id FK
    uuid branch_id FK
    text member_code
    text full_name
    text phone_e164
    text status
    date joined_on
  }
  membership_plans {
    uuid id PK
    uuid gym_id FK
    text name
    text duration_unit
    int duration_value
    bigint price_minor
    bool is_active
  }
  memberships {
    uuid id PK
    uuid gym_id FK
    uuid member_id FK
    uuid plan_id FK
    date start_date
    date end_date
    bigint price_minor
    bigint discount_minor
    text change_type
    uuid previous_membership_id
  }
  membership_freezes {
    uuid id PK
    uuid gym_id FK
    uuid membership_id FK
    date start_date
    date end_date
  }
  payments {
    uuid id PK
    uuid gym_id FK
    uuid member_id FK
    uuid membership_id FK
    text receipt_no
    bigint amount_minor
    text method
    timestamptz paid_at
    text idempotency_key
  }
  payment_adjustments {
    uuid id PK
    uuid gym_id FK
    uuid payment_id FK
    text type
    bigint amount_minor
    text reason
  }
  attendance {
    uuid id PK
    uuid gym_id FK
    uuid member_id FK
    timestamptz checked_in_at
    text method
  }
  notification_jobs {
    uuid id PK
    uuid gym_id FK
    uuid membership_id FK
    int stage_days
    text channel
    text recipient_type
    text idempotency_key UK
    text status
    int attempts
    timestamptz scheduled_for
  }
  notification_logs {
    uuid id PK
    uuid gym_id FK
    uuid job_id FK
    text status
    text provider_message_id
    text error
  }
```

## Table notes (beyond the requested list)

| Extra table | Why |
|---|---|
| `saas_plans` | Starter/Growth/Pro prices, member limits, feature list — **configurable data**, referenced by `gym_subscriptions`. |
| `member_devices` | FCM tokens per device (a member may have several; tokens are revoked on `UNREGISTERED`). |
| `refresh_tokens` | Hashed rotating refresh tokens, family id for reuse detection. |
| `otp_challenges` | Hashed OTP, attempts, expiry (or Redis only; table kept for audit). |
| `member_notification_prefs` | Per-member opt-outs (non-essential/marketing) with consent timestamp & source. |
| `feature_flags`, `feature_flag_overrides` | Global flags + per-gym overrides for G-TECH. |
| `support_tickets` | Gym → G-TECH support requests. |
| `receipt_sequences` | Gap-free per-gym receipt numbering (`UPDATE … RETURNING` inside the payment transaction). |
| `idempotency_requests` | Stores `Idempotency-Key` + response for POSTs (payments, renewals) for 24 h. |

## Key constraints & indexes

```sql
-- tenant-scoped uniqueness
CREATE UNIQUE INDEX members_gym_code_uk      ON members (gym_id, member_code);
CREATE UNIQUE INDEX members_gym_phone_uk     ON members (gym_id, phone_e164)
  WHERE status <> 'archived';                     -- only when gym policy = 'strict' (enforced in service otherwise)
CREATE UNIQUE INDEX payments_gym_receipt_uk  ON payments (gym_id, receipt_no);
CREATE UNIQUE INDEX payments_idem_uk         ON payments (gym_id, idempotency_key);
CREATE UNIQUE INDEX notif_jobs_idem_uk       ON notification_jobs (idempotency_key);
CREATE UNIQUE INDEX gym_user_roles_uk        ON gym_user_roles (gym_id, user_id, role);

-- cross-tenant reference safety
ALTER TABLE memberships ADD FOREIGN KEY (gym_id, member_id) REFERENCES members (gym_id, id);
-- (members has UNIQUE (gym_id, id) to support this; same pattern for payments, attendance, freezes)

-- no overlapping memberships for one member (needs btree_gist)
ALTER TABLE memberships ADD CONSTRAINT memberships_no_overlap
  EXCLUDE USING gist (member_id WITH =, daterange(start_date, end_date, '[]') WITH &&)
  WHERE (status <> 'cancelled');
ALTER TABLE membership_freezes ADD CHECK (end_date >= start_date);
ALTER TABLE payments ADD CHECK (amount_minor > 0);

-- hot paths
CREATE INDEX memberships_gym_end_idx   ON memberships (gym_id, end_date) WHERE status = 'active';
CREATE INDEX attendance_gym_time_idx   ON attendance (gym_id, checked_in_at DESC);
CREATE INDEX attendance_member_idx     ON attendance (gym_id, member_id, checked_in_at DESC);
CREATE INDEX payments_gym_paid_idx     ON payments (gym_id, paid_at DESC);
CREATE INDEX notif_jobs_due_idx        ON notification_jobs (scheduled_for) WHERE status = 'pending';
CREATE INDEX members_search_trgm       ON members USING gin (full_name gin_trgm_ops);
```

## Concurrency rules

- **Renewal**: `SELECT … FROM members WHERE id=$1 AND gym_id=$2 FOR UPDATE` then compute start date from the latest non-cancelled membership, insert; the exclusion constraint is the final guard against double renewals; the `Idempotency-Key` header replays the first response.
- **Payment**: one transaction — lock member row, next receipt number, insert payment, insert audit log.
- **Check-in**: `INSERT … WHERE NOT EXISTS (attendance in window)` under an advisory lock keyed by `(gym_id, member_id)`.

Full SQL migrations and seed data are delivered in **Phase 3** (`services/api/migrations`). The Phase 2 web demo uses the same entities and field names (`apps/web/src/lib/types.ts`).
