import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { VisitBillingScreen } from "../screens/visit-billing";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("../api/client", () => ({ apiGet: api.get, apiPost: api.post }));
vi.mock("../state/app-context", () => ({
  useSession: () => ({ user: { role: "coordinator" } }),
  useToast: () => ({ notify: vi.fn() }),
}));
vi.mock("../api/queue", () => ({ checkIn: vi.fn() }));

describe("visit billing navigation", () => {
  it("opens a bill by selecting its row without a separate view-bills button", async () => {
    const bills = [
      { id: 3, patient_id: 1, patient_name: "Patient #1", kind: "OPD", status: "open", gross_total: 100, total: 100, adjustments: 0, paid: 0, patient_paid: 0, insurer_paid: 0, insurer_receivable: 0, balance: 100, percent: 0, pending: 0, payment_status: "unpaid" },
      { id: 4, patient_id: 1, patient_name: "Patient #1", kind: "IPD", admission_id: 7, status: "closed", gross_total: 200, total: 200, adjustments: 0, paid: 50, patient_paid: 50, insurer_paid: 0, insurer_receivable: 150, balance: 0, percent: 25, pending: 0, payment_status: "insurance_receivable" },
    ];
    api.get.mockImplementation(async (url: string) => ({
      data: url.includes("?id=")
        ? { ...bills.find((bill) => url.includes(`id=${bill.id}`)), patient: {}, charges: [], payments: [] }
        : bills,
    }));
    render(<MemoryRouter initialEntries={["/billing/visits"]}>
      <Routes>
        <Route path="/billing/visits" element={<VisitBillingScreen basePath="/billing/visits" />} />
        <Route path="/billing/visits/:id" element={<VisitBillingScreen basePath="/billing/visits" />} />
      </Routes>
    </MemoryRouter>);
    expect(await screen.findByRole("link", { name: /Bill #4/ })).toBeTruthy();
    expect(api.get).toHaveBeenCalledWith("/visit-billing/?scope=all");
    expect(screen.queryByRole("button", { name: "View bills" })).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: /Bill #4/ }));
    expect(await screen.findByText("IPD bill #4")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: /back to visit billing/i }));
    fireEvent.keyDown(await screen.findByRole("link", { name: /Bill #4/ }), { key: "Enter" });
    expect(await screen.findByText("IPD bill #4")).toBeTruthy();
  });
});
