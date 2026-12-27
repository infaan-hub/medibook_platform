import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { apiGet, apiPost } from "../api/client";
import { formatTsh } from "../components/VisitReceipts";
import { useSession, useToast } from "../state/app-context";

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
  const keys = useRef<Record<number, string>>({});
  const load = useCallback(async () => {
    try {
      const result = await apiGet<any[]>("/visit-billing/", { scope: "pharmacy-charges", category });
      setRows(result.data ?? []);
      setError("");
    } catch (e:any) { setError(e.message || "Could not load pharmacy charges."); }
  }, [category]);
  useEffect(() => { setRows(null); void load(); }, [load]);
  async function confirmPayment(row:any) {
    if (busy || !cashier || !row.can_pay || !row.balance) return;
    if (!window.confirm(`Confirm receiving ${formatTsh(row.balance)} for ${row.patient_name} · ${row.label} by ${method.replace("_", " ")}?`)) return;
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
    } catch (e:any) { notify("error", e.message || "Could not record payment."); await load(); }
    finally { setBusy(false); }
  }
  const title = category === "medicine" ? "Medicine bills" : category === "procedure" ? "Medical procedure bills" : "Pharmacy billing";
  return <div className="admin-workspace">
    <h1>{title}</h1>
    <nav style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
      <Link to={base}>All charges</Link>
      <Link to={base + "/medicine"}>Medicine bills</Link>
      <Link to={base + "/procedures"}>Medical procedures</Link>
      <Link to="/billing/visits">Visit billing</Link>
    </nav>
    <p>Charges are grouped by patient and visit. Confirm payment only after receiving it.</p>
    {cashier && <label>Payment method {" "}
      <select value={method} onChange={e => setMethod(e.target.value)} disabled={busy}>
        {["cash", "mobile_money", "card", "bank", "insurance"].map(m => <option key={m} value={m}>{m.replace("_", " ")}</option>)}
      </select>
    </label>}
    {error ? <p>{error} <button onClick={() => void load()}>Retry</button></p> : !rows ? <p>Loading bills…</p> : !rows.length ? <p>No matching charges.</p> :
      <div className="admin-table-wrap"><table className="admin-table">
        <thead><tr><th>Patient</th><th>Visit</th><th>Charge</th><th>Total</th><th>Paid</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <td>{row.patient_name} · #{row.patient_id}</td>
          <td>{row.kind} #{row.admission_id ?? row.appointment_id}</td>
          <td>{row.label} {row.quantity > 1 ? `× ${row.quantity}` : ""}
            {row.legacy_bill_id && <div>Payment applies to the entire legacy bill.</div>}
            {(row.items || []).map((item:any, i:number) => <div key={i}>{item.name} × {item.quantity} · {formatTsh(item.total)}</div>)}
          </td>
          <td>{row.total == null ? "Pending price" : formatTsh(row.total)}</td><td>{formatTsh(row.paid)}</td>
          <td>{row.status.replace("_", " ")}</td>
          <td>{cashier && row.can_pay && row.balance > 0 &&
            <button disabled={busy} onClick={() => void confirmPayment(row)}>Confirm payment</button>}
            {" "}<Link to={row.legacy_bill_id ? "/pharmacy/billing/" + row.legacy_bill_id : "/billing/visits/" + row.account_id}>
              {row.legacy_bill_id ? "Legacy bill" : "Visit bill"}
            </Link>
          </td>
        </tr>)}</tbody>
      </table></div>}
  </div>;
}
