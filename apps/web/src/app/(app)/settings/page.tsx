"use client";
import { Building2, MapPin, RotateCcw, Trash2, UserPlus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Avatar, Badge, Field, NoAccess, PageHeader, Switch, useToast } from "@/components/ui";
import { PlanInlineLock } from "@/components/PlanGate";
import { usePlan } from "@/lib/plan-context";
import type { PlanFeatures } from "@/lib/plans";
import { formatDate } from "@/lib/dates";
import { DomainError, formatPhone, memberLimitFor, normalizePhone, stageLabel, uid } from "@/lib/domain";
import { formatMoney } from "@/lib/money";
import { useGym } from "@/lib/store";
import type { Currency, DB, GymRole, GymSettings, NotificationPreferences, PhoneUniqueness } from "@/lib/types";

const TIMEZONES = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Kathmandu", "Asia/Dhaka", "Europe/London", "America/New_York", "Australia/Sydney"];
const CURRENCIES: Currency[] = ["INR", "AED", "USD", "GBP"];
const STAGES = [14, 7, 3, 1, 0, -3, -7];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function Section({ id, title, subtitle, children, feature }: { id?: string; title: string; subtitle?: string; children: ReactNode; feature?: keyof PlanFeatures }) {
  const { has } = usePlan();
  const locked = feature && !has(feature);
  return (
    <section id={id} className="card section" style={{ scrollMarginTop: 80 }}>
      <div className="card-head"><div><h2>{title}</h2>{subtitle && <div className="sub">{subtitle}</div>}</div></div>
      <div className="card-body">{locked ? <PlanInlineLock feature={title} requires={feature} /> : children}</div>
    </section>
  );
}

export default function SettingsPage() {
  const { gym, run, can, db, session, resetDemo } = useGym();
  const toast = useToast();
  const [p, setP] = useState(() => ({ name: gym.name, address: gym.address, city: gym.city, phone: formatPhone(gym.phone), email: gym.email, timezone: gym.timezone, currency: gym.currency, open: gym.workingHours.open, close: gym.workingHours.close, closedDays: gym.workingHours.closedDays }));
  const [rules, setRules] = useState<GymSettings>(() => ({ ...gym.settings }));
  const [prefs, setPrefs] = useState<NotificationPreferences>(() => structuredClone(gym.notificationPrefs));
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [staff, setStaff] = useState({ name: "", email: "", role: "staff" as GymRole });
  const [branch, setBranch] = useState({ name: "", address: "" });

  if (!can("settings:manage")) return <NoAccess what="gym settings" />;

  const save = (label: string, fn: (d: DB) => void) => {
    try {
      run((d, ctx) => {
        fn(d);
        d.auditLogs.unshift({ id: uid(), gymId: ctx.gymId, actorId: ctx.userId, action: "gym.settings_updated", entity: "gym", entityId: ctx.gymId, summary: `Updated ${label}`, at: ctx.now.toISOString() });
      });
      setErrs({});
      toast(`${label[0].toUpperCase() + label.slice(1)} saved`);
    } catch (e) {
      if (e instanceof DomainError) setErrs({ [e.field ?? "form"]: e.message });
    }
  };
  const g = (d: DB) => d.gyms.find((x) => x.id === gym.id)!;

  const saveProfile = () => {
    const e: Record<string, string> = {};
    if (p.name.trim().length < 2) e.name = "Enter the gym name";
    const phone = normalizePhone(p.phone, gym.country);
    if (!phone) e.phone = "Enter a valid phone number";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(p.email)) e.email = "Enter a valid email";
    if (p.open >= p.close) e.hours = "Closing time must be after opening time";
    if (p.currency !== gym.currency && db.payments.some((x) => x.gymId === gym.id)) e.currency = "Currency can't change after payments are recorded";
    setErrs(e);
    if (Object.keys(e).length) return;
    save("gym profile", (d) => {
      Object.assign(g(d), { name: p.name.trim(), address: p.address.trim(), city: p.city.trim(), phone, email: p.email.trim(), timezone: p.timezone, currency: p.currency, workingHours: { open: p.open, close: p.close, closedDays: p.closedDays } });
    });
  };

  const roles = db.gymUserRoles.filter((r) => r.gymId === gym.id);
  const branches = db.branches.filter((b) => b.gymId === gym.id);
  const flag = db.featureFlags.find((f) => f.key === "multi_branch");
  const multiBranch = !!flag && (flag.enabledGlobally || flag.enabledGymIds.includes(gym.id));
  const sub = db.subscriptions.find((s) => s.gymId === gym.id);
  const saas = db.saasPlans.find((x) => x.id === sub?.saasPlanId);
  const limit = memberLimitFor(db, gym.id);

  const addStaff = () => {
    const e: Record<string, string> = {};
    if (staff.name.trim().length < 2) e.staffName = "Enter a name";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(staff.email)) e.staffEmail = "Enter a valid email";
    setErrs(e);
    if (Object.keys(e).length) return;
    save("staff access", (d) => {
      let u = d.users.find((x) => x.email.toLowerCase() === staff.email.trim().toLowerCase());
      if (!u) {
        u = { id: uid(), name: staff.name.trim(), email: staff.email.trim(), phone: "", isPlatformAdmin: false };
        d.users.push(u);
      }
      if (d.gymUserRoles.some((r) => r.gymId === gym.id && r.userId === u!.id)) throw new DomainError("VALIDATION", "This person already has access", "staffEmail");
      d.gymUserRoles.push({ id: uid(), gymId: gym.id, userId: u.id, role: staff.role, createdAt: new Date().toISOString() });
    });
    setStaff({ name: "", email: "", role: "staff" });
  };
  const removeRole = (id: string) => {
    const r = roles.find((x) => x.id === id)!;
    if (r.userId === session.userId) return toast("You can't remove your own access", "error");
    if (r.role === "owner" && roles.filter((x) => x.role === "owner").length === 1) return toast("A gym needs at least one owner", "error");
    save("staff access", (d) => {
      d.gymUserRoles = d.gymUserRoles.filter((x) => x.id !== id);
    });
  };

  return (
    <>
      <PageHeader title="Settings" subtitle={`Configuration for ${gym.name}`} />
      <Section title="Gym profile" subtitle="Shown on receipts, reminders and the member app">
        <div className="form-grid">
          <Field label="Gym name" error={errs.name} htmlFor="s-name"><input id="s-name" className="input" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></Field>
          <Field label="Contact phone" error={errs.phone} htmlFor="s-phone"><input id="s-phone" className="input" value={p.phone} onChange={(e) => setP({ ...p, phone: e.target.value })} /></Field>
          <Field label="Address" htmlFor="s-addr"><input id="s-addr" className="input" value={p.address} onChange={(e) => setP({ ...p, address: e.target.value })} /></Field>
          <Field label="City" htmlFor="s-city"><input id="s-city" className="input" value={p.city} onChange={(e) => setP({ ...p, city: e.target.value })} /></Field>
          <Field label="Contact email" error={errs.email} htmlFor="s-email"><input id="s-email" className="input" type="email" value={p.email} onChange={(e) => setP({ ...p, email: e.target.value })} /></Field>
          <Field label="Timezone" htmlFor="s-tz" hint="Expiry dates and reminder times use this timezone">
            <select id="s-tz" className="select" value={p.timezone} onChange={(e) => setP({ ...p, timezone: e.target.value })}>{TIMEZONES.map((t) => <option key={t}>{t}</option>)}</select>
          </Field>
          <Field label="Currency" error={errs.currency} htmlFor="s-cur">
            <select id="s-cur" className="select" value={p.currency} onChange={(e) => setP({ ...p, currency: e.target.value as Currency })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
          </Field>
          <Field label="Working hours" error={errs.hours}>
            <div className="row">
              <input className="input" type="time" aria-label="Opens" value={p.open} onChange={(e) => setP({ ...p, open: e.target.value })} />
              <span className="muted">to</span>
              <input className="input" type="time" aria-label="Closes" value={p.close} onChange={(e) => setP({ ...p, close: e.target.value })} />
            </div>
          </Field>
          <div className="field full">
            <span className="label">Closed on</span>
            <div className="seg" role="group" aria-label="Closed days">
              {DAYS.map((d, i) => (
                <button key={d} type="button" aria-pressed={p.closedDays.includes(i)} onClick={() => setP({ ...p, closedDays: p.closedDays.includes(i) ? p.closedDays.filter((x) => x !== i) : [...p.closedDays, i] })}>{d}</button>
              ))}
            </div>
          </div>
        </div>
        <button className="btn btn-primary mt-16" onClick={saveProfile}>Save profile</button>
      </Section>

      <Section title="Membership rules">
        <div className="form-grid">
          <Field label="Grace period (days)" htmlFor="s-grace" hint="After expiry, before a member counts as expired">
            <input id="s-grace" className="input num" type="number" min={0} max={30} value={rules.graceDays} onChange={(e) => setRules({ ...rules, graceDays: Math.max(0, Math.min(30, Number(e.target.value) || 0)) })} />
          </Field>
          <Field label="Duplicate check-in window (minutes)" htmlFor="s-win">
            <input id="s-win" className="input num" type="number" min={5} max={720} value={rules.checkInWindowMinutes} onChange={(e) => setRules({ ...rules, checkInWindowMinutes: Math.max(5, Math.min(720, Number(e.target.value) || 5)) })} />
          </Field>
          <Field label="Duplicate phone numbers" htmlFor="s-dup">
            <select id="s-dup" className="select" value={rules.phoneUniqueness} onChange={(e) => setRules({ ...rules, phoneUniqueness: e.target.value as PhoneUniqueness })}>
              <option value="strict">Block — one member per number</option>
              <option value="warn">Warn — allow with confirmation (families)</option>
              <option value="off">Allow</option>
            </select>
          </Field>
          <div className="field" style={{ justifyContent: "flex-end" }}>
            <label className="check"><input type="checkbox" checked={rules.allowGraceCheckIn} onChange={(e) => setRules({ ...rules, allowGraceCheckIn: e.target.checked })} /> Allow check-in during grace period</label>
          </div>
        </div>
        <button className="btn btn-primary mt-16" onClick={() => save("membership rules", (d) => { const x = g(d).settings; Object.assign(x, { graceDays: rules.graceDays, checkInWindowMinutes: rules.checkInWindowMinutes, phoneUniqueness: rules.phoneUniqueness, allowGraceCheckIn: rules.allowGraceCheckIn }); })}>Save rules</button>
      </Section>

      <Section id="reminders" feature="reminders" title="Expiry reminders" subtitle="Sent by the server scheduler, in the gym's timezone">
        <div className="label">Send reminders</div>
        <div className="wrap-gap mt-8">
          {STAGES.map((s) => (
            <label key={s} className="check" style={{ padding: "6px 10px", border: "1px solid var(--line)", borderRadius: 10 }}>
              <input type="checkbox" checked={prefs.stages.includes(s)} onChange={(e) => setPrefs({ ...prefs, stages: e.target.checked ? [...prefs.stages, s].sort((a, b) => b - a) : prefs.stages.filter((x) => x !== s) })} />
              {stageLabel(s)}
            </label>
          ))}
        </div>
        <div className="grid grid-3 collapse mt-16">
          <div className="row-between card card-pad" style={{ boxShadow: "none" }}>
            <div><b>Push (FCM)</b><div className="xs muted">Android member app</div></div>
            <Switch label="Push notifications" checked={prefs.channels.push} onChange={(v) => setPrefs({ ...prefs, channels: { ...prefs.channels, push: v } })} />
          </div>
          <div className="row-between card card-pad" style={{ boxShadow: "none" }}>
            <div><b>Email</b><div className="xs muted">Members with an email address</div></div>
            <Switch label="Email reminders" checked={prefs.channels.email} onChange={(v) => setPrefs({ ...prefs, channels: { ...prefs.channels, email: v } })} />
          </div>
          <div className="row-between card card-pad" style={{ boxShadow: "none" }}>
            <div><b>WhatsApp</b><div className="xs muted">Needs a paid provider (BSP) — coming later</div></div>
            <Switch label="WhatsApp reminders" checked={false} disabled onChange={() => {}} />
          </div>
        </div>
        <div className="form-grid mt-16">
          <Field label="Send time" htmlFor="s-hour">
            <select id="s-hour" className="select" value={prefs.sendHour} onChange={(e) => setPrefs({ ...prefs, sendHour: Number(e.target.value) })}>
              {Array.from({ length: 15 }, (_, i) => i + 7).map((h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}
            </select>
          </Field>
          <div className="field" style={{ justifyContent: "flex-end" }}>
            <label className="check"><input type="checkbox" checked={prefs.notifyStaff} onChange={(e) => setPrefs({ ...prefs, notifyStaff: e.target.checked })} /> Also alert owner & staff on expiry day and follow-ups</label>
          </div>
        </div>
        {prefs.stages.length === 0 && <div className="form-warn mt-16">No stages selected — members won&apos;t get expiry reminders.</div>}
        <button className="btn btn-primary mt-16" onClick={() => save("reminder settings", (d) => { g(d).notificationPrefs = { ...prefs, channels: { ...prefs.channels, whatsapp: false } }; })}>Save reminders</button>
      </Section>

      <Section feature="staffRoles" title="Staff & roles" subtitle="Owners can manage everything; staff can register, collect payments and check members in.">
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Person</th><th>Role</th><th>Since</th><th></th></tr></thead>
            <tbody>
              {roles.map((r) => {
                const u = db.users.find((x) => x.id === r.userId)!;
                return (
                  <tr key={r.id}>
                    <td><div className="cell-member"><Avatar name={u.name} size="sm" /><div><b>{u.name}{u.id === session.userId && " (you)"}</b><small>{u.email}</small></div></div></td>
                    <td><Badge tone={r.role === "owner" ? "brand" : "neutral"}>{r.role === "owner" ? "Owner" : "Staff"}</Badge></td>
                    <td>{formatDate(r.createdAt.slice(0, 10))}</td>
                    <td className="r">{u.id !== session.userId && <button className="btn btn-ghost btn-sm" onClick={() => removeRole(r.id)} aria-label={`Remove ${u.name}`}><Trash2 size={14} /></button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="form-grid mt-16" style={{ gridTemplateColumns: "1fr 1fr 160px auto", alignItems: "end" }}>
          <Field label="Name" error={errs.staffName} htmlFor="st-n"><input id="st-n" className="input" value={staff.name} onChange={(e) => setStaff({ ...staff, name: e.target.value })} /></Field>
          <Field label="Email" error={errs.staffEmail} htmlFor="st-e"><input id="st-e" className="input" type="email" value={staff.email} onChange={(e) => setStaff({ ...staff, email: e.target.value })} /></Field>
          <Field label="Role" htmlFor="st-r">
            <select id="st-r" className="select" value={staff.role} onChange={(e) => setStaff({ ...staff, role: e.target.value as GymRole })}><option value="staff">Staff</option><option value="owner">Owner</option></select>
          </Field>
          <button className="btn btn-secondary" onClick={addStaff}><UserPlus size={16} /> Invite</button>
        </div>
        <p className="xs muted">In production an invite email with a sign-in link is sent; here access is granted immediately.</p>
      </Section>

      <Section feature="multiGym" title="Branches" subtitle={multiBranch ? "Members can be assigned a home branch" : "Multiple branches are available on request — ask G-TECH to enable them"}>
        <div className="stack">
          {branches.map((b) => (
            <div key={b.id} className="row">
              <MapPin size={16} color="var(--brand)" />
              <b>{b.name}</b>
              <span className="small muted">{b.address}</span>
              {b.isPrimary && <Badge tone="brand">Primary</Badge>}
            </div>
          ))}
        </div>
        {multiBranch && (
          <div className="form-grid mt-16" style={{ gridTemplateColumns: "1fr 1.5fr auto", alignItems: "end" }}>
            <Field label="Branch name" error={errs.branch} htmlFor="b-n"><input id="b-n" className="input" value={branch.name} onChange={(e) => setBranch({ ...branch, name: e.target.value })} /></Field>
            <Field label="Address" htmlFor="b-a"><input id="b-a" className="input" value={branch.address} onChange={(e) => setBranch({ ...branch, address: e.target.value })} /></Field>
            <button
              className="btn btn-secondary"
              onClick={() => {
                if (branch.name.trim().length < 2) return setErrs({ branch: "Enter a branch name" });
                save("branches", (d) => { d.branches.push({ id: uid(), gymId: gym.id, name: branch.name.trim(), address: branch.address.trim(), isPrimary: false, createdAt: new Date().toISOString() }); });
                setBranch({ name: "", address: "" });
              }}
            >
              <Building2 size={16} /> Add branch
            </button>
          </div>
        )}
      </Section>

      <Section title="GymFlow subscription">
        <div className="row-between" style={{ flexWrap: "wrap" }}>
          <div>
            <div className="strong">{saas?.name} · {saas ? formatMoney(saas.priceMonthly, "INR") : ""}/month</div>
            <div className="small muted">{limit.used} of {limit.limit} members used · {sub?.status === "trialing" ? `trial ends ${formatDate(sub.trialEndsOn)}` : sub?.status === "past_due" ? "payment overdue" : `renews ${formatDate(sub?.currentPeriodEnd)}`}</div>
          </div>
          <Badge tone={sub?.status === "active" ? "good" : sub?.status === "trialing" ? "brand" : "crit"}>{sub?.status.replace("_", " ")}</Badge>
        </div>
      </Section>

      <Section title="Demo data">
        <div className="row-between" style={{ flexWrap: "wrap" }}>
          <span className="small muted">Restore the original sample gyms, members and history. Changes you made in this browser are discarded.</span>
          <button className="btn btn-secondary" onClick={() => confirm("Reset all demo data?") && (resetDemo(), toast("Demo data restored"))}><RotateCcw size={16} /> Reset demo data</button>
        </div>
      </Section>
    </>
  );
}
