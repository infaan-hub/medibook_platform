import { describe, expect, it } from "vitest";
import {
  chargeInsuranceSplit,
  normalizeInsuranceStatus,
  normalizePayerType,
  splitChargesInsurance,
  summarizeBill,
} from "../../lib/visit-billing-math";
import { chargePayments, planAllocations } from "../../lib/visit-charge-payments";

describe("visit billing totals", () => {
  it("calculates a deposit and outstanding balance", () => {
    expect(summarizeBill({ charges: [{ quantity: 2, unit_price: 15000 }, { quantity: 1, unit_price: 20000 }], payments: [{ amount: 20000 }] }))
      .toMatchObject({ total: 50000, paid: 20000, balance: 30000, percent: 40, payment_status: "partial" });
  });
  it("keeps unpriced charges pending even when the known balance is paid", () => {
    expect(summarizeBill({ charges: [{ quantity: 1, unit_price: 1000 }, { quantity: 1, unit_price: null }], payments: [{ amount: 1000 }] }))
      .toMatchObject({ pending: 1, payment_status: "pricing_pending" });
  });
  it("reports a fully settled bill", () => {
    expect(summarizeBill({ charges: [{ quantity: 1, unit_price: 5000 }], payments: [{ amount: 5000 }] }))
      .toMatchObject({ balance: 0, percent: 100, payment_status: "paid" });
  });
});

describe("insurance billing totals", () => {
  it("keeps a fully insured bill as a receivable until the claim is paid", () => {
    const totals = summarizeBill({
      charges: [{ quantity: 1, unit_price: 50000 }],
      payments: [],
      payer_type: "insurance",
      insurance_copay_percent: 0,
      insurance_status: "pending",
    });
    expect(totals).toMatchObject({
      total: 50000,
      covered_amount: 50000,
      patient_due_amount: 0,
      balance: 0,
      percent: 0,
      insurer_paid: 0,
      insurer_receivable: 50000,
      payment_status: "insurance_receivable",
      payer_type: "insurance",
      insurance_status: "pending",
    });
  });

  it("computes the copay share and settles it against patient payments only", () => {
    const totals = summarizeBill({
      charges: [{ quantity: 2, unit_price: 10000 }],
      payments: [{ amount: 4000 }],
      payer_type: "mixed",
      insurance_copay_percent: 20,
      insurance_status: "claimed",
    });
    expect(totals).toMatchObject({
      total: 20000,
      paid: 4000,
      covered_amount: 16000,
      patient_due_amount: 4000,
      copay_amount: 4000,
      balance: 0,
      percent: 20,
      insurer_paid: 0,
      insurer_receivable: 16000,
      payment_status: "insurance_receivable",
      insurance_status: "claimed",
    });
  });

  it("reports an unpaid copay as the outstanding balance", () => {
    const totals = summarizeBill({
      charges: [{ quantity: 1, unit_price: 10000 }],
      payments: [{ amount: 1000 }],
      payer_type: "insurance",
      insurance_copay_percent: 25,
    });
    expect(totals).toMatchObject({
      total: 10000,
      covered_amount: 7500,
      patient_due_amount: 2500,
      balance: 1500,
      payment_status: "partial",
      insurance_status: "pending",
    });
  });

  it("uses allocated payment amounts rather than raw receipts", () => {
    const totals = summarizeBill({
      charges: [{ quantity: 1, unit_price: 10000 }],
      payments: [{ amount: 5000, allocations: [{ amount: 2000 }] }],
      payer_type: "insurance",
      insurance_copay_percent: 20,
    });
    expect(totals).toMatchObject({
      paid: 2000,
      patient_paid: 5000,
      patient_due_amount: 2000,
      balance: 0,
      insurer_receivable: 8000,
      payment_status: "insurance_receivable",
    });
  });

  it("reports actual insurer receipts separately from the receivable", () => {
    const totals = summarizeBill({
      charges: [{ quantity: 1, unit_price: 10000 }],
      payments: [{ amount: 2000, allocations: [{ amount: 2000 }] }],
      payer_type: "mixed",
      insurance_copay_percent: 20,
      insurance_claim: { status: "paid", amount_approved: 7000 },
    });
    expect(totals).toMatchObject({
      gross_total: 10000,
      total: 10000,
      paid: 2000,
      insurer_paid: 7000,
      insurer_receivable: 1000,
      balance: 0,
      percent: 90,
      payment_status: "insurance_receivable",
    });
  });

  it("preserves gross charges and applies audited write-offs to net liability", () => {
    const totals = summarizeBill({
      charges: [
        { quantity: 1, unit_price: 10000, adjustment_amount: 2500 },
        { quantity: 1, unit_price: 5000, adjustment_amount: 5000 },
      ],
      payments: [{ amount: 7500 }],
    });
    expect(totals).toMatchObject({
      gross_total: 15000,
      adjustments: 7500,
      total: 7500,
      paid: 7500,
      balance: 0,
      percent: 100,
      payment_status: "paid",
    });
  });

  it("assigns per-charge splits that add up to the account totals", () => {
    const charges = [
      { id: 1, quantity: 1, unit_price: 1 },
      { id: 2, quantity: 1, unit_price: 1 },
      { id: 3, quantity: 1, unit_price: null },
    ];
    const totals = summarizeBill({ charges, payments: [], payer_type: "insurance", insurance_copay_percent: 33 });
    const splits = splitChargesInsurance(charges, "insurance", 33);
    expect(totals).toMatchObject({ total: 2, covered_amount: 1, patient_due_amount: 1 });
    expect(splits.reduce((n, s) => n + s.covered, 0)).toBe(totals.covered_amount);
    expect(splits.reduce((n, s) => n + s.patient_due, 0)).toBe(totals.patient_due_amount);
    expect(splits[2]).toEqual({ covered: 0, patient_due: 0, coverage: "cash" });
  });

  it("applies charge adjustments before splitting insurance shares", () => {
    const charges = [
      { id: 1, quantity: 1, unit_price: 10000, adjustment_amount: 2000 },
      { id: 2, quantity: 1, unit_price: 5000, adjustment_amount: 5000 },
    ];
    const splits = splitChargesInsurance(charges, "insurance", 20);
    expect(splits.reduce((sum, split) => sum + split.patient_due, 0)).toBe(1600);
    expect(splits.reduce((sum, split) => sum + split.covered, 0)).toBe(6400);
  });

  it("keeps cash splits unchanged", () => {
    expect(chargeInsuranceSplit(5000, "cash", 20)).toEqual({ covered: 0, patient_due: 5000, coverage: "cash" });
    expect(splitChargesInsurance([{ quantity: 2, unit_price: 500 }], undefined, 50)).toEqual([
      { covered: 0, patient_due: 1000, coverage: "cash" },
    ]);
  });

  it("normalizes payer types and insurance statuses", () => {
    expect(normalizePayerType("Insurance")).toBe("insurance");
    expect(normalizePayerType("mixed")).toBe("mixed");
    expect(normalizePayerType("something")).toBe("cash");
    expect(normalizeInsuranceStatus("approved", "cash")).toBe("not_required");
    expect(normalizeInsuranceStatus("not_required", "insurance")).toBe("pending");
    expect(normalizeInsuranceStatus("rejected", "mixed")).toBe("rejected");
    expect(normalizeInsuranceStatus("unknown", "insurance")).toBe("pending");
  });

  it("caps payment allocations at each charge's patient-due share", () => {
    const charges = [
      { id: 1, quantity: 1, unit_price: 10000 },
      { id: 2, quantity: 1, unit_price: 6000 },
      { id: 3, quantity: 1, unit_price: null },
    ];
    const splits = splitChargesInsurance(charges, "insurance", 25);
    const capFor = (c: { id: number }) => splits[charges.findIndex((x) => x.id === c.id)].patient_due;
    expect(splits.map((s) => s.patient_due)).toEqual([2500, 1500, 0]);
    expect(planAllocations(charges, [], 4000, null, capFor)).toEqual({
      allocations: [
        { charge_id: 1, amount: 2500 },
        { charge_id: 2, amount: 1500 },
      ],
      remaining: 0,
    });

    // Overpaying the patient share is not allocatable.
    expect(planAllocations(charges, [], 5000, null, capFor)).toEqual({
      allocations: [
        { charge_id: 1, amount: 2500 },
        { charge_id: 2, amount: 1500 },
      ],
      remaining: 1000,
    });
  });

  it("does not allocate new receipts to adjusted charges", () => {
    const adjustedCharges = [
      { id: 1, quantity: 1, unit_price: 5000, adjustment_amount: 5000 },
      { id: 2, quantity: 1, unit_price: 2000, adjustment_amount: 0 },
    ];
    expect(planAllocations(adjustedCharges, [], 2000)).toEqual({
      allocations: [{ charge_id: 2, amount: 2000 }],
      remaining: 0,
    });
    expect([...chargePayments(adjustedCharges, [{ amount: 2000, request_key: "receipt-123" }])]).toEqual([
      [1, 0],
      [2, 2000],
    ]);
  });

  it("allocates a copay even when per-charge rounding needed a remainder unit", () => {
    const charges = [
      { id: 1, quantity: 1, unit_price: 1 },
      { id: 2, quantity: 1, unit_price: 1 },
    ];
    const totals = summarizeBill({ charges, payments: [], payer_type: "insurance", insurance_copay_percent: 33 });
    const splits = splitChargesInsurance(charges, "insurance", 33);
    const capFor = (c: { id: number }) => splits[charges.findIndex((x) => x.id === c.id)].patient_due;
    const plan = planAllocations(charges, [], totals.balance, null, capFor);
    expect(plan.remaining).toBe(0);
    expect(plan.allocations.reduce((n, a) => n + a.amount, 0)).toBe(totals.balance);
  });
});
