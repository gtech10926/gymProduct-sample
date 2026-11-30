"use client";
import { Lock } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { usePlan } from "@/lib/plan-context";
import { plans, planFor, type PlanFeatures } from "@/lib/plans";

/** Sales-demo control: switch which G-TECH package the app is showing. */
export function PlanSwitcher({ compact }: { compact?: boolean }) {
  const { plan, setPlan } = usePlan();
  return (
    <div className="plan-switch">
      {!compact && <span className="hide-sm plan-switch-label">Package:</span>}
      <div role="radiogroup" aria-label="Demo package" className="plan-seg">
        {plans.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={plan.id === p.id} title={`${p.code} · ${p.name}`} onClick={() => setPlan(p.id)} className={plan.id === p.id ? "on" : ""}>
            {p.short}
          </button>
        ))}
      </div>
      <Link href="/packages" className="plan-link">Packages →</Link>
    </div>
  );
}

/** Full-page screen shown when a page isn't part of the selected package. */
export function PlanLocked({ feature, requires, children }: { feature: string; requires: keyof PlanFeatures; children?: ReactNode }) {
  const { setPlan } = usePlan();
  const need = planFor(requires);
  return (
    <div className="card plan-locked">
      <span className="plan-locked-ico"><Lock size={22} /></span>
      <p className="plan-eyebrow">Not included in this package</p>
      <h1>{feature}</h1>
      <p className="muted">This feature is part of <b>{need.code} · {need.name}</b> and above.</p>
      {children}
      <div className="wrap-gap" style={{ justifyContent: "center", marginTop: 20 }}>
        <button className="btn btn-primary" onClick={() => setPlan(need.id)}>Preview in {need.short}</button>
        <Link href="/packages" className="btn btn-secondary">Compare packages</Link>
      </div>
    </div>
  );
}

/** Small inline lock for a section or widget inside a page. */
export function PlanInlineLock({ feature, requires }: { feature: string; requires: keyof PlanFeatures }) {
  const { setPlan } = usePlan();
  const need = planFor(requires);
  return (
    <div className="plan-inline">
      <Lock size={16} />
      <div className="grow">
        <b>{feature}</b>
        <div className="xs muted">Included in {need.code} · {need.name} and above</div>
      </div>
      <button className="btn btn-soft btn-sm" onClick={() => setPlan(need.id)}>Preview</button>
    </div>
  );
}

/** Renders children only when the active package includes the feature. */
export function Gate({ k, feature, children, fallback }: { k: keyof PlanFeatures; feature: string; children: ReactNode; fallback?: "inline" | "none" }) {
  const { has } = usePlan();
  if (has(k)) return <>{children}</>;
  return fallback === "none" ? null : <PlanInlineLock feature={feature} requires={k} />;
}
