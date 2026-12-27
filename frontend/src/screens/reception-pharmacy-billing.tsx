import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { apiGet, apiPost } from "../api/client";
import { formatTsh } from "../components/VisitReceipts";
import { useSession, useToast } from "../state/app-context";
import { billingList } from "../lib/visit-billing-view";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { Receipt } from "lucide-react";

type Category = "all" | "medicine" | "procedure";
const base = "/reception/pharmacy-billing";

export function ReceptionPharmacyBillingScreen({ category = "all" }: { category?: Category }) {
  const { user } = useSession();
  const { notify } = useToast();
  const cashier = user?.role === "reception" || user?.role === "admin";
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  const [method, setMethod] = useState("cash");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const keys = useRef<Record<number, string>>({});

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

  async function confirmPayment(row: any) {
    if (busy || !cashier || !row.can_pay || !row.balance) return;
    if (!window.confirm(`Confirm receiving ${formatTsh(row.balance)} for ${row.patient_name} - ${row.label} by ${method.replace("_", " ")}?`)) return;
    setBusy(true);
    keys.current[row.id] ||= crypto.randomUUID();
    try {
      if (row.legacy_bill_id) {
        await apiPost("/pharmacy/", { action: "pay_bill", id: row.legacy_bill_id, status: "paid", payment_method: method });
      } else {
        await apiPost("/visit-billing/", { action: "payment", id: row.account_id, charge_id: row.id,
          amount: row.balance, method, request_key: keys.current[row.id] });
      }
      delete keys.current[row.id];
      notify("success", "Payment recorded.");
      await load();
    } catch (e: any) { notify("error", e.message || "Could not record payment."); await load(); }
    finally { setBusy(false); }
  }

  const title = category === "medicine" ? "Medicine bills" : category === "procedure" ? "Medical procedure bills" : "Pharmacy billing";
  const term = q.trim().toLowerCase();
  const filtered = (rows || []).filter((row: any) => !term || `${row.patient_name} ${row.patient_id} ${row.kind} ${row.label} ${row.appointment_id ?? ""} ${row.admission_id ?? ""}`.toLowerCase().includes(term));

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Reception</p>
          <h1>{title}</h1>
          <p>Charges are grouped by patient and visit. Confirm payment only after receiving it.</p>
        </div>
        <div className="admin-header-actions">
          <Link className="admin-outline-button" to="/billing/visits">Visit billing</Link>
        </div>
      </div>

      <Card className="admin-table-card">
        <div className="admin-card-heading">
          <div>
            <h2>Charges</h2>
            <p>Medicine and procedure charges by patient visit.</p>
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16, alignItems: "center" }}>
          <nav style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link className="admin-outline-button" to={base}>All charges</Link>
            <Link className="admin-outline-button" to={base + "/medicine"}>Medicine bills</Link>
            <Link className="admin-outline-button" to={base + "/procedures"}>Medical procedures</Link>
          </nav>
          {cashier && (
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: "#475569" }}>
              <span>Payment method</span>
              <select value={method} onChange={e => setMethod(e.target.value)} disabled={busy} className="field__input" style={{ width: "auto", minHeight: 38 }}>
                {["cash", "mobile_money", "card", "bank", "insurance"].map(m => <option key={m} value={m}>{m.replace("_", " ")}</option>)}
              </select>
            </label>
          )}
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search patient..." style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10, width: "min(220px,100%)", marginLeft: "auto" }} />
        </div>

        {error ? <ErrorState message={error} onRetry={() => void load()} /> : !rows ? <Skeleton lines={5} /> : !filtered.length ? (
          <EmptyState icon={<Receipt size={28} />} title="No matching charges" description={q ? "Try a different search." : "No charges found for this view."} />
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Patient</th><th>Visit</th><th>Charge</th><th>Total</th><th>Paid</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {filtered.map((row: any) => (
                  <tr key={row.id}>
                    <td>{row.patient_name} <span style={{ color: "#64748b" }}>#{row.patient_id}</span></td>
                    <td>{row.kind} #{row.admission_id ?? row.appointment_id}</td>
                    <td>
                      {row.label} {row.quantity > 1 ? `x ${row.quantity}` : ""}
                      {row.legacy_bill_id && <div style={{ fontSize: 12, color: "#64748b" }}>Payment applies to the entire legacy bill.</div>}
                      {(row.items || []).map((item: any, i: number) => <div key={i} style={{ fontSize: 12, color: "#64748b" }}>{item.name} x {item.quantity} · {formatTsh(item.total)}</div>)}
                    </td>
                    <td>{row.total == null ? "Pending price" : formatTsh(row.total)}</td>
                    <td>{formatTsh(row.paid)}</td>
                    <td style={{ textTransform: "capitalize" }}>{String(row.status || "").replace("_", " ")}</td>
                    <td>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                        {cashier && row.can_pay && row.balance > 0 && <button className="admin-primary-button" disabled={busy} onClick={() => void confirmPayment(row)}>Confirm payment</button>}
                        <Link className="admin-table-action admin-table-action--quiet" to={row.legacy_bill_id ? "/pharmacy/billing/" + row.legacy_bill_id : "/billing/visits/" + row.account_id}>
                          {row.legacy_bill_id ? "Legacy bill" : "Visit bill"}
                        </Link>
                      </div>
                    </td>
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
