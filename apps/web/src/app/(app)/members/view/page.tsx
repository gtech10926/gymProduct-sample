"use client";
import { ArrowLeft, CalendarCheck2, Flame, Mail, Pencil, Phone, Receipt, RefreshCw, Snowflake, UserCog, Wallet, Undo2, BellRing, History } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { QrImage, useRotatingToken } from "@/components/MemberQr";
import { Gate } from "@/components/PlanGate";
import { CheckInModal, CollectPaymentModal, FreezeModal, MemberFormModal, methodLabel, RefundModal, RenewModal, StatusModal } from "@/components/modals";
import { Avatar, Badge, EmptyState, JobBadge, MemberStatusBadge, PhaseBadge, Tabs } from "@/components/ui";
import { addDays, dateInTz, diffDays, formatDate, formatDateTime, formatTime } from "@/lib/dates";
import { activeFreeze, attendanceStreak, effectiveEnd, formatPhone, membershipBalance, payState, stageLabel } from "@/lib/domain";
import { formatMoney } from "@/lib/money";
import { useGym } from "@/lib/store";
import type { Payment } from "@/lib/types";
import { receiptHref } from "@/lib/routes";

type Tab = "overview" | "memberships" | "payments" | "attendance" | "notifications" | "activity";
type ModalState =
  | { kind: "renew" | "pay" | "checkin" | "edit" | "status" }
  | { kind: "freeze"; membershipId: string }
  | { kind: "payMs"; membershipId: string }
  | { kind: "refund"; payment: Payment }
  | null;

export default function MemberDetailPage() {
  return (
    <Suspense>
      <MemberDetail />
    </Suspense>
  );
}

function MemberDetail() {
  const id = useSearchParams().get("id") ?? "";
  const { tenant, gym, snapshots, today, can, db } = useGym();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("overview");
  const [modal, setModal] = useState<ModalState>(null);
  const s = snapshots.get(id);

  const data = useMemo(() => {
    if (!s) return null;
    const ms = [...(tenant.membershipsByMember.get(id) ?? [])].reverse();
    const pays = tenant.paymentsByMember.get(id) ?? [];
    const visits = tenant.attendanceByMember.get(id) ?? [];
    const visitDays = visits.map((a) => dateInTz(a.checkedInAt, gym.timezone));
    const jobs = tenant.jobs.filter((j) => j.memberId === id).sort((a, b) => (a.scheduledFor < b.scheduledFor ? 1 : -1));
    const ids = new Set([id, ...ms.map((m) => m.id), ...pays.map((p) => p.id)]);
    const activity = db.auditLogs.filter((a) => a.gymId === gym.id && ids.has(a.entityId));
    const totalPaid = pays.reduce((sum, p) => sum + p.amount - (tenant.refundsByPayment.get(p.id) ?? 0), 0);
    return { ms, pays, visits, visitDays, jobs, activity, totalPaid, streak: attendanceStreak(visitDays, today) };
  }, [s, tenant, id, gym, db.auditLogs, today]);

  if (!s || !data)
    return (
      <div className="card">
        <EmptyState icon={<UserCog size={22} />} title="Member not found" action={<Link className="btn btn-secondary btn-sm" href="/members">Back to members</Link>}>
          This member doesn&apos;t exist in {gym.name}.
        </EmptyState>
      </div>
    );

  const m = s.member;
  const cur = s.current;
  const curFreezes = cur ? tenant.freezesByMembership.get(cur.id) : undefined;
  const freezeNow = cur ? activeFreeze(curFreezes, today) : undefined;
  const canAct = m.status !== "archived" && m.status !== "suspended";
  const progress = cur && s.effectiveEnd ? Math.min(100, Math.max(0, (diffDays(cur.startDate, today) / Math.max(1, diffDays(cur.startDate, s.effectiveEnd))) * 100)) : 0;
  const users = new Map(db.users.map((u) => [u.id, u.name]));
  const last30 = new Set(data.visitDays.filter((d) => d >= addDays(today, -29)));

  return (
    <>
      <button className="btn btn-ghost btn-sm" onClick={() => router.back()} style={{ marginBottom: 10 }}><ArrowLeft size={15} /> Back</button>
      <section className="card card-pad">
        <div className="row-between" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
          <div className="row" style={{ gap: 16, alignItems: "flex-start" }}>
            <Avatar name={m.fullName} size="lg" />
            <div>
              <div className="wrap-gap">
                <h1 style={{ fontSize: 24 }}>{m.fullName}</h1>
                <PhaseBadge s={s} />
                <MemberStatusBadge status={m.status} />
              </div>
              <div className="wrap-gap small muted mt-8" style={{ gap: 14 }}>
                <span className="num">{m.code}</span>
                <a href={`tel:${m.phone}`} className="row" style={{ gap: 5 }}><Phone size={14} /> {formatPhone(m.phone)}</a>
                {m.email && <a href={`mailto:${m.email}`} className="row" style={{ gap: 5 }}><Mail size={14} /> {m.email}</a>}
                <span>Member since {formatDate(m.joinedOn)}</span>
              </div>
            </div>
          </div>
          <div className="wrap-gap profile-actions">
            {can("memberships:renew") && canAct && <button className="btn btn-primary" onClick={() => setModal({ kind: "renew" })}><RefreshCw size={16} /> Renew</button>}
            {can("payments:collect") && canAct && <button className="btn btn-secondary" onClick={() => setModal({ kind: "pay" })}><Wallet size={16} /> Collect payment</button>}
            {can("attendance:checkin") && <button className="btn btn-secondary" onClick={() => setModal({ kind: "checkin" })}><CalendarCheck2 size={16} /> Check in</button>}
            {can("members:edit") && <button className="btn btn-ghost" onClick={() => setModal({ kind: "edit" })}><Pencil size={16} /> Edit</button>}
            {can("members:edit") && <button className="btn btn-ghost" onClick={() => setModal({ kind: "status" })}><UserCog size={16} /> Status</button>}
          </div>
        </div>
      </section>

      <section className="grid grid-main section">
        <div className="card">
          <div className="card-head">
            <div>
              <h2>Current membership</h2>
              <div className="sub">{cur ? `${cur.planName} · ${cur.changeType}` : "No membership on record"}</div>
            </div>
            {cur && can("memberships:freeze") && !freezeNow && !s.hasRenewal && (s.phase === "active" || s.phase === "expiring") && (
              <button className="btn btn-secondary btn-sm" onClick={() => setModal({ kind: "freeze", membershipId: cur.id })}><Snowflake size={14} /> Freeze</button>
            )}
          </div>
          <div className="card-body">
            {cur ? (
              <>
                <div className="grid grid-4">
                  <div><div className="xs muted">Started</div><div className="strong">{formatDate(cur.startDate)}</div></div>
                  <div><div className="xs muted">Expires</div><div className="strong">{formatDate(s.effectiveEnd)}</div></div>
                  <div>
                    <div className="xs muted">{(s.daysLeft ?? 0) >= 0 ? "Days left" : "Expired"}</div>
                    <div className="strong num">{(s.daysLeft ?? 0) >= 0 ? s.daysLeft : `${-(s.daysLeft ?? 0)} days ago`}</div>
                  </div>
                  <div>
                    <div className="xs muted">Balance</div>
                    <div className="strong num" style={{ color: membershipBalance(tenant, cur) > 0 ? "var(--crit)" : undefined }}>{formatMoney(Math.max(0, membershipBalance(tenant, cur)), gym.currency)}</div>
                  </div>
                </div>
                <div className="progress mt-16" role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100} aria-label="Membership elapsed">
                  <i style={{ width: `${progress}%`, background: s.phase === "expiring" ? "#f2a600" : s.phase === "expired" || s.phase === "grace" ? "var(--crit)" : undefined }} />
                </div>
                {freezeNow && (
                  <div className="form-info mt-16" style={{ background: "var(--info-bg)", color: "var(--info)" }}>
                    <Snowflake size={16} style={{ flex: "none", marginTop: 1 }} /> Frozen {formatDate(freezeNow.startDate)} – {formatDate(freezeNow.endDate)} ({freezeNow.reason}). Expiry already extended.
                  </div>
                )}
                {s.next && (
                  <div className="form-info mt-16">
                    <RefreshCw size={16} style={{ flex: "none", marginTop: 1 }} /> Renewal queued: <b>{s.next.planName}</b> from {formatDate(s.next.startDate)} to {formatDate(s.next.endDate)}.
                  </div>
                )}
                {s.phase === "grace" && (
                  <div className="form-warn mt-16">In the {gym.settings.graceDays}-day grace period{gym.settings.allowGraceCheckIn ? " — check-in still allowed" : ""}. Renew to continue.</div>
                )}
              </>
            ) : (
              <p className="muted small">Start a membership with <b>Renew</b>.</p>
            )}
          </div>
        </div>
        <Gate k="qrCheckin" feature="Digital membership card with QR">
          <MemberCard memberId={m.id} name={m.fullName} code={m.code} plan={cur?.planName} end={s.effectiveEnd} />
        </Gate>
      </section>

      <section className="grid grid-4 section">
        <div className="card kpi"><label>Visits · last 30 days</label><strong>{s.visits30}</strong><span className="kpi-foot">{data.visits.length} total check-ins</span></div>
        <div className="card kpi"><label>Current streak</label><strong className="row" style={{ gap: 6 }}><Flame size={20} color="#f47230" /> {data.streak} day{data.streak === 1 ? "" : "s"}</strong><span className="kpi-foot">Consecutive days with a visit</span></div>
        <div className="card kpi"><label>Lifetime paid</label><strong>{formatMoney(data.totalPaid, gym.currency)}</strong><span className="kpi-foot">{data.pays.length} payments</span></div>
        <div className="card kpi"><label>Last visit</label><strong style={{ fontSize: 18 }}>{s.lastVisit ? formatDateTime(s.lastVisit, gym.timezone) : "Never"}</strong><span className="kpi-foot">{data.ms.length} membership{data.ms.length === 1 ? "" : "s"} on record</span></div>
      </section>

      <section className="card section card-pad">
        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "overview", label: "Profile" },
            { id: "memberships", label: "Memberships", count: data.ms.length },
            { id: "payments", label: "Payments", count: data.pays.length },
            { id: "attendance", label: "Attendance", count: data.visits.length },
            { id: "notifications", label: "Notifications", count: data.jobs.length },
            { id: "activity", label: "Activity log", count: data.activity.length },
          ]}
        />
        {tab === "overview" && (
          <dl className="dl">
            <dt>Full name</dt><dd>{m.fullName}</dd>
            <dt>Mobile</dt><dd>{formatPhone(m.phone)}</dd>
            <dt>Email</dt><dd>{m.email ?? "—"}</dd>
            <dt>Gender</dt><dd style={{ textTransform: "capitalize" }}>{m.gender ?? "—"}</dd>
            <dt>Date of birth</dt><dd>{m.dob ? `${formatDate(m.dob)} (${Math.floor(diffDays(m.dob, today) / 365.25)} yrs)` : "—"}</dd>
            <dt>Address</dt><dd>{m.address ?? "—"}</dd>
            <dt>Emergency contact</dt><dd>{m.emergencyContact ? `${m.emergencyContact.name} · ${formatPhone(m.emergencyContact.phone)}` : "—"}</dd>
            <dt>Branch</dt><dd>{db.branches.find((b) => b.id === m.branchId)?.name ?? "—"}</dd>
            <dt>App / push</dt><dd>{m.hasPushDevice ? <Badge tone="good">Android app connected</Badge> : <Badge tone="neutral">App not installed — push reminders will fail</Badge>}</dd>
            <dt>Communication</dt><dd>{m.marketingOptIn ? "Offers & follow-ups allowed" : "Opted out of non-essential messages"}</dd>
            <dt>Notes</dt><dd>{m.notes ?? "—"}</dd>
          </dl>
        )}
        {tab === "memberships" && (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Plan</th><th>Type</th><th>Period</th><th className="r">Price</th><th>Payment</th><th>Freezes</th><th></th></tr></thead>
              <tbody>
                {data.ms.map((x) => {
                  const fz = tenant.freezesByMembership.get(x.id) ?? [];
                  const ps = payState(tenant, x);
                  const end = effectiveEnd(x, fz);
                  return (
                    <tr key={x.id}>
                      <td className="strong">{x.planName}</td>
                      <td><Badge tone={x.changeType === "upgrade" ? "brand" : "neutral"}>{x.changeType}</Badge></td>
                      <td className="nowrap">{formatDate(x.startDate)} – {formatDate(end)}{end !== x.endDate && <div className="xs muted">orig. {formatDate(x.endDate)}</div>}</td>
                      <td className="r num">{formatMoney(x.price - x.discount, gym.currency)}{x.discount > 0 && <div className="xs muted">−{formatMoney(x.discount, gym.currency)} off</div>}</td>
                      <td><Badge tone={ps === "paid" ? "good" : ps === "partial" ? "warn" : "crit"}>{ps === "paid" ? "Paid" : `${ps === "partial" ? "Partial" : "Pending"} · ${formatMoney(membershipBalance(tenant, x), gym.currency)} due`}</Badge></td>
                      <td className="small">{fz.length ? fz.map((f) => `${formatDate(f.startDate)}–${formatDate(f.endDate)}`).join(", ") : "—"}</td>
                      <td className="r">{ps !== "paid" && can("payments:collect") && <button className="btn btn-soft btn-sm" onClick={() => setModal({ kind: "payMs", membershipId: x.id })}>Collect</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {data.ms.length === 0 && <p className="muted small">No memberships yet.</p>}
          </div>
        )}
        {tab === "payments" && (
          data.pays.length === 0 ? <p className="muted small">No payments yet.</p> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Receipt</th><th>Date</th><th>For</th><th>Method</th><th className="r">Amount</th><th></th></tr></thead>
                <tbody>
                  {data.pays.map((p) => {
                    const refunded = tenant.refundsByPayment.get(p.id) ?? 0;
                    return (
                      <tr key={p.id}>
                        <td className="num strong">{p.receiptNo}</td>
                        <td className="nowrap">{formatDateTime(p.paidAt, gym.timezone)}</td>
                        <td>{tenant.memberships.find((x) => x.id === p.membershipId)?.planName ?? p.note ?? "General"}</td>
                        <td>{methodLabel(p.method)}{p.reference && <div className="xs muted">{p.reference}</div>}</td>
                        <td className="r num">{formatMoney(p.amount, gym.currency)}{refunded > 0 && <div className="xs" style={{ color: "var(--crit)" }}>−{formatMoney(refunded, gym.currency)} refunded</div>}</td>
                        <td className="r nowrap">
                          <Link className="btn btn-ghost btn-sm" href={receiptHref(p.id)} target="_blank"><Receipt size={14} /> Receipt</Link>
                          {can("payments:refund") && refunded < p.amount && <button className="btn btn-ghost btn-sm" onClick={() => setModal({ kind: "refund", payment: p })}><Undo2 size={14} /> Refund</button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        )}
        {tab === "attendance" && (
          <>
            <div className="label">Last 30 days</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(30, minmax(0,1fr))", gap: 3, margin: "8px 0 16px", maxWidth: 640 }} role="img" aria-label={`${last30.size} visit days in the last 30 days`}>
              {Array.from({ length: 30 }, (_, i) => addDays(today, i - 29)).map((d) => (
                <div key={d} title={`${formatDate(d)}${last30.has(d) ? " · visited" : ""}`} style={{ aspectRatio: "1", borderRadius: 4, background: last30.has(d) ? "var(--brand)" : "var(--line-2)" }} />
              ))}
            </div>
            {data.visits.length === 0 ? <p className="muted small">No visits yet.</p> : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Date</th><th>Time</th><th>Method</th><th>Recorded by</th></tr></thead>
                  <tbody>
                    {data.visits.slice(0, 25).map((a) => (
                      <tr key={a.id}>
                        <td>{formatDate(dateInTz(a.checkedInAt, gym.timezone))}</td>
                        <td className="num">{formatTime(a.checkedInAt, gym.timezone)}</td>
                        <td><Badge tone={a.method === "qr" ? "brand" : "neutral"}>{a.method === "qr" ? "QR scan" : "Manual"}</Badge></td>
                        <td>{users.get(a.recordedBy) ?? "Staff"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
        {tab === "notifications" && (
          data.jobs.length === 0 ? <EmptyState icon={<BellRing size={22} />} title="No reminders yet">Reminders are planned automatically as the expiry date approaches.</EmptyState> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Stage</th><th>Channel</th><th>Recipient</th><th>Scheduled</th><th>Status</th></tr></thead>
                <tbody>
                  {data.jobs.map((j) => (
                    <tr key={j.id}>
                      <td>{stageLabel(j.stage)}</td>
                      <td style={{ textTransform: "capitalize" }}>{j.channel}</td>
                      <td>{j.recipientType === "staff" ? "Owner & staff" : j.recipient}</td>
                      <td className="nowrap">{formatDateTime(j.scheduledFor, gym.timezone)}</td>
                      <td><JobBadge status={j.status} />{(j.lastError || j.skipReason) && <div className="xs muted">{j.lastError ?? j.skipReason}</div>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
        {tab === "activity" && (
          data.activity.length === 0 ? <EmptyState icon={<History size={22} />} title="No activity recorded" /> : (
            <ul className="timeline">
              {data.activity.map((a) => (
                <li key={a.id}>
                  <div className="strong small">{a.summary}</div>
                  <div className="xs muted">{formatDateTime(a.at, gym.timezone)} · {users.get(a.actorId) ?? "System"} · {a.action}</div>
                </li>
              ))}
            </ul>
          )
        )}
      </section>

      {modal?.kind === "renew" && <RenewModal memberId={m.id} onClose={() => setModal(null)} />}
      {modal?.kind === "pay" && <CollectPaymentModal memberId={m.id} onClose={() => setModal(null)} />}
      {modal?.kind === "payMs" && <CollectPaymentModal memberId={m.id} membershipId={modal.membershipId} onClose={() => setModal(null)} />}
      {modal?.kind === "checkin" && <CheckInModal memberId={m.id} onClose={() => setModal(null)} />}
      {modal?.kind === "edit" && <MemberFormModal memberId={m.id} onClose={() => setModal(null)} />}
      {modal?.kind === "status" && <StatusModal memberId={m.id} onClose={() => setModal(null)} />}
      {modal?.kind === "freeze" && <FreezeModal membershipId={modal.membershipId} onClose={() => setModal(null)} />}
      {modal?.kind === "refund" && <RefundModal payment={modal.payment} onClose={() => setModal(null)} />}
    </>
  );
}

function MemberCard({ memberId, name, code, plan, end }: { memberId: string; name: string; code: string; plan?: string; end?: string }) {
  const { gym } = useGym();
  const { token, left } = useRotatingToken(gym.id, memberId);
  return (
    <div className="member-card">
      <div className="row-between" style={{ alignItems: "flex-start" }}>
        <div>
          <div className="xs" style={{ opacity: 0.7, letterSpacing: "0.08em", textTransform: "uppercase" }}>Digital membership card</div>
          <div style={{ fontWeight: 750, fontSize: 18, marginTop: 4 }}>{gym.name}</div>
        </div>
        <Badge tone="brand">Member app preview</Badge>
      </div>
      <div className="row mt-16" style={{ alignItems: "flex-end", justifyContent: "space-between", flexWrap: "wrap", gap: 14 }}>
        <div>
          <div style={{ fontSize: 20, fontWeight: 700 }}>{name}</div>
          <div className="small" style={{ opacity: 0.8 }}>{code} · {plan ?? "No plan"}</div>
          <div className="small" style={{ opacity: 0.8 }}>Valid until {formatDate(end)}</div>
          <div className="xs mt-8" style={{ opacity: 0.65 }}>QR refreshes in {left}s · signed & gym-scoped</div>
        </div>
        <div className="qr-box"><QrImage value={token} size={112} /></div>
      </div>
    </div>
  );
}
