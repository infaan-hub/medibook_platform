import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  visitCharge: { findMany: vi.fn(), update: vi.fn() },
  labOrder: { findUnique: vi.fn() },
  visitTariff: { findUnique: vi.fn() },
  visitPaymentAllocation: { findFirst: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma: db }));
import { syncPendingLabChargePrices } from "@/services/visit-billing.service";

beforeEach(() => {
  vi.resetAllMocks();
  db.visitCharge.findMany.mockResolvedValue([
    { id: 14, account_id: 5, source_key: "lab_order:5" },
    { id: 15, account_id: 5, source_key: "lab_order:6" },
  ]);
  db.visitCharge.update.mockResolvedValue({ id: 14 });
  db.visitPaymentAllocation.findFirst.mockResolvedValue(null);
});

describe("syncPendingLabChargePrices", () => {
  it("prices pending lab charges when a matching lab tariff exists", async () => {
    db.labOrder.findUnique.mockImplementation(async ({ where }: any) => {
      if (where.id === 5) return { id: 5, test_name: "Complete Blood Count (CBC)", status: "resulted" };
      if (where.id === 6) return { id: 6, test_name: "Glucose (mg/dL)", status: "ordered" };
      return null;
    });
    db.visitTariff.findUnique.mockImplementation(async ({ where }: any) => {
      if (where.code === "lab:complete_blood_count_cbc_" || where.code === "lab:glucose_mg_dl_") {
        return { code: where.code, label: where.code, unit_price: 5000, active: true };
      }
      return null;
    });
    await syncPendingLabChargePrices(5);
    expect(db.visitCharge.update).toHaveBeenCalledTimes(2);
    expect(db.visitCharge.update).toHaveBeenCalledWith({ where: { id: 14 }, data: { unit_price: 5000 } });
    expect(db.visitCharge.update).toHaveBeenCalledWith({ where: { id: 15 }, data: { unit_price: 5000 } });
  });

  it("skips lab orders that are missing or cancelled", async () => {
    db.labOrder.findUnique.mockResolvedValue(null);
    db.visitTariff.findUnique.mockResolvedValue({ code: "x", label: "x", unit_price: 1, active: true });
    await syncPendingLabChargePrices(5);
    expect(db.visitCharge.update).not.toHaveBeenCalled();
  });

  it("skips charges that already have a payment allocation", async () => {
    db.labOrder.findUnique.mockResolvedValue({ id: 5, test_name: "Complete Blood Count (CBC)", status: "resulted" });
    db.visitTariff.findUnique.mockResolvedValue({ code: "lab:complete_blood_count_cbc_", label: "x", unit_price: 5000, active: true });
    db.visitPaymentAllocation.findFirst.mockResolvedValue({ id: 1 });
    await syncPendingLabChargePrices(5);
    expect(db.visitCharge.update).not.toHaveBeenCalled();
  });

  it("does nothing when no lab charges are pending", async () => {
    db.visitCharge.findMany.mockResolvedValue([]);
    await syncPendingLabChargePrices();
    expect(db.visitCharge.update).not.toHaveBeenCalled();
  });
});
