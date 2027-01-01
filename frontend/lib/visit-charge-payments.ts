type Charge = { id: number; quantity: number; unit_price: number | null; adjustment_amount?: number | null };
type Payment = { amount: number; request_key: string };

export type Allocation = { payment_id: number; charge_id: number; amount: number };

function payableAmount(charge: Charge): number {
  const gross = charge.quantity * (charge.unit_price ?? 0);
  return Math.max(0, gross - Math.min(gross, Math.max(0, Number(charge.adjustment_amount || 0))));
}

/**
 * Plan a new payment against outstanding charges without changing prior allocations.
 * `capFor` optionally limits how much of each charge the patient can pay (the
 * patient-due/copay share on insured visits); when omitted the full charge
 * total is payable (cash behaviour).
 */
export function planAllocations(
  charges: Charge[],
  allocations: Allocation[],
  amount: number,
  targetId?: number | null,
  capFor?: (charge: Charge) => number,
) {
  const used = new Map<number, number>();
  for (const a of allocations) used.set(a.charge_id, (used.get(a.charge_id) || 0) + a.amount);
  let remaining = amount;
  const result: Array<{ charge_id: number; amount: number }> = [];
  for (const c of [...charges].sort((a, b) => a.id - b.id)) {
    if (remaining <= 0 || c.unit_price == null || (targetId != null && c.id !== targetId)) continue;
    const cap = capFor ? capFor(c) : payableAmount(c);
    const applied = Math.min(remaining, Math.max(0, cap - (used.get(c.id) || 0)));
    if (applied > 0) { result.push({ charge_id: c.id, amount: applied }); remaining -= applied; }
  }
  return { allocations: result, remaining };
}

export function allocatedByCharge(allocations: Allocation[]) {
  const result = new Map<number, number>();
  for (const a of allocations) result.set(a.charge_id, (result.get(a.charge_id) || 0) + a.amount);
  return result;
}

/** Apply explicitly targeted payments first, then distribute visit payments in charge order. */
export function chargePayments(charges: Charge[], payments: Payment[]) {
  const ordered = [...charges].sort((a, b) => a.id - b.id);
  const paid = new Map(ordered.map(c => [c.id, 0]));
  let general = 0;
  for (const payment of payments) {
    const target = /^charge_(\d+)_/.exec(payment.request_key);
    const charge = target && ordered.find(c => c.id === Number(target[1]));
    if (charge && charge.unit_price !== null) {
      const current = paid.get(charge.id) || 0;
      const applied = Math.min(payment.amount, Math.max(0, payableAmount(charge) - current));
      paid.set(charge.id, current + applied);
      general += payment.amount - applied;
    } else general += payment.amount;
  }
  for (const charge of ordered) {
    const current = paid.get(charge.id) || 0;
    const applied = Math.min(general, Math.max(0, payableAmount(charge) - current));
    paid.set(charge.id, current + applied);
    general -= applied;
  }
  return paid;
}
