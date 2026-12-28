import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Boxes, Receipt, BarChart3, ArrowLeft, Package, Pill, Users } from "lucide-react";
import { apiGet, apiPost } from "../api/client";
import { listInventory, pharmacyReports } from "../api/pharmacy";
import { listEquipment } from "../api/equipment";
import { useSession, useToast } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";

const tsh = (v: number) => "TSh " + Number(v || 0).toLocaleString();

type BaseProps = { basePath?: string; eyebrow?: string };

export function CoordinatorPharmacyHomeScreen({ basePath = "/coordinator/pharmacy", eyebrow = "Coordinator" }: BaseProps) {
  const cards = [
    { to: `${basePath}/stocks`, title: "Stocks", desc: "Medicine and equipment stocks.", icon: <Boxes size={20} /> },
    { to: `${basePath}/bills`, title: "Bills", desc: "Patients with bills. Open, confirm payment and finalize.", icon: <Receipt size={20} /> },
    { to: `${basePath}/reports`, title: "Reports", desc: "Pharmacy and stock usage reports.", icon: <BarChart3 size={20} /> },
    ...(basePath === "/admin/pharmacy" ? [{ to: `${basePath}/accounts`, title: "Pharmacy accounts", desc: "Manage pharmacist accounts.", icon: <Users size={20} /> }] : []),
  ];
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">{eyebrow}</p>
          <h1>Pharmacy</h1>
          <p>Stock, bills and reports.</p>
        </div>
      </div>
      <div className="admin-dashboard-grid">
        {cards.map((c) => (
          <Link key={c.to} to={c.to} style={{ textDecoration: "none", color: "inherit" }}>
            <Card className="admin-chart-card" style={{ height: "100%" }}>
              <div className="admin-card-heading">
                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <span style={{ color: "#0f766e" }}>{c.icon}</span>
                  <div>
                    <h2 style={{ margin: 0 }}>{c.title}</h2>
                    <p style={{ margin: "4px 0 0" }}>{c.desc}</p>
                  </div>
                </div>
              </div>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function CoordinatorPharmacyStocksScreen({ basePath = "/coordinator/pharmacy", eyebrow = "Coordinator" }: BaseProps) {
  const [tab, setTab] = useState<"medicine" | "equipment">("medicine");
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      setError(null); setRows(null);
      try {
        const res = tab === "medicine" ? await listInventory() : await listEquipment();
        if (alive) setRows((res as any).data || []);
      } catch (e: any) { if (alive) setError(e?.message ?? "Failed to load stock."); }
    })();
    return () => { alive = false; };
  }, [tab]);
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">{eyebrow} / Pharmacy</p>
          <h1>Stocks</h1>
          <p>All medicine and equipment stocks.</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Link to={basePath} className="admin-outline-button"><ArrowLeft size={16} /> Back</Link></div>
      </div>
      <Card className="admin-table-card">
        <div className="admin-card-heading">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className={tab === "medicine" ? "admin-primary-button" : "admin-outline-button"} onClick={() => setTab("medicine")}><Pill size={15} /> Medicines</button>
            <button type="button" className={tab === "equipment" ? "admin-primary-button" : "admin-outline-button"} onClick={() => setTab("equipment")}><Package size={15} /> Equipment</button>
          </div>
        </div>
        {error ? <ErrorState message={error} /> : !rows ? <Skeleton lines={5} /> : rows.length === 0 ? <EmptyState title="No stock found" description="No items available." /> : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr>
                {tab === "medicine" ? (<><th>Medicine</th><th>Batch</th><th>Quantity</th><th>Expiry</th></>) : (<><th>Equipment</th><th>Type</th><th>Quantity</th><th>Status</th></>)}
              </tr></thead>
              <tbody>
                {rows.map((r: any) => tab === "medicine" ? (
                  <tr key={r.id}><td>{r.medicine?.name ?? r.medicine_name ?? "-"}</td><td>{r.batch_number ?? "-"}</td><td>{r.quantity ?? 0}</td><td>{r.expiry_date ? String(r.expiry_date).slice(0,10) : "-"}</td></tr>
                ) : (
                  <tr key={r.id}><td>{r.name ?? "-"}</td><td>{r.type ?? r.category ?? "-"}</td><td>{r.quantity ?? 0}</td><td>{r.status ?? "-"}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export function CoordinatorPharmacyBillsScreen({ basePath = "/coordinator/pharmacy", eyebrow = "Coordinator" }: BaseProps) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const navigate = useNavigate();
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await apiGet<any>("/visit-billing/?scope=all");
        const bills = Array.isArray(res?.data) ? res.data : [];
        const grouped = Array.from(bills.reduce((map: Map<string, any>, b: any) => {
          const key = String(b.patient_id ?? b.id);
          const existing = map.get(key);
          const total = Number(b.total || 0);
          const balance = Number(b.balance || 0);
          const paid = Math.max(0, total - balance);
          if (!existing) map.set(key, { key, patient_id: b.patient_id, patient_name: b.patient_name || `Patient #${b.patient_id ?? "-"}`, bills: [b], total, paid, balance, to: `${basePath}/bills/${b.id}` });
          else { existing.bills.push(b); existing.total += total; existing.paid += paid; existing.balance += balance; const cur = existing.bills.find((x:any)=>x.id===Number(String(existing.to).split("/").pop())); const curOpen = cur && (cur.status==="open" || Number(cur.balance||0)>0); const thisOpen = b.status==="open" || Number(b.balance||0)>0; if(!curOpen && thisOpen) existing.to = `${basePath}/bills/${b.id}`; }
          return map;
        }, new Map<string, any>()).values()).filter((p:any)=>p.balance > 0 || p.bills.some((b:any)=>b.status==="open")).sort((a:any,b:any)=>String(a.patient_name).localeCompare(String(b.patient_name)));
        if (alive) setRows(grouped);
      } catch (e: any) { if (alive) setError(e?.message ?? "Failed to load bills."); }
    })();
    return () => { alive = false; };
  }, [basePath]);
  const filtered = (rows || []).filter((p:any)=> !q.trim() || `${p.patient_name} ${p.patient_id}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">{eyebrow} / Pharmacy</p>
          <h1>Bills</h1>
          <p>Patients with bills.</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Link to={basePath} className="admin-outline-button"><ArrowLeft size={16} /> Back</Link></div>
      </div>
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Patient bills</h2></div><input value={q} onChange={(e)=>setQ(e.target.value)} placeholder="Search patient..." style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10, width: "min(220px,100%)" }} /></div>
        {error ? <ErrorState message={error} /> : !rows ? <Skeleton lines={5} /> : filtered.length === 0 ? <EmptyState title="No bills found" description="No patients with pending bills." /> : (
          <div className="admin-table-wrap">
            <table className="admin-table doctor-prescription-list__table">
              <thead><tr><th>Patient</th><th>Bills</th><th>Total</th><th>Balance</th></tr></thead>
              <tbody>
                {filtered.map((p:any) => (
                  <tr key={p.key} className="doctor-prescription-list__row" role="link" tabIndex={0} onClick={()=>navigate(p.to)} onKeyDown={(e)=>{ if(e.key==="Enter"||e.key===" "){e.preventDefault(); navigate(p.to);} }}>
                    <td>{p.patient_name} <span style={{ color:"#64748b" }}>#{p.patient_id}</span></td>
                    <td>{p.bills.length}</td>
                    <td>{tsh(p.total)}</td>
                    <td>{tsh(p.balance)}</td>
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

export function CoordinatorPharmacyBillDetailScreen({ basePath = "/coordinator/pharmacy", eyebrow = "Coordinator" }: BaseProps) {
  const { id } = useParams();
  const { notify } = useToast();
  const session = (useSession() as any);
  const role = session?.user?.role ?? session?.role;
  const canCashier = role === "admin" || role === "reception";
  const [bill, setBill] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setError(null);
    try { const res = await apiGet<any>(`/visit-billing/?id=${encodeURIComponent(String(id || ""))}`); setBill((res as any)?.data ?? null); }
    catch (e: any) { setError(e?.message ?? "Failed to load bill."); }
  };
  useEffect(() => { void load(); }, [id]);
  if (error) return <div className="admin-workspace"><ErrorState message={error} /></div>;
  if (!bill) return <div className="admin-workspace"><Skeleton lines={6} /></div>;
  const balance = Number(bill.balance || 0);
  const isIpd = bill.kind === "IPD" || !!bill.admission_id;
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">{eyebrow} / Pharmacy / Bills</p>
          <h1>{bill.patient?.first_name || ""} {bill.patient?.last_name || ""} <span style={{ color:"#64748b", fontSize:16 }}>Bill #{bill.id}</span></h1>
          <p>{isIpd ? "IPD admission bill" : "OPD/walk-in/appointment bill"} · Status: {bill.status} · {balance > 0 ? `Balance ${tsh(balance)}` : "Paid in full"}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Link to={`${basePath}/bills`} className="admin-outline-button"><ArrowLeft size={16} /> Back</Link></div>
      </div>
      <Card className="admin-chart-card">
        <div className="admin-card-heading"><div><h2>Bill summary</h2></div></div>
        <div className="ipd-info-grid">
          <div className="ipd-info-item"><span className="ipd-info-item__label">Total</span><strong className="ipd-info-item__value">{tsh(Number(bill.total || 0))}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Paid</span><strong className="ipd-info-item__value">{tsh(Number(bill.paid || 0))}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Balance</span><strong className="ipd-info-item__value">{tsh(balance)}</strong></div>
          <div className="ipd-info-item"><span className="ipd-info-item__label">Status</span><strong className="ipd-info-item__value" style={{ textTransform:"capitalize" }}>{String(bill.payment_status || bill.status || "-").replace(/_/g," ")}</strong></div>
        </div>
        <div style={{ marginTop: 14, display: "flex", gap: 8, flexWrap: "wrap" }}>
          {canCashier && bill.status === "open" && balance > 0 ? (
            <button className="admin-primary-button" disabled={busy} onClick={async ()=>{ if(!window.confirm(`Confirm receiving ${tsh(balance)} full payment?`)) return; setBusy(true); try { await apiPost("/visit-billing/", { action:"payment", id: bill.id, amount: balance, method:"cash", request_key: crypto.randomUUID() }); notify("success", "Payment confirmed."); await load(); } catch(e:any){ notify("error", e?.message ?? "Payment failed."); } finally { setBusy(false); } }}>{busy?"Saving...":"Confirm full payment"}</button>
          ) : null}
          {canCashier && bill.status === "open" && balance <= 0 ? (
            <button className="admin-primary-button" disabled={busy} onClick={async ()=>{ if(!window.confirm(isIpd ? "Clear/finalize this IPD bill?" : "Finalize this OPD bill?")) return; setBusy(true); try { await apiPost("/visit-billing/", { action:"close", id: bill.id }); notify("success","Bill finalized/cleared."); await load(); } catch(e:any){ notify("error", e?.message ?? "Could not finalize bill."); } finally { setBusy(false); } }}>{busy?"Saving...":(isIpd ? "Clear bill" : "Finalize bill")}</button>
          ) : null}
          {bill.status !== "open" ? <span className="admin-status-pill is-confirmed">Bill cleared</span> : null}
          {!canCashier && bill.status === "open" ? <span style={{ fontSize: 13, color: "#64748b" }}>View only. Reception/Admin confirms payment and finalizes.</span> : null}
        </div>
      </Card>
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Charges</h2></div></div>
        {!(bill.charges||[]).length ? <EmptyState title="No charges" description="No charges on this bill." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Charge</th><th>Category</th><th>Qty</th><th>Amount</th><th>Paid</th></tr></thead><tbody>
            {(bill.charges||[]).map((c:any)=> (
              <tr key={c.id}><td>{c.label}</td><td>{c.category}</td><td>{c.quantity}</td><td>{c.total == null ? "Pending" : tsh(Number(c.total||0))}</td><td>{tsh(Number(c.paid||0))}</td></tr>
            ))}
          </tbody></table></div>
        )}
      </Card>
    </div>
  );
}

export function CoordinatorPharmacyReportsScreen({ basePath = "/coordinator/pharmacy", eyebrow = "Coordinator" }: BaseProps) {
  const [report, setReport] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await pharmacyReports();
        if (alive) setReport((res as any)?.data ?? res);
      } catch (e: any) { if (alive) setError(e?.message ?? "Failed to load reports."); }
    })();
    return () => { alive = false; };
  }, []);
  const stockRows = Array.isArray(report?.stock) ? report.stock : [];
  const dispensedRows = Array.isArray(report?.dispensed) ? report.dispensed : [];
  const billing = report?.billing ?? null;
  const totalDispensed = dispensedRows.reduce((n: number, r: any) => n + Number(r.quantity || 0), 0);
  const billed = Number(billing?._sum?.total_amount || 0);
  const paid = Number(billing?._sum?.paid_amount || 0);
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">{eyebrow} / Pharmacy</p>
          <h1>Reports</h1>
          <p>Stock, dispensing usage and billing reports.</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><Link to={basePath} className="admin-outline-button"><ArrowLeft size={16} /> Back</Link></div>
      </div>
      {error ? <ErrorState message={error} /> : !report ? <Skeleton lines={6} /> : (
        <>
          <div className="admin-metrics">
            <Card className="admin-metric"><span className="admin-metric__label">Stock entries</span><strong>{stockRows.length}</strong></Card>
            <Card className="admin-metric"><span className="admin-metric__label">Dispensed items</span><strong>{totalDispensed}</strong></Card>
            <Card className="admin-metric"><span className="admin-metric__label">Total billed</span><strong>{tsh(billed)}</strong></Card>
            <Card className="admin-metric"><span className="admin-metric__label">Total paid</span><strong>{tsh(paid)}</strong></Card>
          </div>
          <Card className="admin-table-card">
            <div className="admin-card-heading"><div><h2>Stock report</h2></div></div>
            {stockRows.length === 0 ? <EmptyState title="No stock entries" description="No medicines found." /> : (
              <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Medicine</th><th>Stock</th><th>Reorder level</th></tr></thead><tbody>
                {stockRows.map((r: any) => (<tr key={r.id}><td>{r.name}</td><td>{r.stock ?? 0}</td><td>{r.reorder_level ?? 0}</td></tr>))}
              </tbody></table></div>
            )}
          </Card>
          <Card className="admin-table-card">
            <div className="admin-card-heading"><div><h2>Dispensed usage</h2></div></div>
            {dispensedRows.length === 0 ? <EmptyState title="No dispensing usage" description="No usage recorded." /> : (
              <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Medicine</th><th>Quantity</th><th>Total price</th></tr></thead><tbody>
                {dispensedRows.map((r: any) => (<tr key={r.medicine_id}><td>{r.medicine_id ?? "-"}</td><td>{r.quantity ?? 0}</td><td>{tsh(Number(r.total_price || 0))}</td></tr>))}
              </tbody></table></div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
