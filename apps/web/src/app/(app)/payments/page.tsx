"use client";
import { CreditCard, Download, Receipt, Search, Undo2, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { CollectPaymentModal, methodLabel, RefundModal } from "@/components/modals";
import { Avatar, Badge, EmptyState, NoAccess, PageHeader, Pager, usePaged } from "@/components/ui";
import { addDays, addMonthsClamped, dateInTz, formatDate, formatDateTime } from "@/lib/dates";
import { membershipBalance } from "@/lib/domain";
import { formatMoney, formatMoneyCompact } from "@/lib/money";
import { collectionsByDay, downloadCsv, sumRange } from "@/lib/selectors";
import { useGym } from "@/lib/store";
import type { Payment, PaymentMethod } from "@/lib/types";
import { memberHref, receiptHref } from "@/lib/routes";

type Range = "today" | "7d" | "month" | "last_month" | "all";
const RANGES: { id: Range; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "7d", label: "7 days" },
  { id: "month", label: "This month" },
  { id: "last_month", label: "Last month" },
  { id: "all", label: "All time" },
];

function Inner() {
  const { tenant, gym, today, can, db } = useGym();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const range = (params.get("range") ?? "month") as Range;
  const method = (params.get("method") ?? "") as PaymentMethod | "";
  const view = params.get("view") === "outstanding" ? "outstanding" : "payments";
  const [q, setQ] = useState("");
  const [modal, setModal] = useState<{ kind: "collect"; memberId?: string; membershipId?: string } | { kind: "refund"; p: Payment } | null>(null);
  const set = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params.toString());
    Object.entries(patch).forEach(([k, v]) => (v ? p.set(k, v) : p.delete(k)));
    router.replace(`${path}?${p}`, { scroll: false });
  };

  const [from, to] = useMemo((): [string, string] => {
    const ms = today.slice(0, 8) + "01";
    switch (range) {
      case "today": return [today, today];
      case "7d": return [addDays(today, -6), today];
      case "month": return [ms, today];
      case "last_month": return [addMonthsClamped(ms, -1), addDays(ms, -1)];
      default: return ["0000-01-01", "9999-12-31"];
    }
  }, [range, today]);

  const days = useMemo(() => collectionsByDay(tenant), [tenant]);
  const totals = sumRange(days, from, to);
  const byMethod = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [d, v] of days) if (d >= from && d <= to) for (const [k, n] of Object.entries(v.byMethod)) out[k] = (out[k] ?? 0) + n;
    return out;
  }, [days, from, to]);

  const rows = useMemo(() => {
    const n = q.trim().toLowerCase();
    return tenant.payments.filter((p) => {
      const d = dateInTz(p.paidAt, gym.timezone);
      if (d < from || d > to) return false;
      if (method && p.method !== method) return false;
      if (n) {
        const m = tenant.memberById.get(p.memberId);
        if (!(p.receiptNo.toLowerCase().includes(n) || m?.fullName.toLowerCase().includes(n) || m?.code.toLowerCase().includes(n) || p.reference?.toLowerCase().includes(n))) return false;
      }
      return true;
    });
  }, [tenant, from, to, method, q, gym.timezone]);

  const outstanding = useMemo(
    () =>
      tenant.memberships
        .filter((m) => m.status !== "cancelled")
        .map((m) => ({ m, bal: membershipBalance(tenant, m), member: tenant.memberById.get(m.memberId)! }))
        .filter((x) => x.bal > 0 && x.member && x.member.status !== "archived")
        .sort((a, b) => b.bal - a.bal),
    [tenant],
  );
  const outstandingTotal = outstanding.reduce((s, x) => s + x.bal, 0);
  const paged = usePaged(rows, 15, [range, method, q].join());
  const pagedOut = usePaged(outstanding, 15);
  const users = new Map(db.users.map((u) => [u.id, u.name]));

  if (!can("payments:view")) return <NoAccess what="payments" />;
  const cur = gym.currency;

  return (
    <>
      <PageHeader
        title="Payments"
        subtitle="Payments are immutable — refunds are recorded as separate adjustments."
        actions={
          <>
            {can("reports:view") && (
              <button
                className="btn btn-secondary"
                disabled={!rows.length}
                onClick={() =>
                  downloadCsv(`${gym.slug}-payments-${from}-${to}.csv`.replace("0000-01-01", "start").replace("9999-12-31", today), rows.map((p) => ({
                    receipt: p.receiptNo,
                    date: dateInTz(p.paidAt, gym.timezone),
                    member_id: tenant.memberById.get(p.memberId)?.code ?? "",
                    member: tenant.memberById.get(p.memberId)?.fullName ?? "",
                    method: p.method,
                    reference: p.reference ?? "",
                    amount: (p.amount / 100).toFixed(2),
                    refunded: ((tenant.refundsByPayment.get(p.id) ?? 0) / 100).toFixed(2),
                  })))
                }
              >
                <Download size={16} /> Export CSV
              </button>
            )}
            {can("payments:collect") && <button className="btn btn-primary" onClick={() => setModal({ kind: "collect" })}><Wallet size={16} /> Collect payment</button>}
          </>
        }
      />
      <section className="grid grid-4">
        <div className="card kpi"><label>Net collected</label><strong>{formatMoneyCompact(totals.net, cur)}</strong><span className="kpi-foot">{RANGES.find((r) => r.id === range)?.label}</span></div>
        <div className="card kpi"><label>Payments</label><strong>{totals.count}</strong><span className="kpi-foot">Gross {formatMoney(totals.gross, cur)}</span></div>
        <div className="card kpi"><label>Refunds</label><strong>{formatMoney(totals.refunds, cur)}</strong><span className="kpi-foot">As adjustments</span></div>
        <button className="card kpi" style={{ textAlign: "left", cursor: "pointer", font: "inherit" }} onClick={() => set({ view: "outstanding" })}>
          <label>Outstanding balances</label><strong style={{ color: "var(--crit)" }}>{formatMoneyCompact(outstandingTotal, cur)}</strong><span className="kpi-foot">{outstanding.length} memberships · view list</span>
        </button>
      </section>

      <div className="card section">
        <div className="toolbar">
          <div className="seg" role="group" aria-label="View">
            <button aria-pressed={view === "payments"} onClick={() => set({ view: null })}>Payments</button>
            <button aria-pressed={view === "outstanding"} onClick={() => set({ view: "outstanding" })}>Outstanding</button>
          </div>
          {view === "payments" && (
            <>
              <div className="seg" role="group" aria-label="Date range">
                {RANGES.map((r) => <button key={r.id} aria-pressed={range === r.id} onClick={() => set({ range: r.id })}>{r.label}</button>)}
              </div>
              <select className="select" aria-label="Method" value={method} onChange={(e) => set({ method: e.target.value || null })}>
                <option value="">All methods</option>
                {(["upi", "cash", "card", "bank_transfer", "online"] as PaymentMethod[]).map((m) => (
                  <option key={m} value={m}>{methodLabel(m)}{byMethod[m] ? ` · ${formatMoneyCompact(byMethod[m], cur)}` : ""}</option>
                ))}
              </select>
              <div className="search">
                <Search size={15} />
                <input className="input" placeholder="Receipt, member or reference" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search payments" />
              </div>
            </>
          )}
        </div>
        {view === "payments" ? (
          rows.length === 0 ? (
            <EmptyState icon={<CreditCard size={22} />} title="No payments in this period" action={can("payments:collect") && <button className="btn btn-primary btn-sm" onClick={() => setModal({ kind: "collect" })}>Collect a payment</button>} />
          ) : (
            <div className="table-wrap">
              <table className="table rt">
                <thead><tr><th>Receipt</th><th>Member</th><th>Date</th><th>Method</th><th>Recorded by</th><th className="r">Amount</th><th></th></tr></thead>
                <tbody>
                  {paged.slice.map((p) => {
                    const m = tenant.memberById.get(p.memberId);
                    const refunded = tenant.refundsByPayment.get(p.id) ?? 0;
                    return (
                      <tr key={p.id}>
                        <td data-label="Receipt" className="c-meta num strong">{p.receiptNo}</td>
                        <td className="c-main">{m ? <Link href={memberHref(m.id)} className="cell-member" style={{ color: "inherit", textDecoration: "none", minWidth: 160 }}><Avatar name={m.fullName} size="sm" /><div><b>{m.fullName}</b><small>{m.code}</small></div></Link> : "—"}</td>
                        <td className="c-meta nowrap">{formatDateTime(p.paidAt, gym.timezone)}</td>
                        <td className="c-meta">{methodLabel(p.method)}{p.reference && <div className="xs muted">{p.reference}</div>}</td>
                        <td className="c-hide">{users.get(p.recordedBy) ?? "Staff"}</td>
                        <td className="c-aside r num strong">{formatMoney(p.amount, cur)}{refunded > 0 && <div><Badge tone="crit">−{formatMoney(refunded, cur)} refunded</Badge></div>}</td>
                        <td className="c-act c-inline r nowrap">
                          <Link className="btn btn-ghost btn-sm" href={receiptHref(p.id)} target="_blank" aria-label={`Receipt ${p.receiptNo}`}><Receipt size={14} /></Link>
                          {can("payments:refund") && refunded < p.amount && <button className="btn btn-ghost btn-sm" aria-label={`Refund ${p.receiptNo}`} onClick={() => setModal({ kind: "refund", p })}><Undo2 size={14} /></button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : outstanding.length === 0 ? (
          <EmptyState icon={<Wallet size={22} />} title="No outstanding balances">Every membership is fully paid.</EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="table rt">
              <thead><tr><th>Member</th><th>Membership</th><th>Period</th><th className="r">Due</th><th className="r">Outstanding</th><th></th></tr></thead>
              <tbody>
                {pagedOut.slice.map(({ m, bal, member }) => (
                  <tr key={m.id}>
                    <td className="c-main"><Link href={memberHref(member.id)} className="cell-member" style={{ color: "inherit", textDecoration: "none" }}><Avatar name={member.fullName} size="sm" /><div><b>{member.fullName}</b><small>{member.code}</small></div></Link></td>
                    <td className="c-meta">{m.planName}</td>
                    <td className="c-meta nowrap">{formatDate(m.startDate)} – {formatDate(m.endDate)}</td>
                    <td className="c-hide r num">{formatMoney(m.price - m.discount, cur)}</td>
                    <td className="c-aside r num strong" style={{ color: "var(--crit)" }}>{formatMoney(bal, cur)}</td>
                    <td className="c-act r">{can("payments:collect") && <button className="btn btn-soft btn-sm" onClick={() => setModal({ kind: "collect", memberId: member.id, membershipId: m.id })}>Collect</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {view === "payments" ? <Pager {...paged} noun="payments" /> : <Pager {...pagedOut} noun="memberships" />}
      </div>
      {modal?.kind === "collect" && <CollectPaymentModal memberId={modal.memberId} membershipId={modal.membershipId} onClose={() => setModal(null)} />}
      {modal?.kind === "refund" && <RefundModal payment={modal.p} onClose={() => setModal(null)} />}
    </>
  );
}

export default function PaymentsPage() {
  return (
    <Suspense>
      <Inner />
    </Suspense>
  );
}
