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
  it("opens a bill and returns to the list without rendering detail as a list", async () => {
    const summary = { id: 3, patient_id: 1, kind: "OPD", status: "open", total: 100, paid: 0, balance: 100, percent: 0, pending: 0, payment_status: "unpaid" };
    api.get.mockImplementation(async (url: string) => ({
      data: url.includes("?id=") ? { ...summary, charges: [], payments: [] } : [summary],
    }));
    render(<MemoryRouter initialEntries={["/billing/visits"]}>
      <Routes>
        <Route path="/billing/visits" element={<VisitBillingScreen />} />
        <Route path="/billing/visits/:id" element={<VisitBillingScreen />} />
      </Routes>
    </MemoryRouter>);
    fireEvent.click(await screen.findByRole("link", { name: /Patient #1/ }));
    expect(await screen.findByText("OPD bill #3")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: /back to visit billing/i }));
    expect(await screen.findByRole("link", { name: /Patient #1/ })).toBeTruthy();
  });
});
