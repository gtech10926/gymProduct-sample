"use client";
import {
  BarChart3, Bell, Building2, CalendarCheck2, ChevronDown, CreditCard, Dumbbell, LayoutDashboard, LogOut, Menu, RotateCcw,
  Search, Settings, ShieldCheck, Users, BellRing, Layers, ScanLine, Lock,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { diffDays } from "@/lib/dates";
import { memberLimitFor } from "@/lib/domain";
import type { Permission } from "@/lib/rbac";
import { matchesExpiry } from "@/lib/selectors";
import { useStore } from "@/lib/store";
import { Avatar, PhaseBadge, Skeleton } from "./ui";
import { memberHref } from "@/lib/routes";
import { usePlan } from "@/lib/plan-context";
import type { PlanFeatures } from "@/lib/plans";
import { PlanLocked, PlanSwitcher } from "./PlanGate";

const NAV: { href: string; label: string; icon: typeof Users; perm: Permission; feature?: keyof PlanFeatures }[] = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard, perm: "dashboard:view" },
  { href: "/members", label: "Members", icon: Users, perm: "members:view" },
  { href: "/memberships", label: "Memberships & plans", icon: Layers, perm: "members:view" },
  { href: "/payments", label: "Payments", icon: CreditCard, perm: "payments:view" },
  { href: "/attendance", label: "Attendance", icon: CalendarCheck2, perm: "attendance:view" },
  { href: "/notifications", label: "Reminders", icon: BellRing, perm: "notifications:view", feature: "reminders" },
  { href: "/reports", label: "Reports", icon: BarChart3, perm: "reports:view", feature: "reports" },
  { href: "/settings", label: "Settings", icon: Settings, perm: "settings:manage" },
];

export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden>
      <Dumbbell size={18} color="#fff" />
    </span>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const s = useStore();
  const { has } = usePlan();
  const router = useRouter();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const isAdminPath = path.startsWith("/admin");

  useEffect(() => {
    if (!s.ready) return;
    if (!s.session || !s.user) router.replace("/login");
    else if (s.user.isPlatformAdmin && !isAdminPath) router.replace("/admin");
  }, [s.ready, s.session, s.user, isAdminPath, router]);

  useEffect(() => setOpen(false), [path]);

  const expiringSoon = useMemo(() => s.snapshotList.filter((x) => matchesExpiry(x, "3d")).length, [s.snapshotList]);

  if (!s.ready || !s.session || !s.user || (s.user.isPlatformAdmin && !isAdminPath)) {
    return (
      <div className="splash" aria-busy="true">
        <div style={{ width: 280 }} className="stack">
          <div className="row" style={{ justifyContent: "center" }}><BrandMark /></div>
          <Skeleton h={10} />
          <Skeleton h={10} w="70%" style={{ margin: "0 auto" }} />
        </div>
      </div>
    );
  }

  const admin = s.user.isPlatformAdmin;
  const sub = s.gym ? s.db.subscriptions.find((x) => x.gymId === s.gym!.id) : undefined;
  const limit = s.gym ? memberLimitFor(s.db, s.gym.id) : null;
  const current = NAV.find((n) => path.startsWith(n.href));
  const multiGym = has("multiGym") && s.myGyms.length > 1;
  // Page-level package gating (sales demo): locked pages show an upgrade screen instead.
  const locked: { feature: string; requires: keyof PlanFeatures } | null =
    admin ? null
    : current?.feature && !has(current.feature) ? { feature: current.label, requires: current.feature }
    : s.role === "staff" && !has("staffRoles") ? { feature: "Staff accounts & role-based access", requires: "staffRoles" }
    : null;

  return (
    <>
      <div className="shell">
        <aside className={`sidebar ${open ? "open" : ""}`} aria-label="Main navigation">
          <div className="brand">
            <BrandMark />
            <div>
              <div className="brand-name">Gym<span>Flow</span></div>
              <div className="brand-by">by G-TECH</div>
            </div>
          </div>
          {!admin && s.gym && (
            <div className="gym-switch">
              <span className="gym-logo">{s.gym.name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>
              <div className="grow">
                {multiGym ? (
                  <select aria-label="Switch gym" value={s.gym.id} onChange={(e) => s.switchGym(e.target.value)}>
                    {s.myGyms.map((g) => (
                      <option key={g.gym.id} value={g.gym.id}>{g.gym.name}</option>
                    ))}
                  </select>
                ) : (
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{s.gym.name}</div>
                )}
                <div className="xs" style={{ color: "var(--side-ink)" }}>{s.gym.city} · {s.role === "owner" ? "Owner" : "Staff"}</div>
              </div>
              {multiGym && <ChevronDown size={15} color="#a8b1c7" />}
            </div>
          )}
          <nav className="nav">
            {admin ? (
              <>
                <div className="nav-label">Platform</div>
                <Link href="/admin" className={path.startsWith("/admin") ? "active" : ""}>
                  <ShieldCheck size={18} /> Admin console
                </Link>
              </>
            ) : (
              <>
                <div className="nav-label">Workspace</div>
                {NAV.filter((n) => s.can(n.perm)).map((n) => (
                  <Link key={n.href} href={n.href} className={path.startsWith(n.href) ? "active" : ""} aria-current={path.startsWith(n.href) ? "page" : undefined}>
                    <n.icon size={18} /> {n.label}
                    {n.feature && !has(n.feature) && <Lock size={13} className="nav-lock" aria-label="Not in this package" />}
                    {n.href === "/memberships" && expiringSoon > 0 && <span className="count" aria-label={`${expiringSoon} expiring within 3 days`}>{expiringSoon}</span>}
                  </Link>
                ))}
              </>
            )}
          </nav>
          {!admin && limit && sub && (
            <div className="side-foot">
              <div className="row-between">
                <span><b>{limit.planName}</b> plan</span>
                <span className="num">{limit.used}/{limit.limit}</span>
              </div>
              <div className="meter"><i style={{ width: `${Math.min(100, (limit.used / limit.limit) * 100)}%` }} /></div>
              <div style={{ marginTop: 8 }}>
                {sub.status === "trialing" && sub.trialEndsOn && `Trial ends in ${diffDays(s.today, sub.trialEndsOn)} days`}
                {sub.status === "past_due" && <span style={{ color: "#ffb4a8" }}>Payment overdue — update billing</span>}
                {sub.status === "active" && "Members used on your plan"}
              </div>
            </div>
          )}
          {admin && <div className="side-foot">Super admins see platform aggregates only — never member or payment records of a gym.</div>}
        </aside>
        <div className={`scrim ${open ? "open" : ""}`} onClick={() => setOpen(false)} />
        <div className="main">
          <div className="demo-banner">
            <span className="grow" style={{ textAlign: "left" }}>
              <b>Demo mode</b>
              <span className="hide-sm"> — sample data stored only in this browser.</span>
            </span>
            {!admin && <PlanSwitcher />}
          </div>
          <header className="topbar">
            <button className="icon-btn hamburger" aria-label="Open menu" onClick={() => setOpen(true)}>
              <Menu size={18} />
            </button>
            <div className="m-title">
              {admin ? <BrandMark /> : <span className="gym-logo sm">{s.gym?.name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>}
              <div className="m-title-text">
                <b>{admin ? "Admin console" : current?.label ?? "Member"}</b>
                <span>{admin ? "G-TECH" : s.gym?.name}</span>
              </div>
            </div>
            <div className="crumbs">
              {admin ? "G-TECH" : s.gym?.name} / <b>{admin ? "Admin console" : current?.label ?? "Member"}</b>
            </div>
            {!admin && <GlobalSearch />}
            {!admin && (
              <Link href="/notifications" className="icon-btn" aria-label={`Reminders: ${expiringSoon} members expiring within 3 days`} style={{ marginLeft: admin ? "auto" : undefined }}>
                <Bell size={18} />
                {expiringSoon > 0 && <span className="dot num">{expiringSoon}</span>}
              </Link>
            )}
            <UserMenu />
          </header>
          {s.gym && s.gym.status === "suspended" && !admin && (
            <div className="form-error" style={{ borderRadius: 0 }}>This gym account is suspended by G-TECH. Data is read-only until it is reactivated.</div>
          )}
          <main className="content" id="main">
            {!admin && !s.gym ? <div className="card card-pad">You don&apos;t have access to any gym yet.</div> : locked ? <PlanLocked feature={locked.feature} requires={locked.requires} /> : <div key={s.gym?.id ?? "platform"}>{children}</div>}
          </main>
          {!admin && s.gym && <BottomNav onMore={() => setOpen(true)} />}
        </div>
      </div>
    </>
  );
}

function GlobalSearch() {
  const s = useStore();
  const [q, setQ] = useState("");
  const [focus, setFocus] = useState(false);
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement))) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const results = useMemo(() => {
    const n = q.trim().toLowerCase();
    if (n.length < 2) return [];
    const digits = n.replace(/\D/g, "");
    return s.snapshotList
      .filter((x) => x.member.status !== "archived" && (x.member.fullName.toLowerCase().includes(n) || x.member.code.toLowerCase().includes(n) || (digits.length >= 4 && x.member.phone.includes(digits))))
      .slice(0, 6);
  }, [q, s.snapshotList]);
  return (
    <div className="top-search">
      <Search size={16} />
      <input
        ref={ref}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => setFocus(true)}
        onBlur={() => setTimeout(() => setFocus(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && results[0]) {
            router.push(memberHref(results[0].member.id));
            setQ("");
          }
        }}
        placeholder="Search members…  ( / )"
        aria-label="Search members"
      />
      {focus && q.trim().length >= 2 && (
        <div className="results">
          {results.length === 0 && <div className="small muted" style={{ padding: 10 }}>No members match “{q}”</div>}
          {results.map((r) => (
            <Link key={r.member.id} href={memberHref(r.member.id)} className="person" style={{ padding: 8, borderRadius: 8, color: "inherit", textDecoration: "none" }} onClick={() => setQ("")}>
              <Avatar name={r.member.fullName} size="sm" />
              <span className="who">
                <b>{r.member.fullName}</b>
                <small>{r.member.code} · {r.current?.planName ?? "No plan"}</small>
              </span>
              <PhaseBadge s={r} />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const s = useStore();
  const { has } = usePlan();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  if (!s.user) return null;
  return (
    <div ref={ref} style={{ position: "relative", marginLeft: s.user.isPlatformAdmin ? "auto" : undefined }}>
      <button className="user-chip" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}>
        <Avatar name={s.user.name} size="sm" />
        <span className="small strong" style={{ whiteSpace: "nowrap" }}>{s.user.name.split(" ")[0]}</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className="menu" role="menu">
          <div style={{ padding: "8px 10px" }}>
            <div className="strong">{s.user.name}</div>
            <div className="xs muted">{s.user.email}</div>
          </div>
          <div className="divider" />
          {has("multiGym") && s.myGyms.length > 1 &&
            s.myGyms.map((g) => (
              <button key={g.gym.id} role="menuitem" onClick={() => { s.switchGym(g.gym.id); setOpen(false); }}>
                <Building2 size={15} /> {g.gym.name} {g.gym.id === s.gym?.id && <span className="badge b-brand" style={{ marginLeft: "auto" }}>Current</span>}
              </button>
            ))}
          <button
            role="menuitem"
            onClick={() => {
              if (confirm("Reset all demo data to the original sample? Your changes in this browser will be lost.")) {
                s.resetDemo();
                setOpen(false);
              }
            }}
          >
            <RotateCcw size={15} /> Reset demo data
          </button>
          <button role="menuitem" onClick={() => { s.logout(); router.replace("/login"); }}>
            <LogOut size={15} /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/** Phone-only tab bar: the four things the front desk does most, plus the full menu. */
function BottomNav({ onMore }: { onMore: () => void }) {
  const s = useStore();
  const path = usePathname();
  const items = [
    { href: "/dashboard", label: "Home", icon: LayoutDashboard, perm: "dashboard:view" as Permission },
    { href: "/members", label: "Members", icon: Users, perm: "members:view" as Permission },
    { href: "/attendance", label: "Check in", icon: ScanLine, perm: "attendance:view" as Permission, primary: true },
    { href: "/payments", label: "Payments", icon: CreditCard, perm: "payments:view" as Permission },
  ].filter((i) => s.can(i.perm));
  return (
    <nav className="bottom-nav" aria-label="Quick navigation">
      {items.map((i) => {
        const active = path.startsWith(i.href);
        return (
          <Link key={i.href} href={i.href} className={`${active ? "active" : ""} ${i.primary ? "primary" : ""}`} aria-current={active ? "page" : undefined}>
            <span className="bn-ico"><i.icon size={i.primary ? 22 : 20} /></span>
            <span className="bn-label">{i.label}</span>
          </Link>
        );
      })}
      <button type="button" onClick={onMore}>
        <span className="bn-ico"><Menu size={20} /></span>
        <span className="bn-label">More</span>
      </button>
    </nav>
  );
}
