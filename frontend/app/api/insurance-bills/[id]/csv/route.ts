import { badRequest, handler } from "@/lib/route";
import { unauthorized } from "@/lib/errors";
import { getInsuranceBill, logInsuranceClaimAction } from "@/services/insurance.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function csvCell(value: unknown): string {
  const s = value == null ? "" : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(rows: unknown[][]): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export const GET = handler(async ({ user, params }) => {
  if (!user) throw unauthorized();
  const id = Number(params.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw badRequest("Invalid account ID.");
  const data = await getInsuranceBill(user, id);
  const patient = data.patient || ({} as any);
  const invoice = data.insurance || ({} as any);
  const claim = data.claim || ({} as any);
  const account = data.account || ({} as any);
  const patientName = [patient.first_name, patient.last_name].filter(Boolean).join(" ") || patient.username || `Patient #${account.patient_id}`;
  const charges = Array.isArray(account.charges) ? account.charges : [];

  const header = [
    "claim_no",
    "account_id",
    "visit_kind",
    "claim_status",
    "insurance_status",
    "payer_type",
    "patient_id",
    "patient_name",
    "patient_phone",
    "provider",
    "scheme",
    "member_no",
    "policy_no",
    "relationship",
    "employer",
    "auth_no",
    "copay_percent",
    "charge_id",
    "charge_category",
    "charge_label",
    "quantity",
    "unit_price",
    "charge_total",
    "charge_covered",
    "charge_patient_due",
    "total",
    "covered_amount",
    "patient_due_amount",
    "copay_amount",
    "patient_paid",
    "patient_balance",
    "claim_reference",
    "evidence_reference",
    "generated_at",
  ];

  const base = [
    claim.claim_no ?? "",
    account.id ?? "",
    account.kind ?? "",
    claim.status_label ?? claim.status ?? "",
    invoice.status ?? "",
    invoice.payer_type ?? "",
    patient.id ?? account.patient_id ?? "",
    patientName,
    patient.phone ?? "",
    invoice.provider ?? "",
    invoice.scheme ?? "",
    invoice.member_no ?? "",
    invoice.policy_no ?? "",
    invoice.relationship ?? "",
    invoice.employer ?? "",
    invoice.auth_no ?? "",
    invoice.copay_percent ?? 0,
  ];
  const totals = [
    account.total ?? invoice.total ?? 0,
    invoice.covered_amount ?? 0,
    invoice.patient_due_amount ?? 0,
    invoice.copay_amount ?? 0,
    invoice.paid ?? 0,
    invoice.patient_balance ?? 0,
    claim.reference ?? "",
    invoice.evidence_reference ?? "",
  ];
  const generatedAt = data.generated_at || new Date().toISOString();

  const rows: unknown[][] = [header];
  if (charges.length === 0) {
    rows.push([
      ...base,
      "",
      "",
      "(no charges)",
      "",
      "",
      "",
      "",
      "",
      ...totals,
      generatedAt,
    ]);
  } else {
    for (const c of charges) {
      rows.push([
        ...base,
        c.id ?? "",
        c.category ?? "",
        c.label ?? "",
        c.quantity ?? "",
        c.unit_price ?? "",
        c.total ?? "",
        c.insurance_covered ?? "",
        c.patient_due ?? "",
        ...totals,
        generatedAt,
      ]);
    }
  }

  await logInsuranceClaimAction(user, id, "downloaded", "Insurance claim CSV downloaded").catch(() => null);
  const safeClaim = String(claim.claim_no || `bill-${id}`).replace(/[^a-zA-Z0-9-]+/g, "-");
  const filename = `MediBook-Insurance-Claim-${safeClaim}.csv`;
  return new Response(toCsv(rows), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
