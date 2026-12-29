/**
 * Nurse vital submission - the nurse task screen must be able to record vitals
 * against a doctor's vital order whether it belongs to an online appointment or
 * to an IPD admission, and the saved row must carry that context.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthUser } from "@/lib/auth";

const mocks = vi.hoisted(() => ({
  createVital: vi.fn(),
  findAppointmentById: vi.fn(),
  getPatientProfile: vi.fn(),
  broadcastPlatformDataUpdated: vi.fn(),
  findIpdAdmission: vi.fn(),
  findLastTreatment: vi.fn(),
}));

vi.mock("@/repositories/vitals.repo", () => ({
  createVital: mocks.createVital,
}));
vi.mock("@/repositories/appointments.repo", () => ({
  findAppointmentById: mocks.findAppointmentById,
}));
vi.mock("@/repositories/doctors.repo", () => ({
  findDoctorByUserId: vi.fn(),
}));
vi.mock("@/repositories/users.repo", () => ({
  getPatientProfile: mocks.getPatientProfile,
}));
vi.mock("@/lib/notify", () => ({
  broadcastPlatformDataUpdated: mocks.broadcastPlatformDataUpdated,
}));
vi.mock("@/lib/db", () => ({
  prisma: {
    ipdAdmission: { findUnique: mocks.findIpdAdmission },
    medicalTreatment: { findFirst: mocks.findLastTreatment },
  },
}));

import { createVital } from "@/services/vital.service";

const nurse = { id: 9, role: "nurse" } as unknown as AuthUser;

function vitalRow(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-12-29T12:00:00.000Z");
  return {
    id: 31,
    patient_id: 7,
    doctor_id: 5,
    appointment_id: 9,
    ipd_admission_id: null,
    recorded_at: now,
    systolic_bp: null,
    diastolic_bp: null,
    pulse_bpm: null,
    temperature_c: null,
    glucose_mg_dl: 95,
    weight_kg: null,
    height_cm: null,
    bmi: null,
    spo2_percent: null,
    notes: "",
    created_at: now,
    updated_at: now,
    doctor: null,
    ...overrides,
  };
}

beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset());
  mocks.getPatientProfile.mockResolvedValue({ id: 7 });
  mocks.broadcastPlatformDataUpdated.mockImplementation(() => {});
  mocks.createVital.mockImplementation(async (data: Record<string, unknown>) =>
    vitalRow(data)
  );
});

describe("nurse createVital context", () => {
  it("saves vitals for an online-appointment vital order with the appointment id", async () => {
    mocks.findAppointmentById.mockResolvedValue({
      id: 9,
      patient_id: 7,
      doctor_id: 5,
    });

    const result = await createVital(nurse, {
      patient: 7,
      appointment: 9,
      glucose_mg_dl: 95,
    });

    expect(mocks.findAppointmentById).toHaveBeenCalledWith(9);
    expect(mocks.createVital).toHaveBeenCalledWith(
      expect.objectContaining({
        doctor_id: 5,
        patient_id: 7,
        appointment_id: 9,
        ipd_admission_id: null,
        glucose_mg_dl: 95,
      })
    );
    expect(result.data).toMatchObject({
      id: 31,
      patient: 7,
      appointment: 9,
      glucose_mg_dl: 95,
    });
  });

  it("saves vitals for an IPD vital order with the admission id", async () => {
    mocks.findIpdAdmission.mockResolvedValue({
      patient_id: 7,
      referring_doctor_id: 5,
    });

    const result = await createVital(nurse, {
      patient: 7,
      ipd_admission: 4,
      temperature_c: 37.2,
    });

    expect(mocks.findIpdAdmission).toHaveBeenCalledWith({
      where: { id: 4 },
      select: { referring_doctor_id: true, patient_id: true },
    });
    expect(mocks.createVital).toHaveBeenCalledWith(
      expect.objectContaining({
        doctor_id: 5,
        patient_id: 7,
        appointment_id: null,
        ipd_admission_id: 4,
        temperature_c: 37.2,
      })
    );
    expect(result.data).toMatchObject({ patient: 7, temperature_c: 37.2 });
  });

  it("falls back to the last treating doctor for an IPD order without a referrer", async () => {
    mocks.findIpdAdmission.mockResolvedValue({
      patient_id: 7,
      referring_doctor_id: null,
    });
    mocks.findLastTreatment.mockResolvedValue({ doctor_id: 5 });

    await createVital(nurse, {
      patient: 7,
      ipd_admission: 4,
      pulse_bpm: 72,
    });

    expect(mocks.createVital).toHaveBeenCalledWith(
      expect.objectContaining({
        doctor_id: 5,
        ipd_admission_id: 4,
        pulse_bpm: 72,
      })
    );
  });
});
