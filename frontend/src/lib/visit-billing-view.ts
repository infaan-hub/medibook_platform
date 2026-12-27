export function billingList(value: unknown): any[] {
  if (!Array.isArray(value) || value.some(item => !item || typeof item !== "object" || item.id == null)) {
    throw new Error("The billing response was incomplete. Please retry.");
  }
  return value;
}

export function billingDetail(value: unknown): any {
  if (!value || typeof value !== "object") throw new Error("The bill could not be loaded. Please retry.");
  const bill = value as Record<string, any>;
  if (bill.id == null || bill.patient_id == null || !Array.isArray(bill.charges) || !Array.isArray(bill.payments) ||
      bill.charges.some((c: any) => !c || c.id == null) || bill.payments.some((p: any) => !p || p.id == null) ||
      [bill.total, bill.paid, bill.balance, bill.percent, bill.pending].some(n => n == null || !Number.isFinite(Number(n)))) {
    throw new Error("The bill response was incomplete. Please retry before making changes.");
  }
  return bill;
}
