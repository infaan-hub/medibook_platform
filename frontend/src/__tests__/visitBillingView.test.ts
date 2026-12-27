import { describe, expect, it } from "vitest";
import { billingDetail, billingList } from "../lib/visit-billing-view";

describe("billing responses", () => {
  const bill = { id: 3, patient_id: 1, charges: [], payments: [], total: 0, paid: 0, balance: 0, percent: 100, pending: 0 };
  it("accepts complete empty bills and lists", () => {
    expect(billingDetail(bill)).toEqual(bill);
    expect(billingList([])).toEqual([]);
  });
  it("rejects missing financial data instead of showing an incorrect balance", () => {
    for (const value of [undefined, null, { ...bill, charges: undefined }, { ...bill, payments: null }, { ...bill, balance: undefined }, { ...bill, charges: [null] }]) {
      expect(() => billingDetail(value)).toThrow();
    }
    expect(() => billingList(undefined)).toThrow();
    expect(() => billingList([null])).toThrow();
    for (const value of [{}, { results: [] }, "[]", false]) {
      expect(() => billingList(value)).toThrow(/incomplete/);
    }
  });
});
