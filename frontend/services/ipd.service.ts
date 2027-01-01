/**
 * Inpatient Department (IPD) admissions.
 *
 * Workflow: patient arrives -> reception/admission registers/admit -> ward/bed assigned
 * -> doctor treats -> nurse monitors -> lab/radiology -> discharge/transfer.
 *
 * Status: admitted | discharged.
 */
import { prisma } from "@/lib/db";
import { closeVisitBill } from "@/services/visit-billing.service";
import { ensureVisitAccount, syncBedCharges } from "./visit-billing.service";
import { normalizePayerType, summarizeBill } from "@/lib/visit-billing-math";
import { badRequest, notFound, conflict, forbidden, ValidationError } from "@/lib/errors";
import { notify, broadcastPlatformDataUpdated } from "@/lib/notify";
import type { AuthUser } from "@/lib/auth";
import { mediaUrl } from "@/lib/serialize";
import { hashPassword } from "@/lib/password";
import { parse } from "@/validators/base";
import { adminUserCreateSchema } from "@/validators/more";
import * as users from "@/repositories/users.repo";
import { userPayload } from "@/lib/serializers";

const STAFF_ROLES = ["reception", "nurse", "doctor", "coordinator", "admin", "pharmacist"];
const ADMIT_ROLES = ["reception", "coordinator", "admin"];

export const IPD_STATUSES = ["admitted", "discharged"] as const;
export type IpdStatus = (typeof IPD_STATUSES)[number];
export const ADMISSION_TYPES = ["emergency", "walk_in"] as const;

export function isIpdStaff(actor: AuthUser): boolean {
  return STAFF_ROLES.includes(actor.role);
}

export function canManageIpd(actor: AuthUser): boolean {
  return ADMIT_ROLES.includes(actor.role);
}

function assertStaff(actor: AuthUser): void {
  if (!isIpdStaff(actor)) throw forbidden("Only hospital staff can view IPD admissions.");
}

function assertManager(actor: AuthUser): void {
  if (!canManageIpd(actor)) throw forbidden("Only reception, coordinators and administrators can manage IPD admissions.");
}

/**
 * Clear an admission's bill for discharge.
 *
 * - Cash visits keep the legacy discharge auto-settle (unpriced charges are
 *   waived and any remaining cash balance is recorded as a cash receipt).
 * - Insurance / mixed visits are gated only on the patient's own share
 *   (`patientDueAmount` / copay): fully covered visits are cleared and closed
 *   without any cash payment, while any outstanding patient balance blocks
 *   discharge. Insurer claim settlement is tracked separately.
 */
async function settleAdmissionBillForDischarge(actor: AuthUser, admissionId: number) {
  const load = () =>
    prisma.visitAccount.findUnique({
      where: { admission_id: admissionId },
      include: { charges: true, payments: { include: { allocations: true } } },
    });

  let account = await load();
  if (!account) return null;
  const insured = normalizePayerType((account as any).payer_type) !== "cash";

  if (account.status !== "closed") {
    try {
      await closeVisitBill(actor, account.id);
    } catch (e: any) {
      const msg = String(e?.message || "");
      const low = msg.toLowerCase();
      const priceIssue = low.includes("price") || low.includes("unpriced");
      const moneyIssue =
        low.includes("balance") ||
        low.includes("settle") ||
        low.includes("allocate") ||
        low.includes("outstanding") ||
        low.includes("payment");
      if (!priceIssue && !moneyIssue) {
        throw badRequest(msg || "Settle and close the admission bill before discharge.");
      }

      // Auto-waive unpriced charges (price unknown -> waive as 0), as before.
      account = await load();
      const unpriced = ((account as any)?.charges || []).filter((c: any) => c.unit_price == null);
      if (unpriced.length > 0) {
        await prisma.visitCharge.updateMany({
          where: { id: { in: unpriced.map((c: any) => c.id) } },
          data: { unit_price: 0 },
        });
        account = await load();
      }

      // Legacy cash auto-settle: record a cash receipt for the remaining total.
      if (!insured && account) {
        const total = ((account as any).charges || []).reduce(
          (sum: number, c: any) => sum + Number(c.quantity || 0) * Number(c.unit_price ?? 0),
          0,
        );
        const paidSum = ((account as any).payments || []).reduce(
          (sum: number, p: any) => sum + Number(p.amount || 0),
          0,
        );
        const remaining = total - paidSum;
        if (remaining > 0) {
          const requestKey = `ipd-discharge-auto-${account.id}-${total}-${paidSum}`;
          const exists = await prisma.visitPayment
            .findUnique({ where: { request_key: requestKey } })
            .catch(() => null);
          if (!exists) {
            await prisma.visitPayment
              .create({
                data: {
                  account_id: account.id,
                  request_key: requestKey,
                  amount: remaining,
                  method: "cash",
                  received_by: actor.id,
                },
              })
              .catch(() => null);
          }
          account = await load();
        }
      }

      try {
        if (account) await closeVisitBill(actor, account.id);
      } catch (e2: any) {
        account = await load();
        const totals = account ? summarizeBill(account as any) : null;
        const m2 = String(e2?.message || "Settle and close the admission bill before discharge.");
        if (totals && totals.pending > 0) {
          throw badRequest("Settle all admission charges before discharge (some charges are not priced).");
        }
        if (totals && totals.balance > 0) {
          if (insured) {
            throw badRequest(
              `Collect the patient's remaining balance of TSh ${totals.balance.toLocaleString("en-US")} (copay / patient due) before discharge.`,
            );
          }
          throw badRequest("Settle all admission charges before discharge (payment is incomplete).");
        }
        throw badRequest(m2);
      }
    }
  }

  account = await load();
  if (!account) return null;
  const totals = summarizeBill(account as any);
  if (totals.pending > 0) {
    throw badRequest("Settle all admission charges before discharge (some charges are not priced).");
  }
  if (totals.balance > 0) {
    if (insured) {
      throw badRequest(
        `Collect the patient's remaining balance of TSh ${totals.balance.toLocaleString("en-US")} (copay / patient due) before discharge.`,
      );
    }
    throw badRequest("Settle all admission charges before discharge (payment is incomplete).");
  }
  return account;
}

function patientMrn(patientId: number): string {
  return `MRN-${String(patientId).padStart(6, "0")}`;
}

function formatAdmissionNumber(seq: number, date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `IPD-${y}${m}${d}-${String(seq).padStart(4, "0")}`;
}

async function nextAdmissionNumber(date: Date): Promise<string> {
  // Use count of admissions created same UTC day + 1; retry on unique conflict at create.
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1));
  const count = await prisma.ipdAdmission.count({ where: { created_at: { gte: start, lt: end } } });
  return formatAdmissionNumber(count + 1, date);
}

function normalizeAdmissionType(value: unknown): string {
  const v = String(value ?? "").trim().toLowerCase();
  if (v === "emergency") return "emergency";
  if (v === "walk_in" || v === "walk-in" || v === "walkin" || v === "direct") return "walk_in";
  throw badRequest("Admission type must be emergency or walk-in.");
}

function normalizeStatus(value: unknown): IpdStatus {
  const v = String(value ?? "").trim().toLowerCase();
  if (v === "admitted") return "admitted";
  if (v === "discharged" || v === "gone" || v === "left") return "discharged";
  throw badRequest("Status must be admitted or discharged.");
}

function optText(value: unknown, max = 200): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (!s) return null;
  return s.slice(0, max);
}

const includeFull = {
  patient: {
    select: {
      id: true,
      username: true,
      first_name: true,
      last_name: true,
      email: true,
      phone: true,
      profile_image_id: true,
      patient: { select: { date_of_birth: true, gender: true, blood_group: true, allergies: true } },
    },
  },
  referring_doctor: {
    include: { user: { select: { id: true, first_name: true, last_name: true, username: true, email: true, profile_image_id: true } } },
  },
} as const;

function serializeAdmission(row: any) {
  const first = row.patient?.first_name ?? "";
  const last = row.patient?.last_name ?? "";
  const patientName = `${first} ${last}`.trim() || row.patient?.username || `Patient #${row.patient_id}`;
  const doctorUser = row.referring_doctor?.user;
  const doctorBase = doctorUser ? (`${doctorUser.first_name ?? ""} ${doctorUser.last_name ?? ""}`.trim() || doctorUser.username || doctorUser.email || "") : "";
  const doctorName = doctorBase ? (/^dr\.?\s/i.test(doctorBase) ? doctorBase : `Dr. ${doctorBase}`) : null;
  return {
    id: row.id,
    admission_number: row.admission_number,
    patient_mrn: patientMrn(row.patient_id),
    patient_id: row.patient_id,
    patient_name: patientName,
    patient: row.patient
      ? {
          ...row.patient,
          profile_image_url: row.patient.profile_image_id ? mediaUrl(row.patient.profile_image_id) : null,
        }
      : null,
    admission_date: row.admission_date,
    admission_type: row.admission_type,
    referring_doctor_id: row.referring_doctor_id ?? null,
    referring_doctor_name: doctorName,
    referring_doctor: row.referring_doctor
      ? { id: row.referring_doctor.id, name: doctorName, user: doctorUser }
      : null,
    bed: row.bed ?? null,
    room: row.room ?? null,
    status: row.status,
    notes: row.notes ?? null,
    admitted_by_id: row.admitted_by_id ?? null,
    discharged_at: row.discharged_at ?? null,
    discharge_request_status: row.discharge_request_status ?? null,
    discharge_requested_at: row.discharge_requested_at ?? null,
    discharge_requested_by: row.discharge_requested_by ?? null,
    discharge_decided_at: row.discharge_decided_at ?? null,
    discharge_decided_by: row.discharge_decided_by ?? null,
    discharge_decision_note: row.discharge_decision_note ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function listAdmissions(actor: AuthUser, opts: { status?: string; patient_id?: number; q?: string } = {}) {
  assertStaff(actor);
  const where: any = {};
  if (opts.status) {
    const s = String(opts.status).trim().toLowerCase();
    if (s === "admitted" || s === "discharged") where.status = s;
  }
  if (opts.patient_id) where.patient_id = opts.patient_id;
  const q = (opts.q ?? "").trim();
  if (q) {
    where.OR = [
      { admission_number: { contains: q, mode: "insensitive" } },
      { bed: { contains: q, mode: "insensitive" } },
      { room: { contains: q, mode: "insensitive" } },
      { patient: { first_name: { contains: q, mode: "insensitive" } } },
      { patient: { last_name: { contains: q, mode: "insensitive" } } },
      { patient: { username: { contains: q, mode: "insensitive" } } },
      { patient: { phone: { contains: q, mode: "insensitive" } } },
    ];
  }
  const rows = await prisma.ipdAdmission.findMany({
    where,
    include: includeFull,
    orderBy: [{ status: "asc" }, { admission_date: "desc" }, { created_at: "desc" }],
    take: 200,
  });
  return rows.map(serializeAdmission);
}

export async function getAdmission(actor: AuthUser, id: number) {
  assertStaff(actor);
  const row = await prisma.ipdAdmission.findUnique({ where: { id }, include: includeFull });
  if (!row) throw notFound("Admission not found.");
  return serializeAdmission(row);
}

export async function listAdmissiblePatients(actor: AuthUser, search = "", patientId?: number) {
  assertManager(actor);
  const q = search.trim();
  // Patients (role=patient) who do NOT have an active admitted admission.
  const rows = await prisma.user.findMany({
    where: {
      role: "patient",
      ...(patientId ? { id: patientId } : {}),
      ipd_admissions: { none: { status: "admitted" } },
      ...(q
        ? {
            OR: [
              { username: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
              { first_name: { contains: q, mode: "insensitive" } },
              { last_name: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      username: true,
      first_name: true,
      last_name: true,
      email: true,
      phone: true,
      profile_image_id: true,
      patient: { select: { date_of_birth: true, gender: true, blood_group: true } },
    },
    orderBy: { created_at: "desc" },
    take: 50,
  });
  return rows.map((u) => ({
    id: u.id,
    mrn: patientMrn(u.id),
    username: u.username,
    first_name: u.first_name,
    last_name: u.last_name,
    email: u.email,
    phone: u.phone,
    gender: u.patient?.gender || "",
    date_of_birth: u.patient?.date_of_birth ?? null,
    blood_group: u.patient?.blood_group ?? "",
    name: `${u.first_name ?? ""} ${u.last_name ?? ""}`.trim() || u.username,
  }));
}

async function ensurePatientUser(patientId: number) {
  const user = await prisma.user.findUnique({ where: { id: patientId }, select: { id: true, role: true } });
  if (!user || user.role !== "patient") throw notFound("Patient not found.");
  return user;
}

async function ensureDoctor(doctorId: number | null) {
  if (doctorId === null) return null;
  const doctor = await prisma.doctor.findUnique({ where: { id: doctorId }, select: { id: true } });
  if (!doctor) throw badRequest("Selected referring doctor was not found.");
  return doctor;
}

function parseAdmissionDate(value: unknown): Date {
  if (value === null || value === undefined || String(value).trim() === "") {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  }
  const text = String(value).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (!match) throw badRequest("Enter a valid admission date.");
  const iso = `${match[1]}-${match[2]}-${match[3]}`;
  const date = new Date(`${iso}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) {
    throw badRequest("Enter a valid admission date.");
  }
  return date;
}

async function cancelActiveAppointmentsForAdmittedPatient(tx: any, patientId: number) {
  await tx.appointment.updateMany({
    where: { patient_id: patientId, status: { in: ["pending", "accepted", "in_progress"] as any } },
    data: { status: "cancelled" as any },
  });
}

export async function requestEmergencyAdmission(actor: AuthUser, body: any) {
  const role = String(actor.role || "");
  if (!["doctor", "admin"].includes(role)) throw forbidden("Only doctors can request emergency admission.");
  const patientId = Number(body?.patient_id ?? body?.patient);
  if (!Number.isInteger(patientId) || patientId <= 0) throw badRequest("Select a patient to admit.");
  await ensurePatientUser(patientId);

  const existing = await prisma.ipdAdmission.findFirst({ where: { patient_id: patientId, status: "admitted" }, select: { id: true, admission_number: true } });
  if (existing) throw conflict(`This patient is already admitted (${existing.admission_number}).`);

  const admissionDate = parseAdmissionDate(body?.admission_date);
  const bed = optText(body?.bed, 60);
  const room = optText(body?.room, 60);
  const notes = optText(body?.notes, 2000) || "Emergency admission requested by doctor.";
  const referringDoctorId = role === "doctor" ? (await prisma.doctor.findUnique({ where: { user_id: actor.id }, select: { id: true } }))?.id ?? null : null;

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const admissionNumber = await nextAdmissionNumber(admissionDate);
    try {
      const row = await prisma.$transaction(async tx => {
        const created = await tx.ipdAdmission.create({
          data: {
            admission_number: admissionNumber,
            patient_id: patientId,
            admission_date: admissionDate,
            admission_type: "emergency",
            referring_doctor_id: referringDoctorId,
            bed,
            room,
            status: "admitted",
            notes,
            admitted_by_id: actor.id,
            discharged_at: null,
          },
          include: includeFull,
        });
        await ensureVisitAccount(tx, { admissionId: created.id });
        await cancelActiveAppointmentsForAdmittedPatient(tx, created.patient_id);
        return created;
      });
      await notify(patientId, "system", `Emergency admission requested/created (${row.admission_number}).`, null, "IPD admission").catch(() => {});
      const pName = [row.patient?.first_name, row.patient?.last_name].filter(Boolean).join(" ") || row.patient?.username || `Patient #${patientId}`;
      const receptionUsers = await prisma.user.findMany({ where: { role: "reception" }, select: { id: true } });
      await Promise.all(receptionUsers.map((u) => notify(u.id, "ipd", `Emergency admission: ${pName} (${row.admission_number}). Assign a doctor.`, row.id))).catch(() => {});
      broadcastPlatformDataUpdated("ipd");
      return row;
    } catch (err: any) {
      lastErr = err;
      if (err?.code === "P2002" && attempt < 2) continue;
      throw err;
    }
  }
  throw lastErr ?? conflict("Could not create admission number. Please try again.");
}

export async function createAdmission(actor: AuthUser, body: any) {
  assertManager(actor);
  const patientId = Number(body?.patient_id ?? body?.patient);
  if (!Number.isInteger(patientId) || patientId <= 0) throw badRequest("Select a patient to admit.");
  await ensurePatientUser(patientId);

  const existing = await prisma.ipdAdmission.findFirst({ where: { patient_id: patientId, status: "admitted" }, select: { id: true, admission_number: true } });
  if (existing) throw conflict(`This patient is already admitted (${existing.admission_number}).`);

  const admissionType = normalizeAdmissionType(body?.admission_type ?? "walk_in");
  const status = normalizeStatus(body?.status ?? "admitted");
  const referringDoctorIdRaw = body?.referring_doctor_id ?? body?.doctor_id ?? body?.referring_doctor;
  const referringDoctorId = referringDoctorIdRaw === null || referringDoctorIdRaw === undefined || String(referringDoctorIdRaw).trim() === ""
    ? null
    : Number(referringDoctorIdRaw);
  if (referringDoctorId !== null && (!Number.isInteger(referringDoctorId) || referringDoctorId <= 0)) {
    throw badRequest("Select a valid referring doctor.");
  }
  await ensureDoctor(referringDoctorId);
  const admissionDate = parseAdmissionDate(body?.admission_date);
  const bed = optText(body?.bed, 60);
  const room = optText(body?.room, 60);
  const notes = optText(body?.notes, 2000);

  // Generate a unique admission number; retry once on collision.
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const admissionNumber = await nextAdmissionNumber(new Date());
    try {
      const row = await prisma.$transaction(async tx => {
      const created = await tx.ipdAdmission.create({
        data: {
          admission_number: admissionNumber,
          patient_id: patientId,
          admission_date: admissionDate,
          admission_type: admissionType,
          referring_doctor_id: referringDoctorId,
          bed,
          room,
          status,
          notes,
          admitted_by_id: actor.id,
          discharged_at: status === "discharged" ? new Date() : null,
        },
        include: includeFull,
      });
      if (created.status === "admitted") {
        await ensureVisitAccount(tx, { admissionId: created.id });
        await cancelActiveAppointmentsForAdmittedPatient(tx, created.patient_id);
      }
      return created;
      });
      await notify(patientId, "system", `You have been admitted to IPD (${row.admission_number}).`, null, "IPD admission").catch(() => {});
      broadcastPlatformDataUpdated("ipd");
      return serializeAdmission(row);
    } catch (e: any) {
      lastErr = e;
      // P2002 unique collision on admission_number - retry
      if (e?.code === "P2002") continue;
      throw e;
    }
  }
  throw lastErr ?? badRequest("Could not generate admission number. Please try again.");
}

export async function registerAndAdmitPatient(req: Request, actor: AuthUser, body: any) {
  assertManager(actor);
  // Register the patient account (reuse admin user create schema like reception does).
  const regSource = body?.patient && typeof body.patient === "object" ? { ...body.patient, role: "patient" } : { ...body, role: "patient" };
  const input = parse(adminUserCreateSchema, regSource);
  if (input.role !== "patient") throw new ValidationError({ role: ["Only patient accounts can be admitted here."] });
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
  // ensure patient profile row exists (matches reception/register behavior)
  await prisma.patient.upsert({
    where: { user_id: user.id },
    create: { user_id: user.id, reminder_preferences: {} },
    update: {},
  } as any).catch(() => {});

  await prisma.auditEvent.create({ data: { action: "user.created", target: user.username, detail: "Reception registered IPD patient", actor_id: actor.id } }).catch(() => {});
  broadcastPlatformDataUpdated("users");

  const admission = await createAdmission(actor, { ...body, patient_id: user.id });
  return { patient: userPayload(user, req), admission };
}

export async function updateAdmission(actor: AuthUser, id: number, body: any) {
  assertManager(actor);
  const existing = await prisma.ipdAdmission.findUnique({ where: { id }, include: includeFull });
  if (!existing) throw notFound("Admission not found.");

  const data: any = {};
  if (body?.admission_type !== undefined) data.admission_type = normalizeAdmissionType(body.admission_type);
  if (body?.status !== undefined) {
    data.status = normalizeStatus(body.status);
    data.discharged_at = data.status === "discharged" ? (existing.discharged_at ?? new Date()) : null;
  }
  if (body?.referring_doctor_id !== undefined || body?.doctor_id !== undefined || body?.referring_doctor !== undefined) {
    const raw = body?.referring_doctor_id ?? body?.doctor_id ?? body?.referring_doctor;
    const referringDoctorId = raw === null || raw === "" ? null : Number(raw);
    if (referringDoctorId !== null && (!Number.isInteger(referringDoctorId) || referringDoctorId <= 0)) throw badRequest("Select a valid referring doctor.");
    await ensureDoctor(referringDoctorId);
    data.referring_doctor_id = referringDoctorId;
  }
  if (body?.bed !== undefined) data.bed = optText(body.bed, 60);
  if (body?.room !== undefined) data.room = optText(body.room, 60);
  if (body?.notes !== undefined) data.notes = optText(body.notes, 2000);
  if (body?.admission_date !== undefined) data.admission_date = parseAdmissionDate(body.admission_date);

  if (Object.keys(data).length === 0) return serializeAdmission(existing);

  // prevent a second active admission for same patient
  if (data.status === "admitted") {
    const other = await prisma.ipdAdmission.findFirst({ where: { patient_id: existing.patient_id, status: "admitted", id: { not: id } }, select: { id: true } });
    if (other) throw conflict("This patient already has an active admission.");
  }
  // Discharge checks this admission's financial account only.
  if (data.status === "discharged") {
    const account = await prisma.visitAccount.findUnique({
      where: { admission_id: id },
      select: { id: true },
    });
    if (account) {
      await settleAdmissionBillForDischarge(actor, id);
    } else {
      const [unpaid, pendingLab] = await Promise.all([
        prisma.pharmacyBill.findMany({ where: { dispense: { admission_id: id }, status: { not: "paid" } }, select: { id: true } }),
        prisma.labOrder.findMany({ where: { ipd_admission_id: id, status: { in: ["ordered", "in_progress"] } }, select: { id: true } }),
      ]);
      if (unpaid.length > 0) throw badRequest("Pay all pharmacy bills before discharge.");
      if (pendingLab.length > 0) throw badRequest("Complete pending lab orders before discharge.");
    }
  }
  const row = await prisma.$transaction(async tx => {
    const updated = await tx.ipdAdmission.update({ where: { id }, data, include: includeFull });
    if (data.status === "admitted") {
      await ensureVisitAccount(tx, { admissionId: id });
      await cancelActiveAppointmentsForAdmittedPatient(tx, updated.patient_id);
    }
    return updated;
  });
  broadcastPlatformDataUpdated("ipd");
  return serializeAdmission(row);
}

export async function dischargeAdmission(actor: AuthUser, id: number) {
  return updateAdmission(actor, id, { status: "discharged" });
}

export async function requestDischarge(actor: AuthUser, id: number, note?: unknown) {
  assertStaff(actor);
  const existing = await prisma.ipdAdmission.findUnique({ where: { id }, include: includeFull });
  if (!existing) throw notFound("Admission not found.");
  if (existing.status !== "admitted") throw badRequest("Only admitted patients can be requested for discharge.");
  if (["pending", "pending_doctor", "pending_reception"].includes(String(existing.discharge_request_status))) throw conflict("A discharge request is already in progress for this patient.");
  // Nurse requests go to doctor first; doctor requests go to reception.
  const nextStatus = actor.role === "nurse" ? "pending_doctor" : "pending_reception";
  const row = await prisma.ipdAdmission.update({
    where: { id },
    data: {
      discharge_request_status: nextStatus,
      discharge_requested_at: new Date(),
      discharge_requested_by: actor.id,
      discharge_decided_at: null,
      discharge_decided_by: null,
      discharge_decision_note: optText(note, 500),
    },
    include: includeFull,
  });
  if (nextStatus === "pending_doctor") {
    // notify referring doctor if available
    if (row.referring_doctor?.user?.id) await notify(row.referring_doctor.user.id, "system", `Nurse requested discharge for ${(row as any).admission_number || "an IPD patient"}. Please review.`, null, "IPD discharge request").catch(() => {});
  }
  await notify(row.patient_id, "system", "A discharge request has been submitted for your IPD admission.", null, "IPD discharge request").catch(() => {});
  broadcastPlatformDataUpdated("ipd");
  return serializeAdmission(row);
}

export async function doctorApproveDischargeRequest(actor: AuthUser, id: number, note?: unknown) {
  if (actor.role !== "doctor" && actor.role !== "admin") throw forbidden("Only doctors can approve nurse discharge requests.");
  const existing = await prisma.ipdAdmission.findUnique({ where: { id }, include: includeFull });
  if (!existing) throw notFound("Admission not found.");
  if (existing.status !== "admitted") throw badRequest("This admission is not active.");
  if (existing.discharge_request_status !== "pending_doctor") throw badRequest("There is no nurse discharge request waiting for doctor approval.");
  const row = await prisma.ipdAdmission.update({
    where: { id },
    data: { discharge_request_status: "pending_reception", discharge_decided_at: new Date(), discharge_decided_by: actor.id, discharge_decision_note: optText(note, 500) },
    include: includeFull,
  });
  broadcastPlatformDataUpdated("ipd");
  return serializeAdmission(row);
}

export async function doctorRejectDischargeRequest(actor: AuthUser, id: number, note?: unknown) {
  if (actor.role !== "doctor" && actor.role !== "admin") throw forbidden("Only doctors can reject nurse discharge requests.");
  const existing = await prisma.ipdAdmission.findUnique({ where: { id }, include: includeFull });
  if (!existing) throw notFound("Admission not found.");
  if (existing.status !== "admitted") throw badRequest("This admission is not active.");
  if (existing.discharge_request_status !== "pending_doctor") throw badRequest("There is no nurse discharge request waiting for doctor approval.");
  const row = await prisma.ipdAdmission.update({
    where: { id },
    data: { discharge_request_status: "rejected_by_doctor", discharge_decided_at: new Date(), discharge_decided_by: actor.id, discharge_decision_note: optText(note, 500) },
    include: includeFull,
  });
  broadcastPlatformDataUpdated("ipd");
  return serializeAdmission(row);
}

export async function approveDischargeRequest(actor: AuthUser, id: number, note?: unknown) {
  assertManager(actor);
  const existing = await prisma.ipdAdmission.findUnique({ where: { id }, include: includeFull });
  if (!existing) throw notFound("Admission not found.");
  if (existing.status !== "admitted") throw badRequest("This admission is not active.");
  if (!["pending", "pending_reception"].includes(String(existing.discharge_request_status))) throw badRequest("There is no discharge request waiting for reception approval.");
  // Discharge never bypasses the bill gate: fully insured visits clear once
  // patient due is 0, insured visits with copay due or unpaid cash visits block.
  await settleAdmissionBillForDischarge(actor, id);
  const row = await prisma.ipdAdmission.update({
    where: { id },
    data: {
      status: "discharged",
      discharged_at: existing.discharged_at ?? new Date(),
      discharge_request_status: "approved",
      discharge_decided_at: new Date(),
      discharge_decided_by: actor.id,
      discharge_decision_note: optText(note, 500),
    },
    include: includeFull,
  });
  await notify(row.patient_id, "system", "Your IPD discharge request has been approved. You have been discharged.", null, "IPD discharge approved").catch(() => {});
  broadcastPlatformDataUpdated("ipd");
  return serializeAdmission(row);
}

export async function rejectDischargeRequest(actor: AuthUser, id: number, note?: unknown) {
  assertManager(actor);
  const existing = await prisma.ipdAdmission.findUnique({ where: { id }, include: includeFull });
  if (!existing) throw notFound("Admission not found.");
  if (existing.status !== "admitted") throw badRequest("This admission is not active.");
  if (!["pending", "pending_reception"].includes(String(existing.discharge_request_status))) throw badRequest("There is no discharge request waiting for reception approval.");
  const row = await prisma.ipdAdmission.update({
    where: { id },
    data: { discharge_request_status: "rejected_by_reception", discharge_decided_at: new Date(), discharge_decided_by: actor.id, discharge_decision_note: optText(note, 500) },
    include: includeFull,
  });
  await notify(row.patient_id, "system", "Your IPD discharge request was rejected. You remain admitted.", null, "IPD discharge rejected").catch(() => {});
  broadcastPlatformDataUpdated("ipd");
  return serializeAdmission(row);
}

export async function listDischargeRequests(actor: AuthUser) {
  assertManager(actor);
  const rows = await prisma.ipdAdmission.findMany({
    where: { discharge_request_status: { in: ["pending", "pending_doctor", "pending_reception", "rejected", "rejected_by_doctor", "rejected_by_reception", "approved"] } },
    include: includeFull,
    orderBy: [{ updated_at: "desc" }],
    take: 200,
  });
  return rows.map(serializeAdmission);
}

export async function listNursingNotes(actor: AuthUser, admissionId?: number) {
  assertStaff(actor);
  if (admissionId) {
    const admission = await prisma.ipdAdmission.findUnique({ where: { id: admissionId }, select: { id: true } });
    if (!admission) throw notFound("Admission not found.");
  }
  const rows = await prisma.ipdNursingNote.findMany({
    where: admissionId ? { admission_id: admissionId } : {},
    include: { author: { select: { id: true, first_name: true, last_name: true, username: true, role: true } }, admission: { select: { id: true, admission_number: true, patient: { select: { first_name: true, last_name: true, username: true } } } } },
    orderBy: { created_at: "desc" },
    take: 200,
  });
  return rows.map((r: any) => ({
    id: r.id, admission_id: r.admission_id, admission_number: r.admission?.admission_number ?? null,
    patient_name: `${r.admission?.patient?.first_name ?? ""} ${r.admission?.patient?.last_name ?? ""}`.trim() || r.admission?.patient?.username || null,
    patient_id: r.patient_id, author_id: r.author_id,
    author_name: `${r.author?.first_name ?? ""} ${r.author?.last_name ?? ""}`.trim() || r.author?.username || "Staff",
    author_role: r.author?.role ?? null, note_type: r.note_type, content: r.content, created_at: r.created_at,
  }));
}

export async function createNursingNote(actor: AuthUser, admissionId: number, body: any) {
  assertStaff(actor);
  if (!["nurse","doctor","admin","coordinator"].includes(actor.role)) throw forbidden("Only clinical staff can add nursing notes.");
  const admission = await prisma.ipdAdmission.findUnique({ where: { id: admissionId }, select: { id: true, patient_id: true, status: true } });
  if (!admission) throw notFound("Admission not found.");
  const content = String(body?.content ?? "").trim();
  if (!content) throw badRequest("Note content is required.");
  const noteType = String(body?.note_type ?? "progress").trim().toLowerCase() || "progress";
  const row = await prisma.ipdNursingNote.create({
    data: { admission_id: admissionId, patient_id: admission.patient_id, author_id: actor.id, note_type: noteType.slice(0, 40), content },
    include: { author: { select: { id: true, first_name: true, last_name: true, username: true, role: true } } },
  });
  broadcastPlatformDataUpdated("ipd");
  return {
    id: row.id, admission_id: row.admission_id, patient_id: row.patient_id, author_id: row.author_id,
    author_name: `${row.author?.first_name ?? ""} ${row.author?.last_name ?? ""}`.trim() || row.author?.username || "Staff",
    author_role: row.author?.role ?? null, note_type: row.note_type, content: row.content, created_at: row.created_at,
  };
}


export async function listMarEntries(actor: AuthUser, admissionId: number) {
  assertStaff(actor);
  const rows = await prisma.ipdMedicationAdmin.findMany({ where: { admission_id: admissionId }, orderBy: [{ scheduled_time: "asc" }, { created_at: "desc" }] });
  return rows;
}
export async function createMarEntry(actor: AuthUser, body: any) {
  assertStaff(actor);
  const admissionId = Number(body?.admission_id);
  const adm = await prisma.ipdAdmission.findUnique({ where: { id: admissionId }, select: { id: true, patient_id: true, status: true } });
  if (!adm) throw notFound("Admission not found.");
  const medication = String(body?.medication_name ?? "").trim();
  if (!medication) throw badRequest("Medication name is required.");
  const scheduled = body?.scheduled_time ? new Date(body.scheduled_time) : null;
  return prisma.ipdMedicationAdmin.create({ data: {
    admission_id: adm.id, patient_id: adm.patient_id, medication_name: medication.slice(0,200),
    dose: optText(body?.dose,100), route: optText(body?.route,60), frequency: optText(body?.frequency,100),
    scheduled_time: scheduled && !Number.isNaN(scheduled.getTime()) ? scheduled : null,
    status: "due", notes: optText(body?.notes,1000), created_by: actor.id,
  } });
}
export async function updateMarStatus(actor: AuthUser, id: number, body: any) {
  assertStaff(actor);
  const row = await prisma.ipdMedicationAdmin.findUnique({ where: { id } });
  if (!row) throw notFound("MAR entry not found.");
  const status = String(body?.status ?? "").trim().toLowerCase();
  if (!["due","given","missed","held"].includes(status)) throw badRequest("Invalid MAR status.");
  return prisma.ipdMedicationAdmin.update({ where: { id }, data: { status, administered_by: actor.id, administered_at: status === "given" ? new Date() : (status === "due" ? null : new Date()), notes: body?.notes !== undefined ? optText(body?.notes,1000) : row.notes } });
}

export async function listNurseTasks(actor: AuthUser, admissionId?: number) {
  assertStaff(actor);
  const where: any = {};
  if (admissionId) where.admission_id = admissionId;
  if (actor.role === "nurse" && !admissionId) {
    // show pending/all recent
  }
  const rows = await prisma.ipdNurseTask.findMany({ where, orderBy: [{ status: "asc" }, { due_at: "asc" }, { created_at: "desc" }], take: 200 });
  return rows;
}
export async function createNurseTask(actor: AuthUser, body: any) {
  assertStaff(actor);
  const title = String(body?.title ?? "").trim();
  if (!title) throw badRequest("Task title is required.");
  const admissionId = body?.admission_id ? Number(body.admission_id) : null;
  let patientId: number | null = body?.patient_id ? Number(body.patient_id) : null;
  if (admissionId) {
    const adm = await prisma.ipdAdmission.findUnique({ where: { id: admissionId }, select: { patient_id: true } });
    if (!adm) throw notFound("Admission not found.");
    patientId = adm.patient_id;
  }
  const dueAt = body?.due_at ? new Date(body.due_at) : null;
  return prisma.ipdNurseTask.create({ data: { admission_id: admissionId, patient_id: patientId, title: title.slice(0,200), task_type: String(body?.task_type ?? "general").slice(0,40), due_at: dueAt && !Number.isNaN(dueAt.getTime()) ? dueAt : null, status: "pending", notes: optText(body?.notes,1000), created_by: actor.id } });
}
export async function updateNurseTask(actor: AuthUser, id: number, body: any) {
  assertStaff(actor);
  const row = await prisma.ipdNurseTask.findUnique({ where: { id } });
  if (!row) throw notFound("Task not found.");
  const status = String(body?.status ?? row.status).trim().toLowerCase();
  if (!["pending","done","cancelled"].includes(status)) throw badRequest("Invalid task status.");
  return prisma.ipdNurseTask.update({ where: { id }, data: { status, notes: body?.notes !== undefined ? optText(body?.notes,1000) : row.notes, completed_by: status === "done" ? actor.id : null, completed_at: status === "done" ? new Date() : null } });
}

export async function listAssessments(actor: AuthUser, admissionId: number) {
  assertStaff(actor);
  const rows: any[] = await prisma.ipdAssessment.findMany({ where: { admission_id: admissionId }, include: { patient: { select: { id: true, first_name: true, last_name: true } } }, orderBy: { created_at: "desc" }, take: 100 } as any);
  const ids = Array.from(new Set(rows.map((r: any) => r.author_id).filter((v: any) => Number.isFinite(Number(v)) && Number(v) > 0)));
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids as any } }, select: { id: true, first_name: true, last_name: true, username: true } as any }) : [];
  const um = new Map((users as any[]).map((u: any) => [u.id, (((u.first_name || "") + " " + (u.last_name || "")).trim() || u.username || ("User #" + u.id))]));
  return rows.map((r: any) => ({ ...r, nurse_name: um.get(r.author_id) || (r.author_id ? ("User #" + r.author_id) : null) }));
}
export async function createAssessment(actor: AuthUser, body: any) {
  assertStaff(actor);
  const admissionId = Number(body?.admission_id);
  const adm = await prisma.ipdAdmission.findUnique({ where: { id: admissionId }, select: { id: true, patient_id: true } });
  if (!adm) throw notFound("Admission not found.");
  const data = body?.data && typeof body.data === "object" ? body.data : body;
  return prisma.ipdAssessment.create({ data: { admission_id: adm.id, patient_id: adm.patient_id, author_id: actor.id, template_type: String(body?.template_type ?? "admission").slice(0,60), data } });
}

export async function markLabSampleCollected(actor: AuthUser, labOrderId: number, status: string) {
  assertStaff(actor);
  const row = await prisma.labOrder.findUnique({ where: { id: labOrderId } });
  if (!row) throw notFound("Lab order not found.");
  const s = String(status || "collected").toLowerCase();
  if (!["pending","collected","not_collected"].includes(s)) throw badRequest("Invalid sample status.");
  return prisma.labOrder.update({ where: { id: labOrderId }, data: { sample_status: s, sample_collected_at: s === "collected" ? new Date() : null, sample_collected_by: s === "collected" ? actor.id : null } as any });
}


export async function listTreatmentTasks(actor: AuthUser) {
  assertStaff(actor);
  const admissions = await prisma.ipdAdmission.findMany({ where: { status: "admitted" }, select: { id: true, patient_id: true, patient: { select: { first_name: true, last_name: true, username: true } } } });
  const patientIds = admissions.map(a => a.patient_id);
  if (patientIds.length === 0) return [];
  const treatments = await prisma.medicalTreatment.findMany({
    where: { patient_id: { in: patientIds } },
    include: { patient: { select: { id: true, first_name: true, last_name: true, username: true } }, doctor: { include: { user: { select: { first_name: true, last_name: true, username: true } } } } },
    orderBy: { created_at: "desc" }, take: 200,
  });
  const doneTasks = await prisma.ipdNurseTask.findMany({ where: { task_type: "treatment_assessment", status: "done" }, select: { notes: true, admission_id: true } });
  const doneKeys = new Set(doneTasks.map(t => String(t.notes || "")));
  return treatments.map((t: any) => {
    const admission = admissions.find(a => a.patient_id === t.patient_id);
    const key = `treatment_id:${t.id};admission_id:${admission?.id ?? ""}`;
    const doctorName = t.doctor?.user ? (`${t.doctor.user.first_name ?? ""} ${t.doctor.user.last_name ?? ""}`.trim() || t.doctor.user.username) : null;
    const patientName = `${t.patient?.first_name ?? ""} ${t.patient?.last_name ?? ""}`.trim() || t.patient?.username || `Patient #${t.patient_id}`;
    return {
      id: t.id,
      admission_id: admission?.id ?? null,
      patient_id: t.patient_id,
      patient_name: patientName,
      doctor_name: doctorName ? ( /^dr.?s/i.test(doctorName) ? doctorName : `Dr. ${doctorName}` ) : null,
      diagnosis: t.diagnosis,
      treatment_notes: t.treatment_notes,
      doctor_description: t.doctor_description,
      prescription: t.prescription,
      prescription_notes: t.prescription_notes,
      follow_up_date: t.follow_up_date,
      follow_up_notes: t.follow_up_notes,
      created_at: t.created_at,
      completed: doneKeys.has(key),
      task_key: key,
    };
  }).filter((x: any) => x.admission_id);
}


export async function getTreatmentTask(actor: AuthUser, treatmentId: number) {
  assertStaff(actor);
  const t: any = await prisma.medicalTreatment.findUnique({
    where: { id: treatmentId },
    include: { patient: { select: { id: true, first_name: true, last_name: true, username: true } }, doctor: { include: { user: { select: { first_name: true, last_name: true, username: true } } } } },
  });
  if (!t) throw notFound("Treatment not found.");
  const admission = await prisma.ipdAdmission.findFirst({ where: { patient_id: t.patient_id, status: "admitted" }, orderBy: { created_at: "desc" } });
  const key = `treatment_id:${t.id};admission_id:${admission?.id ?? ""}`;
  const done = await prisma.ipdNurseTask.findFirst({ where: { task_type: "treatment_assessment", status: "done", notes: key } });
  const doctorName = t.doctor?.user ? (`${t.doctor.user.first_name ?? ""} ${t.doctor.user.last_name ?? ""}`.trim() || t.doctor.user.username) : null;
  const patientName = `${t.patient?.first_name ?? ""} ${t.patient?.last_name ?? ""}`.trim() || t.patient?.username || `Patient #${t.patient_id}`;
  return {
    id: t.id, admission_id: admission?.id ?? null, patient_id: t.patient_id, patient_name: patientName,
    doctor_name: doctorName ? ( /^dr.?s/i.test(doctorName) ? doctorName : `Dr. ${doctorName}` ) : null,
    diagnosis: t.diagnosis, treatment_notes: t.treatment_notes, doctor_description: t.doctor_description,
    prescription: t.prescription, prescription_notes: t.prescription_notes, follow_up_date: t.follow_up_date, follow_up_notes: t.follow_up_notes,
    created_at: t.created_at, completed: !!done, task_key: key,
  };
}

export async function completeTreatmentTask(actor: AuthUser, body: any) {
  assertStaff(actor);
  const treatmentId = Number(body?.treatment_id);
  const admissionId = Number(body?.admission_id);
  if (!treatmentId || !admissionId) throw badRequest("treatment_id and admission_id are required.");
  const admission = await prisma.ipdAdmission.findUnique({ where: { id: admissionId }, select: { id: true, patient_id: true, status: true } });
  if (!admission) throw notFound("Admission not found.");
  const key = `treatment_id:${treatmentId};admission_id:${admissionId}`;
  const existing = await prisma.ipdNurseTask.findFirst({ where: { task_type: "treatment_assessment", notes: key, status: "done" } });
  if (existing) return existing;
  return prisma.ipdNurseTask.create({ data: { admission_id: admissionId, patient_id: admission.patient_id, title: `Treatment #${treatmentId} assessment`, task_type: "treatment_assessment", status: "done", notes: key, created_by: actor.id, completed_by: actor.id, completed_at: new Date() } });
}
