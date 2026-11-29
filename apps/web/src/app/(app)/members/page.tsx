"use client";
import { ArrowDown, ArrowUp, Download, Search, UserPlus, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { CollectPaymentModal, MemberFormModal, RenewModal } from "@/components/modals";
import { Avatar, EmptyState, MemberStatusBadge, NoAccess, PageHeader, Pager, PhaseBadge, usePaged } from "@/components/ui";
import { dateInTz, formatDate } from "@/lib/dates";
import { formatPhone, type MemberSnapshot, type Phase } from "@/lib/domain";
import { formatMoney } from "@/lib/money";
import { computeDashboard, downloadCsv, EXPIRY_LABELS, matchesExpiry, type ExpiryFilter } from "@/lib/selectors";
import { useGym } from "@/lib/store";
import { memberHref } from "@/lib/routes";

type SortKey = "name" | "code" | "joined" | "expiry" | "balance" | "visit";
const PHASES: { id: Phase; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "expiring", label: "Expiring ≤7 days" },
  { id: "frozen", label: "Frozen" },
  { id: "grace", label: "Grace period" },
  { id: "expired", label: "Expired" },
  { id: "upcoming", label: "Starts later" },
  { id: "none", label: "No plan" },
];

function MembersInner() {
  const { tenant, gym, snapshotList, today, can } = useGym();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const [modal, setModal] = useState<{ kind: "add" } | { kind: "renew" | "pay"; id: string } | null>(null);

  const q = params.get("q") ?? "";
  const status = params.get("status") ?? "current";
  const phase = (params.get("phase") ?? "") as Phase | "";
  const expiry = (params.get("expiry") ?? "") as ExpiryFilter | "";
  const plan = params.get("plan") ?? "";
  const due = params.get("balance") === "due";
  const followup = params.get("followup") === "1";
  const sort = (params.get("sort") ?? (expiry ? "expiry" : "joined")) as SortKey;
  const dir = params.get("dir") ?? (sort === "name" || sort === "code" || sort === "expiry" ? "asc" : "desc");

  const setParam = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") p.delete(k);
      else p.set(k, v);
    }
    router.replace(`${path}${p.toString() ? `?${p}` : ""}`, { scroll: false });
  };

  const followIds = useMemo(
    () => (followup ? new Set(computeDashboard(tenant, snapshotList, today).followUps.map((s) => s.member.id)) : null),
    [followup, tenant, snapshotList, today],
  );

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const digits = needle.replace(/\D/g, "");
    const list = snapshotList.filter((s) => {
      const m = s.member;
      if (status === "current" ? m.status === "archived" : status !== "all" && m.status !== status) return false;
      if (phase && s.phase !== phase) return false;
      if (expiry && !matchesExpiry(s, expiry)) return false;
      if (plan && s.current?.planId !== plan) return false;
      if (due && s.balance <= 0) return false;
      if (followIds && !followIds.has(m.id)) return false;
      if (needle && !(m.fullName.toLowerCase().includes(needle) || m.code.toLowerCase().includes(needle) || (m.email ?? "").toLowerCase().includes(needle) || (digits.length >= 3 && m.phone.includes(digits)))) return false;
      return true;
    });
    const key = (s: MemberSnapshot): string | number => {
      switch (sort) {
        case "name": return s.member.fullName.toLowerCase();
        case "code": return Number(s.member.code.split("-")[1]) || 0;
        case "joined": return s.member.joinedOn;
        case "expiry": return s.effectiveEnd ?? "9999";
        case "balance": return s.balance;
        case "visit": return s.lastVisit ?? "";
      }
    };
    const mul = dir === "asc" ? 1 : -1;
    return list.sort((a, b) => (key(a) < key(b) ? -mul : key(a) > key(b) ? mul : 0));
  }, [snapshotList, q, status, phase, expiry, plan, due, followIds, sort, dir]);

  const paged = usePaged(rows, 15, [q, status, phase, expiry, plan, due, followup, sort, dir].join("|"));
  if (!can("members:view")) return <NoAccess what="members" />;

  const chips: { label: string; clear: Record<string, null> }[] = [];
  if (expiry) chips.push({ label: EXPIRY_LABELS[expiry], clear: { expiry: null } });
  if (phase) chips.push({ label: PHASES.find((p) => p.id === phase)?.label ?? phase, clear: { phase: null } });
  if (plan) chips.push({ label: `Plan: ${tenant.plans.find((p) => p.id === plan)?.name}`, clear: { plan: null } });
  if (due) chips.push({ label: "Has outstanding balance", clear: { balance: null } });
  if (followup) chips.push({ label: "Needs follow-up", clear: { followup: null } });

  const SortTh = ({ k, children, right }: { k: SortKey; children: string; right?: boolean }) => (
    <th className={right ? "r" : undefined} aria-sort={sort === k ? (dir === "asc" ? "ascending" : "descending") : "none"}>
      <button onClick={() => setParam({ sort: k, dir: sort === k && dir === "asc" ? "desc" : "asc" })}>
        {children}
        {sort === k && (dir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
      </button>
    </th>
  );

  const exportCsv = () =>
    downloadCsv(
      `${gym.slug}-members-${today}.csv`,
      rows.map((s) => ({
        member_id: s.member.code,
        name: s.member.fullName,
        phone: s.member.phone,
        email: s.member.email ?? "",
        status: s.member.status,
        membership: s.phase,
        plan: s.current?.planName ?? "",
        joined: s.member.joinedOn,
        expires: s.effectiveEnd ?? "",
        balance: (s.balance / 100).toFixed(2),
      })),
    );

  return (
    <>
      <PageHeader
        title="Members"
        subtitle={`${snapshotList.filter((s) => s.member.status !== "archived").length} members at ${gym.name}`}
        actions={
          <>
            {can("reports:view") && <button className="btn btn-secondary" onClick={exportCsv} disabled={!rows.length}><Download size={16} /> Export CSV</button>}
            {can("members:create") && <button className="btn btn-primary" onClick={() => setModal({ kind: "add" })}><UserPlus size={16} /> Add member</button>}
          </>
        }
      />
      <div className="card">
        <div className="toolbar">
          <div className="search">
            <Search size={15} />
            <input className="input" placeholder="Search name, ID, phone or email" value={q} onChange={(e) => setParam({ q: e.target.value })} aria-label="Search members" />
          </div>
          <select className="select" aria-label="Membership status" value={expiry ? `x:${expiry}` : phase} onChange={(e) => {
            const v = e.target.value;
            if (v.startsWith("x:")) setParam({ expiry: v.slice(2), phase: null });
            else setParam({ phase: v, expiry: null });
          }}>
            <option value="">All states</option>
            {PHASES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            <option disabled>──────────</option>
            {(Object.keys(EXPIRY_LABELS) as ExpiryFilter[]).map((k) => <option key={k} value={`x:${k}`}>{EXPIRY_LABELS[k]}</option>)}
          </select>
          <select className="select" aria-label="Plan" value={plan} onChange={(e) => setParam({ plan: e.target.value })}>
            <option value="">All plans</option>
            {tenant.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select className="select" aria-label="Member status" value={status} onChange={(e) => setParam({ status: e.target.value === "current" ? null : e.target.value })}>
            <option value="current">All except archived</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="suspended">Suspended</option>
            <option value="archived">Archived</option>
            <option value="all">Everyone</option>
          </select>
          <label className="check" style={{ marginLeft: "auto" }}>
            <input type="checkbox" checked={due} onChange={(e) => setParam({ balance: e.target.checked ? "due" : null })} /> Dues only
          </label>
        </div>
        {chips.length > 0 && (
          <div className="chips">
            {chips.map((c) => (
              <span className="chip" key={c.label}>
                {c.label}
                <button aria-label={`Remove filter ${c.label}`} onClick={() => setParam(c.clear)}><X size={11} /></button>
              </span>
            ))}
            <button className="link-btn small" onClick={() => router.replace(path)}>Clear all</button>
          </div>
        )}
        {rows.length === 0 ? (
          <EmptyState icon={<Users size={22} />} title="No members match" action={<button className="btn btn-secondary btn-sm" onClick={() => router.replace(path)}>Clear filters</button>}>
            Try a different search or remove a filter.
          </EmptyState>
        ) : (
          <div className="table-wrap" style={{ marginTop: chips.length ? 8 : 0 }}>
            <table className="table rt">
              <thead>
                <tr>
                  <SortTh k="name">Member</SortTh>
                  <th>Plan</th>
                  <SortTh k="joined">Joined</SortTh>
                  <SortTh k="expiry">Expires</SortTh>
                  <th>Status</th>
                  <SortTh k="balance" right>Balance</SortTh>
                  <SortTh k="visit">Last visit</SortTh>
                  <th className="r"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {paged.slice.map((s) => (
                  <tr key={s.member.id} className="clickable" onClick={() => router.push(memberHref(s.member.id))}>
                    <td className="c-main">
                      <div className="cell-member">
                        <Avatar name={s.member.fullName} />
                        <div>
                          <Link href={memberHref(s.member.id)} onClick={(e) => e.stopPropagation()} style={{ color: "inherit" }}>
                            <b>{s.member.fullName}</b>
                          </Link>
                          <small>{s.member.code} · {formatPhone(s.member.phone)}</small>
                        </div>
                      </div>
                    </td>
                    <td data-label="Plan" className="c-meta">{s.current?.planName ?? <span className="faint">—</span>}</td>
                    <td className="c-hide nowrap">{formatDate(s.member.joinedOn)}</td>
                    <td data-label="Expires" className="c-meta nowrap">{formatDate(s.effectiveEnd)}</td>
                    <td className="c-aside">
                      <div className="wrap-gap">
                        <PhaseBadge s={s} />
                        <MemberStatusBadge status={s.member.status} />
                      </div>
                    </td>
                    <td data-label="Due" className={`c-meta r num nowrap ${s.balance > 0 ? "" : "c-hide"}`} style={{ color: s.balance > 0 ? "var(--crit)" : undefined, fontWeight: s.balance > 0 ? 650 : undefined }}>
                      {s.balance > 0 ? formatMoney(s.balance, gym.currency) : "—"}
                    </td>
                    <td className="c-hide nowrap">{s.lastVisit ? formatDate(dateInTz(s.lastVisit, gym.timezone)) : <span className="faint">Never</span>}</td>
                    <td className="c-act r nowrap" onClick={(e) => e.stopPropagation()}>
                      {can("memberships:renew") && s.member.status !== "archived" && s.member.status !== "suspended" && !s.hasRenewal && ["expiring", "grace", "expired", "none"].includes(s.phase) ? (
                        <button className="btn btn-soft btn-sm" onClick={() => setModal({ kind: "renew", id: s.member.id })}>Renew</button>
                      ) : s.balance > 0 && can("payments:collect") ? (
                        <button className="btn btn-soft btn-sm" onClick={() => setModal({ kind: "pay", id: s.member.id })}>Collect</button>
                      ) : (
                        <button className="btn btn-ghost btn-sm hide-sm" onClick={() => router.push(memberHref(s.member.id))}>View</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager {...paged} noun="members" />
      </div>
      {modal?.kind === "add" && <MemberFormModal onClose={() => setModal(null)} onSaved={(id) => router.push(memberHref(id))} />}
      {modal?.kind === "renew" && <RenewModal memberId={modal.id} onClose={() => setModal(null)} />}
      {modal?.kind === "pay" && <CollectPaymentModal memberId={modal.id} onClose={() => setModal(null)} />}
    </>
  );
}

export default function MembersPage() {
  return (
    <Suspense>
      <MembersInner />
    </Suspense>
  );
}
