/**
 * Nurse worklist support - nurses can read doctor-ordered lab/vital orders by
 * id (appointment-based orders have no IPD admission), and those orders expose
 * the appointment nature + admission context the worklist renders.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthUser } from "@/lib/auth";

const mocks = vi.hoisted(() => ({
  listLabOrders: vi.fn(),
  findLabOrderOwned: vi.fn(),
  updateLabOrder: vi.fn(),
  deleteLabOrder: vi.fn(),
  findDoctorByUserId: vi.fn(),
  findAppointmentById: vi.fn(),
  getPatientProfile: vi.fn(),
  broadcastPlatformDataUpdated: vi.fn(),
}));

vi.mock("@/repositories/lab-orders.repo", () => ({
  listLabOrders: mocks.listLabOrders,
  findLabOrderOwned: mocks.findLabOrderOwned,
  updateLabOrder: mocks.updateLabOrder,
  deleteLabOrder: mocks.deleteLabOrder,
}));
vi.mock("@/repositories/doctors.repo", () => ({
  findDoctorByUserId: mocks.findDoctorByUserId,
}));
vi.mock("@/repositories/appointments.repo", () => ({
  findAppointmentById: mocks.findAppointmentById,
}));
vi.mock("@/repositories/users.repo", () => ({
  getPatientProfile: mocks.getPatientProfile,
}));
vi.mock("@/lib/notify", () => ({
  broadcastPlatformDataUpdated: mocks.broadcastPlatformDataUpdated,
}));

import {
  listLabOrders as listLabOrdersService,
  retrieveLabOrder,
} from "@/services/lab-order.service";

const nurse = { id: 9, role: "nurse" } as unknown as AuthUser;

function orderRow(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-12-29T11:51:38.000Z");
  return {
    id: 6,
    patient_id: 7,
    doctor_id: 5,
    appointment_id: 9,
    ipd_admission_id: null,
    status: "ordered",
    test_name: "Glucose (mg/dL)",
    result_due_date: new Date("2026-12-30T00:00:00.000Z"),
    unit: "mg/dL",
    reference_min: 70,
    reference_max: 140,
    result_value: "",
    result_notes: "",
    notes: "",
    sample_status: null,
    sample_collected_at: null,
    sample_collected_by: null,
    resulted_at: null,
    ordered_at: now,
    created_at: now,
    updated_at: now,
    doctor: null,
    patient: {
      id: 7,
      username: "amina",
      first_name: "Amina",
      last_name: "Juma",
      phone: "+255700000000",
      email: "amina@example.com",
    },
    appointment: {
      id: 9,
      appointment_date: new Date("2026-12-29T00:00:00.000Z"),
      start_time: "09:00:00",
      end_time: "09:30:00",
      status: "accepted",
      appointment_type: "NORMAL",
    },
    ...overrides,
  };
}

beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset());
  mocks.broadcastPlatformDataUpdated.mockImplementation(() => {});
});

describe("nurse access to doctor-ordered lab/vital orders", () => {
  it("lists online-appointment vital orders with their appointment nature and no admission", async () => {
    mocks.listLabOrders.mockResolvedValue([orderRow()]);

    const result = await listLabOrdersService(nurse);

    expect(mocks.listLabOrders).toHaveBeenCalledWith({});
    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({
      id: 6,
      patient: 7,
      patient_name: "Amina Juma",
      appointment: 9,
      appointment_type: "NORMAL",
      ipd_admission_id: null,
      test_name: "Glucose (mg/dL)",
      status: "ordered",
    });
  });

  it("lets a nurse retrieve an appointment-based vital order by id", async () => {
    mocks.listLabOrders.mockResolvedValue([orderRow()]);

    const result = await retrieveLabOrder(nurse, 6);

    expect(mocks.listLabOrders).toHaveBeenCalledWith({ id: 6 });
    expect(result.data).toMatchObject({
      id: 6,
      patient: 7,
      patient_name: "Amina Juma",
      appointment: 9,
      appointment_type: "NORMAL",
      ipd_admission_id: null,
    });
  });

  it("keeps IPD admission context on admitted-patient orders", async () => {
    mocks.listLabOrders.mockResolvedValue([
      orderRow({
        id: 8,
        appointment_id: null,
        ipd_admission_id: 4,
        test_name: "Temperature (°C)",
        appointment: null,
      }),
    ]);

    const result = await retrieveLabOrder(nurse, 8);

    expect(result.data).toMatchObject({
      id: 8,
      appointment: null,
      appointment_type: null,
      ipd_admission_id: 4,
      test_name: "Temperature (°C)",
    });
  });

  it("still returns a not-found envelope when the order is missing", async () => {
    mocks.listLabOrders.mockResolvedValue([]);

    const result = await retrieveLabOrder(nurse, 999);

    expect(result.data).toBeNull();
    expect(result.message).toBe("Lab order not found.");
  });
});
