"use client";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Clock, Lock, PauseCircle, Search, Snowflake, X, XCircle, CalendarClock, MinusCircle } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { formatDate } from "@/lib/dates";
import { DomainError, type MemberSnapshot, type Phase } from "@/lib/domain";

// ───────── Toasts ─────────
type Toast = { id: number; kind: "ok" | "error"; text: string };
const ToastCtx = createContext<(text: string, kind?: Toast["kind"]) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: Toast["kind"] = "ok") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind === "error" ? "error" : ""}`}>
            {t.kind === "error" ? <XCircle size={18} /> : <CheckCircle2 size={18} color="#7ee2b8" />}
            <span>{t.text}</span>
            <button aria-label="Dismiss" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
              <X size={16} />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** Maps an exception to a user-facing message + optional field. */
export function errorInfo(e: unknown): { message: string; field?: string; code?: string } {
  if (e instanceof DomainError) return { message: e.message, field: e.field, code: e.code };
  console.error(e);
  return { message: "Something went wrong. Please try again." };
}

// ───────── Modal ─────────
export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>("input:not([type=hidden]),select,textarea,button:not([data-close])");
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && ref.current) {
        const els = ref.current.querySelectorAll<HTMLElement>("a,button,input,select,textarea,[tabindex]:not([tabindex='-1'])");
        const list = Array.from(els).filter((x) => !x.hasAttribute("disabled"));
        if (!list.length) return;
        const [a, b] = [list[0], list[list.length - 1]];
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault();
          b.focus();
        } else if (!e.shiftKey && document.activeElement === b) {
          e.preventDefault();
          a.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="icon-btn" data-close aria-label="Close" onClick={onClose} style={{ width: 32, height: 32 }}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, error, hint, children, full, htmlFor }: { label: string; error?: string; hint?: ReactNode; children: ReactNode; full?: boolean; htmlFor?: string }) {
  return (
    <div className={`field ${full ? "full" : ""}`}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {error ? <span className="err" role="alert">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </label>
  );
}

// ───────── Badges ─────────
type Tone = "good" | "warn" | "serious" | "crit" | "info" | "brand" | "neutral";
export function Badge({ tone = "neutral", children, icon }: { tone?: Tone; children: ReactNode; icon?: ReactNode }) {
  return (
    <span className={`badge b-${tone}`}>
      {icon}
      {children}
    </span>
  );
}

export function PhaseBadge({ s }: { s: Pick<MemberSnapshot, "phase" | "daysLeft" | "current" | "hasRenewal"> }) {
  const d = s.daysLeft ?? 0;
  switch (s.phase as Phase) {
    case "active":
      return <Badge tone="good" icon={<CheckCircle2 size={13} />}>{s.hasRenewal ? "Active · renewed" : "Active"}</Badge>;
    case "expiring":
      return <Badge tone="warn" icon={<Clock size={13} />}>{d === 0 ? "Expires today" : `${d} day${d > 1 ? "s" : ""} left`}</Badge>;
    case "frozen":
      return <Badge tone="info" icon={<Snowflake size={13} />}>Frozen</Badge>;
    case "grace":
      return <Badge tone="serious" icon={<AlertTriangle size={13} />}>Grace · {-d}d</Badge>;
    case "expired":
      return <Badge tone="crit" icon={<XCircle size={13} />}>Expired</Badge>;
    case "upcoming":
      return <Badge tone="brand" icon={<CalendarClock size={13} />}>Starts {formatDate(s.current?.startDate)}</Badge>;
    default:
      return <Badge tone="neutral" icon={<MinusCircle size={13} />}>No plan</Badge>;
  }
}

export function MemberStatusBadge({ status }: { status: string }) {
  if (status === "active") return null;
  const tone: Tone = status === "suspended" ? "crit" : "neutral";
  return <Badge tone={tone} icon={status === "suspended" ? <PauseCircle size={13} /> : undefined}>{status[0].toUpperCase() + status.slice(1)}</Badge>;
}

export function JobBadge({ status }: { status: string }) {
  const tone: Tone = status === "sent" ? "good" : status === "failed" ? "crit" : status === "skipped" ? "neutral" : "info";
  const icon = status === "sent" ? <CheckCircle2 size={13} /> : status === "failed" ? <XCircle size={13} /> : status === "skipped" ? <MinusCircle size={13} /> : <Clock size={13} />;
  return <Badge tone={tone} icon={icon}>{status[0].toUpperCase() + status.slice(1)}</Badge>;
}

// ───────── Avatar ─────────
const AV = [
  ["#efeafe", "#4a2fb3"],
  ["#e5f6ee", "#0c7a52"],
  ["#fff1e5", "#a8501a"],
  ["#e8f1fd", "#1b5fb8"],
  ["#fdecf3", "#a3305f"],
  ["#eef0f5", "#3f4a5f"],
];
export function initials(name: string) {
  const p = name.trim().split(/\s+/);
  return ((p[0]?.[0] ?? "") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
}
export function Avatar({ name, size }: { name: string; size?: "sm" | "lg" }) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [bg, fg] = AV[h % AV.length];
  return (
    <span className={`avatar ${size ?? ""}`} style={{ background: bg, color: fg }} aria-hidden>
      {initials(name)}
    </span>
  );
}

// ───────── States ─────────
export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="ico">{icon}</div>
      <h3>{title}</h3>
      {children && <p className="small" style={{ margin: "0 0 14px" }}>{children}</p>}
      {action}
    </div>
  );
}

export function NoAccess({ what }: { what: string }) {
  return (
    <div className="card">
      <EmptyState icon={<Lock size={22} />} title="You don't have access">
        Your role can't view {what}. Ask the gym owner for access.
      </EmptyState>
    </div>
  );
}

export function Skeleton({ h = 16, w = "100%", style }: { h?: number; w?: number | string; style?: React.CSSProperties }) {
  return <div className="skeleton" style={{ height: h, width: w, ...style }} />;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="wrap-gap">{actions}</div>}
    </div>
  );
}

// ───────── Tabs ─────────
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (t: T) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t, i) => (
        <button
          key={t.id}
          ref={(el) => {
            refs.current[i] = el;
          }}
          role="tab"
          aria-selected={value === t.id}
          tabIndex={value === t.id ? 0 : -1}
          onClick={() => onChange(t.id)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            const j = (i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
            onChange(tabs[j].id);
            refs.current[j]?.focus();
          }}
        >
          {t.label}
          {t.count !== undefined && <span className="count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ───────── Pagination ─────────
export function usePaged<T>(items: T[], pageSize = 12, resetKey?: unknown) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [resetKey]);
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const p = Math.min(page, pages);
  return { page: p, pages, setPage, slice: items.slice((p - 1) * pageSize, p * pageSize), total: items.length, pageSize };
}

export function Pager({ page, pages, total, pageSize, setPage, noun = "results" }: { page: number; pages: number; total: number; pageSize: number; setPage: (n: number) => void; noun?: string }) {
  if (!total) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="pager">
      <span>
        Showing <b className="num">{from}–{to}</b> of <b className="num">{total}</b> {noun}
      </span>
      <div className="btns">
        <button className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page">
          <ChevronLeft size={15} />
        </button>
        <span className="num">
          Page {page} / {pages}
        </span>
        <button className="btn btn-secondary btn-sm" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page">
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
}

// ───────── Member picker (combobox) ─────────
export function MemberPicker({
  snapshots,
  value,
  onChange,
  autoFocus,
  filter,
}: {
  snapshots: MemberSnapshot[];
  value: string | null;
  onChange: (id: string | null) => void;
  autoFocus?: boolean;
  filter?: (s: MemberSnapshot) => boolean;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const listId = useId();
  const selected = snapshots.find((s) => s.member.id === value);
  const results = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const digits = needle.replace(/\D/g, "");
    return snapshots
      .filter((s) => s.member.status !== "archived" && (!filter || filter(s)))
      .filter(
        (s) =>
          !needle ||
          s.member.fullName.toLowerCase().includes(needle) ||
          s.member.code.toLowerCase().includes(needle) ||
          (digits.length >= 3 && s.member.phone.includes(digits)),
      )
      .slice(0, 7);
  }, [q, snapshots, filter]);

  if (selected)
    return (
      <div className="row" style={{ padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 10 }}>
        <Avatar name={selected.member.fullName} size="sm" />
        <div className="grow">
          <div className="strong">{selected.member.fullName}</div>
          <div className="xs muted">
            {selected.member.code} · {selected.current?.planName ?? "No plan"}
          </div>
        </div>
        <PhaseBadge s={selected} />
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(null)}>
          Change
        </button>
      </div>
    );

  return (
    <div style={{ position: "relative" }}>
      <div className="input-prefix">
        <span>
          <Search size={15} />
        </span>
        <input
          className="input"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label="Search member"
          placeholder="Search name, member ID or phone…"
          value={q}
          autoFocus={autoFocus}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setHi(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setHi((h) => Math.min(h + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setHi((h) => Math.max(h - 1, 0));
            } else if (e.key === "Enter" && results[hi]) {
              e.preventDefault();
              onChange(results[hi].member.id);
            }
          }}
        />
      </div>
      {open && (
        <div id={listId} role="listbox" className="menu" style={{ left: 0, right: 0, maxHeight: 320, overflowY: "auto" }}>
          {results.length === 0 && <div className="small muted" style={{ padding: 10 }}>No matching members</div>}
          {results.map((s, i) => (
            <button
              type="button"
              key={s.member.id}
              role="option"
              aria-selected={i === hi}
              style={{ background: i === hi ? "var(--line-2)" : undefined }}
              onMouseEnter={() => setHi(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onChange(s.member.id)}
            >
              <Avatar name={s.member.fullName} size="sm" />
              <span className="grow">
                <span className="strong" style={{ display: "block" }}>{s.member.fullName}</span>
                <span className="xs muted">{s.member.code} · {s.current?.planName ?? "No plan"}</span>
              </span>
              <PhaseBadge s={s} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
