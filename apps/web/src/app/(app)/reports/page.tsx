"use client";
import { Download } from "lucide-react";
import { useMemo, useState } from "react";
import { BarSeries } from "@/components/charts";
import { methodLabel } from "@/components/modals";
import { NoAccess, PageHeader } from "@/components/ui";
import { addDays, addMonthsClamped, dateInTz, daysInMonth, formatDate, monthLabel } from "@/lib/dates";
import { formatMoney, formatMoneyCompact } from "@/lib/money";
import { collectionsByDay, downloadCsv, lastMonths, revenueSeries, sumRange } from "@/lib/selectors";
import { useGym } from "@/lib/store";
import type { PaymentMethod } from "@/lib/types";

const METHODS: PaymentMethod[] = ["upi", "cash", "card", "bank_transfer", "online"];

export default function ReportsPage() {
  const { tenant, gym, today, can } = useGym();
  const months = useMemo(() => lastMonths(today, 12).reverse(), [today]);
  const [ym, setYm] = useState(months[0]);
  const [y, m] = ym.split("-").map(Number);
  const from = `${ym}-01`;
  const end = `${ym}-${String(daysInMonth(y, m)).padStart(2, "0")}`;
  const to = end > today ? today : end;
  const days = useMemo(() => collectionsByDay(tenant), [tenant]);
  const revenue12 = useMemo(() => revenueSeries(tenant, today, 12), [tenant, today]);
  const cur = gym.currency;

  const daily = useMemo(() => {
    const out = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const v = days.get(d);
      out.push({ date: d, gross: v?.gross ?? 0, refunds: v?.refunds ?? 0, net: v?.net ?? 0, count: v?.count ?? 0, byMethod: v?.byMethod });
    }
    return out;
  }, [days, from, to]);
  const totals = sumRange(days, from, to);
  const methodTotals = METHODS.map((k) => ({ k, v: daily.reduce((s, d) => s + (d.byMethod?.[k] ?? 0), 0) }));

  const att = useMemo(() => {
    const c = new Map<string, number>();
    for (const a of tenant.attendance) {
      const d = dateInTz(a.checkedInAt, gym.timezone);
      if (d >= from && d <= to) c.set(d, (c.get(d) ?? 0) + 1);
    }
    const out = [];
    for (let d = from; d <= to; d = addDays(d, 1)) out.push({ date: d, value: c.get(d) ?? 0 });
    return out;
  }, [tenant.attendance, gym.timezone, from, to]);

  const msStats = useMemo(() => {
    const inMonth = tenant.memberships.filter((x) => x.startDate >= from && x.startDate <= end && x.status !== "cancelled");
    const byType = { new: 0, renewal: 0, upgrade: 0, downgrade: 0 };
    inMonth.forEach((x) => byType[x.changeType]++);
    const byPlan = tenant.plans.map((p) => ({ name: p.name, count: inMonth.filter((x) => x.planId === p.id).length, value: inMonth.filter((x) => x.planId === p.id).reduce((s, x) => s + x.price - x.discount, 0) }));
    return { total: inMonth.length, byType, byPlan };
  }, [tenant, from, end]);

  if (!can("reports:view")) return <NoAccess what="reports" />;
  const prevYm = addMonthsClamped(from, -1).slice(0, 7);
  const prevTotals = sumRange(days, `${prevYm}-01`, addDays(from, -1));
  const delta = prevTotals.net ? ((totals.net - prevTotals.net) / prevTotals.net) * 100 : null;

  return (
    <>
      <PageHeader
        title="Reports"
        subtitle={`Collections, attendance and memberships · all times in ${gym.timezone}`}
        actions={
          <select className="select" style={{ width: "auto" }} value={ym} onChange={(e) => setYm(e.target.value)} aria-label="Report month">
            {months.map((x) => <option key={x} value={x}>{monthLabel(x).replace(" ", " 20")}</option>)}
          </select>
        }
      />
      <section className="grid grid-4">
        <div className="card kpi"><label>Net collections</label><strong>{formatMoneyCompact(totals.net, cur)}</strong><span className="kpi-foot">{delta === null ? "—" : <span className={delta >= 0 ? "trend-up" : "trend-down"}>{delta >= 0 ? "+" : ""}{delta.toFixed(1)}%</span>} vs {monthLabel(prevYm)}</span></div>
        <div className="card kpi"><label>Payments</label><strong>{totals.count}</strong><span className="kpi-foot">Refunds {formatMoney(totals.refunds, cur)}</span></div>
        <div className="card kpi"><label>Memberships sold</label><strong>{msStats.total}</strong><span className="kpi-foot">{msStats.byType.new} new · {msStats.byType.renewal} renewals · {msStats.byType.upgrade + msStats.byType.downgrade} plan changes</span></div>
        <div className="card kpi"><label>Check-ins</label><strong>{att.reduce((s, x) => s + x.value, 0)}</strong><span className="kpi-foot">Avg {(att.reduce((s, x) => s + x.value, 0) / Math.max(1, att.length)).toFixed(0)} per day</span></div>
      </section>

      <section className="card section">
        <div className="card-head">
          <div><h2>Monthly revenue</h2><div className="sub">Net collections · last 12 months</div></div>
          <button className="btn btn-secondary btn-sm" onClick={() => downloadCsv(`${gym.slug}-monthly-revenue.csv`, revenue12.map((r) => ({ month: r.month, net: (r.value / 100).toFixed(2) })))}><Download size={14} /> CSV</button>
        </div>
        <div className="card-body">
          <BarSeries data={revenue12} x="month" y="value" xFmt={(v) => monthLabel(v)} yFmt={(v) => formatMoneyCompact(v, cur)} tipLabel={(p) => monthLabel(p.month)} />
        </div>
      </section>

      <section className="grid grid-main section">
        <div className="card">
          <div className="card-head">
            <div><h2>Daily collections · {monthLabel(ym)}</h2><div className="sub">By payment method, net of refunds</div></div>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() =>
                downloadCsv(`${gym.slug}-collections-${ym}.csv`, daily.map((d) => ({
                  date: d.date, payments: d.count, gross: (d.gross / 100).toFixed(2), refunds: (d.refunds / 100).toFixed(2), net: (d.net / 100).toFixed(2),
                  ...Object.fromEntries(METHODS.map((k) => [k, ((d.byMethod?.[k] ?? 0) / 100).toFixed(2)])),
                })))
              }
            >
              <Download size={14} /> CSV
            </button>
          </div>
          <div className="table-wrap" style={{ maxHeight: 460, overflowY: "auto", marginTop: 12 }}>
            <table className="table">
              <thead><tr><th>Date</th><th className="r">Payments</th>{METHODS.filter((k) => methodTotals.find((x) => x.k === k)!.v > 0).map((k) => <th key={k} className="r">{methodLabel(k)}</th>)}<th className="r">Refunds</th><th className="r">Net</th></tr></thead>
              <tbody>
                {[...daily].reverse().map((d) => (
                  <tr key={d.date}>
                    <td className="nowrap">{formatDate(d.date)}</td>
                    <td className="r num">{d.count || "—"}</td>
                    {METHODS.filter((k) => methodTotals.find((x) => x.k === k)!.v > 0).map((k) => <td key={k} className="r num">{d.byMethod?.[k] ? formatMoney(d.byMethod[k], cur) : "—"}</td>)}
                    <td className="r num" style={{ color: d.refunds ? "var(--crit)" : undefined }}>{d.refunds ? `−${formatMoney(d.refunds, cur)}` : "—"}</td>
                    <td className="r num strong">{formatMoney(d.net, cur)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="stack">
          <div className="card card-pad">
            <h2 style={{ fontSize: 15 }}>Collections by method</h2>
            <div className="stack mt-16" style={{ gap: 10 }}>
              {methodTotals.filter((x) => x.v > 0).map((x) => (
                <div key={x.k}>
                  <div className="row-between small"><span>{methodLabel(x.k)}</span><b className="num">{formatMoney(x.v, cur)}</b></div>
                  <div className="progress mt-8"><i style={{ width: `${totals.gross ? (x.v / totals.gross) * 100 : 0}%` }} /></div>
                </div>
              ))}
              {totals.gross === 0 && <p className="muted small">No collections this month.</p>}
            </div>
          </div>
          <div className="card card-pad">
            <h2 style={{ fontSize: 15 }}>Memberships sold by plan</h2>
            <table className="table mt-8">
              <thead><tr><th>Plan</th><th className="r">Sold</th><th className="r">Value</th></tr></thead>
              <tbody>
                {msStats.byPlan.map((p) => <tr key={p.name}><td>{p.name}</td><td className="r num">{p.count}</td><td className="r num">{formatMoney(p.value, cur)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="card section">
        <div className="card-head">
          <div><h2>Daily attendance · {monthLabel(ym)}</h2><div className="sub">Total check-ins per day</div></div>
          <button className="btn btn-secondary btn-sm" onClick={() => downloadCsv(`${gym.slug}-attendance-${ym}.csv`, att.map((a) => ({ date: a.date, check_ins: a.value })))}><Download size={14} /> CSV</button>
        </div>
        <div className="card-body">
          <BarSeries data={att} x="date" y="value" height={200} xFmt={(v) => v.slice(8)} yFmt={(v) => String(v)} tipLabel={(p) => formatDate(p.date)} />
        </div>
      </section>
    </>
  );
}
