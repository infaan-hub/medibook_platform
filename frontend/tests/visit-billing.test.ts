import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
  visitAccount: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
  labOrder: { findMany: vi.fn(), findFirst: vi.fn() },
  appointment: { findUnique: vi.fn() },
  prescription: { findMany: vi.fn() },
  user: { findMany: vi.fn() },
  visitPayment: { findUnique: vi.fn(), create: vi.fn() },
  pharmacyBill: { findMany: vi.fn() }, visitCharge: { findMany: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma: db }));
import { closeVisitBill, recordVisitPayment, myVisitBills, staffVisitWorklist, listReceptionPharmacyCharges } from "@/services/visit-billing.service";
import { chargePayments } from "@/lib/visit-charge-payments";

const cashier = { id: 12, role: "reception" } as any;
const account = { id: 1, kind: "OPD", status: "open", review_required: false, appointment_id: null,
  charges: [{ quantity: 2, unit_price: 5000 }], payments: [] };
beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation(fn => fn(db));
  db.$queryRaw.mockResolvedValue([]);
  db.visitAccount.findUnique.mockResolvedValue(account);
});

describe("pharmacy charge listing", () => {
  it.each(["medicine", "procedure"])("loads %s charges and legacy bills", async category => {
    db.visitAccount.findMany.mockResolvedValue([{
      ...account, patient_id: 42, charges: [{ id: 2, source_key: "pharmacy_bill:9", category, label: "Charge", quantity: 1, unit_price: 100 }],
      payments: [{ amount: 25, request_key: "general-payment" }],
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
  it("rejects payment exceeding the visit balance", async () => {
    await expect(recordVisitPayment(cashier, 1, { amount: 10001, method: "cash", request_key: "payment-123" })).rejects.toThrow(/exceeds/);
    expect(db.visitPayment.create).not.toHaveBeenCalled();
  });
  it("records a deposit against the selected visit", async () => {
    db.visitPayment.create.mockResolvedValue({ id: 7, amount: 3000 });
    await expect(recordVisitPayment(cashier, 1, { amount: 3000, method: "cash", request_key: "payment-123" })).resolves.toMatchObject({ id: 7 });
    expect(db.visitPayment.create).toHaveBeenCalledWith({ data: expect.objectContaining({ account_id: 1, amount: 3000, received_by: 12 }) });
  });
  it("reuses a matching payment reference", async () => {
    db.visitPayment.findUnique.mockResolvedValue({ id: 7, account_id: 1, amount: 3000, method: "cash" });
    await expect(recordVisitPayment(cashier, 1, { amount: 3000, method: "cash", request_key: "payment-123" })).resolves.toMatchObject({ id: 7 });
    expect(db.visitPayment.create).not.toHaveBeenCalled();
  });
  it("blocks closing with an outstanding or unpriced charge", async () => {
    await expect(closeVisitBill(cashier, 1)).rejects.toThrow(/settle/);
    db.visitAccount.findUnique.mockResolvedValue({ ...account, charges: [{ quantity: 1, unit_price: null }] });
    await expect(closeVisitBill(cashier, 1)).rejects.toThrow(/Price/);
    expect(db.visitAccount.update).not.toHaveBeenCalled();
  });
  it("requires reconciliation for imported visits", async () => {
    db.visitAccount.findUnique.mockResolvedValue({ ...account, review_required: true });
    await expect(recordVisitPayment(cashier, 1, { amount: 1000, method: "cash", request_key: "payment-123" })).rejects.toThrow(/reconcile/);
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
    await expect(recordVisitPayment(cashier, 1, { charge_id: 2, amount: 4000, method: "cash", request_key: "payment-123" })).rejects.toThrow(/charge's balance/);
  });
});
