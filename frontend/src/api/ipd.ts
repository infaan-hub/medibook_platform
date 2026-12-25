import { apiGet, apiPost } from "./client";

export type IpdStatus = "admitted" | "discharged";
export type AdmissionType = "emergency" | "walk_in";

export type DischargeRequestStatus = "pending" | "approved" | "rejected" | null;

export interface IpdAdmission {
  id: number;
  admission_number: string;
  patient_mrn: string;
  patient_id: number;
  patient_name: string;
  patient?: any;
  admission_date: string;
  admission_type: AdmissionType;
  referring_doctor_id: number | null;
  referring_doctor_name: string | null;
  referring_doctor?: any;
  bed: string | null;
  room: string | null;
  status: IpdStatus;
  notes: string | null;
  admitted_by_id: number | null;
  discharged_at: string | null;
  discharge_request_status?: DischargeRequestStatus;
  discharge_requested_at?: string | null;
  discharge_requested_by?: number | null;
  discharge_decided_at?: string | null;
  discharge_decided_by?: number | null;
  discharge_decision_note?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdmissiblePatient {
  id: number;
  mrn: string;
  username: string;
  first_name: string;
  last_name: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  gender?: string | null;
  date_of_birth?: string | null;
  blood_group?: string | null;
}

export function listIpdAdmissions(params: { status?: string; q?: string; patient?: number } = {}) {
  const sp = new URLSearchParams();
  if (params.status) sp.set("status", params.status);
  if (params.q) sp.set("q", params.q);
  if (params.patient) sp.set("patient", String(params.patient));
  const qs = sp.toString();
  return apiGet<IpdAdmission[]>(`/ipd/admissions/${qs ? `?${qs}` : ""}`);
}

export function getIpdAdmission(id: number) {
  return apiGet<IpdAdmission>(`/ipd/admissions/?id=${id}`);
}

export function listAdmissiblePatients(q = "", patientId?: number) {
  const sp = new URLSearchParams({ scope: "admissible" });
  if (q.trim()) sp.set("q", q.trim());
  if (patientId) sp.set("patient_id", String(patientId));
  return apiGet<AdmissiblePatient[]>(`/ipd/admissions/?${sp.toString()}`);
}

export function createIpdAdmission(payload: any) {
  return apiPost<IpdAdmission>("/ipd/admissions/", { action: "create", ...payload });
}

export function registerAndAdmitIpdPatient(payload: any) {
  return apiPost<{ patient: any; admission: IpdAdmission }>("/ipd/admissions/", { action: "register_admit", ...payload });
}

export function updateIpdAdmission(id: number, payload: any) {
  return apiPost<IpdAdmission>("/ipd/admissions/", { action: "update", id, ...payload });
}

export function dischargeIpdAdmission(id: number) {
  return apiPost<IpdAdmission>("/ipd/admissions/", { action: "discharge", id });
}

export function requestIpdDischarge(id: number, note?: string) {
  return apiPost<IpdAdmission>("/ipd/admissions/", { action: "request_discharge", id, note });
}

export function approveIpdDischarge(id: number, note?: string) {
  return apiPost<IpdAdmission>("/ipd/admissions/", { action: "approve_discharge", id, note });
}

export function rejectIpdDischarge(id: number, note?: string) {
  return apiPost<IpdAdmission>("/ipd/admissions/", { action: "reject_discharge", id, note });
}

export function listIpdDischargeRequests() {
  return apiGet<IpdAdmission[]>("/ipd/admissions/?scope=discharge_requests");
}
