type Charge = { id: number; quantity: number; unit_price: number | null };
type Payment = { amount: number; request_key: string };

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
      const applied = Math.min(payment.amount, Math.max(0, charge.quantity * charge.unit_price - current));
      paid.set(charge.id, current + applied);
      general += payment.amount - applied;
    } else general += payment.amount;
  }
  for (const charge of ordered) {
    const current = paid.get(charge.id) || 0;
    const applied = Math.min(general, Math.max(0, charge.quantity * (charge.unit_price ?? 0) - current));
    paid.set(charge.id, current + applied);
    general -= applied;
  }
  return paid;
}
