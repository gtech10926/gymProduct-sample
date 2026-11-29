// Pure business rules. Mutating functions operate on a *draft* copy of the DB
// (the store clones before calling) and throw DomainError on validation failure.
// The Go service (Phase 3+) implements the same rules server-side; this file is the spec.
import { addDays, dateInTz, diffDays, formatDate, isValidISODate, maxDate, membershipEndDate, todayIn, zonedTimeToUtc } from "./dates";
import type {
  Attendance,
  Channel,
  DB,
  Gym,
  ID,
  ISODate,
  Member,
  MemberStatus,
  Membership,
  MembershipFreeze,
  MembershipPlan,
  NotificationJob,
  Payment,
  PaymentAdjustment,
  PaymentMethod,
} from "./types";

export class DomainError extends Error {
  constructor(
    public code: string,
    message: string,
    public field?: string,
  ) {
    super(message);
  }
}

export interface Ctx {
  gymId: ID;
  userId: ID;
  now: Date;
}

export function uid(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    return (ch === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// ───────────────────────── tenant scope ─────────────────────────

/** Mirrors the server's tenant filter: every read for a gym goes through this. */
export interface Tenant {
  gym: Gym;
  members: Member[];
  plans: MembershipPlan[];
  memberships: Membership[];
  freezes: MembershipFreeze[];
  payments: Payment[];
  adjustments: PaymentAdjustment[];
  attendance: Attendance[];
  jobs: NotificationJob[];
  membershipsByMember: Map<ID, Membership[]>;
  freezesByMembership: Map<ID, MembershipFreeze[]>;
  paymentsByMember: Map<ID, Payment[]>;
  paymentsByMembership: Map<ID, Payment[]>;
  refundsByPayment: Map<ID, number>;
  attendanceByMember: Map<ID, Attendance[]>;
  memberById: Map<ID, Member>;
}

function groupBy<T>(arr: T[], key: (t: T) => ID | undefined): Map<ID, T[]> {
  const m = new Map<ID, T[]>();
  for (const x of arr) {
    const k = key(x);
    if (!k) continue;
    const list = m.get(k);
    if (list) list.push(x);
    else m.set(k, [x]);
  }
  return m;
}

export function scopeTenant(db: DB, gymId: ID): Tenant | null {
  const gym = db.gyms.find((g) => g.id === gymId);
  if (!gym) return null;
  const own = <T extends { gymId: ID }>(xs: T[]) => xs.filter((x) => x.gymId === gymId);
  const members = own(db.members);
  const memberships = own(db.memberships).sort((a, b) => (a.startDate < b.startDate ? -1 : 1));
  const freezes = own(db.freezes);
  const payments = own(db.payments).sort((a, b) => (a.paidAt < b.paidAt ? 1 : -1));
  const adjustments = own(db.adjustments);
  const attendance = own(db.attendance).sort((a, b) => (a.checkedInAt < b.checkedInAt ? 1 : -1));
  const refundsByPayment = new Map<ID, number>();
  for (const a of adjustments) {
    if (a.type === "refund") refundsByPayment.set(a.paymentId, (refundsByPayment.get(a.paymentId) ?? 0) + a.amount);
  }
  return {
    gym,
    members,
    plans: own(db.plans),
    memberships,
    freezes,
    payments,
    adjustments,
    attendance,
    jobs: own(db.notificationJobs),
    membershipsByMember: groupBy(memberships, (m) => m.memberId),
    freezesByMembership: groupBy(freezes, (f) => f.membershipId),
    paymentsByMember: groupBy(payments, (p) => p.memberId),
    paymentsByMembership: groupBy(payments, (p) => p.membershipId),
    refundsByPayment,
    attendanceByMember: groupBy(attendance, (a) => a.memberId),
    memberById: new Map(members.map((m) => [m.id, m])),
  };
}

// ───────────────────────── membership state ─────────────────────────

export type Phase = "active" | "expiring" | "frozen" | "grace" | "expired" | "upcoming" | "none";

export function frozenDays(freezes: MembershipFreeze[] | undefined): number {
  return (freezes ?? []).reduce((s, f) => s + diffDays(f.startDate, f.endDate) + 1, 0);
}

export function effectiveEnd(m: Membership, freezes: MembershipFreeze[] | undefined): ISODate {
  return addDays(m.endDate, frozenDays(freezes));
}

export function activeFreeze(freezes: MembershipFreeze[] | undefined, today: ISODate) {
  return (freezes ?? []).find((f) => f.startDate <= today && today <= f.endDate);
}

export function netPaid(payments: Payment[] | undefined, refunds: Map<ID, number>): number {
  return (payments ?? []).reduce((s, p) => s + p.amount - (refunds.get(p.id) ?? 0), 0);
}

export function membershipDue(m: Membership): number {
  return m.status === "cancelled" ? 0 : m.price - m.discount;
}

export function membershipBalance(t: Tenant, m: Membership): number {
  return membershipDue(m) - netPaid(t.paymentsByMembership.get(m.id), t.refundsByPayment);
}

export type PayState = "paid" | "partial" | "pending";
export function payState(t: Tenant, m: Membership): PayState {
  const bal = membershipBalance(t, m);
  if (bal <= 0) return "paid";
  return bal >= membershipDue(m) ? "pending" : "partial";
}

export interface MemberSnapshot {
  member: Member;
  current?: Membership;
  next?: Membership;
  phase: Phase;
  effectiveEnd?: ISODate;
  /** Days from today until effective end (negative when past). */
  daysLeft?: number;
  hasRenewal: boolean;
  balance: number;
  lastVisit?: string;
  visits30: number;
}

export function snapshotMember(t: Tenant, member: Member, today: ISODate): MemberSnapshot {
  const ms = (t.membershipsByMember.get(member.id) ?? []).filter((m) => m.status !== "cancelled");
  const grace = t.gym.settings.graceDays;
  let current: Membership | undefined;
  let coveringEnd: ISODate | undefined;
  for (const m of ms) {
    const end = effectiveEnd(m, t.freezesByMembership.get(m.id));
    if (m.startDate <= today && today <= end) {
      current = m;
      coveringEnd = end;
    }
  }
  if (!current) {
    const upcoming = ms.find((m) => m.startDate > today);
    const past = [...ms].reverse().find((m) => m.startDate <= today);
    current = upcoming ?? past;
  }
  const visits = t.attendanceByMember.get(member.id) ?? [];
  const since30 = addDays(today, -29);
  const visits30 = visits.filter((a) => dateInTz(a.checkedInAt, t.gym.timezone) >= since30).length;
  let balance = 0;
  for (const m of ms) balance += Math.max(0, membershipBalance(t, m));

  const base = { member, balance, lastVisit: visits[0]?.checkedInAt, visits30 };
  if (!current) return { ...base, phase: "none", hasRenewal: false };

  const end = coveringEnd ?? effectiveEnd(current, t.freezesByMembership.get(current.id));
  const next = ms.find((m) => m.startDate > current!.startDate);
  const daysLeft = diffDays(today, end);
  let phase: Phase;
  if (current.startDate > today) phase = "upcoming";
  else if (activeFreeze(t.freezesByMembership.get(current.id), today)) phase = "frozen";
  else if (daysLeft >= 0) phase = daysLeft <= 7 && !next ? "expiring" : "active";
  else phase = -daysLeft <= grace ? "grace" : "expired";
  return { ...base, current, next, phase, effectiveEnd: end, daysLeft, hasRenewal: !!next };
}

export function latestMembership(t: Tenant, memberId: ID): Membership | undefined {
  const ms = (t.membershipsByMember.get(memberId) ?? []).filter((m) => m.status !== "cancelled");
  return ms[ms.length - 1];
}

// ───────────────────────── validation helpers ─────────────────────────

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizePhone(raw: string, country: string): string | null {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;
  let e164: string;
  if (trimmed.startsWith("+")) e164 = "+" + digits;
  else if (digits.startsWith("00")) e164 = "+" + digits.slice(2);
  else if (country === "India") {
    const local = digits.replace(/^0/, "");
    if (local.length === 10 && /^[6-9]/.test(local)) e164 = "+91" + local;
    else if (local.length === 12 && local.startsWith("91")) e164 = "+" + local;
    else return null;
  } else if (country === "United Arab Emirates") {
    const local = digits.replace(/^0/, "");
    if (local.length === 9) e164 = "+971" + local;
    else if (local.length === 12 && local.startsWith("971")) e164 = "+" + local;
    else return null;
  } else return null;
  return /^\+[1-9]\d{7,14}$/.test(e164) ? e164 : null;
}

export function formatPhone(e164: string): string {
  if (e164.startsWith("+91") && e164.length === 13) return `+91 ${e164.slice(3, 8)} ${e164.slice(8)}`;
  if (e164.startsWith("+971") && e164.length === 13) return `+971 ${e164.slice(4, 6)} ${e164.slice(6, 9)} ${e164.slice(9)}`;
  return e164;
}

function requireGym(db: DB, ctx: Ctx): Gym {
  const gym = db.gyms.find((g) => g.id === ctx.gymId);
  if (!gym) throw new DomainError("NOT_FOUND", "Gym not found");
  if (gym.status === "suspended" || gym.status === "cancelled")
    throw new DomainError("GYM_SUSPENDED", "This gym account is suspended. Contact G-TECH support.");
  return gym;
}

function requireMember(db: DB, ctx: Ctx, memberId: ID): Member {
  // Tenant check: a member from another gym is indistinguishable from a missing one.
  const m = db.members.find((x) => x.id === memberId && x.gymId === ctx.gymId);
  if (!m) throw new DomainError("NOT_FOUND", "Member not found");
  return m;
}

function audit(db: DB, ctx: Ctx, action: string, entity: string, entityId: ID, summary: string) {
  db.auditLogs.unshift({
    id: uid(),
    gymId: ctx.gymId,
    actorId: ctx.userId,
    action,
    entity,
    entityId,
    summary,
    at: ctx.now.toISOString(),
  });
}

function draftTenant(db: DB, ctx: Ctx): Tenant {
  const t = scopeTenant(db, ctx.gymId);
  if (!t) throw new DomainError("NOT_FOUND", "Gym not found");
  return t;
}

// ───────────────────────── members ─────────────────────────

export interface MemberInput {
  fullName: string;
  phone: string;
  email?: string;
  gender?: Member["gender"];
  dob?: ISODate;
  address?: string;
  emergencyName?: string;
  emergencyPhone?: string;
  notes?: string;
  joinedOn: ISODate;
  branchId: ID;
  marketingOptIn: boolean;
}

function validateMemberInput(db: DB, ctx: Ctx, gym: Gym, input: MemberInput, selfId?: ID, confirmDuplicate?: boolean) {
  const fullName = input.fullName.trim().replace(/\s+/g, " ");
  if (fullName.length < 2 || fullName.length > 80)
    throw new DomainError("VALIDATION", "Enter the member's full name (2–80 characters)", "fullName");
  const phone = normalizePhone(input.phone, gym.country);
  if (!phone) throw new DomainError("VALIDATION", "Enter a valid mobile number", "phone");
  const email = input.email?.trim() || undefined;
  if (email && !EMAIL_RE.test(email)) throw new DomainError("VALIDATION", "Enter a valid email address", "email");
  if (!isValidISODate(input.joinedOn)) throw new DomainError("VALIDATION", "Enter a valid joining date", "joinedOn");
  const today = todayIn(gym.timezone, ctx.now);
  if (input.dob) {
    if (!isValidISODate(input.dob) || input.dob >= today)
      throw new DomainError("VALIDATION", "Date of birth must be in the past", "dob");
  }
  if (!db.branches.some((b) => b.id === input.branchId && b.gymId === gym.id))
    throw new DomainError("VALIDATION", "Choose a branch", "branchId");
  let emergencyContact: Member["emergencyContact"];
  if (input.emergencyPhone?.trim()) {
    const ep = normalizePhone(input.emergencyPhone, gym.country);
    if (!ep) throw new DomainError("VALIDATION", "Enter a valid emergency contact number", "emergencyPhone");
    emergencyContact = { name: input.emergencyName?.trim() || "Emergency contact", phone: ep };
  }
  const policy = gym.settings.phoneUniqueness;
  if (policy !== "off") {
    const dup = db.members.find(
      (m) => m.gymId === gym.id && m.phone === phone && m.status !== "archived" && m.id !== selfId,
    );
    if (dup && (policy === "strict" || !confirmDuplicate))
      throw new DomainError(
        policy === "strict" ? "DUPLICATE_PHONE" : "DUPLICATE_PHONE_WARN",
        policy === "strict"
          ? `This number is already registered to ${dup.fullName} (${dup.code})`
          : `${dup.fullName} (${dup.code}) already uses this number. Save anyway?`,
        "phone",
      );
  }
  return { fullName, phone, email, emergencyContact };
}

export function memberLimitFor(db: DB, gymId: ID): { used: number; limit: number; planName: string } {
  const sub = db.subscriptions.find((s) => s.gymId === gymId);
  const plan = db.saasPlans.find((p) => p.id === sub?.saasPlanId);
  const used = db.members.filter((m) => m.gymId === gymId && m.status !== "archived").length;
  return { used, limit: plan?.memberLimit ?? Infinity, planName: plan?.name ?? "—" };
}

export interface CreateMemberInput extends MemberInput {
  membership?: { planId: ID; startDate: ISODate; discount: number };
  payment?: { amount: number; method: PaymentMethod; reference?: string };
  confirmDuplicate?: boolean;
  idempotencyKey?: string;
}

export function createMember(db: DB, ctx: Ctx, input: CreateMemberInput): Member {
  const gym = requireGym(db, ctx);
  const { used, limit, planName } = memberLimitFor(db, gym.id);
  if (used >= limit)
    throw new DomainError("MEMBER_LIMIT_REACHED", `Your ${planName} plan allows ${limit} members. Upgrade to add more.`);
  const v = validateMemberInput(db, ctx, gym, input, undefined, input.confirmDuplicate);
  const now = ctx.now.toISOString();
  const member: Member = {
    id: uid(),
    gymId: gym.id,
    branchId: input.branchId,
    code: `${gym.settings.memberCodePrefix}-${gym.settings.nextMemberSeq}`,
    fullName: v.fullName,
    phone: v.phone,
    email: v.email,
    gender: input.gender,
    dob: input.dob || undefined,
    address: input.address?.trim() || undefined,
    emergencyContact: v.emergencyContact,
    joinedOn: input.joinedOn,
    notes: input.notes?.trim() || undefined,
    status: "active",
    marketingOptIn: input.marketingOptIn,
    hasPushDevice: false,
    createdAt: now,
    updatedAt: now,
  };
  gym.settings.nextMemberSeq += 1;
  db.members.push(member);
  audit(db, ctx, "member.created", "member", member.id, `Registered ${member.fullName} (${member.code})`);
  if (input.membership) {
    const ms = startMembership(db, ctx, { memberId: member.id, ...input.membership });
    if (input.payment && input.payment.amount > 0) {
      recordPayment(db, ctx, {
        memberId: member.id,
        membershipId: ms.id,
        ...input.payment,
        idempotencyKey: input.idempotencyKey,
      });
    }
  }
  return member;
}

export function updateMember(db: DB, ctx: Ctx, memberId: ID, input: MemberInput, confirmDuplicate?: boolean) {
  const gym = requireGym(db, ctx);
  const member = requireMember(db, ctx, memberId);
  const v = validateMemberInput(db, ctx, gym, input, member.id, confirmDuplicate);
  Object.assign(member, {
    fullName: v.fullName,
    phone: v.phone,
    email: v.email,
    gender: input.gender,
    dob: input.dob || undefined,
    address: input.address?.trim() || undefined,
    emergencyContact: v.emergencyContact,
    joinedOn: input.joinedOn,
    notes: input.notes?.trim() || undefined,
    branchId: input.branchId,
    marketingOptIn: input.marketingOptIn,
    updatedAt: ctx.now.toISOString(),
  });
  audit(db, ctx, "member.updated", "member", member.id, `Updated profile of ${member.fullName}`);
}

export function setMemberStatus(db: DB, ctx: Ctx, memberId: ID, status: MemberStatus, reason: string) {
  requireGym(db, ctx);
  const member = requireMember(db, ctx, memberId);
  if (member.status === status) return;
  if (status === "active" && member.status === "archived") {
    const { used, limit } = memberLimitFor(db, ctx.gymId);
    if (used >= limit) throw new DomainError("MEMBER_LIMIT_REACHED", "Member limit reached for your plan");
  }
  if ((status === "suspended" || status === "archived") && reason.trim().length < 3)
    throw new DomainError("VALIDATION", "Add a short reason", "reason");
  const prev = member.status;
  member.status = status;
  member.updatedAt = ctx.now.toISOString();
  audit(db, ctx, "member.status_changed", "member", member.id, `${member.fullName}: ${prev} → ${status}${reason ? ` (${reason.trim()})` : ""}`);
}

// ───────────────────────── memberships ─────────────────────────

export interface StartMembershipInput {
  memberId: ID;
  planId: ID;
  startDate?: ISODate;
  discount: number;
}

/** Earliest date a new membership may start without overlapping existing ones. */
export function nextAvailableStart(t: Tenant, memberId: ID, today: ISODate): ISODate {
  const last = latestMembership(t, memberId);
  if (!last) return today;
  return maxDate(today, addDays(effectiveEnd(last, t.freezesByMembership.get(last.id)), 1));
}

export function startMembership(db: DB, ctx: Ctx, input: StartMembershipInput): Membership {
  const gym = requireGym(db, ctx);
  const member = requireMember(db, ctx, input.memberId);
  if (member.status === "archived" || member.status === "suspended")
    throw new DomainError("NOT_ELIGIBLE", `Member is ${member.status}. Reactivate them first.`);
  const plan = db.plans.find((p) => p.id === input.planId && p.gymId === gym.id);
  if (!plan || !plan.isActive) throw new DomainError("VALIDATION", "Choose an active plan", "planId");
  if (!Number.isInteger(input.discount) || input.discount < 0 || input.discount > plan.price)
    throw new DomainError("VALIDATION", "Discount must be between 0 and the plan price", "discount");

  const t = draftTenant(db, ctx);
  const today = todayIn(gym.timezone, ctx.now);
  const earliest = nextAvailableStart(t, member.id, input.startDate && input.startDate < today ? input.startDate : today);
  const last = latestMembership(t, member.id);
  const startDate = input.startDate ?? earliest;
  if (!isValidISODate(startDate)) throw new DomainError("VALIDATION", "Enter a valid start date", "startDate");
  if (startDate < earliest)
    throw new DomainError(
      "OVERLAP",
      `Current membership runs until ${formatDate(addDays(earliest, -1))}. The new one can start from ${formatDate(earliest)}.`,
      "startDate",
    );
  if (diffDays(startDate, today) > 30)
    throw new DomainError("VALIDATION", "Start date can be backdated by at most 30 days", "startDate");
  if (diffDays(today, startDate) > 90)
    throw new DomainError("VALIDATION", "Start date can be at most 90 days ahead", "startDate");

  let changeType: Membership["changeType"] = "new";
  if (last) {
    const lastPlan = db.plans.find((p) => p.id === last.planId);
    const perDay = (p: MembershipPlan) => p.price / (p.durationUnit === "month" ? p.durationValue * 30 : p.durationValue);
    if (!lastPlan || lastPlan.id === plan.id) changeType = "renewal";
    else changeType = perDay(plan) > perDay(lastPlan) ? "upgrade" : "downgrade";
  }
  const ms: Membership = {
    id: uid(),
    gymId: gym.id,
    memberId: member.id,
    planId: plan.id,
    planName: plan.name,
    price: plan.price,
    discount: input.discount,
    startDate,
    endDate: membershipEndDate(startDate, plan.durationUnit, plan.durationValue),
    status: "active",
    changeType,
    previousMembershipId: last?.id,
    createdAt: ctx.now.toISOString(),
    createdBy: ctx.userId,
  };
  db.memberships.push(ms);
  if (member.status === "inactive") member.status = "active";
  // Pending reminders for the previous membership are no longer relevant.
  if (last) {
    for (const j of db.notificationJobs)
      if (j.membershipId === last.id && j.status === "pending") {
        j.status = "skipped";
        j.skipReason = "Member renewed";
      }
  }
  audit(
    db,
    ctx,
    `membership.${changeType}`,
    "membership",
    ms.id,
    `${member.fullName}: ${plan.name} ${formatDate(ms.startDate)} → ${formatDate(ms.endDate)}`,
  );
  return ms;
}

export function freezeMembership(
  db: DB,
  ctx: Ctx,
  input: { membershipId: ID; startDate: ISODate; endDate: ISODate; reason: string },
): MembershipFreeze {
  const gym = requireGym(db, ctx);
  const ms = db.memberships.find((m) => m.id === input.membershipId && m.gymId === gym.id);
  if (!ms || ms.status === "cancelled") throw new DomainError("NOT_FOUND", "Membership not found");
  if (!isValidISODate(input.startDate) || !isValidISODate(input.endDate))
    throw new DomainError("VALIDATION", "Enter valid dates", "startDate");
  if (input.endDate < input.startDate) throw new DomainError("VALIDATION", "End date must be after start date", "endDate");
  const days = diffDays(input.startDate, input.endDate) + 1;
  if (days > 90) throw new DomainError("VALIDATION", "A freeze can last at most 90 days", "endDate");
  if (input.reason.trim().length < 3) throw new DomainError("VALIDATION", "Add a short reason", "reason");
  const t = draftTenant(db, ctx);
  const today = todayIn(gym.timezone, ctx.now);
  const freezes = t.freezesByMembership.get(ms.id) ?? [];
  const end = effectiveEnd(ms, freezes);
  if (input.startDate < today) throw new DomainError("VALIDATION", "A freeze cannot start in the past", "startDate");
  if (input.startDate < ms.startDate || input.startDate > end)
    throw new DomainError("VALIDATION", `Freeze must start within the membership (until ${formatDate(end)})`, "startDate");
  if (freezes.some((f) => !(input.endDate < f.startDate || input.startDate > f.endDate)))
    throw new DomainError("OVERLAP", "This overlaps an existing freeze", "startDate");
  if ((t.membershipsByMember.get(ms.memberId) ?? []).some((m) => m.status !== "cancelled" && m.startDate > ms.startDate))
    throw new DomainError("NOT_ELIGIBLE", "A renewal is already queued after this membership. Freeze is not possible.");
  const freeze: MembershipFreeze = {
    id: uid(),
    gymId: gym.id,
    membershipId: ms.id,
    startDate: input.startDate,
    endDate: input.endDate,
    reason: input.reason.trim(),
    createdAt: ctx.now.toISOString(),
    createdBy: ctx.userId,
  };
  db.freezes.push(freeze);
  // Expiry moved: pending reminders keyed to the old expiry are retired; the planner re-creates them.
  for (const j of db.notificationJobs)
    if (j.membershipId === ms.id && j.status === "pending") {
      j.status = "skipped";
      j.skipReason = "Expiry moved by freeze";
    }
  const member = db.members.find((m) => m.id === ms.memberId);
  audit(db, ctx, "membership.frozen", "membership", ms.id, `${member?.fullName}: frozen ${days} days (${freeze.reason})`);
  return freeze;
}

// ───────────────────────── payments ─────────────────────────

export interface PaymentInput {
  memberId: ID;
  membershipId?: ID;
  amount: number;
  method: PaymentMethod;
  reference?: string;
  note?: string;
  idempotencyKey?: string;
}

export function recordPayment(db: DB, ctx: Ctx, input: PaymentInput): Payment {
  const gym = requireGym(db, ctx);
  if (input.idempotencyKey) {
    const existing = db.payments.find((p) => p.gymId === gym.id && p.idempotencyKey === input.idempotencyKey);
    if (existing) return existing; // duplicate submit → same result
  }
  const member = requireMember(db, ctx, input.memberId);
  if (!Number.isInteger(input.amount) || input.amount <= 0)
    throw new DomainError("VALIDATION", "Enter an amount greater than zero", "amount");
  if ((input.method === "upi" || input.method === "bank_transfer") && !input.reference?.trim())
    throw new DomainError("VALIDATION", "Add the UPI / bank reference number", "reference");
  if (input.membershipId) {
    const ms = db.memberships.find((m) => m.id === input.membershipId && m.gymId === gym.id && m.memberId === member.id);
    if (!ms) throw new DomainError("VALIDATION", "Choose a membership", "membershipId");
    const bal = membershipBalance(draftTenant(db, ctx), ms);
    if (input.amount > bal)
      throw new DomainError("VALIDATION", `Amount exceeds the outstanding balance`, "amount");
  }
  const seq = gym.settings.nextReceiptSeq++;
  const p: Payment = {
    id: uid(),
    gymId: gym.id,
    memberId: member.id,
    membershipId: input.membershipId,
    receiptNo: `${gym.settings.memberCodePrefix}-R${String(seq).padStart(6, "0")}`,
    amount: input.amount,
    method: input.method,
    reference: input.reference?.trim() || undefined,
    note: input.note?.trim() || undefined,
    idempotencyKey: input.idempotencyKey,
    paidAt: ctx.now.toISOString(),
    recordedBy: ctx.userId,
    createdAt: ctx.now.toISOString(),
  };
  db.payments.push(p);
  audit(db, ctx, "payment.recorded", "payment", p.id, `${p.receiptNo}: ${member.fullName} paid ${p.amount / 100} via ${p.method}`);
  return p;
}

export function refundPayment(db: DB, ctx: Ctx, input: { paymentId: ID; amount: number; reason: string }) {
  const gym = requireGym(db, ctx);
  const p = db.payments.find((x) => x.id === input.paymentId && x.gymId === gym.id);
  if (!p) throw new DomainError("NOT_FOUND", "Payment not found");
  const already = db.adjustments
    .filter((a) => a.paymentId === p.id && a.type === "refund")
    .reduce((s, a) => s + a.amount, 0);
  if (!Number.isInteger(input.amount) || input.amount <= 0 || input.amount > p.amount - already)
    throw new DomainError("VALIDATION", "Refund must be between 0 and the refundable amount", "amount");
  if (input.reason.trim().length < 3) throw new DomainError("VALIDATION", "Add a reason for the refund", "reason");
  const adj: PaymentAdjustment = {
    id: uid(),
    gymId: gym.id,
    paymentId: p.id,
    type: "refund",
    amount: input.amount,
    reason: input.reason.trim(),
    createdAt: ctx.now.toISOString(),
    createdBy: ctx.userId,
  };
  db.adjustments.push(adj);
  audit(db, ctx, "payment.refunded", "payment", p.id, `Refund ${input.amount / 100} on ${p.receiptNo}: ${adj.reason}`);
  return adj;
}

// ───────────────────────── attendance ─────────────────────────

export function checkEligibility(t: Tenant, member: Member, today: ISODate): { ok: true } | { ok: false; reason: string } {
  if (member.status !== "active") return { ok: false, reason: `Member is ${member.status}` };
  const s = snapshotMember(t, member, today);
  if (s.phase === "none") return { ok: false, reason: "No membership on record" };
  if (s.phase === "upcoming") return { ok: false, reason: `Membership starts ${formatDate(s.current!.startDate)}` };
  if (s.phase === "frozen") return { ok: false, reason: "Membership is frozen" };
  if (s.phase === "expired") return { ok: false, reason: `Membership expired ${formatDate(s.effectiveEnd)}` };
  if (s.phase === "grace" && !t.gym.settings.allowGraceCheckIn)
    return { ok: false, reason: "Membership expired — in grace period, check-in not allowed" };
  return { ok: true };
}

export function checkIn(db: DB, ctx: Ctx, input: { memberId: ID; method: "manual" | "qr"; nonce?: string }): Attendance {
  const gym = requireGym(db, ctx);
  const member = requireMember(db, ctx, input.memberId);
  // Replay check first: a reused QR is a security signal, reported as such.
  if (input.nonce && db.usedQrNonces.includes(input.nonce)) throw new DomainError("QR_REPLAY", "This QR code was already used");
  const t = draftTenant(db, ctx);
  const today = todayIn(gym.timezone, ctx.now);
  const el = checkEligibility(t, member, today);
  if (!el.ok) throw new DomainError("NOT_ELIGIBLE", `${member.fullName}: ${el.reason}`);
  const windowMs = gym.settings.checkInWindowMinutes * 60_000;
  const last = t.attendanceByMember.get(member.id)?.[0];
  if (last && ctx.now.getTime() - new Date(last.checkedInAt).getTime() < windowMs) {
    const mins = Math.round((ctx.now.getTime() - new Date(last.checkedInAt).getTime()) / 60000);
    throw new DomainError("DUPLICATE_CHECKIN", `${member.fullName} already checked in ${mins} min ago`);
  }
  if (input.nonce) {
    db.usedQrNonces.push(input.nonce);
    if (db.usedQrNonces.length > 500) db.usedQrNonces.splice(0, db.usedQrNonces.length - 500);
  }
  const a: Attendance = {
    id: uid(),
    gymId: gym.id,
    memberId: member.id,
    checkedInAt: ctx.now.toISOString(),
    method: input.method,
    recordedBy: ctx.userId,
  };
  db.attendance.push(a);
  return a;
}

export function attendanceStreak(dates: ISODate[], today: ISODate): number {
  // Consecutive days with a visit ending today or yesterday.
  const set = new Set(dates);
  let d = set.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (set.has(d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

// ───────────────────────── plans ─────────────────────────

export interface PlanInput {
  id?: ID;
  name: string;
  durationUnit: "month" | "day";
  durationValue: number;
  price: number;
  description: string;
  features: string[];
  isActive: boolean;
}

export function upsertPlan(db: DB, ctx: Ctx, input: PlanInput): MembershipPlan {
  const gym = requireGym(db, ctx);
  const name = input.name.trim();
  if (name.length < 2 || name.length > 40) throw new DomainError("VALIDATION", "Plan name must be 2–40 characters", "name");
  if (!Number.isInteger(input.durationValue) || input.durationValue < 1 || input.durationValue > (input.durationUnit === "month" ? 36 : 730))
    throw new DomainError("VALIDATION", "Enter a valid duration", "durationValue");
  if (!Number.isInteger(input.price) || input.price <= 0) throw new DomainError("VALIDATION", "Enter a price", "price");
  if (db.plans.some((p) => p.gymId === gym.id && p.name.toLowerCase() === name.toLowerCase() && p.id !== input.id))
    throw new DomainError("VALIDATION", "A plan with this name already exists", "name");
  const features = input.features.map((f) => f.trim()).filter(Boolean).slice(0, 10);
  if (input.id) {
    const plan = db.plans.find((p) => p.id === input.id && p.gymId === gym.id);
    if (!plan) throw new DomainError("NOT_FOUND", "Plan not found");
    // Existing memberships keep their price/name snapshot; only future purchases change.
    Object.assign(plan, { name, durationUnit: input.durationUnit, durationValue: input.durationValue, price: input.price, description: input.description.trim(), features, isActive: input.isActive });
    audit(db, ctx, "plan.updated", "plan", plan.id, `Updated plan ${plan.name}`);
    return plan;
  }
  const plan: MembershipPlan = {
    id: uid(),
    gymId: gym.id,
    name,
    durationUnit: input.durationUnit,
    durationValue: input.durationValue,
    price: input.price,
    description: input.description.trim(),
    features,
    isActive: input.isActive,
    createdAt: ctx.now.toISOString(),
  };
  db.plans.push(plan);
  audit(db, ctx, "plan.created", "plan", plan.id, `Created plan ${plan.name}`);
  return plan;
}

// ───────────────────────── reminders (scheduler) ─────────────────────────

export function stageLabel(stage: number): string {
  if (stage === 0) return "On expiry day";
  if (stage > 0) return `${stage} day${stage > 1 ? "s" : ""} before`;
  return `${-stage} day${stage < -1 ? "s" : ""} after (follow-up)`;
}

function jobKey(msId: ID, end: ISODate, stage: number, channel: Channel, recipientType: string) {
  return `${msId}:${end}:${stage}:${channel}:${recipientType}`;
}

/**
 * Planner: creates reminder jobs for memberships whose effective end is within the planning window.
 * Idempotent: the key includes the effective end date, so a freeze (which moves the expiry)
 * produces new jobs, while re-running never duplicates.
 */
export function planReminders(db: DB, gymId: ID, now: Date): number {
  const t = scopeTenant(db, gymId);
  if (!t || t.gym.status === "suspended" || t.gym.status === "cancelled") return 0;
  const prefs = t.gym.notificationPrefs;
  const today = todayIn(t.gym.timezone, now);
  const keys = new Set(t.jobs.map((j) => j.idempotencyKey));
  let created = 0;
  for (const member of t.members) {
    if (member.status === "archived" || member.status === "suspended") continue;
    const s = snapshotMember(t, member, today);
    if (!s.current || !s.effectiveEnd || s.hasRenewal || s.phase === "upcoming") continue;
    const end = s.effectiveEnd;
    const offset = diffDays(today, end);
    const maxStage = Math.max(...prefs.stages, 0);
    const minStage = Math.min(...prefs.stages, 0);
    if (offset > maxStage + 1 || offset < minStage - 2) continue;
    for (const stage of prefs.stages) {
      const day = addDays(end, -stage);
      if (diffDays(day, today) > 2) continue; // too old — never send a stale reminder
      const scheduledFor = zonedTimeToUtc(day, prefs.sendHour, 0, t.gym.timezone);
      const add = (channel: Channel, recipientType: "member" | "staff", recipient: string) => {
        const key = jobKey(s.current!.id, end, stage, channel, recipientType);
        if (keys.has(key)) return;
        keys.add(key);
        db.notificationJobs.push({
          id: uid(),
          gymId,
          membershipId: s.current!.id,
          memberId: member.id,
          stage,
          channel,
          recipientType,
          recipient,
          scheduledFor,
          idempotencyKey: key,
          status: "pending",
          attempts: 0,
          createdAt: now.toISOString(),
        });
        created++;
      };
      if (prefs.channels.push) add("push", "member", member.fullName);
      if (prefs.channels.email && member.email) add("email", "member", member.email);
      if (prefs.notifyStaff && stage <= 0) add("push", "staff", "Owner & front desk");
    }
  }
  return created;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function reminderText(t: Tenant, member: Member, end: ISODate, stage: number, recipientType: "member" | "staff"): string {
  const first = member.fullName.split(" ")[0];
  if (recipientType === "staff")
    return stage === 0
      ? `${member.fullName} (${member.code}) expires today. Follow up for renewal.`
      : `${member.fullName} (${member.code}) expired ${-stage} day(s) ago and has not renewed.`;
  if (stage > 0) return `Hi ${first}, your ${t.gym.name} membership expires in ${stage} day${stage > 1 ? "s" : ""} (${formatDate(end)}). Renew in the GymFlow app to keep training.`;
  if (stage === 0) return `Hi ${first}, your ${t.gym.name} membership expires today. Renew now to avoid interruption.`;
  return `Hi ${first}, we miss you at ${t.gym.name}! Your membership ended on ${formatDate(end)}. Renew anytime in the app.`;
}

function attemptDelivery(db: DB, t: Tenant, job: NotificationJob, now: Date, at: string) {
  const member = t.memberById.get(job.memberId);
  const ms = t.memberships.find((m) => m.id === job.membershipId);
  const today = todayIn(t.gym.timezone, now);
  const skip = (reason: string) => {
    job.status = "skipped";
    job.skipReason = reason;
    db.notificationLogs.push({ id: uid(), gymId: job.gymId, jobId: job.id, at, status: "skipped", message: reason });
  };
  // Re-check the latest state before sending — never trust what was true at planning time.
  if (!member || !ms || ms.status === "cancelled") return skip("Membership no longer exists");
  if (member.status === "archived" || member.status === "suspended") return skip(`Member ${member.status}`);
  const s = snapshotMember(t, member, today);
  if (s.hasRenewal || (s.current && s.current.id !== ms.id && s.current.startDate > ms.startDate)) return skip("Member renewed");
  if (s.phase === "frozen") return skip("Membership frozen");
  const end = effectiveEnd(ms, t.freezesByMembership.get(ms.id));
  if (!job.idempotencyKey.includes(`:${end}:`)) return skip("Expiry date changed");
  if (job.stage < 0 && job.recipientType === "member" && !member.marketingOptIn) return skip("Opted out of non-essential messages");
  if (!t.gym.notificationPrefs.channels[job.channel]) return skip("Channel disabled by gym");

  job.attempts += 1;
  let error: string | undefined;
  let retryable = false;
  if (job.channel === "push" && job.recipientType === "member" && !member.hasPushDevice) {
    error = "UNREGISTERED: member has no active FCM device token";
  } else if (job.channel === "email" && job.attempts === 1 && hash(job.id) % 9 === 0) {
    error = "SMTP 451 4.7.1 temporary failure, try again later";
    retryable = true;
  }
  if (error) {
    job.status = "failed";
    job.lastError = error;
    job.retryable = retryable && job.attempts < 4;
    db.notificationLogs.push({ id: uid(), gymId: job.gymId, jobId: job.id, at, status: "failed", message: error });
    return;
  }
  job.status = "sent";
  job.sentAt = at;
  job.lastError = undefined;
  job.retryable = false;
  db.notificationLogs.push({
    id: uid(),
    gymId: job.gymId,
    jobId: job.id,
    at,
    status: "sent",
    message: reminderText(t, member, end, job.stage, job.recipientType),
  });
}

/** Dispatcher: processes due jobs. `backfill` stamps historical send times (used by seed only). */
export function dispatchDue(db: DB, gymId: ID, now: Date, backfill = false): { sent: number; failed: number; skipped: number } {
  const t = scopeTenant(db, gymId);
  const res = { sent: 0, failed: 0, skipped: 0 };
  if (!t) return res;
  const nowIso = now.toISOString();
  for (const job of db.notificationJobs) {
    if (job.gymId !== gymId || job.status !== "pending" || job.scheduledFor > nowIso) continue;
    if (now.getTime() - new Date(job.scheduledFor).getTime() > 2 * 86_400_000) {
      job.status = "skipped";
      job.skipReason = "Missed send window (stale)";
      res.skipped++;
      continue;
    }
    const at = backfill ? new Date(new Date(job.scheduledFor).getTime() + (hash(job.id) % 90) * 1000).toISOString() : nowIso;
    attemptDelivery(db, t, job, now, at);
    res[job.status as "sent" | "failed" | "skipped"]++;
  }
  return res;
}

export function retryJob(db: DB, ctx: Ctx, jobId: ID) {
  requireGym(db, ctx);
  const job = db.notificationJobs.find((j) => j.id === jobId && j.gymId === ctx.gymId);
  if (!job) throw new DomainError("NOT_FOUND", "Job not found");
  if (job.status !== "failed" || !job.retryable) throw new DomainError("NOT_RETRYABLE", "Only transient failures can be retried");
  const t = draftTenant(db, ctx);
  attemptDelivery(db, t, job, ctx.now, ctx.now.toISOString());
  return job;
}
