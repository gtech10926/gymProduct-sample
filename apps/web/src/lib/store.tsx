"use client";
// Phase 2 demo store: plays the role of the REST API in the browser (persisted to localStorage).
// Every mutation runs on a cloned draft — if a rule throws, nothing is committed (like a DB transaction).
// Phase 4 replaces `run(...)` callers with API calls; components keep the same shape.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { todayIn } from "./dates";
import { dispatchDue, planReminders, scopeTenant, snapshotMember, type Ctx, type MemberSnapshot, type Tenant } from "./domain";
import { can as canRole, type Permission } from "./rbac";
import { buildSeed, DB_VERSION } from "./seed";
import type { DB, Gym, GymRole, ID, ISODate, User } from "./types";

const DB_KEY = "gymflow.demo.db";
const SESSION_KEY = "gymflow.demo.session";

export interface Session {
  userId: ID;
  gymId: ID | null;
}

interface StoreValue {
  ready: boolean;
  db: DB;
  session: Session | null;
  user: User | null;
  gym: Gym | null;
  role: GymRole | null;
  myGyms: { gym: Gym; role: GymRole }[];
  tenant: Tenant | null;
  snapshots: Map<ID, MemberSnapshot>;
  snapshotList: MemberSnapshot[];
  today: ISODate;
  now: Date;
  can: (p: Permission) => boolean;
  login: (userId: ID) => void;
  logout: () => void;
  switchGym: (gymId: ID) => void;
  /** Runs a gym-scoped mutation atomically. Throws DomainError on validation failure. */
  run: <T>(fn: (draft: DB, ctx: Ctx) => T) => T;
  /** Platform-level mutation (super admin only). */
  runPlatform: (fn: (draft: DB, actorId: ID, now: Date) => void) => void;
  resetDemo: () => void;
}

const StoreContext = createContext<StoreValue | null>(null);

const EMPTY_DB: DB = {
  version: DB_VERSION, users: [], gyms: [], branches: [], gymUserRoles: [], members: [], plans: [], memberships: [], freezes: [],
  payments: [], adjustments: [], attendance: [], notificationJobs: [], notificationLogs: [], announcements: [], saasPlans: [],
  subscriptions: [], auditLogs: [], featureFlags: [], supportTickets: [], usedQrNonces: [],
};

function loadDb(): DB {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DB;
      if (parsed.version === DB_VERSION) return parsed;
    }
  } catch {
    /* corrupted → reseed */
  }
  const fresh = buildSeed(new Date());
  persist(fresh);
  return fresh;
}

function persist(db: DB) {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch (e) {
    console.warn("GymFlow demo: could not persist data", e);
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [db, setDb] = useState<DB>(EMPTY_DB);
  const [session, setSession] = useState<Session | null>(null);
  const [now, setNow] = useState(() => new Date());
  const dbRef = useRef(db);
  dbRef.current = db;
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const commit = useCallback((next: DB) => {
    dbRef.current = next;
    setDb(next);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => persist(next), 250);
  }, []);

  useEffect(() => {
    setDb(loadDb());
    try {
      const s = localStorage.getItem(SESSION_KEY);
      if (s) setSession(JSON.parse(s));
    } catch {
      /* ignore */
    }
    setReady(true);
    const tick = setInterval(() => setNow(new Date()), 60_000);
    const onStorage = (e: StorageEvent) => {
      if (e.key === DB_KEY && e.newValue) setDb(JSON.parse(e.newValue));
      if (e.key === SESSION_KEY) setSession(e.newValue ? JSON.parse(e.newValue) : null);
    };
    window.addEventListener("storage", onStorage);
    return () => {
      clearInterval(tick);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const saveSession = (s: Session | null) => {
    setSession(s);
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  };

  const user = useMemo(() => db.users.find((u) => u.id === session?.userId) ?? null, [db.users, session]);
  const myGyms = useMemo(
    () =>
      db.gymUserRoles
        .filter((r) => r.userId === session?.userId)
        .map((r) => ({ gym: db.gyms.find((g) => g.id === r.gymId)!, role: r.role }))
        .filter((x) => x.gym),
    [db.gymUserRoles, db.gyms, session],
  );
  const membership = myGyms.find((x) => x.gym.id === session?.gymId) ?? null;
  const gym = membership?.gym ?? null;
  const role = membership?.role ?? null;
  const gymId = gym?.id ?? null;

  const tenant = useMemo(() => (gymId ? scopeTenant(db, gymId) : null), [db, gymId]);
  const today = gym ? todayIn(gym.timezone, now) : todayIn("Asia/Kolkata", now);
  const snapshotList = useMemo(() => (tenant ? tenant.members.map((m) => snapshotMember(tenant, m, today)) : []), [tenant, today]);
  const snapshots = useMemo(() => new Map(snapshotList.map((s) => [s.member.id, s])), [snapshotList]);

  const run = useCallback(
    <T,>(fn: (draft: DB, ctx: Ctx) => T): T => {
      if (!gymId || !session) throw new Error("No gym selected");
      const draft = structuredClone(dbRef.current);
      const result = fn(draft, { gymId, userId: session.userId, now: new Date() });
      commit(draft);
      return result;
    },
    [gymId, session, commit],
  );

  const runPlatform = useCallback(
    (fn: (draft: DB, actorId: ID, now: Date) => void) => {
      if (!user?.isPlatformAdmin) throw new Error("Platform admin only");
      const draft = structuredClone(dbRef.current);
      fn(draft, user.id, new Date());
      commit(draft);
    },
    [user, commit],
  );

  // Background scheduler (the Go worker's job in production): plan + dispatch every 5 minutes.
  useEffect(() => {
    if (!ready || !gymId) return;
    const tickScheduler = () => {
      const draft = structuredClone(dbRef.current);
      const at = new Date();
      const created = planReminders(draft, gymId, at);
      const r = dispatchDue(draft, gymId, at);
      if (created || r.sent || r.failed || r.skipped) commit(draft);
    };
    tickScheduler();
    const h = setInterval(tickScheduler, 5 * 60_000);
    return () => clearInterval(h);
  }, [ready, gymId, commit]);

  const value: StoreValue = {
    ready,
    db,
    session,
    user,
    gym,
    role,
    myGyms,
    tenant,
    snapshots,
    snapshotList,
    today,
    now,
    can: (p) => canRole(role, p),
    login: (userId) => {
      const roles = db.gymUserRoles.filter((r) => r.userId === userId);
      saveSession({ userId, gymId: roles[0]?.gymId ?? null });
    },
    logout: () => saveSession(null),
    switchGym: (id) => {
      if (!session || !myGyms.some((g) => g.gym.id === id)) return;
      saveSession({ ...session, gymId: id });
    },
    run,
    runPlatform,
    resetDemo: () => {
      const fresh = buildSeed(new Date());
      persist(fresh);
      commit(fresh);
    },
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const v = useContext(StoreContext);
  if (!v) throw new Error("useStore outside StoreProvider");
  return v;
}

/** For gym pages: tenant/gym are guaranteed non-null (AppShell gates rendering). */
export function useGym() {
  const s = useStore();
  if (!s.tenant || !s.gym || !s.session) throw new Error("useGym requires a selected gym");
  return { ...s, tenant: s.tenant, gym: s.gym, session: s.session };
}
