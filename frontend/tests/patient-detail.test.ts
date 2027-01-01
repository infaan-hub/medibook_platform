import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthUser } from "@/lib/auth";

const mocks = vi.hoisted(() => ({
  findDoctorByUserId: vi.fn(),
  findUserById: vi.fn(),
  getOrCreatePatient: vi.fn(),
  emailExistsIexact: vi.fn(),
  findUserByEmailExact: vi.fn(),
  usernameExistsExact: vi.fn(),
  createUser: vi.fn(),
  resetFailedLogins: vi.fn(),
  enforceLock: vi.fn(),
  issuePair: vi.fn(),
  patientDto: vi.fn((profile) => profile),
}));

vi.mock("@/repositories/doctors.repo", () => ({
  findDoctorByUserId: mocks.findDoctorByUserId,
  doctorExists: vi.fn(),
  createDoctor: vi.fn(),
}));
vi.mock("@/repositories/users.repo", () => ({
  findUserById: mocks.findUserById,
  getOrCreatePatient: mocks.getOrCreatePatient,
  emailExistsIexact: mocks.emailExistsIexact,
  findUserByEmailExact: mocks.findUserByEmailExact,
  usernameExistsExact: mocks.usernameExistsExact,
  createUser: mocks.createUser,
  resetFailedLogins: mocks.resetFailedLogins,
  updatePatient: vi.fn(),
  findPatientsByUserIds: vi.fn(),
}));
vi.mock("@/lib/account-lock", () => ({
  enforceLock: mocks.enforceLock,
}));
vi.mock("@/services/auth.service", () => ({
  issuePair: mocks.issuePair,
}));
vi.mock("@/lib/serializers", () => ({
  patientDto: mocks.patientDto,
}));
vi.mock("@/lib/notify", () => ({
  broadcastPlatformDataUpdated: vi.fn(),
}));

import { getPatientDetail } from "@/services/patient.service";
import { socialLogin } from "@/services/social.service";

const doctor = { id: 8, role: "doctor" } as AuthUser;
const patientUser = { id: 51, role: "patient" };
const profile = { id: 51, user: patientUser };

beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset());
  mocks.findDoctorByUserId.mockResolvedValue({ id: 8, user_id: doctor.id });
  mocks.findUserById.mockResolvedValue(patientUser);
  mocks.getOrCreatePatient.mockResolvedValue(profile);
  mocks.emailExistsIexact.mockResolvedValue(true);
  mocks.findUserByEmailExact.mockResolvedValue(patientUser);
  mocks.enforceLock.mockImplementation(async (user) => user);
  mocks.issuePair.mockResolvedValue({ access: "access", refresh: "refresh" });
  mocks.patientDto.mockImplementation((value) => value);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getPatientDetail", () => {
  it("creates a missing patient profile when a doctor opens the chart", async () => {
    const result = await getPatientDetail(doctor, patientUser.id);

    expect(mocks.getOrCreatePatient).toHaveBeenCalledWith(patientUser.id);
    expect(result).toEqual({ data: profile, message: "" });
  });

  it("does not create a patient profile for a non-patient account", async () => {
    mocks.findUserById.mockResolvedValue({ id: 51, role: "doctor" });

    const result = await getPatientDetail(doctor, patientUser.id);

    expect(mocks.getOrCreatePatient).not.toHaveBeenCalled();
    expect(result).toEqual({ data: null, message: "Patient not found." });
  });
});

describe("socialLogin patient profile", () => {
  it("ensures a Patient row exists for a Google patient account", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            iss: "https://accounts.google.com",
            email: "patient@example.com",
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
    );

    await socialLogin({ provider: "google", token: "id-token" });

    expect(mocks.getOrCreatePatient).toHaveBeenCalledWith(patientUser.id);
  });
});
