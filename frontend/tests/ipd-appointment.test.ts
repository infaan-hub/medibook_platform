/**
 * Service-level tests for the reception IPD appointment / emergency creation
 * (frontend/services/ipd-appointment.service.ts).
 *
 * All Prisma-touching collaborators are mocked; the service under test runs
 * against them. Focused on: admission must be active, the admission's
 * patient is fixed, one active appointment per admission, immediate
 * check-in for the IPD appointment, and IPD emergency doctor assignment +
 * bill opening on the admission's visit account.
 */

const state = vi.hoisted(() => {
  const db = {
    ipdAdmission: { findUnique: vi.fn() },
    doctor: { findUnique: vi.fn(), findFirst: vi.fn() },
    appointment: { findFirst: vi.fn() },
    $transaction: (fn: any) => fn(db),
    $executeRaw: vi.fn(),
  };
  return {
    db,
    mocks: {
      createAppointment: vi.fn(),
      createEmergencyAppointment: vi.fn(),
      withDoctorDateLocks: vi.fn((keys: any, work: any) => work(db)),
      liveOverlap: vi.fn(async () => false),
      openAppointmentBill: vi.fn(),
      getEmergencyEligibility: vi.fn(async (): Promise<any> => ({ canCreateEmergency: true })),
      notify: vi.fn(async () => ({})),
      broadcast: vi.fn(),
    },
  };
});

vi.mock("@/lib/db", () => ({ prisma: state.db }));
vi.mock("@/services/ipd.service", () => ({
  canManageIpd: (actor: any) => ["reception", "coordinator", "admin"].includes(actor?.role),
}));
vi.mock("@/repositories/appointments.repo", () => ({
  withDoctorDateLocks: state.mocks.withDoctorDateLocks,
  liveAppointmentOverlapExists: state.mocks.liveOverlap,
  createAppointment: state.mocks.createAppointment,
  createEmergencyAppointment: state.mocks.createEmergencyAppointment,
}));
vi.mock("@/services/emergency.service", () => ({
  getEmergencyEligibility: state.mocks.getEmergencyEligibility,
  EMERGENCY_CREATE_LOCK_NAMESPACE: 87213401,
}));
vi.mock("@/services/visit-billing.service", () => ({ openAppointmentBill: state.mocks.openAppointmentBill }));
vi.mock("@/lib/appointment-history", () => ({ patientSnapshotForAppointment: vi.fn(async () => ({})) }));
vi.mock("@/lib/notify", () => ({ notify: state.mocks.notify, broadcastAppointmentEvent: state.mocks.broadcast }));

import { createIpdAppointment, createIpdEmergency } from "@/services/ipd-appointment.service";

const reception = { id: 1, role: "reception" } as any;
const patientActor = { id: 5, role: "patient" } as any;

const admissionRow = {
  id: 12,
  patient_id: 53,
  status: "admitted",
  referring_doctor_id: 1,
  patient: { first_name: "John", last_name: "Doe", email: "j@doe.test", phone: "" },
};
const doctorRow = { id: 1, user_id: 9, user: { id: 9, is_active: true, first_name: "Alice", last_name: "Smith" } };

const futureDate = () => new Date(Date.now() + 86400000).toISOString().slice(0, 10);

beforeEach(() => {
  vi.clearAllMocks();
  state.db.ipdAdmission.findUnique.mockResolvedValue(admissionRow);
  state.db.doctor.findUnique.mockResolvedValue(doctorRow);
  state.db.appointment.findFirst.mockResolvedValue(null);
  state.mocks.getEmergencyEligibility.mockResolvedValue({ canCreateEmergency: true });
  state.mocks.createAppointment.mockResolvedValue({ id: 101, patient_id: 53, doctor_id: 1 });
  state.mocks.createEmergencyAppointment.mockResolvedValue({ id: 202, patient_id: 53, doctor_id: 1 });
  state.mocks.liveOverlap.mockResolvedValue(false);
});

describe("createIpdAppointment", () => {
  it("creates an IPD appointment with immediate check-in", async () => {
    await createIpdAppointment(reception, 12, {
      appointment_date: futureDate(),
      start_time: "09:00",
      end_time: "09:30",
    });

    expect(state.mocks.createAppointment).toHaveBeenCalledTimes(1);
    const data = state.mocks.createAppointment.mock.calls[0][0];
    expect(data).toMatchObject({
      patient_id: 53,
      doctor_id: 1,
      status: "accepted",
      appointment_type: "NORMAL",
      ipd_admission_id: 12,
      checked_in_at: expect.any(Date),
    });
    expect(state.mocks.openAppointmentBill).toHaveBeenCalledWith(expect.anything(), 101);
    expect(state.mocks.broadcast).toHaveBeenCalledWith(
      expect.objectContaining({ id: 101 }),
      "appointment.created",
      [53, 9]
    );
  });

  it("rejects when the admission is not admitted", async () => {
    state.db.ipdAdmission.findUnique.mockResolvedValue({ ...admissionRow, status: "discharged" });
    await expect(
      createIpdAppointment(reception, 12, { appointment_date: futureDate() })
    ).rejects.toThrow(/Only admitted/);
    expect(state.mocks.createAppointment).not.toHaveBeenCalled();
  });

  it("rejects when the admission already has an active appointment", async () => {
    state.db.appointment.findFirst.mockResolvedValue({ id: 5 });
    await expect(
      createIpdAppointment(reception, 12, { appointment_date: futureDate() })
    ).rejects.toThrow(/already has an active appointment/);
    expect(state.mocks.createAppointment).not.toHaveBeenCalled();
  });

  it("rejects non-staff actors", async () => {
    await expect(
      createIpdAppointment(patientActor, 12, { appointment_date: futureDate() })
    ).rejects.toThrow(/Only reception/);
  });
});

describe("createIpdEmergency", () => {
  it("creates an IPD emergency assigned to a current/quick doctor", async () => {
    await createIpdEmergency(reception, 12, {
      emergency_reason: "injury",
      appointment_date: futureDate(),
      start_time: "09:00",
      end_time: "09:30",
    });

    expect(state.mocks.createEmergencyAppointment).toHaveBeenCalledTimes(1);
    const data = state.mocks.createEmergencyAppointment.mock.calls[0][0];
    expect(data).toMatchObject({
      patient_id: 53,
      appointment_type: "EMERGENCY",
      status: "accepted",
      emergency_reason: "injury",
      ipd_admission_id: 12,
      emergency_latitude: null,
      emergency_longitude: null,
    });
    expect(data.checked_in_at).toBeUndefined();
    expect(state.mocks.openAppointmentBill).toHaveBeenCalledWith(expect.anything(), 202);
    expect(state.mocks.broadcast).toHaveBeenCalledWith(
      expect.objectContaining({ id: 202 }),
      "appointment.emergency_created",
      [53, 9]
    );
  });

  it("blocks when the patient already has an active emergency", async () => {
    state.mocks.getEmergencyEligibility.mockResolvedValueOnce({
      canCreateEmergency: false,
      message: "You already have an active emergency request.",
    });
    await expect(
      createIpdEmergency(reception, 12, { emergency_reason: "injury" })
    ).rejects.toThrow(/active emergency/);
    expect(state.mocks.createEmergencyAppointment).not.toHaveBeenCalled();
  });
});
