import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams, useNavigate, useLocation } from "react-router-dom";
import { AlertTriangle, ArrowRight, Boxes, CalendarClock, ClipboardList, PackageCheck, Pill, ReceiptText, TrendingUp, Wallet } from "lucide-react";
import { useToast, useSession } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { expiryReport, getBillDetail, listBills, listDispenses, listInventory, listMedicines, listPharmacyPrescriptions, payBill, pharmacyAction, pharmacyAudit, pharmacyDashboard, pharmacyReports, saveBatch } from "../api/pharmacy";
import { createCategory, listCategories } from "../api/medicines";

function money(v:any){ return "TSh " + new Intl.NumberFormat(undefined,{maximumFractionDigits:0}).format(Math.round(Number(v||0))); }
function d(v:any){ if(!v) return "-"; const x=new Date(v); return Number.isNaN(x.getTime())?String(v):x.toLocaleDateString(); }
function dt(v:any){ if(!v) return "-"; const x=new Date(v); return Number.isNaN(x.getTime())?String(v):x.toLocaleString(); }

export function PharmacyScreen({ section = "dashboard" }: { section?: string }) {
  const { search, pathname } = useLocation();
  const navigate = useNavigate();
  const { notify } = useToast();
  const { user } = useSession();
  const canManage = (user?.role as string) === 'pharmacist';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dash, setDash] = useState<any>(null);
  const [medicines, setMedicines] = useState<any[]>([]);
  const [inventory, setInventory] = useState<any[]>([]);
  const [prescriptions, setPrescriptions] = useState<any[]>([]);
  const [dispenses, setDispenses] = useState<any[]>([]);
  const [bills, setBills] = useState<any[]>([]);
  const [expiry, setExpiry] = useState<any>({ expired:[], expiring_soon:[] });
  const [reports, setReports] = useState<any>(null);
  const [audit, setAudit] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const [prescriptionSearch, setPrescriptionSearch] = useState("");

  const [batchForm, setBatchForm] = useState<any>({ medicine_id:"", batch_number:"", expiry_date:"", quantity:"0", received_qty:"0", location:"", supplier:"", purchase_price:"0" });
  const [dispenseForm, setDispenseForm] = useState<any>({ type: section === "dispensing-ipd" ? "IPD" : "OPD", patient_id:"", admission_id:"", prescription_id:"", notes:"", medicine_id:"", batch_id:"", quantity:"1", unit_price:"" });
  const [dispenseItems, setDispenseItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [catName, setCatName] = useState("");

  const loadCategories = useCallback(async () => {
    try { const r = await listCategories(); const body: any = r as any; setCategories(body?.data ?? body ?? []); } catch {}
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [dRes, mRes, iRes, pRes, dispRes, bRes, eRes, rRes, aRes] = await Promise.all([
        pharmacyDashboard().catch(()=>({data:null})),
        listMedicines().catch(()=>({data:[]})),
        listInventory().catch(()=>({data:[]})),
        listPharmacyPrescriptions().catch(()=>({data:[]})),
        listDispenses().catch(()=>({data:[]})),
        listBills().catch(()=>({data:[]})),
        expiryReport().catch(()=>({data:{expired:[],expiring_soon:[]}})),
        pharmacyReports().catch(()=>({data:null})),
        pharmacyAudit().catch(()=>({data:[]})),
      ]);
      setDash((dRes as any).data ?? null);
      setMedicines(((mRes as any).data ?? []) as any[]);
      setInventory(((iRes as any).data ?? []) as any[]);
      const prescriptionId = section === "prescriptions" ? new URLSearchParams(search).get("prescription") : null;
      const rows = ((pRes as any).data ?? []) as any[];
      setPrescriptions(prescriptionId ? rows.filter(p => String(p.id) === prescriptionId) : rows);
      setDispenses(((dispRes as any).data ?? []) as any[]);
      setBills(((bRes as any).data ?? []) as any[]);
      setExpiry(((eRes as any).data ?? {expired:[],expiring_soon:[]}) as any);
      setReports((rRes as any).data ?? null);
      setAudit(((aRes as any).data ?? []) as any[]);
      setError(null);
    } catch (e:any) { setError(e?.message ?? "Failed to load pharmacy data."); }
    finally { setLoading(false); }
  }, [section, search]);
  useEffect(() => { void load(); void loadCategories(); }, [load, loadCategories]);

  const filteredMedicines = useMemo(() => { const s=q.trim().toLowerCase(); if(!s) return medicines; return medicines.filter((m:any)=>[m.name,m.generic_name,m.category,m.manufacturer].some((v:any)=>String(v||"").toLowerCase().includes(s))); }, [medicines,q]);
  const stockRows = useMemo(() => medicines.map((m:any)=>({ ...m, stock: (m.batches||[]).reduce((a:number,b:any)=>a+(b.quantity||0),0) })), [medicines]);

  async function onSaveBatch(e:any){ e.preventDefault(); try { await saveBatch({ ...batchForm, medicine_id:Number(batchForm.medicine_id), quantity:Number(batchForm.quantity||0), received_qty:Number(batchForm.received_qty||batchForm.quantity||0), purchase_price:Number(batchForm.purchase_price||0) }); notify("success","Batch saved."); setBatchForm({ medicine_id:"", batch_number:"", expiry_date:"", quantity:"0", received_qty:"0", location:"", supplier:"", purchase_price:"0" }); await load(); } catch(err:any){ notify("error", err?.message ?? "Could not save batch."); } }


  async function onPay(billId:number, total:number){ const linked = bills.find(b=>b.id===billId)?.visit_account_id; if(linked) { window.location.assign("/billing/visits/"+linked); return; } const amount = window.prompt("Amount to pay", String(total)); if(amount==null) return; try { await payBill({ id: billId, amount: Number(amount), payment_method: "cash" }); notify("success","Payment recorded."); await load(); } catch(err:any){ notify("error", err?.message ?? "Could not record payment."); } }

  const titleMap:any = { dashboard:"Pharmacy Dashboard", catalogue:"Medicine Catalogue", inventory:"Inventory Management", "inventory-new":"Add batch", prescriptions:"Prescription Management", expiry:"Expiry Management", billing:"Pharmacy Billing", "billing-opd":"Outpatient Billing", reports:"Reports and Analytics", audit:"Audit and Approvals" };
  const subtitleMap:any = { dashboard:"Daily pharmacy overview.", catalogue:"All registered medicines.", inventory:"Quantities, batches and locations.", "inventory-new":"Add or update a stock batch.", prescriptions:"OPD and IPD prescriptions.", expiry:"Expiring and expired medicines.", billing:"Medicine charges and payments.", "billing-opd":"Outpatient billing (OPD) only.", reports:"Stock, dispensing and financial reports.", audit:"Track pharmacy transactions." };

  return <div className="admin-workspace">
    <div className="admin-page-header"><div><p className="admin-eyebrow">Pharmacy</p><h1>{titleMap[section] || "Pharmacy"}</h1><p>{subtitleMap[section] || ""}</p></div></div>
    {error && <ErrorState message={error} onRetry={() => void load()} />}
    {loading ? <Skeleton lines={8} /> : <>
      {section === "dashboard" && <>
        {(() => {
          const opdToday = dispenses.filter((x:any)=>x.type==="OPD" && new Date(x.dispensed_at).toDateString()===new Date().toDateString()).length;
          const ipdToday = dispenses.filter((x:any)=>x.type==="IPD" && new Date(x.dispensed_at).toDateString()===new Date().toDateString()).length;
          const paid = bills.filter((b:any)=>b.status==="paid").reduce((a:number,b:any)=>a+Number(b.total_amount||0),0);
          const outstanding = bills.filter((b:any)=>b.status!=="paid").reduce((a:number,b:any)=>a+(Number(b.total_amount||0)-Number(b.paid_amount||0)),0);
          const medName = (id:any)=> (medicines.find((m:any)=>String(m.id)===String(id))?.name) || ("Medicine #"+id);
          const dispMap = new Map<string,number>();
          for (const d of dispenses) for (const it of (d.items||[])) { const k = it.medicine?.name || medName(it.medicine_id); dispMap.set(k, (dispMap.get(k)||0) + Number(it.quantity||0)); }
          const topDispensed = Array.from(dispMap.entries()).map(([name,qty])=>({name,qty})).sort((a,b)=>b.qty-a.qty).slice(0,6);
          const low = stockRows.filter((m:any)=>m.stock <= m.reorder_level).sort((a:any,b:any)=>a.stock-b.stock).slice(0,6);
          const maxTop = Math.max(1, ...topDispensed.map(x=>x.qty));
          const statusBars = [
            { label: "Active medicines", value: Number(dash?.medicines ?? 0), color: "#0f766e" },
            { label: "Low stock items", value: Number(dash?.low_stock ?? 0), color: "#d97706" },
            { label: "Expired batches", value: Number(dash?.expired_batches ?? 0), color: "#dc2626" },
            { label: "Expiring soon", value: Number(dash?.expiring_soon ?? 0), color: "#f97316" },
            { label: "Pending bills", value: Number(dash?.pending_bills ?? 0), color: "#7c3aed" },
          ];
          const maxStatus = Math.max(1, ...statusBars.map(x=>x.value));
          const donut = [
            { label: "OPD today", value: opdToday, color: "#0f766e" },
            { label: "IPD today", value: ipdToday, color: "#2563eb" },
          ];
          const donutTotal = donut.reduce((a,b)=>a+b.value,0);
          const r=62,circ=2*Math.PI*r; let off=0;
          const alertsCount = low.length + (expiry.expired||[]).length + (expiry.expiring_soon||[]).length;
          const kpis = [
            { label: "Active medicines", value: String(dash?.medicines ?? 0), detail: "Available in catalogue", tone: "#0f766e", bg: "#ecfdf5", icon: <Pill size={18} /> },
            { label: "Low stock", value: String(dash?.low_stock ?? 0), detail: "Need reorder attention", tone: "#b45309", bg: "#fffbeb", icon: <AlertTriangle size={18} /> },
            { label: "Expired batches", value: String(dash?.expired_batches ?? 0), detail: "Remove from use", tone: "#dc2626", bg: "#fef2f2", icon: <CalendarClock size={18} /> },
            { label: "Dispenses today", value: String(dash?.dispenses_today ?? 0), detail: `OPD ${opdToday} · IPD ${ipdToday}`, tone: "#1d4ed8", bg: "#eff6ff", icon: <PackageCheck size={18} /> },
            { label: "Outstanding", value: money(outstanding), detail: "Unpaid balance", tone: "#7c3aed", bg: "#f5f3ff", icon: <Wallet size={18} /> },
            { label: "Collected", value: money(paid), detail: "Paid bills total", tone: "#166534", bg: "#f0fdf4", icon: <ReceiptText size={18} /> },
          ];
          return <div style={{ display: "grid", gap: 18 }}>
            <div style={{ background: "linear-gradient(135deg, #0f766e 0%, #134e4a 45%, #1e3a5f 100%)", borderRadius: 24, padding: "28px 28px 24px", color: "#fff", boxShadow: "0 18px 40px rgba(15,118,110,0.18)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
                <div>
                  <p style={{ margin: 0, fontSize: 12, letterSpacing: "0.12em", textTransform: "uppercase", color: "rgba(255,255,255,0.72)", fontWeight: 700 }}>Pharmacy workspace</p>
                  <h1 style={{ margin: "8px 0 6px", fontSize: 32, lineHeight: 1.1, fontWeight: 800, color: "#fff" }}>Pharmacy overview</h1>
                  <p style={{ margin: 0, color: "rgba(255,255,255,0.82)", maxWidth: 620, fontSize: 14, lineHeight: 1.6 }}>Track stock health, dispensing activity, billing, and alerts in one place.</p>
                </div>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <Link to="/pharmacy/dispensing" style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "#fff", color: "#0f766e", padding: "11px 16px", borderRadius: 12, fontWeight: 700, textDecoration: "none", fontSize: 14 }}>Dispense <ArrowRight size={15} /></Link>
                  <Link to="/pharmacy/inventory" style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "rgba(255,255,255,0.12)", color: "#fff", padding: "11px 16px", borderRadius: 12, fontWeight: 700, textDecoration: "none", fontSize: 14, border: "1px solid rgba(255,255,255,0.22)" }}>Inventory</Link>
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginTop: 22 }}>
                {[
                  { label: "Today's dispenses", value: String(dash?.dispenses_today ?? 0), sub: `OPD ${opdToday} / IPD ${ipdToday}` },
                  { label: "Revenue today", value: money(dash?.revenue_today ?? 0), sub: "Collected today" },
                  { label: "Pending bills", value: String(dash?.pending_bills ?? 0), sub: "Need payment follow-up" },
                  { label: "Alerts", value: String(alertsCount), sub: "Stock + expiry attention" },
                ].map((s) => (
                  <div key={s.label} style={{ background: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.14)", borderRadius: 16, padding: "14px 16px", backdropFilter: "blur(4px)" }}>
                    <div style={{ fontSize: 12, color: "rgba(255,255,255,0.72)", textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 700 }}>{s.label}</div>
                    <div style={{ marginTop: 8, fontSize: 26, fontWeight: 800, color: "#fff", lineHeight: 1.1 }}>{s.value}</div>
                    <div style={{ marginTop: 6, fontSize: 12, color: "rgba(255,255,255,0.72)" }}>{s.sub}</div>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 14 }}>
              {kpis.map((m:any)=>(
                <div key={m.label} style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 18, padding: "18px 16px", boxShadow: "0 4px 14px rgba(15,23,42,0.04)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
                    <span style={{ width: 38, height: 38, borderRadius: 12, background: m.bg, color: m.tone, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{m.icon}</span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: m.tone, background: m.bg, padding: "4px 8px", borderRadius: 999 }}>{m.label === "Outstanding" || m.label === "Collected" ? "Finance" : "Stock"}</span>
                  </div>
                  <div style={{ marginTop: 16, fontSize: 28, fontWeight: 800, color: "#0f172a", lineHeight: 1.1, wordBreak: "break-word" }}>{m.value}</div>
                  <div style={{ marginTop: 6, fontSize: 13, fontWeight: 700, color: "#334155" }}>{m.label}</div>
                  <div style={{ marginTop: 4, fontSize: 12, color: "#64748b", lineHeight: 1.45 }}>{m.detail}</div>
                </div>
              ))}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 18 }}>
              <Card className="admin-chart-card" style={{ borderRadius: 20, border: "1px solid #e5e7eb", boxShadow: "0 6px 18px rgba(15,23,42,0.04)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", marginBottom: 18 }}>
                  <div><p className="admin-eyebrow" style={{ marginBottom: 6 }}>Operations</p><h2 style={{ margin: 0, fontSize: 22, color: "#0f172a" }}>Stock & workflow health</h2><p style={{ margin: "6px 0 0", color: "#64748b", fontSize: 14 }}>What needs attention right now.</p></div>
                  <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, padding: "10px 12px", textAlign: "right" }}><div style={{ fontSize: 11, color: "#64748b", textTransform: "uppercase", fontWeight: 700 }}>Total records</div><div style={{ fontSize: 20, fontWeight: 800, color: "#0f172a" }}>{dispenses.length}</div></div>
                </div>
                <div style={{ display: "grid", gap: 14 }}>
                  {statusBars.map((row) => (
                    <div key={row.label}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginBottom: 7, fontSize: 13 }}>
                        <span style={{ color: "#334155", fontWeight: 600 }}>{row.label}</span>
                        <strong style={{ color: "#0f172a" }}>{row.value}</strong>
                      </div>
                      <div style={{ height: 12, background: "#edf2f7", borderRadius: 999, overflow: "hidden" }}>
                        <div style={{ width: `${(row.value/maxStatus)*100}%`, minWidth: row.value>0?10:0, height: "100%", background: `linear-gradient(90deg, ${row.color}, ${row.color}cc)`, borderRadius: 999 }} />
                      </div>
                    </div>
                  ))}
                </div>
                <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid #e2e8f0", display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 12 }}>
                  {[{label:"Expiring soon",value:String(dash?.expiring_soon ?? 0),sub:"Next 30 days"},{label:"Revenue today",value:money(dash?.revenue_today ?? 0),sub:"Collected today"},{label:"Pending bills",value:String(dash?.pending_bills ?? 0),sub:"Awaiting payment"}].map((x) => (
                    <div key={x.label} style={{ background: "#f8fafc", borderRadius: 14, padding: "14px 14px" }}>
                      <div style={{ fontSize: 12, color: "#64748b", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>{x.label}</div>
                      <div style={{ marginTop: 8, fontSize: 22, fontWeight: 800, color: "#0f172a" }}>{x.value}</div>
                      <div style={{ marginTop: 4, fontSize: 12, color: "#64748b" }}>{x.sub}</div>
                    </div>
                  ))}
                </div>
              </Card>

              <Card className="admin-chart-card" style={{ borderRadius: 20, border: "1px solid #e5e7eb", boxShadow: "0 6px 18px rgba(15,23,42,0.04)" }}>
                <div style={{ marginBottom: 18 }}><p className="admin-eyebrow" style={{ marginBottom: 6 }}>Today's activity</p><h2 style={{ margin: 0, fontSize: 22, color: "#0f172a" }}>Dispensing mix</h2><p style={{ margin: "6px 0 0", color: "#64748b", fontSize: 14 }}>OPD vs IPD dispensing today.</p></div>
                <div style={{ display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" }}>
                  <div style={{ position: "relative", width: 170, height: 170, margin: "0 auto" }}>
                    <svg viewBox="0 0 160 160" style={{ width: 170, height: 170, transform: "rotate(-90deg)" }}>
                      <circle cx="80" cy="80" r={r} fill="none" stroke="#e5e7eb" strokeWidth="18" />
                      {(donutTotal>0 ? donut : [{label:"No dispenses",value:1,color:"#cbd5e1"}]).map((p) => {
                        const len = (p.value/Math.max(1,donutTotal||1))*circ;
                        const seg = <circle key={p.label} cx="80" cy="80" r={r} fill="none" stroke={p.color} strokeWidth="18" strokeDasharray={`${len} ${circ-len}`} strokeDashoffset={-off} strokeLinecap={donutTotal>0?"butt":"round"} />;
                        off += len; return seg;
                      })}
                    </svg>
                    <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column" }}>
                      <div style={{ fontSize: 30, fontWeight: 800, color: "#0f172a", lineHeight: 1 }}>{donutTotal}</div>
                      <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>today</div>
                    </div>
                  </div>
                  <div style={{ flex: 1, minWidth: 180, display: "grid", gap: 12 }}>
                    {donut.map(p => (
                      <div key={p.label} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 0", borderBottom: "1px solid #e2e8f0" }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 10, color: "#334155", fontWeight: 600 }}><span style={{ width: 10, height: 10, borderRadius: 999, background: p.color }} />{p.label}</span>
                        <strong style={{ color: "#0f172a", fontSize: 16 }}>{p.value}</strong>
                      </div>
                    ))}
                    <div style={{ background: "#f8fafc", borderRadius: 14, padding: 14, display: "grid", gap: 10 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}><span style={{ color: "#64748b", fontSize: 13 }}>Outstanding balance</span><strong style={{ color: "#0f172a" }}>{money(outstanding)}</strong></div>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}><span style={{ color: "#64748b", fontSize: 13 }}>Collected total</span><strong style={{ color: "#166534" }}>{money(paid)}</strong></div>
                    </div>
                  </div>
                </div>
              </Card>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 18 }}>
              <Card className="admin-table-card" style={{ borderRadius: 20, border: "1px solid #e5e7eb", boxShadow: "0 6px 18px rgba(15,23,42,0.04)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", marginBottom: 16 }}>
                  <div><p className="admin-eyebrow" style={{ marginBottom: 6 }}>Performance</p><h2 style={{ margin: 0, fontSize: 22, color: "#0f172a" }}>Top dispensed medicines</h2><p style={{ margin: "6px 0 0", color: "#64748b", fontSize: 14 }}>Most used medicines by quantity.</p></div>
                  <span style={{ background: "#ecfdf5", color: "#0f766e", padding: "8px 10px", borderRadius: 10, fontSize: 12, fontWeight: 700 }}><TrendingUp size={14} style={{ verticalAlign: "-2px" }} /> Usage</span>
                </div>
                {topDispensed.length === 0 ? <EmptyState title="No dispensing data" description="Dispensed medicines will appear here." /> : (
                  <div style={{ display: "grid", gap: 14 }}>
                    {topDispensed.map((row, idx) => (
                      <div key={row.name} style={{ display: "grid", gridTemplateColumns: "28px minmax(0,1fr) auto", gap: 12, alignItems: "center" }}>
                        <span style={{ width: 28, height: 28, borderRadius: 8, background: idx===0?"#0f766e":"#f1f5f9", color: idx===0?"#fff":"#475569", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 800 }}>{idx+1}</span>
                        <div>
                          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginBottom: 6, fontSize: 13 }}>
                            <span style={{ color: "#0f172a", fontWeight: 600 }}>{row.name}</span><span style={{ color: "#64748b" }}>{row.qty} units</span>
                          </div>
                          <div style={{ height: 10, background: "#edf2f7", borderRadius: 999, overflow: "hidden" }}>
                            <div style={{ width: `${(row.qty/maxTop)*100}%`, height: "100%", background: idx===0?"linear-gradient(90deg,#0f766e,#14b8a6)":"linear-gradient(90deg,#60a5fa,#2563eb)", borderRadius: 999 }} />
                          </div>
                        </div>
                        <strong style={{ color: "#0f172a" }}>{row.qty}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="admin-table-card" style={{ borderRadius: 20, border: "1px solid #e5e7eb", boxShadow: "0 6px 18px rgba(15,23,42,0.04)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", marginBottom: 16 }}>
                  <div><p className="admin-eyebrow" style={{ marginBottom: 6 }}>Attention needed</p><h2 style={{ margin: 0, fontSize: 22, color: "#0f172a" }}>Stock & expiry alerts</h2><p style={{ margin: "6px 0 0", color: "#64748b", fontSize: 14 }}>Items that need action.</p></div>
                  <span style={{ background: alertsCount>0?"#fff7ed":"#ecfdf5", color: alertsCount>0?"#c2410c":"#166534", padding: "8px 10px", borderRadius: 10, fontSize: 12, fontWeight: 700 }}>{alertsCount} alerts</span>
                </div>
                {low.length === 0 && (expiry.expired||[]).length === 0 && (expiry.expiring_soon||[]).length === 0 ? (
                  <EmptyState title="No alerts" description="Stock and expiry are in good shape." />
                ) : (
                  <div style={{ display: "grid", gap: 10 }}>
                    {low.map((m:any)=>(<div key={"low-"+m.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", padding: "12px 14px", border: "1px solid #fee2e2", background: "#fffaf9", borderRadius: 14 }}><div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}><span style={{ color: "#dc2626", marginTop: 2 }}><Boxes size={16} /></span><div><div style={{ fontWeight: 700, color: "#0f172a", fontSize: 14 }}>{m.name}</div><div style={{ fontSize: 12, color: "#64748b", marginTop: 3 }}>{m.stock} in stock · reorder at {m.reorder_level}</div></div></div><span style={{ fontSize: 11, fontWeight: 800, color: "#b91c1c", background: "#fee2e2", padding: "5px 8px", borderRadius: 999, whiteSpace: "nowrap" }}>Low stock</span></div>))}
                    {(expiry.expired||[]).slice(0,4).map((b:any)=>(<div key={"exp-"+b.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", padding: "12px 14px", border: "1px solid #fecaca", background: "#fef2f2", borderRadius: 14 }}><div><div style={{ fontWeight: 700, color: "#0f172a", fontSize: 14 }}>{b.medicine?.name}</div><div style={{ fontSize: 12, color: "#64748b", marginTop: 3 }}>Batch {b.batch_number} · expired {d(b.expiry_date)}</div></div><span style={{ fontSize: 11, fontWeight: 800, color: "#991b1b", background: "#fee2e2", padding: "5px 8px", borderRadius: 999, whiteSpace: "nowrap" }}>Expired</span></div>))}
                    {(expiry.expiring_soon||[]).slice(0,4).map((b:any)=>(<div key={"soon-"+b.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", padding: "12px 14px", border: "1px solid #fed7aa", background: "#fff7ed", borderRadius: 14 }}><div><div style={{ fontWeight: 700, color: "#0f172a", fontSize: 14 }}>{b.medicine?.name}</div><div style={{ fontSize: 12, color: "#64748b", marginTop: 3 }}>Batch {b.batch_number} · expires {d(b.expiry_date)}</div></div><span style={{ fontSize: 11, fontWeight: 800, color: "#c2410c", background: "#ffedd5", padding: "5px 8px", borderRadius: 999, whiteSpace: "nowrap" }}>Expiring soon</span></div>))}
                  </div>
                )}
              </Card>
            </div>

            <Card className="admin-table-card" style={{ borderRadius: 20, border: "1px solid #e5e7eb", boxShadow: "0 6px 18px rgba(15,23,42,0.04)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", marginBottom: 16, flexWrap: "wrap" }}>
                <div><p className="admin-eyebrow" style={{ marginBottom: 6 }}>Recent activity</p><h2 style={{ margin: 0, fontSize: 22, color: "#0f172a" }}>Latest dispensing transactions</h2><p style={{ margin: "6px 0 0", color: "#64748b", fontSize: 14 }}>Most recent OPD and IPD dispenses.</p></div>
                <Link to="/pharmacy/dispensing" style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "#0f766e", fontWeight: 700, textDecoration: "none", fontSize: 14 }}>Open dispensing <ArrowRight size={15} /></Link>
              </div>
              {dispenses.length === 0 ? <EmptyState title="No dispenses yet" description="Dispensing activity will appear here." /> : (
                <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Time</th><th>Type</th><th>Patient</th><th>Items</th><th>Amount</th><th>Status</th></tr></thead><tbody>
                  {dispenses.slice(0,8).map((x:any)=>{ const name = x.patient ? ((x.patient.first_name||"")+" "+(x.patient.last_name||"")).trim() || x.patient.username : ("Patient #"+(x.patient_id||"-")); return <tr key={x.id}><td style={{ whiteSpace: "nowrap" }}>{dt(x.dispensed_at)}</td><td><span className={"admin-status-pill "+(x.type==="IPD"?"is-pending":"is-confirmed")}>{x.type}</span></td><td style={{ fontWeight: 600, color: "#0f172a" }}>{name}</td><td style={{ color: "#475569" }}>{(x.items||[]).map((it:any)=>(it.medicine?.name||"Medicine")+" x"+it.quantity).join(", ") || "-"}</td><td style={{ fontWeight: 700, color: "#0f172a" }}>{money(x.bill?.total_amount ?? (x.items||[]).reduce((a:number,it:any)=>a+Number(it.total_price||0),0))}</td><td><span style={{ fontSize: 12, fontWeight: 700, color: (x.bill?.status||x.status)==="paid"?"#166534":"#92400e", background: (x.bill?.status||x.status)==="paid"?"#dcfce7":"#fef3c7", padding: "5px 10px", borderRadius: 999 }}>{x.bill?.status || x.status || "-"}</span></td></tr>; })}
                </tbody></table></div>
              )}
            </Card>
          </div>;
        })()}
      </>}

      {section === "catalogue" && <>
        <Card className={`admin-table-card ${pathname.startsWith("/doctor/") ? "doctor-medicine-availability" : ""}`}><div className="admin-card-heading"><div><h2>Medicine catalogue</h2><p>All registered medicines.</p></div><div style={{display:"flex",gap:8,alignItems:"center"}}><input value={q} onChange={(e)=>setQ(e.target.value)} placeholder="Search medicines..." style={{padding:"10px 12px",border:"1px solid #dbe3ef",borderRadius:10}} />{canManage && <Link className="admin-primary-button" to="/pharmacy/catalogue/new">Add medicine</Link>}</div></div>
          {filteredMedicines.length===0 ? <EmptyState title="No medicines" description="Add medicines to the catalogue." /> : <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Name</th><th>Category</th><th>Strength/Form</th><th>Stock</th><th>Reorder</th><th>Price</th></tr></thead>
              <tbody>{stockRows.filter((m:any)=>filteredMedicines.some((f:any)=>f.id===m.id)).map((m:any)=><tr key={m.id}>
                <td><Link to={(pathname.startsWith("/doctor/") ? "/doctor/medicine-availability/" : "/pharmacy/catalogue/")+m.id} style={{color:"#0f766e",fontWeight:700,textDecoration:"none"}}>{m.name}</Link><div style={{fontSize:12,color:"#64748b"}}>{m.generic_name||""}</div></td>
                <td data-label="Category">{m.category||"-"}</td>
                <td data-label="Strength/Form">{[m.strength,m.form].filter(Boolean).join(" ")||"-"}</td>
                <td data-label="Stock">{m.stock}</td>
                <td data-label="Reorder">{m.reorder_level}</td>
                <td data-label="Price">{money(m.selling_price)}</td>
              </tr>)}</tbody>
            </table>
          </div>}
        </Card>
      </>}

      {section === "inventory-new" && <>
        {canManage ? <Card className="admin-chart-card" style={{marginBottom:16}}><div className="admin-card-heading"><div><h2>Add / update batch</h2><p>Quantities, batches and locations.</p></div><Link className="admin-outline-button" to="/pharmacy/inventory">Back to inventory</Link></div>
          <form onSubmit={onSaveBatch}><div className="admin-form-grid">
            <label className="admin-field"><span>Medicine</span><select value={batchForm.medicine_id} onChange={(e)=>setBatchForm({...batchForm,medicine_id:e.target.value})}><option value="">Select medicine...</option>{medicines.map((m:any)=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
            <TextField id="bn" label="Batch number" value={batchForm.batch_number} onChange={(e:any)=>setBatchForm({...batchForm,batch_number:e.target.value})} />
            <label className="admin-field"><span>Expiry date</span><input type="date" value={batchForm.expiry_date} onChange={(e)=>setBatchForm({...batchForm,expiry_date:e.target.value})} /></label>
            <TextField id="qty" label="Quantity" value={batchForm.quantity} onChange={(e:any)=>setBatchForm({...batchForm,quantity:e.target.value})} />
            <TextField id="loc" label="Location" value={batchForm.location} onChange={(e:any)=>setBatchForm({...batchForm,location:e.target.value})} />
            <TextField id="sup" label="Supplier" value={batchForm.supplier} onChange={(e:any)=>setBatchForm({...batchForm,supplier:e.target.value})} />
            <TextField id="pp" label="Purchase price" value={batchForm.purchase_price} onChange={(e:any)=>setBatchForm({...batchForm,purchase_price:e.target.value})} />
          </div><div style={{marginTop:12}}><button className="admin-primary-button" type="submit">Save batch</button></div></form>
        </Card> : <Card className="admin-chart-card"><EmptyState title="Not available" description="Only pharmacy staff can add batches." /></Card>}
      </>}

      {section === "inventory" && <>
        <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Inventory batches</h2><p>Current stock by batch and location.</p></div>{canManage && <Link className="admin-primary-button" to="/pharmacy/inventory/new">Add batch</Link>}</div>
          {inventory.length===0 ? <EmptyState title="No inventory batches" description="Add batches to track stock." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th>Qty</th><th>Location</th><th>Supplier</th></tr></thead><tbody>{inventory.map((b:any)=>(<tr key={b.id}><td>{b.medicine?.name||b.medicine_id}</td><td>{b.batch_number}</td><td>{d(b.expiry_date)}</td><td>{b.quantity}</td><td>{b.location||"-"}</td><td>{b.supplier||"-"}</td></tr>))}</tbody></table></div>}
        </Card>
      </>}

      {section === "nurse-prescriptions" && <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Prescriptions</h2><p>All prescriptions. Open to review and confirm.</p></div></div>
        {prescriptions.filter((p:any)=>(p.items||[]).some((it:any)=>!(Math.max(0, Number(it.quantity||0)-Number(it.dispensed_qty||0))<=0 && Number(it.quantity||0)>0))).length===0 ? <EmptyState title="No pending prescriptions" description="Confirmed prescriptions are in Billing." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Date</th><th>Patient</th><th>Doctor</th><th>Items</th><th></th></tr></thead><tbody>
          {prescriptions.filter((p:any)=>(p.items||[]).some((it:any)=>!(Math.max(0, Number(it.quantity||0)-Number(it.dispensed_qty||0))<=0 && Number(it.quantity||0)>0))).map((p:any)=>(
            <tr key={p.id}><td>{dt(p.created_at)}</td><td>{p.patient_name}</td><td>{p.doctor_name||"-"}</td><td>{(p.items||[]).map((it:any)=>it.medicine?.name || it.medication || "Medicine").join(", ")}</td><td><Link className="admin-outline-button" to={"/nurse/prescriptions/"+p.id}>Open</Link></td></tr>
          ))}
        </tbody></table></div>}
      </Card>}

      {section === "nurse-prescription-detail" && <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Prescription details</h2><p>Review and confirm to complete.</p></div><Link className="admin-outline-button" to="/nurse/prescriptions">Back</Link></div>
        {(() => { const pid = Number((window.location.pathname.match(/\/nurse\/prescriptions\/(\d+)/)||[])[1]); const p = prescriptions.find((x:any)=>Number(x.id)===pid); if(!p) return <EmptyState title="Prescription not found" description="This prescription is not available." />; const pending = (p.items||[]).filter((it:any)=>!(Math.max(0, Number(it.quantity||0)-Number(it.dispensed_qty||0))<=0 && Number(it.quantity||0)>0)); return (<div>
          <div style={{marginBottom:12}}><b>Patient:</b> {p.patient_name} &nbsp; <b>Doctor:</b> {p.doctor_name||"-"} &nbsp; <b>Date:</b> {dt(p.created_at)}</div>
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Medicine</th><th>Dosage</th><th>Usage</th><th>Qty</th><th>Mode</th><th>Status</th></tr></thead><tbody>{(p.items||[]).map((it:any)=>{ const remaining = Math.max(0, Number(it.quantity||0)-Number(it.dispensed_qty||0)); const done = remaining <= 0 && Number(it.quantity||0)>0; return <tr key={it.id}><td>{it.medicine?.name || it.medication || "Medicine"}</td><td>{it.dosage||"-"}</td><td>{it.usage || it.frequency || "-"}</td><td>{it.quantity ?? "-"}</td><td>{it.dosage_mode || "units"}</td><td>{done ? "Dispensed" : "Pending"}</td></tr>; })}</tbody></table></div>
          <div style={{marginTop:16}}>
            {pending.length===0 ? <span className="admin-status-pill is-confirmed">Completed</span> : <button className="admin-primary-button" type="button" onClick={async()=>{ try { for (const it of pending) { await pharmacyAction({ action: "confirm_prescription_item", prescription_item_id: it.id, quantity: Math.max(0, Number(it.quantity||0)-Number(it.dispensed_qty||0)) || it.quantity || 1, dosage_mode: it.dosage_mode || "units" }); } notify("success","Prescription confirmed and completed."); await load(); window.location.assign("/nurse/prescriptions"); } catch(err:any){ notify("error", err?.message || "Could not confirm prescription."); } }}>Confirm & Complete</button>}
          </div>
        </div>); })()}
      </Card>}

            {section === "doctor-prescriptions" && (() => {
        const pending = prescriptions.filter((p:any)=>(p.items||[]).some((it:any)=>!(Math.max(0, Number(it.quantity||0)-Number(it.dispensed_qty||0))<=0 && Number(it.quantity||0)>0)));
        const groups:any[] = [];
        const seen = new Map<string, any>();
        for (const p of pending) {
          const pid = p.patient_id ?? p.patient?.id ?? null;
          const key = pid != null ? `id:${pid}` : `name:${p.patient_name || p.id}`;
          if (!seen.has(key)) seen.set(key, { key, patient_id: pid, patient_name: p.patient_name || "Patient", doctor_name: p.doctor_name || "-", latest: p.created_at, count: 0 });
          const g = seen.get(key);
          g.count += 1;
          if (p.created_at && (!g.latest || new Date(p.created_at) > new Date(g.latest))) g.latest = p.created_at;
        }
        for (const g of seen.values()) groups.push(g);
        const term = prescriptionSearch.trim().toLowerCase();
        const filteredGroups = term ? groups.filter((g:any) => String(g.patient_name || "").toLowerCase().includes(term)) : groups;
        return (
          <Card className="admin-table-card">
            <div className="admin-card-heading">
              <div><h2>Prescription management</h2><p>Tap a patient row to view prescription details.</p></div>
              <div style={{display:"flex",gap:8,alignItems:"center"}}>
                <input value={prescriptionSearch} onChange={(e)=>setPrescriptionSearch(e.target.value)} placeholder="Search patient..." style={{padding:"10px 12px",border:"1px solid #dbe3ef",borderRadius:10,width:"min(220px,100%)"}} />
              </div>
            </div>
            {groups.length === 0 ? <EmptyState title="No pending prescriptions" description="Confirmed prescriptions are in Billing." /> : filteredGroups.length === 0 ? <EmptyState title="No matching patient" description="Try a different patient name." /> : (
              <div className="admin-table-wrap">
                <table className="admin-table doctor-prescription-list__table">
                  <thead><tr><th>Patient</th><th>Doctor</th><th>Prescriptions</th><th>Latest</th></tr></thead>
                  <tbody>
                    {filteredGroups.map((g:any) => {
                      const to = `/doctor/prescriptions/${encodeURIComponent(String(g.patient_id ?? g.patient_name ?? g.key))}`;
                      return (
                        <tr key={g.key} className="doctor-prescription-list__row" role="link" tabIndex={0} onClick={() => { window.location.assign(to); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); window.location.assign(to); } }}>
                          <td><b>{g.patient_name}</b></td>
                          <td>{g.doctor_name || "-"}</td>
                          <td>{g.count}</td>
                          <td>{dt(g.latest)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        );
      })()}

      {section === "doctor-prescription-detail" && (() => {
        const raw = decodeURIComponent((window.location.pathname.match(/\/doctor\/prescriptions\/([^/]+)/) || [])[1] || "");
        const num = Number(raw);
        const byId = Number.isFinite(num) && raw !== "" && !/^name:/.test(raw);
        const items = prescriptions.filter((p:any) => {
          const pid = p.patient_id ?? p.patient?.id;
          if (byId && pid != null) return Number(pid) === num;
          if (byId && pid == null) return String(p.patient_name || "") === raw;
          return String(p.patient_name || "") === raw;
        });
        const patientName = items[0]?.patient_name || (byId ? `Patient #${raw}` : raw) || "Patient";
        return (
          <Card className="admin-table-card">
            <div className="admin-card-heading">
              <div><h2>{patientName}</h2><p>Prescription details for this patient.</p></div>
              <Link className="admin-outline-button" to="/doctor/prescriptions">Back</Link>
            </div>
            {items.length === 0 ? <EmptyState title="No prescriptions found" description="This patient has no prescriptions to show." /> : (
              <div className="doctor-prescription-detail__list" style={{display:"grid",gap:12}}>
                {items.map((p:any) => (
                  <div key={p.id} className="doctor-prescription-detail__item" style={{border:"1px solid #e5e7eb",borderRadius:12,padding:12}}>
                    <div className="doctor-prescription-detail__meta" style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
                      <div><b>{p.patient_name}</b><div style={{fontSize:12,color:"#64748b"}}>{dt(p.created_at)} · {p.doctor_name||"-"}</div></div>
                      <div style={{fontSize:12,color:"#64748b"}}>Prescription #{p.id}</div>
                    </div>
                    <div className="admin-table-wrap" style={{marginTop:10}}>
                      <table className="admin-table doctor-prescription-detail__table"><thead><tr><th>Medicine</th><th>Dosage</th><th>Usage</th><th>Qty</th><th>Mode</th><th>Stock</th><th>Status</th></tr></thead>
                        <tbody>{(p.items||[]).map((it:any)=>{
                          const medName = it.medicine?.name || it.medication || "Medicine";
                          const remaining = Math.max(0, Number(it.quantity||0) - Number(it.dispensed_qty||0));
                          const done = remaining <= 0 && Number(it.quantity||0) > 0;
                          return <tr key={it.id}>
                            <td>{medName}{it.medicine?.strength ? <div style={{fontSize:12,color:"#64748b"}}>{it.medicine.strength}</div> : null}</td>
                            <td data-label="Dosage">{it.dosage||"-"}</td>
                            <td data-label="Usage">{it.usage || it.frequency || "-"}</td>
                            <td data-label="Qty">{it.quantity ?? "-"}</td>
                            <td data-label="Mode">{it.dosage_mode || "units"}</td>
                            <td data-label="Stock">{it.medicine?.quantity ?? "-"}</td>
                            <td data-label="Status">{done ? "Dispensed" : (Number(it.dispensed_qty||0) > 0 ? "Partial" : "Pending")}</td>
                          </tr>;
                        })}</tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        );
      })()}
      {section === "prescriptions" && <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Prescription management</h2><p>OPD and IPD prescriptions from doctors. Confirm to dispense and reduce stock.</p></div></div>
        {prescriptions.filter((p:any)=>(p.items||[]).some((it:any)=>!(Math.max(0, Number(it.quantity||0)-Number(it.dispensed_qty||0))<=0 && Number(it.quantity||0)>0))).length===0 ? <EmptyState title="No pending prescriptions" description="Confirmed prescriptions are in Billing." /> : <div style={{display:"grid",gap:12}}>
          {prescriptions.filter((p:any)=>(p.items||[]).some((it:any)=>!(Math.max(0, Number(it.quantity||0)-Number(it.dispensed_qty||0))<=0 && Number(it.quantity||0)>0))).map((p:any)=>(
            <div key={p.id} style={{border:"1px solid #e5e7eb",borderRadius:12,padding:12}}>
              <div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
                <div><b>{p.patient_name}</b><div style={{fontSize:12,color:"#64748b"}}>{dt(p.created_at)} ? {p.doctor_name||"-"}</div></div>
                <div style={{fontSize:12,color:"#64748b"}}>Prescription #{p.id}</div>
              </div>
              <div className="admin-table-wrap" style={{marginTop:10}}>
                <table className="admin-table"><thead><tr><th>Medicine</th><th>Dosage</th><th>Usage</th><th>Qty</th><th>Mode</th><th>Stock</th><th>Status</th><th></th></tr></thead>
                  <tbody>{(p.items||[]).map((it:any)=>{
                    const medName = it.medicine?.name || it.medication || "Medicine";
                    const remaining = Math.max(0, Number(it.quantity||0) - Number(it.dispensed_qty||0));
                    const done = remaining <= 0 && Number(it.quantity||0) > 0;
                    return <tr key={it.id}>
                      <td>{medName}{it.medicine?.strength ? <div style={{fontSize:12,color:"#64748b"}}>{it.medicine.strength}</div> : null}</td>
                      <td>{it.dosage||"-"}</td>
                      <td>{it.usage || it.frequency || "-"}</td>
                      <td>{it.quantity ?? "-"}</td>
                      <td>{it.dosage_mode || "units"}</td>
                      <td>{it.medicine?.quantity ?? "-"}</td>
                      <td>{done ? "Dispensed" : (Number(it.dispensed_qty||0) > 0 ? "Partial" : "Pending")}</td>
                      <td>{canManage && !done && it.medicine_id ? <button className="admin-primary-button" type="button" onClick={async()=>{ try { await pharmacyAction({ action: "confirm_prescription_item", prescription_item_id: it.id, quantity: remaining || it.quantity || 1, dosage_mode: it.dosage_mode || "units" }); notify("success","Medication confirmed and stock reduced. Bill created."); await load(); window.location.assign("/pharmacy/billing"); } catch(err:any){ notify("error", err?.message || "Could not confirm."); } }}>Confirm</button> : (done ? <span className="admin-status-pill is-confirmed">Done</span> : null)}</td>
                    </tr>;
                  })}</tbody>
                </table>
              </div>
            </div>
          ))}
        </div>}
      </Card>}

      {section === "expiry" && <div className="admin-dashboard-grid">
        <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Expired medicines</h2><p>Batches already expired.</p></div></div>{(expiry.expired||[]).length===0 ? <EmptyState title="No expired batches" description="No expired stock." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th>Qty</th></tr></thead><tbody>{expiry.expired.map((b:any)=>(<tr key={b.id}><td>{b.medicine?.name}</td><td>{b.batch_number}</td><td>{d(b.expiry_date)}</td><td>{b.quantity}</td></tr>))}</tbody></table></div>}</Card>
        <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Expiring soon (30 days)</h2><p>Use before expiry.</p></div></div>{(expiry.expiring_soon||[]).length===0 ? <EmptyState title="No expiring batches" description="No batches expiring soon." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th>Qty</th></tr></thead><tbody>{expiry.expiring_soon.map((b:any)=>(<tr key={b.id}><td>{b.medicine?.name}</td><td>{b.batch_number}</td><td>{d(b.expiry_date)}</td><td>{b.quantity}</td></tr>))}</tbody></table></div>}</Card>
      </div>}

      {section === "billing" && <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Pharmacy billing</h2><p>Medicine charges and payments.</p></div></div>
        {bills.length===0 ? <EmptyState title="No bills" description="Dispense bills will appear here." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Date</th><th>Patient</th><th>Total</th><th>Paid</th><th>Status</th><th>Action</th></tr></thead><tbody>{bills.map((b:any)=>(<tr key={b.id}><td>{dt(b.created_at)}</td><td><Link to={"/pharmacy/billing/"+b.id} style={{color:"#0f766e",fontWeight:700,textDecoration:"none"}}>{b.dispense?.patient ? ((b.dispense.patient.first_name||"")+" "+(b.dispense.patient.last_name||"")).trim() || b.dispense.patient.username : ("Bill #"+b.id)}</Link></td><td>{money(b.total_amount)}</td><td>{money(b.paid_amount)}</td><td>{b.status}</td><td style={{display:"flex",gap:8,flexWrap:"wrap"}}><Link className="admin-outline-button" to={"/pharmacy/billing/"+b.id}>View</Link>{b.status!=="paid" ? (canManage ? <button className="admin-primary-button" type="button" onClick={()=>void onPay(b.id, Number(b.total_amount)-Number(b.paid_amount))}>Record payment</button> : <span className="admin-status-pill is-pending">{canManage && (String(b.dispense?.type || "").toUpperCase() === "IPD" || b.dispense?.admission_id != null) ? "IPD approval required" : "Pending"}</span>) : <span className="admin-status-pill is-confirmed">Paid</span>}</td></tr>))}</tbody></table></div>}
      </Card>}

      {section === "billing-opd" && <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Outpatient billing (OPD)</h2><p>Outpatient bills only (walk-in/appointment).</p></div></div>
        {bills.length===0 ? <EmptyState title="No bills" description="Dispense bills will appear here." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Date</th><th>Patient</th><th>Total</th><th>Paid</th><th>Status</th><th>Action</th></tr></thead><tbody>{bills.filter((b:any)=>String(b.dispense?.type || "").toUpperCase() === "OPD").map((b:any)=>(<tr key={b.id}><td>{dt(b.created_at)}</td><td><Link to={"/pharmacy/billing/"+b.id} style={{color:"#0f766e",fontWeight:700,textDecoration:"none"}}>{b.dispense?.patient ? ((b.dispense.patient.first_name||"")+" "+(b.dispense.patient.last_name||"")).trim() || b.dispense.patient.username : ("Bill #"+b.id)}</Link></td><td>{money(b.total_amount)}</td><td>{money(b.paid_amount)}</td><td>{b.status}</td><td style={{display:"flex",gap:8,flexWrap:"wrap"}}><Link className="admin-outline-button" to={"/pharmacy/billing/"+b.id}>View</Link>{b.status!=="paid" ? (canManage ? <button className="admin-primary-button" type="button" onClick={()=>void onPay(b.id, Number(b.total_amount)-Number(b.paid_amount))}>Record payment</button> : <span className="admin-status-pill is-pending">{canManage && (String(b.dispense?.type || "").toUpperCase() === "IPD" || b.dispense?.admission_id != null) ? "IPD approval required" : "Pending"}</span>) : <span className="admin-status-pill is-confirmed">Paid</span>}</td></tr>))}</tbody></table></div>}
      </Card>}

      {section === "reports" && <div className="admin-dashboard-grid">
        <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Stock report</h2></div></div><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Medicine</th><th>Stock</th><th>Reorder level</th></tr></thead><tbody>{(reports?.stock||[]).map((r:any)=>(<tr key={r.id}><td>{r.name}</td><td>{r.stock}</td><td>{r.reorder_level}</td></tr>))}</tbody></table></div></Card>
        <Card className="admin-chart-card"><div className="admin-card-heading"><div><h2>Financial report</h2></div></div><div className="admin-form-grid"><div><div className="admin-eyebrow">Bills</div><div>{reports?.billing?._count ?? 0}</div></div><div><div className="admin-eyebrow">Total billed</div><div>{money(reports?.billing?._sum?.total_amount ?? 0)}</div></div><div><div className="admin-eyebrow">Total paid</div><div>{money(reports?.billing?._sum?.paid_amount ?? 0)}</div></div></div></Card>
      </div>}

      {section === "categories" && (
        <Card className="admin-table-card">
          <div className="admin-card-heading"><div><h2>Categories</h2><p>View and add medicine categories.</p></div></div>
          {canManage ? (
            <form onSubmit={async (e:any)=>{ e.preventDefault(); if(!catName.trim()) return; try { await createCategory({ name: catName.trim() }); setCatName(""); notify("success","Category added."); await loadCategories(); } catch(err:any){ notify("error", err?.message || "Could not add category."); } }} style={{display:"flex",gap:8,alignItems:"end",flexWrap:"wrap",marginBottom:16}}>
              <label className="admin-field" style={{minWidth:260}}><span>Category name</span><input value={catName} onChange={(e)=>setCatName(e.target.value)} placeholder="e.g. Antibiotics" /></label>
              <button className="admin-primary-button" type="submit">Add category</button>
            </form>
          ) : null}
          {categories.length === 0 ? <EmptyState title="No categories" description="No medicine categories yet." /> : (
            <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Name</th></tr></thead><tbody>{categories.map((c:any)=>(<tr key={c.id}><td>{c.name}</td></tr>))}</tbody></table></div>
          )}
        </Card>
      )}

      {section === "audit" && <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Audit and approvals</h2><p>Track pharmacy transactions.</p></div></div>
        {audit.length===0 ? <EmptyState title="No audit logs" description="Pharmacy actions will appear here." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Time</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead><tbody>{audit.map((a:any)=>(<tr key={a.id}><td>{dt(a.created_at)}</td><td>{a.action}</td><td>{a.entity_type} #{a.entity_id||"-"}</td><td style={{maxWidth:420,whiteSpace:"pre-wrap"}}>{a.details||"-"}</td></tr>))}</tbody></table></div>}
      </Card>}
    </>}
  </div>;
}


export function PharmacyBillingDetailScreen() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { notify } = useToast();
  const { user } = useSession();
  const fromState = (location.state as any)?.from as string | undefined;
  const backTo = fromState
    || (location.pathname.startsWith("/reception/pharmacy-billing/procedures") ? "/reception/pharmacy-billing/procedures"
    : location.pathname.startsWith("/reception/pharmacy-billing/medicine") ? "/reception/pharmacy-billing/medicine"
    : location.pathname.startsWith("/pharmacy/billing/procedures") ? "/pharmacy/billing/procedures"
    : location.pathname.startsWith("/pharmacy/billing/medicine") ? "/pharmacy/billing/medicine"
    : "/pharmacy/billing");
  const canApprove = ["pharmacist","admin","reception"].includes(String((user as any)?.role || ""));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bill, setBill] = useState<any>(null);
  const [approvingLine, setApprovingLine] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try { const res: any = await getBillDetail(Number(id)); setBill(res?.data ?? res); setError(null); }
    catch (e:any) { setError(e?.message ?? "Failed to load bill."); }
    finally { setLoading(false); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (bill?.visit_account_id) navigate("/billing/visits/"+bill.visit_account_id, { replace: true }); }, [bill?.visit_account_id, navigate]);

  const approveLine = async (kind: "medicine" | "equipment", lineId: number) => {
    if (approvingLine) return;
    setApprovingLine(`${kind}-${lineId}`);
    try {
      await pharmacyAction({ action: "approve_bill_line", kind, line_id: lineId });
      notify("success", "Charge marked paid.");
      await load();
    } catch (e:any) { notify("error", e?.message ?? "Failed to approve charge."); }
    finally { setApprovingLine(null); }
  };
  if (loading) return <div className="admin-workspace"><Skeleton lines={6} /></div>;
  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;
  if (!bill) return <div className="admin-workspace"><EmptyState title="Bill not found" description="No bill." /></div>;
  const patient = bill.dispense?.patient;
  const patientName = patient ? (((patient.first_name||"")+" "+(patient.last_name||"")).trim() || patient.username) : "-";
  const medItems = (bill.medicine_items || bill.dispense?.items || []).filter((it:any) => Number(it.paid_amount || 0) < Number(it.total_price || 0));
  const usages = (bill.equipment_usages || []).filter((u:any) => Number(u.paid_amount || 0) < Number(u.total_price || 0));
  const lineAction = (kind: "medicine" | "equipment", line:any, linked: boolean, isIpd: boolean) => {
    const isPaid = Number(line.paid_amount || 0) >= Number(line.total_price || 0);
    if (isPaid) return <span className="admin-status-pill is-confirmed">Paid</span>;
    if (user?.role === "pharmacist" && isIpd) return <span>IPD approval required</span>;
    return canApprove ? <button className="admin-primary-button" type="button" disabled={!!approvingLine} onClick={()=>void approveLine(kind, line.id)}>Approve paid</button> : <span className="admin-status-pill is-pending">Unpaid</span>;
  };
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div><p className="admin-eyebrow">Pharmacy Billing</p><h1>{Number(bill.id) > 0 ? ("Bill #"+bill.id+" - ") : ""}{patientName}</h1><p>Total bill for prescriptions/dispensed medicines and equipment used by this patient.</p></div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          <Link className="admin-outline-button" to={backTo}>Back to billing</Link>
        </div>
      </div>
      <div className="pharmacy-bill-stats">
        <Card className="admin-stat-card pharmacy-bill-stat-card"><span className="admin-eyebrow">Medicine total</span><strong>{money(bill.totals?.medicine ?? bill.total_amount ?? 0)}</strong></Card>
        <Card className="admin-stat-card pharmacy-bill-stat-card"><span className="admin-eyebrow">Equipment total</span><strong>{money(bill.totals?.equipment ?? 0)}</strong></Card>
        <Card className="admin-stat-card pharmacy-bill-stat-card"><span className="admin-eyebrow">Grand total</span><strong>{money(bill.totals?.grand ?? bill.total_amount ?? 0)}</strong></Card>
        <Card className="admin-stat-card pharmacy-bill-stat-card"><span className="admin-eyebrow">Balance</span><strong>{money(bill.totals?.balance ?? 0)}</strong></Card>
      </div>

      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Medicine expenses (stock used)</h2><p>Unpaid dispensed/confirmed prescription medicines for this patient.</p></div></div>
        {medItems.length === 0 ? <EmptyState title="No medicine items" description="No unpaid medicine expenses." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Medicine</th><th>Qty</th><th>Unit price</th><th>Total</th><th>Payment</th></tr></thead>
            <tbody>{medItems.map((it:any, idx:number)=>(<tr key={it.id ?? idx}><td>{it.medicine?.name || it.medicine_id}</td><td>{it.quantity}</td><td>{money(it.unit_price)}</td><td>{money(it.total_price)}</td><td>{lineAction("medicine", it, !!it.bill_id, !!it.bill_is_ipd)}</td></tr>))}</tbody>
          </table></div>
        )}
      </Card>

      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Medical procedures</h2><p>Unpaid medical procedures confirmed by nurse for this patient.</p></div></div>
        {usages.length === 0 ? <EmptyState title="No equipment usage" description="No unpaid equipment usage for this patient." /> : (
          <div className="admin-table-wrap"><table className="admin-table pharmacy-procedure-table"><thead><tr><th>Date</th><th>Nurse</th><th>Equipment</th><th>Qty</th><th>Total</th><th>Payment</th></tr></thead>
            <tbody>{usages.map((u:any)=>(<tr key={u.id}><td>{dt(u.created_at)}</td><td>{u.nurse_name || (u.used_by ? ("User #"+u.used_by) : "-")}</td><td>{u.equipment?.name || u.equipment_id}</td><td>{u.quantity}</td><td>{money(u.total_price)}</td><td>{lineAction("equipment", u, !!u.bill_id, u.bill?.dispense?.type === "IPD" || u.bill?.dispense?.admission_id != null)}</td></tr>))}</tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}


