import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { LabOrderDetailScreen } from "../screens/lab-order-detail";
import type { LabOrder } from "../api/lab-orders";

const api = vi.hoisted(() => ({
  getLabOrder: vi.fn(),
  updateLabOrder: vi.fn(),
}));

vi.mock("../api/lab-orders", () => api);
vi.mock("../state/app-context", () => ({
  useToast: () => ({ notify: vi.fn() }),
  useSession: () => ({ user: null }),
}));
vi.mock("../realtime/socket", () => ({
  useRealtimeSync: vi.fn(),
}));

function order(overrides: Partial<LabOrder> = {}): LabOrder {
  const now = new Date().toISOString();
  return {
    id: 2,
    patient: 7,
    patient_name: "Amina Juma",
    patient_username: "amina",
    patient_phone: "+255700000000",
    doctor: 5,
    appointment: null,
    status: "ordered",
    test_name: "Fasting glucose",
    result_due_date: "2026-12-31",
    unit: "mmol/L",
    reference_min: 3.9,
    reference_max: 5.5,
    result_value: "",
    result_notes: "",
    notes: "Fasting 12 hours",
    flag: null,
    ordered_by: "SALEH HAMID",
    resulted_at: null,
    ordered_at: now,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

const oldStamp = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();

function renderDetail() {
  return render(
    <MemoryRouter initialEntries={["/lab/orders/2"]}>
      <Routes>
        <Route path="/lab/orders/:id" element={<LabOrderDetailScreen />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  api.getLabOrder.mockReset();
  api.updateLabOrder.mockReset();
});

describe("LabOrderDetailScreen result confirmation", () => {
  it("enters and confirms a result for the order being viewed", async () => {
    api.getLabOrder.mockResolvedValue({ data: order(), message: "" });
    const confirmed = order({
      status: "resulted",
      result_value: "5.6",
      flag: "high",
      resulted_at: new Date().toISOString(),
    });
    api.updateLabOrder.mockResolvedValue({ data: confirmed, message: "Lab order updated." });

    renderDetail();

    expect(await screen.findByRole("heading", { name: "Fasting glucose" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Result value/), { target: { value: "5.6" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm result" }));

    expect(screen.getByRole("dialog", { name: "Confirm lab result" })).toBeInTheDocument();
    expect(api.updateLabOrder).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Yes, confirm result" }));

    await waitFor(() =>
      expect(api.updateLabOrder).toHaveBeenCalledWith(2, {
        status: "resulted",
        result_value: "5.6",
        result_notes: "",
      })
    );
    expect(await screen.findByRole("heading", { name: "Confirmed result" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Amend result/ })).toBeInTheDocument();
  });

  it("allows amending a result confirmed today", async () => {
    const stamp = new Date().toISOString();
    api.getLabOrder.mockResolvedValue({
      data: order({
        status: "resulted",
        result_value: "5.1",
        result_notes: "Normal",
        flag: "normal",
        resulted_at: stamp,
      }),
      message: "",
    });
    api.updateLabOrder.mockResolvedValue({
      data: order({
        status: "resulted",
        result_value: "5.3",
        result_notes: "Normal",
        flag: "normal",
        resulted_at: stamp,
      }),
      message: "Lab order updated.",
    });

    renderDetail();

    expect(await screen.findByRole("heading", { name: "Confirmed result" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Amend result/ }));

    expect(
      screen.getByRole("heading", { name: "Amend confirmed result" })
    ).toBeInTheDocument();
    const input = screen.getByLabelText(/Result value/);
    expect(input).toHaveValue("5.1");

    fireEvent.change(input, { target: { value: "5.3" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm updated result" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, confirm result" }));

    await waitFor(() =>
      expect(api.updateLabOrder).toHaveBeenCalledWith(2, {
        status: "resulted",
        result_value: "5.3",
        result_notes: "Normal",
      })
    );
    expect(await screen.findByText("5.3 mmol/L")).toBeInTheDocument();
  });

  it("locks a result confirmed on an earlier day and hides Amend result", async () => {
    api.getLabOrder.mockResolvedValue({
      data: order({
        status: "resulted",
        result_value: "6.2",
        result_notes: "Repeat in a week",
        flag: "high",
        resulted_at: oldStamp,
      }),
      message: "",
    });

    renderDetail();

    expect(await screen.findByText("Result locked")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Confirmed result" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Amend result/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Result value/)).not.toBeInTheDocument();
    expect(screen.getByText("6.2 mmol/L")).toBeInTheDocument();
    expect(api.updateLabOrder).not.toHaveBeenCalled();
  });

  it("treats a confirmed result without a confirmation timestamp as locked", async () => {
    api.getLabOrder.mockResolvedValue({
      data: order({
        status: "resulted",
        result_value: "5.1",
        flag: "normal",
        resulted_at: null,
      }),
      message: "",
    });

    renderDetail();

    expect(await screen.findByText("Result locked")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Amend result/ })).not.toBeInTheDocument();
  });
});
