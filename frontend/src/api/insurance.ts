/**
 * Insurance API helpers.
 *
 * - Patient insurance profiles: GET/POST/DELETE /patients/insurance
 * - Visit insurance snapshot: POST /visit-billing { action: "insurance" }
 * - Reception insurance bills / claims: GET/POST /insurance-bills
 * - Claim PDF/CSV downloads (authenticated blobs)
 */
import { apiDelete, apiGet, apiPost, http } from "./client";
import { filenameFrom } from "./reports";
import type { Envelope } from "./types";

export type PayerType = "cash" | "insurance" | "mixed";
export type InsuranceStatus = "not_required" | "pending" | "approved" | "claimed" | "paid" | "rejected";
export type ClaimStatus = "pending" | "submitted" | "approved" | "paid" | "rejected";

export interface InsuranceEvidence {
  media_id: number;
  kind: string;
  label: string;
  filename: string;
  content_type: string;
  url: string;
  source?: string;
}

export interface PatientInsuranceProfile {
  id: number;
  patient_id: number;
  provider: string;
  scheme: string;
  member_no: string;
  policy_no: string;
  relationship: string;
  employer: string;
  valid_from: string | null;
  valid_to: string | null;
  auth_no: string;
  is_default: boolean;
  is_active: boolean;
  notes: string;
  card_front_id: number | null;
  card_back_id: number | null;
  auth_letter_id: number | null;
  card_front_url: string | null;
  card_back_url: string | null;
  auth_letter_url: string | null;
  evidence: InsuranceEvidence[];
  created_at: string;
  updated_at: string;
  patient_name?: string | null;
  patient_username?: string | null;
  patient_phone?: string | null;
  patient_email?: string | null;
}

export interface InsuranceClaim {
  id: number | null;
  account_id: number;
  claim_no: string;
  status: ClaimStatus;
  status_label: string;
  amount_claimed: number;
  amount_approved: number;
  reference: string;
  notes: string;
  submitted_at: string | null;
  submitted_by: number | null;
  approved_at: string | null;
  paid_at: string | null;
  rejected_at: string | null;
  updated_by: number | null;
  updated_at: string | null;
  evidence_ids: number[];
  evidence: InsuranceEvidence[];
}

export interface ClaimEvent {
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

export interface InsuranceBillListItem {
  id: number;
  patient_id: number;
  patient_name: string;
  patient_phone: string;
  patient_email: string;
  kind: string;
  appointment_id: number | null;
  admission_id: number | null;
  status: string;
  payer_type: PayerType;
  insurance_status: InsuranceStatus;
  claim_status: ClaimStatus;
  claim_status_label: string;
  claim_no: string;
  claim_reference: string;
  provider: string;
  scheme: string;
  member_no: string;
  policy_no: string;
  auth_no: string;
  copay_percent: number;
  total: number;
  paid: number;
  balance: number;
  covered_amount: number;
  patient_due_amount: number;
  copay_amount: number;
  pending: number;
  evidence_count: number;
  evidence_reference: string;
  created_at: string;
  updated_at: string;
}

export interface InsuranceBillDetail {
  account: any;
  patient: any;
  appointment: any;
  admission: any;
  insurance: {
    payer_type: PayerType;
    status: InsuranceStatus;
    provider: string;
    scheme: string;
    member_no: string;
    policy_no: string;
    relationship: string;
    employer: string;
    valid_from: string | null;
    valid_to: string | null;
    auth_no: string;
    total: number;
    paid: number;
    copay_percent: number;
    copay_amount: number;
    covered_amount: number;
    patient_due_amount: number;
    patient_balance: number;
    notes: string;
    evidence: InsuranceEvidence[];
    evidence_reference: string;
  };
  claim: InsuranceClaim;
  evidence: InsuranceEvidence[];
  events: ClaimEvent[];
  generated_at: string;
}

export const INSURANCE_PROVIDERS = [
  "NHIF",
  "NSSF",
  "AAR Insurance",
  "Jubilee Insurance",
  "Britam",
  "Strategis",
  "GA Insurance",
  "Sanlam",
  "Alliance Insurance",
  "Metropolitan",
  "ICEA LION",
  "UAP Old Mutual",
  "MGen Tanzania",
  "Maxinsure",
  "ZIC (Zanzibar Insurance Corporation)",
  "ZHSF (Zanzibar Health Services Fund)",
  "Allianz",
  "AXA",
  "Bupa",
  "Cigna",
  "Aetna",
  "UnitedHealthcare",
  "MetLife",
  "Prudential",
  "Now Health International",
  "William Russell",
  "Other",
] as const;
export const PAYER_TYPE_OPTIONS: Array<{ value: PayerType; label: string }> = [
  { value: "cash", label: "Cash" },
  { value: "insurance", label: "Insurance" },
  { value: "mixed", label: "Mixed (insurance + cash)" },
];
export const CLAIM_STATUS_OPTIONS: Array<{ value: ClaimStatus; label: string }> = [
  { value: "pending", label: "Pending" },
  { value: "submitted", label: "Submitted" },
  { value: "approved", label: "Approved" },
  { value: "paid", label: "Paid" },
  { value: "rejected", label: "Rejected" },
];

/* ------------------------------ patient profiles ------------------------------ */

export function listInsuranceProfiles(patientId?: number): Promise<Envelope<PatientInsuranceProfile[]>> {
  return apiGet<PatientInsuranceProfile[]>(
    "/patients/insurance/",
    patientId ? { patient_id: patientId } : undefined,
  );
}

export function listAllInsuranceProfiles(): Promise<Envelope<PatientInsuranceProfile[]>> {
  return apiGet<PatientInsuranceProfile[]>("/patients/insurance/", { scope: "all" });
}

/** POST multipart (evidence files) or JSON to create/update an insurance profile. */
export function saveInsuranceProfile(
  data: FormData | Record<string, unknown>,
): Promise<Envelope<PatientInsuranceProfile>> {
  if (typeof FormData !== "undefined" && data instanceof FormData) {
    return http
      .post<Envelope<PatientInsuranceProfile>>("/patients/insurance/", data, {
        headers: { "Content-Type": "multipart/form-data" },
      })
      .then((r) => r.data);
  }
  return apiPost<PatientInsuranceProfile>("/patients/insurance/", data);
}

export function deleteInsuranceProfile(id: number): Promise<Envelope<{ id: number; deleted: boolean }> | undefined> {
  return apiDelete<{ id: number; deleted: boolean }>(`/patients/insurance/?id=${id}`);
}

/* ------------------------------ visit payer snapshot ------------------------------ */

export function setVisitInsurance(accountId: number, body: Record<string, unknown>): Promise<Envelope<InsuranceBillDetail>> {
  return apiPost<InsuranceBillDetail>("/visit-billing/", { id: accountId, action: "insurance", ...body });
}

/* ------------------------------ claims desk ------------------------------ */

export function listInsuranceBills(params?: { status?: string; search?: string }): Promise<Envelope<InsuranceBillListItem[]>> {
  return apiGet<InsuranceBillListItem[]>("/insurance-bills/", params);
}

export function getInsuranceBill(accountId: number): Promise<Envelope<InsuranceBillDetail>> {
  return apiGet<InsuranceBillDetail>("/insurance-bills/", { account_id: accountId });
}

export function updateInsuranceClaim(
  accountId: number,
  body: Record<string, unknown>,
): Promise<Envelope<InsuranceBillDetail>> {
  return apiPost<InsuranceBillDetail>("/insurance-bills/", { account_id: accountId, ...body });
}

export function logInsuranceClaimAction(
  accountId: number,
  event: string,
  note?: string,
): Promise<Envelope<ClaimEvent>> {
  return apiPost<ClaimEvent>("/insurance-bills/", { account_id: accountId, action: "log", event, note });
}

export function uploadInsuranceClaimEvidence(
  accountId: number,
  file: File,
): Promise<Envelope<InsuranceEvidence>> {
  const form = new FormData();
  form.append("account_id", String(accountId));
  form.append("file", file);
  return http
    .post<Envelope<InsuranceEvidence>>("/insurance-bills/", form, {
      headers: { "Content-Type": "multipart/form-data" },
    })
    .then((r) => r.data);
}

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

function header(headers: unknown, name: string): unknown {
  if (!headers || typeof headers !== "object") return undefined;
  const record = headers as Record<string, unknown>;
  const key = Object.keys(record).find((candidate) => candidate.toLowerCase() === name);
  return key === undefined ? undefined : record[key];
}

async function downloadFrom(url: string, fallbackName: string): Promise<{ filename: string; size: number }> {
  const response = await http.get<Blob>(url, { responseType: "blob" });
  const blob = response.data instanceof Blob ? response.data : new Blob([response.data]);
  const filename = filenameFrom(header(response.headers, "content-disposition"), fallbackName);
  saveBlob(blob, filename);
  return { filename, size: blob.size };
}

export function downloadInsuranceBillPdf(accountId: number): Promise<{ filename: string; size: number }> {
  return downloadFrom(`/insurance-bills/${accountId}/pdf`, `MediBook-Insurance-Claim-${accountId}.pdf`);
}

export function downloadInsuranceBillCsv(accountId: number): Promise<{ filename: string; size: number }> {
  return downloadFrom(`/insurance-bills/${accountId}/csv`, `MediBook-Insurance-Claim-${accountId}.csv`);
}
