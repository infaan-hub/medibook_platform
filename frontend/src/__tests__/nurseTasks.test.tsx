import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { NurseTasksScreen } from "../screens/nurse-worklist";
import { NurseVitalTaskScreen } from "../screens/nurse-vital-task";
import type { LabOrder } from "../api/lab-orders";

const ipdApi = vi.hoisted(() => ({
  collectLabSample: vi.fn(),
  createIpdNurseTask: vi.fn(),
  listIpdAdmissions: vi.fn(),
  listIpdNurseTasks: vi.fn(),
  listTreatmentTasks: vi.fn(),
  updateIpdNurseTask: vi.fn(),
  getIpdAdmission: vi.fn(),
}));

const labApi = vi.hoisted(() => ({
  listLabOrders: vi.fn(),
  getLabOrder: vi.fn(),
}));

const vitalsApi = vi.hoisted(() => ({
  createVital: vi.fn(),
}));

vi.mock("../api/ipd", () => ipdApi);
vi.mock("../api/lab-orders", () => labApi);
vi.mock("../api/vitals", () => vitalsApi);
vi.mock("../state/app-context", () => ({
  useToast: () => ({ notify: vi.fn() }),
}));
vi.mock("../realtime/socket", () => ({
  useRealtimeSync: vi.fn(),
}));

function order(overrides: Partial<LabOrder> = {}): LabOrder {
  const now = new Date().toISOString();
  return {
    id: 6,
    patient: 7,
    patient_name: "Amina Juma",
    patient_username: "amina",
    patient_phone: "+255700000000",
    doctor: 5,
    appointment: 9,
    appointment_date: "2026-12-29",
    appointment_start_time: "09:00:00",
    appointment_end_time: "09:30:00",
    appointment_status: "accepted",
    appointment_type: "NORMAL",
    ipd_admission_id: null,
    status: "ordered",
    test_name: "Glucose (mg/dL)",
    result_due_date: "2026-12-30",
    unit: "mg/dL",
    reference_min: 70,
    reference_max: 140,
    result_value: "",
    result_notes: "",
    notes: "",
    flag: null,
    ordered_by: "Asha Moshi",
    resulted_at: null,
    sample_status: null,
    sample_collected_at: null,
    sample_collected_by: null,
    ordered_at: now,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

beforeEach(() => {
  Object.values(ipdApi).forEach((mock) => mock.mockReset());
  Object.values(labApi).forEach((mock) => mock.mockReset());
  Object.values(vitalsApi).forEach((mock) => mock.mockReset());
  ipdApi.listIpdNurseTasks.mockResolvedValue({ data: [], message: "" });
  ipdApi.listIpdAdmissions.mockResolvedValue({
    data: [{ id: 4, patient_id: 7, patient_name: "Juma Ali" }],
    message: "",
  });
  ipdApi.listTreatmentTasks.mockResolvedValue({ data: [], message: "" });
  ipdApi.collectLabSample.mockResolvedValue({ data: null, message: "" });
  ipdApi.getIpdAdmission.mockResolvedValue({ data: null, message: "" });
});

describe("NurseTasksScreen pending vital orders", () => {
  it("shows doctor-ordered vitals for online appointments and IPD without dropping Unicode test names", async () => {
    const onlineOrder = order();
    const ipdOrder = order({
      id: 8,
      patient_name: "Juma Ali",
      appointment: null,
      appointment_date: null,
      appointment_start_time: null,
      appointment_end_time: null,
      appointment_status: null,
      appointment_type: null,
      ipd_admission_id: 4,
      test_name: "SpO₂ (%)",
    });
    const ordinaryLab = order({ id: 10, test_name: "CBC" });
    labApi.listLabOrders.mockResolvedValue({
      data: [onlineOrder, ipdOrder, ordinaryLab],
      message: "",
    });

    render(
      <MemoryRouter>
        <NurseTasksScreen />
      </MemoryRouter>
    );

    expect(await screen.findByText("Glucose (mg/dL)")).toBeInTheDocument();
    expect(screen.getByText("SpO₂ (%)")).toBeInTheDocument();
    expect(screen.queryByText("CBC")).not.toBeInTheDocument();
    expect(screen.getByText("2 pending")).toBeInTheDocument();
    expect(labApi.listLabOrders).toHaveBeenCalledWith();

    const onlineRow = screen.getByText("Glucose (mg/dL)").closest("tr")!;
    expect(within(onlineRow).getByText("Amina Juma")).toBeInTheDocument();
    expect(within(onlineRow).getByText("Online appointment")).toBeInTheDocument();
    expect(within(onlineRow).getByRole("link", { name: "Open" })).toHaveAttribute(
      "href",
      "/nursing/vital-task/6"
    );

    const ipdRow = screen.getByText("SpO₂ (%)").closest("tr")!;
    expect(within(ipdRow).getByRole("link", { name: "Juma Ali" })).toHaveAttribute(
      "href",
      "/nurse/ipd/4"
    );
    expect(within(ipdRow).getByText("IPD admission #4")).toBeInTheDocument();
    expect(within(ipdRow).getByRole("link", { name: "Open" })).toHaveAttribute(
      "href",
      "/nursing/vital-task/8?admission=4"
    );
  });
});

function renderVitalTask(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/nursing/vital-task/:id" element={<NurseVitalTaskScreen />} />
        <Route path="/nurse/tasks" element={<div>Tasks page</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("NurseVitalTaskScreen", () => {
  it("loads an online-appointment vital order by id and records vitals against the appointment", async () => {
    labApi.getLabOrder.mockResolvedValue({ data: order(), message: "" });
    vitalsApi.createVital.mockResolvedValue({
      data: { id: 31 },
      message: "Vitals recorded.",
    });

    renderVitalTask("/nursing/vital-task/6");

    expect(
      await screen.findByRole("heading", { name: "Doctor vital order" })
    ).toBeInTheDocument();
    expect(labApi.getLabOrder).toHaveBeenCalledWith(6);
    expect(screen.getAllByText("Glucose (mg/dL)").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Online appointment/).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText("Glucose (mg/dL)"), {
      target: { value: "95" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Save vitals / handoff to doctor" })
    );

    await waitFor(() =>
      expect(vitalsApi.createVital).toHaveBeenCalledWith(
        expect.objectContaining({
          patient: 7,
          appointment: 9,
          ipd_admission: null,
          glucose_mg_dl: 95,
          notes: expect.stringContaining("Doctor order: Glucose (mg/dL)"),
        })
      )
    );
    await waitFor(() =>
      expect(ipdApi.collectLabSample).toHaveBeenCalledWith(6, "collected")
    );
    expect(await screen.findByText("Tasks page")).toBeInTheDocument();
  });

  it("passes the IPD admission from the order so nurse-recorded vitals resolve the doctor", async () => {
    labApi.getLabOrder.mockResolvedValue({
      data: order({
        id: 8,
        appointment: null,
        appointment_date: null,
        appointment_start_time: null,
        appointment_end_time: null,
        appointment_status: null,
        appointment_type: null,
        ipd_admission_id: 4,
        test_name: "Temperature (°C)",
      }),
      message: "",
    });
    vitalsApi.createVital.mockResolvedValue({
      data: { id: 32 },
      message: "Vitals recorded.",
    });

    renderVitalTask("/nursing/vital-task/8");

    expect(
      await screen.findByRole("heading", { name: "Doctor vital order" })
    ).toBeInTheDocument();
    expect(screen.getAllByText(/IPD admission #4/).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText("Temperature (C)"), {
      target: { value: "37.1" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Save vitals / handoff to doctor" })
    );

    await waitFor(() =>
      expect(vitalsApi.createVital).toHaveBeenCalledWith(
        expect.objectContaining({
          patient: 7,
          appointment: null,
          ipd_admission: 4,
          temperature_c: 37.1,
        })
      )
    );
    expect(await screen.findByText("Tasks page")).toBeInTheDocument();
  });

  it("rejects a non-vital lab order rather than showing a vital form", async () => {
    labApi.getLabOrder.mockResolvedValue({
      data: order({ test_name: "CBC" }),
      message: "",
    });

    renderVitalTask("/nursing/vital-task/10");

    expect(
      await screen.findByText("This lab order is not a vital test.")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Save vitals / handoff to doctor" })
    ).not.toBeInTheDocument();
  });
});
