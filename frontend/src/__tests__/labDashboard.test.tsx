import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { LabDashboardScreen } from "../screens/lab-dashboard";
import type { LabOrder } from "../api/lab-orders";

const api = vi.hoisted(() => ({
  listLabOrders: vi.fn(),
  updateLabOrder: vi.fn(),
}));

vi.mock("../api/lab-orders", () => api);
vi.mock("../state/app-context", () => ({
  useToast: () => ({ notify: vi.fn() }),
}));
vi.mock("../realtime/socket", () => ({
  useRealtimeSync: vi.fn(),
}));

function order(overrides: Partial<LabOrder>): LabOrder {
  return {
    id: 1,
    patient: 7,
    patient_name: "Amina Juma",
    doctor: 5,
    appointment: null,
    status: "ordered",
    test_name: "Systolic (mmHg)",
    result_due_date: "2026-12-31",
    unit: "mmHg",
    reference_min: 90,
    reference_max: 120,
    result_value: "",
    result_notes: "",
    notes: "",
    flag: null,
    ordered_by: "SALEH HAMID",
    resulted_at: null,
    ordered_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

const rows: LabOrder[] = [
  order({ id: 21, status: "ordered", test_name: "Systolic (mmHg)" }),
  order({ id: 22, status: "in_progress", test_name: "Pulse (bpm)", unit: "bpm" }),
];

function renderScreen(section: "dashboard" | "orders" | "results") {
  return render(
    <MemoryRouter>
      <LabDashboardScreen section={section} />
    </MemoryRouter>
  );
}

beforeEach(() => {
  api.listLabOrders.mockReset();
  api.updateLabOrder.mockReset();
  api.listLabOrders.mockResolvedValue({ data: rows, message: "" });
});

describe("LabDashboardScreen dashboard diagrams", () => {
  it("shows the KPI cards with their diagrams and the analytics charts on /lab/dashboard", async () => {
    renderScreen("dashboard");

    expect(await screen.findByText("Total orders")).toBeInTheDocument();
    for (const label of ["Pending", "Resulted", "Cancelled"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThanOrEqual(2);
    }

    expect(screen.getByText("Order status breakdown")).toBeInTheDocument();
    expect(screen.getByText("Lab workflow")).toBeInTheDocument();
    expect(screen.getByText("Orders received")).toBeInTheDocument();

    expect(
      screen.getByRole("img", { name: "Pending 2, resulted 0, cancelled 0" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "2 total orders: 2 pending, 0 resulted, 0 cancelled" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "Ordered 1, in progress 1, resulted 0" })
    ).toBeInTheDocument();
    expect(screen.getByText("2 in 7 days")).toBeInTheDocument();
  });

  it("keeps the KPI cards and diagrams off /lab/orders", async () => {
    renderScreen("orders");

    expect(await screen.findByText("Lab orders")).toBeInTheDocument();
    expect(screen.queryByText("Total orders")).not.toBeInTheDocument();
    expect(screen.queryByText("Order status breakdown")).not.toBeInTheDocument();
    expect(screen.queryByText("Lab workflow")).not.toBeInTheDocument();
    expect(screen.queryByText("Orders received")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open lab order #21/ })).toHaveAttribute(
      "href",
      "/lab/orders/21"
    );
  });

  it("keeps the KPI cards and diagrams off /lab/results", async () => {
    renderScreen("results");

    expect(await screen.findByText("Result entry / verification")).toBeInTheDocument();
    expect(screen.queryByText("Total orders")).not.toBeInTheDocument();
    expect(screen.queryByText("Order status breakdown")).not.toBeInTheDocument();
  });
});
