import { apiDelete, apiGet, apiPatch, apiPost } from "./client";

export function listMedicines(q?: string) {
  return apiGet<any[]>("/medicines" + (q ? "?q=" + encodeURIComponent(q) : ""));
}
export function listCategories() {
  return apiGet<any[]>("/medicines/categories");
}
export function createCategory(payload: any) {
  return apiPost<any>("/medicines/categories", payload);
}
export function createMedicine(payload: any) {
  return apiPost<any>("/medicines", payload);
}
export function getMedicine(id: number) {
  return apiGet<any>("/medicines/" + id);
}
export function updateMedicine(id: number, payload: any) {
  return apiPatch<any>("/medicines/" + id, payload);
}
export function deleteMedicine(id: number) {
  return apiDelete<any>("/medicines/" + id);
}
export function addStock(medicineId: number, payload: any) {
  return apiPost<any>(`/medicines/${medicineId}/stock`, payload);
}
export function listStock(q?: string, lowOnly?: boolean) {
  let url = "/stock";
  if (q) url += "?q=" + encodeURIComponent(q);
  if (lowOnly) url += (url.includes("?") ? "&" : "?") + "low_only=true";
  return apiGet<any[]>(url);
}
export function listMovements() {
  return apiGet<any[]>("/stock/movements");
}
export function adjustStock(payload: any) {
  return apiPost<any>("/stock/adjustments", payload);
}
export function checkout(payload: any) {
  return apiPost<any>("/checkout", payload);
}
