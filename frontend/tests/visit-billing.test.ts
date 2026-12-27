import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
  visitAccount: { findUnique: vi.fn(), update: vi.fn() },
  visitPayment: { findUnique: vi.fn(), create: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma: db }));
import { closeVisitBill, recordVisitPayment } from "@/services/visit-billing.service";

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
});
