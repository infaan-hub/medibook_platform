import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PatientInsuranceSettings } from "../components/PatientInsuranceSettings";
import {
  ReceptionInsuranceBillDetailScreen,
  ReceptionInsuranceBillsScreen,
} from "../screens/reception-insurance-bills";
import { PatientInsuranceScreen } from "../screens/patient-insurance";

const api = vi.hoisted(() => ({
  listInsuranceProfiles: vi.fn(),
  saveInsuranceProfile: vi.fn(),
  deleteInsuranceProfile: vi.fn(),
  setVisitInsurance: vi.fn(),
  listInsuranceBills: vi.fn(),
  getInsuranceBill: vi.fn(),
  updateInsuranceClaim: vi.fn(),
  logInsuranceClaimAction: vi.fn(),
  uploadInsuranceClaimEvidence: vi.fn(),
  downloadInsuranceBillPdf: vi.fn(),
  downloadInsuranceBillCsv: vi.fn(),
  apiGet: vi.fn(),
  INSURANCE_PROVIDERS: ["NHIF", "AAR", "Jubilee", "Other"],
  CLAIM_STATUS_OPTIONS: [
    { value: "pending", label: "Pending" },
    { value: "submitted", label: "Submitted" },
    { value: "approved", label: "Approved" },
    { value: "paid", label: "Paid" },
    { value: "rejected", label: "Rejected" },
  ],
}));

vi.mock("../api/insurance", () => api);
vi.mock("../api/client", () => ({ apiGet: api.apiGet }));
vi.mock("../lib/files", () => ({ downloadMediaFile: vi.fn(), openMediaFile: vi.fn() }));
vi.mock("../state/app-context", () => ({
  useSession: () => ({
    user: { id: 12, role: "reception", first_name: "Recep", last_name: "One" },
  }),
  useToast: () => ({ notify: vi.fn() }),
}));

const evidence = {
  media_id: 5,
  kind: "card_front",
  label: "Insurance card (front)",
  filename: "card.jpg",
  content_type: "image/jpeg",
  url: "/media/5",
  source: "visit",
};

const profile = {
  id: 7,
  patient_id: 42,
  provider: "NHIF",
  scheme: "Supercover",
  member_no: "MEM-1",
  policy_no: "POL-1",
  relationship: "self",
  employer: "Ministry",
  valid_from: "2026-01-01",
  valid_to: "2030-12-31",
  auth_no: "PRE-1",
  is_default: true,
  is_active: true,
  notes: "",
  card_front_id: 5,
  card_back_id: null,
  auth_letter_id: null,
  card_front_url: "/media/5",
  card_back_url: null,
  auth_letter_url: null,
  evidence: [evidence],
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

const row = {
  id: 1,
  patient_id: 42,
  patient_name: "Pat Ient",
  patient_phone: "0700000000",
  patient_email: "pat@example.com",
  kind: "OPD",
  appointment_id: null,
  admission_id: null,
  status: "open",
  payer_type: "insurance",
  insurance_status: "claimed",
  claim_status: "submitted",
  claim_status_label: "Submitted",
  claim_no: "IC-000001",
  claim_reference: "NHIF-555",
  provider: "NHIF",
  scheme: "Supercover",
  member_no: "MEM-1",
  policy_no: "POL-1",
  auth_no: "AUTH-1",
  copay_percent: 20,
  total: 10000,
  paid: 0,
  balance: 2000,
  covered_amount: 8000,
  patient_due_amount: 2000,
  copay_amount: 2000,
  pending: 0,
  evidence_count: 1,
  evidence_reference: "Insurance card (front): card.jpg (media #5)",
  created_at: "2027-01-01T09:00:00.000Z",
  updated_at: "2027-01-01T10:00:00.000Z",
};

const detail = {
  account: {
    id: 1,
    patient_id: 42,
    kind: "OPD",
    status: "open",
    payer_type: "insurance",
    insurance_status: "claimed",
    total: 10000,
    paid: 0,
    balance: 2000,
    pending: 0,
    payment_status: "partial",
    covered_amount: 8000,
    patient_due_amount: 2000,
    copay_amount: 2000,
    charges: [
      {
        id: 11,
        label: "Consultation",
        category: "consultation",
        quantity: 1,
        unit_price: 10000,
        total: 10000,
        insurance_covered: 8000,
        patient_due: 2000,
        patient_paid: 0,
        patient_balance: 2000,
        balance: 10000,
        delivery_status: "recorded",
      },
    ],
    payments: [],
  },
  patient: {
    id: 42,
    first_name: "Pat",
    last_name: "Ient",
    username: "pat",
    email: "pat@example.com",
    phone: "0700000000",
    patient: { gender: "female", date_of_birth: null, blood_group: "O+" },
  },
  appointment: null,
  admission: null,
  insurance: {
    payer_type: "insurance",
    status: "claimed",
    provider: "NHIF",
    scheme: "Supercover",
    member_no: "MEM-1",
    policy_no: "POL-1",
    relationship: "self",
    employer: "Ministry",
    valid_from: "2026-01-01",
    valid_to: "2030-12-31",
    auth_no: "AUTH-1",
    total: 10000,
    paid: 0,
    copay_percent: 20,
    copay_amount: 2000,
    covered_amount: 8000,
    patient_due_amount: 2000,
    patient_balance: 2000,
    notes: "",
    evidence: [evidence],
    evidence_reference: "Insurance card (front): card.jpg (media #5)",
  },
  claim: {
    id: 10,
    account_id: 1,
    claim_no: "IC-000001",
    status: "submitted",
    status_label: "Submitted",
    amount_claimed: 8000,
    amount_approved: 0,
    reference: "NHIF-555",
    notes: "",
    submitted_at: "2027-01-01T10:00:00.000Z",
    submitted_by: 12,
    approved_at: null,
    paid_at: null,
    rejected_at: null,
    updated_by: 12,
    updated_at: "2027-01-01T10:00:00.000Z",
    evidence_ids: [5],
    evidence: [evidence],
  },
  evidence: [evidence],
  events: [
    {
      id: 1,
      claim_id: 10,
      account_id: 1,
      action: "submitted",
      status: "submitted",
      note: "Sent to NHIF",
      actor_id: 12,
      actor_role: "reception",
      actor_name: "Recep One",
      created_at: "2027-01-01T10:00:00.000Z",
    },
  ],
  generated_at: "2027-01-01T10:05:00.000Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  api.listInsuranceProfiles.mockResolvedValue({ data: [profile] });
  api.apiGet.mockResolvedValue({ data: [] });
  api.listInsuranceBills.mockResolvedValue({ data: [row] });
  api.getInsuranceBill.mockResolvedValue({ data: detail });
  api.logInsuranceClaimAction.mockResolvedValue({
    data: {
      id: 2,
      claim_id: 10,
      account_id: 1,
      action: "viewed",
      status: "submitted",
      note: "Opened insurance bill / claim form.",
      actor_id: 12,
      actor_role: "reception",
      actor_name: "Recep One",
      created_at: "2027-01-01T10:06:00.000Z",
    },
  });
});

describe("patient insurance settings", () => {
  it("uses the standard responsive header actions with the primary action last", async () => {
    const { container } = render(
      <MemoryRouter>
        <PatientInsuranceScreen />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "Insurance", level: 1 })).toBeTruthy();
    const actions = container.querySelector(".admin-header-actions");
    expect(Array.from(actions?.querySelectorAll("a") ?? []).map((link) => link.textContent?.trim()))
      .toEqual(["Back to profile", "Add insurance"]);
    expect(actions?.lastElementChild?.classList.contains("admin-primary-button")).toBe(true);
    expect(actions?.firstElementChild?.classList.contains("admin-outline-button")).toBe(true);
    expect(container.querySelector(".patient-insurance-page")).toBeTruthy();
  });

  it("lists saved profiles with evidence and opens the add form", async () => {
    render(<PatientInsuranceSettings />);

    expect(await screen.findByText("NHIF")).toBeTruthy();
    expect(screen.getByText(/Member MEM-1/)).toBeTruthy();
    expect(screen.getByText("Default")).toBeTruthy();
    expect(screen.getByText("Insurance card (front)")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /add insurance/i }));
    expect(screen.getByLabelText(/Insurer \/ provider/i)).toBeTruthy();
    expect(screen.getByLabelText(/Member \/ policy holder number/i)).toBeTruthy();
  });
});

describe("reception insurance bills desk", () => {
  it("renders the claims queue with autofilled totals and a link to the claim", async () => {
    render(
      <MemoryRouter initialEntries={["/reception/insurance-bills"]}>
        <ReceptionInsuranceBillsScreen />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Pat Ient")).toBeTruthy();
    expect(screen.getByText("IC-000001")).toBeTruthy();
    expect(screen.getByText("Ref: NHIF-555")).toBeTruthy();
    const link = screen.getByRole("link", { name: "Open claim" });
    expect(link.getAttribute("href")).toBe("/reception/insurance-bills/1");
  });

  it("renders the autofilled claim form, charges, evidence, audit trail and logs the view", async () => {
    render(
      <MemoryRouter initialEntries={["/reception/insurance-bills/1"]}>
        <Routes>
          <Route path="/reception/insurance-bills/:id" element={<ReceptionInsuranceBillDetailScreen />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "Insurance bill / claim" })).toBeTruthy();
    expect(screen.getByText("Consultation")).toBeTruthy();
    expect(screen.getByText("Insurance card (front)")).toBeTruthy();
    expect(screen.getByText("Update claim status")).toBeTruthy();
    expect(screen.getByText("Audit trail")).toBeTruthy();
    expect(screen.getByText("Sent to NHIF")).toBeTruthy();

    await waitFor(() => {
      expect(api.logInsuranceClaimAction).toHaveBeenCalledWith(
        1,
        "viewed",
        "Opened insurance bill / claim form.",
      );
    });
  });
});
