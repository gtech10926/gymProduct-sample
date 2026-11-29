// Read models for dashboard, lists and reports. All inputs are already tenant-scoped.
import { addDays, addMonthsClamped, dateInTz, diffDays, hourInTz } from "./dates";
import type { MemberSnapshot, Tenant } from "./domain";
import type { ISODate, PaymentMethod } from "./types";

export type ExpiryFilter = "today" | "3d" | "7d" | "expired" | "grace";

export const EXPIRY_LABELS: Record<ExpiryFilter, string> = {
  today: "Expiring today",
  "3d": "Expiring within 3 days",
  "7d": "Expiring within 7 days",
  grace: "In grace period",
  expired: "Expired (not renewed)",
};

/** Cumulative windows: ≤3 days includes today, ≤7 includes ≤3. Renewed members are never "expiring". */
export function matchesExpiry(s: MemberSnapshot, f: ExpiryFilter): boolean {
  if (s.member.status !== "active" || s.hasRenewal || s.daysLeft === undefined) return false;
  const live = s.phase === "active" || s.phase === "expiring";
  switch (f) {
    case "today":
      return live && s.daysLeft === 0;
    case "3d":
      return live && s.daysLeft >= 0 && s.daysLeft <= 3;
    case "7d":
      return live && s.daysLeft >= 0 && s.daysLeft <= 7;
    case "grace":
      return s.phase === "grace";
    case "expired":
      return s.phase === "grace" || s.phase === "expired";
  }
}

export function ymOf(d: ISODate) {
  return d.slice(0, 7);
}

export function lastMonths(today: ISODate, n: number): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(ymOf(addMonthsClamped(today.slice(0, 8) + "01", -i)));
  return out;
}

export interface DailyCollection {
  date: ISODate;
  gross: number;
  refunds: number;
  net: number;
  count: number;
  byMethod: Record<PaymentMethod, number>;
}

const EMPTY_METHODS = (): Record<PaymentMethod, number> => ({ cash: 0, upi: 0, card: 0, bank_transfer: 0, online: 0 });

export function collectionsByDay(t: Tenant): Map<ISODate, DailyCollection> {
  const tz = t.gym.timezone;
  const map = new Map<ISODate, DailyCollection>();
  const get = (d: ISODate) => {
    let x = map.get(d);
    if (!x) map.set(d, (x = { date: d, gross: 0, refunds: 0, net: 0, count: 0, byMethod: EMPTY_METHODS() }));
    return x;
  };
  for (const p of t.payments) {
    const x = get(dateInTz(p.paidAt, tz));
    x.gross += p.amount;
    x.net += p.amount;
    x.count++;
    x.byMethod[p.method] += p.amount;
  }
  for (const a of t.adjustments) {
    if (a.type !== "refund") continue;
    const x = get(dateInTz(a.createdAt, tz));
    x.refunds += a.amount;
    x.net -= a.amount;
  }
  return map;
}

export function sumRange(map: Map<ISODate, DailyCollection>, from: ISODate, to: ISODate) {
  let net = 0,
    gross = 0,
    refunds = 0,
    count = 0;
  for (const [d, v] of map) {
    if (d >= from && d <= to) {
      net += v.net;
      gross += v.gross;
      refunds += v.refunds;
      count += v.count;
    }
  }
  return { net, gross, refunds, count };
}

function pct(a: number, b: number): number | null {
  if (!b) return null;
  return ((a - b) / b) * 100;
}

export function computeDashboard(t: Tenant, snaps: MemberSnapshot[], today: ISODate) {
  const tz = t.gym.timezone;
  const nonArchived = snaps.filter((s) => s.member.status !== "archived");
  const activeMembers = snaps.filter((s) => s.member.status === "active" && (s.phase === "active" || s.phase === "expiring" || s.phase === "frozen"));
  const count = (f: ExpiryFilter) => snaps.filter((s) => matchesExpiry(s, f)).length;

  const days = collectionsByDay(t);
  const monthStart = today.slice(0, 8) + "01";
  const prevMonthStart = addMonthsClamped(monthStart, -1);
  const dayOfMonth = diffDays(monthStart, today);
  const prevSamePoint = addDays(prevMonthStart, dayOfMonth);
  const month = sumRange(days, monthStart, today);
  const prevMonthToDate = sumRange(days, prevMonthStart, prevSamePoint < monthStart ? prevSamePoint : addDays(monthStart, -1));

  const ym = ymOf(today);
  const prevYm = ymOf(prevMonthStart);
  const newThisMonth = t.members.filter((m) => ymOf(m.joinedOn) === ym).length;
  const newPrevMonthToDate = t.members.filter((m) => m.joinedOn >= prevMonthStart && m.joinedOn <= prevSamePoint && ymOf(m.joinedOn) === prevYm).length;

  const todaysVisits = t.attendance.filter((a) => dateInTz(a.checkedInAt, tz) === today);
  const todayUnique = new Set(todaysVisits.map((a) => a.memberId)).size;
  const sameDayLastWeek = addDays(today, -7);
  const nowHour = hourInTz(new Date().toISOString(), tz);
  const lastWeekSameTime = t.attendance.filter(
    (a) => dateInTz(a.checkedInAt, tz) === sameDayLastWeek && hourInTz(a.checkedInAt, tz) <= nowHour,
  ).length;

  // Renewal conversion: memberships that ended in the last 30 days — how many have a follow-on membership?
  const from = addDays(today, -30);
  let ended = 0,
    renewed = 0;
  for (const s of snaps) {
    const ms = (t.membershipsByMember.get(s.member.id) ?? []).filter((m) => m.status !== "cancelled");
    ms.forEach((m, i) => {
      if (m.endDate >= from && m.endDate < today) {
        ended++;
        if (ms[i + 1]) renewed++;
      }
    });
  }

  const followUps = snaps
    .filter(
      (s) =>
        s.member.status === "active" &&
        (matchesExpiry(s, "3d") || (matchesExpiry(s, "expired") && (s.daysLeft ?? 0) >= -15) || s.balance > 0),
    )
    .map((s) => ({ s, urgency: s.daysLeft !== undefined && !s.hasRenewal ? Math.abs(s.daysLeft) : 99 }))
    .sort((a, b) => a.urgency - b.urgency)
    .map((x) => x.s);

  return {
    totalMembers: nonArchived.length,
    activeMemberships: activeMembers.length,
    activeShare: nonArchived.length ? activeMembers.length / nonArchived.length : 0,
    expiringToday: count("today"),
    expiring3: count("3d"),
    expiring7: count("7d"),
    expired: count("expired"),
    todaysCollections: days.get(today)?.net ?? 0,
    todaysPayments: days.get(today)?.count ?? 0,
    monthRevenue: month.net,
    monthRevenueTrend: pct(month.net, prevMonthToDate.net),
    newThisMonth,
    newTrend: pct(newThisMonth, newPrevMonthToDate),
    todayAttendance: todayUnique,
    attendanceTrend: pct(todaysVisits.length, lastWeekSameTime),
    renewalRate: ended ? renewed / ended : null,
    renewalEnded: ended,
    followUps,
  };
}

export function registrationsSeries(t: Tenant, today: ISODate, months = 6) {
  const keys = lastMonths(today, months);
  const counts = new Map(keys.map((k) => [k, 0]));
  for (const m of t.members) {
    const k = ymOf(m.joinedOn);
    if (counts.has(k)) counts.set(k, counts.get(k)! + 1);
  }
  return keys.map((k) => ({ month: k, value: counts.get(k)! }));
}

export function revenueSeries(t: Tenant, today: ISODate, months = 6) {
  const keys = lastMonths(today, months);
  const sums = new Map(keys.map((k) => [k, 0]));
  for (const [d, v] of collectionsByDay(t)) {
    const k = ymOf(d);
    if (sums.has(k)) sums.set(k, sums.get(k)! + v.net);
  }
  return keys.map((k) => ({ month: k, value: sums.get(k)! }));
}

export function planDistribution(t: Tenant, snaps: MemberSnapshot[]) {
  const counts = new Map<string, number>();
  for (const s of snaps) {
    if (s.member.status !== "active" || !s.current) continue;
    if (!(s.phase === "active" || s.phase === "expiring" || s.phase === "frozen")) continue;
    counts.set(s.current.planId, (counts.get(s.current.planId) ?? 0) + 1);
  }
  // Fixed order = plan creation order, so colours follow the plan, not its rank.
  return t.plans
    .map((p) => ({ id: p.id, name: p.name, value: counts.get(p.id) ?? 0 }))
    .filter((x) => x.value > 0);
}

export function attendanceSeries(t: Tenant, today: ISODate, days = 14) {
  const tz = t.gym.timezone;
  const from = addDays(today, -(days - 1));
  const counts = new Map<string, number>();
  for (const a of t.attendance) {
    const d = dateInTz(a.checkedInAt, tz);
    if (d < from) break; // attendance is sorted newest-first
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  const out: { date: ISODate; value: number }[] = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    out.push({ date: d, value: counts.get(d) ?? 0 });
  }
  return out;
}

export function attendanceByHour(t: Tenant, from: ISODate, to: ISODate) {
  const tz = t.gym.timezone;
  const counts = new Array(24).fill(0) as number[];
  let n = 0;
  for (const a of t.attendance) {
    const d = dateInTz(a.checkedInAt, tz);
    if (d < from || d > to) continue;
    counts[hourInTz(a.checkedInAt, tz)]++;
    n++;
  }
  return { hours: counts.map((value, hour) => ({ hour, value })).filter((x) => x.hour >= 5 && x.hour <= 22), total: n };
}

export function toCsv(rows: Array<Record<string, string | number>>): string {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  const esc = (v: string | number) => {
    const s = String(v);
    // Neutralise spreadsheet formula injection.
    const safe = /^[=+\-@]/.test(s) && typeof v === "string" ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
}

export function downloadCsv(filename: string, rows: Array<Record<string, string | number>>) {
  const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
