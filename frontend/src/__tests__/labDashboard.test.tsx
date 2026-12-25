import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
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

const todayStamp = new Date().toISOString();
const oldStamp = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();

const rows: LabOrder[] = [
  order({ id: 21, status: "ordered", test_name: "Systolic (mmHg)" }),
  order({
    id: 22,
    status: "in_progress",
    test_name: "Pulse (bpm)",
    unit: "bpm",
    result_value: "",
  }),
  order({
    id: 23,
    status: "resulted",
    test_name: "Fasting glucose",
    unit: "mmol/L",
    reference_min: 3.9,
    reference_max: 5.5,
    result_value: "5.1",
    result_notes: "Normal",
    flag: "normal",
    resulted_at: todayStamp,
  }),
  order({
    id: 24,
    status: "resulted",
    test_name: "Haemoglobin",
    unit: "g/dL",
    reference_min: 12,
    reference_max: 17,
    result_value: "13.5",
    result_notes: "Stable",
    flag: "normal",
    resulted_at: oldStamp,
  }),
];

function renderScreen(section: "dashboard" | "orders" | "results" | "all") {
  return render(
    <MemoryRouter>
      <LabDashboardScreen section={section} />
    </MemoryRouter>
  );
}

function renderDoctorResult(id: number) {
  return render(
    <MemoryRouter initialEntries={[`/doctor/lab-results/${id}`]}>
      <Routes>
        <Route path="/doctor/lab-results/:id" element={<LabDashboardScreen section="results" />} />
      </Routes>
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

    expect(await screen.findByText("Order status breakdown")).toBeInTheDocument();
    expect(screen.queryByText("Total orders")).not.toBeInTheDocument();
    for (const label of ["Pending", "Resulted", "Cancelled"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThanOrEqual(2);
    }

    expect(screen.getByText("Lab workflow")).toBeInTheDocument();
    expect(screen.getByText("Orders received")).toBeInTheDocument();

    expect(
      screen.getByRole("img", { name: "Ordered 1, in progress 1, resulted 2" })
    ).toBeInTheDocument();
    expect(screen.getByText("4 in 7 days")).toBeInTheDocument();
  });

  it("shows all lab orders (pending and confirmed) in one list for section all", async () => {
    renderScreen("all");

    expect(await screen.findByText("Lab orders")).toBeInTheDocument();
    expect(screen.getByText("Order status breakdown")).toBeInTheDocument();
    expect(screen.getByText("Lab workflow")).toBeInTheDocument();
    expect(screen.getByText("Orders received")).toBeInTheDocument();

    expect(screen.getByText("Systolic (mmHg)")).toBeInTheDocument();
    expect(screen.getByText("Pulse (bpm)")).toBeInTheDocument();
    expect(screen.getByText("Fasting glucose")).toBeInTheDocument();
    expect(screen.getByText("Haemoglobin")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open lab order #24/ })).toHaveAttribute(
      "href",
      "/lab/orders/24"
    );
  });

  it("keeps the KPI cards and diagrams off /lab/orders and lists only unconfirmed orders", async () => {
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
    expect(screen.getByRole("link", { name: /Open lab order #22/ })).toHaveAttribute(
      "href",
      "/lab/orders/22"
    );
    expect(screen.queryByText("Fasting glucose")).not.toBeInTheDocument();
    expect(screen.queryByText("Haemoglobin")).not.toBeInTheDocument();
    expect(screen.getByText("2 orders")).toBeInTheDocument();
  });

  it("keeps the KPI cards and diagrams off /lab/results and lists every confirmed result", async () => {
    renderScreen("results");

    expect(await screen.findByText("Confirmed lab results")).toBeInTheDocument();
    expect(screen.queryByText("Total orders")).not.toBeInTheDocument();
    expect(screen.queryByText("Order status breakdown")).not.toBeInTheDocument();
    expect(screen.queryByText("Lab workflow")).not.toBeInTheDocument();
    expect(screen.queryByText("Orders received")).not.toBeInTheDocument();
    expect(screen.queryByText("Result entry / verification")).not.toBeInTheDocument();

    expect(screen.getByRole("article", { name: "Confirmed result for lab order #23" })).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Confirmed result for lab order #24" })).toBeInTheDocument();
    expect(screen.queryByText("Systolic (mmHg)")).not.toBeInTheDocument();
    expect(screen.queryByText("Pulse (bpm)")).not.toBeInTheDocument();
    expect(screen.getByText("2 results")).toBeInTheDocument();
  });

  it("allows inline amendment only for results confirmed today and locks older results", async () => {
    renderScreen("results");

    const todayCard = await screen.findByRole("article", {
      name: "Confirmed result for lab order #23",
    });
    expect(within(todayCard).getByText("Editable today only")).toBeInTheDocument();
    expect(
      within(todayCard).getByRole("button", { name: /Amend result/ })
    ).toBeInTheDocument();
    expect(within(todayCard).queryByText("Result locked")).not.toBeInTheDocument();

    const oldCard = screen.getByRole("article", {
      name: "Confirmed result for lab order #24",
    });
    expect(within(oldCard).getByText("Locked")).toBeInTheDocument();
    expect(within(oldCard).getByText("Result locked")).toBeInTheDocument();
    expect(within(oldCard).queryByRole("button", { name: /Amend result/ })).not.toBeInTheDocument();
    expect(within(oldCard).getByText("13.5 g/dL")).toBeInTheDocument();
  });

  it("saves an amended same-day result from /lab/results", async () => {
    const updated = order({
      ...rows[2],
      result_value: "5.4",
      resulted_at: todayStamp,
    });
    api.updateLabOrder.mockResolvedValue({ data: updated, message: "Lab order updated." });

    renderScreen("results");
    const todayCard = await screen.findByRole("article", {
      name: "Confirmed result for lab order #23",
    });

    fireEvent.click(within(todayCard).getByRole("button", { name: /Amend result/ }));

    const input = screen.getByLabelText(/Result value/);
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save updated result" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Enter the result value before saving."
    );
    expect(api.updateLabOrder).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "5.4" } });
    fireEvent.click(screen.getByRole("button", { name: "Save updated result" }));

    await waitFor(() =>
      expect(api.updateLabOrder).toHaveBeenCalledWith(23, {
        status: "resulted",
        result_value: "5.4",
        result_notes: "Normal",
      })
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Save updated result" })).not.toBeInTheDocument()
    );
    expect(await screen.findByText("5.4 mmol/L")).toBeInTheDocument();
  });
});

describe("LabDashboardScreen doctor result route", () => {
  it("keeps KPIs off /doctor/lab-results/:id and keeps pending orders editable", async () => {
    renderDoctorResult(22);

    expect(await screen.findByText("Pulse (bpm)")).toBeInTheDocument();
    expect(screen.queryByText("Total orders")).not.toBeInTheDocument();
    expect(screen.queryByText("Order status breakdown")).not.toBeInTheDocument();
    expect(screen.queryByText("Confirmed lab results")).not.toBeInTheDocument();

    const status = screen.getByLabelText("Status") as HTMLSelectElement;
    expect(status).not.toBeDisabled();
    expect(status.value).toBe("in_progress");
    expect(screen.getByLabelText(/Result value/)).toBeEnabled();
    expect(screen.getByRole("button", { name: "Save result" })).toBeInTheDocument();
  });

  it("lets a doctor amend a same-day confirmed result but locks the status", async () => {
    renderDoctorResult(23);

    expect(
      await screen.findByRole("heading", { name: "Amend confirmed result" })
    ).toBeInTheDocument();
    expect(screen.queryByText("Total orders")).not.toBeInTheDocument();
    expect((screen.getByLabelText("Status") as HTMLSelectElement).disabled).toBe(true);
    expect(screen.getByLabelText(/Result value/)).toBeEnabled();
    expect(screen.getByRole("button", { name: "Save updated result" })).toBeInTheDocument();
    expect(screen.queryByText("Result locked")).not.toBeInTheDocument();
  });

  it("shows a locked summary instead of a form for an older confirmed result", async () => {
    renderDoctorResult(24);

    expect(await screen.findByText("Result locked")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Confirmed result" })).toBeInTheDocument();
    expect(screen.queryByText("Total orders")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Result value/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save/ })).not.toBeInTheDocument();
    expect(screen.getByText("13.5 g/dL")).toBeInTheDocument();
  });
});
