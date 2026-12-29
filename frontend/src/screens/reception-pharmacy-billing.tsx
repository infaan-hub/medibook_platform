import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiGet } from "../api/client";
import { formatTsh } from "../components/VisitReceipts";
import { billingList } from "../lib/visit-billing-view";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { ArrowLeft, Receipt } from "lucide-react";

type Category = "all" | "medicine" | "procedure";

type PatientRow = {
  key: string;
  patient_id: number;
  patient_name: string;
  bills: any[];
  total: number;
  paid: number;
  balance: number;
  status: "paid" | "partial" | "unpaid" | "pricing_pending";
  to: string;
  visitLabel: string;
};

function rowTo(row: any, category: Category, listBase: string) {
  if (row?.account_id && Number(row.account_id) > 0) return `/billing/visits/${row.account_id}`;
  const base = listBase || (category === "procedure" ? "/reception/pharmacy-billing/procedures" : "/reception/pharmacy-billing/medicine");
  return `${base}/${row.legacy_bill_id}`;
}

function groupByPatient(rows: any[], category: Category, listBase: string): PatientRow[] {
  const map = new Map<string, PatientRow>();
  for (const row of rows) {
    const key = String(row.patient_id ?? row.patient_name ?? row.id);
    const existing = map.get(key);
    const total = Number(row.total || 0);
    const paid = Number(row.paid || 0);
    const balance = row.balance == null ? 0 : Number(row.balance || 0);
    if (!existing) {
      map.set(key, {
        key,
        patient_id: Number(row.patient_id || 0),
        patient_name: row.patient_name || "Patient",
        bills: [row],
        total: row.total == null ? 0 : total,
        paid,
        balance,
        status: row.status === "pricing_pending" ? "pricing_pending" : balance <= 0 ? "paid" : paid > 0 ? "partial" : "unpaid",
        to: rowTo(row, category, listBase),
        visitLabel: `${row.kind || "Visit"} #${row.admission_id ?? row.appointment_id ?? "-"}`,
      });
    } else {
      existing.bills.push(row);
      if (row.total != null) existing.total += total;
      existing.paid += paid;
      existing.balance += balance;
      if (existing.to !== rowTo(row, category, listBase)) {
        const currentHasDue = existing.bills.slice(0, -1).some((b: any) => Number(b.balance || 0) > 0 || b.status !== "paid");
        const rowHasDue = Number(row.balance || 0) > 0 || row.status !== "paid";
        if (!currentHasDue && rowHasDue) existing.to = rowTo(row, category, listBase);
      }
      const anyPending = existing.bills.some((b: any) => b.status === "pricing_pending" || b.total == null);
      existing.status = anyPending ? "pricing_pending" : existing.balance <= 0 ? "paid" : existing.paid > 0 ? "partial" : "unpaid";
      const labels = Array.from(new Set(existing.bills.map((b: any) => `${b.kind || "Visit"} #${b.admission_id ?? b.appointment_id ?? "-"}`)));
      existing.visitLabel = labels.slice(0, 2).join(", ") + (labels.length > 2 ? ` +${labels.length - 2}` : "");
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    if (a.status !== "paid" && b.status === "paid") return -1;
    if (a.status === "paid" && b.status !== "paid") return 1;
    return a.patient_name.localeCompare(b.patient_name);
  });
}

export function ReceptionPharmacyBillingScreen({ category = "all" }: { category?: Category }) {
  const navigate = useNavigate();
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const listBase = typeof window !== "undefined" && window.location.pathname.startsWith("/pharmacy/billing")
    ? (category === "procedure" ? "/pharmacy/billing/procedures" : category === "medicine" ? "/pharmacy/billing/medicine" : "/pharmacy/billing")
    : (category === "procedure" ? "/reception/pharmacy-billing/procedures" : category === "medicine" ? "/reception/pharmacy-billing/medicine" : "/reception/pharmacy-billing/medicine");

  const load = useCallback(async () => {
    try {
      const result = await apiGet<any[]>("/visit-billing/", { scope: "pharmacy-charges", category });
      const charges = billingList(result.data);
      if (charges.some((row: any) => row.items != null && !Array.isArray(row.items))) {
        throw new Error("The charge response was incomplete. Please retry.");
      }
      setRows(charges);
      setError("");
    } catch (e: any) { setError(e.message || "Could not load pharmacy charges."); }
  }, [category]);

  useEffect(() => { setRows(null); void load(); }, [load]);

  const isMedicineUnpaidView = category === "medicine";
  const isPaidView = category === "all";
  const title = category === "medicine" ? "Medicine bills" : category === "procedure" ? "Medical procedure bills" : "Pharmacy billing";
  const description = isPaidView
    ? "Patients with pharmacy/visit charges fully paid (100%)."
    : isMedicineUnpaidView
      ? "Patients with medicine bills not fully cleared. Open a patient to view details."
      : "Patients with procedure/charge bills not fully cleared. Open a patient to view details.";

  const filteredRows = useMemo(() => {
    const list = Array.isArray(rows) ? rows : [];
    const byCategory = list.filter((row: any) => {
      const balance = Number(row?.balance || 0);
      const paidFull = row?.status === "paid" || (row?.total != null && balance <= 0);
      if (isPaidView) return paidFull;
      return !paidFull;
    });
    const term = q.trim().toLowerCase();
    return byCategory.filter((row: any) => !term || `${row.patient_name} ${row.patient_id} ${row.kind} ${row.label} ${row.appointment_id ?? ""} ${row.admission_id ?? ""}`.toLowerCase().includes(term));
  }, [rows, q, isPaidView]);

  const patientRows = useMemo(() => groupByPatient(filteredRows, category, listBase), [filteredRows, category, listBase]);

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">{window.location.pathname.startsWith("/pharmacy") ? "Pharmacy" : window.location.pathname.startsWith("/admin") ? "Admin" : "Reception"}</p>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        <div className="admin-header-actions">
          <Link className="treat-back-btn" to={window.location.pathname.startsWith("/pharmacy") ? "/pharmacy/dashboard" : window.location.pathname.startsWith("/admin") ? "/admin" : "/reception/dashboard"}><ArrowLeft size={16} /> Back to dashboard</Link>
          {category === "all" ? <Link className="admin-outline-button" to="/billing/visits">Visit billing</Link> : null}
        </div>
      </div>

      <Card className="admin-table-card">
        <div className="admin-card-heading">
          <div>
            <h2>{isPaidView ? "Fully paid patients" : "Patients with pending bills"}</h2>
            <p>{isPaidView ? "These patients have no outstanding balance." : "Grouped by patient. Tap a row to open details."}</p>
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16, alignItems: "center" }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search patient..." style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10, width: "min(220px,100%)" }} />
        </div>

        {error ? <ErrorState message={error} onRetry={() => void load()} /> : !rows ? <Skeleton lines={5} /> : !patientRows.length ? (
          <EmptyState icon={<Receipt size={28} />} title={isPaidView ? "No fully paid patients" : "No matching patients"} description={q ? "Try a different search." : isPaidView ? "No patients have fully cleared these charges yet." : "No patients with uncleared bills found."} />
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table doctor-prescription-list__table">
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Visit</th>
                  <th>Bills</th>
                  <th>Total</th>
                  <th>Paid</th>
                  <th>Balance</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {patientRows.map((row) => (
                  <tr
                    key={row.key}
                    className="doctor-prescription-list__row"
                    role="link"
                    tabIndex={0}
                    onClick={() => navigate(row.to, { state: { from: listBase } })}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate(row.to, { state: { from: listBase } }); } }}
                  >
                    <td>{row.patient_name} <span style={{ color: "#64748b" }}>#{row.patient_id}</span></td>
                    <td>{row.visitLabel}</td>
                    <td>{row.bills.length} bill{row.bills.length === 1 ? "" : "s"}</td>
                    <td>{formatTsh(row.total)}</td>
                    <td>{formatTsh(row.paid)}</td>
                    <td>{formatTsh(row.balance)}</td>
                    <td style={{ textTransform: "capitalize" }}>{String(row.status || "").replace("_", " ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}




