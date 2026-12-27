import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { apiGet, apiPost } from "../api/client";
import { useSession, useToast } from "../state/app-context";
import { VisitReceipts } from "../components/VisitReceipts";
import { billingDetail, billingList } from "../lib/visit-billing-view";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { ArrowLeft, ClipboardList, CreditCard, Printer, Receipt, Search } from "lucide-react";

const tsh = (v: number) => "TSh " + Number(v || 0).toLocaleString();
const fetchBill = (id?: string) => apiGet<any>("/visit-billing/" + (id ? "?id=" + encodeURIComponent(id) : ""));
const action = (body: any) => apiPost<any>("/visit-billing/", body);
const newKey = () => crypto.randomUUID();

export function VisitBillingScreen() {
  const { id } = useParams();
  return <VisitBillingContent key={id ?? "list"} id={id} />;
}

function VisitBillingContent({ id }: { id?: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useSession();
  const { notify } = useToast();
  const backTo = (location.state as any)?.from || "/billing/visits";
  const cashier = user?.role === "reception" || user?.role === "admin";
  const [data, setData] = useState<any>(null);
  const [tariffs, setTariffs] = useState<any[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const paymentKey = useRef("");

  const load = useCallback(async () => {
    try {
      const res = await fetchBill(id);
      const bill = id ? billingDetail(res.data) : billingList(res.data);
      if (!id && user?.role === "admin") {
        const value = (await apiGet<any>("/visit-billing/?scope=tariffs")).data;
        if (!Array.isArray(value) || value.some(t => !t || typeof t.code !== "string")) throw new Error("Could not load tariffs. Please retry.");
        setTariffs(value);
      }
      setData(bill);
      setError("");
    } catch (e: any) { setError(e.message || "Could not load visit bills."); }
  }, [id, user?.role]);

  useEffect(() => { setData(null); void load(); }, [load]);

  async function submit(body: any) {
    if (busy) return false;
    setBusy(true);
    try {
      await action({ id: Number(id), ...body });
      notify("success", "Billing updated.");
      await load();
      return true;
    } catch (e: any) { notify("error", e.message || "Billing update failed."); return false; }
    finally { setBusy(false); }
  }

  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;
  if (!data) return <div className="admin-workspace"><Skeleton lines={6} /></div>;

  if (!id) {
    const term = q.trim().toLowerCase();
    const sourceRows = (Array.isArray(data) ? data : []).filter((b: any) => {
      if (!term) return true;
      const hay = `${b.patient_name || ""} ${b.kind} ${b.patient_id} ${b.admission_id ?? ""} ${b.appointment_id ?? ""} ${b.payment_status} ${b.id}`.toLowerCase();
      return hay.includes(term);
    });
    const grouped = Array.from(sourceRows.reduce((map: Map<string, any>, b: any) => {
      const key = String(b.patient_id ?? b.id);
      const existing = map.get(key);
      const total = Number(b.total || 0);
      const balance = Number(b.balance || 0);
      const paid = Math.max(0, total - balance);
      if (!existing) {
        map.set(key, {
          key,
          patient_id: b.patient_id,
          patient_name: b.patient_name || `Patient #${b.patient_id ?? "-"}`,
          bills: [b],
          total,
          balance,
          paid,
          percent: total > 0 ? Math.round((paid / total) * 100) : 0,
          to: "/billing/visits/" + b.id,
          status: b.payment_status || "unpaid",
        });
      } else {
        existing.bills.push(b);
        existing.total += total;
        existing.balance += balance;
        existing.paid += paid;
        existing.percent = existing.total > 0 ? Math.round((existing.paid / existing.total) * 100) : 0;
        const current = existing.bills.find((x: any) => x.id === Number(String(existing.to).split("/").pop()));
        const currentOpen = current && (current.status === "open" || Number(current.balance || 0) > 0);
        const thisOpen = b.status === "open" || Number(b.balance || 0) > 0;
        if (!currentOpen && thisOpen) existing.to = "/billing/visits/" + b.id;
        existing.status = existing.balance <= 0 ? "paid" : existing.paid > 0 ? "partial" : "unpaid";
      }
      return map;
    }, new Map<string, any>()).values()).sort((a: any, b: any) => String(a.patient_name).localeCompare(String(b.patient_name)));
    return (
      <div className="admin-workspace">
        <div className="admin-page-header">
          <div>
            <p className="admin-eyebrow">Billing</p>
            <h1>Visit billing</h1>
            <p>Visit bills grouped by patient.</p>
          </div>
        </div>

        <Card className="admin-table-card">
          <div className="admin-card-heading">
            <div>
              <h2>Patients</h2>
              <p>Open a patient to review visit bills, charges, payments and receipts.</p>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search patient..." style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10, width: "min(220px,100%)" }} />
            </div>
          </div>
          {grouped.length === 0 ? <EmptyState icon={<Receipt size={28} />} title="No patients found" description={q ? "Try a different search." : "Visit bills will appear here."} /> : (
            <div className="admin-table-wrap">
              <table className="admin-table doctor-prescription-list__table">
                <thead><tr><th>Patient</th><th>Visits</th><th>Total</th><th>Balance</th><th>Status</th></tr></thead>
                <tbody>
                  {grouped.map((b: any) => {
                    const to = b.to;
                    return (
                      <tr key={b.key} className="doctor-prescription-list__row" role="link" tabIndex={0} onClick={() => navigate(to)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate(to); } }}>
                        <td>{b.patient_name} <span style={{ color: "#64748b" }}>#{b.patient_id}</span></td>
                        <td>{b.bills.length}</td>
                        <td>{tsh(b.total)}</td>
                        <td>{tsh(b.balance)}</td>
                        <td style={{ textTransform: "capitalize" }}>{String(b.status).replace(/_/g, " ")} - {b.percent}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {user?.role === "admin" && (
          <Card className="admin-table-card">
            <div className="admin-card-heading">
              <div>
                <h2>Tariffs</h2>
                <p>Use consultation, bed_day or lab: followed by the normalized test name.</p>
              </div>
            </div>
            <form onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); void submit({ action: "tariff", code: f.get("code"), label: f.get("label"), unit_price: Number(f.get("price")) }); }} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
              <input name="code" placeholder="Tariff code" required className="field__input" style={{ maxWidth: 220 }} />
              <input name="label" placeholder="Label" required className="field__input" style={{ maxWidth: 260 }} />
              <input name="price" type="number" min="0" step="1" placeholder="TSh" required className="field__input" style={{ maxWidth: 160 }} />
              <button className="admin-primary-button" disabled={busy}>Save tariff</button>
            </form>
            {tariffs.length > 0 && (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>Code</th><th>Label</th><th>Price</th></tr></thead>
                  <tbody>{tariffs.map((t: any) => <tr key={t.code}><td>{t.code}</td><td>{t.label}</td><td>{tsh(t.unit_price)}</td></tr>)}</tbody>
                </table>
              </div>
            )}
          </Card>
        )}
      </div>
    );
  }

  const open = data.status === "open";
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Billing</p>
          <h1>{data.kind} bill #{data.id}</h1>
          <p>{[data.patient?.first_name, data.patient?.last_name].filter(Boolean).join(" ") || data.patient?.username} · {data.admission_id ? "Admission #" + data.admission_id : "Appointment #" + data.appointment_id} · {data.status}</p>
        </div>
        <div className="admin-header-actions">
          <Link className="admin-outline-button" to="/billing/visits"><ArrowLeft size={16} /> Back to visit billing</Link>
        </div>
      </div>

      <div className="admin-metrics">
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--teal"><Receipt size={19} /></span><span className="admin-metric__label">Total</span><strong>{tsh(data.total)}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--blue"><CreditCard size={19} /></span><span className="admin-metric__label">Paid</span><strong>{tsh(data.paid)}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--amber"><ClipboardList size={19} /></span><span className="admin-metric__label">Balance</span><strong>{tsh(data.balance)}</strong></Card>
        <Card className="admin-metric"><span className="admin-metric__icon admin-metric__icon--violet"><Search size={19} /></span><span className="admin-metric__label">Status</span><strong style={{ fontSize: "1.1rem" }}>{data.payment_status} · {data.percent}%</strong></Card>
      </div>

      {data.kind === "IPD" && user?.role === "reception" && (
        <Card><p style={{ margin: 0 }}>{open ? "Settle and close this bill before discharge. " : "Bill closed. "}<Link to="/reception/ipd">Open IPD admissions</Link></p></Card>
      )}

      {data.review_required && (
        <Card style={{ borderLeft: "4px solid #f59e0b" }}>
          <p style={{ marginTop: 0 }}>Imported active visit. Reconcile existing receipts and any unlinked charges before approving this bill.</p>
          {user?.role === "admin" && <button className="admin-primary-button" disabled={busy} onClick={() => { if (window.confirm("Have you reconciled all historical charges and payments for this visit?")) void submit({ action: "review" }); }}>Confirm reconciliation</button>}
        </Card>
      )}

      {data.pending > 0 && <Card style={{ borderLeft: "4px solid #f59e0b" }}><p style={{ margin: 0 }}>{data.pending} charge(s) require pricing before closure.</p></Card>}

      <Card className="admin-table-card visit-bill-charges-card">
        <div className="admin-card-heading">
          <div>
            <h2>Charges</h2>
            <p>Visit charges and pricing actions.</p>
          </div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table visit-bill-charges-table">
            <thead><tr><th>Charge</th><th>Category</th><th>Qty</th><th>Price</th><th>Action</th></tr></thead>
            <tbody>
              {(Array.isArray(data.charges) ? data.charges : []).filter((c: any) => { const total = Number(c.total ?? 0); const paid = Number(c.paid ?? 0); return !(Number.isFinite(total) && total > 0 && paid >= total); }).map((c: any) => (
                <tr key={c.id}>
                  <td>{c.label}</td>
                  <td>{c.category}</td>
                  <td>{c.quantity}</td>
                  <td>{c.unit_price == null ? "Pending" : tsh(c.unit_price * c.quantity)}</td>
                  <td>
                    {open && cashier && c.unit_price == null && (
                      <form className="visit-bill-price-form" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); void submit({ action: "price", charge_id: c.id, unit_price: Number(f.get("price")) }); }}>
                        <input name="price" type="number" min="0" step="1" required placeholder="TSh" className="field__input visit-bill-price-form__input" />
                        <button className="admin-primary-button visit-bill-price-form__btn" disabled={busy}>Set price</button>
                      </form>
                    )}
                    {open && user?.role === "admin" && !data.payments.length && typeof c.source_key === "string" && !c.source_key.startsWith("pharmacy_bill:") && (
                      <button className="admin-outline-button" disabled={busy} onClick={() => { const reason = window.prompt("Reason for voiding charge"); if (reason) void submit({ action: "void", charge_id: c.id, reason }); }}>Void</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {open && cashier && (
        <div className="admin-dashboard-grid">
          <Card className="admin-chart-card">
            <div className="admin-card-heading"><div><h2>Add charge</h2><p>Add a billable charge to this visit.</p></div></div>
            <form onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); void submit({ action: "charge", category: f.get("category"), label: f.get("label"), quantity: Number(f.get("qty")), unit_price: Number(f.get("price")), request_key: newKey() }); }} style={{ display: "grid", gap: 10 }}>
              <label className="admin-field"><span>Category</span><select name="category">{["consultation", "lab", "procedure", "bed", "other"].map(c => <option key={c}>{c}</option>)}</select></label>
              <label className="admin-field"><span>Description</span><input name="label" required placeholder="Description" /></label>
              <label className="admin-field"><span>Quantity</span><input name="qty" type="number" min="1" defaultValue="1" required /></label>
              <label className="admin-field"><span>Unit price (TSh)</span><input name="price" type="number" min="0" step="1" required placeholder="Unit TSh" /></label>
              <div><button className="admin-primary-button" disabled={busy}>Add charge</button></div>
            </form>
          </Card>

          <Card className="admin-chart-card">
            <div className="admin-card-heading"><div><h2>Record payment / deposit</h2><p>Record a payment against this bill.</p></div></div>
            <form onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); paymentKey.current ||= newKey(); void submit({ action: "payment", amount: Number(f.get("amount")), method: f.get("method"), request_key: paymentKey.current }).then(ok => { if (ok) paymentKey.current = ""; }); }} style={{ display: "grid", gap: 10 }}>
              <label className="admin-field"><span>Amount (TSh)</span><input name="amount" type="number" min="1" max={data.balance} step="1" required placeholder="TSh received" /></label>
              <label className="admin-field"><span>Method</span><select name="method">{["cash", "mobile_money", "card", "bank", "insurance"].map(m => <option key={m}>{m}</option>)}</select></label>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="admin-primary-button" disabled={busy || data.balance <= 0 || data.review_required}>Record payment</button>
                <button type="button" className="admin-outline-button" disabled={busy || data.pending > 0 || data.balance > 0 || data.review_required} onClick={() => void submit({ action: "close" })}>Close bill</button>
              </div>
            </form>
          </Card>
        </div>
      )}

      <VisitReceipts payments={Array.isArray(data.payments) ? data.payments : []} accountId={data.id} patientId={data.patient_id} balance={data.balance} />
    </div>
  );
}

