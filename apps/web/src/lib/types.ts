// Domain types — mirror the PostgreSQL schema in docs/03-database-erd.md.
// Money is always integer minor units (paise / fils / cents).

export type ID = string;
/** Calendar date in the gym's local timezone, `YYYY-MM-DD`. */
export type ISODate = string;
/** Instant, ISO-8601 with offset (UTC `Z`). */
export type ISODateTime = string;

export type Currency = "INR" | "AED" | "USD" | "GBP";
export type GymRole = "owner" | "staff";
export type GymStatus = "trial" | "active" | "suspended" | "cancelled";
export type MemberStatus = "active" | "inactive" | "suspended" | "archived";
export type PhoneUniqueness = "strict" | "warn" | "off";
export type PaymentMethod = "cash" | "upi" | "card" | "bank_transfer" | "online";
export type Channel = "push" | "email" | "whatsapp";
export type ChangeType = "new" | "renewal" | "upgrade" | "downgrade";

export interface User {
  id: ID;
  name: string;
  email: string;
  phone: string;
  isPlatformAdmin: boolean;
}

export interface GymUserRole {
  id: ID;
  gymId: ID;
  userId: ID;
  role: GymRole;
  createdAt: ISODateTime;
}

export interface WorkingHours {
  open: string; // HH:mm
  close: string;
  closedDays: number[]; // 0 = Sunday
}

export interface GymSettings {
  graceDays: number;
  phoneUniqueness: PhoneUniqueness;
  checkInWindowMinutes: number;
  allowGraceCheckIn: boolean;
  memberCodePrefix: string;
  nextMemberSeq: number;
  nextReceiptSeq: number;
}

export interface NotificationPreferences {
  /** Days relative to expiry: 7 = seven days before, 0 = expiry day, -3 = three days after. */
  stages: number[];
  channels: Record<Channel, boolean>;
  sendHour: number;
  notifyStaff: boolean;
}

export interface Gym {
  id: ID;
  name: string;
  slug: string;
  address: string;
  city: string;
  country: string;
  timezone: string;
  currency: Currency;
  phone: string;
  email: string;
  workingHours: WorkingHours;
  status: GymStatus;
  settings: GymSettings;
  notificationPrefs: NotificationPreferences;
  createdAt: ISODateTime;
}

export interface Branch {
  id: ID;
  gymId: ID;
  name: string;
  address: string;
  isPrimary: boolean;
  createdAt: ISODateTime;
}

export interface Member {
  id: ID;
  gymId: ID;
  branchId: ID;
  code: string;
  fullName: string;
  phone: string; // E.164
  email?: string;
  gender?: "female" | "male" | "other";
  dob?: ISODate;
  address?: string;
  emergencyContact?: { name: string; phone: string };
  joinedOn: ISODate;
  notes?: string;
  status: MemberStatus;
  /** Consent for non-essential communication (post-expiry follow-ups, offers). */
  marketingOptIn: boolean;
  /** Has at least one registered FCM device token. */
  hasPushDevice: boolean;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface MembershipPlan {
  id: ID;
  gymId: ID;
  name: string;
  durationUnit: "month" | "day";
  durationValue: number;
  price: number;
  description: string;
  features: string[];
  isActive: boolean;
  createdAt: ISODateTime;
}

export interface Membership {
  id: ID;
  gymId: ID;
  memberId: ID;
  planId: ID;
  /** Snapshot of plan name/price at purchase — plans can change later. */
  planName: string;
  price: number;
  discount: number;
  startDate: ISODate;
  endDate: ISODate;
  status: "active" | "cancelled";
  changeType: ChangeType;
  previousMembershipId?: ID;
  createdAt: ISODateTime;
  createdBy: ID;
}

export interface MembershipFreeze {
  id: ID;
  gymId: ID;
  membershipId: ID;
  startDate: ISODate;
  endDate: ISODate;
  reason: string;
  createdAt: ISODateTime;
  createdBy: ID;
}

export interface Payment {
  id: ID;
  gymId: ID;
  memberId: ID;
  membershipId?: ID;
  receiptNo: string;
  amount: number;
  method: PaymentMethod;
  reference?: string;
  note?: string;
  idempotencyKey?: string;
  paidAt: ISODateTime;
  recordedBy: ID;
  createdAt: ISODateTime;
}

export interface PaymentAdjustment {
  id: ID;
  gymId: ID;
  paymentId: ID;
  type: "refund" | "correction";
  amount: number;
  reason: string;
  createdAt: ISODateTime;
  createdBy: ID;
}

export interface Attendance {
  id: ID;
  gymId: ID;
  memberId: ID;
  checkedInAt: ISODateTime;
  method: "manual" | "qr";
  recordedBy: ID;
}

export type JobStatus = "pending" | "sent" | "failed" | "skipped";

export interface NotificationJob {
  id: ID;
  gymId: ID;
  membershipId: ID;
  memberId: ID;
  stage: number;
  channel: Channel;
  recipientType: "member" | "staff";
  recipient: string;
  scheduledFor: ISODateTime;
  idempotencyKey: string;
  status: JobStatus;
  attempts: number;
  lastError?: string;
  retryable?: boolean;
  skipReason?: string;
  sentAt?: ISODateTime;
  createdAt: ISODateTime;
}

export interface NotificationLog {
  id: ID;
  gymId: ID;
  jobId: ID;
  at: ISODateTime;
  status: JobStatus;
  message: string;
}

export interface Announcement {
  id: ID;
  gymId: ID;
  title: string;
  body: string;
  audience: "all" | "active" | "expiring";
  createdAt: ISODateTime;
  createdBy: ID;
}

export interface SaasPlan {
  id: ID;
  name: string;
  priceMonthly: number; // INR paise
  memberLimit: number;
  features: string[];
}

export interface GymSubscription {
  id: ID;
  gymId: ID;
  saasPlanId: ID;
  status: "trialing" | "active" | "past_due" | "cancelled";
  trialEndsOn?: ISODate;
  currentPeriodEnd: ISODate;
}

export interface AuditLog {
  id: ID;
  gymId: ID | null;
  actorId: ID;
  action: string;
  entity: string;
  entityId: ID;
  summary: string;
  at: ISODateTime;
}

export interface FeatureFlag {
  key: string;
  description: string;
  enabledGlobally: boolean;
  enabledGymIds: ID[];
}

export interface SupportTicket {
  id: ID;
  gymId: ID;
  subject: string;
  status: "open" | "in_progress" | "resolved";
  priority: "low" | "normal" | "high";
  createdAt: ISODateTime;
}

export interface DB {
  version: number;
  users: User[];
  gyms: Gym[];
  branches: Branch[];
  gymUserRoles: GymUserRole[];
  members: Member[];
  plans: MembershipPlan[];
  memberships: Membership[];
  freezes: MembershipFreeze[];
  payments: Payment[];
  adjustments: PaymentAdjustment[];
  attendance: Attendance[];
  notificationJobs: NotificationJob[];
  notificationLogs: NotificationLog[];
  announcements: Announcement[];
  saasPlans: SaasPlan[];
  subscriptions: GymSubscription[];
  auditLogs: AuditLog[];
  featureFlags: FeatureFlag[];
  supportTickets: SupportTicket[];
  /** QR nonces already consumed — anti-replay (Redis SETNX in production). */
  usedQrNonces: string[];
}
