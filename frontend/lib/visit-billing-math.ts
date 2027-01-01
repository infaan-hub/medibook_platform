export const PAYER_TYPES = ["cash", "insurance", "mixed"] as const;
export type PayerType = (typeof PAYER_TYPES)[number];

export const INSURANCE_STATUSES = [
  "not_required",
  "pending",
  "approved",
  "claimed",
  "paid",
  "rejected",
] as const;
export type InsuranceStatus = (typeof INSURANCE_STATUSES)[number];

export function normalizePayerType(value: unknown): PayerType {
  const v = String(value ?? "").trim().toLowerCase();
  return v === "insurance" || v === "mixed" ? v : "cash";
}

export function normalizeInsuranceStatus(value: unknown, payer: PayerType = "cash"): InsuranceStatus {
  if (payer === "cash") return "not_required";
  const v = String(value ?? "").trim().toLowerCase();
  if (v === "not_required" || !v) return "pending";
  return (INSURANCE_STATUSES as readonly string[]).includes(v) ? (v as InsuranceStatus) : "pending";
}

function clampPercent(value: unknown): number {
  const n = Math.round(Number(value ?? 0));
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

/**
 * Insurance-aware bill summary.
 *
 * - `cash` balance is the net bill total less patient payments.
 * - `insurance` / `mixed`: a share of every priced charge is covered by the
 *   payer (`100 - copay%`) and the remaining copay is the patient's due.
 *   `balance` is what the patient still owes; insurer payments are only counted
 *   after a claim is marked paid.
 */
export function summarizeBill(account: {
  charges: Array<{ quantity: number; unit_price: number | null; adjustment_amount?: number | null }>;
  payments: Array<{ amount: number; allocations?: Array<{ amount: number }> }>;
  payer_type?: string | null;
  insurance_copay_percent?: number | null;
  insurance_status?: string | null;
  insurance_claim?: { status?: string | null; amount_approved?: number | null } | null;
}) {
  const pending = account.charges.filter((c) => c.unit_price === null).length;
  const gross_total = account.charges.reduce((sum, c) => sum + c.quantity * (c.unit_price ?? 0), 0);
  const adjustments = account.charges.reduce(
    (sum, c) => sum + Math.min(c.quantity * (c.unit_price ?? 0), Math.max(0, Number(c.adjustment_amount || 0))),
    0,
  );
  const total = Math.max(0, gross_total - adjustments);
  const hasAllocations = account.payments.some((p: any) => Array.isArray(p.allocations));
  const allocated = hasAllocations
    ? account.payments.reduce(
        (sum, p: any) =>
          sum + ((p.allocations || []) as Array<{ amount: number }>).reduce((n, a) => n + Number(a.amount || 0), 0),
        0,
      )
    : account.payments.reduce((sum, p) => sum + p.amount, 0);
  const paid = Math.min(total, allocated);
  const patient_paid = account.payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);

  const payer_type = normalizePayerType(account.payer_type);
  const copay_percent = payer_type === "cash" ? 0 : clampPercent(account.insurance_copay_percent);
  const covered_amount =
    payer_type === "cash" ? 0 : Math.min(total, Math.round((total * (100 - copay_percent)) / 100));
  const patient_due_amount = Math.max(0, total - covered_amount);
  const patient_balance = Math.max(0, patient_due_amount - Math.min(paid, patient_due_amount));
  // `balance` stays the amount the patient must still settle.
  const balance = patient_balance;
  const insurance_status = normalizeInsuranceStatus(account.insurance_status, payer_type);
  const claimStatus = String(account.insurance_claim?.status || insurance_status).toLowerCase();
  const insurer_paid = payer_type === "cash" || claimStatus !== "paid"
    ? 0
    : Math.min(covered_amount, Math.max(0, Number(account.insurance_claim?.amount_approved || covered_amount)));
  const insurer_receivable = Math.max(0, covered_amount - insurer_paid);
  const collected = Math.min(total, Math.min(patient_paid, patient_due_amount) + insurer_paid);
  const percent = total
    ? Math.min(100, Math.floor((collected / total) * 100))
    : gross_total > 0 ? 100 : 0;

  return {
    gross_total,
    adjustments,
    total,
    paid,
    patient_paid,
    insurer_paid,
    insurer_receivable,
    balance,
    pending,
    percent,
    payment_status: pending
      ? "pricing_pending"
      : !account.charges.length
        ? "no_charges"
        : balance <= 0 && insurer_receivable <= 0
          ? "paid"
          : balance <= 0
            ? "insurance_receivable"
            : patient_paid > 0
            ? "partial"
            : "unpaid",
    payer_type,
    insurance_status,
    copay_percent,
    copay_amount: patient_due_amount,
    covered_amount,
    patient_due_amount,
    patient_balance,
  };
}

export type ChargeInsuranceSplit = {
  covered: number;
  patient_due: number;
  coverage: "cash" | "insurance" | "mixed";
};

/**
 * Per-charge insurance split for a payer configuration.
 *
 * Uses the same total-level rounding as `summarizeBill` and distributes the
 * covered amount across charges with largest-remainder rounding, so the sum of
 * per-charge `covered` equals the account covered amount and the sum of
 * per-charge `patient_due` equals the account patient-due amount (and the
 * patient-due payment caps always add up to the payable balance).
 */
export function splitChargesInsurance<T extends { quantity: number; unit_price: number | null; adjustment_amount?: number | null }>(
  charges: T[],
  payerType: unknown,
  copayPercent: unknown,
): ChargeInsuranceSplit[] {
  const payer = normalizePayerType(payerType);
  if (payer === "cash") {
    return charges.map((c) => {
      const gross = c.unit_price == null ? 0 : Number(c.quantity || 0) * Number(c.unit_price || 0);
      const total = Math.max(0, gross - Math.min(gross, Math.max(0, Number(c.adjustment_amount || 0))));
      return { covered: 0, patient_due: total, coverage: "cash" as const };
    });
  }
  const copay = clampPercent(copayPercent);
  const ratios = charges.map((c) => {
    if (c.unit_price == null) return 0;
    const gross = Number(c.quantity || 0) * Number(c.unit_price || 0);
    return Math.max(0, gross - Math.min(gross, Math.max(0, Number(c.adjustment_amount || 0))));
  });
  const total = ratios.reduce((sum, n) => sum + n, 0);
  const coveredTotal = Math.min(total, Math.round((total * (100 - copay)) / 100));
  const exactCovered = ratios.map((t) => (t * (100 - copay)) / 100);
  const floors = exactCovered.map((n) => Math.floor(n));
  let remaining = coveredTotal - floors.reduce((sum, n) => sum + n, 0);
  const order = ratios
    .map((_, i) => i)
    .filter((i) => charges[i].unit_price != null)
    .sort((a, b) => {
      const diff = (exactCovered[b] - floors[b]) - (exactCovered[a] - floors[a]);
      return diff !== 0 ? diff : a - b;
    });
  for (const i of order) {
    if (remaining <= 0) break;
    floors[i] += 1;
    remaining -= 1;
  }
  const coverage: ChargeInsuranceSplit["coverage"] = copay >= 100 ? "cash" : "insurance";
  return charges.map((c, i) => {
    if (c.unit_price == null) return { covered: 0, patient_due: 0, coverage: "cash" };
    const covered = Math.min(ratios[i], Math.max(0, floors[i]));
    return { covered, patient_due: Math.max(0, ratios[i] - covered), coverage };
  });
}

export function chargeInsuranceSplit(
  total: number,
  payerType: unknown,
  copayPercent: unknown,
): ChargeInsuranceSplit {
  return splitChargesInsurance([{ quantity: 1, unit_price: total }], payerType, copayPercent)[0];
}
