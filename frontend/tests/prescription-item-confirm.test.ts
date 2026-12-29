import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
  prescriptionItem: { findUnique: vi.fn(), update: vi.fn() },
  medicine: { findUnique: vi.fn(), update: vi.fn() },
  pharmacyBatch: { findFirst: vi.fn(), update: vi.fn() },
  stockMovement: { create: vi.fn() },
  pharmacyDispense: { create: vi.fn() },
  pharmacyBill: { create: vi.fn() },
  pharmacyAuditLog: { create: vi.fn() },
  visitAccount: { findUnique: vi.fn(), upsert: vi.fn() },
  visitCharge: { findUnique: vi.fn(), create: vi.fn() },
  appointment: { findUnique: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma: db }));
import { confirmPrescriptionItem } from "@/services/pharmacy.service";

const actor = { id: 9, role: "pharmacist" } as any;
const appointment = { id: 9, patient_id: 5, status: "accepted", deleted_at: null };
const itemRow = {
  id: 8,
  medicine_id: 687,
  dosage_mode: "package",
  prescription: { id: 1, patient_id: 5, appointment_id: 9 },
};

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation(fn => fn(db));
  db.appointment.findUnique.mockResolvedValue(appointment);
  db.visitAccount.upsert.mockResolvedValue({ id: 5 });
  db.visitAccount.findUnique.mockResolvedValue({ id: 5, status: "open" });
  db.visitCharge.findUnique.mockResolvedValue(null);
  db.visitCharge.create.mockImplementation(({ data }: any) => ({ id: 50, ...data }));
  db.pharmacyBatch.findFirst.mockResolvedValue({ id: 1, medicine_id: 687, quantity: 100 });
  db.pharmacyDispense.create.mockResolvedValue({ id: 100 });
  db.pharmacyBill.create.mockImplementation(({ data }: any) => ({ id: 101, ...data }));
  db.pharmacyAuditLog.create.mockResolvedValue({});
});

describe("confirmPrescriptionItem", () => {
  it("treats a package-mode item without package_size as base units", async () => {
    db.prescriptionItem.findUnique.mockResolvedValue(itemRow);
    db.medicine.findUnique.mockResolvedValue({
      id: 687,
      name: "Abacavir 300mg tablets",
      unit_of_measure: "tablet",
      selling_price: 1000,
      quantity: 60,
      package_size: null,
      total_packages: null,
    });
    const result = await confirmPrescriptionItem(actor, { prescription_item_id: 8 });
    expect(result.ok).toBe(true);
    expect(result.quantity).toBe(1);
    expect(result.mode).toBe("package");
    expect(result.requested).toBe(1);
    expect(result.bill).toMatchObject({ id: 101, total_amount: 1000 });
    expect(db.medicine.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 687 },
      data: expect.objectContaining({ quantity: { decrement: 1 } }),
    }));
    expect(db.visitCharge.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        source_key: "pharmacy_bill:101",
        category: "medicine",
        unit_price: 1000,
      }),
    }));
  });

  it("converts package-mode items to base units when package_size is set", async () => {
    db.prescriptionItem.findUnique.mockResolvedValue(itemRow);
    db.medicine.findUnique.mockResolvedValue({
      id: 687,
      name: "Abacavir 300mg tablets",
      unit_of_measure: "tablet",
      selling_price: 1000,
      quantity: 60,
      package_size: 30,
      total_packages: null,
    });
    const result = await confirmPrescriptionItem(actor, { prescription_item_id: 8 });
    expect(result.ok).toBe(true);
    expect(result.quantity).toBe(30);
    expect(result.bill.total_amount).toBe(30000);
    expect(db.medicine.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 687 },
      data: expect.objectContaining({ quantity: { decrement: 30 }, total_packages: 1 }),
    }));
    expect(db.visitCharge.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ unit_price: 30000 }),
    }));
  });
});
