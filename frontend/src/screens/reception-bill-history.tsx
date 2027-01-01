import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiGet } from "../api/client";
import { billingList } from "../lib/visit-billing-view";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { ArrowLeft, Receipt } from "lucide-react";

const tsh = (v: number) => "TSh " + Number(v || 0).toLocaleString();

export function ReceptionBillHistoryScreen() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await apiGet<any>("/visit-billing/?scope=all");
      const list = billingList(res.data);
      setRows(list.filter((b: any) => {
        const pct = Number(b.percent ?? 0);
        const status = String(b.payment_status || "").toLowerCase();
        return status === "paid" || status === "partial" || status === "insurance_receivable" || pct > 0 ||
          Number(b.patient_paid || 0) > 0 || Number(b.insurer_paid || 0) > 0 ||
          Number(b.balance || 0) > 0 || Number(b.insurer_receivable || 0) > 0;
      }));
      setError("");
    } catch (e: any) {
      setError(e.message || "Could not load bill history.");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const term = q.trim().toLowerCase();
  const filtered = (rows || []).filter((b: any) => !term || `${b.patient_name || ""} ${b.kind} ${b.admission_id ?? ""} ${b.appointment_id ?? ""} ${b.patient_id ?? ""} ${b.payment_status ?? ""} ${b.percent ?? ""}`.toLowerCase().includes(term));
  const grouped = Array.from(filtered.reduce((map: Map<string, any>, b: any) => {
    const key = String(b.patient_id ?? b.id);
    const existing = map.get(key);
    const total = Number(b.total || 0);
    const paidAmt = Number(b.patient_paid || 0) + Number(b.insurer_paid || 0);
    const balance = Number(b.balance || 0) + Number(b.insurer_receivable || 0);
    if (!existing) {
      map.set(key, {
        key,
        patient_id: b.patient_id,
        patient_name: b.patient_name || `Patient #${b.patient_id ?? "-"}`,
        bills: [b],
        total,
        paid: paidAmt,
        balance,
        percent: total > 0 ? Math.max(0, Math.min(100, Math.round((paidAmt / total) * 100))) : 0,
        patient_balance: Number(b.balance || 0),
        insurer_receivable: Number(b.insurer_receivable || 0),
        pending: Number(b.pending || 0),
        to: "/billing/visits/" + b.id,
        status: b.payment_status || "unpaid",
      });
    } else {
      existing.bills.push(b);
      existing.total += total;
      existing.paid += paidAmt;
      existing.balance += balance;
      existing.patient_balance += Number(b.balance || 0);
      existing.insurer_receivable += Number(b.insurer_receivable || 0);
      existing.pending += Number(b.pending || 0);
      existing.percent = existing.total > 0 ? Math.min(100, Math.round((existing.paid / existing.total) * 100)) : 0;
      const current = existing.bills.find((x: any) => x.id === Number(String(existing.to).split("/").pop()));
      const currentOpen = current && (current.status === "open" || Number(current.balance || 0) > 0);
      const thisOpen = b.status === "open" || Number(b.balance || 0) > 0;
      if (!currentOpen && thisOpen) existing.to = "/billing/visits/" + b.id;
      existing.status = existing.pending > 0
        ? "pricing_pending"
        : existing.patient_balance > 0
          ? existing.paid > 0 ? "partial" : "unpaid"
          : existing.insurer_receivable > 0 ? "insurance_receivable" : "paid";
    }
    return map;
  }, new Map<string, any>()).values()).sort((a: any, b: any) => String(a.patient_name).localeCompare(String(b.patient_name)));

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Reception</p>
          <h1>Patient bill history</h1>
          <p>Patients with paid or unfinished bills. View payment progress by percentage.</p>
        </div>
        <div className="admin-header-actions">
          <Link className="treat-back-btn" to="/reception/dashboard"><ArrowLeft size={16} /> Back to dashboard</Link>
        </div>
      </div>

      <Card className="admin-table-card">
        <div className="admin-card-heading">
          <div>
            <h2>Bill history</h2>
            <p>Paid and unfinished patient bills grouped by patient.</p>
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16, alignItems: "center" }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search patient..." style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10, width: "min(260px,100%)" }} />
        </div>

        {error ? <ErrorState message={error} onRetry={() => void load()} /> : !rows ? <Skeleton lines={5} /> : !grouped.length ? (
          <EmptyState icon={<Receipt size={28} />} title="No bill history found" description={q ? "Try a different search." : "Paid or unfinished bills will appear here."} />
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table doctor-prescription-list__table">
              <thead><tr><th>Patient</th><th>Visits</th><th>Total</th><th>Paid</th><th>Balance</th><th>Payment %</th><th>Status</th></tr></thead>
              <tbody>
                {grouped.map((b: any) => {
                  const to = b.to;
                  const pct = Math.max(0, Math.min(100, Number(b.percent || 0)));
                  return (
                    <tr key={b.key} className="doctor-prescription-list__row" role="link" tabIndex={0} onClick={() => navigate(to)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate(to); } }}>
                      <td>{b.patient_name} <span style={{ color: "#64748b" }}>#{b.patient_id}</span></td>
                      <td>{b.bills.length}</td>
                      <td>{tsh(Number(b.total || 0))}</td>
                      <td>{tsh(Number(b.paid || 0))}</td>
                      <td>{tsh(Number(b.balance || 0))}</td>
                      <td>{pct}%</td>
                      <td style={{ textTransform: "capitalize" }}>{String(b.status || "").replace(/_/g, " ")}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
