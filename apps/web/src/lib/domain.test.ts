import { describe, expect, it } from "vitest";
import { addDays, membershipEndDate, todayIn, zonedTimeToUtc } from "./dates";
import {
  checkIn,
  createMember,
  dispatchDue,
  DomainError,
  freezeMembership,
  normalizePhone,
  planReminders,
  recordPayment,
  refundPayment,
  scopeTenant,
  snapshotMember,
  startMembership,
} from "./domain";
import { buildSeed } from "./seed";
import { issueQrToken, verifyQrToken } from "./qr";

const NOW = new Date("2026-11-29T06:30:00Z"); // 12:00 IST

describe("membership dates", () => {
  it("monthly plan ends the day before the same date next month", () => {
    expect(membershipEndDate("2026-11-15", "month", 1)).toBe("2026-12-14");
    expect(membershipEndDate("2026-12-01", "month", 1)).toBe("2026-12-31");
  });
  it("clamps month-end starts", () => {
    expect(membershipEndDate("2026-01-31", "month", 1)).toBe("2026-02-28");
    expect(membershipEndDate("2028-01-31", "month", 1)).toBe("2028-02-29");
    expect(membershipEndDate("2026-08-31", "month", 3)).toBe("2026-11-30");
  });
  it("handles leap-day yearly plans", () => {
    expect(membershipEndDate("2028-02-29", "month", 12)).toBe("2029-02-28");
    expect(membershipEndDate("2027-03-01", "month", 12)).toBe("2028-02-29");
  });
  it("day plans are inclusive", () => {
    expect(membershipEndDate("2026-11-29", "day", 20)).toBe("2026-12-18");
  });
  it("computes today in the gym's timezone", () => {
    const lateUtc = new Date("2026-11-29T20:00:00Z");
    expect(todayIn("Asia/Kolkata", lateUtc)).toBe("2026-11-30");
    expect(todayIn("America/New_York", lateUtc)).toBe("2026-11-29");
  });
  it("converts local send time to UTC", () => {
    expect(zonedTimeToUtc("2026-11-29", 9, 0, "Asia/Kolkata")).toBe("2026-11-29T03:30:00.000Z");
    expect(zonedTimeToUtc("2026-07-01", 9, 0, "America/New_York")).toBe("2026-07-01T13:00:00.000Z");
  });
});

describe("phones", () => {
  it("normalises Indian numbers", () => {
    expect(normalizePhone("98765 43210", "India")).toBe("+919876543210");
    expect(normalizePhone("+91 98765-43210", "India")).toBe("+919876543210");
    expect(normalizePhone("12345", "India")).toBeNull();
  });
});

function setup() {
  const db = buildSeed(NOW);
  const ctx = { gymId: "gym_fitzone", userId: "u_alex", now: NOW };
  const plan = db.plans.find((p) => p.gymId === "gym_fitzone" && p.name === "Monthly")!;
  return { db, ctx, plan, branchId: "br_gym_fitzone" };
}

describe("seed", () => {
  it("keeps every record tenant-consistent", () => {
    const db = buildSeed(NOW);
    const memberGym = new Map(db.members.map((m) => [m.id, m.gymId]));
    for (const x of [...db.memberships, ...db.payments, ...db.attendance, ...db.notificationJobs])
      expect(memberGym.get(x.memberId)).toBe(x.gymId);
  });
  it("is deterministic", () => {
    expect(buildSeed(NOW).members.length).toBe(buildSeed(NOW).members.length);
  });
});

describe("members", () => {
  it("blocks duplicate phone numbers within a gym only", () => {
    const { db, ctx, branchId } = setup();
    const existing = db.members.find((m) => m.gymId === "gym_fitzone" && m.status === "active")!;
    expect(() =>
      createMember(db, ctx, { fullName: "Copy Cat", phone: existing.phone, joinedOn: "2026-11-29", branchId, marketingOptIn: true }),
    ).toThrow(DomainError);
    // Same phone in another gym is allowed (tenant isolation).
    const other = { ...ctx, gymId: "gym_pulse", userId: "u_sara" };
    const m = createMember(db, other, { fullName: "Copy Cat", phone: existing.phone, joinedOn: "2026-11-29", branchId: "br_gym_pulse", marketingOptIn: true });
    expect(m.gymId).toBe("gym_pulse");
  });
  it("cannot touch members of another gym", () => {
    const { db, ctx } = setup();
    const foreign = db.members.find((m) => m.gymId === "gym_pulse")!;
    expect(() => recordPayment(db, ctx, { memberId: foreign.id, amount: 100, method: "cash" })).toThrow(/not found/i);
  });
});

describe("renewal", () => {
  it("queues the renewal after the current membership and never overwrites history", () => {
    const { db, ctx, plan, branchId } = setup();
    const m = createMember(db, ctx, {
      fullName: "Test Member", phone: "9000000001", joinedOn: "2026-11-29", branchId, marketingOptIn: true,
      membership: { planId: plan.id, startDate: "2026-11-29", discount: 0 },
    });
    const first = db.memberships.filter((x) => x.memberId === m.id);
    expect(first).toHaveLength(1);
    expect(first[0].endDate).toBe("2026-12-28");
    const renewal = startMembership(db, ctx, { memberId: m.id, planId: plan.id, discount: 0 });
    expect(renewal.startDate).toBe("2026-12-29");
    expect(renewal.changeType).toBe("renewal");
    expect(db.memberships.filter((x) => x.memberId === m.id)).toHaveLength(2);
    expect(() => startMembership(db, ctx, { memberId: m.id, planId: plan.id, discount: 0, startDate: "2026-12-10" })).toThrow(/runs until/);
  });
  it("freeze extends the effective end date", () => {
    const { db, ctx, plan, branchId } = setup();
    const m = createMember(db, ctx, {
      fullName: "Freeze Member", phone: "9000000002", joinedOn: "2026-11-29", branchId, marketingOptIn: true,
      membership: { planId: plan.id, startDate: "2026-11-29", discount: 0 },
    });
    const ms = db.memberships.find((x) => x.memberId === m.id)!;
    freezeMembership(db, ctx, { membershipId: ms.id, startDate: "2026-12-01", endDate: "2026-12-10", reason: "Travel" });
    const snap = snapshotMember(scopeTenant(db, ctx.gymId)!, m, "2026-12-05");
    expect(snap.phase).toBe("frozen");
    expect(snap.effectiveEnd).toBe("2027-01-07");
  });
});

describe("payments", () => {
  it("is idempotent and keeps refunds as adjustments", () => {
    const { db, ctx, plan, branchId } = setup();
    const m = createMember(db, ctx, {
      fullName: "Pay Member", phone: "9000000003", joinedOn: "2026-11-29", branchId, marketingOptIn: true,
      membership: { planId: plan.id, startDate: "2026-11-29", discount: 0 },
    });
    const ms = db.memberships.find((x) => x.memberId === m.id)!;
    const a = recordPayment(db, ctx, { memberId: m.id, membershipId: ms.id, amount: 50000, method: "cash", idempotencyKey: "k1" });
    const b = recordPayment(db, ctx, { memberId: m.id, membershipId: ms.id, amount: 50000, method: "cash", idempotencyKey: "k1" });
    expect(a.id).toBe(b.id);
    expect(() => recordPayment(db, ctx, { memberId: m.id, membershipId: ms.id, amount: 200000, method: "cash" })).toThrow(/exceeds/);
    refundPayment(db, ctx, { paymentId: a.id, amount: 10000, reason: "Overcharged" });
    expect(db.payments.find((p) => p.id === a.id)!.amount).toBe(50000);
    expect(() => refundPayment(db, ctx, { paymentId: a.id, amount: 45000, reason: "Again" })).toThrow();
  });
});

describe("attendance", () => {
  it("rejects duplicate check-ins within the window and ineligible members", () => {
    const { db, ctx, plan, branchId } = setup();
    const m = createMember(db, ctx, {
      fullName: "Gym Goer", phone: "9000000004", joinedOn: "2026-11-29", branchId, marketingOptIn: true,
      membership: { planId: plan.id, startDate: "2026-11-29", discount: 0 },
    });
    checkIn(db, ctx, { memberId: m.id, method: "manual" });
    expect(() => checkIn(db, ctx, { memberId: m.id, method: "manual" })).toThrow(/already checked in/);
    const later = { ...ctx, now: new Date(NOW.getTime() + 3 * 3600_000) };
    expect(checkIn(db, later, { memberId: m.id, method: "manual" }).memberId).toBe(m.id);
    const none = createMember(db, ctx, { fullName: "No Plan", phone: "9000000005", joinedOn: "2026-11-29", branchId, marketingOptIn: true });
    expect(() => checkIn(db, ctx, { memberId: none.id, method: "manual" })).toThrow(/No membership/);
  });
  it("QR tokens are gym-scoped, signed and short-lived", async () => {
    const t = await issueQrToken("gym_fitzone", "mem_1", NOW.getTime());
    await expect(verifyQrToken(t, "gym_fitzone", NOW.getTime())).resolves.toMatchObject({ memberId: "mem_1" });
    await expect(verifyQrToken(t, "gym_pulse", NOW.getTime())).rejects.toThrow(/different gym/);
    await expect(verifyQrToken(t, "gym_fitzone", NOW.getTime() + 120_000)).rejects.toThrow(/expired/);
    await expect(verifyQrToken(t.replace("mem_1", "mem_2"), "gym_fitzone", NOW.getTime())).rejects.toThrow(/signature/);
  });
});

describe("reminders", () => {
  it("never duplicates jobs and skips members who renewed", () => {
    const { db, ctx, plan, branchId } = setup();
    const m = createMember(db, ctx, {
      fullName: "Expiring Soon", phone: "9000000006", joinedOn: "2026-11-05", branchId, marketingOptIn: true,
      membership: { planId: plan.id, startDate: "2026-11-05", discount: 0 }, // ends 2026-12-04 → 5 days left
    });
    const before = db.notificationJobs.length;
    planReminders(db, ctx.gymId, NOW);
    const created = db.notificationJobs.length - before;
    expect(created).toBeGreaterThan(0);
    planReminders(db, ctx.gymId, NOW);
    expect(db.notificationJobs.length - before).toBe(created);
    startMembership(db, ctx, { memberId: m.id, planId: plan.id, discount: 0 });
    const mine = db.notificationJobs.filter((j) => j.memberId === m.id);
    expect(mine.every((j) => j.status === "skipped" && j.skipReason === "Member renewed")).toBe(true);
    dispatchDue(db, ctx.gymId, new Date(addDays("2026-12-01", 0) + "T10:00:00Z"));
    expect(db.notificationJobs.filter((j) => j.memberId === m.id && j.status === "sent")).toHaveLength(0);
  });
});
