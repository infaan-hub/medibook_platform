import { apiDelete, apiGet, apiPatch, apiPost } from "./client";

export function listEquipment() { return apiGet<any[]>("/pharmacy/equipment"); }
export function getEquipment(id: number) { return apiGet<any>("/pharmacy/equipment/" + id); }
export function createEquipment(payload: any) { return apiPost<any>("/pharmacy/equipment", payload); }
export function updateEquipment(id: number, payload: any) { return apiPatch<any>("/pharmacy/equipment/" + id, payload); }
export function deleteEquipment(id: number) { return apiDelete<any>("/pharmacy/equipment/" + id); }
export function addEquipmentStock(id: number, payload: any) { return apiPost<any>("/pharmacy/equipment/" + id + "/stock", payload); }
export function recordEquipmentUsage(id: number, payload: any) { return apiPost<any>("/pharmacy/equipment/" + id + "/usage", payload); }
