import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
  visitAccount: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
  patientInsuranceProfile: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    updateMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  insuranceClaim: { upsert: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  insuranceClaimEvent: { create: vi.fn(), findMany: vi.fn() },
  mediaFile: { findMany: vi.fn(), findUnique: vi.fn(), delete: vi.fn() },
  user: { findUnique: vi.fn(), findMany: vi.fn() },
  appointment: { findUnique: vi.fn() },
  ipdAdmission: { findUnique: vi.fn() },
}));

const media = vi.hoisted(() => ({
  uploadImage: vi.fn(),
  deleteMediaIfUnreferenced: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ prisma: db }));
vi.mock("@/lib/media/uploadImage", () => media);

import {
  applyDefaultInsuranceToAccount,
  configureVisitInsuranceTx,
  deletePatientInsurance,
  logInsuranceClaimAction,
  savePatientInsurance,
  updateInsuranceClaim,
} from "@/services/insurance.service";

const reception = { id: 12, role: "reception", first_name: "Recep", last_name: "One" } as any;
const patient = { id: 42, role: "patient", first_name: "Pat", last_name: "Ient" } as any;
const doctor = { id: 15, role: "doctor", first_name: "Doc", last_name: "Tor" } as any;

const profile = {
  id: 7,
  patient_id: 42,
  provider: "NHIF",
  scheme: "NHIF Supercover",
  member_no: "MEM-1",
  policy_no: "POL-1",
  relationship: "self",
  employer: "Ministry",
  valid_from: new Date("2026-01-01T00:00:00.000Z"),
  valid_to: new Date("2030-12-31T00:00:00.000Z"),
  auth_no: "PRE-1",
  is_default: true,
  is_active: true,
  notes: "",
  card_front_id: 5,
  card_back_id: null,
  auth_letter_id: null,
  card_front: { filename: "card.jpg", contentType: "image/jpeg" },
  card_back: null,
  auth_letter: null,
  created_at: new Date("2026-01-01T00:00:00.000Z"),
  updated_at: new Date("2026-01-01T00:00:00.000Z"),
};

function ledger(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    patient_id: 42,
    kind: "OPD",
    status: "open",
    appointment_id: null,
    admission_id: null,
    payer_type: "insurance",
    insurance_status: "pending",
    insurance_profile_id: 7,
    insurance_copay_percent: 20,
    insurance_provider: "NHIF",
    insurance_scheme: "NHIF Supercover",
    insurance_member_no: "MEM-1",
    insurance_policy_no: "POL-1",
    insurance_relationship: "self",
    insurance_employer: "Ministry",
    insurance_valid_from: new Date("2026-01-01T00:00:00.000Z"),
    insurance_valid_to: new Date("2030-12-31T00:00:00.000Z"),
    insurance_auth_no: "AUTH-1",
    insurance_notes: "",
    insurance_media_ids: [5],
    insurance_evidence: [
      {
        media_id: 5,
        kind: "card_front",
        label: "Insurance card (front)",
        filename: "card.jpg",
        content_type: "image/jpeg",
        url: "/media/5",
      },
    ],
    charges: [
      {
        id: 1,
        source_key: "consultation:1",
        category: "consultation",
        label: "Consultation",
        quantity: 1,
        unit_price: 10000,
      },
    ],
    payments: [],
    ...overrides,
  };
}

function cashAccount(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    patient_id: 42,
    payer_type: "cash",
    insurance_profile_id: null,
    insurance_status: "not_required",
    insurance_updated_at: null,
    insurance_updated_by: null,
    insurance_copay_percent: 0,
    insurance_notes: "",
    insurance_provider: "",
    insurance_scheme: "",
    insurance_member_no: "",
    insurance_policy_no: "",
    insurance_relationship: "self",
    insurance_employer: "",
    insurance_valid_from: null,
    insurance_valid_to: null,
    insurance_auth_no: "",
    insurance_media_ids: [],
    insurance_evidence: [],
    charges: [{ id: 1, quantity: 1, unit_price: 10000 }],
    payments: [],
    ...overrides,
  };
}

const testClaimState: { current: any } = { current: null };

const claimRow = {
  id: 10,
  account_id: 1,
  claim_no: "IC-000001",
  status: "pending",
  amount_claimed: 8000,
  amount_approved: 0,
  reference: "",
  notes: "",
  evidence_ids: [],
  evidence: [],
  submitted_at: null,
  submitted_by: null,
  approved_at: null,
  paid_at: null,
  rejected_at: null,
  updated_by: null,
  updated_at: null,
};

function mockClaimEvents() {
  const events: any[] = [];
  db.insuranceClaimEvent.create.mockImplementation(({ data }: any) => {
    const event = { id: events.length + 1, ...data, created_at: new Date() };
    events.push(event);
    return event;
  });
  db.insuranceClaimEvent.findMany.mockImplementation(async () => events);
  return events;
}

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation((fn: any) => fn(db));
  db.$queryRaw.mockResolvedValue([]);
  db.visitAccount.update.mockResolvedValue({});
  db.visitAccount.findMany.mockResolvedValue([]);
  db.patientInsuranceProfile.updateMany.mockResolvedValue({ count: 1 });
  db.insuranceClaim.upsert.mockResolvedValue(claimRow);
  db.insuranceClaim.updateMany.mockResolvedValue({ count: 1 });
  db.insuranceClaim.update.mockImplementation(({ data }: any) => ({ ...claimRow, ...data }));
  db.appointment.findUnique.mockResolvedValue(null);
  db.ipdAdmission.findUnique.mockResolvedValue(null);
  db.user.findUnique.mockResolvedValue({
    id: 42,
    first_name: "Pat",
    last_name: "Ient",
    username: "pat",
    email: "pat@example.com",
    phone: "0700000000",
    patient: { gender: "female", date_of_birth: null, blood_group: "O+" },
  });
  db.user.findMany.mockResolvedValue([
    { id: 12, first_name: "Recep", last_name: "One", username: "recep" },
  ]);
  mockClaimEvents();
  media.deleteMediaIfUnreferenced.mockResolvedValue(undefined);
});

describe("patient insurance profiles", () => {
  it("auto-fills a new visit from the patient's default active profile", async () => {
    db.visitAccount.findUnique
      .mockResolvedValueOnce(cashAccount())
      .mockResolvedValueOnce(ledger());
    db.patientInsuranceProfile.findFirst.mockResolvedValue(profile);

    await expect(applyDefaultInsuranceToAccount(db, 1)).resolves.toBe(true);

    expect(db.visitAccount.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: expect.objectContaining({
        payer_type: "insurance",
        insurance_profile_id: 7,
        insurance_provider: "NHIF",
        insurance_scheme: "NHIF Supercover",
        insurance_member_no: "MEM-1",
        insurance_policy_no: "POL-1",
        insurance_auth_no: "PRE-1",
        insurance_media_ids: [5],
        insurance_status: "pending",
      }),
    });
    expect(db.insuranceClaim.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ account_id: 1, amount_claimed: 8000, status: "pending" }),
      }),
    );
    expect(db.insuranceClaimEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: "created", status: "pending" }),
    });
  });

  it("does not auto-fill expired profiles", async () => {
    db.visitAccount.findUnique.mockResolvedValue(cashAccount());
    db.patientInsuranceProfile.findFirst.mockResolvedValue({
      ...profile,
      valid_to: new Date("2020-01-01T00:00:00.000Z"),
    });

    await expect(applyDefaultInsuranceToAccount(db, 1)).resolves.toBe(false);
    expect(db.visitAccount.update).not.toHaveBeenCalled();
  });

  it("preserves an explicit cash payer choice", async () => {
    db.visitAccount.findUnique.mockResolvedValue(
      cashAccount({ insurance_updated_at: new Date("2026-12-31T00:00:00.000Z") }),
    );

    await expect(applyDefaultInsuranceToAccount(db, 1)).resolves.toBe(false);
    expect(db.patientInsuranceProfile.findFirst).not.toHaveBeenCalled();
    expect(db.visitAccount.update).not.toHaveBeenCalled();
  });

  it("creates a profile with exclusive default and validation", async () => {
    db.patientInsuranceProfile.count.mockResolvedValue(1);
    const created = {
      ...profile,
      id: 8,
      provider: "AAR",
      member_no: "AAR-1",
      scheme: "AAR Family",
      is_default: true,
    };
    db.patientInsuranceProfile.create.mockResolvedValue(created);
    db.patientInsuranceProfile.findMany.mockResolvedValue([created]);

    const saved = await savePatientInsurance(patient, {
      fields: {
        provider: "AAR",
        member_no: "AAR-1",
        scheme: "AAR Family",
        policy_no: "P-2",
        relationship: "self",
        is_default: "true",
        valid_to: "2030-12-31",
      },
    });

    expect(db.patientInsuranceProfile.updateMany).toHaveBeenCalledWith({
      where: { patient_id: 42 },
      data: { is_default: false },
    });
    expect(db.patientInsuranceProfile.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        patient_id: 42,
        provider: "AAR",
        member_no: "AAR-1",
        is_default: true,
      }),
      include: expect.any(Object),
    });
    expect(saved).toMatchObject({ id: 8, provider: "AAR", member_no: "AAR-1", is_default: true });
  });

  it("rejects missing required profile fields", async () => {
    await expect(
      savePatientInsurance(patient, { fields: { provider: "", member_no: "" } }),
    ).rejects.toThrow();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("stops a patient managing another patient's profile", async () => {
    db.patientInsuranceProfile.findUnique.mockResolvedValue({ ...profile, patient_id: 99 });
    await expect(
      savePatientInsurance(patient, { id: 7, fields: { provider: "X", member_no: "Y" } }),
    ).rejects.toThrow(/own insurance/);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("promotes another default and cleans unreferenced evidence on delete", async () => {
    db.patientInsuranceProfile.findUnique.mockResolvedValue({
      ...profile,
      is_default: true,
      card_front_id: 5,
      card_back_id: 6,
      auth_letter_id: null,
    });
    db.patientInsuranceProfile.findFirst.mockResolvedValue({ ...profile, id: 3 });

    await expect(deletePatientInsurance(patient, 7)).resolves.toEqual({ id: 7, deleted: true });

    expect(db.patientInsuranceProfile.delete).toHaveBeenCalledWith({ where: { id: 7 } });
    expect(db.patientInsuranceProfile.update).toHaveBeenCalledWith({
      where: { id: 3 },
      data: { is_default: true },
    });
    expect(media.deleteMediaIfUnreferenced).toHaveBeenCalledWith(5);
    expect(media.deleteMediaIfUnreferenced).toHaveBeenCalledWith(6);
  });
});

describe("visit insurance snapshot", () => {
  it("snapshots the selected profile onto the visit account", async () => {
    db.visitAccount.findUnique
      .mockResolvedValueOnce(cashAccount())
      .mockResolvedValueOnce(ledger());
    db.patientInsuranceProfile.findUnique.mockResolvedValue(profile);

    await configureVisitInsuranceTx(db, reception, 1, {
      payer_type: "insurance",
      insurance_profile_id: 7,
      insurance_auth_no: "AUTH-9",
      insurance_copay_percent: 20,
      insurance_notes: "Covered",
    });

    expect(db.patientInsuranceProfile.findUnique).toHaveBeenCalledWith({
      where: { id: 7 },
      include: expect.any(Object),
    });
    expect(db.visitAccount.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: expect.objectContaining({
        payer_type: "insurance",
        insurance_profile_id: 7,
        insurance_provider: "NHIF",
        insurance_member_no: "MEM-1",
        insurance_auth_no: "AUTH-9",
        insurance_copay_percent: 20,
        insurance_notes: "Covered",
        insurance_status: "pending",
      }),
    });
  });

  it("does not rewrite an old visit snapshot when the profile changes later", async () => {
    const bill = ledger({ insurance_provider: "Original Insurer", insurance_member_no: "OLD-MEM" });
    db.visitAccount.findUnique.mockResolvedValueOnce(bill).mockResolvedValueOnce(bill);

    await configureVisitInsuranceTx(db, reception, 1, { copay_percent: 10 });

    expect(db.patientInsuranceProfile.findUnique).not.toHaveBeenCalled();
    expect(db.patientInsuranceProfile.findFirst).not.toHaveBeenCalled();
    expect(db.visitAccount.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: expect.objectContaining({
        insurance_provider: "Original Insurer",
        insurance_member_no: "OLD-MEM",
        insurance_copay_percent: 10,
      }),
    });
  });

  it("rejects a profile that belongs to a different patient", async () => {
    db.visitAccount.findUnique.mockResolvedValue(cashAccount());
    db.patientInsuranceProfile.findUnique.mockResolvedValue({ ...profile, patient_id: 99 });

    await expect(
      configureVisitInsuranceTx(db, reception, 1, {
        payer_type: "insurance",
        insurance_profile_id: 7,
      }),
    ).rejects.toThrow(/valid insurance profile/);
    expect(db.visitAccount.update).not.toHaveBeenCalled();
  });
});

describe("insurance claim workflow", () => {
  it("updates claim status, mirrors it on the account and records an audit event", async () => {
    testClaimState.current = { ...claimRow };
    db.insuranceClaim.upsert.mockImplementation(async () => testClaimState.current);
    db.insuranceClaim.update.mockImplementation(({ data }: any) => {
      testClaimState.current = { ...testClaimState.current, ...data };
      return testClaimState.current;
    });
    db.visitAccount.findUnique.mockImplementation(async () => ({
      ...ledger(),
      insurance_claim: testClaimState.current,
    }));

    const result = await updateInsuranceClaim(reception, 1, {
      status: "submitted",
      reference: "NHIF-555",
      event_note: "Sent to NHIF",
    });

    expect(db.insuranceClaim.update).toHaveBeenCalledWith({
      where: { account_id: 1 },
      data: expect.objectContaining({
        status: "submitted",
        reference: "NHIF-555",
        amount_claimed: 8000,
        submitted_by: 12,
      }),
    });
    expect(db.visitAccount.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: expect.objectContaining({ insurance_status: "claimed", insurance_updated_by: 12 }),
    });
    expect(db.insuranceClaimEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: "submitted", status: "submitted", note: "Sent to NHIF" }),
    });
    expect(result.claim).toMatchObject({ status: "submitted", reference: "NHIF-555" });
    expect(result.events[0]).toMatchObject({
      action: "submitted",
      status: "submitted",
      actor_name: "Recep One",
    });
  });

  it("restricts claim status changes to billing roles", async () => {
    await expect(updateInsuranceClaim(doctor, 1, { status: "approved" })).rejects.toThrow(/billing staff/);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("only attaches claim evidence uploaded for the same patient", async () => {
    db.visitAccount.findUnique.mockResolvedValue({
      ...ledger(),
      insurance_claim: { ...claimRow },
    });
    db.mediaFile.findMany.mockResolvedValue([
      { id: 55, filename: "receipt.pdf", contentType: "application/pdf" },
    ]);

    await updateInsuranceClaim(reception, 1, {
      status: "submitted",
      evidence_ids: [55, 99],
    });

    expect(db.mediaFile.findMany).toHaveBeenCalledWith({
      where: { id: { in: [55, 99] }, owner_id: 42 },
      select: { id: true, filename: true, contentType: true },
    });
    expect(db.insuranceClaim.update).toHaveBeenCalledWith({
      where: { account_id: 1 },
      data: expect.objectContaining({
        evidence_ids: [55],
        evidence: [
          expect.objectContaining({
            media_id: 55,
            filename: "receipt.pdf",
            kind: "claim_evidence",
          }),
        ],
      }),
    });
  });

  it("allows audit-only log events but not spoofed claim status events", async () => {
    await expect(logInsuranceClaimAction(reception, 1, "paid", "spoofed")).rejects.toThrow();
    await expect(logInsuranceClaimAction(reception, 1, "submitted")).rejects.toThrow();

    db.visitAccount.findUnique.mockResolvedValue({
      ...ledger(),
      insurance_claim: { ...claimRow, status: "submitted" },
    });

    const event = await logInsuranceClaimAction(reception, 1, "printed", "Printed claim form");
    expect(event).toMatchObject({
      action: "printed",
      status: "submitted",
      note: "Printed claim form",
      actor_name: "Recep One",
    });
  });

  it("forbids unlocking a cash visit through the claims desk", async () => {
    db.visitAccount.findUnique.mockResolvedValue(cashAccount());
    await expect(
      updateInsuranceClaim(reception, 1, { status: "submitted" }),
    ).rejects.toThrow(/not an insurance visit/);
  });
});
