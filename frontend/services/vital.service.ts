/**
 * Vital service - vitals tracking (phase 2).
 *
 * Doctors record readings (blood pressure, pulse, temperature, glucose,
 * weight/height → derived BMI, SpO₂) for a patient, optionally tied to the
 * appointment they are sitting in. Patients read their own history; they can
 * never write it.
 */
import { forbidden, notFound, ValidationError } from "@/lib/errors";
import { vitalDto } from "@/lib/serializers";
import { broadcastPlatformDataUpdated, notify } from "@/lib/notify";
import { vitalsCreateSchema, vitalAppointmentPatchSchema } from "@/validators/clinical";
import { parse } from "@/validators/base";
import * as vitals from "@/repositories/vitals.repo";
import * as appointments from "@/repositories/appointments.repo";
import * as doctors from "@/repositories/doctors.repo";
import { getPatientProfile } from "@/repositories/users.repo";
import type { AuthUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { addVisitCharge, resolveVitalChargePrice } from "@/services/visit-billing.service";

/* ------------------------------- Pure helpers ------------------------------ */

/**
 * BMI = kg / m², rounded to one decimal. Returns null unless BOTH measurements
 * exist and the height is usable - a missing half never invents a number.
 */
export function computeBmi(
  weightKg: number | null | undefined,
  heightCm: number | null | undefined
): number | null {
  if (weightKg === null || weightKg === undefined) return null;
  if (heightCm === null || heightCm === undefined) return null;
  if (weightKg <= 0 || heightCm <= 0) return null;
  const metres = heightCm / 100;
  return Math.round((weightKg / (metres * metres)) * 10) / 10;
}

/**
 * DRF DateTimeField accepts "YYYY-MM-DD", "YYYY-MM-DDTHH:mm" and full ISO -
 * normalise all three into a real Date, or undefined when absent/blank.
 */
export function parseRecordedAt(value?: string | null): Date | undefined {
  if (value === undefined || value === null || value.trim() === "") return undefined;
  const raw = value.trim();
  const iso =
    raw.length === 10
      ? `${raw}T00:00:00`
      : raw.length === 16
        ? `${raw}:00`
        : raw;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/**
 * Whom a reading belongs to (pure POST gate, mirroring
 * resolvePrescriptionTarget): only a doctor may record vitals, and they must
 * name the patient the reading is for.
 */
export type VitalTarget =
  | { ok: true; role: "doctor"; patientId: number }
  | { ok: false; field: string; message: string };

export function resolveVitalTarget(
  role: string,
  input: { patient?: number | null }
): VitalTarget {
  if (role === "doctor" || role === "nurse") {
    if (input.patient === undefined || input.patient === null) {
      return { ok: false, field: "patient", message: "This field is required." };
    }
    return { ok: true, role: "doctor", patientId: Number(input.patient) };
  }
  return {
    ok: false,
    field: "non_field_errors",
    message: "Only doctors or nurses can record vitals.",
  };
}

/* --------------------------------- Reads ---------------------------------- */

const ownDoctor = (user: AuthUser) => doctors.findDoctorByUserId(user.id);

/** GET /api/vitals/ - readings for staff (doctor/nurse). */
export async function listVitals(user: AuthUser, patientFilter?: string, ipdAdmissionFilter?: string) {
  const ipdAdmissionId = ipdAdmissionFilter ? Number(ipdAdmissionFilter) : undefined;
  const ipdId = Number.isInteger(ipdAdmissionId) && (ipdAdmissionId as number) > 0 ? (ipdAdmissionId as number) : undefined;
  if (user.role === "doctor") {
    const doctor = await ownDoctor(user);
    if (!doctor) return { data: [] as unknown[], message: "Doctor profile not found." };
    // When viewing a specific patient/admission, show all vitals for that context (including nurse-recorded).
    if (patientFilter || ipdId) {
      const where: any = {};
      if (patientFilter) {
        const parsed = Number(patientFilter);
        where.patient_id = Number.isInteger(parsed) ? parsed : -1;
      }
      if (ipdId) where.ipd_admission_id = ipdId;
      const rows = await vitals.listVitals(where);
      return { data: rows.map(vitalDto), message: "" };
    }
    const where = vitals.vitalWhere("doctor", user.id, doctor.id, patientFilter, ipdId);
    const rows = await vitals.listVitals(where);
    return { data: rows.map(vitalDto), message: "" };
  }
  if (user.role === "nurse" || user.role === "admin" || user.role === "coordinator" || user.role === "reception") {
    const where = vitals.vitalWhere(user.role, user.id, null, patientFilter, ipdId);
    const rows = await vitals.listVitals(where);
    return { data: rows.map(vitalDto), message: "" };
  }
  throw forbidden();
}

/** GET /api/vitals/mine/ - the signed-in patient's own readings. */
export async function myVitals(user: AuthUser) {
  const where = vitals.vitalWhere("patient", user.id, null);
  const rows = await vitals.listVitals(where);
  return { data: rows.map(vitalDto), message: "" };
}

/** GET /api/vitals/{id}/ - the doctor who recorded it or the patient it is for. */
export async function retrieveVital(user: AuthUser, id: number) {
  const row = await loadReadable(user, id);
  if (!row) return { data: null, message: "Vital reading not found." };
  return { data: vitalDto(row), message: "" };
}

/** Readability rule shared by GET/DELETE: doctor owns it, patient is it. */
async function loadReadable(user: AuthUser, id: number) {
  if (user.role === "doctor") {
    const doctor = await ownDoctor(user);
    return doctor ? vitals.findVitalOwned(id, doctor.id) : null;
  }
  if (user.role === "patient") {
    const rows = await vitals.listVitals({ id, patient_id: user.id });
    return rows[0] ?? null;
  }
  return null;
}

/* -------------------------------- Writes ---------------------------------- */

/** POST /api/vitals/ - doctor/nurse records a reading (BMI derived here). */
export async function createVital(user: AuthUser, body: unknown) {
  const input = parse(vitalsCreateSchema, body);
  const target = resolveVitalTarget(user.role, input);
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

  const doctor = user.role === "doctor" ? await ownDoctor(user) : null;
  if (user.role === "doctor" && !doctor) throw notFound("Doctor profile not found.");

  let appointmentId: number | null = null;
  let resolvedDoctorId: number | null = doctor?.id ?? null;
  if (input.appointment !== undefined && input.appointment !== null) {
    const appointment = await appointments.findAppointmentById(input.appointment);
    if (!appointment || appointment.patient_id !== target.patientId) {
      throw new ValidationError({ appointment: [`Invalid pk "${input.appointment}" - object does not exist.`] });
    }
    if (user.role === "doctor" && appointment.doctor_id !== doctor!.id) {
      throw new ValidationError({ appointment: [`Invalid pk "${input.appointment}" - object does not exist.`] });
    }
    appointmentId = appointment.id;
    resolvedDoctorId = appointment.doctor_id;
  }

  let ipdAdmissionId: number | null = null;
  if (input.ipd_admission !== undefined && input.ipd_admission !== null) {
    const n = Number(input.ipd_admission);
    ipdAdmissionId = Number.isInteger(n) && n > 0 ? n : null;
  }
  if (!resolvedDoctorId && ipdAdmissionId) {
    const adm = await prisma.ipdAdmission.findUnique({ where: { id: ipdAdmissionId }, select: { referring_doctor_id: true, patient_id: true } });
    if (!adm || adm.patient_id !== target.patientId) throw new ValidationError({ ipd_admission: ["Invalid IPD admission for this patient."] });
    if (adm.referring_doctor_id) resolvedDoctorId = adm.referring_doctor_id;
    if (!resolvedDoctorId) {
      const lastTreatment = await prisma.medicalTreatment.findFirst({ where: { patient_id: target.patientId }, orderBy: { created_at: "desc" }, select: { doctor_id: true } });
      if (lastTreatment?.doctor_id) resolvedDoctorId = lastTreatment.doctor_id;
    }
  }
  if (!resolvedDoctorId && user.role === "nurse") {
    throw new ValidationError({ appointment: ["Nurse-recorded vitals need an appointment or an IPD admission with a referring doctor."] });
  }
  if (!resolvedDoctorId) throw notFound("Doctor profile not found.");

  const recordedAt = parseRecordedAt(input.recorded_at);
  const row = await vitals.createVital({
    doctor_id: resolvedDoctorId,
    patient_id: target.patientId,
    appointment_id: appointmentId,
    ipd_admission_id: ipdAdmissionId,
    ...(recordedAt ? { recorded_at: recordedAt } : {}),
    systolic_bp: input.systolic_bp ?? null,
    diastolic_bp: input.diastolic_bp ?? null,
    pulse_bpm: input.pulse_bpm ?? null,
    temperature_c: input.temperature_c ?? null,
    glucose_mg_dl: input.glucose_mg_dl ?? null,
    weight_kg: input.weight_kg ?? null,
    height_cm: input.height_cm ?? null,
    bmi: computeBmi(input.weight_kg, input.height_cm),
    spo2_percent: input.spo2_percent ?? null,
    notes: input.notes ?? "",
  });
  if (appointmentId || ipdAdmissionId) {
    try {
      await prisma.$transaction(async (tx) => {
        const price = await resolveVitalChargePrice(tx, row);
        await addVisitCharge(tx, { appointmentId, admissionId: ipdAdmissionId }, {
          source: `vital:${row.id}`,
          category: "vital",
          label: "Vital signs",
          ...(price !== null ? { price } : { tariff: "vital" }),
        });
      });
    } catch {
      // Vital was saved; the bill detail sync will backfill the charge if needed.
    }
  }
  broadcastPlatformDataUpdated("patient-history");
  try {
    const doctorUser = await prisma.doctor.findUnique({ where: { id: resolvedDoctorId }, select: { user_id: true } });
    const doctorUserId = doctorUser?.user_id ?? null;
    if (doctorUserId && doctorUserId !== user.id) {
      const abnormal: string[] = [];
      if (input.systolic_bp != null && (input.systolic_bp >= 180 || input.systolic_bp <= 90)) abnormal.push(`BP ${input.systolic_bp}/${input.diastolic_bp ?? "?"}`);
      if (input.diastolic_bp != null && (input.diastolic_bp >= 120 || input.diastolic_bp <= 60) && !abnormal.includes(`BP ${input.systolic_bp ?? "?"}/${input.diastolic_bp}`)) abnormal.push(`BP ${input.systolic_bp ?? "?"}/${input.diastolic_bp}`);
      if (input.pulse_bpm != null && (input.pulse_bpm >= 120 || input.pulse_bpm <= 50)) abnormal.push(`Pulse ${input.pulse_bpm}`);
      if (input.temperature_c != null && (Number(input.temperature_c) >= 39 || Number(input.temperature_c) <= 35)) abnormal.push(`Temp ${input.temperature_c}C`);
      if (input.spo2_percent != null && input.spo2_percent <= 92) abnormal.push(`SpO2 ${input.spo2_percent}%`);
      if (input.glucose_mg_dl != null && (Number(input.glucose_mg_dl) >= 300 || Number(input.glucose_mg_dl) <= 60)) abnormal.push(`Glucose ${input.glucose_mg_dl}`);
      const pName = [(patient as any).first_name, (patient as any).last_name].filter(Boolean).join(" ").trim() || `Patient #${target.patientId}`;
      const prefix = abnormal.length ? `Critical/abnormal vitals recorded for ${pName}: ${abnormal.join(", ")}.` : `Vitals recorded for ${pName}.`;
      await notify(doctorUserId, "system", prefix, appointmentId, abnormal.length ? "Abnormal vitals" : "Vitals recorded").catch(() => undefined);
    }
  } catch { /* notification failure must not block */ }
  return { data: vitalDto(row), message: "Vitals recorded." };
}

/** Attach a legacy reading to a visit explicitly selected by its doctor. */
export async function attachVitalToAppointment(user: AuthUser, id: number, body: unknown) {
  const doctor = await ownDoctor(user);
  if (!doctor) throw notFound("Doctor profile not found.");
  const row = await vitals.findVitalOwned(id, doctor.id);
  if (!row) throw notFound("Vital reading not found.");
  const { appointment: appointmentId } = parse(vitalAppointmentPatchSchema, body);
  const appointment = await appointments.findAppointmentById(appointmentId);
  if (!appointment || appointment.doctor_id !== doctor.id || appointment.patient_id !== row.patient_id) {
    throw new ValidationError({ appointment: ["Choose an appointment for this patient with you."] });
  }
  const updated = await vitals.updateVital(id, { appointment_id: appointment.id });
  broadcastPlatformDataUpdated("patient-history");
  return { data: vitalDto(updated), message: "Vital reading attached to appointment." };
}

/** DELETE /api/vitals/{id}/ - the doctor who took it (204). */
export async function destroyVital(user: AuthUser, id: number) {
  const doctor = await ownDoctor(user);
  const row = doctor ? await vitals.findVitalOwned(id, doctor.id) : null;
  if (!row) return { data: null, message: "Vital reading not found." };
  await vitals.deleteVital(id);
  broadcastPlatformDataUpdated("patient-history");
  return { data: null as null, message: "Vital reading deleted." };
}

export { vitalDto };
