"use client";
import { BellRing, Megaphone, Play, RotateCw, Settings2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Avatar, Badge, EmptyState, errorInfo, Field, JobBadge, NoAccess, PageHeader, Pager, Tabs, usePaged, useToast } from "@/components/ui";
import { formatDateTime } from "@/lib/dates";
import { dispatchDue, planReminders, retryJob, stageLabel, uid } from "@/lib/domain";
import { useGym } from "@/lib/store";
import type { Channel, JobStatus } from "@/lib/types";
import { memberHref } from "@/lib/routes";

type Tab = "log" | "upcoming" | "announcements";

export default function NotificationsPage() {
  const { tenant, gym, run, can, db, now } = useGym();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("log");
  const [status, setStatus] = useState<JobStatus | "">("");
  const [channel, setChannel] = useState<Channel | "">("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<"all" | "active" | "expiring">("all");
  const [annErr, setAnnErr] = useState<Record<string, string>>({});

  const nowIso = now.toISOString();
  const logs = useMemo(() => {
    const m = new Map<string, string>();
    for (const l of db.notificationLogs) if (l.gymId === gym.id) m.set(l.jobId, l.message);
    return m;
  }, [db.notificationLogs, gym.id]);
  const done = useMemo(
    () =>
      tenant.jobs
        .filter((j) => j.status !== "pending" && (!status || j.status === status) && (!channel || j.channel === channel))
        .sort((a, b) => ((a.sentAt ?? a.scheduledFor) < (b.sentAt ?? b.scheduledFor) ? 1 : -1)),
    [tenant.jobs, status, channel],
  );
  const upcoming = useMemo(() => tenant.jobs.filter((j) => j.status === "pending").sort((a, b) => (a.scheduledFor < b.scheduledFor ? -1 : 1)), [tenant.jobs]);
  const weekAgo = new Date(now.getTime() - 7 * 86400000).toISOString();
  const week = tenant.jobs.filter((j) => j.status !== "pending" && j.scheduledFor >= weekAgo);
  const sent = week.filter((j) => j.status === "sent").length;
  const failed = week.filter((j) => j.status === "failed").length;
  const skipped = week.filter((j) => j.status === "skipped").length;
  const pagedLog = usePaged(done, 15, [status, channel].join());
  const pagedUp = usePaged(upcoming, 15);
  const announcements = db.announcements.filter((a) => a.gymId === gym.id).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  if (!can("notifications:view")) return <NoAccess what="reminders" />;

  const runNow = () => {
    const r = run((d, ctx) => {
      const created = planReminders(d, ctx.gymId, ctx.now);
      return { created, ...dispatchDue(d, ctx.gymId, ctx.now) };
    });
    toast(`Scheduler ran: ${r.created} planned, ${r.sent} sent, ${r.failed} failed, ${r.skipped} skipped`);
  };
  const retry = (id: string) => {
    try {
      const j = run((d, ctx) => retryJob(d, ctx, id));
      toast(j.status === "sent" ? "Delivered on retry" : `Retry ${j.status}: ${j.lastError ?? j.skipReason ?? ""}`, j.status === "sent" ? "ok" : "error");
    } catch (e) {
      toast(errorInfo(e).message, "error");
    }
  };
  const post = () => {
    const errs: Record<string, string> = {};
    if (title.trim().length < 3) errs.title = "Add a title (3+ characters)";
    if (body.trim().length < 5) errs.body = "Write a short message";
    setAnnErr(errs);
    if (Object.keys(errs).length) return;
    run((d, ctx) => {
      d.announcements.push({ id: uid(), gymId: ctx.gymId, title: title.trim(), body: body.trim(), audience, createdAt: ctx.now.toISOString(), createdBy: ctx.userId });
      d.auditLogs.unshift({ id: uid(), gymId: ctx.gymId, actorId: ctx.userId, action: "announcement.created", entity: "announcement", entityId: "-", summary: `Posted “${title.trim()}”`, at: ctx.now.toISOString() });
    });
    setTitle("");
    setBody("");
    toast("Announcement published to the member app");
  };

  const MemberCell = ({ id }: { id: string }) => {
    const m = tenant.memberById.get(id);
    return m ? (
      <Link href={memberHref(m.id)} className="cell-member" style={{ color: "inherit", textDecoration: "none", minWidth: 170 }}>
        <Avatar name={m.fullName} size="sm" />
        <div><b>{m.fullName}</b><small>{m.code}</small></div>
      </Link>
    ) : <span>—</span>;
  };

  return (
    <>
      <PageHeader
        title="Reminders & announcements"
        subtitle="The scheduler runs on the server every 15 minutes. It re-checks each membership before sending and never sends the same reminder twice."
        actions={
          <>
            {can("settings:manage") && <Link className="btn btn-secondary" href="/settings#reminders"><Settings2 size={16} /> Reminder settings</Link>}
            {can("notifications:manage") && <button className="btn btn-primary" onClick={runNow}><Play size={16} /> Run scheduler now</button>}
          </>
        }
      />
      <section className="grid grid-4">
        <div className="card kpi"><label>Sent · 7 days</label><strong>{sent}</strong><span className="kpi-foot">{sent + failed ? Math.round((sent / (sent + failed)) * 100) : 100}% delivery rate</span></div>
        <div className="card kpi"><label>Failed · 7 days</label><strong style={{ color: failed ? "var(--crit)" : undefined }}>{failed}</strong><span className="kpi-foot">{tenant.jobs.filter((j) => j.status === "failed" && j.retryable).length} can be retried</span></div>
        <div className="card kpi"><label>Skipped · 7 days</label><strong>{skipped}</strong><span className="kpi-foot">Renewed, frozen or opted out</span></div>
        <div className="card kpi"><label>Scheduled</label><strong>{upcoming.length}</strong><span className="kpi-foot">Stages: {gym.notificationPrefs.stages.map((s) => (s > 0 ? `${s}d` : s === 0 ? "day 0" : `+${-s}d`)).join(" · ")}</span></div>
      </section>

      <section className="card section card-pad">
        <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ id: "log", label: "Delivery log", count: done.length }, { id: "upcoming", label: "Scheduled", count: upcoming.length }, { id: "announcements", label: "Announcements", count: announcements.length }]} />
        {tab === "log" && (
          <>
            <div className="wrap-gap" style={{ marginBottom: 12 }}>
              <select className="select" style={{ width: "auto" }} aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as JobStatus | "")}>
                <option value="">All statuses</option><option value="sent">Sent</option><option value="failed">Failed</option><option value="skipped">Skipped</option>
              </select>
              <select className="select" style={{ width: "auto" }} aria-label="Channel" value={channel} onChange={(e) => setChannel(e.target.value as Channel | "")}>
                <option value="">All channels</option><option value="push">Push (FCM)</option><option value="email">Email</option>
              </select>
            </div>
            {done.length === 0 ? <EmptyState icon={<BellRing size={22} />} title="No deliveries yet" /> : (
              <div className="table-wrap">
                <table className="table rt">
                  <thead><tr><th>Member</th><th>Stage</th><th>Channel</th><th>Recipient</th><th>When</th><th>Result</th><th></th></tr></thead>
                  <tbody>
                    {pagedLog.slice.map((j) => (
                      <tr key={j.id}>
                        <td className="c-main"><MemberCell id={j.memberId} /></td>
                        <td className="c-meta nowrap">{stageLabel(j.stage)}</td>
                        <td className="c-meta"><Badge tone="neutral">{j.channel === "push" ? "Push" : "Email"}</Badge></td>
                        <td className="c-hide small">{j.recipientType === "staff" ? "Owner & staff" : j.recipient}</td>
                        <td className="c-meta nowrap small">{formatDateTime(j.sentAt ?? j.scheduledFor, gym.timezone)}{j.attempts > 1 && <div className="xs muted">{j.attempts} attempts</div>}</td>
                        <td className="c-full" style={{ maxWidth: 340 }}>
                          <JobBadge status={j.status} />
                          <div className="xs muted" style={{ marginTop: 3 }}>{j.status === "sent" ? logs.get(j.id) : j.lastError ?? j.skipReason}</div>
                        </td>
                        <td className="c-act r">{j.status === "failed" && j.retryable && can("notifications:manage") && <button className="btn btn-soft btn-sm" onClick={() => retry(j.id)}><RotateCw size={14} /> Retry</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager {...pagedLog} noun="deliveries" />
          </>
        )}
        {tab === "upcoming" && (
          upcoming.length === 0 ? <EmptyState icon={<BellRing size={22} />} title="Nothing scheduled">Reminders are planned as memberships approach expiry.</EmptyState> : (
            <>
              <div className="table-wrap">
                <table className="table rt">
                  <thead><tr><th>Member</th><th>Stage</th><th>Channel</th><th>Sends at ({gym.timezone})</th><th>Idempotency key</th></tr></thead>
                  <tbody>
                    {pagedUp.slice.map((j) => (
                      <tr key={j.id}>
                        <td className="c-main"><MemberCell id={j.memberId} /></td>
                        <td className="c-meta">{stageLabel(j.stage)}</td>
                        <td className="c-meta">{j.channel === "push" ? "Push" : "Email"} · {j.recipientType === "staff" ? "staff" : "member"}</td>
                        <td className="c-aside nowrap">{formatDateTime(j.scheduledFor, gym.timezone)}{j.scheduledFor <= nowIso && <div className="xs" style={{ color: "var(--warn)" }}>Due — next scheduler run</div>}</td>
                        <td className="c-hide"><span className="kbd">{j.idempotencyKey.split(":").slice(1).join(":")}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pager {...pagedUp} noun="scheduled reminders" />
            </>
          )
        )}
        {tab === "announcements" && (
          <div className="grid grid-2 collapse">
            <div className="stack">
              {announcements.length === 0 && <p className="muted small">No announcements yet.</p>}
              {announcements.map((a) => (
                <div key={a.id} className="card card-pad" style={{ boxShadow: "none" }}>
                  <div className="row-between">
                    <b>{a.title}</b>
                    <Badge tone="brand">{a.audience === "all" ? "All members" : a.audience === "active" ? "Active members" : "Expiring members"}</Badge>
                  </div>
                  <p className="small" style={{ margin: "6px 0" }}>{a.body}</p>
                  <div className="xs muted">{formatDateTime(a.createdAt, gym.timezone)}</div>
                </div>
              ))}
            </div>
            {can("announcements:manage") ? (
              <form className="card card-pad stack" style={{ boxShadow: "none", alignSelf: "start" }} onSubmit={(e) => { e.preventDefault(); post(); }}>
                <div className="row"><Megaphone size={18} color="var(--brand)" /><b>New announcement</b></div>
                <Field label="Title" error={annErr.title} htmlFor="an-t"><input id="an-t" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} /></Field>
                <Field label="Message" error={annErr.body} htmlFor="an-b"><textarea id="an-b" className="textarea" value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} /></Field>
                <Field label="Audience" htmlFor="an-a">
                  <select id="an-a" className="select" value={audience} onChange={(e) => setAudience(e.target.value as typeof audience)}>
                    <option value="all">All members</option><option value="active">Active members</option><option value="expiring">Expiring within 7 days</option>
                  </select>
                </Field>
                <button className="btn btn-primary">Publish to member app</button>
              </form>
            ) : (
              <p className="muted small">Only owners can publish announcements.</p>
            )}
          </div>
        )}
      </section>
    </>
  );
}
