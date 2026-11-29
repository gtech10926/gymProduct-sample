"use client";
import { Printer } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { BrandMark } from "@/components/AppShell";
import { methodLabel } from "@/components/modals";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatPhone } from "@/lib/domain";
import { formatMoney } from "@/lib/money";
import { useStore } from "@/lib/store";
import { memberHref } from "@/lib/routes";

export default function ReceiptPage() {
  return (
    <Suspense>
      <ReceiptView />
    </Suspense>
  );
}

function ReceiptView() {
  const id = useSearchParams().get("id") ?? "";
  const { ready, db, session, myGyms } = useStore();
  if (!ready) return null;
  const p = db.payments.find((x) => x.id === id);
  // Tenant check: only users with a role in the payment's gym may view it.
  if (!session || !p || !myGyms.some((g) => g.gym.id === p.gymId))
    return (
      <div className="splash">
        <div className="card card-pad">Receipt not found. <Link href="/">Back to GymFlow</Link></div>
      </div>
    );
  const gym = db.gyms.find((g) => g.id === p.gymId)!;
  const m = db.members.find((x) => x.id === p.memberId)!;
  const ms = db.memberships.find((x) => x.id === p.membershipId);
  const refunds = db.adjustments.filter((a) => a.paymentId === p.id);
  const staff = db.users.find((u) => u.id === p.recordedBy);
  return (
    <div style={{ padding: 16 }}>
      <div className="receipt">
        <div className="row-between">
          <div className="row">
            <BrandMark />
            <div>
              <div className="strong" style={{ fontSize: 17 }}>{gym.name}</div>
              <div className="xs muted">{gym.address}, {gym.city} · {formatPhone(gym.phone)}</div>
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div className="xs muted">RECEIPT</div>
            <div className="strong num">{p.receiptNo}</div>
          </div>
        </div>
        <div className="divider" style={{ margin: "20px 0" }} />
        <dl className="dl">
          <dt>Received from</dt><dd>{m.fullName} ({m.code})</dd>
          <dt>Phone</dt><dd>{formatPhone(m.phone)}</dd>
          <dt>Date</dt><dd>{formatDateTime(p.paidAt, gym.timezone)}</dd>
          <dt>For</dt><dd>{ms ? `${ms.planName} membership, ${formatDate(ms.startDate)} – ${formatDate(ms.endDate)}` : p.note ?? "General payment"}</dd>
          <dt>Method</dt><dd>{methodLabel(p.method)}{p.reference ? ` · Ref ${p.reference}` : ""}</dd>
          <dt>Recorded by</dt><dd>{staff?.name ?? "Staff"}</dd>
        </dl>
        <div className="divider" style={{ margin: "20px 0" }} />
        <div className="row-between">
          <span className="muted">Amount paid</span>
          <span className="num" style={{ fontSize: 26, fontWeight: 750 }}>{formatMoney(p.amount, gym.currency)}</span>
        </div>
        {refunds.map((r) => (
          <div className="row-between small" key={r.id} style={{ color: "var(--crit)", marginTop: 6 }}>
            <span>Refunded {formatDate(r.createdAt.slice(0, 10))} — {r.reason}</span>
            <span className="num">−{formatMoney(r.amount, gym.currency)}</span>
          </div>
        ))}
        <p className="xs muted mt-24">Computer-generated receipt from GymFlow. No signature required.</p>
        <div className="row no-print mt-16">
          <button className="btn btn-primary" onClick={() => window.print()}><Printer size={16} /> Print / Save as PDF</button>
          <Link className="btn btn-secondary" href={memberHref(m.id)}>View member</Link>
        </div>
      </div>
    </div>
  );
}
