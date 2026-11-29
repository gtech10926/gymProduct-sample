# GymFlow — REST API contracts (Phase 1)

Base: `/api/v1`. JSON, `snake_case`. Auth: `Authorization: Bearer <access_jwt>`.
Gym-scoped routes are under `/gyms/{gym_id}/…`; the server verifies the caller's role in `{gym_id}` and the path wins over any body field. A machine-readable `openapi.yaml` is generated in Phase 3.

**Conventions**
- Lists: `?q=&page=1&page_size=25&sort=-created_at` → `{ "data": [...], "page": 1, "page_size": 25, "total": 248 }`.
- Errors: `{ "error": { "code": "DUPLICATE_PHONE", "message": "…", "fields": { "phone": "already used by GF-1024" } } }` with 400/401/403/404/409/422/429.
- Mutating money/membership endpoints accept `Idempotency-Key` (UUID). Replays return the original response.
- Rate limits: OTP 5/15 min per phone & IP; auth 20/min per IP; general 300/min per user.

## Auth
| Method | Path | Notes |
|---|---|---|
| POST | `/auth/otp/request` | `{phone}` → 202. Provider abstraction. |
| POST | `/auth/otp/verify` | `{phone, code, device}` → `{access_token, refresh_token, user}` |
| POST | `/auth/login` | email + password (staff/owners) |
| POST | `/auth/refresh` | rotating refresh; reuse ⇒ revoke family |
| POST | `/auth/logout` | revoke refresh token |
| GET | `/me` | user + gyms/roles + permissions |

## Gyms & settings
| GET/PATCH | `/gyms/{gym_id}` | profile: name, logo, address, timezone, currency, contact, working_hours |
| POST | `/gyms` | owner registers a gym (starts trial) |
| GET/POST | `/gyms/{gym_id}/branches` · PATCH `/branches/{id}` |
| GET/PUT | `/gyms/{gym_id}/settings` | grace_days, phone_uniqueness, checkin_window_minutes, allow_grace_checkin |
| GET/PUT | `/gyms/{gym_id}/notification-preferences` | stages, channels, send_hour, notify_staff |
| GET/POST/PATCH/DELETE | `/gyms/{gym_id}/staff` | invite user, assign role |

## Members
| GET | `/gyms/{gym_id}/members` | filters: `status`, `plan_id`, `expiry=today\|3d\|7d\|expired\|grace`, `balance=due`, `q` |
| POST | `/gyms/{gym_id}/members` | optional inline `{membership:{plan_id,start_date,discount}, payment:{amount,method}}` in one transaction. 409 `DUPLICATE_PHONE`, 402 `MEMBER_LIMIT_REACHED` |
| GET/PATCH | `/gyms/{gym_id}/members/{id}` | |
| POST | `/gyms/{gym_id}/members/{id}/status` | `{status: active\|inactive\|suspended\|archived, reason}` |
| GET | `/gyms/{gym_id}/members/{id}/timeline` | memberships, payments, attendance, notifications, activity |
| GET | `/gyms/{gym_id}/members/check-phone?phone=` | duplicate pre-check |

## Plans & memberships
| GET/POST | `/gyms/{gym_id}/plans` · PATCH `/plans/{id}` (archive, never delete when used) |
| GET | `/gyms/{gym_id}/memberships` | `phase=active\|grace\|expired\|frozen\|upcoming` |
| POST | `/gyms/{gym_id}/members/{id}/memberships` | `{plan_id, change_type: renewal\|upgrade\|downgrade\|new, start_date?, discount}` — server computes dates |
| POST | `/gyms/{gym_id}/memberships/{id}/freezes` | `{start_date, end_date, reason}` (no overlap, not past end) |
| POST | `/gyms/{gym_id}/memberships/{id}/cancel` | soft cancel with reason |

## Payments
| GET | `/gyms/{gym_id}/payments` | `from,to,method,member_id` |
| POST | `/gyms/{gym_id}/payments` | `{member_id, membership_id?, amount_minor, method, reference?, paid_at?}` |
| POST | `/gyms/{gym_id}/payments/{id}/adjustments` | `{type: refund\|correction, amount_minor, reason}` — owner only |
| GET | `/gyms/{gym_id}/payments/{id}/receipt` | JSON or `Accept: application/pdf` |

## Attendance
| POST | `/gyms/{gym_id}/attendance/check-in` | `{member_id}` (manual) or `{qr_token}`; 409 `DUPLICATE_CHECKIN`, 422 `NOT_ELIGIBLE` |
| GET | `/gyms/{gym_id}/attendance` | `date`, `member_id` |
| GET | `/me/memberships/{gym_id}/qr-token` | member app; 30 s token |

## Notifications & announcements
| GET | `/gyms/{gym_id}/notification-jobs` | `status, stage, channel` |
| POST | `/gyms/{gym_id}/notification-jobs/{id}/retry` | |
| GET/POST | `/gyms/{gym_id}/announcements` |
| POST | `/me/devices` | register FCM token |
| PUT | `/me/preferences` | opt-outs |

## Reports & dashboard
| GET | `/gyms/{gym_id}/dashboard` | KPI block (see web dashboard) |
| GET | `/gyms/{gym_id}/reports/collections?granularity=day\|month&from&to` |
| GET | `/gyms/{gym_id}/reports/attendance?from&to` |
| GET | `/gyms/{gym_id}/reports/{name}.csv` | CSV export |

## Member app (`/me/…`)
`GET /me/home`, `GET /me/memberships`, `GET /me/payments`, `GET /me/attendance`, `GET /me/notifications`, `GET /me/announcements`, `GET /me/plans/{gym_id}` (renewal options).

## Platform admin (`/platform/…`, `is_platform_admin` only)
`GET /platform/gyms` (aggregates: member counts, MRR, status — no PII) · `PATCH /platform/gyms/{id}/status` · `GET/PUT /platform/saas-plans` · `GET/PATCH /platform/gyms/{id}/subscription` · `GET/PUT /platform/feature-flags` · `GET /platform/audit-logs` · `GET /platform/notification-health` · `GET/PATCH /platform/support-tickets`.

## Permissions (server-enforced; mirrored in `apps/web/src/lib/rbac.ts`)
| Permission | Owner | Staff |
|---|---|---|
| members:view/create/edit | ✓ | ✓ |
| members:archive | ✓ | – |
| memberships:renew | ✓ | ✓ |
| memberships:freeze, plans:manage | ✓ | – |
| payments:collect | ✓ | ✓ |
| payments:refund | ✓ | – |
| attendance:checkin/view | ✓ | ✓ |
| notifications:view | ✓ | ✓ |
| notifications:manage, announcements:manage | ✓ | – |
| reports:view, settings:manage | ✓ | – |
