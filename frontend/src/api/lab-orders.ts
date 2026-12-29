/**
 * Lab orders API - tests ordered by doctors, with results (phase 3).
 */
import { apiGet, apiPost, apiPatch, apiDelete } from "./client";
import type { Envelope } from "./types";

export type LabOrderStatus = "ordered" | "in_progress" | "resulted" | "cancelled";

export type LabResultFlag = "low" | "normal" | "high" | "unknown" | null;

export interface LabOrder {
  id: number;
  patient: number;
  patient_name?: string | null;
  patient_username?: string | null;
  patient_phone?: string;
  doctor: number;
  appointment: number | null;
  appointment_date?: string | null;
  appointment_start_time?: string | null;
  appointment_end_time?: string | null;
  appointment_status?: string | null;
  appointment_type?: string | null;
  ipd_admission_id?: number | null;
  status: LabOrderStatus;
  test_name: string;
  result_due_date: string | null;
  unit: string;
  reference_min: number | null;
  reference_max: number | null;
  result_value: string;
  result_notes: string;
  notes: string;
  flag: LabResultFlag;
  ordered_by: string | null;
  resulted_at: string | null;
  sample_status?: string | null;
  sample_collected_at?: string | null;
  sample_collected_by?: number | null;
  ordered_at: string;
  created_at: string;
  updated_at: string;
}

export interface CreateLabOrderPayload {
  patient: number;
  appointment?: number | null;
  ipd_admission?: number | null;
  test_name: string;
  result_due_date: string;
  unit?: string;
  reference_min?: number | null;
  reference_max?: number | null;
  notes?: string;
}

export interface UpdateLabOrderPayload {
  appointment?: number | null;
  status?: LabOrderStatus;
  result_value?: string;
  result_notes?: string;
  notes?: string;
}

/** GET /api/lab-orders/?patient=<id> - orders this doctor placed. */
export function listLabOrders(patientId?: number, ipdAdmissionId?: number): Promise<Envelope<LabOrder[]>> {
  const qs = new URLSearchParams();
  if (patientId) qs.set("patient", String(patientId));
  if (ipdAdmissionId) qs.set("ipd_admission", String(ipdAdmissionId));
  const params = qs.toString();
  return apiGet<LabOrder[]>(`/lab-orders/${params ? `?${params}` : ""}`);
}

/** GET /api/lab-orders/mine/ - the signed-in patient's orders and results. */
export function myLabOrders(): Promise<Envelope<LabOrder[]>> {
  return apiGet<LabOrder[]>("/lab-orders/mine/");
}

/** GET /api/lab-orders/<id>/ - one order with its full details. */
export function getLabOrder(id: number): Promise<Envelope<LabOrder>> {
  return apiGet<LabOrder>(`/lab-orders/${id}/`);
}

/** POST /api/lab-orders/ - doctor orders a test. */
export function createLabOrder(payload: CreateLabOrderPayload): Promise<Envelope<LabOrder>> {
  return apiPost<LabOrder>("/lab-orders/", payload);
}

/** PATCH /api/lab-orders/<id>/ - advance status or record the result. */
export function updateLabOrder(
  id: number,
  payload: UpdateLabOrderPayload
): Promise<Envelope<LabOrder>> {
  return apiPatch<LabOrder>(`/lab-orders/${id}/`, payload);
}

/** DELETE /api/lab-orders/<id>/ - cancel/remove an order. */
export async function deleteLabOrder(id: number): Promise<void> {
  await apiDelete(`/lab-orders/${id}/`);
}
