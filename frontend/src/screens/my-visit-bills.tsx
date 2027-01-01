import { useEffect, useState } from "react";
import { ArrowLeft, Shield } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { apiGet } from "../api/client";
import { VisitReceipts, formatTsh } from "../components/VisitReceipts";
import { billingDetail, billingList } from "../lib/visit-billing-view";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";

const INSURANCE_STATUS_LABELS: Record<string, string> = {
  not_required: "Not required",
  pending: "Pending",
  approved: "Approved",
  claimed: "Claim submitted",
  paid: "Paid",
  rejected: "Rejected",
};

function payerLabel(value: unknown): string {
  const v = String(value ?? "cash").toLowerCase();
  if (v === "insurance") return "Insurance";
  if (v === "mixed") return "Mixed (insurance + cash)";
  return "Cash (self-pay)";
}

function insuranceStatusLabel(value: unknown): string {
  return INSURANCE_STATUS_LABELS[String(value ?? "not_required").toLowerCase()] || "Not required";
}

function isInsuredPayer(value: unknown): boolean {
  const v = String(value ?? "cash").toLowerCase();
  return v === "insurance" || v === "mixed";
}

export function MyVisitBillsScreen({ receipts = false }: { receipts?: boolean }) {
  const { id } = useParams();
  return <MyVisitBillsContent key={id ?? "list"} id={id} receipts={receipts} />;
}

function MyVisitBillsContent({ id, receipts }: { id?: string; receipts: boolean }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setData(null); setError("");
    apiGet<any>("/visit-billing/", { scope: "mine", ...(id ? { id } : {}) })
      .then(r => { if (active) setData(id ? billingDetail(r.data) : billingList(r.data)); })
      .catch(e => { if (active) setError(e.message || "Could not load bills."); });
    return () => { active = false; };
  }, [id]);

  if (error) return <div className="admin-workspace"><ErrorState message={error} /></div>;
  if (!data) return <div className="admin-workspace"><Skeleton lines={6} /></div>;

  if (id) {
    const charges = Array.isArray(data.charges) ? data.charges : [];
    const insurance = data.insurance || {};
    const claim = data.claim || null;
    const insured = isInsuredPayer(insurance.payer_type ?? data.payer_type);
    const total = Number(insurance.total ?? data.total ?? 0);
    const covered = Number(insurance.covered_amount ?? data.covered_amount ?? 0);
    const patientDue = Number(insurance.patient_due_amount ?? data.patient_due_amount ?? 0);
    const paid = Number(insurance.paid ?? data.paid ?? 0);
    const balance = Number(insurance.patient_balance ?? data.balance ?? 0);
    const copayPercent = Number(insurance.copay_percent ?? data.copay_percent ?? 0);
    return <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Patient</p>
          <h1>{data.kind} bill #{data.id}</h1>
          <p>{data.admission_id ? `Admission #${data.admission_id}` : `Appointment #${data.appointment_id}`}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Link to="/my/bills" className="treat-back-btn"><ArrowLeft size={16} /> Back to my bills</Link></div>
      </div>

      <div className="admin-dashboard-grid">
        <Card className="admin-metric"><span className="admin-metric__label">Total</span><strong style={{ fontSize: "1.1rem" }}>{formatTsh(total)}</strong></Card>
        {insured && (
          <Card className="admin-metric" style={{ borderLeft: "4px solid #0d9488" }}>
            <span className="admin-metric__label">Insurance covered</span>
            <strong style={{ fontSize: "1.1rem" }}>{formatTsh(covered)}</strong>
          </Card>
        )}
        {insured && (
          <Card className="admin-metric" style={{ borderLeft: "4px solid #f59e0b" }}>
            <span className="admin-metric__label">Patient due{copayPercent > 0 ? ` (${copayPercent}% copay)` : ""}</span>
            <strong style={{ fontSize: "1.1rem" }}>{formatTsh(patientDue)}</strong>
          </Card>
        )}
        <Card className="admin-metric"><span className="admin-metric__label">Paid</span><strong style={{ fontSize: "1.1rem" }}>{formatTsh(paid)}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__label">Balance</span><strong style={{ fontSize: "1.1rem" }}>{formatTsh(balance)}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__label">Status</span><strong style={{ fontSize: "1.1rem" }}>{data.payment_status} - {data.percent}%</strong></Card>
      </div>

      {insured && (
        <Card className="card--fit" style={{ marginTop: 16 }}>
          <div className="med-detail__header">
            <div className="med-detail__title-row">
              <div className="med-detail__avatar"><Shield size={24} /></div>
              <div>
                <h2 className="med-detail__title">Insurance coverage</h2>
                <p className="med-detail__subtitle">
                  {payerLabel(insurance.payer_type)}
                  {insurance.provider ? ` - ${insurance.provider}` : ""}
                  {insurance.scheme ? ` - ${insurance.scheme}` : ""}
                </p>
              </div>
            </div>
          </div>
          <div className="admin-dashboard-grid">
            <div><span className="admin-metric__label">Insurer</span><div><strong>{insurance.provider || "-"}</strong></div></div>
            <div><span className="admin-metric__label">Scheme / plan</span><div><strong>{insurance.scheme || "-"}</strong></div></div>
            <div><span className="admin-metric__label">Member no.</span><div><strong>{insurance.member_no || "-"}</strong></div></div>
            <div><span className="admin-metric__label">Policy no.</span><div><strong>{insurance.policy_no || "-"}</strong></div></div>
            <div><span className="admin-metric__label">Authorization / pre-approval</span><div><strong>{insurance.auth_no || "-"}</strong></div></div>
            <div><span className="admin-metric__label">Coverage status</span><div><strong>{insuranceStatusLabel(insurance.status)}</strong></div></div>
            <div><span className="admin-metric__label">Copay</span><div><strong>{copayPercent}% ({formatTsh(patientDue)})</strong></div></div>
            <div><span className="admin-metric__label">Claim</span><div><strong>{claim ? `${claim.status_label || claim.status}${claim.claim_no ? ` - ${claim.claim_no}` : ""}${claim.reference ? ` - Ref: ${claim.reference}` : ""}` : "Not started"}</strong></div></div>
            {insurance.valid_to && <div><span className="admin-metric__label">Valid until</span><div><strong>{String(insurance.valid_to).slice(0, 10)}</strong></div></div>}
            {insurance.employer && <div><span className="admin-metric__label">Employer / sponsor</span><div><strong>{insurance.employer}</strong></div></div>}
          </div>
          {insurance.notes && <p className="page__subtitle" style={{ marginTop: 12 }}>{insurance.notes}</p>}
          <p className="page__subtitle" style={{ marginTop: 12, marginBottom: 0 }}>
            The insurance share ({formatTsh(covered)}) is billed to your insurer. You only pay the patient due amount ({formatTsh(patientDue)}).
          </p>
        </Card>
      )}

      {data.pending > 0 && <Card style={{ borderLeft: "4px solid #f59e0b", marginTop: 16 }}><p style={{ margin: 0 }}>{data.pending} charge(s) are awaiting pricing.</p></Card>}

      <Card className="admin-table-card" style={{ marginTop: 16 }}>
        <div className="admin-card-heading"><div><h2>Charges</h2><p>Charge details for this bill.</p></div></div>
        {charges.length === 0 ? <EmptyState title="No charges" description="No charges recorded yet." /> : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>{insured ? (<tr><th>Charge</th><th>Category</th><th>Qty</th><th>Amount</th><th>Insurance covered</th><th>Patient due</th><th>Paid</th><th>Balance</th><th>Status</th></tr>) : (<tr><th>Charge</th><th>Category</th><th>Qty</th><th>Amount</th><th>Paid</th><th>Balance</th><th>Status</th></tr>)}</thead>
              <tbody>{charges.map((c:any)=> (
                <tr key={c.id}>
                  <td>{c.label}{(c.items || []).map((item: any, i: number) => <div key={i} style={{ fontSize: 12, color: "#64748b" }}>{item.name} x {item.quantity} - {formatTsh(item.total)}</div>)}</td>
                  <td>{c.category || "-"}</td>
                  <td>{c.quantity}</td>
                  <td>{c.unit_price == null ? "Pending" : formatTsh(c.unit_price * c.quantity)}</td>
                  {insured && <td>{formatTsh(Number(c.insurance_covered ?? 0))}</td>}
                  {insured && <td>{formatTsh(Number(c.patient_due ?? 0))}</td>}
                  <td>{formatTsh(Number(insured ? (c.patient_paid ?? c.paid ?? 0) : (c.paid ?? 0)))}</td>
                  <td>{insured ? formatTsh(Number(c.patient_balance ?? 0)) : (c.balance == null ? "Pending" : formatTsh(c.balance))}</td>
                  <td style={{ textTransform: "capitalize" }}>{String(c.delivery_status || "recorded").replace(/_/g, " ")}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>

      <div style={{ marginTop: 16 }}>
        <VisitReceipts payments={Array.isArray(data.payments) ? data.payments : []} charges={data.charges} accountId={data.id} patientId={data.patient_id} balance={data.balance} />
      </div>
    </div>;
  }

  const rows: any[] = receipts ? (data as any[]).filter(b => b.paid > 0) : data;
  return <div className="admin-workspace">
    <div className="admin-page-header">
      <div>
        <p className="admin-eyebrow">Patient</p>
        <h1>{receipts ? "My receipts" : "My bills"}</h1>
        <p>View your visit bills and payment status.</p>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Link to="/my/bills" className={!receipts ? "admin-primary-button" : "admin-outline-button"}>Bills</Link>
        <Link to="/my/receipts" className={receipts ? "admin-primary-button" : "admin-outline-button"}>Receipts</Link>
        <Link to="/appointments" className="admin-outline-button">Appointments</Link>
      </div>
    </div>
    <Card className="admin-table-card">
      <div className="admin-card-heading"><div><h2>{receipts ? "Receipts" : "Bills"}</h2><p>{receipts ? "Bills with recorded payments." : "Your visit bills."}</p></div></div>
      {rows.length === 0 ? <EmptyState title={receipts ? "No receipts yet" : "No bills yet"} description={receipts ? "Payment receipts will appear here." : "Your visit bills will appear here."} /> : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>Visit</th><th>Payer / insurance</th><th>Total</th><th>Insurance covered</th><th>Patient due</th><th>Paid</th><th>Balance</th><th>Status</th><th></th></tr></thead>
            <tbody>{rows.map(b=> {
              const insurance = b.insurance || {};
              const claim = b.claim || null;
              const insured = isInsuredPayer(insurance.payer_type ?? b.payer_type);
              const covered = Number(insurance.covered_amount ?? b.covered_amount ?? 0);
              const patientDue = Number(insurance.patient_due_amount ?? b.patient_due_amount ?? 0);
              return (
                <tr key={b.id}>
                  <td>{b.kind} #{b.admission_id ?? b.appointment_id}</td>
                  <td>
                    {insured ? (insurance.provider || payerLabel(insurance.payer_type)) : "Cash"}
                    {claim?.claim_no && <div style={{ fontSize: 12, color: "#64748b" }}>{claim.claim_no}</div>}
                  </td>
                  <td>{formatTsh(b.total)}</td>
                  <td>{insured ? formatTsh(covered) : "-"}</td>
                  <td>{insured ? formatTsh(patientDue) : "-"}</td>
                  <td>{formatTsh(b.paid)}</td>
                  <td>{formatTsh(b.balance)}</td>
                  <td style={{ textTransform: "capitalize" }}>{String(b.payment_status || "-").replace(/_/g, " ")} - {b.percent}%</td>
                  <td><Link to={"/my/bills/"+b.id} className="admin-outline-button">{receipts ? "View receipts" : "View bill"}</Link></td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
    </Card>
  </div>;
}
