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
  const [chargeCategory, setChargeCategory] = useState<string | null>(null);
  const [chargeLabel, setChargeLabel] = useState("");
  const [chargeAmount, setChargeAmount] = useState("");
  const [savingCharge, setSavingCharge] = useState(false);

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
            <p>Walk-in, OPD and appointment bills grouped by patient.</p>
          </div>
        </div>

        <Card className="admin-table-card">
          <div className="admin-card-heading">
            <div>
              <h2>Patients</h2>
              <p>Open a patient to review walk-in, OPD and appointment bills, charges, payments and receipts.</p>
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

      <Card className="admin-chart-card">
        <div className="admin-card-heading"><div><h2>Patient information</h2><p>Visit and patient details.</p></div></div>
        <div className="ipd-info-grid">
          <div className="ipd-info-item"><span className="ipd-info-item__label">Patient name</span><strong className="ipd-info-item__value">{[data.patient?.first_name, data.patient?.last_name].filter(Boolean).join(" ") || data.patient?.username || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Patient ID</span><strong className="ipd-info-item__value">{data.patient?.id ?? data.patient_id ?? "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Visit type</span><strong className="ipd-info-item__value" style={{ textTransform: "capitalize" }}>{String(data.kind || "-").replace(/_/g, " ")}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Doctor</span><strong className="ipd-info-item__value">{data.doctor_name || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Appointment</span><strong className="ipd-info-item__value">{data.appointment_id ? `#${data.appointment_id}` : "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Admission</span><strong className="ipd-info-item__value">{data.admission_id ? `#${data.admission_id}` : "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Phone</span><strong className="ipd-info-item__value">{data.patient?.phone || "-"}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Email</span><strong className="ipd-info-item__value">{data.patient?.email || "-"}</strong></div>
        </div>
      </Card>

      <Card className="admin-chart-card" style={{ marginTop: 16 }}>
        <div className="admin-card-heading"><div><h2>Bill summary</h2><p>Charges by category. Add charges where needed.</p></div></div>
          {(() => {
            const charges = Array.isArray(data.charges) ? data.charges : [];
            const sum = (pred: (c: any) => boolean) => charges.filter(pred).reduce((n: number, c: any) => n + (c.total != null ? Number(c.total) : Number(c.quantity || 0) * Number(c.unit_price || 0)), 0);
            const isIpd = String(data.kind || "").toLowerCase() === "ipd" || String(data.kind || "").toLowerCase() === "admission" || !!data.admission_id;
            const rows = [
              { key: "medicine", label: "Medicine", category: "medicine", amount: sum(c => c.category === "medicine"), defaultLabel: "Medicine" },
              { key: "procedure", label: "Medical procedures", category: "procedure", amount: sum(c => c.category === "procedure"), defaultLabel: "Medical procedure" },
              { key: "consultation", label: "Consultation", category: "consultation", amount: sum(c => c.category === "consultation"), defaultLabel: "Consultation fee" },
              ...(isIpd ? [{ key: "bed", label: "Bed fees", category: "bed", amount: sum(c => c.category === "bed" || c.category === "ipd_bed"), defaultLabel: "Bed fee" }] : []),
              { key: "lab", label: "Laboratory", category: "lab", amount: sum(c => c.category === "lab"), defaultLabel: "Test fee" },
              { key: "vital", label: "Vitals", category: "vital", amount: sum(c => c.category === "vital"), defaultLabel: "Vital fee" },
              { key: "other", label: "Other charges", category: "other", amount: sum(c => !["medicine", "procedure", "consultation", "bed", "ipd_bed", "lab", "vital"].includes(c.category)), defaultLabel: "Other charge" },
            ];
            const saveCharge = async (category: string, fallbackLabel: string) => {
              const amount = Number(chargeAmount);
              if (!Number.isFinite(amount) || amount < 0) { notify("error", "Enter a valid amount."); return; }
              const label = (chargeLabel || fallbackLabel).trim();
              if (!label) { notify("error", "Enter a label."); return; }
              setSavingCharge(true);
              try {
                await action({ id: Number(id), action: "charge", category, label, unit_price: Math.round(amount), quantity: 1, request_key: newKey() });
                notify("success", "Charge added.");
                setChargeCategory(null); setChargeLabel(""); setChargeAmount("");
                await load();
              } catch (e: any) { notify("error", e.message || "Could not add charge."); }
              finally { setSavingCharge(false); }
            };
            return (
              <>
                <div style={{ display: "grid", gap: 10 }}>
                  {rows.map((r) => (
                    <div key={r.key} style={{ border: "1px solid #e5edf5", borderRadius: 10, padding: "10px 12px", background: "#fbfdff" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                        <div>
                          <div className="ipd-info-item__label">{r.label}</div>
                          <strong className="ipd-info-item__value">{tsh(r.amount)}</strong>
                        </div>
                        {open && cashier && (
                          <button type="button" className="admin-outline-button" style={{ padding: "6px 10px", fontSize: 12 }} onClick={() => {
                            if (chargeCategory === r.key) { setChargeCategory(null); return; }
                            setChargeCategory(r.key); setChargeLabel(r.defaultLabel); setChargeAmount("");
                          }}>{chargeCategory === r.key ? "Cancel" : "Add charge"}</button>
                        )}
                      </div>
                      {chargeCategory === r.key && open && cashier && (
                        <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap", alignItems: "end" }}>
                          <label className="admin-field" style={{ flex: "1 1 180px", margin: 0 }}>
                            <span>Label</span>
                            <input value={chargeLabel} onChange={(e) => setChargeLabel(e.target.value)} placeholder={r.defaultLabel} />
                          </label>
                          <label className="admin-field" style={{ flex: "0 1 160px", margin: 0 }}>
                            <span>Amount (TSh)</span>
                            <input value={chargeAmount} onChange={(e) => setChargeAmount(e.target.value)} placeholder="0" inputMode="numeric" />
                          </label>
                          <button type="button" className="admin-primary-button" disabled={savingCharge} onClick={() => void saveCharge(r.category, r.defaultLabel)}>{savingCharge ? "Saving..." : "Save"}</button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid #e5edf5", display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
                  <div>
                    <div className="ipd-info-item__label">Total bill</div>
                    <div style={{ fontSize: 18, fontWeight: 700, color: "#0f172a" }}>{tsh(Number(data.total || 0))}</div>
                    <div style={{ fontSize: 12, color: Number(data.balance || 0) > 0 ? "#b45309" : "#047857" }}>{Number(data.balance || 0) > 0 ? `Balance: ${tsh(Number(data.balance || 0))}` : "No outstanding balance"}</div>
                  </div>
                  <div>
                    {open && cashier && Number(data.balance || 0) <= 0 ? (
                      <button className="admin-primary-button" type="button" disabled={busy || data.pending > 0 || data.review_required} onClick={async () => {
                        if (!window.confirm("Finalize this bill?")) return;
                        await submit({ action: "close" });
                      }}>{busy ? "Saving..." : "Finalize bill"}</button>
                    ) : (
                      <span style={{ fontSize: 13, color: "#64748b" }}>{!open ? "Bill closed" : "No bill action available"}</span>
                    )}
                  </div>
                </div>
              </>
            );
          })()}
        </Card>

      {data.kind === "IPD" && user?.role === "reception" && (
        <Card><p style={{ margin: 0 }}>{open ? "Settle and close this bill before discharge. " : "Bill closed. "}<Link to="/reception/ipd">Open IPD admissions</Link></p></Card>
      )}

      {data.review_required && (
        <Card style={{ borderLeft: "4px solid #f59e0b" }}>
          <p style={{ marginTop: 0 }}>Imported active visit. Reconcile existing receipts and any unlinked charges before approving this bill.</p>
          {user?.role === "admin" && <button className="admin-primary-button" disabled={busy || data.unallocated !== 0 || !!data.reconciliation?.issues?.length} onClick={() => { if (window.confirm("Have you verified the clinical records, charges and receipts?")) void submit({ action: "review" }); }}>Confirm reconciliation</button>}
        </Card>
      )}

      <Card className="admin-chart-card">
        <h2>Reconciliation</h2>
        <p>Compare recorded clinical activity, charges and receipts.</p>
        {(data.reconciliation?.issues || []).map((issue: string) => <p key={issue}>{issue}</p>)}
        {!data.reconciliation?.issues?.length && <p>No discrepancies found in linked lab and pharmacy records.</p>}
        <p>Unallocated receipts · {tsh(data.unallocated)}</p>
        {data.review_required && user?.role === "admin" && data.unallocated > 0 && (
          <form onSubmit={e => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void submit({ action: "allocate", payment_id: Number(f.get("payment")), charge_id: Number(f.get("charge")), amount: Number(f.get("amount")), note: f.get("note") });
          }} style={{ display: "grid", gap: 8 }}>
            <label>Receipt <select name="payment" required>{data.payments.filter((p: any) => p.amount > (p.allocations || []).reduce((n: number, a: any) => n + a.amount, 0)).map((p: any) => <option key={p.id} value={p.id}>#{p.id} · {tsh(p.amount)}</option>)}</select></label>
            <label>Charge <select name="charge" required>{data.charges.filter((c: any) => c.balance > 0).map((c: any) => <option key={c.id} value={c.id}>{c.label} · {tsh(c.balance)}</option>)}</select></label>
            <label>Amount <input name="amount" type="number" min="1" step="1" required /></label>
            <label>Reason / source reference <input name="note" required maxLength={200} /></label>
            <button className="admin-primary-button" disabled={busy}>Allocate existing receipt</button>
          </form>
        )}
        {data.reconciled_at && <p>Reviewed {new Date(data.reconciled_at).toLocaleString()} · Staff #{data.reconciled_by}</p>}
      </Card>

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
            <thead><tr><th>Charge</th><th>Category</th><th>Qty</th><th>Unit price</th><th>Total</th><th>Paid</th><th>Balance</th><th>Delivery</th><th>Action</th></tr></thead>
            <tbody>
              {(Array.isArray(data.charges) ? data.charges : []).map((c: any) => (
                <tr key={c.id}>
                  <td>{c.label}<div style={{ fontSize: 12 }}>{c.source_key}</div></td>
                  <td>{c.category}</td>
                  <td>{c.quantity}</td>
                  <td>{c.unit_price == null ? "Pending" : tsh(c.unit_price)}</td>
                  <td>{c.unit_price == null ? "Pending" : tsh(c.unit_price * c.quantity)}</td>
                  <td>{tsh(c.paid)}</td>
                  <td>{c.balance == null ? "Pending" : tsh(c.balance)}</td>
                  <td>{String(c.delivery_status || "recorded").replace(/_/g, " ")}
                    {(c.items || []).map((item: any, i: number) => <div key={i}>{item.name} × {item.quantity} · {tsh(item.total)}</div>)}
                  </td>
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
            <div className="admin-card-heading"><div><h2>Record payment</h2><p>Record a payment against this bill.</p></div></div>
            <form style={{ display: "grid", gap: 10 }} onSubmit={e => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const amount = Number(f.get("amount")), charge = Number(f.get("charge")) || undefined;
              if (!window.confirm(`Confirm receiving ${tsh(amount)}?`)) return;
              paymentKey.current ||= newKey();
              void submit({ action: "payment", amount, charge_id: charge, method: f.get("method"), request_key: paymentKey.current })
                .then(ok => { if (ok) paymentKey.current = ""; });
            }}>
              <label className="admin-field"><span>Charge</span><select name="charge"><option value="">General visit payment</option>
                {data.charges.filter((c: any) => c.balance > 0).map((c: any) => <option key={c.id} value={c.id}>{c.label} - {tsh(c.balance)}</option>)}
              </select></label>
              <label className="admin-field"><span>Amount (TSh)</span><input name="amount" type="number" min="1" max={data.balance} step="1" required placeholder="TSh received" /></label>
              <label className="admin-field"><span>Method</span><select name="method">{["cash", "mobile_money", "card", "bank", "insurance"].map(m => <option key={m} value={m}>{m.replace("_", " ")}</option>)}</select></label>
              <div><button className="admin-primary-button" disabled={busy || data.balance <= 0 || data.review_required}>Record payment</button></div>
            </form>
          </Card>
          <Card className="admin-chart-card">
            <div className="admin-card-heading"><div><h2>Add charge</h2><p>Add a billable charge to this visit.</p></div></div>
            <form onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); void submit({ action: "charge", category: f.get("category"), label: f.get("label"), quantity: Number(f.get("qty")), unit_price: Number(f.get("price")), request_key: newKey() }); }} style={{ display: "grid", gap: 10 }}>
              <label className="admin-field"><span>Category</span><select name="category">{["consultation", "lab", "procedure", "bed", "other", "medicine", "vital"].map(c => <option key={c}>{c}</option>)}</select></label>
              <label className="admin-field"><span>Description</span><input name="label" required placeholder="Description" /></label>
              <label className="admin-field"><span>Quantity</span><input name="qty" type="number" min="1" defaultValue="1" required /></label>
              <label className="admin-field"><span>Unit price (TSh)</span><input name="price" type="number" min="0" step="1" required placeholder="Unit TSh" /></label>
              <div><button className="admin-primary-button" disabled={busy}>Add charge</button></div>
            </form>
          </Card>
        </div>
      )}

      <VisitReceipts payments={Array.isArray(data.payments) ? data.payments : []} charges={data.charges} accountId={data.id} patientId={data.patient_id} balance={data.balance} />
    </div>
  );
}

