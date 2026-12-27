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
}));
vi.mock("@/lib/db", () => ({ prisma: db }));
import { closeVisitBill, recordVisitPayment, myVisitBills, staffVisitWorklist } from "@/services/visit-billing.service";

const cashier = { id: 12, role: "reception" } as any;
const account = { id: 1, kind: "OPD", status: "open", review_required: false, appointment_id: null,
  charges: [{ quantity: 2, unit_price: 5000 }], payments: [] };
beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation(fn => fn(db));
  db.$queryRaw.mockResolvedValue([]);
  db.visitAccount.findUnique.mockResolvedValue(account);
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
