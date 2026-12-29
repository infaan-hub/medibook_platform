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

describe("visit billing summary with pending charges", () => {
  it("shows unpriced lab charges as pending instead of a zero amount", async () => {
    const detail = {
      id: 5, patient_id: 10, kind: "OPD", status: "open", total: 30000, paid: 0, balance: 30000,
      percent: 0, pending: 1, payment_status: "pricing_pending",
      patient: { id: 10, first_name: "Test", last_name: "Patient", username: "test" },
      charges: [
        { id: 13, source_key: "consultation:9", category: "consultation", label: "Consultation", quantity: 1, unit_price: 30000, total: 30000, paid: 0, balance: 30000, delivery_status: "recorded" },
        { id: 14, source_key: "lab_order:5", category: "lab", label: "Complete Blood Count (CBC)", quantity: 1, unit_price: null, total: null, paid: 0, balance: null, delivery_status: "pricing_pending" },
      ],
      payments: [],
    };
    api.get.mockImplementation(async (url: string) => ({ data: url.includes("?id=") ? detail : [] }));
    render(<MemoryRouter initialEntries={["/billing/visits/5"]}>
      <Routes>
        <Route path="/billing/visits/:id" element={<VisitBillingScreen />} />
      </Routes>
    </MemoryRouter>);
    expect(await screen.findByText("OPD bill #5")).toBeTruthy();
    expect(await screen.findByText("Total excludes 1 pending charge(s).")).toBeTruthy();
    expect(screen.getByText("Pending (1 unpriced)")).toBeTruthy();
    expect(screen.getByText("Tests fee")).toBeTruthy();
  });
});
