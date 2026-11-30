"use client";
import { ArrowRight, Check, Eye, Minus, ShieldCheck, Wrench, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { BrandMark } from "@/components/AppShell";
import { usePlan } from "@/lib/plan-context";
import { agency, agencyWhatsapp, comparison, maintenanceLabel, maintenanceTerms, plans, type Plan, type PlanId } from "@/lib/plans";
import { useStore } from "@/lib/store";

/** G-TECH sales page – the three packages, each linked to a live preview of the GymFlow demo. */
export default function PackagesPage() {
  const { plan: current, setPlan } = usePlan();
  const { session, user, login } = useStore();
  const router = useRouter();
  useEffect(() => { document.title = "Packages · GymFlow by G-TECH"; }, []);

  const preview = (id: PlanId, to = "/dashboard") => {
    setPlan(id);
    // Open the demo as the gym owner so every feature of the package is visible.
    if (!session || !user || user.isPlatformAdmin || user.id !== "u_alex") login("u_alex");
    router.push(to);
  };
  const period = maintenanceTerms.period === "month" ? "monthly" : "yearly";

  return (
    <div className="pk">
      <header className="pk-hero">
        <div className="pk-wrap">
          <div className="row-between">
            <div className="row">
              <BrandMark />
              <span className="brand-name" style={{ color: "#fff" }}>{agency.name}</span>
            </div>
            <button className="pk-ghost" onClick={() => preview(current.id)}><Eye size={14} /> Open live demo</button>
          </div>
          <div className="pk-hero-copy">
            <p className="pk-eyebrow">Website & software packages for gyms, studios & fitness clubs</p>
            <h1>A premium gym platform, <em>sized for your business.</em></h1>
            <p>Choose a package and preview it live on our GymFlow demo. Every package is fully responsive, fast and built to keep your members renewing.</p>
          </div>
        </div>
      </header>

      <section className="pk-wrap pk-cards">
        {plans.map((p) => (
          <PlanCard key={p.id} plan={p} active={current.id === p.id} onPreview={() => preview(p.id)} />
        ))}
      </section>
      <p className="pk-wrap xs muted" style={{ textAlign: "center", marginTop: 18 }}>{agency.note}</p>

      <section className="pk-band">
        <div className="pk-wrap">
          <div className="pk-head center">
            <p className="pk-eyebrow dark">Compare</p>
            <h2>What’s in each package</h2>
          </div>
          <div className="table-wrap">
            <table className="pk-table">
              <thead>
                <tr>
                  <th>Feature</th>
                  {plans.map((p) => (
                    <th key={p.id} className={p.id === "professional" ? "hl" : ""}>
                      <span className="pk-code">{p.code}</span>
                      <span className="pk-short">{p.short}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {comparison.map((row) => (
                  <tr key={row.label}>
                    <td>{row.label}</td>
                    {row.plans.map((v, i) => (
                      <td key={i} className={i === 1 ? "hl" : ""}>
                        {v === true ? <Check size={18} color="var(--good)" aria-label="Included" /> : v === false ? <Minus size={16} color="var(--faint)" aria-label="Not included" /> : <span className="small strong">{v}</span>}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <td />
                  {plans.map((p, i) => (
                    <td key={p.id} className={i === 1 ? "hl" : ""}>
                      <button className="pk-textbtn" onClick={() => preview(p.id)}>Preview →</button>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section id="maintenance" className="pk-section">
        <div className="pk-wrap">
          <div className="pk-head">
            <p className="pk-eyebrow dark">Maintenance & support</p>
            <h2>{plans[0].maintenance.freeMonths} months free, then a simple {period} plan</h2>
            <p className="muted">Every package includes {plans[0].maintenance.freeMonths} months of free maintenance after launch. After that, maintenance continues at a fixed {period} fee.</p>
          </div>
          <div className="pk-grid3">
            {plans.map((p) => (
              <div key={p.id} className="card card-pad">
                <p className="pk-code">{p.code}</p>
                <p className="pk-title">{p.name}</p>
                <p className="mt-16 muted"><b className="strong">{p.maintenance.freeMonths} months</b> free</p>
                <p className="muted" style={{ margin: 0 }}>then <b className="strong">{maintenanceLabel(p)}</b></p>
              </div>
            ))}
          </div>
          <div className="pk-grid3 mt-16">
            <div className="card card-pad">
              <p className="pk-title row"><ShieldCheck size={20} color="var(--good)" /> What’s included</p>
              <ul className="pk-list">{maintenanceTerms.included.map((t) => <li key={t}><Check size={16} color="var(--good)" />{t}</li>)}</ul>
            </div>
            <div className="card card-pad">
              <p className="pk-title row"><X size={20} color="var(--crit)" /> Not included</p>
              <ul className="pk-list">{maintenanceTerms.excluded.map((t) => <li key={t}><X size={16} color="var(--crit)" />{t}</li>)}</ul>
            </div>
            <div className="card card-pad pk-darkcard">
              <p className="pk-title">Charged separately</p>
              <p className="small" style={{ margin: "2px 0 0", color: "#a8b1c7" }}>Not part of the package or maintenance fee</p>
              <ul className="pk-sep">
                {maintenanceTerms.separate.map((x) => <li key={x.item}><span>{x.item}</span><span>{x.note}</span></li>)}
              </ul>
            </div>
          </div>
          <p className="small muted mt-16">{maintenanceTerms.footnote}</p>
        </div>
      </section>

      <section className="pk-section" style={{ paddingTop: 0 }}>
        <div className="pk-wrap">
          <div className="pk-head">
            <p className="pk-eyebrow dark">Try the demo</p>
            <h2>See each package in action</h2>
          </div>
          <div className="pk-grid3">
            {[
              { id: "starter" as PlanId, title: "Members, payments & check-in", text: "Register members, sell plans, collect payments with receipts and check members in.", to: "/members" },
              { id: "professional" as PlanId, title: "Reminders, QR & reports", text: "Automatic expiry reminders, rotating-QR check-in, digital member card and revenue reports.", to: "/notifications" },
              { id: "business" as PlanId, title: "Multi-gym & staff roles", text: "Several gyms and branches under one login, staff accounts with role-based access and audit logs.", to: "/settings" },
            ].map((t) => {
              const p = plans.find((x) => x.id === t.id)!;
              return (
                <button key={t.id} className="card card-pad pk-try" onClick={() => preview(t.id, t.to)}>
                  <span className="pk-code">{p.code} · {p.short}</span>
                  <span className="pk-title">{t.title}</span>
                  <span className="muted grow">{t.text}</span>
                  <span className="pk-open">Open preview <ArrowRight size={14} /></span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <footer className="pk-foot">
        <div className="pk-wrap row-between" style={{ flexWrap: "wrap", gap: 20 }}>
          <div>
            <p className="pk-title" style={{ color: "#fff" }}>Ready to build yours?</p>
            <p className="small" style={{ margin: "4px 0 0", color: "#a8b1c7" }}>Talk to {agency.name} about your gym’s website and management system.</p>
          </div>
          <a className="btn btn-primary" href={agencyWhatsapp(`Hi ${agency.name}! I saw the GymFlow demo and I'd like to discuss a website for my gym.`)} target="_blank" rel="noreferrer">
            Talk to {agency.name} on WhatsApp
          </a>
        </div>
        <p className="pk-wrap xs" style={{ color: "#6d7792", marginTop: 28 }}>The gyms, members, payments and people in the GymFlow demo are fictional sample content.</p>
      </footer>
    </div>
  );
}

function PlanCard({ plan: p, active, onPreview }: { plan: Plan; active: boolean; onPreview: () => void }) {
  const featured = p.id === "professional";
  return (
    <article className={`pk-card ${featured ? "featured" : ""}`}>
      {p.ribbon && <span className="pk-ribbon">{p.ribbon}</span>}
      <p className="pk-code">{p.code}</p>
      <h2>{p.name}</h2>
      <p className="pk-aud">{p.audience}</p>
      <ul className="pk-list pk-feat">
        {p.inherits && <li className="strong"><Check size={16} />{p.inherits}</li>}
        {p.features.map((f) => <li key={f}><Check size={16} />{f}</li>)}
      </ul>
      <div className="pk-maint">
        <Wrench size={16} />
        <div>
          <b>{p.maintenance.freeMonths} months free maintenance</b>
          <div>Then {maintenanceLabel(p)} · <a href="#maintenance">what’s covered</a></div>
        </div>
      </div>
      <div className="stack" style={{ gap: 8, marginTop: 18 }}>
        <button className={`btn btn-block ${featured ? "btn-light" : "btn-primary"}`} onClick={onPreview}><Eye size={15} /> View live demo</button>
        <a className={`btn btn-block ${featured ? "btn-outline-light" : "btn-secondary"}`} href={agencyWhatsapp(`Hi ${agency.name}! I'm interested in ${p.code} · ${p.name} for my gym.`)} target="_blank" rel="noreferrer">
          Get this package
        </a>
      </div>
      {active && <p className="pk-current">● Currently previewing</p>}
    </article>
  );
}
