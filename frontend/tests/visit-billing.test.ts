import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
  visitAccount: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
  visitCharge: { findMany: vi.fn(), findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  visitTariff: { findUnique: vi.fn(), upsert: vi.fn() },
  vital: { findUnique: vi.fn(), findMany: vi.fn() },
  labOrder: { findMany: vi.fn(), findFirst: vi.fn() },
  appointment: { findUnique: vi.fn() },
  prescription: { findMany: vi.fn() },
  user: { findMany: vi.fn() },
  visitPayment: { findUnique: vi.fn(), create: vi.fn() },
  pharmacyBill: { findMany: vi.fn() },
  pharmacyDispense: { findMany: vi.fn() },
  visitPaymentAllocation: { create: vi.fn(), findFirst: vi.fn() },
  ipdAdmission: { findUnique: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma: db }));
import { closeVisitBill, recordVisitPayment, myVisitBills, staffVisitWorklist, listReceptionPharmacyCharges, listVisitBills, allocateHistoricalPayment, voidVisitCharge, resolveVitalChargePrice, syncPendingTariffPrices, upsertVisitTariff } from "@/services/visit-billing.service";
import { chargePayments, planAllocations, allocatedByCharge } from "@/lib/visit-charge-payments";

const cashier = { id: 12, role: "reception" } as any;
const account = { id: 1, kind: "OPD", status: "open", review_required: false, appointment_id: null,
  charges: [{ id: 1, source_key: "consultation:1", quantity: 2, unit_price: 5000 }], payments: [] };
beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation(fn => fn(db));
  db.$queryRaw.mockResolvedValue([]);
  db.visitAccount.findUnique.mockResolvedValue(account);
  db.visitCharge.findMany.mockResolvedValue([]);
  db.visitTariff.findUnique.mockResolvedValue(null);
  db.visitPaymentAllocation.findFirst.mockResolvedValue(null);
  db.vital.findUnique.mockResolvedValue(null);
  db.vital.findMany.mockResolvedValue([]);
  db.labOrder.findMany.mockResolvedValue([]);
  db.pharmacyDispense.findMany.mockResolvedValue([]);
  db.ipdAdmission.findUnique.mockResolvedValue(null);
});

describe("pharmacy charge listing", () => {
  it.each(["medicine", "procedure"])("loads %s charges and legacy bills", async category => {
    db.visitAccount.findMany.mockResolvedValue([{
      ...account, patient_id: 42, charges: [{ id: 2, source_key: "pharmacy_bill:9", category, label: "Charge", quantity: 1, unit_price: 100 }],
      payments: [{ amount: 25, allocations: [{ charge_id: 2, amount: 25 }] }],
    }]);
    db.user.findMany.mockResolvedValue([{ id: 42, first_name: "Test", last_name: "Patient", username: "test" }]);
    db.pharmacyBill.findMany.mockResolvedValueOnce([{
      id: 9, dispense: { items: [{ medicine: { name: "Medicine" }, quantity: 1, total_price: 100 }] },
      equipment_usages: [{ equipment: { name: "Procedure" }, quantity: 1, total_price: 100 }],
    }]).mockResolvedValueOnce([]);
    const rows = await listReceptionPharmacyCharges(cashier, category);
    expect(rows).toMatchObject([{ id: 2, category, paid: 25, balance: 75 }]);
    expect(rows[0].items[0].name).toBe(category === "medicine" ? "Medicine" : "Procedure");
  });
});
describe("visit bill transactions", () => {
  it.each(["OPD", "WALK_IN", "IPD"])("records charge allocations for %s", async kind => {
    db.visitAccount.findUnique.mockResolvedValue({ ...account, kind, admission_id: kind === "IPD" ? 3 : null });
    db.visitPayment.create.mockResolvedValue({ id: 7 });
    await recordVisitPayment(cashier, 1, { amount: 10000, method: "cash", request_key: "payment-123" });
    expect(db.visitPayment.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      allocations: { create: [{ charge_id: 1, amount: 10000, recorded_by: cashier.id, note: "Auto-allocated" }] },
    }) });
  });
  it("does not allocate more than a historical receipt contains", async () => {
    db.visitAccount.findUnique.mockResolvedValue({ ...account, review_required: true,
      payments: [{ id: 9, amount: 100, allocations: [] }] });
    await expect(allocateHistoricalPayment({ id: 1, role: "admin" } as any, 1,
      { payment_id: 9, charge_id: 1, amount: 101, note: "Receipt review" })).rejects.toThrow(/exceeds/);
    expect(db.visitPaymentAllocation.create).not.toHaveBeenCalled();
  });
  it("rejects payment exceeding the visit balance", async () => {
    await expect(recordVisitPayment(cashier, 1, { amount: 10001, method: "cash", request_key: "payment-123" })).rejects.toThrow(/full outstanding balance/);
    expect(db.visitPayment.create).not.toHaveBeenCalled();
  });
  it("records a deposit against the selected visit", async () => {
    db.visitPayment.create.mockResolvedValue({ id: 7, amount: 10000 });
    await expect(recordVisitPayment(cashier, 1, { amount: 10000, method: "cash", request_key: "payment-123" })).resolves.toMatchObject({ id: 7 });
    expect(db.visitPayment.create).toHaveBeenCalledWith({ data: expect.objectContaining({ account_id: 1, amount: 10000, received_by: 12 }) });
  });
  it("reuses a matching payment reference", async () => {
    db.visitPayment.findUnique.mockResolvedValue({ id: 7, account_id: 1, amount: 10000, method: "cash" });
    await expect(recordVisitPayment(cashier, 1, { amount: 10000, method: "cash", request_key: "payment-123" })).resolves.toMatchObject({ id: 7 });
    expect(db.visitPayment.create).not.toHaveBeenCalled();
  });
  it("blocks closing with an outstanding or unpriced charge", async () => {
    await expect(closeVisitBill(cashier, 1)).rejects.toThrow(/settle/);
    db.visitAccount.findUnique.mockResolvedValue({ ...account, charges: [{ id: 1, source_key: "consultation:1", quantity: 1, unit_price: null }] });
    await expect(closeVisitBill(cashier, 1)).rejects.toThrow(/Price/);
    expect(db.visitAccount.update).not.toHaveBeenCalled();
  });

  it("records charge write-offs with the amount, reason, actor, and timestamp", async () => {
    db.visitCharge.findFirst.mockResolvedValue({
      id: 5,
      source_key: "consultation:1",
      label: "Consultation",
      quantity: 1,
      unit_price: 5000,
      adjustment_amount: 0,
    });
    db.visitCharge.update.mockResolvedValue({ id: 5 });

    await voidVisitCharge({ id: 99, role: "admin" } as any, 1, 5, "Courtesy write-off");

    expect(db.visitCharge.update).toHaveBeenCalledWith({
      where: { id: 5 },
      data: expect.objectContaining({
        adjustment_amount: 5000,
        adjustment_reason: "Courtesy write-off",
        adjusted_by: 99,
        adjusted_at: expect.any(Date),
        label: "Voided: Courtesy write-off",
      }),
    });
  });
  it("allows payments on imported visits pending reconciliation", async () => {
    db.visitAccount.findUnique.mockResolvedValue({ ...account, review_required: true });
    db.visitPayment.create.mockResolvedValue({ id: 7, amount: 10000 });
    await expect(recordVisitPayment(cashier, 1, { amount: 10000, method: "cash", request_key: "payment-123" })).resolves.toMatchObject({ id: 7 });
  });

  it("keeps the bill open while the visit has pending lab work", async () => {
    db.visitAccount.findUnique.mockResolvedValue({ ...account, appointment_id: 4, charges: [] });
    db.appointment.findUnique.mockResolvedValue({ id: 4, status: "done" });
    db.labOrder.findFirst.mockResolvedValue({ id: 9 });
    await expect(closeVisitBill(cashier, 1)).rejects.toThrow(/pending lab/);
    expect(db.visitAccount.update).not.toHaveBeenCalled();
  });
});

describe("visit pages", () => {
  it("returns both encounter kinds with patient receipts and insurer receivables", async () => {
    db.visitAccount.findMany.mockResolvedValue([{
      ...account,
      kind: "IPD",
      status: "closed",
      patient_id: 42,
      admission_id: 8,
      payer_type: "mixed",
      insurance_copay_percent: 20,
      insurance_status: "pending",
      insurance_claim: { status: "pending", amount_approved: 0 },
      charges: [{ id: 4, quantity: 1, unit_price: 10000, adjustment_amount: 1000 }],
      payments: [{ amount: 1800, allocations: [{ amount: 1800 }] }],
    }]);
    db.user.findMany.mockResolvedValue([{ id: 42, first_name: "A", last_name: "Patient", username: "patient" }]);

    const rows = await listVisitBills(cashier, { includeIpd: true });

    expect(db.visitAccount.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {},
      include: expect.objectContaining({ insurance_claim: true }),
    }));
    expect(rows[0]).toMatchObject({
      kind: "IPD",
      gross_total: 10000,
      adjustments: 1000,
      total: 9000,
      patient_paid: 1800,
      insurer_paid: 0,
      insurer_receivable: 7200,
      balance: 0,
      payment_status: "insurance_receivable",
    });
  });

  it("loads a patient's own bill by visit and patient ID", async () => {
    db.visitAccount.findFirst.mockResolvedValue({ ...account, payments: [] });
    await myVisitBills({ id: 42, role: "patient" } as any, 1);
    expect(db.visitAccount.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 1, patient_id: 42 },
    }));
  });

  it("includes visits with pending lab orders before results are published", async () => {
    db.labOrder.findMany.mockResolvedValue([{ id: 8, appointment_id: null, ipd_admission_id: 3 }]);
    db.visitAccount.findMany.mockResolvedValue([{ ...account, patient_id: 42, admission_id: 3, appointment_id: null }]);
    db.user.findMany.mockResolvedValue([{ id: 42, first_name: "A", last_name: "Patient", username: "patient" }]);
    const rows = await staffVisitWorklist({ id: 7, role: "lab_technician" } as any);
    expect(db.visitAccount.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ OR: [{ appointment_id: { in: [] } }, { admission_id: { in: [3] } }] }),
    }));
    expect(rows[0]).toMatchObject({ patient_name: "A Patient", task_ids: [8] });
  });
});

describe("pharmacy charge payments", () => {
  const charges = [
    { id: 1, quantity: 1, unit_price: 5000 },
    { id: 2, quantity: 2, unit_price: 3000 },
    { id: 3, quantity: 1, unit_price: null },
  ];
  it("allocates a new receipt without changing prior allocations", () => {
    const existing = [{ payment_id: 7, charge_id: 1, amount: 2000 }];
    expect(planAllocations(charges, existing, 5000)).toEqual({
      allocations: [{ charge_id: 1, amount: 3000 }, { charge_id: 2, amount: 2000 }], remaining: 0,
    });
    expect([...allocatedByCharge(existing)]).toEqual([[1, 2000]]);
    expect(planAllocations(charges, existing, 7000, 2)).toEqual({
      allocations: [{ charge_id: 2, amount: 6000 }], remaining: 1000,
    });
  });
  it("allocates a targeted procedure payment without marking the medicine paid", () => {
    const paid = chargePayments(charges, [{ amount: 6000, request_key: "charge_2_payment-123" }]);
    expect([...paid]).toEqual([[1, 0], [2, 6000], [3, 0]]);
  });
  it("allocates general payments after targeted payments", () => {
    const paid = chargePayments(charges, [
      { amount: 2000, request_key: "payment-123" },
      { amount: 4000, request_key: "charge_2_payment-456" },
    ]);
    expect([...paid]).toEqual([[1, 2000], [2, 4000], [3, 0]]);
  });
  it("rejects payment above the selected charge balance", async () => {
    db.visitAccount.findUnique.mockResolvedValue({ ...account, charges: [
      { id: 1, category: "medicine", quantity: 1, unit_price: 5000 },
      { id: 2, category: "procedure", quantity: 1, unit_price: 3000 },
    ] });
    await expect(recordVisitPayment(cashier, 1, { charge_id: 2, amount: 8000, method: "cash", request_key: "payment-123" })).rejects.toThrow(/fully allocated/);
  });
});

describe("vital charge pricing from admin fees", () => {
  const vitalFields = {
    systolic_bp: null, diastolic_bp: null, pulse_bpm: null, temperature_c: null,
    spo2_percent: null, glucose_mg_dl: null, weight_kg: null, height_cm: null,
  };
  const tariffs: Record<string, { active: boolean; unit_price: number }> = {
    "lab:systolic_mmhg_": { active: true, unit_price: 5000 },
    "lab:temperature_c_": { active: true, unit_price: 3000 },
  };

  it("prices a single recorded measurement from the matching admin vital fee", async () => {
    db.visitTariff.findUnique.mockImplementation(async ({ where }: any) => tariffs[where.code] ?? null);
    await expect(resolveVitalChargePrice(db, { ...vitalFields, systolic_bp: 55 })).resolves.toBe(5000);
  });

  it("sums every recorded measurement's admin vital fee", async () => {
    db.visitTariff.findUnique.mockImplementation(async ({ where }: any) => tariffs[where.code] ?? null);
    await expect(resolveVitalChargePrice(db, { ...vitalFields, systolic_bp: 120, temperature_c: 37 })).resolves.toBe(8000);
  });

  it("leaves a charged measurement pending when its admin fee is missing", async () => {
    db.visitTariff.findUnique.mockImplementation(async ({ where }: any) => tariffs[where.code] ?? null);
    await expect(resolveVitalChargePrice(db, { ...vitalFields, pulse_bpm: 72 })).resolves.toBeNull();
  });

  it("reprices pending vital charges on the visit bill from admin fees", async () => {
    db.visitCharge.findMany.mockResolvedValue([
      { id: 57, account_id: 31, source_key: "vital:12", category: "vital", unit_price: null },
    ]);
    db.vital.findUnique.mockResolvedValue({ ...vitalFields, systolic_bp: 55 });
    db.visitTariff.findUnique.mockImplementation(async ({ where }: any) => tariffs[where.code] ?? null);
    await syncPendingTariffPrices(31);
    expect(db.visitCharge.update).toHaveBeenCalledWith({ where: { id: 57 }, data: { unit_price: 5000 } });
  });

  it("updates pending vital charges immediately when admin saves a fee", async () => {
    db.visitCharge.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 57, account_id: 31, source_key: "vital:12", category: "vital", unit_price: null }]);
    db.vital.findUnique.mockResolvedValue({ ...vitalFields, systolic_bp: 55 });
    db.visitTariff.upsert.mockResolvedValue({ code: "lab:systolic_mmhg_", label: "Systolic (mmHg)", unit_price: 6000, active: true });
    db.visitTariff.findUnique.mockResolvedValue({ active: true, unit_price: 6000 });
    await upsertVisitTariff({ id: 9, role: "admin" } as any, { code: "lab:systolic_mmhg_", label: "Systolic (mmHg)", unit_price: 6000 });
    expect(db.visitCharge.update).toHaveBeenCalledWith({ where: { id: 57 }, data: { unit_price: 6000 } });
  });
});

describe("insurance billing", () => {
  const insuredAccount = {
    ...account,
    payer_type: "insurance",
    insurance_copay_percent: 20,
    insurance_status: "pending",
    charges: [
      { id: 1, source_key: "consultation:1", category: "consultation", quantity: 1, unit_price: 10000 },
      { id: 2, source_key: "lab_order:2", category: "lab", quantity: 1, unit_price: 5000 },
    ],
    payments: [],
  };

  it("only collects the patient's copay share and caps allocations at patient-due amounts", async () => {
    db.visitAccount.findUnique.mockResolvedValue(insuredAccount);
    db.visitPayment.create.mockResolvedValue({ id: 21, amount: 3000 });
    await expect(recordVisitPayment(cashier, 1, { amount: 3000, method: "cash", request_key: "payment-ins-1" }))
      .resolves.toMatchObject({ id: 21 });
    expect(db.visitPayment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        account_id: 1,
        amount: 3000,
        allocations: {
          create: [
            { charge_id: 1, amount: 2000, recorded_by: cashier.id, note: "Auto-allocated" },
            { charge_id: 2, amount: 1000, recorded_by: cashier.id, note: "Auto-allocated" },
          ],
        },
      }),
    });
  });

  it("rejects collecting the full charge total when only the copay is due", async () => {
    db.visitAccount.findUnique.mockResolvedValue(insuredAccount);
    await expect(recordVisitPayment(cashier, 1, { amount: 15000, method: "cash", request_key: "payment-ins-2" }))
      .rejects.toThrow(/full outstanding balance/);
    expect(db.visitPayment.create).not.toHaveBeenCalled();
  });

  it("blocks closing an insured bill while the patient copay is unpaid", async () => {
    db.visitAccount.findUnique.mockResolvedValue(insuredAccount);
    await expect(closeVisitBill(cashier, 1)).rejects.toThrow(/settle/);
    expect(db.visitAccount.update).not.toHaveBeenCalled();
  });

  it("closes a fully insured bill without any cash payment", async () => {
    db.visitAccount.findUnique.mockResolvedValue({
      ...insuredAccount,
      insurance_copay_percent: 0,
      insurance_status: "approved",
      charges: [{ id: 1, source_key: "consultation:1", category: "consultation", quantity: 1, unit_price: 10000 }],
    });
    db.visitAccount.update.mockResolvedValue({ id: 1, status: "closed" });
    await expect(closeVisitBill(cashier, 1)).resolves.toMatchObject({ status: "closed" });
    expect(db.visitPayment.create).not.toHaveBeenCalled();
    expect(db.visitAccount.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: expect.objectContaining({ status: "closed" }),
    });
  });
});
