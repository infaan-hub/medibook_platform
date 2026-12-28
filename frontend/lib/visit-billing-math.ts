export function summarizeBill(account: { charges: Array<{ quantity: number; unit_price: number | null }>; payments: Array<{ amount: number; allocations?: Array<{ amount: number }> }> }) {
  const pending = account.charges.filter(c => c.unit_price === null).length;
  const total = account.charges.reduce((sum, c) => sum + c.quantity * (c.unit_price ?? 0), 0);
  const hasAllocations = account.payments.some((p: any) => Array.isArray(p.allocations));
  const allocated = hasAllocations
    ? account.payments.reduce((sum, p: any) => sum + ((p.allocations || []) as Array<{ amount: number }>).reduce((n, a) => n + Number(a.amount || 0), 0), 0)
    : account.payments.reduce((sum, p) => sum + p.amount, 0);
  const paid = Math.min(total, allocated);
  const percent = total ? Math.min(100, Math.floor(paid / total * 100)) : 0;
  return { total, paid, balance: Math.max(0, total - paid), pending, percent, payment_status: pending ? "pricing_pending" : !account.charges.length ? "no_charges" : paid >= total ? "paid" : paid > 0 ? "partial" : "unpaid" };
}
