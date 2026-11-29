// Deterministic, realistic demo data for 4 gyms, generated relative to "now".
import { addDays, addMonthsClamped, membershipEndDate, todayIn, zonedTimeToUtc } from "./dates";
import { dispatchDue, planReminders } from "./domain";
import type {
  Attendance,
  DB,
  Gym,
  ID,
  ISODate,
  Member,
  Membership,
  MembershipPlan,
  Payment,
  PaymentMethod,
} from "./types";

export const DB_VERSION = 4;

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const IN_FIRST_F = ["Priya", "Neha", "Ananya", "Kavya", "Sneha", "Pooja", "Riya", "Ishita", "Diya", "Meera", "Aditi", "Shruti", "Tanvi", "Sanya", "Nisha", "Aarti", "Simran", "Divya", "Pallavi", "Kritika"];
const IN_FIRST_M = ["Rahul", "Arjun", "Rohan", "Vikram", "Aditya", "Karan", "Siddharth", "Aman", "Nikhil", "Varun", "Harsh", "Yash", "Pranav", "Kunal", "Manish", "Sahil", "Gaurav", "Abhishek", "Akash", "Dev"];
const IN_LAST = ["Sharma", "Patel", "Kumar", "Mehta", "Iyer", "Nair", "Reddy", "Singh", "Gupta", "Joshi", "Kulkarni", "Deshmukh", "Rao", "Chopra", "Malhotra", "Bhat", "Pillai", "Agarwal", "Verma", "Kapoor", "Jain", "Shetty", "Pawar", "Menon"];
const AE_FIRST_F = ["Fatima", "Aisha", "Mariam", "Sara", "Layla", "Noor", "Hannah", "Priya", "Emma", "Zara", "Olivia", "Reem"];
const AE_FIRST_M = ["Omar", "Ahmed", "Yousef", "Khalid", "Ali", "Hamza", "James", "Rohan", "Daniel", "Faisal", "Imran", "Ryan"];
const AE_LAST = ["Al Mansoori", "Al Hashimi", "Khan", "Rahman", "Haddad", "Smith", "Fernandes", "Nair", "Qureshi", "Saleh", "D'Souza", "Hussain"];

interface GymSpec {
  id: ID;
  prefix: string;
  name: string;
  slug: string;
  address: string;
  city: string;
  country: string;
  timezone: string;
  currency: Gym["currency"];
  phone: string;
  email: string;
  status: Gym["status"];
  memberCount: number;
  saasPlanId: ID;
  subStatus: "trialing" | "active" | "past_due";
  plans: Array<Omit<MembershipPlan, "id" | "gymId" | "createdAt" | "isActive">>;
  locale: "in" | "ae";
  createdDaysAgo: number;
}

const INR = (rupees: number) => rupees * 100;

const IN_PLANS: GymSpec["plans"] = [
  { name: "Monthly", durationUnit: "month", durationValue: 1, price: INR(1500), description: "Full gym access for one month", features: ["Gym floor access", "Locker", "1 trainer consultation"] },
  { name: "Quarterly", durationUnit: "month", durationValue: 3, price: INR(4000), description: "Three months — save ₹500", features: ["Gym floor access", "Locker", "Monthly body composition scan"] },
  { name: "Half-yearly", durationUnit: "month", durationValue: 6, price: INR(7500), description: "Six months with diet consultation", features: ["Gym floor access", "Locker", "Diet consultation", "2 PT sessions"] },
  { name: "Yearly", durationUnit: "month", durationValue: 12, price: INR(12000), description: "Best value — 12 months", features: ["Gym floor access", "Locker", "Diet plan", "4 PT sessions", "Guest passes ×4"] },
  { name: "Student 20-day pass", durationUnit: "day", durationValue: 20, price: INR(900), description: "Valid student ID required", features: ["Off-peak access (11am–4pm)"] },
];

const SPECS: GymSpec[] = [
  {
    id: "gym_fitzone", prefix: "GF", name: "FitZone Fitness Club", slug: "fitzone-pune", address: "Lane 6, Koregaon Park", city: "Pune", country: "India",
    timezone: "Asia/Kolkata", currency: "INR", phone: "+912026150000", email: "hello@fitzonepune.in", status: "active", memberCount: 236,
    saasPlanId: "saas_growth", subStatus: "active", plans: IN_PLANS, locale: "in", createdDaysAgo: 540,
  },
  {
    id: "gym_ironcore", prefix: "IC", name: "IronCore Strength Studio", slug: "ironcore-blr", address: "100 Feet Rd, Indiranagar", city: "Bengaluru", country: "India",
    timezone: "Asia/Kolkata", currency: "INR", phone: "+918041230000", email: "team@ironcore.studio", status: "trial", memberCount: 68,
    saasPlanId: "saas_starter", subStatus: "trialing", plans: IN_PLANS.slice(0, 4).map((p) => ({ ...p, price: Math.round((p.price * 1.2) / 10000) * 10000 })), locale: "in", createdDaysAgo: 120,
  },
  {
    id: "gym_pulse", prefix: "PA", name: "Pulse Athletics", slug: "pulse-dubai", address: "Cluster T, Jumeirah Lake Towers", city: "Dubai", country: "United Arab Emirates",
    timezone: "Asia/Dubai", currency: "AED", phone: "+97144500000", email: "frontdesk@pulseathletics.ae", status: "active", memberCount: 142,
    saasPlanId: "saas_pro", subStatus: "active", locale: "ae", createdDaysAgo: 400,
    plans: [
      { name: "Monthly", durationUnit: "month", durationValue: 1, price: 35000, description: "Unlimited access, one month", features: ["All zones", "Classes", "Towel service"] },
      { name: "Quarterly", durationUnit: "month", durationValue: 3, price: 95000, description: "Three months", features: ["All zones", "Classes", "InBody scan"] },
      { name: "Annual", durationUnit: "month", durationValue: 12, price: 320000, description: "Twelve months, best value", features: ["All zones", "Classes", "4 PT sessions", "Guest passes"] },
    ],
  },
  {
    id: "gym_shakti", prefix: "SF", name: "Shakti Fitness Studio", slug: "shakti-jaipur", address: "C-Scheme, Ashok Marg", city: "Jaipur", country: "India",
    timezone: "Asia/Kolkata", currency: "INR", phone: "+911412360000", email: "shaktifitness.jpr@gmail.com", status: "active", memberCount: 41,
    saasPlanId: "saas_starter", subStatus: "past_due", plans: IN_PLANS.slice(0, 4).map((p) => ({ ...p, price: Math.round((p.price * 0.8) / 10000) * 10000 })), locale: "in", createdDaysAgo: 300,
  },
];

export const DEMO_USERS = [
  { id: "u_alex", name: "Alex Sharma", email: "alex@fitzonepune.in", phone: "+919820011111", isPlatformAdmin: false, blurb: "Owner · FitZone Pune & IronCore Bengaluru" },
  { id: "u_ravi", name: "Ravi Verma", email: "ravi@fitzonepune.in", phone: "+919820022222", isPlatformAdmin: false, blurb: "Front desk staff · FitZone Pune" },
  { id: "u_sara", name: "Sara Al Mansoori", email: "sara@pulseathletics.ae", phone: "+971501234567", isPlatformAdmin: false, blurb: "Owner · Pulse Athletics Dubai" },
  { id: "u_gtech", name: "G-TECH Admin", email: "admin@gtech.in", phone: "+919800000000", isPlatformAdmin: true, blurb: "Platform super admin" },
] as const;

export function buildSeed(now: Date = new Date()): DB {
  const rnd = mulberry32(20261129);
  const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rnd() * arr.length)];
  const weighted = <T,>(pairs: [T, number][]) => {
    const total = pairs.reduce((s, [, w]) => s + w, 0);
    let r = rnd() * total;
    for (const [v, w] of pairs) if ((r -= w) <= 0) return v;
    return pairs[0][0];
  };
  let n = 0;
  const id = (p: string) => `${p}_${(++n).toString(36)}`;
  const iso = now.toISOString();

  const db: DB = {
    version: DB_VERSION,
    users: DEMO_USERS.map(({ blurb: _b, ...u }) => ({ ...u })),
    gyms: [],
    branches: [],
    gymUserRoles: [
      { id: "r1", gymId: "gym_fitzone", userId: "u_alex", role: "owner", createdAt: iso },
      { id: "r2", gymId: "gym_ironcore", userId: "u_alex", role: "owner", createdAt: iso },
      { id: "r3", gymId: "gym_fitzone", userId: "u_ravi", role: "staff", createdAt: iso },
      { id: "r4", gymId: "gym_pulse", userId: "u_sara", role: "owner", createdAt: iso },
    ],
    members: [],
    plans: [],
    memberships: [],
    freezes: [],
    payments: [],
    adjustments: [],
    attendance: [],
    notificationJobs: [],
    notificationLogs: [],
    announcements: [],
    saasPlans: [
      { id: "saas_starter", name: "Starter", priceMonthly: INR(299), memberLimit: 100, features: ["Members & plans", "Payments & receipts", "Push reminders", "1 staff login"] },
      { id: "saas_growth", name: "Growth", priceMonthly: INR(599), memberLimit: 500, features: ["Everything in Starter", "QR check-in", "Email reminders", "5 staff logins", "Reports & CSV export"] },
      { id: "saas_pro", name: "Pro", priceMonthly: INR(999), memberLimit: 1500, features: ["Everything in Growth", "Multiple branches", "Announcements", "Unlimited staff", "Priority support"] },
    ],
    subscriptions: [],
    auditLogs: [],
    featureFlags: [
      { key: "qr_checkin", description: "QR-based member check-in", enabledGlobally: true, enabledGymIds: [] },
      { key: "whatsapp_reminders", description: "WhatsApp reminder provider (paid BSP)", enabledGlobally: false, enabledGymIds: [] },
      { key: "online_payments", description: "Online payment gateway (Razorpay/Stripe)", enabledGlobally: false, enabledGymIds: ["gym_fitzone"] },
      { key: "multi_branch", description: "Branch management & branch-level reports", enabledGlobally: false, enabledGymIds: ["gym_pulse"] },
      { key: "member_app_renewal", description: "Self-service renewal in the Android app", enabledGlobally: true, enabledGymIds: [] },
    ],
    supportTickets: [
      { id: "t1", gymId: "gym_shakti", subject: "Payment for SaaS subscription failed twice", status: "open", priority: "high", createdAt: new Date(now.getTime() - 2 * 86400000).toISOString() },
      { id: "t2", gymId: "gym_fitzone", subject: "Request: bulk import members from Excel", status: "in_progress", priority: "normal", createdAt: new Date(now.getTime() - 5 * 86400000).toISOString() },
      { id: "t3", gymId: "gym_pulse", subject: "Add Arabic language to receipts", status: "open", priority: "low", createdAt: new Date(now.getTime() - 9 * 86400000).toISOString() },
      { id: "t4", gymId: "gym_ironcore", subject: "How do I extend the trial?", status: "resolved", priority: "normal", createdAt: new Date(now.getTime() - 14 * 86400000).toISOString() },
    ],
    usedQrNonces: [],
  };

  for (const spec of SPECS) {
    const today = todayIn(spec.timezone, now);
    const gym: Gym = {
      id: spec.id, name: spec.name, slug: spec.slug, address: spec.address, city: spec.city, country: spec.country,
      timezone: spec.timezone, currency: spec.currency, phone: spec.phone, email: spec.email, status: spec.status,
      workingHours: { open: "05:30", close: "22:30", closedDays: [] },
      settings: { graceDays: 3, phoneUniqueness: "strict", checkInWindowMinutes: 120, allowGraceCheckIn: true, memberCodePrefix: spec.prefix, nextMemberSeq: 1001, nextReceiptSeq: 1 },
      notificationPrefs: { stages: [7, 3, 1, 0, -3], channels: { push: true, email: spec.id !== "gym_shakti", whatsapp: false }, sendHour: 9, notifyStaff: true },
      createdAt: new Date(now.getTime() - spec.createdDaysAgo * 86400000).toISOString(),
    };
    db.gyms.push(gym);
    const branchId = `br_${spec.id}`;
    db.branches.push({ id: branchId, gymId: gym.id, name: `${spec.city} — Main`, address: `${spec.address}, ${spec.city}`, isPrimary: true, createdAt: gym.createdAt });
    if (spec.id === "gym_pulse")
      db.branches.push({ id: `${branchId}_2`, gymId: gym.id, name: "Dubai Marina", address: "Marina Walk, Dubai", isPrimary: false, createdAt: iso });
    db.subscriptions.push({
      id: `sub_${spec.id}`, gymId: gym.id, saasPlanId: spec.saasPlanId, status: spec.subStatus,
      trialEndsOn: spec.subStatus === "trialing" ? addDays(today, 9) : undefined,
      currentPeriodEnd: spec.subStatus === "past_due" ? addDays(today, -4) : addDays(today, 18),
    });

    const plans: MembershipPlan[] = spec.plans.map((p) => ({ ...p, id: id("plan"), gymId: gym.id, isActive: true, createdAt: gym.createdAt }));
    db.plans.push(...plans);
    const planWeights: [MembershipPlan, number][] = plans.map((p, i) => [p, [46, 24, 12, 13, 5][i] ?? 10]);
    const tz = spec.timezone;
    const at = (d: ISODate, h: number, m: number) => zonedTimeToUtc(d, h, m, tz);
    const randomHour = () => weighted<number>([[6, 14], [7, 16], [8, 10], [10, 4], [12, 3], [16, 5], [17, 10], [18, 16], [19, 14], [20, 8]]);
    const methods: [PaymentMethod, number][] = spec.locale === "ae"
      ? [["card", 55], ["cash", 20], ["bank_transfer", 10], ["online", 15]]
      : [["upi", 56], ["cash", 24], ["card", 12], ["bank_transfer", 5], ["online", 3]];

    const pay = (memberId: ID, ms: Membership, amount: number, date: ISODate) => {
      const method = weighted(methods);
      const p: Payment = {
        id: id("pay"), gymId: gym.id, memberId, membershipId: ms.id,
        receiptNo: `${spec.prefix}-R${String(gym.settings.nextReceiptSeq++).padStart(6, "0")}`,
        amount, method,
        reference: method === "upi" ? `UPI${Math.floor(rnd() * 1e10)}` : method === "bank_transfer" ? `NEFT${Math.floor(rnd() * 1e8)}` : undefined,
        paidAt: at(date, randomHour(), Math.floor(rnd() * 60)), recordedBy: spec.id === "gym_fitzone" && rnd() < 0.6 ? "u_ravi" : spec.id === "gym_pulse" ? "u_sara" : "u_alex",
        createdAt: iso,
      };
      if (p.paidAt > iso) p.paidAt = iso;
      db.payments.push(p);
      return p;
    };

    const addMs = (member: Member, plan: MembershipPlan, start: ISODate, prev?: Membership, endOverride?: ISODate): Membership => {
      const discount = rnd() < 0.12 ? Math.round(plan.price * 0.1) : 0;
      const ms: Membership = {
        id: id("ms"), gymId: gym.id, memberId: member.id, planId: plan.id, planName: plan.name, price: plan.price, discount,
        startDate: start, endDate: endOverride ?? membershipEndDate(start, plan.durationUnit, plan.durationValue),
        status: "active", changeType: !prev ? "new" : prev.planId === plan.id ? "renewal" : plan.price > prev.price ? "upgrade" : "downgrade",
        previousMembershipId: prev?.id, createdAt: at(start, 9, 0), createdBy: "u_alex",
      };
      db.memberships.push(ms);
      return ms;
    };

    const female = spec.locale === "ae" ? AE_FIRST_F : IN_FIRST_F;
    const male = spec.locale === "ae" ? AE_FIRST_M : IN_FIRST_M;
    const last = spec.locale === "ae" ? AE_LAST : IN_LAST;
    const usedPhones = new Set<string>();
    const habit = new Map<ID, number>();

    // Hand-placed members (match the original prototype) to guarantee visible alerts.
    const fixed: Array<{ name: string; gender: Member["gender"]; planIdx: number; endIn: number }> =
      spec.id === "gym_fitzone"
        ? [
            { name: "Rahul Kumar", gender: "male", planIdx: 0, endIn: 0 },
            { name: "Priya Sharma", gender: "female", planIdx: 1, endIn: 1 },
            { name: "Arjun Mehta", gender: "male", planIdx: 0, endIn: 3 },
            { name: "Sneha Kulkarni", gender: "female", planIdx: 0, endIn: 6 },
            { name: "Neha Patel", gender: "female", planIdx: 3, endIn: -2 },
            { name: "Vikram Singh", gender: "male", planIdx: 0, endIn: -9 },
          ]
        : [];

    for (let i = 0; i < spec.memberCount; i++) {
      const f = fixed[i];
      const gender: Member["gender"] = f?.gender ?? (rnd() < 0.42 ? "female" : "male");
      const fullName = f?.name ?? `${pick(gender === "female" ? female : male)} ${pick(last)}`;
      let phone: string;
      do {
        phone = spec.locale === "ae" ? `+97150${Math.floor(1000000 + rnd() * 8999999)}` : `+91${pick(["98", "99", "97", "88", "70", "63"])}${Math.floor(10000000 + rnd() * 89999999)}`;
      } while (usedPhones.has(phone));
      usedPhones.add(phone);
      // Recent joins are more common than old ones.
      const ageDays = f ? 200 : Math.floor(Math.pow(rnd(), 1.15) * 520);
      const joinedOn = addDays(today, -ageDays);
      const first = fullName.split(" ")[0].toLowerCase();
      const member: Member = {
        id: id("mem"), gymId: gym.id, branchId: spec.id === "gym_pulse" && rnd() < 0.3 ? `${branchId}_2` : branchId,
        code: `${spec.prefix}-${gym.settings.nextMemberSeq++}`, fullName, phone,
        email: rnd() < 0.7 ? `${first}.${fullName.split(" ").slice(-1)[0].toLowerCase().replace(/[^a-z]/g, "")}${Math.floor(rnd() * 90 + 10)}@${pick(["gmail.com", "outlook.com", "yahoo.in", "icloud.com"])}` : undefined,
        gender,
        dob: rnd() < 0.6 ? addDays(today, -Math.floor((18 + rnd() * 32) * 365.25)) : undefined,
        address: rnd() < 0.4 ? `${Math.floor(rnd() * 200 + 1)}, ${pick(["MG Road", "FC Road", "Baner", "Aundh", "Viman Nagar", "Kalyani Nagar", "Hadapsar"])}, ${spec.city}` : undefined,
        emergencyContact: rnd() < 0.5 ? { name: `${pick(male)} ${fullName.split(" ").slice(-1)[0]}`, phone: spec.locale === "ae" ? `+97155${Math.floor(1000000 + rnd() * 8999999)}` : `+9198${Math.floor(10000000 + rnd() * 89999999)}` } : undefined,
        joinedOn, status: "active", marketingOptIn: rnd() < 0.8, hasPushDevice: rnd() < 0.78,
        notes: rnd() < 0.08 ? pick(["Knee injury — avoid heavy squats", "Prefers morning slot", "Referred by a friend", "Corporate tie-up discount", "Training for half marathon"]) : undefined,
        createdAt: at(joinedOn, 10, 0), updatedAt: at(joinedOn, 10, 0),
      };
      db.members.push(member);
      habit.set(member.id, 0.25 + rnd() * 0.5);

      if (f) {
        const plan = plans[f.planIdx];
        const end = addDays(today, f.endIn);
        const start = plan.durationUnit === "month" ? addMonthsClamped(addDays(end, 1), -plan.durationValue) : addDays(end, -plan.durationValue + 1);
        const earlier = addMs(member, plans[0], addMonthsClamped(start, -1), undefined, addDays(start, -1));
        member.joinedOn = earlier.startDate;
        member.createdAt = member.updatedAt = at(earlier.startDate, 10, 0);
        pay(member.id, earlier, earlier.price - earlier.discount, earlier.startDate);
        const ms = addMs(member, plan, start, earlier, end);
        pay(member.id, ms, ms.price - ms.discount, start);
        continue;
      }

      // Membership chain from joining date until it covers today or the member churns.
      let start = joinedOn;
      let prev: Membership | undefined;
      let lastMs: Membership | undefined;
      for (let guard = 0; guard < 30; guard++) {
        const plan = prev && rnd() < 0.75 ? plans.find((p) => p.id === prev!.planId)! : weighted(planWeights);
        const ms = addMs(member, plan, start, prev);
        lastMs = ms;
        const isCurrent = ms.endDate >= today;
        const due = ms.price - ms.discount;
        const r = rnd();
        if (isCurrent && r < 0.07) {
          /* pending — nothing paid yet */
        } else if (isCurrent && r < 0.18) {
          pay(member.id, ms, Math.round((due * 0.5) / 10000) * 10000 || due, start);
        } else pay(member.id, ms, due, start);
        if (isCurrent) break;
        if (rnd() > 0.84) break; // churned
        prev = ms;
        start = rnd() < 0.85 ? addDays(ms.endDate, 1) : addDays(ms.endDate, 2 + Math.floor(rnd() * 15));
        if (start > today) {
          start = today;
        }
      }
      if (lastMs && lastMs.endDate < addDays(today, -45)) member.status = "inactive";
      if (rnd() < 0.012) member.status = "suspended";
      if (rnd() < 0.02) member.status = "archived";
    }

    // A few freezes (one currently active) and a queued renewal.
    const gymMembers = db.members.filter((m) => m.gymId === gym.id && m.status === "active");
    const currentOf = (m: Member) =>
      db.memberships.filter((x) => x.memberId === m.id).sort((a, b) => (a.startDate < b.startDate ? 1 : -1))[0];
    const longPlans = gymMembers.filter((m) => {
      const c = currentOf(m);
      return c && c.endDate > addDays(today, 40) && c.startDate < addDays(today, -10);
    });
    longPlans.slice(0, 2).forEach((m, i) => {
      const c = currentOf(m);
      db.freezes.push({
        id: id("frz"), gymId: gym.id, membershipId: c.id,
        startDate: i === 0 ? addDays(today, -4) : addDays(today, -30), endDate: i === 0 ? addDays(today, 10) : addDays(today, -21),
        reason: i === 0 ? "Travelling for work" : "Recovering from ankle sprain", createdAt: iso, createdBy: "u_alex",
      });
    });

    // Attendance for the last 45 days.
    const nowMs = now.getTime();
    for (const m of db.members) {
      if (m.gymId !== gym.id || m.status !== "active") continue;
      const ms = db.memberships.filter((x) => x.memberId === m.id);
      const h = habit.get(m.id) ?? 0.4;
      const preferred = randomHour();
      for (let d = 44; d >= 0; d--) {
        const date = addDays(today, -d);
        const dow = new Date(date + "T00:00:00Z").getUTCDay();
        if (gym.workingHours.closedDays.includes(dow)) continue;
        if (!ms.some((x) => x.startDate <= date && date <= x.endDate)) continue;
        if (db.freezes.some((fz) => ms.some((x) => x.id === fz.membershipId) && fz.startDate <= date && date <= fz.endDate)) continue;
        if (rnd() > h * (dow === 0 ? 0.45 : dow === 6 ? 0.75 : 1)) continue;
        const hour = rnd() < 0.75 ? preferred : randomHour();
        const t = at(date, hour, Math.floor(rnd() * 60));
        if (new Date(t).getTime() > nowMs - 5 * 60000) continue;
        const a: Attendance = { id: id("att"), gymId: gym.id, memberId: m.id, checkedInAt: t, method: rnd() < 0.62 ? "qr" : "manual", recordedBy: "u_ravi" };
        db.attendance.push(a);
      }
    }

    // A couple of refunds (as adjustments — original payments untouched).
    db.payments.filter((p) => p.gymId === gym.id).slice(-30, -28).forEach((p, i) => {
      db.adjustments.push({ id: id("adj"), gymId: gym.id, paymentId: p.id, type: "refund", amount: Math.round(p.amount * (i ? 0.2 : 0.1)), reason: i ? "Locker not available for the period" : "Duplicate UPI charge reversed", createdAt: p.paidAt, createdBy: "u_alex" });
    });

    db.announcements.push(
      { id: id("ann"), gymId: gym.id, title: "Diwali timings", body: "We'll be open 7am–1pm on Diwali day. Happy festival!", audience: "all", createdAt: new Date(nowMs - 20 * 86400000).toISOString(), createdBy: "u_alex" },
      { id: id("ann"), gymId: gym.id, title: "New HIIT batch at 7pm", body: "45-minute HIIT sessions Mon/Wed/Fri. Book at the front desk.", audience: "active", createdAt: new Date(nowMs - 3 * 86400000).toISOString(), createdBy: "u_alex" },
    );

    // Run the reminder scheduler over the past week so delivery history exists.
    for (let d = 7; d >= 0; d--) {
      const t = new Date(nowMs - d * 86400000);
      planReminders(db, gym.id, t);
      dispatchDue(db, gym.id, d === 0 ? now : new Date(Math.min(nowMs, t.getTime() + 12 * 3600000)), true);
    }

    db.auditLogs.push(
      { id: id("aud"), gymId: gym.id, actorId: "u_alex", action: "gym.updated", entity: "gym", entityId: gym.id, summary: "Updated working hours", at: new Date(nowMs - 6 * 86400000).toISOString() },
    );
  }

  db.auditLogs.push(
    { id: id("aud"), gymId: null, actorId: "u_gtech", action: "platform.flag_changed", entity: "feature_flag", entityId: "online_payments", summary: "Enabled online_payments for FitZone Fitness Club", at: new Date(now.getTime() - 4 * 86400000).toISOString() },
    { id: id("aud"), gymId: null, actorId: "u_gtech", action: "platform.gym_created", entity: "gym", entityId: "gym_ironcore", summary: "IronCore Strength Studio started a 14-day trial", at: new Date(now.getTime() - 5 * 86400000).toISOString() },
  );
  db.auditLogs.sort((a, b) => (a.at < b.at ? 1 : -1));
  return db;
}

