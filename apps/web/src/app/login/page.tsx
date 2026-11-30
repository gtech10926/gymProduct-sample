"use client";
import { ArrowRight, BellRing, CalendarCheck2, CreditCard, QrCode, ShieldCheck, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { BrandMark } from "@/components/AppShell";
import { PlanSwitcher } from "@/components/PlanGate";
import { Avatar } from "@/components/ui";
import { DEMO_USERS } from "@/lib/seed";
import { useStore } from "@/lib/store";

const FEATURES = [
  { icon: BellRing, text: "Automatic expiry reminders — 7, 3, 1 days and on expiry" },
  { icon: CreditCard, text: "UPI, cash and card payments with receipts" },
  { icon: QrCode, text: "Secure rotating-QR check-in" },
  { icon: Users, text: "Members, plans, freezes and renewals" },
  { icon: CalendarCheck2, text: "Attendance streaks and daily reports" },
  { icon: ShieldCheck, text: "Every gym's data fully isolated" },
];

export default function LoginPage() {
  const { ready, session, user, login } = useStore();
  const router = useRouter();
  useEffect(() => {
    if (ready && session && user) router.replace(user.isPlatformAdmin ? "/admin" : "/dashboard");
  }, [ready, session, user, router]);

  return (
    <div className="login">
      <section className="login-art">
        <div className="row">
          <BrandMark />
          <span className="brand-name" style={{ color: "#fff" }}>Gym<span>Flow</span></span>
        </div>
        <div>
          <h1>Run your gym. Never miss a renewal.</h1>
          <p className="mt-16">GymFlow keeps memberships, payments and attendance in one place — and reminds members before they lapse, automatically.</p>
          <div className="feature-list">
            {FEATURES.map((f) => (
              <div key={f.text}>
                <f.icon size={18} color="#b4a6ff" style={{ flex: "none", marginTop: 2 }} />
                {f.text}
              </div>
            ))}
          </div>
        </div>
        <p className="xs" style={{ color: "#6d7792" }}>© {new Date().getFullYear()} G-TECH · GymFlow</p>
      </section>
      <section className="login-panel">
        <div className="login-box">
          <h2 style={{ fontSize: 24, fontWeight: 750 }}>Sign in to the demo</h2>
          <p className="muted" style={{ margin: "6px 0 16px" }}>
            Pick an account to explore each role. Production sign-in uses phone OTP or email + password.
          </p>
          <div className="login-plan">
            <span className="xs muted">Preview a G-TECH package</span>
            <PlanSwitcher compact />
          </div>
          <div className="stack" style={{ gap: 10 }}>
            {DEMO_USERS.map((u) => (
              <button
                key={u.id}
                className="account"
                disabled={!ready}
                onClick={() => {
                  login(u.id);
                  router.replace(u.isPlatformAdmin ? "/admin" : "/dashboard");
                }}
              >
                <Avatar name={u.name} />
                <span className="grow">
                  <span className="strong" style={{ display: "block" }}>
                    {u.name}
                    {u.id === "u_ravi" && <span className="tier">Business Pro</span>}
                    {u.isPlatformAdmin && <span className="tier">G-TECH</span>}
                  </span>
                  <span className="small muted">{u.blurb}</span>
                </span>
                <ArrowRight size={18} color="var(--muted)" />
              </button>
            ))}
          </div>
          <p className="xs muted mt-24">Demo data is generated in your browser and never leaves it.</p>
        </div>
      </section>
    </div>
  );
}
