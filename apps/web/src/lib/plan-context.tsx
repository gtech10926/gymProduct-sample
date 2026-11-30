"use client";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { defaultPlan, getPlan, isPlanId, type Plan, type PlanFeatures, type PlanId } from "./plans";

interface PlanCtx {
  plan: Plan;
  setPlan: (id: PlanId) => void;
  has: (k: keyof PlanFeatures) => boolean;
}

const Ctx = createContext<PlanCtx | null>(null);
const KEY = "gymflow.demo.plan";

/** Active G-TECH package. Set by `?plan=starter|professional|business` on any URL, the switcher, or /packages. */
export function PlanProvider({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [id, setId] = useState<PlanId>(defaultPlan);

  // Restore after mount (static export: localStorage isn't available during prerender).
  useEffect(() => {
    try {
      const s = localStorage.getItem(KEY);
      if (isPlanId(s)) setId(s);
    } catch { /* ignore */ }
  }, []);

  // ?plan= on any URL wins, and is remembered.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("plan");
    if (isPlanId(q)) setId(q);
  }, [path]);

  useEffect(() => {
    try { localStorage.setItem(KEY, id); } catch { /* ignore */ }
  }, [id]);

  const setPlan = useCallback((p: PlanId) => setId(p), []);
  const value = useMemo<PlanCtx>(() => {
    const plan = getPlan(id);
    return { plan, setPlan, has: (k) => plan.flags[k] };
  }, [id, setPlan]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePlan() {
  const c = useContext(Ctx);
  if (!c) throw new Error("usePlan must be used inside PlanProvider");
  return c;
}
