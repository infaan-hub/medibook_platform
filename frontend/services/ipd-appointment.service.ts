/**
 * IPD appointment / emergency creation for an admitted patient.
 *
 * Reception opens these from the IPD admission page
 * (`/reception/ipd/:id` -> `/reception/ipd/:id/appointment/`):
 *
 *  - "appointment": an inpatient consultation appointment that is checked in
 *    immediately (`checked_in_at` is set at creation), so the assigned doctor
 *    can start the consultation right away.
 *  - "emergency": an emergency appointment assigned to a current (the
 *    admission's referring doctor) or quick (first available) doctor.
 *
 * Both rows are linked to the admission (`ipd_admission_id`) and bill to the
 * admission's visit account (the IPD kind) - never to a second OPD/WALK_IN
 * account for the same patient.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { badRequest, conflict, forbidden, notFound } from "@/lib/errors";
import type { AuthUser } from "@/lib/auth";
import { canManageIpd } from "./ipd.service";
import * as appointments from "../repositories/appointments.repo";
import { getEmergencyEligibility, EMERGENCY_CREATE_LOCK_NAMESPACE } from "./emergency.service";
import { openAppointmentBill } from "./visit-billing.service";
import { patientSnapshotForAppointment } from "@/lib/appointment-history";
import { notify, broadcastAppointmentEvent } from "@/lib/notify";
import { normalizeTime, secondsToTime, timeToSeconds, todayIso } from "@/lib/dates";

function assertCanManage(actor: AuthUser): void {
  if (!canManageIpd(actor)) throw forbidden("Only reception, coordinators and administrators can manage IPD appointments.");
}

/** Load an admission and require it to be active (admitted). */
async function loadActiveAdmission(admissionId: number) {
  if (!Number.isInteger(admissionId) || admissionId <= 0) throw badRequest("Invalid admission id.");
  const row = await prisma.ipdAdmission.findUnique({
    where: { id: admissionId },
    include: { patient: true, referring_doctor: { include: { user: true } } },
  });
  if (!row) throw notFound("Admission not found.");
  if (row.status !== "admitted") throw badRequest("Only admitted patients can have IPD appointments.");
  return row;
}

/**
 * Pick the doctor: an explicit selection wins; otherwise the admission's
 * referring (current) doctor is used; failing that, the first available
 * doctor (quick pick); failing that, any doctor with an active account.
 */
async function resolveIpdDoctor(admission: any, doctorId?: number | null) {
  if (doctorId !== null && doctorId !== undefined) {
    const id = Number(doctorId);
    if (!Number.isInteger(id) || id <= 0) throw badRequest("Select a valid doctor.");
    const doctor = await prisma.doctor.findUnique({ where: { id }, include: { user: true } });
    if (!doctor || !doctor.user || doctor.user.is_active === false) throw badRequest("The selected doctor was not found.");
    return doctor;
  }
  if (admission.referring_doctor_id) {
    const doctor = await prisma.doctor.findUnique({ where: { id: admission.referring_doctor_id }, include: { user: true } });
    if (!doctor || !doctor.user || doctor.user.is_active === false) throw badRequest("The admission's referring doctor is not available.");
    return doctor;
  }
  const available = await prisma.doctor.findFirst({
    where: { is_available: true, user: { is_active: true } },
    orderBy: { id: "asc" },
    include: { user: true },
  });
  if (available) return available;
  const any = await prisma.doctor.findFirst({
    where: { user: { is_active: true } },
    orderBy: { id: "asc" },
    include: { user: true },
  });
  if (!any) throw badRequest("No doctor is available to assign.");
  return any;
}

function nowTimeSeconds(): number {
  return Math.floor(Date.now() / 1000) % 86400;
}

function defaultStartTime(): string {
  return secondsToTime(nowTimeSeconds());
}

function addMinutesToTime(time: string, minutes: number): string {
  return secondsToTime(timeToSeconds(normalizeTime(time)) + minutes * 60);
}

function parseDateOr(value: unknown, fallback: string): string {
  if (value === null || value === undefined || String(value).trim() === "") return fallback;
  const text = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw badRequest("Enter a valid appointment date.");
  return text;
}

function parseTimeOr(value: unknown, fallback: string): string {
  if (value === null || value === undefined || String(value).trim() === "") return fallback;
  return normalizeTime(String(value));
}

/** The admission's patient is fixed; a mismatched payload is rejected. */
function assertPatientMatches(body: any, patientId: number): void {
  if (body?.patient_id !== undefined && Number(body.patient_id) !== patientId) {
    throw badRequest("This admission belongs to a different patient.");
  }
}

/** One active (linked) appointment per admission. */
async function assertNoAdmissionAppointment(db: any, admissionId: number): Promise<void> {
  const linked = await db.appointment.findFirst({
    where: { ipd_admission_id: admissionId, status: { in: ["pending", "accepted", "in_progress"] }, deleted_at: null },
    select: { id: true },
  });
  if (linked) throw conflict("This admission already has an active appointment.");
}

function doctorLabel(doctor: any): string {
  const user = doctor?.user;
  const name = `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim();
  return name ? `Dr. ${name}` : "a doctor";
}

function doctorUserId(doctor: any): number | null {
  const id = doctor?.user_id ?? doctor?.user?.id ?? null;
  return typeof id === "number" ? id : null;
}

function patientLabel(admission: any): string {
  const p = admission?.patient;
  const name = `${p?.first_name ?? ""} ${p?.last_name ?? ""}`.trim();
  return name || p?.username || `Patient #${admission?.patient_id}`;
}

function patientIdentity(admission: any) {
  return {
    first_name: admission?.patient?.first_name ?? undefined,
    last_name: admission?.patient?.last_name ?? undefined,
    email: admission?.patient?.email ?? undefined,
    phone: admission?.patient?.phone ?? undefined,
  };
}

/* ------------------------------- IPD appointment ------------------------------ */

/**
 * POST (staff only) - create an IPD appointment for the admission's patient
 * with immediate check-in. `checked_in_at` is set, so the assigned doctor can
 * start the consultation without a separate check-in step.
 */
export async function createIpdAppointment(actor: AuthUser, admissionId: number, body: any) {
  assertCanManage(actor);
  const admission = await loadActiveAdmission(admissionId);
  const patientId = admission.patient_id;
  assertPatientMatches(body, patientId);
  await assertNoAdmissionAppointment(prisma, admission.id);

  const doctorIdRaw = body?.doctor_id ?? body?.doctor;
  const doctor = await resolveIpdDoctor(
    admission,
    doctorIdRaw === undefined || doctorIdRaw === null || String(doctorIdRaw).trim() === "" ? null : Number(doctorIdRaw)
  );

  const date = parseDateOr(body?.appointment_date ?? body?.date, todayIso());
  if (date < todayIso()) throw badRequest("Appointments cannot be booked for a past date.");
  const start = parseTimeOr(body?.start_time, defaultStartTime());
  const end = parseTimeOr(body?.end_time, addMinutesToTime(start, 15));
  if (end <= start) throw badRequest("End time must be after start time.");

  const reason = String(body?.reason ?? "").trim() || "IPD appointment for admitted patient";
  const notes = String(body?.notes ?? "").trim();

  const row = await appointments.withDoctorDateLocks(
    [{ doctorId: doctor.id, date }],
    async (tx) => {
      // Re-check under the doctor/date lock: only one active appointment
      // per admission, and the doctor's slot must still be free.
      await assertNoAdmissionAppointment(tx, admission.id);
      if (await appointments.liveAppointmentOverlapExists(doctor.id, date, start, end)) {
        throw conflict("This time is no longer available. Please choose another time.");
      }
      const created = await appointments.createAppointment(
        {
          patient_id: patientId,
          doctor_id: doctor.id,
          hospital_id: null,
          appointment_date: date,
          start_time: start,
          end_time: end,
          reason,
          notes,
          status: "accepted",
          appointment_type: "NORMAL",
          ipd_admission_id: admission.id,
          checked_in_at: new Date(),
          patient_snapshot: await patientSnapshotForAppointment(patientId),
        },
        tx
      );
      // The check-in opened the visit bill. For an admission-linked
      // appointment the consultation charge lands on the admission's IPD
      // visit account (openAppointmentBill routes admission-linked
      // appointments to the admission account).
      await openAppointmentBill(tx, created.id);
      return created;
    }
  );

  await notify(patientId, "system", `You have been checked in for an IPD appointment with ${doctorLabel(doctor)}.`).catch(() => {});
  const doctorUid = doctorUserId(doctor);
  if (doctorUid) await notify(doctorUid, "system", `IPD appointment for ${patientLabel(admission)} was checked in.`, null, "IPD appointment").catch(() => {});
  broadcastAppointmentEvent(row, "appointment.created", [patientId, doctorUid]);
  return row;
}

/* ------------------------------- IPD emergency ------------------------------- */

/**
 * POST (staff only) - create an IPD emergency for the admission's patient,
 * assigned to a current (referring) or quick (first available) doctor.
 * The row starts `accepted` (like an auto-dispatched emergency) so the
 * assigned doctor can move it to `in_progress` immediately.
 */
export async function createIpdEmergency(actor: AuthUser, admissionId: number, body: any) {
  assertCanManage(actor);
  const admission = await loadActiveAdmission(admissionId);
  const patientId = admission.patient_id;
  assertPatientMatches(body, patientId);

  // Reuse the emergency eligibility rules: a patient may hold at most one
  // active emergency (pending/accepted/in_progress blocks new ones).
  const eligibility = await getEmergencyEligibility(patientId);
  if (!eligibility.canCreateEmergency) {
    throw conflict(eligibility.message || "This patient already has an active emergency.");
  }

  const doctorIdRaw = body?.doctor_id ?? body?.doctor;
  const doctor = await resolveIpdDoctor(
    admission,
    doctorIdRaw === undefined || doctorIdRaw === null || String(doctorIdRaw).trim() === "" ? null : Number(doctorIdRaw)
  );

  const reason = String(body?.emergency_reason ?? "").trim();
  if (!reason) throw badRequest("Select an emergency reason.");
  const date = parseDateOr(body?.appointment_date ?? body?.date, todayIso());
  if (date < todayIso()) throw badRequest("Appointments cannot be booked for a past date.");
  const start = parseTimeOr(body?.start_time, defaultStartTime());
  const end = parseTimeOr(body?.end_time, addMinutesToTime(start, 30));
  if (end <= start) throw badRequest("End time must be after start time.");

  // Fast slot check (the DB partial unique index still guards the race).
  if (await appointments.liveAppointmentOverlapExists(doctor.id, date, start, end)) {
    throw conflict("This time is no longer available. Please choose another time.");
  }

  const now = new Date();
  let row: any;
  try {
    row = await prisma.$transaction(async (tx) => {
      // One patient = one lock, exactly like emergency creation.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${EMERGENCY_CREATE_LOCK_NAMESPACE}::int, ${patientId}::int)`;
      // Authoritative eligibility re-check inside the transaction.
      const fresh = await getEmergencyEligibility(patientId, { db: tx, now });
      if (!fresh.canCreateEmergency) throw conflict(fresh.message || "This patient already has an active emergency.");
      await assertNoAdmissionAppointment(tx, admission.id);
      const created = await appointments.createEmergencyAppointment(
        {
          patient_id: patientId,
          doctor_id: doctor.id,
          hospital_id: null,
          appointment_date: date,
          start_time: start,
          end_time: end,
          reason: String(body?.reason ?? "").trim() || "IPD emergency",
          notes: String(body?.notes ?? "").trim(),
          appointment_type: "EMERGENCY",
          status: "accepted",
          emergency_reason: reason,
          emergency_description: String(body?.emergency_description ?? "").trim(),
          emergency_latitude: null,
          emergency_longitude: null,
          emergency_requested_at: now,
          emergency_accepted_at: now,
          ipd_admission_id: admission.id,
          patient_snapshot: await patientSnapshotForAppointment(patientId, patientIdentity(admission)),
        },
        tx
      );
      // The linked emergency also bills to the admission's visit account
      // (openAppointmentBill routes admission-linked appointments to the
      // admission account).
      await openAppointmentBill(tx, created.id);
      return created;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw conflict("This time is no longer available. Please choose another time.");
    }
    throw error;
  }

  const doctorUid = doctorUserId(doctor);
  if (doctorUid) await notify(doctorUid, "system", `Emergency assigned: ${patientLabel(admission)} (${date} ${start.slice(0, 5)}-${end.slice(0, 5)}).`, row.id).catch(() => {});
  await notify(patientId, "system", `Your emergency has been assigned to ${doctorLabel(doctor)}.`, row.id).catch(() => {});
  broadcastAppointmentEvent(row, "appointment.emergency_created", [patientId, doctorUid]);
  return row;
}
