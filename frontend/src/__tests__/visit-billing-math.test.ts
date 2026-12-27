import { describe, expect, it } from "vitest";
import { summarizeBill } from "../../lib/visit-billing-math";

describe("visit billing totals", () => {
  it("calculates a deposit and outstanding balance", () => {
    expect(summarizeBill({ charges: [{ quantity: 2, unit_price: 15000 }, { quantity: 1, unit_price: 20000 }], payments: [{ amount: 20000 }] }))
      .toMatchObject({ total: 50000, paid: 20000, balance: 30000, percent: 40, payment_status: "partial" });
  });
  it("keeps unpriced charges pending even when the known balance is paid", () => {
    expect(summarizeBill({ charges: [{ quantity: 1, unit_price: 1000 }, { quantity: 1, unit_price: null }], payments: [{ amount: 1000 }] }))
      .toMatchObject({ pending: 1, payment_status: "pricing_pending" });
  });
  it("reports a fully settled bill", () => {
    expect(summarizeBill({ charges: [{ quantity: 1, unit_price: 5000 }], payments: [{ amount: 5000 }] }))
      .toMatchObject({ balance: 0, percent: 100, payment_status: "paid" });
  });
});
