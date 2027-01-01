import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, FileText, Plus, Shield } from "lucide-react";
import { apiGet } from "../api/client";
import { PatientInsuranceSettings } from "../components/PatientInsuranceSettings";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { formatTsh } from "../components/VisitReceipts";

type BillRow = {
  id: number;
  kind?: string;
  appointment_id?: number | null;
  admission_id?: number | null;
  total?: number;
  paid?: number;
  balance?: number;
  payment_status?: string;
  percent?: number;
  payer_type?: string;
  covered_amount?: number;
  patient_due_amount?: number;
  insurance?: {
    payer_type?: string;
    status?: string;
    provider?: string;
    scheme?: string;
    member_no?: string;
    covered_amount?: number;
    patient_due_amount?: number;
  } | null;
  claim?: { claim_no?: string; status?: string; status_label?: string } | null;
};

function isInsured(value: unknown): boolean {
  const v = String(value ?? "cash").toLowerCase();
  return v === "insurance" || v === "mixed";
}

function safeReturnTo(value: string | null): string | null {
  if (!value) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  return value;
}

export function PatientInsuranceScreen({ newForm = false }: { newForm?: boolean }) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const returnTo = safeReturnTo(searchParams.get("returnTo"));
  const [bills, setBills] = useState<BillRow[]>([]);
  const [loadingBills, setLoadingBills] = useState(true);
  const [billsError, setBillsError] = useState("");

  useEffect(() => {
    let active = true;
    setLoadingBills(true);
    apiGet<any>("/visit-billing/", { scope: "mine" })
      .then((res) => {
        if (!active) return;
        setBills(Array.isArray(res.data) ? res.data : []);
        setBillsError("");
      })
      .catch((e: any) => {
        if (active) setBillsError(e?.message || "Could not load bills.");
      })
      .finally(() => {
        if (active) setLoadingBills(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Patient</p>
          <h1>{newForm ? "Add insurance" : "Insurance"}</h1>
          <p>
            {newForm
              ? "Add your insurance details so visits and bills can use your cover."
              : "Manage your insurance details and see how your bills are covered."}
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <Link to={newForm ? (returnTo || "/insurance") : "/profile"} className="treat-back-btn">
            <ArrowLeft size={16} /> {newForm ? (returnTo ? "Back to booking" : "Back to insurance") : "Back to profile"}
          </Link>
          {!newForm && (
            <Link
              to="/insurance/new"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "8px 12px",
                borderRadius: 8,
                background: "#09A99E",
                color: "#ffffff",
                fontSize: 12,
                fontWeight: 600,
                lineHeight: 1,
                whiteSpace: "nowrap",
                textDecoration: "none",
              }}
              aria-label="Add insurance"
              title="Add insurance"
            >
              <Plus size={14} aria-hidden="true" />
              <span>Add insurance</span>
            </Link>
          )}
        </div>
      </div>

      <PatientInsuranceSettings autoAdd={newForm} onSaved={newForm && returnTo ? () => navigate(returnTo) : undefined} />

      {!newForm && (
        <Card className="admin-table-card" style={{ marginTop: 16 }}>
          <div className="admin-card-heading">
            <div>
              <h2 style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <FileText size={18} /> Bills & insurance coverage
              </h2>
              <p>Your visit bills showing what insurance covered and what you pay.</p>
            </div>
            <Link to="/my/bills" className="admin-outline-button">Open My bills</Link>
          </div>

          {loadingBills ? (
            <Skeleton lines={4} />
          ) : billsError ? (
            <ErrorState message={billsError} />
          ) : bills.length === 0 ? (
            <EmptyState title="No bills yet" description="Your visit bills will appear here." />
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Bill</th>
                    <th>Insurer</th>
                    <th>Total</th>
                    <th>Insurance covered</th>
                    <th>Patient due</th>
                    <th>Paid</th>
                    <th>Balance</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {bills.map((b) => {
                    const insurance = b.insurance || {};
                    const insured = isInsured(insurance.payer_type ?? b.payer_type);
                    const covered = Number(insurance.covered_amount ?? b.covered_amount ?? 0);
                    const patientDue = Number(insurance.patient_due_amount ?? b.patient_due_amount ?? 0);
                    return (
                      <tr key={b.id}>
                        <td>{b.kind || "Visit"} #{b.admission_id ?? b.appointment_id ?? b.id}</td>
                        <td>
                          {insured ? (insurance.provider || "Insurance") : "Cash"}
                          {b.claim?.claim_no ? <div style={{ fontSize: 12, color: "#64748b" }}>{b.claim.claim_no}</div> : null}
                        </td>
                        <td>{formatTsh(Number(b.total ?? 0))}</td>
                        <td style={insured ? { color: "#0f766e", fontWeight: 600 } : undefined}>{insured ? formatTsh(covered) : "-"}</td>
                        <td>{insured ? formatTsh(patientDue) : "-"}</td>
                        <td>{formatTsh(Number(b.paid ?? 0))}</td>
                        <td>{formatTsh(Number(b.balance ?? 0))}</td>
                        <td style={{ textTransform: "capitalize" }}>{String(b.payment_status || "-").replace(/_/g, " ")}{b.percent != null ? ` - ${b.percent}%` : ""}</td>
                        <td><Link to={`/my/bills/${b.id}`} className="admin-outline-button">View bill</Link></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
