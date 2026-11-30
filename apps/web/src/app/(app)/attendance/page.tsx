"use client";
import { CalendarCheck2, CheckCircle2, Download, QrCode, ScanLine, Smartphone, UserCheck, XCircle } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { BarSeries } from "@/components/charts";
import { QrImage, useRotatingToken } from "@/components/MemberQr";
import { Avatar, Badge, EmptyState, errorInfo, MemberPicker, NoAccess, PageHeader, Pager, PhaseBadge, Tabs, usePaged, useToast } from "@/components/ui";
import { dateInTz, formatDate, formatTime } from "@/lib/dates";
import { checkEligibility, checkIn } from "@/lib/domain";
import { verifyQrToken } from "@/lib/qr";
import { attendanceByHour, downloadCsv } from "@/lib/selectors";
import { useGym } from "@/lib/store";
import { memberHref } from "@/lib/routes";
import { usePlan } from "@/lib/plan-context";
import { PlanInlineLock } from "@/components/PlanGate";

type Result = { ok: boolean; title: string; detail: string } | null;

export default function AttendancePage() {
  const { tenant, gym, snapshotList, snapshots, today, run, can, db } = useGym();
  const toast = useToast();
  const { has } = usePlan();
  const planQr = has("qrCheckin");
  const [modeRaw, setMode] = useState<"manual" | "qr">("qr");
  const mode = planQr ? modeRaw : "manual";
  const [memberId, setMemberId] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [result, setResult] = useState<Result>(null);
  const [busy, setBusy] = useState(false);
  const [day, setDay] = useState(today);
  const [simMember, setSimMember] = useState<string | null>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const qrEnabled = useMemo(() => {
    const f = db.featureFlags.find((x) => x.key === "qr_checkin");
    return !!f && (f.enabledGlobally || f.enabledGymIds.includes(gym.id));
  }, [db.featureFlags, gym.id]);

  const visits = useMemo(() => tenant.attendance.filter((a) => dateInTz(a.checkedInAt, gym.timezone) === day), [tenant, gym.timezone, day]);
  const hourly = useMemo(() => attendanceByHour(tenant, day, day).hours, [tenant, day]);
  const paged = usePaged(visits, 12, day);
  const users = new Map(db.users.map((u) => [u.id, u.name]));
  const snap = memberId ? snapshots.get(memberId) : undefined;
  const eligibility = snap ? checkEligibility(tenant, snap.member, today) : null;

  if (!can("attendance:view")) return <NoAccess what="attendance" />;

  const manual = () => {
    if (!memberId || !snap) return;
    try {
      run((d, ctx) => checkIn(d, ctx, { memberId, method: "manual" }));
      setResult({ ok: true, title: `${snap.member.fullName} checked in`, detail: `Valid until ${formatDate(snap.effectiveEnd)}` });
      toast(`${snap.member.fullName} checked in`);
      setMemberId(null);
    } catch (e) {
      setResult({ ok: false, title: "Check-in refused", detail: errorInfo(e).message });
    }
  };

  const scan = async (raw: string) => {
    if (!raw.trim()) return;
    setBusy(true);
    try {
      const { memberId: mid, nonce } = await verifyQrToken(raw, gym.id);
      const m = tenant.memberById.get(mid);
      if (!m) throw new Error("Unknown member");
      run((d, ctx) => checkIn(d, ctx, { memberId: mid, method: "qr", nonce }));
      setResult({ ok: true, title: `${m.fullName} checked in`, detail: `QR verified · ${m.code}` });
      toast(`${m.fullName} checked in via QR`);
    } catch (e) {
      setResult({ ok: false, title: "Scan rejected", detail: errorInfo(e).message });
    } finally {
      setBusy(false);
      setToken("");
      scanRef.current?.focus();
    }
  };

  return (
    <>
      <PageHeader
        title="Attendance"
        subtitle={`Eligibility is verified at every check-in · duplicate window ${gym.settings.checkInWindowMinutes} minutes`}
        actions={
          can("reports:view") && (
            <button
              className="btn btn-secondary"
              disabled={!visits.length}
              onClick={() =>
                downloadCsv(`${gym.slug}-attendance-${day}.csv`, visits.map((a) => ({
                  time: formatTime(a.checkedInAt, gym.timezone),
                  member_id: tenant.memberById.get(a.memberId)?.code ?? "",
                  member: tenant.memberById.get(a.memberId)?.fullName ?? "",
                  method: a.method,
                })))
              }
            >
              <Download size={16} /> Export day
            </button>
          )
        }
      />
      <section className="grid grid-main">
        <div className="card card-pad">
          <div className="row-between" style={{ marginBottom: 4 }}>
            <h2 style={{ fontSize: 15 }}>Check-in desk</h2>
            <Badge tone="brand" icon={<ScanLine size={13} />}>Front desk</Badge>
          </div>
          {can("attendance:checkin") ? (
            <>
              {planQr ? (
                <Tabs value={mode} onChange={(m) => { setMode(m); setResult(null); }} tabs={[{ id: "qr", label: "QR scan" }, { id: "manual", label: "Manual" }]} />
              ) : (
                <div style={{ marginBottom: 14 }}><PlanInlineLock feature="QR scan check-in" requires="qrCheckin" /></div>
              )}
              {result && (
                <div className={result.ok ? "form-info" : "form-error"} style={result.ok ? { background: "var(--good-bg)", color: "var(--good)", marginBottom: 14 } : { marginBottom: 14 }} role="status">
                  {result.ok ? <CheckCircle2 size={18} style={{ flex: "none" }} /> : <XCircle size={18} style={{ flex: "none" }} />}
                  <span><b>{result.title}</b><br />{result.detail}</span>
                </div>
              )}
              {mode === "manual" ? (
                <div className="stack">
                  <MemberPicker snapshots={snapshotList} value={memberId} onChange={(id) => { setMemberId(id); setResult(null); }} />
                  {eligibility && !eligibility.ok && <div className="form-warn">Not eligible: {eligibility.reason}</div>}
                  <button className="btn btn-primary" disabled={!memberId || !eligibility?.ok} onClick={manual}><UserCheck size={16} /> Check in</button>
                </div>
              ) : !qrEnabled ? (
                <p className="muted small">QR check-in is disabled for this gym by G-TECH.</p>
              ) : (
                <div className="stack">
                  <form onSubmit={(e) => { e.preventDefault(); scan(token); }} className="row">
                    <div className="input-prefix grow">
                      <span><QrCode size={15} /></span>
                      <input
                        ref={scanRef}
                        className="input"
                        placeholder="Scan member QR (USB/Bluetooth scanner types here)…"
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                        aria-label="Scanned QR token"
                        autoComplete="off"
                      />
                    </div>
                    <button className="btn btn-primary" disabled={busy || !token}>Verify</button>
                  </form>
                  <p className="xs muted" style={{ margin: 0 }}>
                    Tokens are HMAC-signed, scoped to {gym.name}, valid for ~60 seconds and single-use. A copied or screenshotted code is rejected.
                  </p>
                  <div className="divider" />
                  <SimulatedPhone memberId={simMember} setMemberId={setSimMember} onScan={(t) => scan(t)} />
                </div>
              )}
            </>
          ) : (
            <p className="muted small">Your role can view attendance but not check members in.</p>
          )}
        </div>
        <div className="card">
          <div className="card-head">
            <div>
              <h2>{day === today ? "Today" : formatDate(day)}</h2>
              <div className="sub">{visits.length} check-ins · {new Set(visits.map((v) => v.memberId)).size} members · {visits.length ? Math.round((visits.filter((v) => v.method === "qr").length / visits.length) * 100) : 0}% via QR</div>
            </div>
            <input type="date" className="input" style={{ width: "auto" }} value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Report date" />
          </div>
          <div className="card-body">
            <BarSeries data={hourly} x="hour" y="value" height={190} xFmt={(v) => `${v}h`} yFmt={(v) => String(v)} tipLabel={(p) => `${String(p.hour).padStart(2, "0")}:00 – ${String(p.hour + 1).padStart(2, "0")}:00`} />
          </div>
        </div>
      </section>

      <section className="card section">
        <div className="card-head">
          <div>
            <h2>Check-ins · {formatDate(day)}</h2>
            <div className="sub">Newest first</div>
          </div>
        </div>
        {visits.length === 0 ? (
          <EmptyState icon={<CalendarCheck2 size={22} />} title="No check-ins">No one has checked in on this day yet.</EmptyState>
        ) : (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="table rt">
              <thead><tr><th>Time</th><th>Member</th><th>Membership</th><th>Method</th><th>Recorded by</th></tr></thead>
              <tbody>
                {paged.slice.map((a) => {
                  const s = snapshots.get(a.memberId);
                  return (
                    <tr key={a.id}>
                      <td className="c-aside num strong">{formatTime(a.checkedInAt, gym.timezone)}</td>
                      <td className="c-main">{s ? <Link href={memberHref(s.member.id)} className="cell-member" style={{ color: "inherit", textDecoration: "none" }}><Avatar name={s.member.fullName} size="sm" /><div><b>{s.member.fullName}</b><small>{s.member.code}</small></div></Link> : "—"}</td>
                      <td className="c-meta">{s && <PhaseBadge s={s} />}</td>
                      <td className="c-meta"><Badge tone={a.method === "qr" ? "brand" : "neutral"}>{a.method === "qr" ? "QR scan" : "Manual"}</Badge></td>
                      <td className="c-hide">{users.get(a.recordedBy) ?? "Staff"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pager {...paged} noun="check-ins" />
      </section>
    </>
  );
}

function SimulatedPhone({ memberId, setMemberId, onScan }: { memberId: string | null; setMemberId: (id: string | null) => void; onScan: (token: string) => void }) {
  const { snapshotList } = useGym();
  return (
    <div>
      <div className="row" style={{ marginBottom: 8 }}>
        <Smartphone size={16} color="var(--brand)" />
        <span className="strong small">Try it: simulate a member&apos;s phone</span>
      </div>
      <MemberPicker snapshots={snapshotList} value={memberId} onChange={setMemberId} />
      {memberId && <PhoneQr memberId={memberId} onScan={onScan} />}
    </div>
  );
}

function PhoneQr({ memberId, onScan }: { memberId: string; onScan: (t: string) => void }) {
  const { gym } = useGym();
  const { token, left } = useRotatingToken(gym.id, memberId);
  const [lastScanned, setLast] = useState("");
  return (
    <div className="row mt-16" style={{ alignItems: "center", gap: 16, flexWrap: "wrap" }}>
      <div className="qr-box" style={{ border: "1px solid var(--line)" }}><QrImage value={token} size={120} /></div>
      <div className="stack" style={{ gap: 8, flex: 1, minWidth: 180 }}>
        <span className="xs muted">Refreshes in {left}s</span>
        <button className="btn btn-soft btn-sm" disabled={!token} onClick={() => { setLast(token); onScan(token); }}>Scan this code</button>
        <button className="btn btn-ghost btn-sm" disabled={!lastScanned} onClick={() => onScan(lastScanned)} title="Re-submit the previous token to see replay protection">Replay last scan (should fail)</button>
      </div>
    </div>
  );
}
