/**
 * ─────────────────────────────────────────────────────────────
 *  G-TECH PACKAGES
 *  Each package switches GymFlow demo features on/off so a
 *  prospective gym client can see exactly what they would get.
 *  Shareable links: add ?plan=starter|professional|business to any URL.
 * ─────────────────────────────────────────────────────────────
 */
export type PlanId = "starter" | "professional" | "business";

export interface PlanFeatures {
  /** Automatic expiry reminders, delivery log and announcements (/notifications) */
  reminders: boolean;
  /** Reports & analytics with CSV export (/reports) */
  reports: boolean;
  /** Rotating-QR check-in at the desk and the digital member card */
  qrCheckin: boolean;
  /** Several gyms / branches under one login */
  multiGym: boolean;
  /** Staff accounts with role-based access */
  staffRoles: boolean;
}

export interface Plan {
  id: PlanId;
  code: string;
  name: string;
  short: string;
  ribbon?: string;
  audience: string;
  features: string[];
  inherits?: string;
  flags: PlanFeatures;
  /** Free maintenance period, then a recurring fee (see maintenanceTerms) */
  maintenance: { freeMonths: number; fee: number };
}

export const plans: Plan[] = [
  {
    id: "starter",
    code: "Package A",
    name: "Starter Website",
    short: "Starter",
    audience: "For new and single-location gyms",
    features: [
      "Premium responsive design (mobile, tablet, desktop)",
      "Dashboard with KPIs and expiry alerts",
      "Member registration and profiles",
      "Membership plans, renewals and freezes",
      "Payments (cash, UPI, card) with printable receipts",
      "Manual attendance check-in",
      "Gym profile and membership rules",
      "WhatsApp and Google Maps integration",
      "Basic SEO setup",
    ],
    flags: { reminders: false, reports: false, qrCheckin: false, multiGym: false, staffRoles: false },
    maintenance: { freeMonths: 3, fee: 999 },
  },
  {
    id: "professional",
    code: "Package B",
    name: "Professional Website",
    short: "Professional",
    ribbon: "Most popular",
    audience: "For growing gyms and fitness studios",
    inherits: "Everything in Starter",
    features: [
      "Automatic expiry reminders (7, 3, 1 days and on expiry)",
      "Push and email reminder channels",
      "Announcements and delivery log",
      "Secure rotating-QR check-in",
      "Digital membership card with QR",
      "Reports: revenue, collections, memberships, attendance",
      "CSV export",
      "Advanced SEO setup",
      "Performance optimisation",
    ],
    flags: { reminders: true, reports: true, qrCheckin: true, multiGym: false, staffRoles: false },
    maintenance: { freeMonths: 3, fee: 2999 },
  },
  {
    id: "business",
    code: "Package C",
    name: "Business Pro",
    short: "Business Pro",
    ribbon: "Advanced solution",
    audience: "For gym chains and multi-branch businesses",
    inherits: "Everything in Professional",
    features: [
      "Multiple gyms and branches under one login",
      "Staff accounts with role-based access",
      "Backend and database integration",
      "User authentication (OTP / email)",
      "Audit and activity logs",
      "Multi-currency and timezone support",
      "Custom business workflows",
      "Priority support",
    ],
    flags: { reminders: true, reports: true, qrCheckin: true, multiGym: true, staffRoles: true },
    maintenance: { freeMonths: 3, fee: 4999 },
  },
];

export const defaultPlan: PlanId = "business";

export const getPlan = (id: PlanId) => plans.find((p) => p.id === id)!;
export const isPlanId = (x: unknown): x is PlanId => plans.some((p) => p.id === x);

/** The cheapest package that includes a feature. */
export const planFor = (k: keyof PlanFeatures): Plan => plans.find((p) => p.flags[k])!;

/**
 * Maintenance & support terms shown on /packages.
 * Free maintenance is NOT unlimited – it covers only the items in `included`.
 */
export const maintenanceTerms = {
  /** Billing period for the recurring maintenance fee: 'month' or 'year' */
  period: "month" as "month" | "year",
  included: [
    "Bug fixes related to delivered features",
    "Security and dependency updates",
    "Basic technical support",
    "Website availability checks",
    "Routine backups, where supported",
  ],
  excluded: [
    "New features",
    "Major redesigns",
    "Additional pages",
    "New integrations",
    "Large content changes",
    "Third-party subscription charges",
  ],
  separate: [
    { item: "Hosting", note: "Charged separately" },
    { item: "Domain renewal", note: "Charged separately (yearly)" },
    { item: "Business email", note: "Charged separately" },
    { item: "SMS / email / payment providers", note: "Billed by the provider" },
  ],
  footnote: "Work outside maintenance (new features, pages, integrations or redesigns) is quoted separately before we start.",
};

export const maintenanceLabel = (p: Plan) => `₹${p.maintenance.fee.toLocaleString("en-IN")}/${maintenanceTerms.period}`;

/** G-TECH contact used on the packages page – fill these in before sharing. */
export const agency = {
  name: "G-TECH",
  whatsappNumber: "", // e.g. '919876543210' – empty opens WhatsApp share sheet
  email: "", // e.g. 'hello@gtech.example'
  note: "Domain, hosting and third-party services (SMS / email / push providers) are billed separately unless agreed otherwise.",
};

export const agencyWhatsapp = (msg: string) => {
  const t = encodeURIComponent(msg);
  return agency.whatsappNumber ? `https://wa.me/${agency.whatsappNumber}?text=${t}` : `https://wa.me/?text=${t}`;
};

type Cell = boolean | string;
/** Rows for the comparison table on /packages. */
export const comparison: { label: string; plans: [Cell, Cell, Cell] }[] = [
  { label: "Premium responsive design", plans: [true, true, true] },
  { label: "Dashboard & expiry alerts", plans: [true, true, true] },
  { label: "Members, plans, renewals & freezes", plans: [true, true, true] },
  { label: "Payments & printable receipts", plans: [true, true, true] },
  { label: "Attendance check-in", plans: ["Manual", "Manual + QR", "Manual + QR"] },
  { label: "WhatsApp, Maps & social integration", plans: [true, true, true] },
  { label: "SEO setup", plans: ["Basic", "Advanced", "Advanced"] },
  { label: "Automatic expiry reminders", plans: [false, true, true] },
  { label: "Announcements & delivery log", plans: [false, true, true] },
  { label: "Digital membership card (QR)", plans: [false, true, true] },
  { label: "Reports & analytics", plans: [false, true, true] },
  { label: "CSV export", plans: [false, true, true] },
  { label: "Multiple gyms & branches", plans: [false, false, true] },
  { label: "Staff accounts & role-based access", plans: [false, false, true] },
  { label: "Backend, database & authentication", plans: [false, false, true] },
  { label: "Audit & activity logs", plans: [false, false, true] },
  { label: "Free maintenance", plans: plans.map((p) => `${p.maintenance.freeMonths} months`) as [string, string, string] },
  { label: "Maintenance after free period", plans: plans.map(maintenanceLabel) as [string, string, string] },
];
