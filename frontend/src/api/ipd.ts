import { apiGet, apiPost } from "./client";

export type IpdStatus = "admitted" | "discharged";
export type AdmissionType = "emergency" | "walk_in";

export type DischargeRequestStatus = "pending" | "pending_doctor" | "pending_reception" | "approved" | "rejected" | "rejected_by_doctor" | "rejected_by_reception" | null;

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

/** Create an IPD appointment (immediate check-in) for an admitted patient's admission. */
export function createIpdAppointment(admissionId: number, payload: any) {
  return apiPost<any>("/ipd/admissions/", { action: "ipd_appointment", id: admissionId, ...payload });
}

/** Create an IPD emergency (assigned to a current/quick doctor) for an admitted patient's admission. */
export function createIpdEmergency(admissionId: number, payload: any) {
  return apiPost<any>("/ipd/admissions/", { action: "ipd_emergency", id: admissionId, ...payload });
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

export function doctorApproveIpdDischarge(id: number, note?: string) {
  return apiPost<IpdAdmission>("/ipd/admissions/", { action: "doctor_approve_discharge", id, note });
}
export function doctorRejectIpdDischarge(id: number, note?: string) {
  return apiPost<IpdAdmission>("/ipd/admissions/", { action: "doctor_reject_discharge", id, note });
}
export function listIpdDischargeRequests() {
  return apiGet<IpdAdmission[]>("/ipd/admissions/?scope=discharge_requests");
}


export interface IpdNursingNote {
  id: number;
  admission_id: number;
  admission_number?: string | null;
  patient_name?: string | null;
  patient_id: number;
  author_id: number;
  author_name: string;
  author_role: string | null;
  note_type: string;
  content: string;
  created_at: string;
}

export function listIpdNursingNotes(admissionId?: number) {
  const qs = admissionId ? `?admission_id=${admissionId}` : "";
  return apiGet<IpdNursingNote[]>(`/ipd/nursing-notes/${qs}`);
}
export function createIpdNursingNote(payload: { admission_id: number; note_type?: string; content: string }) {
  return apiPost<IpdNursingNote>("/ipd/nursing-notes/", payload);
}


export interface IpdNurseTask { id:number; admission_id?:number|null; patient_id?:number|null; title:string; task_type:string; due_at?:string|null; status:string; notes?:string|null; created_at:string; completed_at?:string|null; }
export interface IpdAssessment { id:number; admission_id:number; patient_id:number; author_id:number; template_type:string; data:any; created_at:string; }

export function listIpdNurseTasks(admissionId?:number){ const qs = admissionId ? `?scope=tasks&admission_id=${admissionId}` : "?scope=tasks"; return apiGet<IpdNurseTask[]>(`/ipd/nurse/${qs}`); }
export function createIpdNurseTask(payload:any){ return apiPost<IpdNurseTask>("/ipd/nurse/", { action:"create_task", ...payload }); }
export function updateIpdNurseTask(id:number, payload:any){ return apiPost<IpdNurseTask>("/ipd/nurse/", { action:"update_task", id, ...payload }); }

export function listIpdAssessments(admissionId:number){ return apiGet<IpdAssessment[]>(`/ipd/nurse/?scope=assessments&admission_id=${admissionId}`); }
export function createIpdAssessment(payload:any){ return apiPost<IpdAssessment>("/ipd/nurse/", { action:"create_assessment", ...payload }); }

export function collectLabSample(labOrderId:number, status="collected"){ return apiPost<any>("/ipd/nurse/", { action:"collect_sample", lab_order_id: labOrderId, status }); }

export interface IpdTreatmentTask { id:number; admission_id:number|null; patient_id:number; patient_name:string; doctor_name:string|null; diagnosis:string; treatment_notes:string; doctor_description:string; prescription:string; prescription_notes:string; follow_up_date?:string|null; follow_up_notes?:string; created_at:string; completed:boolean; task_key:string; }
export function listTreatmentTasks(){ return apiGet<IpdTreatmentTask[]>("/ipd/nurse/?scope=treatment_tasks"); }
export function getTreatmentTask(treatmentId:number){ return apiGet<IpdTreatmentTask>(`/ipd/nurse/?scope=treatment_task&treatment_id=${treatmentId}`); }
export function completeTreatmentTask(payload:{ treatment_id:number; admission_id:number }){ return apiPost<any>("/ipd/nurse/", { action:"complete_treatment_task", ...payload }); }
