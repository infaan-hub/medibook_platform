/**
 * Patient insurance profiles, visit insurance snapshots and reception
 * insurance bill / claim tracking.
 *
 * The patient's `PatientInsuranceProfile` is the source of truth. When a visit
 * is configured as insured, the chosen profile is snapshotted onto the
 * VisitAccount so later edits to the profile never rewrite old bills.
 */
import { prisma } from "@/lib/db";
import { badRequest, forbidden, notFound, ValidationError } from "@/lib/errors";
import type { AuthUser } from "@/lib/auth";
import { notify } from "@/lib/notify";
import {
  INSURANCE_STATUSES,
  normalizeInsuranceStatus,
  normalizePayerType,
  summarizeBill,
  splitChargesInsurance,
  type InsuranceStatus,
  type PayerType,
} from "@/lib/visit-billing-math";
import { uploadImage, deleteMediaIfUnreferenced } from "@/lib/media/uploadImage";

type Tx = any;

const STAFF_VIEW_ROLES = ["reception", "admin", "coordinator", "doctor", "nurse", "lab_technician"];
const PROFILE_WRITE_ROLES = ["reception", "admin"];
const CLAIM_WRITE_ROLES = ["reception", "admin", "coordinator"];
const CLAIM_ACTION_ROLES = ["reception", "admin", "coordinator", "doctor", "nurse", "lab_technician"];
const BILL_ROLES = ["reception", "admin", "coordinator"];

const MEDIA_INCLUDE = {
  card_front: { select: { id: true, filename: true, contentType: true } },
  card_back: { select: { id: true, filename: true, contentType: true } },
  auth_letter: { select: { id: true, filename: true, contentType: true } },
} as const;

const EVIDENCE_KINDS = [
  { key: "card_front", field: "card_front_id", label: "Insurance card (front)" },
  { key: "card_back", field: "card_back_id", label: "Insurance card (back)" },
  { key: "auth_letter", field: "auth_letter_id", label: "Authorization / pre-approval letter" },
] as const;

const LEDGER_INCLUDE = {
  charges: { orderBy: { id: "asc" as const } },
  payments: { orderBy: { id: "asc" as const }, include: { allocations: true } },
};

export interface InsuranceEvidenceItem {
  media_id: number;
  kind: string;
  label: string;
  filename: string;
  content_type: string;
  url: string;
}

export interface ClaimEventDto {
  id: number;
  claim_id: number | null;
  account_id: number;
  action: string;
  status: string;
  note: string;
  actor_id: number | null;
  actor_role: string;
  actor_name: string;
  created_at: string;
}

/* ------------------------------ validation helpers ------------------------------ */

function text(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

function boolValue(value: unknown, fallback = false): boolean {
  if (typeof value === "boolean") return value;
  const s = String(value ?? "").trim().toLowerCase();
  if (["true", "1", "yes", "on"].includes(s)) return true;
  if (["false", "0", "no", "off"].includes(s)) return false;
  return fallback;
}

function dateOnly(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (value == null || value === "") return null;
  return String(value).slice(0, 10);
}

function parseDateValue(value: unknown, field: string): Date | null {
  if (value == null || value === "") return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  const s = String(value).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    throw new ValidationError({ [field]: ["Enter a valid date (YYYY-MM-DD)."] });
  }
  const d = new Date(`${s}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) {
    throw new ValidationError({ [field]: ["Enter a valid date (YYYY-MM-DD)."] });
  }
  return d;
}

function parseRelationship(value: unknown): string {
  const v = String(value ?? "self").trim().toLowerCase();
  return ["self", "dependent", "other"].includes(v) ? v : "self";
}

function parsePayerType(value: unknown): PayerType {
  const v = String(value ?? "").trim().toLowerCase();
  if (v === "cash" || v === "insurance" || v === "mixed") return v;
  throw new ValidationError({ payer_type: ["Choose Cash, Insurance or Mixed."] });
}

function parseCopay(value: unknown, fallback = 0): number {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 100) {
    throw new ValidationError({ insurance_copay_percent: ["Enter a copay percentage between 0 and 100."] });
  }
  return Math.round(n);
}

function parseMoneyField(value: unknown, field: string): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0 || n > 2_000_000_000) {
    throw new ValidationError({ [field]: ["Enter a valid whole TSh amount."] });
  }
  return n;
}

function parsePositiveId(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function getField(fields: Record<string, unknown>, keys: string[]): { present: boolean; value: unknown } {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(fields, key)) return { present: true, value: fields[key] };
  }
  return { present: false, value: undefined };
}

/* ------------------------------ evidence helpers ------------------------------ */

function evidenceFromProfile(profile: any): InsuranceEvidenceItem[] {
  const items: InsuranceEvidenceItem[] = [];
  for (const def of EVIDENCE_KINDS) {
    const id = profile?.[def.field];
    if (!id) continue;
    const media = profile?.[def.key];
    items.push({
      media_id: Number(id),
      kind: def.key,
      label: def.label,
      filename: media?.filename || `${def.key}.bin`,
      content_type: media?.contentType || "application/octet-stream",
      url: `/media/${id}`,
    });
  }
  return items;
}

function normalizeEvidenceList(value: unknown): InsuranceEvidenceItem[] {
  if (!Array.isArray(value)) return [];
  const out: InsuranceEvidenceItem[] = [];
  const seen = new Set<number>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as any;
    const mediaId = Number(item.media_id ?? item.mediaId);
    if (!Number.isSafeInteger(mediaId) || mediaId <= 0 || seen.has(mediaId)) continue;
    seen.add(mediaId);
    out.push({
      media_id: mediaId,
      kind: String(item.kind ?? "evidence"),
      label: String(item.label ?? "Evidence"),
      filename: String(item.filename ?? `evidence-${mediaId}`),
      content_type: String(item.content_type ?? item.contentType ?? "application/octet-stream"),
      url: String(item.url ?? `/media/${mediaId}`),
    });
  }
  return out;
}

function evidenceReference(items: InsuranceEvidenceItem[], fallbackIds: number[] = []): string {
  if (items.length) {
    return items
      .map((i) => `${i.label}: ${i.filename} (media #${i.media_id})`)
      .join("; ");
  }
  if (fallbackIds.length) return fallbackIds.map((id) => `media #${id}`).join(", ");
  return "No evidence attached";
}

function claimNoFor(accountId: number): string {
  return `IC-${String(accountId).padStart(6, "0")}`;
}

function mapAccountStatusToClaim(status: string): string {
  if (status === "claimed") return "submitted";
  if (["submitted", "approved", "paid", "rejected"].includes(status)) return status === "claimed" ? "submitted" : status;
  return "pending";
}

function normalizeClaimStatus(value: unknown): string {
  const v = String(value ?? "").trim().toLowerCase();
  if (v === "claimed") return "submitted";
  if (["pending", "submitted", "approved", "paid", "rejected"].includes(v)) return v;
  throw new ValidationError({ status: ["Choose Pending, Submitted, Approved, Paid or Rejected."] });
}

function mapClaimStatusToAccount(status: string): InsuranceStatus {
  if (status === "submitted") return "claimed";
  if (["pending", "approved", "paid", "rejected"].includes(status)) return status as InsuranceStatus;
  return "pending";
}

export function claimStatusLabel(status: string | null | undefined): string {
  switch (String(status ?? "").toLowerCase()) {
    case "submitted":
      return "Submitted";
    case "claimed":
      return "Submitted";
    case "approved":
      return "Approved";
    case "paid":
      return "Paid";
    case "rejected":
      return "Rejected";
    case "pending":
      return "Pending";
    default:
      return "Not started";
  }
}

/* ------------------------------ profile serialization ------------------------------ */

function serializeProfile(profile: any) {
  const evidence = evidenceFromProfile(profile);
  return {
    id: profile.id,
    patient_id: profile.patient_id,
    provider: profile.provider,
    scheme: profile.scheme || "",
    member_no: profile.member_no || "",
    policy_no: profile.policy_no || "",
    relationship: profile.relationship || "self",
    employer: profile.employer || "",
    valid_from: dateOnly(profile.valid_from),
    valid_to: dateOnly(profile.valid_to),
    auth_no: profile.auth_no || "",
    is_default: Boolean(profile.is_default),
    is_active: profile.is_active !== false,
    notes: profile.notes || "",
    card_front_id: profile.card_front_id ?? null,
    card_back_id: profile.card_back_id ?? null,
    auth_letter_id: profile.auth_letter_id ?? null,
    card_front_url: profile.card_front_id ? `/media/${profile.card_front_id}` : null,
    card_back_url: profile.card_back_id ? `/media/${profile.card_back_id}` : null,
    auth_letter_url: profile.auth_letter_id ? `/media/${profile.auth_letter_id}` : null,
    evidence,
    created_at: profile.created_at,
    updated_at: profile.updated_at,
  };
}

async function uploadEvidenceFile(file: File, ownerId: number): Promise<number> {
  const row = await uploadImage(file, { subdir: "insurance_documents", ownerId, kind: "file" }).catch((err: any) => {
    throw err;
  });
  const ct = String(row.contentType || "");
  if (!ct.startsWith("image/") && ct !== "application/pdf") {
    await prisma.mediaFile.delete({ where: { id: row.id } }).catch(() => {});
    throw new ValidationError({ file: ["Upload an image (JPG/PNG/WebP) or a PDF document."] });
  }
  return row.id;
}

/* ------------------------------ patient insurance profiles ------------------------------ */

function serializeProfileWithPatient(profile: any) {
  const base = serializeProfile(profile);
  const p = profile?.patient;
  const name = p ? [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || p.username || `Patient #${profile.patient_id}` : null;
  return {
    ...base,
    patient_name: name,
    patient_username: p?.username ?? null,
    patient_phone: p?.phone ?? null,
    patient_email: p?.email ?? null,
  };
}

export async function listPatientInsurance(
  actor: AuthUser,
  opts?: { patientId?: number | null; all?: boolean },
) {
  if (actor.role === "patient") {
    const rows = await prisma.patientInsuranceProfile.findMany({
      where: { patient_id: actor.id },
      include: MEDIA_INCLUDE,
      orderBy: [{ is_default: "desc" }, { is_active: "desc" }, { created_at: "desc" }],
    });
    return rows.map(serializeProfile);
  }

  if (!STAFF_VIEW_ROLES.includes(actor.role)) throw forbidden("You do not have permission to view insurance profiles.");

  if (opts?.all) {
    const rows = await prisma.patientInsuranceProfile.findMany({
      include: {
        ...MEDIA_INCLUDE,
        patient: { select: { id: true, first_name: true, last_name: true, username: true, phone: true, email: true } },
      },
      orderBy: [{ updated_at: "desc" }, { is_default: "desc" }, { id: "desc" }],
      take: 500,
    });
    return rows.map(serializeProfileWithPatient);
  }

  const targetId = parsePositiveId(opts?.patientId);
  if (!targetId) throw badRequest("Select a patient.");
  const rows = await prisma.patientInsuranceProfile.findMany({
    where: { patient_id: targetId },
    include: MEDIA_INCLUDE,
    orderBy: [{ is_default: "desc" }, { is_active: "desc" }, { created_at: "desc" }],
  });
  return rows.map(serializeProfile);
}

export async function savePatientInsurance(
  actor: AuthUser,
  input: {
    id?: number | null;
    fields: Record<string, unknown>;
    files?: { card_front?: File | null; card_back?: File | null; auth_letter?: File | null };
  },
) {
  const fields = input.fields ?? {};
  const existingId = parsePositiveId(input.id ?? fields.id);
  let existing: any = null;
  if (existingId) {
    existing = await prisma.patientInsuranceProfile.findUnique({ where: { id: existingId }, include: MEDIA_INCLUDE });
    if (!existing) throw notFound("Insurance profile not found.");
  }

  // Resolve and authorize the target patient.
  let targetPatientId: number;
  if (actor.role === "patient") {
    if (existing && existing.patient_id !== actor.id) throw forbidden("You can only manage your own insurance profiles.");
    targetPatientId = actor.id;
  } else {
    if (!PROFILE_WRITE_ROLES.includes(actor.role)) throw forbidden("Only the patient or reception can manage insurance profiles.");
    targetPatientId = existing?.patient_id ?? parsePositiveId(fields.patient_id) ?? 0;
    if (!targetPatientId) throw badRequest("Select a patient.");
    const patient = await prisma.user.findUnique({ where: { id: targetPatientId }, select: { id: true, role: true } });
    if (!patient || patient.role !== "patient") throw notFound("Patient not found.");
  }

  const has = (key: string) => Object.prototype.hasOwnProperty.call(fields, key);
  const pick = (keys: string[], fallback: unknown) => {
    const found = getField(fields, keys);
    return found.present ? found.value : fallback;
  };

  const provider = text(pick(["provider", "insurer", "insurance_provider"], existing?.provider), 120);
  const memberNo = text(pick(["member_no", "memberNo"], existing?.member_no), 80);
  const scheme = text(pick(["scheme", "plan"], existing?.scheme), 120);
  const policyNo = text(pick(["policy_no", "policyNo"], existing?.policy_no), 80);
  const relationship = parseRelationship(pick(["relationship"], existing?.relationship));
  const employer = text(pick(["employer", "sponsor"], existing?.employer), 150);
  const authNo = text(pick(["auth_no", "authorization_no", "preapproval_no"], existing?.auth_no), 80);
  const notes = text(pick(["notes"], existing?.notes), 500);
  const validFromRaw = pick(["valid_from", "validFrom"], existing?.valid_from);
  const validToRaw = pick(["valid_to", "validTo"], existing?.valid_to);
  const validFrom = parseDateValue(validFromRaw, "valid_from");
  const validTo = parseDateValue(validToRaw, "valid_to");
  const isDefaultInput = has("is_default") || has("isDefault")
    ? boolValue(pick(["is_default", "isDefault"], false), false)
    : undefined;
  const isActive = has("is_active") || has("isActive")
    ? boolValue(pick(["is_active", "isActive"], true), true)
    : existing ? existing.is_active !== false : true;

  const errors: Record<string, string[]> = {};
  if (!provider) errors.provider = ["Enter the insurer / provider (e.g. NHIF, AAR, Jubilee)."];
  if (!memberNo) errors.member_no = ["Enter the member or policy holder number."];
  if (validFrom && validTo && validTo.getTime() < validFrom.getTime()) {
    errors.valid_to = ["Valid-to date cannot be before valid-from date."];
  }
  if (Object.keys(errors).length) throw new ValidationError(errors);

  // Upload any new evidence files.
  const uploaded: Record<string, number> = {};
  const files = input.files ?? {};
  for (const def of EVIDENCE_KINDS) {
    const file = (files as any)[def.key] as File | null | undefined;
    if (file && file.size > 0) {
      uploaded[def.field] = await uploadEvidenceFile(file, targetPatientId);
    }
  }

  const oldMediaIds: number[] = [];
  const mediaData: Record<string, number | null> = {};
  for (const def of EVIDENCE_KINDS) {
    const newId = uploaded[def.field];
    if (newId !== undefined) {
      mediaData[def.field] = newId;
      if (existing?.[def.field]) oldMediaIds.push(Number(existing[def.field]));
    } else if (has(`remove_${def.key}`) && boolValue(fields[`remove_${def.key}`], false)) {
      mediaData[def.field] = null;
      if (existing?.[def.field]) oldMediaIds.push(Number(existing[def.field]));
    }
  }

  const result = await prisma.$transaction(async (tx) => {
    let makeDefault = isDefaultInput;
    if (!existing) {
      const count = await tx.patientInsuranceProfile.count({ where: { patient_id: targetPatientId } });
      if (count === 0 || makeDefault === undefined) makeDefault = count === 0 ? true : Boolean(makeDefault);
    }
    if (makeDefault === true) {
      await tx.patientInsuranceProfile.updateMany({
        where: { patient_id: targetPatientId, ...(existingId ? { id: { not: existingId } } : {}) },
        data: { is_default: false },
      });
    }
    const data: any = {
      patient_id: targetPatientId,
      provider,
      scheme,
      member_no: memberNo,
      policy_no: policyNo,
      relationship,
      employer,
      valid_from: validFrom,
      valid_to: validTo,
      auth_no: authNo,
      is_active: isActive,
      notes,
      ...mediaData,
    };
    if (makeDefault !== undefined) data.is_default = makeDefault;
    let saved: any;
    if (existingId) {
      saved = await tx.patientInsuranceProfile.update({ where: { id: existingId }, data, include: MEDIA_INCLUDE });
    } else {
      saved = await tx.patientInsuranceProfile.create({ data, include: MEDIA_INCLUDE });
    }
    // Keep exactly one default among active profiles whenever possible.
    const active = await tx.patientInsuranceProfile.findMany({ where: { patient_id: targetPatientId, is_active: true }, orderBy: [{ is_default: "desc" }, { id: "asc" }] });
    if (active.length > 0 && !active.some((p: any) => p.is_default)) {
      await tx.patientInsuranceProfile.updateMany({ where: { patient_id: targetPatientId }, data: { is_default: false } });
      saved = await tx.patientInsuranceProfile.update({ where: { id: active[0].id }, data: { is_default: true }, include: MEDIA_INCLUDE });
    }
    return saved;
  });

  for (const oldId of oldMediaIds) {
    await deleteMediaIfUnreferenced(oldId).catch(() => {});
  }
  return serializeProfile(result);
}

export async function deletePatientInsurance(actor: AuthUser, id: number) {
  const existing = await prisma.patientInsuranceProfile.findUnique({ where: { id } });
  if (!existing) throw notFound("Insurance profile not found.");
  if (actor.role === "patient") {
    if (existing.patient_id !== actor.id) throw forbidden("You can only remove your own insurance profiles.");
  } else if (!PROFILE_WRITE_ROLES.includes(actor.role)) {
    throw forbidden("Only the patient or reception can remove insurance profiles.");
  }
  await prisma.$transaction(async (tx) => {
    await tx.patientInsuranceProfile.delete({ where: { id } });
    if (existing.is_default) {
      const next = await tx.patientInsuranceProfile.findFirst({
        where: { patient_id: existing.patient_id, is_active: true },
        orderBy: [{ updated_at: "desc" }, { id: "desc" }],
      });
      if (next) await tx.patientInsuranceProfile.update({ where: { id: next.id }, data: { is_default: true } });
    }
  });
  await Promise.all(
    [existing.card_front_id, existing.card_back_id, existing.auth_letter_id]
      .filter((x): x is number => typeof x === "number" && x > 0)
      .map((mediaId) => deleteMediaIfUnreferenced(mediaId).catch(() => {})),
  );
  return { id, deleted: true };
}

/* ------------------------------ visit snapshot helpers ------------------------------ */

function profileSnapshotData(profile: any) {
  const evidence = evidenceFromProfile(profile);
  return {
    insurance_provider: profile.provider ?? "",
    insurance_scheme: profile.scheme ?? "",
    insurance_member_no: profile.member_no ?? "",
    insurance_policy_no: profile.policy_no ?? "",
    insurance_relationship: profile.relationship ?? "self",
    insurance_employer: profile.employer ?? "",
    insurance_valid_from: profile.valid_from ?? null,
    insurance_valid_to: profile.valid_to ?? null,
    insurance_auth_no: profile.auth_no ?? "",
    insurance_media_ids: evidence.map((e) => e.media_id),
    insurance_evidence: evidence as any,
  };
}

function existingAccountSnapshot(account: any) {
  return {
    insurance_provider: account.insurance_provider ?? "",
    insurance_scheme: account.insurance_scheme ?? "",
    insurance_member_no: account.insurance_member_no ?? "",
    insurance_policy_no: account.insurance_policy_no ?? "",
    insurance_relationship: account.insurance_relationship ?? "self",
    insurance_employer: account.insurance_employer ?? "",
    insurance_valid_from: account.insurance_valid_from ?? null,
    insurance_valid_to: account.insurance_valid_to ?? null,
    insurance_auth_no: account.insurance_auth_no ?? "",
    insurance_media_ids: Array.isArray(account.insurance_media_ids) ? account.insurance_media_ids.map(Number) : [],
    insurance_evidence: normalizeEvidenceList(account.insurance_evidence) as any,
  };
}

export async function syncInsuranceAmountsTx(tx: Tx, accountId: number) {
  if (typeof tx?.visitAccount?.findUnique !== "function" || typeof tx?.visitAccount?.update !== "function") return null;
  const account = await tx.visitAccount.findUnique({
    where: { id: accountId },
    include: LEDGER_INCLUDE,
  });
  if (!account || !Array.isArray(account.charges) || !Array.isArray(account.payments)) return null;
  const totals = summarizeBill(account);
  await tx.visitAccount.update({
    where: { id: accountId },
    data: {
      insurance_copay_amount: totals.copay_amount,
      insurance_covered_amount: totals.covered_amount,
      insurance_patient_due_amount: totals.patient_due_amount,
    },
  });
  if (typeof tx?.insuranceClaim?.updateMany === "function") {
    await tx.insuranceClaim.updateMany({
      where: { account_id: accountId },
      data: { amount_claimed: totals.covered_amount },
    });
  }
  return totals;
}

async function ensureClaimTx(tx: Tx, accountId: number, totalCovered?: number) {
  if (typeof tx?.insuranceClaim?.upsert !== "function") return null;
  const claim = await tx.insuranceClaim.upsert({
    where: { account_id: accountId },
    update: {},
    create: {
      account_id: accountId,
      claim_no: claimNoFor(accountId),
      status: "pending",
      amount_claimed: totalCovered ?? 0,
    },
  });
  if (!claim.claim_no) {
    return tx.insuranceClaim.update({ where: { id: claim.id }, data: { claim_no: claimNoFor(accountId) } });
  }
  return claim;
}

async function logClaimEventTx(
  tx: Tx,
  input: {
    claimId?: number | null;
    accountId: number;
    action: string;
    status?: string;
    note?: string;
    actor: AuthUser;
  },
) {
  if (typeof tx?.insuranceClaimEvent?.create !== "function") return null;
  return tx.insuranceClaimEvent.create({
    data: {
      claim_id: input.claimId ?? null,
      account_id: input.accountId,
      action: input.action.slice(0, 40),
      status: (input.status ?? "").slice(0, 20),
      note: (input.note ?? "").slice(0, 500),
      actor_id: input.actor.id,
      actor_role: String(input.actor.role ?? "").slice(0, 30),
    },
  });
}

export interface BookingInsuranceIntent {
  payer_type: PayerType;
  profile_id: number | null;
  provider: string;
  scheme: string;
  member_no: string;
  policy_no: string;
  relationship: string;
  employer: string;
  valid_from: string | null;
  valid_to: string | null;
  auth_no: string;
  notes: string;
  media_ids: number[];
  evidence: InsuranceEvidenceItem[];
}

function emptyBookingIntent(payer: PayerType, authNo = "", notes = ""): BookingInsuranceIntent {
  return {
    payer_type: payer,
    profile_id: null,
    provider: "",
    scheme: "",
    member_no: "",
    policy_no: "",
    relationship: "self",
    employer: "",
    valid_from: null,
    valid_to: null,
    auth_no: authNo,
    notes,
    media_ids: [],
    evidence: [],
  };
}

/** Read the insurance selection captured on an appointment's patient snapshot. */
export function parseBookingInsuranceIntent(value: unknown): BookingInsuranceIntent | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const rawPayer = String(raw.payer_type ?? raw.payerType ?? "").trim().toLowerCase();
  if (!["cash", "insurance", "mixed"].includes(rawPayer)) return null;
  const payer = rawPayer as PayerType;
  const authNo = text(raw.auth_no ?? raw.insurance_auth_no, 80);
  const notes = text(raw.notes ?? raw.insurance_notes, 500);
  if (payer === "cash") return emptyBookingIntent("cash", authNo, notes);
  const evidence = normalizeEvidenceList(raw.evidence ?? raw.insurance_evidence ?? []);
  const rawMediaIds = raw.media_ids ?? raw.insurance_media_ids;
  const mediaIds = Array.isArray(rawMediaIds)
    ? [...new Set(rawMediaIds.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))]
    : [];
  return {
    payer_type: payer,
    profile_id: parsePositiveId(raw.profile_id ?? raw.insurance_profile_id),
    provider: text(raw.provider ?? raw.insurance_provider, 120),
    scheme: text(raw.scheme ?? raw.insurance_scheme, 120),
    member_no: text(raw.member_no ?? raw.insurance_member_no, 80),
    policy_no: text(raw.policy_no ?? raw.insurance_policy_no, 80),
    relationship: parseRelationship(raw.relationship ?? raw.insurance_relationship),
    employer: text(raw.employer ?? raw.insurance_employer, 150),
    valid_from: dateOnly(raw.valid_from ?? raw.insurance_valid_from),
    valid_to: dateOnly(raw.valid_to ?? raw.insurance_valid_to),
    auth_no: authNo,
    notes,
    media_ids: mediaIds.length ? mediaIds : evidence.map((item) => item.media_id),
    evidence,
  };
}

/**
 * Build the insurance intent stored on the appointment snapshot when a patient
 * books. Returns null when the caller did not send any payer/insurance fields so
 * older booking clients keep the existing default-profile auto-fill.
 */
export async function buildBookingInsuranceIntent(
  patientId: number,
  input: Record<string, unknown>,
): Promise<BookingInsuranceIntent | null> {
  const hasPayer =
    Object.prototype.hasOwnProperty.call(input, "payer_type") ||
    Object.prototype.hasOwnProperty.call(input, "payerType");
  const hasProfile =
    Object.prototype.hasOwnProperty.call(input, "insurance_profile_id") ||
    Object.prototype.hasOwnProperty.call(input, "insuranceProfileId");
  if (!hasPayer && !hasProfile) return null;

  const rawPayer = String(input.payer_type ?? input.payerType ?? "").trim().toLowerCase();
  const payer = rawPayer ? parsePayerType(rawPayer) : hasProfile ? "insurance" : "cash";
  const authInput = getField(input, ["insurance_auth_no", "auth_no", "authorization_no"]);
  const notesInput = getField(input, ["insurance_notes", "coverage_note", "notes"]);
  if (payer === "cash") {
    return emptyBookingIntent(
      "cash",
      authInput.present ? text(authInput.value, 80) : "",
      notesInput.present ? text(notesInput.value, 500) : "",
    );
  }

  const profileId = parsePositiveId(input.insurance_profile_id ?? input.insuranceProfileId);
  let profile: any = null;
  if (profileId) {
    profile = await prisma.patientInsuranceProfile.findUnique({
      where: { id: profileId },
      include: MEDIA_INCLUDE,
    });
    if (!profile || profile.patient_id !== patientId) {
      throw new ValidationError({ insurance_profile_id: ["Select a valid insurance profile for this patient."] });
    }
    if (profile.is_active === false) {
      throw new ValidationError({ insurance_profile_id: ["This insurance profile is inactive."] });
    }
  } else {
    profile = await prisma.patientInsuranceProfile.findFirst({
      where: { patient_id: patientId, is_active: true, is_default: true },
      include: MEDIA_INCLUDE,
      orderBy: [{ updated_at: "desc" }, { id: "desc" }],
    });
    if (!profile) {
      throw new ValidationError({ insurance_profile_id: ["Select an insurance profile for this patient."] });
    }
  }
  const today = new Date().toISOString().slice(0, 10);
  if (profile.valid_to && dateOnly(profile.valid_to)! < today) {
    throw new ValidationError({ insurance_profile_id: ["This insurance profile has expired."] });
  }
  const evidence = evidenceFromProfile(profile);
  return {
    payer_type: payer,
    profile_id: profile.id,
    provider: text(profile.provider, 120),
    scheme: text(profile.scheme, 120),
    member_no: text(profile.member_no, 80),
    policy_no: text(profile.policy_no, 80),
    relationship: parseRelationship(profile.relationship),
    employer: text(profile.employer, 150),
    valid_from: dateOnly(profile.valid_from),
    valid_to: dateOnly(profile.valid_to),
    auth_no: authInput.present ? text(authInput.value, 80) : text(profile.auth_no, 80),
    notes: notesInput.present ? text(notesInput.value, 500) : text(profile.notes, 500),
    media_ids: evidence.map((item) => item.media_id),
    evidence,
  };
}

/**
 * Auto-fill a newly-created visit from the patient's booking insurance
 * selection, otherwise from their active default insurance profile. Only runs
 * while the account has never been configured (payer cash, no snapshot, never
 * updated) so a deliberate cash payer choice is preserved.
 */
export async function applyDefaultInsuranceToAccount(tx: Tx, accountId: number): Promise<boolean> {
  if (
    typeof tx?.visitAccount?.findUnique !== "function" ||
    typeof tx?.visitAccount?.update !== "function" ||
    typeof tx?.patientInsuranceProfile?.findFirst !== "function"
  ) {
    return false;
  }
  const account = await tx.visitAccount.findUnique({ where: { id: accountId } });
  if (!account) return false;
  if (
    account.payer_type !== "cash" ||
    account.insurance_profile_id ||
    account.insurance_status !== "not_required" ||
    account.insurance_updated_at
  ) {
    return false;
  }

  // A patient's booking-time selection takes precedence over the default
  // profile. Explicit "Cash" on the booking form suppresses auto-fill.
  let booking: BookingInsuranceIntent | null = null;
  if (account.appointment_id && typeof tx?.appointment?.findUnique === "function") {
    const appt = await tx.appointment.findUnique({
      where: { id: account.appointment_id },
      select: { patient_snapshot: true },
    });
    const snapshot = appt?.patient_snapshot;
    if (snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)) {
      booking = parseBookingInsuranceIntent((snapshot as any).insurance);
    }
  }
  if (booking?.payer_type === "cash") return false;
  if (booking && (booking.provider || booking.member_no)) {
    let profileId: number | null = null;
    if (booking.profile_id && typeof tx?.patientInsuranceProfile?.findUnique === "function") {
      const linked = await tx.patientInsuranceProfile.findUnique({
        where: { id: booking.profile_id },
        select: { id: true, patient_id: true },
      });
      if (linked && linked.patient_id === account.patient_id) profileId = linked.id;
    }
    await tx.visitAccount.update({
      where: { id: accountId },
      data: {
        payer_type: booking.payer_type,
        insurance_profile_id: profileId,
        insurance_provider: booking.provider,
        insurance_scheme: booking.scheme,
        insurance_member_no: booking.member_no,
        insurance_policy_no: booking.policy_no,
        insurance_relationship: booking.relationship || "self",
        insurance_employer: booking.employer,
        insurance_valid_from: booking.valid_from ? new Date(`${booking.valid_from}T00:00:00.000Z`) : null,
        insurance_valid_to: booking.valid_to ? new Date(`${booking.valid_to}T00:00:00.000Z`) : null,
        insurance_auth_no: booking.auth_no,
        insurance_media_ids: booking.media_ids,
        insurance_evidence: booking.evidence as any,
        insurance_status: "pending",
        insurance_copay_percent: 0,
        insurance_notes: booking.notes,
        insurance_updated_by: null,
        insurance_updated_at: new Date(),
      },
    });
    const totals = await syncInsuranceAmountsTx(tx, accountId);
    if (typeof tx?.insuranceClaim?.upsert === "function") {
      const claim = await ensureClaimTx(tx, accountId, totals?.covered_amount ?? 0);
      if (claim) {
        await logClaimEventTx(tx, {
          claimId: claim.id,
          accountId,
          action: "created",
          status: claim.status,
          note: `Auto-filled from booking insurance selection (${booking.provider}).`,
          actor: { id: 0, role: "system" } as unknown as AuthUser,
        });
      }
    }
    return true;
  }

  const profile = await tx.patientInsuranceProfile.findFirst({
    where: { patient_id: account.patient_id, is_active: true, is_default: true },
    include: MEDIA_INCLUDE,
    orderBy: [{ updated_at: "desc" }, { id: "desc" }],
  });
  if (!profile) return false;
  const today = new Date().toISOString().slice(0, 10);
  if (profile.valid_to && dateOnly(profile.valid_to)! < today) return false;
  const snapshot = profileSnapshotData(profile);
  await tx.visitAccount.update({
    where: { id: accountId },
    data: {
      payer_type: "insurance",
      insurance_profile_id: profile.id,
      ...snapshot,
      insurance_status: "pending",
      insurance_copay_percent: 0,
      insurance_notes: "",
      insurance_updated_by: null,
      insurance_updated_at: new Date(),
    },
  });
  const totals = await syncInsuranceAmountsTx(tx, accountId);
  if (typeof tx?.insuranceClaim?.upsert === "function") {
    const claim = await ensureClaimTx(tx, accountId, totals?.covered_amount ?? 0);
    if (claim) {
      await logClaimEventTx(tx, {
        claimId: claim.id,
        accountId,
        action: "created",
        status: claim.status,
        note: `Auto-filled from patient insurance profile (${profile.provider}).`,
        actor: { id: 0, role: "system" } as unknown as AuthUser,
      });
    }
  }
  return true;
}

export async function configureVisitInsuranceTx(tx: Tx, actor: AuthUser, accountId: number, input: Record<string, unknown>) {
  const account = await tx.visitAccount.findUnique({ where: { id: accountId }, include: LEDGER_INCLUDE });
  if (!account) throw notFound("Visit bill not found.");

  const payer = parsePayerType(
    input.payer_type ?? input.payerType ?? (account.payer_type === "cash" ? "insurance" : account.payer_type),
  );

  if (payer === "cash") {
    await tx.visitAccount.update({
      where: { id: accountId },
      data: {
        payer_type: "cash",
        insurance_profile_id: null,
        insurance_provider: "",
        insurance_scheme: "",
        insurance_member_no: "",
        insurance_policy_no: "",
        insurance_relationship: "self",
        insurance_employer: "",
        insurance_valid_from: null,
        insurance_valid_to: null,
        insurance_auth_no: "",
        insurance_media_ids: [],
        insurance_evidence: [] as any,
        insurance_status: "not_required",
        insurance_copay_percent: 0,
        insurance_notes: "",
        insurance_updated_by: actor.id,
        insurance_updated_at: new Date(),
      },
    });
    const totals = await syncInsuranceAmountsTx(tx, accountId);
    await logClaimEventTx(tx, {
      accountId,
      action: "updated",
      status: "not_required",
      note: "Payer changed to cash.",
      actor,
    });
    return { payer_type: "cash", ...(totals ?? {}) };
  }

  const profileIdInput = parsePositiveId(
    input.insurance_profile_id ?? input.insuranceProfileId ?? input.profile_id,
  );
  let profile: any = null;
  if (profileIdInput) {
    profile = await tx.patientInsuranceProfile.findUnique({ where: { id: profileIdInput }, include: MEDIA_INCLUDE });
    if (!profile || profile.patient_id !== account.patient_id) {
      throw badRequest("Select a valid insurance profile for this patient.");
    }
    if (profile.is_active === false) throw badRequest("This insurance profile is inactive.");
  } else if (!account.insurance_profile_id && !account.insurance_member_no) {
    // No profile chosen and no existing snapshot: use the patient's default profile.
    profile = await tx.patientInsuranceProfile.findFirst({
      where: { patient_id: account.patient_id, is_active: true, is_default: true },
      include: MEDIA_INCLUDE,
      orderBy: [{ updated_at: "desc" }, { id: "desc" }],
    });
    if (!profile) throw badRequest("Select an insurance profile for this patient.");
  }

  const snapshot = profile ? profileSnapshotData(profile) : existingAccountSnapshot(account);
  if (!snapshot.insurance_member_no && !snapshot.insurance_provider) {
    throw badRequest("Select an insurance profile for this patient.");
  }
  const authInput = getField(input, ["insurance_auth_no", "auth_no", "authorization_code", "authorization_no"]);
  const authNo = authInput.present
    ? text(authInput.value, 80)
    : profile
      ? text(profile.auth_no, 80)
      : text(account.insurance_auth_no, 80);
  const copayInput = getField(input, ["insurance_copay_percent", "copay_percent", "copay"]);
  const existingCopay = normalizePayerType(account.payer_type) === "cash" ? 0 : Number(account.insurance_copay_percent ?? 0);
  const copay = copayInput.present ? parseCopay(copayInput.value, 0) : existingCopay;
  const notesInput = getField(input, ["insurance_notes", "coverage_note", "notes"]);
  const notes = notesInput.present ? text(notesInput.value, 500) : text(account.insurance_notes, 500);

  const statusInput = getField(input, ["insurance_status", "insuranceStatus"]);
  let accountStatus: InsuranceStatus;
  if (statusInput.present && String(statusInput.value ?? "").trim() !== "") {
    const raw = String(statusInput.value).trim().toLowerCase();
    if (raw === "not_required") {
      accountStatus = "pending";
    } else if ((INSURANCE_STATUSES as readonly string[]).includes(raw)) {
      accountStatus = raw as InsuranceStatus;
    } else {
      throw new ValidationError({ insurance_status: ["Choose a valid insurance status."] });
    }
  } else {
    accountStatus = account.insurance_status && account.insurance_status !== "not_required"
      ? normalizeInsuranceStatus(account.insurance_status, payer)
      : "pending";
  }

  await tx.visitAccount.update({
    where: { id: accountId },
    data: {
      payer_type: payer,
      insurance_profile_id: profile?.id ?? account.insurance_profile_id ?? null,
      ...snapshot,
      insurance_auth_no: authNo,
      insurance_status: accountStatus,
      insurance_copay_percent: copay,
      insurance_notes: notes,
      insurance_updated_by: actor.id,
      insurance_updated_at: new Date(),
    },
  });
  const totals = await syncInsuranceAmountsTx(tx, accountId);
  const claim = await ensureClaimTx(tx, accountId, totals?.covered_amount ?? 0);
  if (claim) {
    const claimStatus = mapAccountStatusToClaim(accountStatus);
    const updatedClaim = await tx.insuranceClaim.update({
      where: { account_id: accountId },
      data: {
        status: claimStatus,
        amount_claimed: totals?.covered_amount ?? 0,
        updated_by: actor.id,
        ...(claimStatus === "submitted" && !claim.submitted_at ? { submitted_at: new Date(), submitted_by: actor.id } : {}),
      },
    });
    await logClaimEventTx(tx, {
      claimId: updatedClaim.id,
      accountId,
      action: "updated",
      status: claimStatus,
      note: `Payer set to ${payer} · ${snapshot.insurance_provider} · copay ${copay}%${authNo ? ` · auth ${authNo}` : ""}`,
      actor,
    });
  }
  return { payer_type: payer, accountStatus, ...(totals ?? {}) };
}

export async function setVisitInsurance(actor: AuthUser, accountId: number, input: Record<string, unknown>) {
  if (!["reception", "admin"].includes(actor.role)) {
    throw forbidden("Reception or an administrator must set the visit payer and insurance.");
  }
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM visit_account WHERE id = ${accountId} FOR UPDATE`;
    return configureVisitInsuranceTx(tx, actor, accountId, input ?? {});
  });
  return getInsuranceBill(actor, accountId);
}

/* ------------------------------ claim list / detail ------------------------------ */

function actorName(user: any): string {
  return [user?.first_name, user?.last_name].filter(Boolean).join(" ") || user?.username || "System";
}

function serializeEvent(event: any, names: Map<number, string>): ClaimEventDto {
  return {
    id: event.id,
    claim_id: event.claim_id ?? null,
    account_id: event.account_id,
    action: event.action || "",
    status: event.status || "",
    note: event.note || "",
    actor_id: event.actor_id ?? null,
    actor_role: event.actor_role || "",
    actor_name: event.actor_id ? (names.get(Number(event.actor_id)) || `User #${event.actor_id}`) : "System",
    created_at: event.created_at instanceof Date ? event.created_at.toISOString() : String(event.created_at ?? ""),
  };
}

function serializeClaim(claim: any, account: any, totals: ReturnType<typeof summarizeBill>) {
  const status = claim?.status || mapAccountStatusToClaim(normalizeInsuranceStatus(account.insurance_status, normalizePayerType(account.payer_type)));
  return {
    id: claim?.id ?? null,
    account_id: account.id,
    claim_no: claim?.claim_no || claimNoFor(account.id),
    status,
    status_label: claimStatusLabel(status),
    amount_claimed: claim ? Number(claim.amount_claimed || 0) : totals.covered_amount,
    amount_approved: claim ? Number(claim.amount_approved || 0) : 0,
    reference: claim?.reference || "",
    notes: claim?.notes || "",
    submitted_at: claim?.submitted_at ?? null,
    submitted_by: claim?.submitted_by ?? null,
    approved_at: claim?.approved_at ?? null,
    paid_at: claim?.paid_at ?? null,
    rejected_at: claim?.rejected_at ?? null,
    updated_by: claim?.updated_by ?? null,
    updated_at: claim?.updated_at ?? null,
    evidence_ids: Array.isArray(claim?.evidence_ids) ? claim.evidence_ids : [],
    evidence: normalizeEvidenceList(claim?.evidence),
  };
}

function serializeCharges(account: any) {
  const charges = Array.isArray(account.charges) ? account.charges : [];
  const payments = Array.isArray(account.payments) ? account.payments : [];
  const allocations: Array<{ charge_id: number; amount: number }> = payments.flatMap((p: any) => p.allocations || []);
  const paidByCharge = new Map<number, number>();
  for (const a of allocations) {
    paidByCharge.set(Number(a.charge_id), (paidByCharge.get(Number(a.charge_id)) || 0) + Number(a.amount || 0));
  }
  const payer = normalizePayerType(account.payer_type);
  const copay = Number(account.insurance_copay_percent ?? 0);
  const splits = splitChargesInsurance(charges, payer, copay);
  return charges.map((c: any, index: number) => {
    const total = c.unit_price == null ? null : Number(c.quantity || 0) * Number(c.unit_price || 0);
    const split = splits[index];
    const paid = paidByCharge.get(Number(c.id)) || 0;
    return {
      ...c,
      total,
      paid,
      balance: total == null ? null : Math.max(0, total - paid),
      insurance_covered: split.covered,
      patient_due: split.patient_due,
      coverage: split.coverage,
      patient_paid: Math.min(paid, split.patient_due),
      patient_balance: Math.max(0, split.patient_due - Math.min(paid, split.patient_due)),
      delivery_status: c.unit_price == null ? "pricing_pending" : "recorded",
    };
  });
}

function insuranceSummary(account: any, totals: ReturnType<typeof summarizeBill>) {
  const evidence = normalizeEvidenceList(account.insurance_evidence);
  const ids = Array.isArray(account.insurance_media_ids) ? account.insurance_media_ids.map(Number) : [];
  return {
    payer_type: normalizePayerType(account.payer_type),
    status: normalizeInsuranceStatus(account.insurance_status, normalizePayerType(account.payer_type)),
    provider: account.insurance_provider || "",
    scheme: account.insurance_scheme || "",
    member_no: account.insurance_member_no || "",
    policy_no: account.insurance_policy_no || "",
    relationship: account.insurance_relationship || "self",
    employer: account.insurance_employer || "",
    valid_from: dateOnly(account.insurance_valid_from),
    valid_to: dateOnly(account.insurance_valid_to),
    auth_no: account.insurance_auth_no || "",
    total: totals.total,
    paid: totals.paid,
    copay_percent: totals.copay_percent,
    copay_amount: totals.copay_amount,
    covered_amount: totals.covered_amount,
    patient_due_amount: totals.patient_due_amount,
    patient_balance: totals.balance,
    notes: account.insurance_notes || "",
    evidence,
    evidence_reference: evidenceReference(evidence, ids),
  };
}

export async function listInsuranceBills(
  actor: AuthUser,
  opts?: { status?: string | null; search?: string | null },
) {
  if (!BILL_ROLES.includes(actor.role)) throw forbidden("Reception or billing staff can view insurance bills.");
  const statusFilter = String(opts?.status ?? "").trim().toLowerCase();
  const search = String(opts?.search ?? "").trim().toLowerCase();
  const rows = await prisma.visitAccount.findMany({
    where: { payer_type: { in: ["insurance", "mixed"] } },
    include: { ...LEDGER_INCLUDE, insurance_claim: { select: { id: true, claim_no: true, status: true, reference: true, amount_approved: true, submitted_at: true, paid_at: true, updated_at: true, evidence_ids: true, evidence: true } } },
    orderBy: [{ id: "desc" }],
    take: 300,
  });
  const patientIds = [...new Set(rows.map((r: any) => r.patient_id))];
  const patients = patientIds.length
    ? await prisma.user.findMany({
        where: { id: { in: patientIds } },
        select: { id: true, first_name: true, last_name: true, username: true, phone: true, email: true },
      })
    : [];
  const patientMap = new Map(patients.map((p: any) => [p.id, p]));
  const mapped = rows.map((row: any) => {
    const totals = summarizeBill(row);
    const patient = patientMap.get(row.patient_id);
    const status = row.insurance_claim?.status || mapAccountStatusToClaim(normalizeInsuranceStatus(row.insurance_status, normalizePayerType(row.payer_type)));
    const evidence = normalizeEvidenceList(row.insurance_evidence);
    const claimEvidence = normalizeEvidenceList(row.insurance_claim?.evidence);
    const claimEvidenceCount = Array.isArray(row.insurance_claim?.evidence_ids)
      ? row.insurance_claim.evidence_ids.length
      : claimEvidence.length;
    return {
      id: row.id,
      patient_id: row.patient_id,
      patient_name: [patient?.first_name, patient?.last_name].filter(Boolean).join(" ") || patient?.username || `Patient #${row.patient_id}`,
      patient_phone: patient?.phone || "",
      patient_email: patient?.email || "",
      kind: row.kind,
      appointment_id: row.appointment_id,
      admission_id: row.admission_id,
      status: row.status,
      payer_type: normalizePayerType(row.payer_type),
      insurance_status: normalizeInsuranceStatus(row.insurance_status, normalizePayerType(row.payer_type)),
      claim_status: status,
      claim_status_label: claimStatusLabel(status),
      claim_no: row.insurance_claim?.claim_no || claimNoFor(row.id),
      claim_reference: row.insurance_claim?.reference || "",
      provider: row.insurance_provider || "",
      scheme: row.insurance_scheme || "",
      member_no: row.insurance_member_no || "",
      policy_no: row.insurance_policy_no || "",
      auth_no: row.insurance_auth_no || "",
      copay_percent: totals.copay_percent,
      total: totals.total,
      paid: totals.paid,
      balance: totals.balance,
      covered_amount: totals.covered_amount,
      patient_due_amount: totals.patient_due_amount,
      copay_amount: totals.copay_amount,
      pending: totals.pending,
      evidence_count: evidence.length + claimEvidenceCount,
      evidence_reference: evidenceReference([...evidence, ...claimEvidence], Array.isArray(row.insurance_media_ids) ? row.insurance_media_ids : []),
      created_at: row.created_at,
      updated_at: row.insurance_claim?.updated_at ?? row.insurance_updated_at ?? row.created_at,
    };
  });
  return mapped.filter((row) => {
    if (statusFilter && statusFilter !== "all") {
      const rowStatus = String(row.claim_status || "").toLowerCase();
      const accountStatus = String(row.insurance_status || "").toLowerCase();
      if (rowStatus !== statusFilter && accountStatus !== statusFilter) return false;
    }
    if (!search) return true;
    const hay = `${row.patient_name} ${row.patient_phone} ${row.id} ${row.provider} ${row.member_no} ${row.policy_no} ${row.auth_no} ${row.claim_no} ${row.claim_reference}`.toLowerCase();
    return hay.includes(search);
  });
}

export async function getInsuranceBill(actor: AuthUser, accountId: number) {
  if (!STAFF_VIEW_ROLES.includes(actor.role) && !BILL_ROLES.includes(actor.role)) {
    throw forbidden("You do not have permission to view this insurance bill.");
  }
  const account = await prisma.visitAccount.findUnique({
    where: { id: accountId },
    include: { ...LEDGER_INCLUDE, insurance_claim: true },
  });
  if (!account) throw notFound("Visit bill not found.");
  const patient = await prisma.user.findUnique({
    where: { id: account.patient_id },
    select: {
      id: true, first_name: true, last_name: true, username: true, email: true, phone: true,
      patient: { select: { gender: true, date_of_birth: true, blood_group: true } },
    },
  });
  let appointment: any = null;
  let admission: any = null;
  try {
    if (account.appointment_id) {
      appointment = await prisma.appointment.findUnique({
        where: { id: account.appointment_id },
        select: {
          id: true, appointment_type: true, status: true, appointment_date: true, start_time: true, end_time: true,
          reason: true, doctor_id: true,
          doctor: { select: { id: true, user: { select: { first_name: true, last_name: true } } } },
        },
      });
    }
    if (account.admission_id) {
      admission = await prisma.ipdAdmission.findUnique({
        where: { id: account.admission_id },
        select: {
          id: true, admission_number: true, status: true, admission_date: true, discharged_at: true,
          admission_type: true, bed: true, room: true, notes: true,
        },
      });
    }
  } catch {
    // optional enrichment
  }
  const totals = summarizeBill(account);
  const insurance = insuranceSummary(account, totals);
  const claimRow = (account as any).insurance_claim ?? null;
  const claim = serializeClaim(claimRow, account, totals);
  const eventsRaw = typeof (prisma as any).insuranceClaimEvent?.findMany === "function"
    ? await (prisma as any).insuranceClaimEvent.findMany({ where: { account_id: accountId }, orderBy: [{ created_at: "asc" }, { id: "asc" }], take: 300 }).catch(() => [])
    : [];
  const actorIds: number[] = [...new Set<number>(eventsRaw.map((e: any) => Number(e.actor_id)).filter((id: number) => Number.isSafeInteger(id) && id > 0))];
  const actors = actorIds.length
    ? await prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, first_name: true, last_name: true, username: true } })
    : [];
  const names = new Map<number, string>(actors.map((u: any) => [u.id, actorName(u)]));

  const charges = serializeCharges(account);
  const claimEvidence = normalizeEvidenceList(claimRow?.evidence).map((item) => ({ ...item, source: "claim" }));
  const visitEvidence = insurance.evidence.map((item) => ({ ...item, source: "visit" }));
  const seen = new Set<number>();
  const evidence = [...visitEvidence, ...claimEvidence].filter((item) => {
    if (seen.has(item.media_id)) return false;
    seen.add(item.media_id);
    return true;
  });

  return {
    account: {
      ...account,
      ...totals,
      charges,
      insurance_status: normalizeInsuranceStatus(account.insurance_status, normalizePayerType(account.payer_type)),
    },
    patient,
    appointment,
    admission,
    insurance,
    claim: { ...claim, evidence: claim.evidence.map((item: any) => ({ ...item, source: "claim" })) },
    evidence,
    events: eventsRaw.map((e: any) => serializeEvent(e, names)),
    generated_at: new Date().toISOString(),
  };
}

/* ------------------------------ claim workflow ------------------------------ */

export async function updateInsuranceClaim(actor: AuthUser, accountId: number, body: Record<string, unknown>) {
  if (!CLAIM_WRITE_ROLES.includes(actor.role)) throw forbidden("Reception or billing staff can update insurance claims.");
  const rawStatus = body.status ?? body.claim_status ?? body.insurance_status;
  if (rawStatus == null || rawStatus === "") throw new ValidationError({ status: ["Choose a claim status."] });
  const claimStatus = normalizeClaimStatus(rawStatus);
  const referenceInput = getField(body, ["reference", "claim_reference", "claim_ref"]);
  const notesInput = getField(body, ["notes", "claim_notes"]);
  const approvedInput = getField(body, ["amount_approved", "approved_amount"]);
  const claimNoInput = getField(body, ["claim_no", "claim_number"]);
  const noteInput = getField(body, ["event_note", "note"]);
  const rawEvidenceIds = body.evidence_media_ids ?? body.evidence_ids;
  const evidenceIdsInput: number[] = (Array.isArray(rawEvidenceIds) ? rawEvidenceIds : rawEvidenceIds == null || rawEvidenceIds === "" ? [] : [rawEvidenceIds])
    .map((x) => Number(x))
    .filter((n) => Number.isSafeInteger(n) && n > 0);

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM visit_account WHERE id = ${accountId} FOR UPDATE`;
    const account = await tx.visitAccount.findUnique({ where: { id: accountId }, include: LEDGER_INCLUDE });
    if (!account) throw notFound("Visit bill not found.");
    if (normalizePayerType(account.payer_type) === "cash") throw badRequest("This visit is not an insurance visit.");
    const totals = summarizeBill(account);
    let claim = await ensureClaimTx(tx, accountId, totals.covered_amount);
    const now = new Date();

    const existingEvidence = normalizeEvidenceList(claim?.evidence);
    const existingIds: number[] = Array.isArray(claim?.evidence_ids) ? claim.evidence_ids.map(Number) : [];
    const requestedIds = evidenceIdsInput.filter((id) => !existingIds.includes(id));
    let mergedIds = [...existingIds];
    let newEvidence = existingEvidence;
    if (requestedIds.length) {
      // Only attach evidence belonging to this patient (uploaded here or on
      // their insurance profile) so unrelated private media cannot leak.
      const mediaRows = await tx.mediaFile.findMany({
        where: { id: { in: requestedIds }, owner_id: account.patient_id },
        select: { id: true, filename: true, contentType: true },
      });
      const byId = new Map(mediaRows.map((m: any) => [m.id, m]));
      const allowedIds = requestedIds.filter((id) => byId.has(id));
      if (allowedIds.length) {
        mergedIds = [...new Set([...existingIds, ...allowedIds])];
        const additions: InsuranceEvidenceItem[] = allowedIds.map((id) => {
          const m: any = byId.get(id);
          return {
            media_id: id,
            kind: "claim_evidence",
            label: "Claim evidence",
            filename: m.filename || `claim-evidence-${id}`,
            content_type: m.contentType || "application/octet-stream",
            url: `/media/${id}`,
          };
        });
        newEvidence = [...existingEvidence, ...additions];
      }
    }
    const evidenceChanged = mergedIds.length !== existingIds.length;

    const data: any = {
      status: claimStatus,
      amount_claimed: totals.covered_amount,
      updated_by: actor.id,
      ...(referenceInput.present ? { reference: text(referenceInput.value, 120) } : {}),
      ...(notesInput.present ? { notes: text(notesInput.value, 1000) } : {}),
      ...(approvedInput.present && approvedInput.value !== "" && approvedInput.value != null
        ? { amount_approved: parseMoneyField(approvedInput.value, "amount_approved") }
        : {}),
      ...(claimNoInput.present && claimNoInput.value ? { claim_no: text(claimNoInput.value, 80) } : {}),
    };
    if (!claim?.claim_no) data.claim_no = claimNoFor(accountId);
    if ((claimStatus === "approved" || claimStatus === "paid") && data.amount_approved === undefined && !Number(claim?.amount_approved)) {
      data.amount_approved = totals.covered_amount;
    }
    if (claimStatus === "submitted") {
      data.submitted_at = claim?.submitted_at ?? now;
      data.submitted_by = claim?.submitted_by ?? actor.id;
    }
    if (claimStatus === "approved") {
      data.submitted_at = claim?.submitted_at ?? now;
      data.submitted_by = claim?.submitted_by ?? actor.id;
      data.approved_at = claim?.approved_at ?? now;
    }
    if (claimStatus === "paid") {
      data.submitted_at = claim?.submitted_at ?? now;
      data.submitted_by = claim?.submitted_by ?? actor.id;
      data.approved_at = claim?.approved_at ?? now;
      data.paid_at = claim?.paid_at ?? now;
    }
    if (claimStatus === "rejected") {
      data.rejected_at = claim?.rejected_at ?? now;
    }
    if (evidenceChanged) {
      data.evidence_ids = mergedIds;
      data.evidence = newEvidence as any;
    }
    claim = await tx.insuranceClaim.update({ where: { account_id: accountId }, data });

    await tx.visitAccount.update({
      where: { id: accountId },
      data: {
        insurance_status: mapClaimStatusToAccount(claimStatus),
        insurance_updated_by: actor.id,
        insurance_updated_at: now,
      },
    });

    const eventAction = claimStatus === "pending" ? "updated" : claimStatus;
    const eventNote = noteInput.present
      ? text(noteInput.value, 500)
      : [referenceInput.present ? `Reference: ${text(referenceInput.value, 120)}` : "", notesInput.present ? text(notesInput.value, 500) : ""]
          .filter(Boolean)
          .join(" · ");
    await logClaimEventTx(tx, {
      claimId: claim.id,
      accountId,
      action: eventAction,
      status: claimStatus,
      note: eventNote,
      actor,
    });
  });

  const detail = await getInsuranceBill(actor, accountId);
  try {
    const patientId = Number((detail as any)?.account?.patient_id);
    const status = String((detail as any)?.claim?.status ?? "pending").toLowerCase();
    if (Number.isSafeInteger(patientId) && patientId > 0) {
      const statusLabel = status.charAt(0).toUpperCase() + status.slice(1);
      await notify(patientId, "system", `Your insurance claim (bill #${accountId}) status is now: ${statusLabel}.`, null, "Insurance claim update").catch(() => undefined);
      if (["submitted", "rejected", "paid"].includes(status)) {
        const staff = await prisma.user.findMany({ where: { role: { in: ["reception", "admin"] as any } }, select: { id: true } });
        const msg = `Insurance claim #${accountId} is ${statusLabel}.`;
        await Promise.all(staff.map((u) => notify(u.id, "system", msg, null, "Insurance claim update").catch(() => undefined)));
      }
    }
  } catch { /* notification failure must not block */ }
  return detail;
}

export async function logInsuranceClaimAction(
  actor: AuthUser,
  accountId: number,
  action: unknown,
  note?: unknown,
) {
  if (!CLAIM_ACTION_ROLES.includes(actor.role)) throw forbidden("You do not have permission to log this action.");
  // This endpoint only records non-state audit events; claim status changes
  // must go through updateInsuranceClaim (which checks billing roles).
  const allowed = ["printed", "downloaded", "viewed"];
  const act = String(action ?? "").trim().toLowerCase();
  if (!allowed.includes(act)) throw new ValidationError({ action: ["Invalid insurance claim action."] });
  const account = await prisma.visitAccount.findUnique({
    where: { id: accountId },
    include: { ...LEDGER_INCLUDE, insurance_claim: true },
  });
  if (!account) throw notFound("Visit bill not found.");
  if (normalizePayerType(account.payer_type) === "cash") throw badRequest("This visit is not an insurance visit.");
  const totals = summarizeBill(account);
  const event = await prisma.$transaction(async (tx) => {
    const claim = await ensureClaimTx(tx, accountId, totals.covered_amount);
    const status = account.insurance_claim?.status || mapAccountStatusToClaim(normalizeInsuranceStatus(account.insurance_status, normalizePayerType(account.payer_type)));
    const created = await logClaimEventTx(tx, {
      claimId: claim?.id ?? null,
      accountId,
      action: act,
      status,
      note: note == null ? "" : text(note, 500),
      actor,
    });
    return created;
  });
  const names = new Map<number, string>([[actor.id, actorName(actor as any)]]);
  return event ? serializeEvent(event, names) : null;
}

export async function uploadClaimEvidence(actor: AuthUser, accountId: number, file: File | null) {
  if (!CLAIM_WRITE_ROLES.includes(actor.role)) throw forbidden("Reception or billing staff can attach claim evidence.");
  if (!file || file.size === 0) throw new ValidationError({ file: ["Choose a file to attach."] });
  const account = await prisma.visitAccount.findUnique({
    where: { id: accountId },
    include: { ...LEDGER_INCLUDE, insurance_claim: true },
  });
  if (!account) throw notFound("Visit bill not found.");
  if (normalizePayerType(account.payer_type) === "cash") throw badRequest("This visit is not an insurance visit.");
  const mediaId = await uploadEvidenceFile(file, account.patient_id);
  const row = await prisma.mediaFile.findUnique({ where: { id: mediaId }, select: { id: true, filename: true, contentType: true } });
  const item: InsuranceEvidenceItem = {
    media_id: mediaId,
    kind: "claim_evidence",
    label: "Claim evidence",
    filename: row?.filename || file.name || `claim-evidence-${mediaId}`,
    content_type: row?.contentType || "application/octet-stream",
    url: `/media/${mediaId}`,
  };
  await prisma.$transaction(async (tx) => {
    const totals = summarizeBill(account);
    let claim = await ensureClaimTx(tx, accountId, totals.covered_amount);
    const existing = normalizeEvidenceList(claim?.evidence).filter((e) => e.media_id !== mediaId);
    const ids = Array.isArray(claim?.evidence_ids) ? claim.evidence_ids.map(Number) : [];
    const merged = [...new Set([...ids, mediaId])];
    claim = await tx.insuranceClaim.update({
      where: { account_id: accountId },
      data: {
        evidence_ids: merged,
        evidence: [...existing, item] as any,
        updated_by: actor.id,
        ...(claim?.claim_no ? {} : { claim_no: claimNoFor(accountId) }),
      },
    });
    await logClaimEventTx(tx, {
      claimId: claim.id,
      accountId,
      action: "evidence_attached",
      status: claim.status,
      note: `Attached ${item.filename} (media #${mediaId}).`,
      actor,
    });
  });
  return item;
}
