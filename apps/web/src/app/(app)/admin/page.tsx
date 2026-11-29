"use client";
import { Activity, Building2, Flag, IndianRupee, LifeBuoy, ScrollText, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge, Field, NoAccess, PageHeader, Switch, Tabs, useToast } from "@/components/ui";
import { addDays, diffDays, formatDate, formatDateTime, todayIn } from "@/lib/dates";
import { uid } from "@/lib/domain";
import { formatMoney, formatMoneyCompact, parseMoneyInput } from "@/lib/money";
import { useStore } from "@/lib/store";
import type { DB, GymStatus, SupportTicket } from "@/lib/types";

type Tab = "gyms" | "plans" | "flags" | "health" | "support" | "audit";

export default function AdminPage() {
  const { user, db, runPlatform, now } = useStore();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("gyms");
  const today = todayIn("Asia/Kolkata", now);
  const [planDraft, setPlanDraft] = useState<Record<string, { price: string; limit: string }>>({});

  // Aggregates only: counts and sums per gym. No member names, phones or payment rows leave this block.
  const gymRows = useMemo(() => {
    const weekAgo = new Date(now.getTime() - 7 * 86400000).toISOString();
    return db.gyms.map((g) => {
      const sub = db.subscriptions.find((s) => s.gymId === g.id);
      const plan = db.saasPlans.find((p) => p.id === sub?.saasPlanId);
      const members = db.members.filter((m) => m.gymId === g.id && m.status !== "archived").length;
      const jobs = db.notificationJobs.filter((j) => j.gymId === g.id && j.status !== "pending" && j.scheduledFor >= weekAgo);
      const sent = jobs.filter((j) => j.status === "sent").length;
      const failed = jobs.filter((j) => j.status === "failed");
      const errors = new Map<string, number>();
      failed.forEach((j) => { const k = (j.lastError ?? "").split(":")[0]; errors.set(k, (errors.get(k) ?? 0) + 1); });
      const topError = [...errors].sort((a, b) => b[1] - a[1])[0]?.[0];
      const checkins7 = db.attendance.filter((a) => a.gymId === g.id && a.checkedInAt >= weekAgo).length;
      return { g, sub, plan, members, sent, failed: failed.length, skipped: jobs.filter((j) => j.status === "skipped").length, topError, checkins7, mrr: sub?.status === "active" && plan ? plan.priceMonthly : 0 };
    });
  }, [db, now]);

  if (!user?.isPlatformAdmin) return <NoAccess what="the platform console" />;

  const audit = (d: DB, actorId: string, at: Date, action: string, entityId: string, summary: string) =>
    d.auditLogs.unshift({ id: uid(), gymId: null, actorId, action, entity: action.split(".")[1] ?? "platform", entityId, summary, at: at.toISOString() });

  const setGymStatus = (gymId: string, status: GymStatus) =>
    runPlatform((d, a, at) => {
      const g = d.gyms.find((x) => x.id === gymId)!;
      g.status = status;
      audit(d, a, at, "platform.gym_status", gymId, `${g.name} → ${status}`);
    });
  const setPlan = (gymId: string, planId: string) =>
    runPlatform((d, a, at) => {
      const s = d.subscriptions.find((x) => x.gymId === gymId)!;
      s.saasPlanId = planId;
      audit(d, a, at, "platform.subscription_changed", gymId, `${d.gyms.find((g) => g.id === gymId)!.name} moved to ${d.saasPlans.find((p) => p.id === planId)!.name}`);
    });
  const extendTrial = (gymId: string) =>
    runPlatform((d, a, at) => {
      const s = d.subscriptions.find((x) => x.gymId === gymId)!;
      s.trialEndsOn = addDays(s.trialEndsOn ?? today, 7);
      audit(d, a, at, "platform.trial_extended", gymId, `Trial extended to ${formatDate(s.trialEndsOn)} for ${d.gyms.find((g) => g.id === gymId)!.name}`);
    });
  const markPaid = (gymId: string) =>
    runPlatform((d, a, at) => {
      const s = d.subscriptions.find((x) => x.gymId === gymId)!;
      s.status = "active";
      s.currentPeriodEnd = addDays(today, 30);
      audit(d, a, at, "platform.subscription_paid", gymId, `Marked subscription paid for ${d.gyms.find((g) => g.id === gymId)!.name}`);
    });

  const totalMembers = gymRows.reduce((s, r) => s + r.members, 0);
  const mrr = gymRows.reduce((s, r) => s + r.mrr, 0);
  const trials = gymRows.filter((r) => r.sub?.status === "trialing");
  const sent = gymRows.reduce((s, r) => s + r.sent, 0);
  const failed = gymRows.reduce((s, r) => s + r.failed, 0);
  const openTickets = db.supportTickets.filter((t) => t.status !== "resolved").length;
  const gymName = (id: string) => db.gyms.find((g) => g.id === id)?.name ?? id;

  return (
    <>
      <PageHeader title="G-TECH platform console" subtitle="Manage gyms, SaaS plans and platform health. Gym member and payment records are never shown here." />
      <section className="grid grid-kpi">
        <div className="card kpi"><div className="kpi-top"><label>Gyms</label><span className="kpi-ico" style={{ background: "#efeafe", color: "#4a2fb3" }}><Building2 size={17} /></span></div><strong>{db.gyms.length}</strong><span className="kpi-foot">{db.gyms.filter((g) => g.status === "active").length} active · {trials.length} on trial</span></div>
        <div className="card kpi"><div className="kpi-top"><label>MRR</label><span className="kpi-ico" style={{ background: "#e8f1fd", color: "#1b5fb8" }}><IndianRupee size={17} /></span></div><strong>{formatMoneyCompact(mrr, "INR")}</strong><span className="kpi-foot">Paying subscriptions</span></div>
        <div className="card kpi"><div className="kpi-top"><label>Members on platform</label><span className="kpi-ico" style={{ background: "#e5f6ee", color: "#0c7a52" }}><Users size={17} /></span></div><strong>{totalMembers}</strong><span className="kpi-foot">Across all gyms</span></div>
        <div className="card kpi"><div className="kpi-top"><label>Reminder delivery · 7d</label><span className="kpi-ico" style={{ background: "#fff3dc", color: "#9a5800" }}><Activity size={17} /></span></div><strong>{sent + failed ? Math.round((sent / (sent + failed)) * 100) : 100}%</strong><span className="kpi-foot">{sent} sent · {failed} failed</span></div>
        <div className="card kpi"><div className="kpi-top"><label>Open support</label><span className="kpi-ico" style={{ background: "#ffece2", color: "#b4470f" }}><LifeBuoy size={17} /></span></div><strong>{openTickets}</strong><span className="kpi-foot">{db.supportTickets.filter((t) => t.priority === "high" && t.status !== "resolved").length} high priority</span></div>
      </section>

      <section className="card section card-pad">
        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "gyms", label: "Gyms", count: db.gyms.length },
            { id: "plans", label: "SaaS plans" },
            { id: "flags", label: "Feature flags" },
            { id: "health", label: "Notification health" },
            { id: "support", label: "Support", count: openTickets },
            { id: "audit", label: "Audit log" },
          ]}
        />
        {tab === "gyms" && (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Gym</th><th>Plan</th><th>Subscription</th><th className="r">Members</th><th className="r">Check-ins 7d</th><th>Account</th><th className="r">Actions</th></tr></thead>
              <tbody>
                {gymRows.map(({ g, sub, plan, members, checkins7 }) => (
                  <tr key={g.id}>
                    <td><b className="strong">{g.name}</b><div className="xs muted">{g.city}, {g.country} · {g.currency} · since {formatDate(g.createdAt.slice(0, 10))}</div></td>
                    <td>
                      <select className="select" style={{ width: "auto", padding: "5px 28px 5px 10px" }} aria-label={`Plan for ${g.name}`} value={sub?.saasPlanId} onChange={(e) => { setPlan(g.id, e.target.value); toast("Plan updated"); }}>
                        {db.saasPlans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </td>
                    <td>
                      <Badge tone={sub?.status === "active" ? "good" : sub?.status === "trialing" ? "brand" : "crit"}>{sub?.status.replace("_", " ")}</Badge>
                      <div className="xs muted">{sub?.status === "trialing" ? `ends ${formatDate(sub.trialEndsOn)} (${diffDays(today, sub.trialEndsOn!)}d)` : `period end ${formatDate(sub?.currentPeriodEnd)}`}</div>
                    </td>
                    <td className="r num">{members}<span className="muted"> / {plan?.memberLimit}</span></td>
                    <td className="r num">{checkins7}</td>
                    <td><Badge tone={g.status === "active" ? "good" : g.status === "trial" ? "brand" : "crit"}>{g.status}</Badge></td>
                    <td className="r nowrap">
                      {sub?.status === "trialing" && <button className="btn btn-ghost btn-sm" onClick={() => { extendTrial(g.id); toast("Trial extended by 7 days"); }}>+7d trial</button>}
                      {sub?.status === "past_due" && <button className="btn btn-ghost btn-sm" onClick={() => { markPaid(g.id); toast("Subscription marked paid"); }}>Mark paid</button>}
                      {g.status === "suspended" ? (
                        <button className="btn btn-soft btn-sm" onClick={() => { setGymStatus(g.id, sub?.status === "trialing" ? "trial" : "active"); toast(`${g.name} reactivated`); }}>Reactivate</button>
                      ) : (
                        <button className="btn btn-ghost btn-sm" style={{ color: "var(--crit)" }} onClick={() => confirm(`Suspend ${g.name}? Staff will be unable to make changes.`) && (setGymStatus(g.id, "suspended"), toast(`${g.name} suspended`))}>Suspend</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {tab === "plans" && (
          <div className="grid grid-3 collapse">
            {db.saasPlans.map((p) => {
              const draft = planDraft[p.id] ?? { price: String(p.priceMonthly / 100), limit: String(p.memberLimit) };
              const gymsOn = gymRows.filter((r) => r.plan?.id === p.id).length;
              return (
                <div key={p.id} className="card plan-card" style={{ boxShadow: "none" }}>
                  <div className="row-between"><h3 style={{ fontSize: 16 }}>{p.name}</h3><Badge tone="neutral">{gymsOn} gym{gymsOn === 1 ? "" : "s"}</Badge></div>
                  <div><span className="price num">{formatMoney(p.priceMonthly, "INR")}</span><span className="muted"> / month</span></div>
                  <ul>{p.features.map((f) => <li key={f}>• {f}</li>)}</ul>
                  <div className="form-grid">
                    <Field label="Price (₹/month)" htmlFor={`pp-${p.id}`}><input id={`pp-${p.id}`} className="input num" value={draft.price} onChange={(e) => setPlanDraft({ ...planDraft, [p.id]: { ...draft, price: e.target.value } })} /></Field>
                    <Field label="Member limit" htmlFor={`pl-${p.id}`}><input id={`pl-${p.id}`} className="input num" value={draft.limit} onChange={(e) => setPlanDraft({ ...planDraft, [p.id]: { ...draft, limit: e.target.value } })} /></Field>
                  </div>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      const price = parseMoneyInput(draft.price);
                      const limit = Number(draft.limit);
                      if (Number.isNaN(price) || price <= 0 || !Number.isInteger(limit) || limit < 1) return toast("Enter a valid price and limit", "error");
                      runPlatform((d, a, at) => {
                        Object.assign(d.saasPlans.find((x) => x.id === p.id)!, { priceMonthly: price, memberLimit: limit });
                        audit(d, a, at, "platform.saas_plan_updated", p.id, `${p.name}: ₹${price / 100}/month, ${limit} members`);
                      });
                      toast(`${p.name} plan updated`);
                    }}
                  >
                    Save
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {tab === "flags" && (
          <div className="stack">
            {db.featureFlags.map((f) => (
              <div key={f.key} className="card card-pad" style={{ boxShadow: "none" }}>
                <div className="row-between">
                  <div className="row"><Flag size={16} color="var(--brand)" /><div><span className="kbd">{f.key}</span><div className="small muted mt-8">{f.description}</div></div></div>
                  <div className="row small">Everyone <Switch label={`${f.key} for everyone`} checked={f.enabledGlobally} onChange={(v) => runPlatform((d, a, at) => { d.featureFlags.find((x) => x.key === f.key)!.enabledGlobally = v; audit(d, a, at, "platform.flag_changed", f.key, `${f.key} ${v ? "enabled" : "disabled"} globally`); })} /></div>
                </div>
                {!f.enabledGlobally && (
                  <div className="wrap-gap mt-16">
                    <span className="xs muted">Enabled for:</span>
                    {db.gyms.map((g) => {
                      const on = f.enabledGymIds.includes(g.id);
                      return (
                        <button key={g.id} className={`btn btn-sm ${on ? "btn-soft" : "btn-ghost"}`} aria-pressed={on} onClick={() => runPlatform((d, a, at) => {
                          const x = d.featureFlags.find((y) => y.key === f.key)!;
                          x.enabledGymIds = on ? x.enabledGymIds.filter((id) => id !== g.id) : [...x.enabledGymIds, g.id];
                          audit(d, a, at, "platform.flag_changed", f.key, `${f.key} ${on ? "disabled" : "enabled"} for ${g.name}`);
                        })}>
                          {on ? "✓ " : ""}{g.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {tab === "health" && (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Gym</th><th className="r">Sent</th><th className="r">Failed</th><th className="r">Skipped</th><th>Delivery rate</th><th>Top failure</th></tr></thead>
              <tbody>
                {gymRows.map((r) => {
                  const rate = r.sent + r.failed ? r.sent / (r.sent + r.failed) : 1;
                  return (
                    <tr key={r.g.id}>
                      <td className="strong">{r.g.name}</td>
                      <td className="r num">{r.sent}</td>
                      <td className="r num" style={{ color: r.failed ? "var(--crit)" : undefined }}>{r.failed}</td>
                      <td className="r num">{r.skipped}</td>
                      <td style={{ minWidth: 160 }}><div className="row"><div className="progress grow"><i style={{ width: `${rate * 100}%`, background: rate < 0.8 ? "var(--crit)" : undefined }} /></div><span className="num small">{Math.round(rate * 100)}%</span></div></td>
                      <td className="small">{r.topError ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="xs muted mt-8">Last 7 days. Most push failures are members without the app installed (no FCM token).</p>
          </div>
        )}
        {tab === "support" && (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Subject</th><th>Gym</th><th>Priority</th><th>Opened</th><th>Status</th></tr></thead>
              <tbody>
                {db.supportTickets.map((t) => (
                  <tr key={t.id}>
                    <td className="strong">{t.subject}</td>
                    <td>{gymName(t.gymId)}</td>
                    <td><Badge tone={t.priority === "high" ? "crit" : t.priority === "normal" ? "neutral" : "info"}>{t.priority}</Badge></td>
                    <td className="nowrap">{formatDateTime(t.createdAt, "Asia/Kolkata")}</td>
                    <td>
                      <select className="select" style={{ width: "auto", padding: "5px 28px 5px 10px" }} aria-label={`Status of ${t.subject}`} value={t.status} onChange={(e) => runPlatform((d, a, at) => {
                        d.supportTickets.find((x) => x.id === t.id)!.status = e.target.value as SupportTicket["status"];
                        audit(d, a, at, "platform.ticket_updated", t.id, `Ticket “${t.subject}” → ${e.target.value}`);
                      })}>
                        <option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {tab === "audit" && (
          <ul className="timeline">
            {db.auditLogs.filter((a) => a.gymId === null).slice(0, 50).map((a) => (
              <li key={a.id}>
                <div className="row small strong"><ScrollText size={14} /> {a.summary}</div>
                <div className="xs muted">{formatDateTime(a.at, "Asia/Kolkata")} · {db.users.find((u) => u.id === a.actorId)?.name ?? "System"} · <span className="kbd">{a.action}</span></div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
