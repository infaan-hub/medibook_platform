import { apiGet, apiPost } from "./client";

export function pharmacyDashboard() { return apiGet<any>("/pharmacy/?scope=dashboard"); }
export function listMedicines(q?: string) { return apiGet<any[]>("/pharmacy/?scope=medicines" + (q ? "&q=" + encodeURIComponent(q) : "")); }
export function saveMedicine(payload:any) { return apiPost<any>("/pharmacy/", { action:"save_medicine", ...payload }); }
export function listInventory() { return apiGet<any[]>("/pharmacy/?scope=inventory"); }
export function saveBatch(payload:any) { return apiPost<any>("/pharmacy/", { action:"save_batch", ...payload }); }
export function listPharmacyPrescriptions() { return apiGet<any[]>("/pharmacy/?scope=prescriptions"); }
export function listDispenses(type?: string) { return apiGet<any[]>("/pharmacy/?scope=dispenses" + (type ? "&type=" + encodeURIComponent(type) : "")); }
export function createDispense(payload:any) { return apiPost<any>("/pharmacy/", { action:"dispense", ...payload }); }
export function listBills() { return apiGet<any[]>("/pharmacy/?scope=bills"); }
export function getBillDetail(id: number) { return apiGet<any>("/pharmacy/?scope=bill&id=" + id); }
export function payBill(payload:any) { return apiPost<any>("/pharmacy/", { action:"pay_bill", ...payload }); }
export function expiryReport() { return apiGet<any>("/pharmacy/?scope=expiry"); }
export function pharmacyReports() { return apiGet<any>("/pharmacy/?scope=reports"); }
export function pharmacyAudit() { return apiGet<any[]>("/pharmacy/?scope=audit"); }

export function pharmacyAction(payload:any) { return apiPost<any>("/pharmacy/", payload); }
