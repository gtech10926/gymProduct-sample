"use client";
import { Check, Layers, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { FreezeModal, planDuration, PlanModal, RenewModal } from "@/components/modals";
import { Avatar, Badge, EmptyState, NoAccess, PageHeader, Pager, PhaseBadge, Tabs, usePaged } from "@/components/ui";
import { formatDate } from "@/lib/dates";
import { payState, type Phase } from "@/lib/domain";
import { formatMoney } from "@/lib/money";
import { useGym } from "@/lib/store";
import { memberHref } from "@/lib/routes";

const PHASE_TABS: { id: Phase | "all"; label: string }[] = [
  { id: "all", label: "All current" },
  { id: "active", label: "Active" },
  { id: "expiring", label: "Expiring ≤7d" },
  { id: "grace", label: "Grace" },
  { id: "expired", label: "Expired" },
  { id: "frozen", label: "Frozen" },
  { id: "upcoming", label: "Starts later" },
];

function Inner() {
  const { tenant, gym, snapshotList, can } = useGym();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const view = params.get("view") === "plans" ? "plans" : "memberships";
  const phase = (params.get("phase") ?? "all") as Phase | "all";
  const [modal, setModal] = useState<{ kind: "plan"; id?: string } | { kind: "renew"; id: string } | { kind: "freeze"; id: string } | null>(null);
  const go = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params.toString());
    Object.entries(patch).forEach(([k, v]) => (v ? p.set(k, v) : p.delete(k)));
    router.replace(`${path}?${p}`, { scroll: false });
  };

  const current = useMemo(() => snapshotList.filter((s) => s.member.status === "active" && s.current), [snapshotList]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: current.length };
    for (const s of current) c[s.phase] = (c[s.phase] ?? 0) + 1;
    return c;
  }, [current]);
  const rows = useMemo(
    () => current.filter((s) => phase === "all" || s.phase === phase).sort((a, b) => ((a.effectiveEnd ?? "") < (b.effectiveEnd ?? "") ? -1 : 1)),
    [current, phase],
  );
  const paged = usePaged(rows, 15, phase);
  const activeByPlan = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of current) if (s.phase !== "expired" && s.phase !== "grace") m.set(s.current!.planId, (m.get(s.current!.planId) ?? 0) + 1);
    return m;
  }, [current]);

  if (!can("members:view")) return <NoAccess what="memberships" />;

  return (
    <>
      <PageHeader
        title="Memberships & plans"
        subtitle="Every renewal, upgrade and freeze is kept as history — nothing is overwritten."
        actions={can("plans:manage") && <button className="btn btn-primary" onClick={() => setModal({ kind: "plan" })}><Plus size={16} /> New plan</button>}
      />
      <Tabs
        value={view}
        onChange={(v) => go({ view: v === "plans" ? "plans" : null, phase: null })}
        tabs={[
          { id: "memberships", label: "Memberships", count: current.length },
          { id: "plans", label: "Plans", count: tenant.plans.length },
        ]}
      />
      {view === "memberships" ? (
        <div className="card">
          <div className="toolbar">
            <div className="seg" role="group" aria-label="Filter by state" style={{ flexWrap: "wrap" }}>
              {PHASE_TABS.map((t) => (
                <button key={t.id} aria-pressed={phase === t.id} onClick={() => go({ phase: t.id === "all" ? null : t.id })}>
                  {t.label} <span className="num muted">{counts[t.id] ?? 0}</span>
                </button>
              ))}
            </div>
          </div>
          {rows.length === 0 ? (
            <EmptyState icon={<Layers size={22} />} title="Nothing here">No memberships in this state.</EmptyState>
          ) : (
            <div className="table-wrap">
              <table className="table rt">
                <thead><tr><th>Member</th><th>Plan</th><th>Period</th><th>State</th><th>Payment</th><th className="r"><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {paged.slice.map((s) => {
                    const ps = payState(tenant, s.current!);
                    return (
                      <tr key={s.member.id}>
                        <td className="c-main">
                          <Link href={memberHref(s.member.id)} className="cell-member" style={{ color: "inherit", textDecoration: "none" }}>
                            <Avatar name={s.member.fullName} />
                            <div><b>{s.member.fullName}</b><small>{s.member.code}</small></div>
                          </Link>
                        </td>
                        <td className="c-meta">{s.current!.planName}</td>
                        <td className="c-meta nowrap">{formatDate(s.current!.startDate)} – {formatDate(s.effectiveEnd)}</td>
                        <td className="c-aside"><PhaseBadge s={s} /></td>
                        <td className="c-meta"><Badge tone={ps === "paid" ? "good" : ps === "partial" ? "warn" : "crit"}>{ps[0].toUpperCase() + ps.slice(1)}</Badge></td>
                        <td className="c-act r nowrap">
                          {can("memberships:freeze") && (s.phase === "active" || s.phase === "expiring") && !s.hasRenewal && (
                            <button className="btn btn-ghost btn-sm" onClick={() => setModal({ kind: "freeze", id: s.current!.id })}>Freeze</button>
                          )}
                          {can("memberships:renew") && !s.hasRenewal && s.phase !== "upcoming" && (
                            <button className="btn btn-soft btn-sm" onClick={() => setModal({ kind: "renew", id: s.member.id })}>Renew</button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Pager {...paged} noun="memberships" />
        </div>
      ) : (
        <div className="grid grid-3 collapse">
          {tenant.plans.map((p) => (
            <div className="card plan-card" key={p.id} style={{ opacity: p.isActive ? 1 : 0.65 }}>
              <div className="row-between">
                <h3 style={{ fontSize: 16 }}>{p.name}</h3>
                {p.isActive ? <Badge tone="good">On sale</Badge> : <Badge tone="neutral">Archived</Badge>}
              </div>
              <div>
                <span className="price num">{formatMoney(p.price, gym.currency)}</span>
                <span className="muted"> / {planDuration(p)}</span>
              </div>
              <div className="small muted">{p.description}</div>
              <ul>
                {p.features.map((f) => (
                  <li key={f}><Check size={15} color="var(--good)" style={{ flex: "none", marginTop: 2 }} /> {f}</li>
                ))}
              </ul>
              <div className="row-between mt-8">
                <span className="small"><b className="num">{activeByPlan.get(p.id) ?? 0}</b> active members</span>
                {can("plans:manage") && <button className="btn btn-secondary btn-sm" onClick={() => setModal({ kind: "plan", id: p.id })}><Pencil size={14} /> Edit</button>}
              </div>
            </div>
          ))}
          {can("plans:manage") && (
            <button className="card plan-card" onClick={() => setModal({ kind: "plan" })} style={{ alignItems: "center", justifyContent: "center", borderStyle: "dashed", cursor: "pointer", minHeight: 220, color: "var(--brand-600)", fontWeight: 600 }}>
              <Plus size={22} /> Create a plan
              <span className="small muted" style={{ fontWeight: 400 }}>Monthly, quarterly, yearly or custom days</span>
            </button>
          )}
        </div>
      )}
      {modal?.kind === "plan" && <PlanModal planId={modal.id} onClose={() => setModal(null)} />}
      {modal?.kind === "renew" && <RenewModal memberId={modal.id} onClose={() => setModal(null)} />}
      {modal?.kind === "freeze" && <FreezeModal membershipId={modal.id} onClose={() => setModal(null)} />}
    </>
  );
}

export default function MembershipsPage() {
  return (
    <Suspense>
      <Inner />
    </Suspense>
  );
}
