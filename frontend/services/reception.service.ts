import { prisma } from "@/lib/db";
import { badRequest, notFound, ValidationError } from "@/lib/errors";
import { appointmentDto, userPayload } from "@/lib/serializers";
import { hashPassword } from "@/lib/password";
import { parse } from "@/validators/base";
import { adminUserCreateSchema } from "@/validators/more";
import * as users from "@/repositories/users.repo";
import { APPOINTMENT_INCLUDE } from "@/repositories/appointments.repo";
import { isSlotAvailable } from "@/services/schedule.service";
import { notify, broadcastAppointmentEvent, broadcastPlatformDataUpdated } from "@/lib/notify";
import type { AuthUser } from "@/lib/auth";
import { openAppointmentBill } from "./visit-billing.service";
import { configureVisitInsuranceTx } from "./insurance.service";
import type { Prisma } from "@prisma/client";

function todayUtc() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const y = Number(parts.find((p) => p.type === "year")?.value || "0");
  const m = Number(parts.find((p) => p.type === "month")?.value || "1");
  const d = Number(parts.find((p) => p.type === "day")?.value || "1");
  return new Date(Date.UTC(y, m - 1, d));
}

function activeAssignment(): Prisma.AppointmentWhereInput {
  return {
    deleted_at: null,
    status: { in: ["pending", "accepted", "in_progress"] },
    OR: [{ appointment_date: { gte: todayUtc() } }, { checked_in_at: { not: null } }],
  };
}

export async function listPatients(req: Request, search = "", unassigned = false, patientId?: number) {
  const q = search.trim();
  const rows = await prisma.user.findMany({
    where: {
      role: "patient",
      ...(patientId ? { id: patientId } : {}),
      ...(unassigned ? {
        patient_appointments: { none: activeAssignment() },
        ipd_admissions: { none: { status: "admitted" } },
      } : {}),
      ...(q ? { OR: [
        { username: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { first_name: { contains: q, mode: "insensitive" } },
        { last_name: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
      ] } : {}),
    },
    orderBy: { created_at: "desc" },
    take: 30,
  });
  return rows.map((u) => userPayload(u, req));
}

export async function createWalkInPatient(req: Request, actor: AuthUser, body: unknown) {
  const input = parse(adminUserCreateSchema, body);
  if (input.role !== "patient") throw new ValidationError({ role: ["Reception can only register patient accounts here."] });
  if (await users.usernameExistsIexact(input.username)) throw new ValidationError({ username: ["This username is already taken."] });
  if (await users.emailExistsIexact(input.email)) throw new ValidationError({ email: ["A user with this email already exists."] });
  const user = await users.createUser({
    username: input.username,
    email: input.email,
    password: hashPassword(input.password),
    phone: input.phone ?? "",
    first_name: input.first_name ?? "",
    last_name: input.last_name ?? "",
    role: "patient",
  });
  await prisma.auditEvent.create({ data: { action: "user.created", target: user.username, detail: "Reception registered walk-in patient", actor_id: actor.id } }).catch(() => {});
  broadcastPlatformDataUpdated("users");
  return userPayload(user, req);
}

export async function createWalkInAppointment(req: Request, actor: AuthUser, body: any) {
  const patientId = Number(body?.patient_id ?? body?.patient);
  const doctorId = Number(body?.doctor_id ?? body?.doctor);
  const tzToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const appointmentDate = String(body?.appointment_date || body?.date || "").slice(0,10) || tzToday;
  const now = new Date();
  const hh = String(now.getHours()).padStart(2,'0');
  const mm = String(now.getMinutes()).padStart(2,'0');
  const endD = new Date(now.getTime() + 15*60000);
  const startTime = String(body?.start_time || `${hh}:${mm}`);
  const endTime = String(body?.end_time || `${String(endD.getHours()).padStart(2,'0')}:${String(endD.getMinutes()).padStart(2,'0')}`);
  const reason = String(body?.reason || "").trim();
  const notes = String(body?.notes || "").trim();
  const paymentStatus = String(body?.payment_status || "unpaid").trim();

  if (!patientId || !doctorId || !appointmentDate) {
    throw badRequest("patient_id, doctor_id, appointment_date are required.");
  }
  const patient = await users.findUserById(patientId);
  if (!patient || patient.role !== "patient") throw notFound("Patient not found.");
  const doctor = await prisma.doctor.findUnique({ where: { id: doctorId }, include: { user: true } });
  if (!doctor) throw notFound("Doctor not found.");

  // Walk-ins: best-effort slot check (doctor may still accept walk-ins).
  try {
    const okSlot = await isSlotAvailable(doctorId, appointmentDate, startTime, endTime);
    if (!okSlot) {
      // allow walk-in even if no configured slot; keep record
    }
  } catch { /* ignore */ }

  const date = new Date(`${appointmentDate}T00:00:00.000Z`);
  const appt = await prisma.$transaction(async tx => {
  // Serialize walk-in assignments for the same patient.
  await tx.$queryRaw`SELECT id FROM accounts_user WHERE id = ${patientId} FOR UPDATE`;
  const [existing, admission] = await Promise.all([
    tx.appointment.findFirst({ where: { patient_id: patientId, ...activeAssignment() }, select: { id: true } }),
    tx.ipdAdmission.findFirst({ where: { patient_id: patientId, status: "admitted" }, select: { id: true } }),
  ]);
  if (existing || admission) throw badRequest("This patient already has an active visit or appointment.");
  const row = await tx.appointment.create({
    data: {
      patient_id: patientId,
      doctor_id: doctorId,
      appointment_date: date,
      start_time: startTime,
      end_time: endTime,
      reason,
      notes: [notes, paymentStatus ? `Payment: ${paymentStatus}` : ""].filter(Boolean).join(" | "),
      status: "accepted",
      appointment_type: "WALK_IN" as any,
      checked_in_at: new Date(),
    },
    include: APPOINTMENT_INCLUDE,
  });
  await openAppointmentBill(tx, row.id);
  // Optional payer / insurance snapshot captured during walk-in check-in.
  // When the receptionist does not pick a payer, a default active insurance
  // profile is auto-applied by ensureVisitAccount().
  const insuranceKeys = [
    "payer_type", "payerType", "insurance_profile_id", "insuranceProfileId", "profile_id",
    "insurance_auth_no", "auth_no", "insurance_copay_percent", "copay_percent", "insurance_notes", "coverage_note",
  ];
  if (insuranceKeys.some((k) => Object.prototype.hasOwnProperty.call(body ?? {}, k) && (body as any)[k] !== undefined && (body as any)[k] !== "")) {
    const account = await tx.visitAccount.findUnique({ where: { appointment_id: row.id } });
    if (account) await configureVisitInsuranceTx(tx, actor, account.id, body ?? {});
  }
  return row;
  });

  await notify(patientId, "system", `You were checked in for a walk-in visit with Dr. ${doctor.user.first_name} ${doctor.user.last_name}.`, null, "Walk-in check-in").catch(() => {});
  await notify(doctor.user_id, "system", `Walk-in patient checked in: ${patient.first_name} ${patient.last_name} (${startTime}-${endTime}).`, null, "Walk-in check-in").catch(() => {});
  broadcastAppointmentEvent(appt as any, "appointment.created", [doctor.user_id, patientId]);
  broadcastPlatformDataUpdated("appointments");
  return appointmentDto(appt as any);
}

export async function listQueue(req: Request) {
  const today = todayUtc();
  const rows = await prisma.appointment.findMany({
    where: { appointment_date: today, appointment_type: "WALK_IN" as any, status: { in: ["pending","accepted","in_progress"] as any } },
    include: APPOINTMENT_INCLUDE,
    orderBy: [{ checked_in_at: "asc" }, { start_time: "asc" }],
  });
  return rows.map((r, idx) => ({ queue_number: idx + 1, ...appointmentDto(r as any) }));
}
