"use client";
import {
  AlertTriangle, ArrowRight, CalendarCheck2, CalendarClock, CheckCircle2, Clock, CreditCard, IndianRupee, Phone, RefreshCw,
  TrendingDown, TrendingUp, UserPlus, Users, XCircle, Percent, BellRing, Wallet,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { AreaSeries, BarSeries, Donut, SERIES } from "@/components/charts";
import { CheckInModal, CollectPaymentModal, MemberFormModal, RenewModal } from "@/components/modals";
import { Avatar, NoAccess, PhaseBadge } from "@/components/ui";
import { addDays, formatDate, hourInTz, monthLabel } from "@/lib/dates";
import { formatPhone, memberLimitFor } from "@/lib/domain";
import { formatMoney, formatMoneyCompact } from "@/lib/money";
import { attendanceByHour, attendanceSeries, computeDashboard, planDistribution, registrationsSeries, revenueSeries } from "@/lib/selectors";
import { useGym } from "@/lib/store";
import { memberHref } from "@/lib/routes";

type ModalKind = { kind: "add" } | { kind: "pay"; memberId?: string } | { kind: "checkin" } | { kind: "renew"; memberId?: string } | null;

function Trend({ v, suffix = "vs last month" }: { v: number | null; suffix?: string }) {
  if (v === null || !Number.isFinite(v)) return <span className="kpi-foot">No comparison yet</span>;
  const up = v >= 0;
  return (
    <span className="kpi-foot">
      <span className={up ? "trend-up" : "trend-down"} style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
        {up ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
        {Math.abs(v).toFixed(1)}%
      </span>
      {suffix}
    </span>
  );
}

function Kpi({ label, value, foot, icon, tint, href }: { label: string; value: ReactNode; foot: ReactNode; icon: ReactNode; tint: [string, string]; href?: string }) {
  const body = (
    <>
      <div className="kpi-top">
        <label>{label}</label>
        <span className="kpi-ico" style={{ background: tint[0], color: tint[1] }}>{icon}</span>
      </div>
      <strong>{value}</strong>
      {foot}
    </>
  );
  return href ? (
    <Link href={href} className="card kpi">{body}</Link>
  ) : (
    <div className="card kpi">{body}</div>
  );
}

export default function DashboardPage() {
  const { tenant, gym, snapshotList, today, now, can, user, db } = useGym();
  const [modal, setModal] = useState<ModalKind>(null);
  const router = useRouter();
  const d = useMemo(() => computeDashboard(tenant, snapshotList, today), [tenant, snapshotList, today]);
  const regs = useMemo(() => registrationsSeries(tenant, today, 6), [tenant, today]);
  const revenue = useMemo(() => revenueSeries(tenant, today, 6), [tenant, today]);
  const dist = useMemo(() => planDistribution(tenant, snapshotList), [tenant, snapshotList]);
  const att = useMemo(() => attendanceSeries(tenant, today, 14), [tenant, today]);
  const peak = useMemo(() => {
    const h = attendanceByHour(tenant, addDays(today, -27), today);
    return [...h.hours].sort((a, b) => b.value - a.value)[0];
  }, [tenant, today]);
  if (!can("dashboard:view")) return <NoAccess what="the dashboard" />;

  const cur = gym.currency;
  const hour = hourInTz(now.toISOString(), gym.timezone);
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const limit = memberLimitFor(db, gym.id);
  const nearLimit = limit.limit !== Infinity && limit.used / limit.limit >= 0.9;
  const planColors = new Map(tenant.plans.map((p, i) => [p.id, SERIES[i % SERIES.length]]));
  const distTotal = dist.reduce((s, x) => s + x.value, 0);
  const follow = d.followUps.slice(0, 6);
  const monthName = monthLabel(today.slice(0, 7)).split(" ")[0];

  return (
    <>
      <section className="hero">
        <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
          <div>
            <h1>{greet}, {user?.name.split(" ")[0]} 👋</h1>
            <p>Here&apos;s what&apos;s happening at <b>{gym.name}</b> today, {formatDate(today)}.</p>
          </div>
          <div className="hero-stats">
            <div><b>{formatMoney(d.todaysCollections, cur)}</b>collected today</div>
            <div><b>{d.todayAttendance}</b>checked in today</div>
            <div><b>{d.expiringToday}</b>expiring today</div>
          </div>
        </div>
        <div className="hero-actions">
          {can("members:create") && <button className="qa primary" onClick={() => setModal({ kind: "add" })}><UserPlus size={16} /> Add member</button>}
          {can("payments:collect") && <button className="qa" onClick={() => setModal({ kind: "pay" })}><Wallet size={16} /> Collect payment</button>}
          {can("attendance:checkin") && <button className="qa" onClick={() => setModal({ kind: "checkin" })}><CalendarCheck2 size={16} /> Mark attendance</button>}
          {can("memberships:renew") && <button className="qa" onClick={() => setModal({ kind: "renew" })}><RefreshCw size={16} /> Renew<span className="hide-sm"> membership</span></button>}
        </div>
      </section>

      {nearLimit && (
        <div className="form-warn section" role="status">
          <AlertTriangle size={16} style={{ flex: "none", marginTop: 1 }} />
          You&apos;re using {limit.used} of {limit.limit} members on the {limit.planName} plan. New registrations are blocked at the limit — contact G-TECH to upgrade.
        </div>
      )}

      <section className="grid grid-kpi section" aria-label="Key metrics">
        <Kpi label="Total members" value={d.totalMembers} icon={<Users size={17} />} tint={["#efeafe", "#4a2fb3"]} href="/members" foot={<span className="kpi-foot"><span className="trend-up">+{d.newThisMonth}</span> joined this month</span>} />
        <Kpi label="Active memberships" value={d.activeMemberships} icon={<CheckCircle2 size={17} />} tint={["#e5f6ee", "#0c7a52"]} href="/memberships?phase=active" foot={<span className="kpi-foot">{Math.round(d.activeShare * 100)}% of all members</span>} />
        <Kpi label="Expiring in 7 days" value={d.expiring7} icon={<Clock size={17} />} tint={["#fff3dc", "#9a5800"]} href="/members?expiry=7d" foot={<span className="kpi-foot">{d.expiring3} within 3 days</span>} />
        <Kpi label="Expired, not renewed" value={d.expired} icon={<XCircle size={17} />} tint={["#fdebee", "#b8283a"]} href="/members?expiry=expired" foot={<span className="kpi-foot">Includes grace period</span>} />
        <Kpi label="Need follow-up" value={d.followUps.length} icon={<BellRing size={17} />} tint={["#ffece2", "#b4470f"]} href="/members?followup=1" foot={<span className="kpi-foot">Expiring, lapsed or dues</span>} />
        <Kpi label="Today's collections" value={formatMoneyCompact(d.todaysCollections, cur)} icon={cur === "INR" ? <IndianRupee size={17} /> : <CreditCard size={17} />} tint={["#e8f1fd", "#1b5fb8"]} href="/payments?range=today" foot={<span className="kpi-foot">{d.todaysPayments} payment{d.todaysPayments === 1 ? "" : "s"}</span>} />
        <Kpi label={`Revenue · ${monthName}`} value={formatMoneyCompact(d.monthRevenue, cur)} icon={<TrendingUp size={17} />} tint={["#e8f1fd", "#1b5fb8"]} href="/reports" foot={<Trend v={d.monthRevenueTrend} suffix="vs same point last month" />} />
        <Kpi label={`New registrations · ${monthName}`} value={d.newThisMonth} icon={<UserPlus size={17} />} tint={["#efeafe", "#4a2fb3"]} href="/members?sort=joined" foot={<Trend v={d.newTrend} />} />
        <Kpi label="Today's attendance" value={d.todayAttendance} icon={<CalendarCheck2 size={17} />} tint={["#e5f6ee", "#0c7a52"]} href="/attendance" foot={<Trend v={d.attendanceTrend} suffix="vs same time last week" />} />
        <Kpi label="Renewal conversion" value={d.renewalRate === null ? "—" : `${Math.round(d.renewalRate * 100)}%`} icon={<Percent size={17} />} tint={["#efeafe", "#4a2fb3"]} foot={<span className="kpi-foot">of {d.renewalEnded} memberships ended in 30 days</span>} />
      </section>

      <section className="grid grid-main section">
        <div className="card">
          <div className="card-head">
            <div>
              <h2>Memberships expiring soon</h2>
              <div className="sub">Reminders go out automatically — these members may still need a call.</div>
            </div>
            <Link href="/notifications" className="btn btn-ghost btn-sm">Reminder log <ArrowRight size={14} /></Link>
          </div>
          <div className="card-body">
            <div className="alerts">
              <Link className="alert-tile warn" href="/members?expiry=today"><div className="n">{d.expiringToday}</div><div className="l"><CalendarClock size={13} /> Expiring today</div></Link>
              <Link className="alert-tile warn" href="/members?expiry=3d"><div className="n">{d.expiring3}</div><div className="l"><Clock size={13} /> Within 3 days</div></Link>
              <Link className="alert-tile" href="/members?expiry=7d"><div className="n">{d.expiring7}</div><div className="l"><Clock size={13} /> Within 7 days</div></Link>
              <Link className="alert-tile crit" href="/members?expiry=expired"><div className="n">{d.expired}</div><div className="l"><XCircle size={13} /> Already expired</div></Link>
            </div>
            <div className="mt-16">
              {follow.length === 0 && <p className="muted small">Everyone is up to date. 🎉</p>}
              {follow.map((s) => (
                <div className="person" key={s.member.id}>
                  <Avatar name={s.member.fullName} />
                  <Link href={memberHref(s.member.id)} className="who" style={{ color: "inherit", textDecoration: "none" }}>
                    <b>{s.member.fullName}</b>
                    <small>
                      {s.current?.planName ?? "No plan"} · {s.member.code}
                      {s.balance > 0 && <span style={{ color: "var(--crit)" }}> · due {formatMoney(s.balance, cur)}</span>}
                    </small>
                  </Link>
                  <PhaseBadge s={s} />
                  <a className="btn btn-ghost btn-sm" href={`tel:${s.member.phone}`} aria-label={`Call ${s.member.fullName} at ${formatPhone(s.member.phone)}`} title={formatPhone(s.member.phone)}>
                    <Phone size={14} />
                  </a>
                  {can("memberships:renew") && !s.hasRenewal && (s.phase === "expiring" || s.phase === "grace" || s.phase === "expired") ? (
                    <button className="btn btn-soft btn-sm" onClick={() => setModal({ kind: "renew", memberId: s.member.id })}>Renew</button>
                  ) : s.balance > 0 && can("payments:collect") ? (
                    <button className="btn btn-soft btn-sm" onClick={() => setModal({ kind: "pay", memberId: s.member.id })}>Collect</button>
                  ) : null}
                </div>
              ))}
              {d.followUps.length > follow.length && (
                <Link href="/members?followup=1" className="btn btn-ghost btn-sm mt-8">View all {d.followUps.length} <ArrowRight size={14} /></Link>
              )}
            </div>
          </div>
        </div>
        <div className="card">
          <div className="card-head">
            <div>
              <h2>Membership distribution</h2>
              <div className="sub">Active members by current plan</div>
            </div>
          </div>
          <div className="card-body">
            {distTotal === 0 ? (
              <p className="muted small">No active memberships yet.</p>
            ) : (
              <Donut total={distTotal} centerLabel="active" data={dist.map((x) => ({ name: x.name, value: x.value, color: planColors.get(x.id)! }))} />
            )}
          </div>
        </div>
      </section>

      <section className="grid grid-2 collapse section">
        <div className="card">
          <div className="card-head">
            <div>
              <h2>Revenue</h2>
              <div className="sub">Net collections (after refunds) · last 6 months</div>
            </div>
            <span className="strong num">{formatMoneyCompact(revenue.reduce((s, x) => s + x.value, 0), cur)}</span>
          </div>
          <div className="card-body">
            <AreaSeries data={revenue} x="month" y="value" xFmt={(v) => monthLabel(v).split(" ")[0]} yFmt={(v) => formatMoneyCompact(v, cur)} />
          </div>
        </div>
        <div className="card">
          <div className="card-head">
            <div>
              <h2>New registrations</h2>
              <div className="sub">Members joined per month · last 6 months</div>
            </div>
            <span className="strong num">{regs.reduce((s, x) => s + x.value, 0)}</span>
          </div>
          <div className="card-body">
            <BarSeries data={regs} x="month" y="value" xFmt={(v) => monthLabel(v).split(" ")[0]} yFmt={(v) => String(v)} tipLabel={(p) => monthLabel(p.month)} highlightLast />
          </div>
        </div>
      </section>

      <section className="card section">
        <div className="card-head">
          <div>
            <h2>Attendance</h2>
            <div className="sub">Check-ins per day · last 14 days{peak && peak.value > 0 ? ` · busiest hour ${String(peak.hour).padStart(2, "0")}:00–${String(peak.hour + 1).padStart(2, "0")}:00` : ""}</div>
          </div>
          <Link href="/attendance" className="btn btn-ghost btn-sm">Open attendance <ArrowRight size={14} /></Link>
        </div>
        <div className="card-body">
          <BarSeries data={att} x="date" y="value" height={200} xFmt={(v) => formatDate(v).slice(0, 6)} yFmt={(v) => String(v)} tipLabel={(p) => formatDate(p.date)} highlightLast />
        </div>
      </section>

      {modal?.kind === "add" && <MemberFormModal onClose={() => setModal(null)} onSaved={(id) => router.push(memberHref(id))} />}
      {modal?.kind === "pay" && <CollectPaymentModal memberId={modal.memberId} onClose={() => setModal(null)} />}
      {modal?.kind === "checkin" && <CheckInModal onClose={() => setModal(null)} />}
      {modal?.kind === "renew" && <RenewModal memberId={modal.memberId} onClose={() => setModal(null)} />}
    </>
  );
}
