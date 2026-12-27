import { apiGet, apiPost } from "./client";

export interface WalkInQueueItem {
  queue_number: number;
  id: number;
  status: string;
  appointment_type: string;
  start_time: string;
  end_time: string;
  reason: string;
  notes: string;
  checked_in_at?: string | null;
  patient_name?: string;
  doctor_name?: string;
  doctor?: { id: number; user?: { first_name: string; last_name: string } };
  patient?: { id: number; first_name: string; last_name: string; phone?: string };
}

export function getWalkInQueue() {
  return apiGet<WalkInQueueItem[]>("/reception/walkin/");
}

export function searchReceptionPatients(q: string) {
  return apiGet<any[]>(`/reception/patients/?q=${encodeURIComponent(q)}`);
}

export function searchUnassignedWalkInPatients(q = "", patientId?: number) {
  return apiGet<any[]>("/reception/patients/", { q, unassigned: "1", ...(patientId ? { patient_id: patientId } : {}) });
}

export function registerWalkInPatient(payload: any) {
  return apiPost<any>("/reception/patients/", payload);
}

export function createWalkIn(payload: any) {
  return apiPost<any>("/reception/walkin/", payload);
}
