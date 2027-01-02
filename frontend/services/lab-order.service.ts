/**
 * Lab order service - lab orders and results (phase 3).
 *
 * A doctor orders a test (with the reference range the lab uses), the lab
 * runs it, and the doctor records the result. Patients read their own orders
 * and results but can never place or change them.
 */
import { conflict, forbidden, notFound, ValidationError } from "@/lib/errors";
import { labOrderDto } from "@/lib/serializers";
import { labCalendarDay, isLabResultEditable } from "@/lib/lab-result-window";
import { broadcastPlatformDataUpdated, notify } from "@/lib/notify";
import { labOrderCreateSchema, labOrderPatchSchema } from "@/validators/clinical";
import { parse } from "@/validators/base";
import * as labs from "@/repositories/lab-orders.repo";
import * as appointments from "@/repositories/appointments.repo";
import * as doctors from "@/repositories/doctors.repo";
import { getPatientProfile } from "@/repositories/users.repo";
import type { AuthUser } from "@/lib/auth";
import type { LabOrderStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { addVisitCharge, cancelLabCharge, restoreLabCharge, labTariffCode, resolveVisitContext } from "./visit-billing.service";

/* ------------------------------- Pure helpers ------------------------------ */

/**
 * Whom an order belongs to (pure POST gate, mirroring
 * resolvePrescriptionTarget): only a doctor may order a test, and they must
 * name the patient it is for.
 */
export type LabOrderTarget =
  | { ok: true; role: "doctor"; patientId: number }
  | { ok: false; field: string; message: string };

export function resolveLabOrderTarget(
  role: string,
  input: { patient?: number | null }
): LabOrderTarget {
  if (role === "doctor") {
    if (input.patient === undefined || input.patient === null) {
      return { ok: false, field: "patient", message: "This field is required." };
    }
    return { ok: true, role: "doctor", patientId: Number(input.patient) };
  }
  return {
    ok: false,
    field: "non_field_errors",
    message: "Only doctors can order lab tests.",
  };
}

/**
 * When to keep/set/clear `resulted_at` for a status change (pure - the clock
 * is injected so tests do not depend on wall time):
 *
 *   → resulted   stamp it, unless it was already stamped by an earlier save
 *   → anything else  clear it: the result is no longer the current state
 */
export function stampResultedAt(
  status: LabOrderStatus | string,
  current: Date | null,
  now: Date
): Date | null {
  if (status === "resulted") return current ?? now;
  return null;
}

/**
 * A confirmed result is locked once its confirmation calendar day has passed
 * (lab calendar = Africa/Dar_es_Salaam, shared with the UI). Confirmed rows
 * whose confirmation timestamp is missing are locked too: absent proof that it
 * was confirmed today, it must not be changed.
 */
export function isConfirmedResultLocked(
  row: { status?: LabOrderStatus | string | null; resulted_at?: Date | null },
  now: Date
): boolean {
  const hasStamp = row.resulted_at !== null && row.resulted_at !== undefined;
  const confirmed = row.status === "resulted" || hasStamp;
  if (!confirmed) return false;
  if (!row.resulted_at) return true;
  return !isLabResultEditable(row.resulted_at, now);
}

/** Fields on a PATCH that change the result (value, notes) or its status. */
export function patchTouchesLabResult(input: {
  status?: unknown;
  result_value?: unknown;
  result_notes?: unknown;
  [key: string]: unknown;
}): boolean {
  return (
    input.status !== undefined ||
    input.result_value !== undefined ||
    input.result_notes !== undefined
  );
}

/** 409 message used for every write attempt against a locked confirmed result. */
export function lockedResultMessage(resultedAt?: Date | string | null): string {
  const confirmedDay = resultedAt ? labCalendarDay(resultedAt) : null;
  return confirmedDay
    ? `This lab result was confirmed on ${confirmedDay} and can no longer be changed. Lab results can only be amended on the day they are confirmed.`
    : "This lab result can no longer be changed. Lab results can only be amended on the day they are confirmed.";
}

/* --------------------------------- Reads ---------------------------------- */

const ownDoctor = (user: AuthUser) => doctors.findDoctorByUserId(user.id);

/** GET /api/lab-orders/ - orders this doctor placed (optionally one patient). */
export async function listLabOrders(user: AuthUser, patientFilter?: string, ipdAdmissionFilter?: string) {
  const ipdAdmissionId = ipdAdmissionFilter ? Number(ipdAdmissionFilter) : undefined;
  const ipdFilter = Number.isInteger(ipdAdmissionId) && (ipdAdmissionId as number) > 0 ? (ipdAdmissionId as number) : undefined;
  if (user.role === "lab_technician" || user.role === "admin" || user.role === "coordinator" || user.role === "nurse" || user.role === "reception") {
    const where: any = {};
    if (patientFilter) where.patient_id = Number(patientFilter);
    if (ipdFilter) where.ipd_admission_id = ipdFilter;
    const rows = await labs.listLabOrders(where as any);
    return { data: rows.map(labOrderDto), message: "" };
  }
  if (user.role !== "doctor") throw forbidden();
  const doctor = await ownDoctor(user);
  if (!doctor) return { data: [] as unknown[], message: "Doctor profile not found." };
  const where = labs.labOrderWhere("doctor", user.id, doctor.id, patientFilter) as any;
  if (ipdFilter) where.ipd_admission_id = ipdFilter;
  const rows = await labs.listLabOrders(where);
  return { data: rows.map(labOrderDto), message: "" };
}

/** GET /api/lab-orders/mine/ - the signed-in patient's own orders + results. */
export async function myLabOrders(user: AuthUser) {
  const where = labs.labOrderWhere("patient", user.id, null);
  const rows = await labs.listLabOrders(where);
  return { data: rows.map(labOrderDto), message: "" };
}

/** GET /api/lab-orders/{id}/ - the ordering doctor or the patient it is for. */
export async function retrieveLabOrder(user: AuthUser, id: number) {
  const row = await loadReadable(user, id);
  if (!row) return { data: null, message: "Lab order not found." };
  return { data: labOrderDto(row), message: "" };
}

/** Readability rule shared by GET: doctor owns it, patient is it, lab/nursing/reception staff can view all. */
async function loadReadable(user: AuthUser, id: number) {
  if (user.role === "doctor") {
    const doctor = await ownDoctor(user);
    return doctor ? labs.findLabOrderOwned(id, doctor.id) : null;
  }
  if (user.role === "patient") {
    const rows = await labs.listLabOrders({ id, patient_id: user.id });
    return rows[0] ?? null;
  }
  if (user.role === "lab_technician" || user.role === "admin" || user.role === "coordinator" || user.role === "nurse" || user.role === "reception") {
    const rows = await labs.listLabOrders({ id } as any);
    return rows[0] ?? null;
  }
  return null;
}

/* -------------------------------- Writes ---------------------------------- */

/** POST /api/lab-orders/ - doctor orders a test. */
export async function createLabOrder(user: AuthUser, body: unknown) {
  const doctor = await ownDoctor(user);
  if (!doctor) throw notFound("Doctor profile not found.");
  const input = parse(labOrderCreateSchema, body);
  const target = resolveLabOrderTarget(user.role, input);
  if (!target.ok) {
    if (target.field === "non_field_errors") throw forbidden(target.message);
    throw new ValidationError({ [target.field]: [target.message] });
  }

  const patient = await getPatientProfile(target.patientId).catch(() => null);
  if (!patient) {
    throw new ValidationError({
      patient: [`Invalid pk "${target.patientId}" - object does not exist.`],
    });
  }

  let appointmentId: number | null = null;
  if (input.appointment !== undefined && input.appointment !== null) {
    const appointment = await appointments.findAppointmentById(input.appointment);
    if (
      !appointment ||
      appointment.doctor_id !== doctor.id ||
      appointment.patient_id !== target.patientId
    ) {
      throw new ValidationError({
        appointment: [`Invalid pk "${input.appointment}" - object does not exist.`],
      });
    }
    appointmentId = appointment.id;
  }

  let ipdAdmissionId: number | null = null;
  if (input.ipd_admission !== undefined && input.ipd_admission !== null) {
    const n = Number(input.ipd_admission);
    ipdAdmissionId = Number.isInteger(n) && n > 0 ? n : null;
  }

  const row = await prisma.$transaction(async tx => {
  const context = await resolveVisitContext(tx, target.patientId, { appointmentId, admissionId: ipdAdmissionId });
  const created = await labs.createLabOrder({
    doctor_id: doctor.id,
    patient_id: target.patientId,
    // Keep the clinical appointment link (IPD appointments resolve billing
    // to the admission, but the order still belongs to that appointment).
    appointment_id: appointmentId ?? context.appointmentId ?? null,
    ipd_admission_id: context.admissionId ?? null,
    test_name: input.test_name,
    result_due_date: new Date(`${input.result_due_date}T00:00:00Z`),
    unit: input.unit ?? "",
    reference_min: input.reference_min ?? null,
    reference_max: input.reference_max ?? null,
    notes: input.notes ?? "",
  });
  await addVisitCharge(tx, context, { source: `lab_order:${created.id}`, category: "lab", label: input.test_name, tariff: labTariffCode(input.test_name) });
  return created;
  });
  broadcastPlatformDataUpdated("patient-history");
  try {
    const [patientUser, labTechs, nurses] = await Promise.all([
      prisma.user.findUnique({ where: { id: target.patientId }, select: { first_name: true, last_name: true } }),
      prisma.user.findMany({ where: { role: "lab_technician" }, select: { id: true } }),
      row.ipd_admission_id ? prisma.user.findMany({ where: { role: "nurse" }, select: { id: true } }) : Promise.resolve([] as { id: number }[]),
    ]);
    const pName = [patientUser?.first_name, patientUser?.last_name].filter(Boolean).join(" ").trim() || `Patient #${target.patientId}`;
    const msg = `Lab order placed for ${pName}: ${input.test_name}.`;
    const tasks: Promise<unknown>[] = [
      notify(target.patientId, "system", `A lab test was ordered for you: ${input.test_name}.`, row.appointment_id, "Lab order"),
    ];
    for (const lt of labTechs) tasks.push(notify(lt.id, "system", msg, row.appointment_id, "Lab order"));
    for (const n of nurses) tasks.push(notify(n.id, "system", msg, row.appointment_id, "Lab order"));
    await Promise.all(tasks.map((p) => Promise.resolve(p).catch(() => undefined)));
  } catch { /* notification failure must not block order creation */ }
  return { data: labOrderDto(row), message: "Lab order placed." };
}

/**
 * PATCH /api/lab-orders/{id}/ - ordering doctor only: move it through the
 * workflow (ordered → in_progress → resulted / cancelled) and record the
 * result when the lab reports back.
 */
export async function patchLabOrder(user: AuthUser, id: number, body: unknown) {
  const isLabStaff = user.role === "lab_technician" || user.role === "admin" || user.role === "coordinator" || user.role === "nurse";
  const doctor = await ownDoctor(user);
  let row: any = null;
  if (isLabStaff) {
    const rows = await labs.listLabOrders({ id } as any);
    row = rows[0] ?? null;
  } else {
    if (!doctor) return { data: null, message: "Lab order not found." };
    row = await labs.findLabOrderOwned(id, doctor.id);
  }
  if (!row) return { data: null, message: "Lab order not found." };

  const input = parse(labOrderPatchSchema, body);
  if (!isLabStaff && input.appointment !== undefined && input.appointment !== null) {
    const appointment = await appointments.findAppointmentById(input.appointment);
    if (!appointment || !doctor || appointment.doctor_id !== doctor.id || appointment.patient_id !== row.patient_id) {
      throw new ValidationError({ appointment: ["Choose an appointment for this patient with you."] });
    }
  }
  const status = (input.status ?? row.status) as LabOrderStatus;
  const now = new Date();
  // Confirmed results are amendable only on the day they were confirmed.
  // Checked before writing, independently of any UI, so an old result can
  // never be changed (or moved out of "resulted" to dodge the lock).
  if (patchTouchesLabResult(input) && isConfirmedResultLocked(row, now)) {
    throw conflict(lockedResultMessage(row.resulted_at));
  }
  const updated = await prisma.$transaction(async tx => {
  if (input.status === "cancelled") await cancelLabCharge(tx, id);
  if (row.status === "cancelled" && input.status && input.status !== "cancelled") await restoreLabCharge(tx, id, row.test_name);
  return labs.updateLabOrder(id, {
    ...(input.appointment !== undefined ? { appointment_id: input.appointment } : {}),
    ...(input.status !== undefined ? { status } : {}),
    ...(input.result_value !== undefined ? { result_value: input.result_value } : {}),
    ...(input.result_notes !== undefined ? { result_notes: input.result_notes } : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
    // Only a status change may set/clear the confirmation stamp. Otherwise a
    // legacy confirmed row with a missing stamp would be re-stamped "now" by an
    // unrelated field edit and wrongly unlock.
    ...(input.status !== undefined
      ? { resulted_at: stampResultedAt(status, row.resulted_at, now) }
      : {}),
  });
  });
  broadcastPlatformDataUpdated("patient-history");
  try {
    const newStatus = String((updated as any).status ?? status);
    const oldStatus = String(row.status || "");
    const statusChanged = oldStatus !== newStatus;
    const resultChanged = patchTouchesLabResult(input);
    if (statusChanged || resultChanged) {
      const ordDoctor = await prisma.doctor.findUnique({ where: { id: row.doctor_id }, select: { user_id: true } });
      const doctorUserId = ordDoctor?.user_id ?? null;
      const patientId = row.patient_id as number;
      const testName = row.test_name || "Lab test";
      const actorIsOrderingDoctor = doctorUserId != null && user.id === doctorUserId;
      const tasks: Promise<unknown>[] = [];
      if (newStatus === "resulted") {
        tasks.push(notify(patientId, "system", `Your lab result is ready: ${testName}.`, row.appointment_id ?? null, "Lab result ready"));
        if (doctorUserId && !actorIsOrderingDoctor) tasks.push(notify(doctorUserId, "system", `Lab result recorded for ${testName} (patient #${patientId}).`, row.appointment_id ?? null, "Lab result ready"));
      } else if (newStatus === "cancelled") {
        tasks.push(notify(patientId, "system", `Your lab order was cancelled: ${testName}.`, row.appointment_id ?? null, "Lab order cancelled"));
        if (doctorUserId && !actorIsOrderingDoctor) tasks.push(notify(doctorUserId, "system", `Lab order cancelled: ${testName} (patient #${patientId}).`, row.appointment_id ?? null, "Lab order cancelled"));
      } else if (newStatus === "in_progress") {
        tasks.push(notify(patientId, "system", `Your lab test is in progress: ${testName}.`, row.appointment_id ?? null, "Lab order update"));
        if (doctorUserId && !actorIsOrderingDoctor) tasks.push(notify(doctorUserId, "system", `Lab order in progress: ${testName} (patient #${patientId}).`, row.appointment_id ?? null, "Lab order update"));
      } else if (resultChanged) {
        tasks.push(notify(patientId, "system", `Your lab order was updated: ${testName}.`, row.appointment_id ?? null, "Lab order update"));
      }
      await Promise.all(tasks.map((p) => Promise.resolve(p).catch(() => undefined)));
    }
  } catch { /* notification failure must not block */ }
  return { data: labOrderDto(updated), message: "Lab order updated." };
}

/** DELETE /api/lab-orders/{id}/ - ordering doctor only (204). */
export async function destroyLabOrder(user: AuthUser, id: number) {
  const doctor = await ownDoctor(user);
  const row = doctor ? await labs.findLabOrderOwned(id, doctor.id) : null;
  if (!row) return { data: null, message: "Lab order not found." };
  // Removing a confirmed result after its confirmation day would erase data
  // that is already locked, so treat DELETE like any other result change.
  if (isConfirmedResultLocked(row, new Date())) {
    throw conflict(lockedResultMessage(row.resulted_at));
  }
  await prisma.$transaction(async tx => {
    await cancelLabCharge(tx, id);
    await tx.labOrder.delete({ where: { id } });
  });
  broadcastPlatformDataUpdated("patient-history");
  try {
    const ordDoctor = await prisma.doctor.findUnique({ where: { id: row.doctor_id }, select: { user_id: true } });
    const doctorUserId = ordDoctor?.user_id ?? null;
    const testName = row.test_name || "Lab test";
    const tasks: Promise<unknown>[] = [
      notify(row.patient_id as number, "system", `Your lab order was removed: ${testName}.`, row.appointment_id ?? null, "Lab order removed"),
    ];
    if (doctorUserId && doctorUserId !== user.id) {
      tasks.push(notify(doctorUserId, "system", `Lab order removed: ${testName} (patient #${row.patient_id}).`, row.appointment_id ?? null, "Lab order removed"));
    }
    await Promise.all(tasks.map((p) => Promise.resolve(p).catch(() => undefined)));
  } catch { /* notification failure must not block */ }
  return { data: null as null, message: "Lab order deleted." };
}

export { labOrderDto };
