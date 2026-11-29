import type { GymRole } from "./types";

export type Permission =
  | "dashboard:view"
  | "members:view"
  | "members:create"
  | "members:edit"
  | "members:archive"
  | "memberships:renew"
  | "memberships:freeze"
  | "plans:manage"
  | "payments:view"
  | "payments:collect"
  | "payments:refund"
  | "attendance:checkin"
  | "attendance:view"
  | "notifications:view"
  | "notifications:manage"
  | "announcements:manage"
  | "reports:view"
  | "settings:manage";

const STAFF: Permission[] = [
  "dashboard:view",
  "members:view",
  "members:create",
  "members:edit",
  "memberships:renew",
  "payments:view",
  "payments:collect",
  "attendance:checkin",
  "attendance:view",
  "notifications:view",
];

const OWNER: Permission[] = [
  ...STAFF,
  "members:archive",
  "memberships:freeze",
  "plans:manage",
  "payments:refund",
  "notifications:manage",
  "announcements:manage",
  "reports:view",
  "settings:manage",
];

export const ROLE_PERMISSIONS: Record<GymRole, ReadonlySet<Permission>> = {
  owner: new Set(OWNER),
  staff: new Set(STAFF),
};

export function can(role: GymRole | null | undefined, p: Permission): boolean {
  return !!role && ROLE_PERMISSIONS[role].has(p);
}
