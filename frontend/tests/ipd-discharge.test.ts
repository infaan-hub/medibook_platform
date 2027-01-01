import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  ipdAdmission: { findUnique: vi.fn(), update: vi.fn() },
  visitAccount: { findUnique: vi.fn() },
  visitPayment: { create: vi.fn() },
}));
const billing = vi.hoisted(() => ({ closeVisitBill: vi.fn() }));

vi.mock("@/lib/db", () => ({ prisma: db }));
vi.mock("@/services/visit-billing.service", () => billing);
vi.mock("./visit-billing.service", () => ({ ensureVisitAccount: vi.fn(), syncBedCharges: vi.fn() }));
vi.mock("@/lib/notify", () => ({ notify: vi.fn(), broadcastPlatformDataUpdated: vi.fn() }));

import { dischargeAdmission } from "@/services/ipd.service";

describe("IPD discharge billing", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.$transaction.mockImplementation((fn) => fn(db));
    db.ipdAdmission.findUnique.mockResolvedValue({ id: 8, patient_id: 42, status: "admitted" });
    db.visitAccount.findUnique
      .mockResolvedValueOnce({ id: 17 })
      .mockResolvedValueOnce({
        id: 17,
        status: "open",
        payer_type: "cash",
        charges: [{ quantity: 1, unit_price: 5000 }],
        payments: [],
      })
      .mockResolvedValueOnce({
        id: 17,
        status: "open",
        payer_type: "cash",
        charges: [{ quantity: 1, unit_price: 5000 }],
        payments: [],
      });
    billing.closeVisitBill.mockRejectedValue(new Error("Outstanding balance"));
  });

  it("blocks discharge instead of creating a synthetic cash receipt", async () => {
    await expect(dischargeAdmission({ id: 12, role: "reception" } as any, 8))
      .rejects.toThrow(/Record the full payment or an authorized write-off/);

    expect(billing.closeVisitBill).toHaveBeenCalledWith({ id: 12, role: "reception" }, 17);
    expect(db.visitPayment.create).not.toHaveBeenCalled();
    expect(db.ipdAdmission.update).not.toHaveBeenCalled();
  });
});
