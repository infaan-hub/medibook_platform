/**
 * Same-day lab result amendment guard (server side).
 *
 * The service must refuse any write that changes a confirmed result once its
 * confirmation day has passed, even when the caller bypasses the UI. Rows whose
 * confirmation timestamp is missing are locked too. Pending orders and
 * same-day confirmed results stay writable.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/errors";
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

import { destroyLabOrder, patchLabOrder } from "@/services/lab-order.service";

const mlt = { id: 6, role: "lab_technician" } as unknown as AuthUser;
const doctorUser = { id: 3, role: "doctor" } as unknown as AuthUser;

function row(overrides: Record<string, unknown> = {}) {
  const now = new Date();
  return {
    id: 2,
    patient_id: 7,
    doctor_id: 5,
    appointment_id: null,
    status: "resulted",
    test_name: "Lipid Profile",
    result_due_date: null,
    unit: "mg/dL",
    reference_min: null,
    reference_max: null,
    result_value: "180",
    result_notes: "Original",
    notes: "",
    resulted_at: now,
    ordered_at: now,
    created_at: now,
    updated_at: now,
    doctor: null,
    patient: null,
    appointment: null,
    ...overrides,
  };
}

const oldStamp = () => new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);

async function expectConflict(promise: Promise<unknown>) {
  let caught: unknown = null;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ApiError);
  const apiError = caught as ApiError;
  expect(apiError.status).toBe(409);
  expect(apiError.message).toContain("can no longer be changed");
  return apiError;
}

beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset());
  mocks.findDoctorByUserId.mockResolvedValue({ id: 5 });
  mocks.broadcastPlatformDataUpdated.mockImplementation(() => {});
});

describe("patchLabOrder same-day lock", () => {
  it("rejects changing a confirmed result after its EAT day has passed", async () => {
    mocks.listLabOrders.mockResolvedValue([row({ resulted_at: oldStamp() })]);

    const error = await expectConflict(
      patchLabOrder(mlt, 2, {
        status: "resulted",
        result_value: "999",
        result_notes: "Changed later",
      })
    );

    expect(error.message).toContain("can only be amended on the day they are confirmed");
    expect(mocks.updateLabOrder).not.toHaveBeenCalled();
  });

  it("rejects status-only changes that would unlock an old confirmed result", async () => {
    mocks.listLabOrders.mockResolvedValue([row({ resulted_at: oldStamp() })]);

    await expectConflict(patchLabOrder(mlt, 2, { status: "in_progress" }));

    expect(mocks.updateLabOrder).not.toHaveBeenCalled();
  });

  it("rejects note-only result edits after the confirmation day", async () => {
    mocks.listLabOrders.mockResolvedValue([row({ resulted_at: oldStamp() })]);

    await expectConflict(patchLabOrder(mlt, 2, { result_notes: "Late remark" }));

    expect(mocks.updateLabOrder).not.toHaveBeenCalled();
  });

  it("rejects a doctor amending an old confirmed result", async () => {
    mocks.findLabOrderOwned.mockResolvedValue(row({ resulted_at: oldStamp() }));

    await expectConflict(
      patchLabOrder(doctorUser, 2, { status: "resulted", result_value: "200" })
    );

    expect(mocks.updateLabOrder).not.toHaveBeenCalled();
  });

  it("locks a confirmed result whose confirmation timestamp is missing", async () => {
    mocks.listLabOrders.mockResolvedValue([
      row({ status: "resulted", resulted_at: null }),
    ]);

    await expectConflict(
      patchLabOrder(mlt, 2, { status: "resulted", result_value: "200" })
    );

    expect(mocks.updateLabOrder).not.toHaveBeenCalled();
  });

  it("allows same-day amendment and preserves the original confirmation stamp", async () => {
    const stamp = new Date();
    mocks.listLabOrders.mockResolvedValue([row({ resulted_at: stamp })]);
    mocks.updateLabOrder.mockImplementation(async (_id, data) =>
      row({ ...data, id: 2, resulted_at: data.resulted_at })
    );

    const result = await patchLabOrder(mlt, 2, {
      status: "resulted",
      result_value: "190",
      result_notes: "Corrected same day",
    });

    expect(result.message).toBe("Lab order updated.");
    expect(result.data!.result_value).toBe("190");
    expect(mocks.updateLabOrder).toHaveBeenCalledTimes(1);
    const [, data] = mocks.updateLabOrder.mock.calls[0];
    expect(data).toMatchObject({
      status: "resulted",
      result_value: "190",
      result_notes: "Corrected same day",
      resulted_at: stamp,
    });
  });

  it("does not re-stamp an unrelated edit on a legacy confirmed row (no unlock)", async () => {
    mocks.listLabOrders.mockResolvedValue([
      row({ status: "resulted", resulted_at: null, result_value: "180" }),
    ]);
    mocks.updateLabOrder.mockImplementation(async (_id, data) =>
      row({ ...data, id: 2 })
    );

    await patchLabOrder(mlt, 2, { notes: "Patient fasting" });

    const [, data] = mocks.updateLabOrder.mock.calls[0];
    expect(data).not.toHaveProperty("resulted_at");
    expect(data.status).toBeUndefined();

    // The very next result edit is still rejected because the stamp is absent.
    mocks.updateLabOrder.mockClear();
    mocks.listLabOrders.mockResolvedValue([
      row({ status: "resulted", resulted_at: null, result_value: "180" }),
    ]);
    await expectConflict(
      patchLabOrder(mlt, 2, { status: "resulted", result_value: "181" })
    );
    expect(mocks.updateLabOrder).not.toHaveBeenCalled();
  });

  it("still lets a pending order be confirmed and stamps resulted_at", async () => {
    mocks.listLabOrders.mockResolvedValue([
      row({
        status: "in_progress",
        resulted_at: null,
        result_value: "",
        result_notes: "",
      }),
    ]);
    mocks.updateLabOrder.mockImplementation(async (_id, data) =>
      row({ ...data, id: 2 })
    );

    const result = await patchLabOrder(mlt, 2, {
      status: "resulted",
      result_value: "95",
      result_notes: "Fasting sample",
    });

    expect(result.data!.status).toBe("resulted");
    expect(result.data!.result_value).toBe("95");
    const [, data] = mocks.updateLabOrder.mock.calls[0];
    expect(data.status).toBe("resulted");
    expect(data.resulted_at).toBeInstanceOf(Date);
  });

  it("allows non-result order fields to be updated on a locked order", async () => {
    mocks.listLabOrders.mockResolvedValue([row({ resulted_at: oldStamp() })]);
    mocks.updateLabOrder.mockImplementation(async (_id, data) =>
      row({ ...data, id: 2 })
    );

    const result = await patchLabOrder(mlt, 2, { notes: "Patient fasting" });

    expect(result.message).toBe("Lab order updated.");
    const [, data] = mocks.updateLabOrder.mock.calls[0];
    expect(data.notes).toBe("Patient fasting");
    expect(data).not.toHaveProperty("result_value");
  });
});

describe("destroyLabOrder same-day lock", () => {
  it("refuses to delete a confirmed result after its confirmation day", async () => {
    mocks.findLabOrderOwned.mockResolvedValue(row({ resulted_at: oldStamp() }));

    await expectConflict(destroyLabOrder(doctorUser, 2));

    expect(mocks.deleteLabOrder).not.toHaveBeenCalled();
  });

  it("still deletes an unconfirmed order", async () => {
    mocks.findLabOrderOwned.mockResolvedValue(
      row({ status: "ordered", resulted_at: null, result_value: "", result_notes: "" })
    );

    const result = await destroyLabOrder(doctorUser, 2);

    expect(result.message).toBe("Lab order deleted.");
    expect(mocks.deleteLabOrder).toHaveBeenCalledWith(2);
  });
});
