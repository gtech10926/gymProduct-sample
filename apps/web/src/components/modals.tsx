"use client";
import { AlertTriangle, CheckCircle2, Info, Receipt, XCircle } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { addDays, formatDate, membershipEndDate } from "@/lib/dates";
import {
  checkEligibility,
  checkIn,
  createMember,
  effectiveEnd,
  formatPhone,
  freezeMembership,
  membershipBalance,
  memberLimitFor,
  nextAvailableStart,
  recordPayment,
  refundPayment,
  setMemberStatus,
  startMembership,
  uid,
  updateMember,
  upsertPlan,
  type MemberInput,
} from "@/lib/domain";
import { currencySymbol, formatMoney, parseMoneyInput } from "@/lib/money";
import { useGym } from "@/lib/store";
import type { MemberStatus, MembershipPlan, Payment, PaymentMethod } from "@/lib/types";
import { errorInfo, Field, MemberPicker, Modal, useToast } from "./ui";
import { receiptHref } from "@/lib/routes";

const METHODS: { id: PaymentMethod; label: string }[] = [
  { id: "upi", label: "UPI" },
  { id: "cash", label: "Cash" },
  { id: "card", label: "Card" },
  { id: "bank_transfer", label: "Bank transfer" },
  { id: "online", label: "Online" },
];
export const methodLabel = (m: PaymentMethod) => METHODS.find((x) => x.id === m)?.label ?? m;

export function planDuration(p: Pick<MembershipPlan, "durationUnit" | "durationValue">) {
  if (p.durationUnit === "day") return `${p.durationValue} days`;
  return p.durationValue === 1 ? "1 month" : `${p.durationValue} months`;
}

const toMajor = (minor: number) => (minor / 100).toFixed(minor % 100 ? 2 : 0);

function FormError({ msg }: { msg?: string }) {
  if (!msg) return null;
  return (
    <div className="form-error" role="alert">
      <XCircle size={16} style={{ flex: "none", marginTop: 1 }} /> {msg}
    </div>
  );
}

function PaymentFields({
  amount,
  setAmount,
  method,
  setMethod,
  reference,
  setReference,
  errors,
}: {
  amount: string;
  setAmount: (v: string) => void;
  method: PaymentMethod;
  setMethod: (m: PaymentMethod) => void;
  reference: string;
  setReference: (v: string) => void;
  errors: Record<string, string>;
}) {
  const { gym } = useGym();
  const methods = gym.currency === "INR" ? METHODS : METHODS.filter((m) => m.id !== "upi");
  return (
    <div className="form-grid">
      <Field label="Amount received" error={errors.amount} htmlFor="pay-amount">
        <div className="input-prefix">
          <span>{currencySymbol(gym.currency)}</span>
          <input id="pay-amount" className="input num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!errors.amount} />
        </div>
      </Field>
      <Field label="Payment method" htmlFor="pay-method">
        <select id="pay-method" className="select" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
          {methods.map((m) => (
            <option key={m.id} value={m.id}>{m.label}</option>
          ))}
        </select>
      </Field>
      {method !== "cash" && (
        <Field
          full
          label={method === "upi" ? "UPI transaction ID" : method === "bank_transfer" ? "Bank reference (UTR)" : "Reference (optional)"}
          error={errors.reference}
          htmlFor="pay-ref"
          hint={method === "card" ? "Never enter card numbers — only the terminal's approval code." : undefined}
        >
          <input id="pay-ref" className="input" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={40} aria-invalid={!!errors.reference} />
        </Field>
      )}
    </div>
  );
}

// ───────────────────────── Member form (add / edit) ─────────────────────────

export function MemberFormModal({ memberId, onClose, onSaved }: { memberId?: string; onClose: () => void; onSaved?: (id: string) => void }) {
  const { tenant, gym, run, db, today } = useGym();
  const toast = useToast();
  const existing = memberId ? tenant.memberById.get(memberId) : undefined;
  const branches = db.branches.filter((b) => b.gymId === gym.id);
  const activePlans = tenant.plans.filter((p) => p.isActive);
  const [f, setF] = useState<MemberInput>(() => ({
    fullName: existing?.fullName ?? "",
    phone: existing ? formatPhone(existing.phone) : "",
    email: existing?.email ?? "",
    gender: existing?.gender,
    dob: existing?.dob ?? "",
    address: existing?.address ?? "",
    emergencyName: existing?.emergencyContact?.name ?? "",
    emergencyPhone: existing?.emergencyContact ? formatPhone(existing.emergencyContact.phone) : "",
    notes: existing?.notes ?? "",
    joinedOn: existing?.joinedOn ?? today,
    branchId: existing?.branchId ?? branches.find((b) => b.isPrimary)?.id ?? branches[0]?.id ?? "",
    marketingOptIn: existing?.marketingOptIn ?? true,
  }));
  const [planId, setPlanId] = useState(activePlans[0]?.id ?? "");
  const [startDate, setStartDate] = useState(today);
  const [discount, setDiscount] = useState("0");
  const [collect, setCollect] = useState(true);
  const plan = activePlans.find((p) => p.id === planId);
  const discountMinor = parseMoneyInput(discount || "0");
  const due = plan ? plan.price - (Number.isNaN(discountMinor) ? 0 : discountMinor) : 0;
  const [amount, setAmount] = useState(plan ? toMajor(plan.price) : "");
  const [amountTouched, setAmountTouched] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>(gym.currency === "INR" ? "upi" : "card");
  const [reference, setReference] = useState("");
  const [showMore, setShowMore] = useState(!!existing);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [dupWarn, setDupWarn] = useState<string>();
  const [idem] = useState(uid);
  const limit = memberLimitFor(db, gym.id);
  const set = <K extends keyof MemberInput>(k: K, v: MemberInput[K]) => setF((x) => ({ ...x, [k]: v }));

  const shownAmount = amountTouched ? amount : toMajor(Math.max(0, due));

  const submit = (confirmDuplicate = false) => {
    setErrors({});
    setFormError(undefined);
    try {
      if (existing) {
        run((d, ctx) => updateMember(d, ctx, existing.id, f, confirmDuplicate));
        toast(`Saved ${f.fullName}`);
        onSaved?.(existing.id);
        onClose();
        return;
      }
      if (Number.isNaN(discountMinor)) return setErrors({ discount: "Enter a valid discount" });
      const amt = parseMoneyInput(shownAmount || "0");
      if (plan && collect && (Number.isNaN(amt) || amt <= 0)) {
        setErrors({ amount: "Enter the amount received" });
        return;
      }
      const m = run((d, ctx) =>
        createMember(d, ctx, {
          ...f,
          confirmDuplicate,
          idempotencyKey: idem,
          membership: plan ? { planId: plan.id, startDate, discount: discountMinor } : undefined,
          payment: plan && collect ? { amount: amt, method, reference } : undefined,
        }),
      );
      toast(`${m.fullName} registered as ${m.code}`);
      onSaved?.(m.id);
      onClose();
    } catch (e) {
      const info = errorInfo(e);
      if (info.code === "DUPLICATE_PHONE_WARN") return setDupWarn(info.message);
      if (info.field) setErrors({ [info.field]: info.message });
      else setFormError(info.message);
    }
  };

  return (
    <Modal
      wide
      title={existing ? `Edit ${existing.fullName}` : "Register a new member"}
      subtitle={existing ? existing.code : `${gym.name} · ${limit.used}/${limit.limit === Infinity ? "∞" : limit.limit} members on ${limit.planName}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          {dupWarn ? (
            <button className="btn btn-primary" onClick={() => submit(true)}>Save anyway</button>
          ) : (
            <button className="btn btn-primary" onClick={() => submit()}>{existing ? "Save changes" : "Register member"}</button>
          )}
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(!!dupWarn);
        }}
        className="stack"
        style={{ gap: 14 }}
      >
        <FormError msg={formError} />
        {dupWarn && (
          <div className="form-warn" role="alert">
            <AlertTriangle size={16} style={{ flex: "none", marginTop: 1 }} /> {dupWarn}
          </div>
        )}
        <div className="form-grid">
          <Field label="Full name *" error={errors.fullName} htmlFor="m-name">
            <input id="m-name" className="input" value={f.fullName} onChange={(e) => set("fullName", e.target.value)} autoComplete="off" aria-invalid={!!errors.fullName} maxLength={80} />
          </Field>
          <Field label="Mobile number *" error={errors.phone} htmlFor="m-phone" hint={gym.settings.phoneUniqueness === "strict" ? "Must be unique in this gym" : undefined}>
            <input
              id="m-phone"
              className="input"
              inputMode="tel"
              placeholder={gym.country === "India" ? "98765 43210" : "50 123 4567"}
              value={f.phone}
              onChange={(e) => {
                set("phone", e.target.value);
                setDupWarn(undefined);
              }}
              aria-invalid={!!errors.phone}
            />
          </Field>
          <Field label="Email" error={errors.email} htmlFor="m-email" hint="Used for email reminders and receipts">
            <input id="m-email" className="input" type="email" value={f.email} onChange={(e) => set("email", e.target.value)} aria-invalid={!!errors.email} />
          </Field>
          <Field label="Joining date" error={errors.joinedOn} htmlFor="m-joined">
            <input id="m-joined" className="input" type="date" value={f.joinedOn} max={today} onChange={(e) => set("joinedOn", e.target.value)} />
          </Field>
        </div>

        {!existing && (
          <>
            <div className="divider" />
            <div className="label">Membership</div>
            <div className="form-grid">
              <Field label="Plan" htmlFor="m-plan" error={errors.planId}>
                <select id="m-plan" className="select" value={planId} onChange={(e) => setPlanId(e.target.value)}>
                  <option value="">No plan yet</option>
                  {activePlans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {planDuration(p)} · {formatMoney(p.price, gym.currency)}
                    </option>
                  ))}
                </select>
              </Field>
              {plan && (
                <Field label="Start date" htmlFor="m-start" error={errors.startDate} hint={`Ends ${formatDate(membershipEndDate(startDate || today, plan.durationUnit, plan.durationValue))}`}>
                  <input id="m-start" className="input" type="date" value={startDate} min={addDays(today, -30)} onChange={(e) => setStartDate(e.target.value)} />
                </Field>
              )}
              {plan && (
                <Field label="Discount" htmlFor="m-disc" error={errors.discount}>
                  <div className="input-prefix">
                    <span>{currencySymbol(gym.currency)}</span>
                    <input id="m-disc" className="input num" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
                  </div>
                </Field>
              )}
              {plan && (
                <div className="field" style={{ justifyContent: "flex-end" }}>
                  <label className="check">
                    <input type="checkbox" checked={collect} onChange={(e) => setCollect(e.target.checked)} /> Collect payment now
                  </label>
                  <span className="hint">Amount due: <b className="num">{formatMoney(Math.max(0, due), gym.currency)}</b></span>
                </div>
              )}
            </div>
            {plan && collect && (
              <PaymentFields
                amount={shownAmount}
                setAmount={(v) => {
                  setAmountTouched(true);
                  setAmount(v);
                }}
                method={method}
                setMethod={setMethod}
                reference={reference}
                setReference={setReference}
                errors={errors}
              />
            )}
          </>
        )}

        <button type="button" className="link-btn" style={{ alignSelf: "flex-start" }} onClick={() => setShowMore((v) => !v)} aria-expanded={showMore}>
          {showMore ? "Hide optional details" : "+ Add optional details (gender, DOB, address, emergency contact)"}
        </button>
        {showMore && (
          <div className="form-grid">
            <Field label="Gender" htmlFor="m-gender">
              <select id="m-gender" className="select" value={f.gender ?? ""} onChange={(e) => set("gender", (e.target.value || undefined) as MemberInput["gender"])}>
                <option value="">Prefer not to say</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </select>
            </Field>
            <Field label="Date of birth" error={errors.dob} htmlFor="m-dob">
              <input id="m-dob" className="input" type="date" max={today} value={f.dob} onChange={(e) => set("dob", e.target.value)} />
            </Field>
            <Field label="Address" full htmlFor="m-addr">
              <input id="m-addr" className="input" value={f.address} onChange={(e) => set("address", e.target.value)} maxLength={200} />
            </Field>
            <Field label="Emergency contact name" htmlFor="m-en">
              <input id="m-en" className="input" value={f.emergencyName} onChange={(e) => set("emergencyName", e.target.value)} />
            </Field>
            <Field label="Emergency contact phone" error={errors.emergencyPhone} htmlFor="m-ep">
              <input id="m-ep" className="input" inputMode="tel" value={f.emergencyPhone} onChange={(e) => set("emergencyPhone", e.target.value)} />
            </Field>
            {branches.length > 1 && (
              <Field label="Home branch" htmlFor="m-branch">
                <select id="m-branch" className="select" value={f.branchId} onChange={(e) => set("branchId", e.target.value)}>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Notes" full htmlFor="m-notes" hint="Visible to staff only">
              <textarea id="m-notes" className="textarea" value={f.notes} onChange={(e) => set("notes", e.target.value)} maxLength={500} />
            </Field>
          </div>
        )}
        <label className="check">
          <input type="checkbox" checked={f.marketingOptIn} onChange={(e) => set("marketingOptIn", e.target.checked)} />
          <span>
            Member agrees to receive offers and post-expiry follow-ups. <span className="muted">Expiry reminders are service messages and are always sent.</span>
          </span>
        </label>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

// ───────────────────────── Renew ─────────────────────────

export function RenewModal({ memberId: initial, onClose }: { memberId?: string; onClose: () => void }) {
  const { tenant, gym, run, snapshotList, snapshots, today } = useGym();
  const toast = useToast();
  const [memberId, setMemberId] = useState<string | null>(initial ?? null);
  const snap = memberId ? snapshots.get(memberId) : undefined;
  const activePlans = tenant.plans.filter((p) => p.isActive);
  const [planId, setPlanId] = useState(() => (snap?.current && activePlans.some((p) => p.id === snap.current!.planId) ? snap.current.planId : activePlans[0]?.id));
  const plan = activePlans.find((p) => p.id === planId);
  const earliest = memberId ? nextAvailableStart(tenant, memberId, today) : today;
  const [startDate, setStartDate] = useState<string>("");
  const start = startDate || earliest;
  const [discount, setDiscount] = useState("0");
  const [collect, setCollect] = useState(true);
  const [amount, setAmount] = useState<string | null>(null);
  const [method, setMethod] = useState<PaymentMethod>(gym.currency === "INR" ? "upi" : "card");
  const [reference, setReference] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [idem] = useState(uid);
  const [done, setDone] = useState<{ payment?: Payment; end: string } | null>(null);
  const discountMinor = parseMoneyInput(discount || "0");
  const due = plan ? plan.price - (Number.isNaN(discountMinor) ? 0 : discountMinor) : 0;
  const shownAmount = amount ?? toMajor(Math.max(0, due));

  const submit = () => {
    setErrors({});
    setFormError(undefined);
    if (!memberId || !plan) return setFormError("Choose a member and a plan");
    if (Number.isNaN(discountMinor)) return setErrors({ discount: "Enter a valid discount" });
    const amt = parseMoneyInput(shownAmount || "0");
    if (collect && (Number.isNaN(amt) || amt <= 0)) return setErrors({ amount: "Enter the amount received" });
    try {
      const res = run((d, ctx) => {
        const ms = startMembership(d, ctx, { memberId, planId: plan.id, startDate: start, discount: discountMinor });
        const p = collect ? recordPayment(d, ctx, { memberId, membershipId: ms.id, amount: amt, method, reference, idempotencyKey: idem }) : undefined;
        return { ms, p };
      });
      toast(`Renewed until ${formatDate(res.ms.endDate)}`);
      setDone({ payment: res.p, end: res.ms.endDate });
    } catch (e) {
      const info = errorInfo(e);
      if (info.field) setErrors({ [info.field]: info.message });
      else setFormError(info.message);
    }
  };

  if (done)
    return (
      <Modal title="Membership renewed" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <CheckCircle2 color="var(--good)" size={28} />
          <div>
            <div className="strong">{snap?.member.fullName} is covered until {formatDate(done.end)}.</div>
            <div className="small muted">Pending expiry reminders for the previous membership were cancelled automatically.</div>
            {done.payment && (
              <Link className="btn btn-soft btn-sm mt-8" href={receiptHref(done.payment.id)} target="_blank">
                <Receipt size={14} /> View receipt {done.payment.receiptNo}
              </Link>
            )}
          </div>
        </div>
      </Modal>
    );

  return (
    <Modal
      wide
      title="Renew membership"
      subtitle="Creates a new membership record — history is never overwritten."
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={submit} disabled={!memberId || !plan}>
            Renew{collect && plan ? ` & collect ${formatMoney(parseMoneyInput(shownAmount || "0") || 0, gym.currency)}` : ""}
          </button>
        </>
      }
    >
      <FormError msg={formError} />
      <Field label="Member">
        <MemberPicker snapshots={snapshotList} value={memberId} onChange={(id) => { setMemberId(id); setStartDate(""); }} autoFocus={!initial} />
      </Field>
      {snap?.current && (
        <div className="form-info">
          <Info size={16} style={{ flex: "none", marginTop: 1 }} />
          <span>
            Current: <b>{snap.current.planName}</b>, ends <b>{formatDate(snap.effectiveEnd)}</b>.{" "}
            {snap.hasRenewal ? "A renewal is already queued — this one will follow it." : `The new membership can start from ${formatDate(earliest)}.`}
          </span>
        </div>
      )}
      <div className="label">Choose a plan</div>
      <div className="grid grid-3" role="radiogroup" aria-label="Plan">
        {activePlans.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={p.id === planId}
            onClick={() => { setPlanId(p.id); setAmount(null); }}
            className="card"
            style={{
              padding: 14, textAlign: "left", cursor: "pointer",
              borderColor: p.id === planId ? "var(--brand)" : undefined,
              boxShadow: p.id === planId ? "var(--ring)" : undefined,
            }}
          >
            <div className="strong">{p.name}</div>
            <div className="xs muted">{planDuration(p)}</div>
            <div className="num" style={{ fontWeight: 700, fontSize: 17, marginTop: 6 }}>{formatMoney(p.price, gym.currency)}</div>
            {snap?.current && p.id !== snap.current.planId && (
              <div className="xs" style={{ color: "var(--brand-ink)", marginTop: 2 }}>
                {p.price / (p.durationUnit === "month" ? p.durationValue * 30 : p.durationValue) > snap.current.price / 30 ? "Upgrade" : "Change plan"}
              </div>
            )}
          </button>
        ))}
      </div>
      {plan && (
        <div className="form-grid">
          <Field label="Start date" error={errors.startDate} htmlFor="r-start" hint={`Ends ${formatDate(membershipEndDate(start, plan.durationUnit, plan.durationValue))}`}>
            <input id="r-start" className="input" type="date" value={start} min={earliest} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
          <Field label="Discount" error={errors.discount} htmlFor="r-disc">
            <div className="input-prefix">
              <span>{currencySymbol(gym.currency)}</span>
              <input id="r-disc" className="input num" inputMode="decimal" value={discount} onChange={(e) => { setDiscount(e.target.value); setAmount(null); }} />
            </div>
          </Field>
        </div>
      )}
      <label className="check">
        <input type="checkbox" checked={collect} onChange={(e) => setCollect(e.target.checked)} /> Collect payment now (otherwise it shows as outstanding)
      </label>
      {collect && plan && (
        <PaymentFields amount={shownAmount} setAmount={setAmount} method={method} setMethod={setMethod} reference={reference} setReference={setReference} errors={errors} />
      )}
    </Modal>
  );
}

// ───────────────────────── Collect payment ─────────────────────────

export function CollectPaymentModal({ memberId: initial, membershipId: initialMs, onClose }: { memberId?: string; membershipId?: string; onClose: () => void }) {
  const { tenant, gym, run, snapshotList } = useGym();
  const toast = useToast();
  const [memberId, setMemberId] = useState<string | null>(initial ?? null);
  const withBalance = useMemo(
    () => (memberId ? (tenant.membershipsByMember.get(memberId) ?? []).filter((m) => m.status !== "cancelled" && membershipBalance(tenant, m) > 0) : []),
    [memberId, tenant],
  );
  const [msId, setMsId] = useState<string>(initialMs ?? "");
  const selectedMs = withBalance.find((m) => m.id === msId) ?? (msId === "" ? withBalance[0] : undefined);
  const bal = selectedMs ? membershipBalance(tenant, selectedMs) : 0;
  const [amount, setAmount] = useState<string | null>(null);
  const shownAmount = amount ?? (bal ? toMajor(bal) : "");
  const [method, setMethod] = useState<PaymentMethod>(gym.currency === "INR" ? "upi" : "card");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [idem] = useState(uid);
  const [done, setDone] = useState<Payment | null>(null);

  const submit = () => {
    setErrors({});
    setFormError(undefined);
    if (!memberId) return setFormError("Choose a member");
    const amt = parseMoneyInput(shownAmount || "");
    if (Number.isNaN(amt) || amt <= 0) return setErrors({ amount: "Enter a valid amount" });
    try {
      const p = run((d, ctx) => recordPayment(d, ctx, { memberId, membershipId: selectedMs?.id, amount: amt, method, reference, note, idempotencyKey: idem }));
      toast(`Payment ${p.receiptNo} recorded`);
      setDone(p);
    } catch (e) {
      const info = errorInfo(e);
      if (info.field) setErrors({ [info.field]: info.message });
      else setFormError(info.message);
    }
  };

  if (done)
    return (
      <Modal title="Payment recorded" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>Done</button>}>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <CheckCircle2 color="var(--good)" size={28} />
          <div>
            <div className="strong">{formatMoney(done.amount, gym.currency)} received via {methodLabel(done.method)}</div>
            <div className="small muted">Receipt {done.receiptNo}</div>
            <Link className="btn btn-soft btn-sm mt-8" href={receiptHref(done.id)} target="_blank">
              <Receipt size={14} /> Open printable receipt
            </Link>
          </div>
        </div>
      </Modal>
    );

  return (
    <Modal
      title="Collect payment"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={submit} disabled={!memberId}>Record payment</button>
        </>
      }
    >
      <FormError msg={formError} />
      <Field label="Member">
        <MemberPicker snapshots={snapshotList} value={memberId} onChange={(id) => { setMemberId(id); setMsId(""); setAmount(null); }} autoFocus={!initial} />
      </Field>
      {memberId && (
        <Field label="Apply to" htmlFor="cp-ms" hint={withBalance.length === 0 ? "No outstanding balance — record as a general payment (e.g. PT session, merchandise)." : undefined}>
          <select id="cp-ms" className="select" value={selectedMs?.id ?? "none"} onChange={(e) => { setMsId(e.target.value === "none" ? "none" : e.target.value); setAmount(null); }}>
            {withBalance.map((m) => (
              <option key={m.id} value={m.id}>
                {m.planName} ({formatDate(m.startDate)} – {formatDate(m.endDate)}) · due {formatMoney(membershipBalance(tenant, m), gym.currency)}
              </option>
            ))}
            <option value="none">General payment (not linked to a membership)</option>
          </select>
        </Field>
      )}
      {memberId && (
        <>
          <PaymentFields amount={shownAmount} setAmount={setAmount} method={method} setMethod={setMethod} reference={reference} setReference={setReference} errors={errors} />
          <Field label="Note" htmlFor="cp-note">
            <input id="cp-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="Optional" />
          </Field>
        </>
      )}
    </Modal>
  );
}

// ───────────────────────── Check-in ─────────────────────────

export function CheckInModal({ memberId: initial, onClose }: { memberId?: string; onClose: () => void }) {
  const { tenant, run, snapshotList, snapshots, today, gym } = useGym();
  const toast = useToast();
  const [memberId, setMemberId] = useState<string | null>(initial ?? null);
  const [error, setError] = useState<string>();
  const snap = memberId ? snapshots.get(memberId) : undefined;
  const el = snap ? checkEligibility(tenant, snap.member, today) : null;
  const submit = () => {
    if (!memberId) return;
    setError(undefined);
    try {
      run((d, ctx) => checkIn(d, ctx, { memberId, method: "manual" }));
      toast(`${snap?.member.fullName} checked in`);
      onClose();
    } catch (e) {
      setError(errorInfo(e).message);
    }
  };
  return (
    <Modal
      title="Mark attendance"
      subtitle={`Manual check-in · duplicate window ${gym.settings.checkInWindowMinutes} min`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={submit} disabled={!memberId || !el?.ok}>Check in</button>
        </>
      }
    >
      <FormError msg={error} />
      <MemberPicker snapshots={snapshotList} value={memberId} onChange={(id) => { setMemberId(id); setError(undefined); }} autoFocus={!initial} />
      {el && (el.ok ? (
        <div className="form-info" style={{ background: "var(--good-bg)", color: "var(--good)" }}>
          <CheckCircle2 size={16} style={{ flex: "none", marginTop: 1 }} /> Eligible — membership valid until {formatDate(snap?.effectiveEnd)}
        </div>
      ) : (
        <div className="form-error"><XCircle size={16} style={{ flex: "none", marginTop: 1 }} /> Not eligible: {el.reason}</div>
      ))}
    </Modal>
  );
}

// ───────────────────────── Freeze ─────────────────────────

export function FreezeModal({ membershipId, onClose }: { membershipId: string; onClose: () => void }) {
  const { tenant, run, today } = useGym();
  const toast = useToast();
  const ms = tenant.memberships.find((m) => m.id === membershipId)!;
  const end = effectiveEnd(ms, tenant.freezesByMembership.get(ms.id));
  const [start, setStart] = useState(today < ms.startDate ? ms.startDate : today);
  const [stop, setStop] = useState(addDays(today < ms.startDate ? ms.startDate : today, 13));
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const days = start && stop && stop >= start ? Math.round((Date.parse(stop) - Date.parse(start)) / 86400000) + 1 : 0;
  const submit = () => {
    setErrors({});
    setFormError(undefined);
    try {
      run((d, ctx) => freezeMembership(d, ctx, { membershipId, startDate: start, endDate: stop, reason }));
      toast(`Membership frozen for ${days} days`);
      onClose();
    } catch (e) {
      const info = errorInfo(e);
      if (info.field) setErrors({ [info.field]: info.message });
      else setFormError(info.message);
    }
  };
  return (
    <Modal
      title="Freeze membership"
      subtitle={`${ms.planName} · currently ends ${formatDate(end)}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={submit}>Freeze {days ? `${days} days` : ""}</button>
        </>
      }
    >
      <FormError msg={formError} />
      <div className="form-grid">
        <Field label="Freeze from" error={errors.startDate} htmlFor="fz-s">
          <input id="fz-s" className="input" type="date" value={start} min={today} max={end} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label="Freeze until (inclusive)" error={errors.endDate} htmlFor="fz-e">
          <input id="fz-e" className="input" type="date" value={stop} min={start} onChange={(e) => setStop(e.target.value)} />
        </Field>
        <Field label="Reason" full error={errors.reason} htmlFor="fz-r">
          <input id="fz-r" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Travel, injury, exams" maxLength={120} />
        </Field>
      </div>
      {days > 0 && (
        <div className="form-info">
          <Info size={16} style={{ flex: "none", marginTop: 1 }} /> New expiry: <b>{formatDate(addDays(end, days))}</b>. Reminders are paused while frozen and re-planned for the new date.
        </div>
      )}
    </Modal>
  );
}

// ───────────────────────── Refund ─────────────────────────

export function RefundModal({ payment, onClose }: { payment: Payment; onClose: () => void }) {
  const { tenant, gym, run } = useGym();
  const toast = useToast();
  const refunded = tenant.refundsByPayment.get(payment.id) ?? 0;
  const max = payment.amount - refunded;
  const [amount, setAmount] = useState(toMajor(max));
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = () => {
    setErrors({});
    const amt = parseMoneyInput(amount);
    if (Number.isNaN(amt)) return setErrors({ amount: "Enter a valid amount" });
    try {
      run((d, ctx) => refundPayment(d, ctx, { paymentId: payment.id, amount: amt, reason }));
      toast(`Refund of ${formatMoney(amt, gym.currency)} recorded`);
      onClose();
    } catch (e) {
      const info = errorInfo(e);
      setErrors({ [info.field ?? "amount"]: info.message });
    }
  };
  return (
    <Modal
      title={`Refund ${payment.receiptNo}`}
      subtitle="Recorded as an adjustment — the original payment stays unchanged for audit."
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-danger" onClick={submit}>Record refund</button>
        </>
      }
    >
      <div className="form-grid">
        <Field label={`Amount (max ${formatMoney(max, gym.currency)})`} error={errors.amount} htmlFor="rf-a">
          <div className="input-prefix">
            <span>{currencySymbol(gym.currency)}</span>
            <input id="rf-a" className="input num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
        </Field>
        <Field label="Reason" error={errors.reason} htmlFor="rf-r">
          <input id="rf-r" className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={120} />
        </Field>
      </div>
    </Modal>
  );
}

// ───────────────────────── Member status ─────────────────────────

export function StatusModal({ memberId, onClose }: { memberId: string; onClose: () => void }) {
  const { tenant, run, can } = useGym();
  const toast = useToast();
  const m = tenant.memberById.get(memberId)!;
  const options: MemberStatus[] = can("members:archive") ? ["active", "inactive", "suspended", "archived"] : ["active", "inactive"];
  const [status, setStatus] = useState<MemberStatus>(m.status);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const submit = () => {
    try {
      run((d, ctx) => setMemberStatus(d, ctx, memberId, status, reason));
      toast(`${m.fullName} is now ${status}`);
      onClose();
    } catch (e) {
      setError(errorInfo(e).message);
    }
  };
  return (
    <Modal
      title="Change member status"
      subtitle={`${m.fullName} · ${m.code}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className={`btn ${status === "archived" || status === "suspended" ? "btn-danger" : "btn-primary"}`} onClick={submit} disabled={status === m.status}>
            Save
          </button>
        </>
      }
    >
      <FormError msg={error} />
      <div className="seg" role="group" aria-label="Status">
        {options.map((s) => (
          <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}>
            {s[0].toUpperCase() + s.slice(1)}
          </button>
        ))}
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        {status === "suspended" && "Suspended members cannot check in or renew, and receive no reminders."}
        {status === "archived" && "Archived members are hidden from lists, don't count towards your plan limit, and their phone number can be reused. History is kept."}
        {status === "inactive" && "Inactive members stay in your records; renewing reactivates them automatically."}
        {status === "active" && "Active members can check in when their membership is valid."}
      </p>
      <Field label="Reason" htmlFor="st-r">
        <input id="st-r" className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={120} placeholder={status === "suspended" ? "Required" : "Optional"} />
      </Field>
    </Modal>
  );
}

// ───────────────────────── Plan editor ─────────────────────────

export function PlanModal({ planId, onClose }: { planId?: string; onClose: () => void }) {
  const { tenant, gym, run } = useGym();
  const toast = useToast();
  const p = planId ? tenant.plans.find((x) => x.id === planId) : undefined;
  const [name, setName] = useState(p?.name ?? "");
  const [unit, setUnit] = useState<"month" | "day">(p?.durationUnit ?? "month");
  const [value, setValue] = useState(String(p?.durationValue ?? 1));
  const [price, setPrice] = useState(p ? toMajor(p.price) : "");
  const [description, setDescription] = useState(p?.description ?? "");
  const [features, setFeatures] = useState((p?.features ?? []).join("\n"));
  const [isActive, setActive] = useState(p?.isActive ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const inUse = p ? tenant.memberships.some((m) => m.planId === p.id) : false;
  const submit = () => {
    setErrors({});
    const priceMinor = parseMoneyInput(price);
    if (Number.isNaN(priceMinor)) return setErrors({ price: "Enter a valid price" });
    try {
      run((d, ctx) =>
        upsertPlan(d, ctx, { id: p?.id, name, durationUnit: unit, durationValue: Number(value), price: priceMinor, description, features: features.split("\n"), isActive }),
      );
      toast(p ? "Plan updated" : "Plan created");
      onClose();
    } catch (e) {
      const info = errorInfo(e);
      setErrors({ [info.field ?? "name"]: info.message });
    }
  };
  return (
    <Modal
      title={p ? `Edit ${p.name}` : "New membership plan"}
      subtitle={inUse ? "Existing memberships keep the price they were sold at." : undefined}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={submit}>{p ? "Save plan" : "Create plan"}</button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Plan name" error={errors.name} htmlFor="pl-n" full>
          <input id="pl-n" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Quarterly" maxLength={40} />
        </Field>
        <Field label="Duration" error={errors.durationValue} htmlFor="pl-v">
          <div className="row">
            <input id="pl-v" className="input num" type="number" min={1} value={value} onChange={(e) => setValue(e.target.value)} style={{ width: 90 }} />
            <select className="select" aria-label="Duration unit" value={unit} onChange={(e) => setUnit(e.target.value as "month" | "day")}>
              <option value="month">Months</option>
              <option value="day">Days (custom)</option>
            </select>
          </div>
        </Field>
        <Field label="Price" error={errors.price} htmlFor="pl-p">
          <div className="input-prefix">
            <span>{currencySymbol(gym.currency)}</span>
            <input id="pl-p" className="input num" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          </div>
        </Field>
        <Field label="Description" full htmlFor="pl-d">
          <input id="pl-d" className="input" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={120} />
        </Field>
        <Field label="Features (one per line)" full htmlFor="pl-f">
          <textarea id="pl-f" className="textarea" value={features} onChange={(e) => setFeatures(e.target.value)} />
        </Field>
      </div>
      <label className="check">
        <input type="checkbox" checked={isActive} onChange={(e) => setActive(e.target.checked)} /> Available for new sales and renewals
      </label>
    </Modal>
  );
}

