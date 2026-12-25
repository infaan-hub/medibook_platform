import { useCallback, useEffect, useMemo, useState } from "react";
import { useToast } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { createDispense, expiryReport, listBills, listDispenses, listInventory, listMedicines, listPharmacyPrescriptions, payBill, pharmacyAudit, pharmacyDashboard, pharmacyReports, saveBatch, saveMedicine } from "../api/pharmacy";

function money(v:any){ return new Intl.NumberFormat(undefined,{style:"currency",currency:"USD",maximumFractionDigits:2}).format(Number(v||0)); }
function d(v:any){ if(!v) return "-"; const x=new Date(v); return Number.isNaN(x.getTime())?String(v):x.toLocaleDateString(); }
function dt(v:any){ if(!v) return "-"; const x=new Date(v); return Number.isNaN(x.getTime())?String(v):x.toLocaleString(); }

export function PharmacyScreen({ section = "dashboard" }: { section?: string }) {
  const { notify } = useToast();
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

  const [medForm, setMedForm] = useState<any>({ name:"", generic_name:"", category:"", form:"", strength:"", unit:"", manufacturer:"", reorder_level:"0", selling_price:"0" });
  const [batchForm, setBatchForm] = useState<any>({ medicine_id:"", batch_number:"", expiry_date:"", quantity:"0", received_qty:"0", location:"", supplier:"", purchase_price:"0" });
  const [dispenseForm, setDispenseForm] = useState<any>({ type: section === "dispensing-ipd" ? "IPD" : "OPD", patient_id:"", admission_id:"", prescription_id:"", notes:"", medicine_id:"", batch_id:"", quantity:"1", unit_price:"" });
  const [dispenseItems, setDispenseItems] = useState<any[]>([]);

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
      setPrescriptions(((pRes as any).data ?? []) as any[]);
      setDispenses(((dispRes as any).data ?? []) as any[]);
      setBills(((bRes as any).data ?? []) as any[]);
      setExpiry(((eRes as any).data ?? {expired:[],expiring_soon:[]}) as any);
      setReports((rRes as any).data ?? null);
      setAudit(((aRes as any).data ?? []) as any[]);
      setError(null);
    } catch (e:any) { setError(e?.message ?? "Failed to load pharmacy data."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const filteredMedicines = useMemo(() => { const s=q.trim().toLowerCase(); if(!s) return medicines; return medicines.filter((m:any)=>[m.name,m.generic_name,m.category,m.manufacturer].some((v:any)=>String(v||"").toLowerCase().includes(s))); }, [medicines,q]);
  const stockRows = useMemo(() => medicines.map((m:any)=>({ ...m, stock: (m.batches||[]).reduce((a:number,b:any)=>a+(b.quantity||0),0) })), [medicines]);

  async function onSaveMedicine(e:any){ e.preventDefault(); try { await saveMedicine({ ...medForm, reorder_level:Number(medForm.reorder_level||0), selling_price:Number(medForm.selling_price||0) }); notify("success","Medicine saved."); setMedForm({ name:"", generic_name:"", category:"", form:"", strength:"", unit:"", manufacturer:"", reorder_level:"0", selling_price:"0" }); await load(); } catch(err:any){ notify("error", err?.message ?? "Could not save medicine."); } }
  async function onSaveBatch(e:any){ e.preventDefault(); try { await saveBatch({ ...batchForm, medicine_id:Number(batchForm.medicine_id), quantity:Number(batchForm.quantity||0), received_qty:Number(batchForm.received_qty||batchForm.quantity||0), purchase_price:Number(batchForm.purchase_price||0) }); notify("success","Batch saved."); setBatchForm({ medicine_id:"", batch_number:"", expiry_date:"", quantity:"0", received_qty:"0", location:"", supplier:"", purchase_price:"0" }); await load(); } catch(err:any){ notify("error", err?.message ?? "Could not save batch."); } }
  function addDispenseItem(){ if(!dispenseForm.medicine_id) { notify("error","Select a medicine."); return; } const med = medicines.find((m:any)=>String(m.id)===String(dispenseForm.medicine_id)); setDispenseItems((prev)=>[...prev,{ medicine_id:Number(dispenseForm.medicine_id), medicine_name: med?.name || "Medicine", batch_id: dispenseForm.batch_id?Number(dispenseForm.batch_id):undefined, quantity:Number(dispenseForm.quantity||1), unit_price: dispenseForm.unit_price===""?Number(med?.selling_price||0):Number(dispenseForm.unit_price||0) }]); setDispenseForm((p:any)=>({ ...p, medicine_id:"", batch_id:"", quantity:"1", unit_price:"" })); }
  async function onDispense(e:any){ e.preventDefault(); try { const type = section==="dispensing-ipd" ? "IPD" : "OPD"; await createDispense({ type, patient_id: dispenseForm.patient_id?Number(dispenseForm.patient_id):undefined, admission_id: dispenseForm.admission_id?Number(dispenseForm.admission_id):undefined, prescription_id: dispenseForm.prescription_id?Number(dispenseForm.prescription_id):undefined, notes: dispenseForm.notes||undefined, items: dispenseItems }); notify("success", type+" dispense completed."); setDispenseItems([]); setDispenseForm((p:any)=>({ ...p, patient_id:"", admission_id:"", prescription_id:"", notes:"" })); await load(); } catch(err:any){ notify("error", err?.message ?? "Could not dispense."); } }
  async function onPay(billId:number, total:number){ const amount = window.prompt("Amount to pay", String(total)); if(amount==null) return; try { await payBill({ id: billId, amount: Number(amount), payment_method: "cash" }); notify("success","Payment recorded."); await load(); } catch(err:any){ notify("error", err?.message ?? "Could not record payment."); } }

  const titleMap:any = { dashboard:"Pharmacy Dashboard", catalogue:"Medicine Catalogue", inventory:"Inventory Management", prescriptions:"Prescription Management", "dispensing-opd":"OPD Dispensing", "dispensing-ipd":"IPD Dispensing", expiry:"Expiry Management", billing:"Pharmacy Billing", reports:"Reports and Analytics", audit:"Audit and Approvals" };
  const subtitleMap:any = { dashboard:"Daily pharmacy overview.", catalogue:"All registered medicines.", inventory:"Quantities, batches and locations.", prescriptions:"OPD and IPD prescriptions.", "dispensing-opd":"Outpatient medicine dispensing.", "dispensing-ipd":"Inpatient medicine supply.", expiry:"Expiring and expired medicines.", billing:"Medicine charges and payments.", reports:"Stock, dispensing and financial reports.", audit:"Track pharmacy transactions." };

  return <div className="admin-workspace">
    <div className="admin-page-header"><div><p className="admin-eyebrow">Pharmacy</p><h1>{titleMap[section] || "Pharmacy"}</h1><p>{subtitleMap[section] || ""}</p></div></div>
    {error && <ErrorState message={error} onRetry={() => void load()} />}
    {loading ? <Skeleton lines={8} /> : <>
      {section === "dashboard" && <>
        <div className="admin-metrics">
          {[
            { label: "Medicines", value: dash?.medicines ?? 0, detail: "Active catalogue items", tone: "#0f766e", bg: "#ecfeff" },
            { label: "Low stock", value: dash?.low_stock ?? 0, detail: "At or below reorder level", tone: "#b45309", bg: "#fffbeb" },
            { label: "Expired batches", value: dash?.expired_batches ?? 0, detail: "Needs removal", tone: "#b91c1c", bg: "#fef2f2" },
            { label: "Expiring soon", value: dash?.expiring_soon ?? 0, detail: "Next 30 days", tone: "#c2410c", bg: "#fff7ed" },
            { label: "Dispenses today", value: dash?.dispenses_today ?? 0, detail: "OPD + IPD", tone: "#1d4ed8", bg: "#eff6ff" },
            { label: "Pending bills", value: dash?.pending_bills ?? 0, detail: "Unpaid / partial", tone: "#7c3aed", bg: "#f5f3ff" },
            { label: "Revenue today", value: money(dash?.revenue_today ?? 0), detail: "Paid amount", tone: "#166534", bg: "#f0fdf4" },
          ].map((m:any) => (
            <Card key={m.label} className="admin-metric" style={{ borderTop: `4px solid ${m.tone}`, background: m.bg }}>
              <span className="admin-metric__label" style={{ color: m.tone }}>{m.label}</span>
              <strong style={{ fontSize: 28, color: "#0f172a" }}>{String(m.value)}</strong>
              <span className="admin-metric__detail">{m.detail}</span>
            </Card>
          ))}
        </div>

        <div className="admin-dashboard-grid" style={{ marginTop: 16 }}>
          <Card className="admin-chart-card">
            <div className="admin-card-heading"><div><h2>Pharmacy activity</h2><p>Stock, expiry and dispensing summary.</p></div></div>
            {(() => {
              const rows = [
                { label: "Active medicines", value: Number(dash?.medicines ?? 0), color: "#0f766e" },
                { label: "Low stock", value: Number(dash?.low_stock ?? 0), color: "#b45309" },
                { label: "Expired batches", value: Number(dash?.expired_batches ?? 0), color: "#b91c1c" },
                { label: "Expiring soon", value: Number(dash?.expiring_soon ?? 0), color: "#c2410c" },
                { label: "Dispenses today", value: Number(dash?.dispenses_today ?? 0), color: "#1d4ed8" },
                { label: "Pending bills", value: Number(dash?.pending_bills ?? 0), color: "#7c3aed" },
              ];
              const max = Math.max(1, ...rows.map(r => r.value));
              return <div style={{ display: "grid", gap: 10 }}>
                {rows.map(r => (
                  <div key={r.label} style={{ display: "grid", gridTemplateColumns: "140px 1fr 48px", gap: 10, alignItems: "center" }}>
                    <div style={{ fontSize: 13, color: "#475569" }}>{r.label}</div>
                    <div style={{ background: "#e2e8f0", borderRadius: 999, height: 10, overflow: "hidden" }}>
                      <div style={{ width: `${Math.max(4, (r.value / max) * 100)}%`, background: r.color, height: "100%", borderRadius: 999 }} />
                    </div>
                    <div style={{ fontWeight: 700, color: "#0f172a", textAlign: "right" }}>{r.value}</div>
                  </div>
                ))}
              </div>;
            })()}
          </Card>

          <Card className="admin-chart-card">
            <div className="admin-card-heading"><div><h2>Today's snapshot</h2><p>Quick operational status.</p></div></div>
            <div style={{ display: "grid", gap: 12 }}>
              {[
                { label: "Revenue today", value: money(dash?.revenue_today ?? 0), note: "Collected payments" },
                { label: "Pending bills", value: String(dash?.pending_bills ?? 0), note: "Need billing follow-up" },
                { label: "Stock alerts", value: String((dash?.low_stock ?? 0) + (dash?.expired_batches ?? 0) + (dash?.expiring_soon ?? 0)), note: "Low stock + expiry issues" },
                { label: "Dispenses today", value: String(dash?.dispenses_today ?? 0), note: "OPD and IPD combined" },
              ].map((r) => (
                <div key={r.label} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "10px 0", borderBottom: "1px solid #e2e8f0" }}>
                  <div><div style={{ fontWeight: 600, color: "#0f172a" }}>{r.label}</div><div style={{ fontSize: 12, color: "#64748b" }}>{r.note}</div></div>
                  <div style={{ fontWeight: 700, color: "#0f172a" }}>{r.value}</div>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="admin-dashboard-grid" style={{ marginTop: 16 }}>
          <Card className="admin-table-card">
            <div className="admin-card-heading"><div><h2>Recent dispenses</h2><p>Latest OPD/IPD dispensing activity.</p></div></div>
            {dispenses.length === 0 ? <EmptyState title="No dispenses yet" description="Dispensing activity will appear here." /> : (
              <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Time</th><th>Type</th><th>Patient</th><th>Items</th></tr></thead><tbody>
                {dispenses.slice(0,6).map((x:any) => (<tr key={x.id}><td>{dt(x.dispensed_at)}</td><td>{x.type}</td><td>{x.patient ? ((x.patient.first_name||"")+" "+(x.patient.last_name||"")).trim() || x.patient.username : "-"}</td><td>{(x.items||[]).map((it:any)=>it.medicine?.name+" x"+it.quantity).join(", ") || "-"}</td></tr>))}
              </tbody></table></div>
            )}
          </Card>

          <Card className="admin-table-card">
            <div className="admin-card-heading"><div><h2>Attention needed</h2><p>Low stock and expiry alerts.</p></div></div>
            {stockRows.filter((m:any)=>m.stock <= m.reorder_level).length === 0 && (expiry.expired||[]).length === 0 && (expiry.expiring_soon||[]).length === 0 ? (
              <EmptyState title="No alerts" description="Stock and expiry are in good shape." />
            ) : (
              <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Issue</th><th>Item</th><th>Detail</th></tr></thead><tbody>
                {stockRows.filter((m:any)=>m.stock <= m.reorder_level).slice(0,4).map((m:any)=>(<tr key={"low-"+m.id}><td><span className="admin-status-pill is-cancelled">Low stock</span></td><td>{m.name}</td><td>{m.stock} / reorder {m.reorder_level}</td></tr>))}
                {(expiry.expired||[]).slice(0,3).map((b:any)=>(<tr key={"exp-"+b.id}><td><span className="admin-status-pill is-cancelled">Expired</span></td><td>{b.medicine?.name}</td><td>{b.batch_number} ({d(b.expiry_date)})</td></tr>))}
                {(expiry.expiring_soon||[]).slice(0,3).map((b:any)=>(<tr key={"soon-"+b.id}><td><span className="admin-status-pill is-pending">Expiring soon</span></td><td>{b.medicine?.name}</td><td>{b.batch_number} ({d(b.expiry_date)})</td></tr>))}
              </tbody></table></div>
            )}
          </Card>
        </div>
      </>}

      {section === "catalogue" && <>
        <Card className="admin-chart-card" style={{marginBottom:16}}><div className="admin-card-heading"><div><h2>Add / update medicine</h2><p>Register medicines in catalogue.</p></div></div>
          <form onSubmit={onSaveMedicine}><div className="admin-form-grid">
            <TextField id="mname" label="Name" value={medForm.name} onChange={(e:any)=>setMedForm({...medForm,name:e.target.value})} />
            <TextField id="gname" label="Generic name" value={medForm.generic_name} onChange={(e:any)=>setMedForm({...medForm,generic_name:e.target.value})} />
            <TextField id="cat" label="Category" value={medForm.category} onChange={(e:any)=>setMedForm({...medForm,category:e.target.value})} />
            <TextField id="form" label="Form" value={medForm.form} onChange={(e:any)=>setMedForm({...medForm,form:e.target.value})} />
            <TextField id="str" label="Strength" value={medForm.strength} onChange={(e:any)=>setMedForm({...medForm,strength:e.target.value})} />
            <TextField id="unit" label="Unit" value={medForm.unit} onChange={(e:any)=>setMedForm({...medForm,unit:e.target.value})} />
            <TextField id="man" label="Manufacturer" value={medForm.manufacturer} onChange={(e:any)=>setMedForm({...medForm,manufacturer:e.target.value})} />
            <TextField id="reorder" label="Reorder level" value={medForm.reorder_level} onChange={(e:any)=>setMedForm({...medForm,reorder_level:e.target.value})} />
            <TextField id="price" label="Selling price" value={medForm.selling_price} onChange={(e:any)=>setMedForm({...medForm,selling_price:e.target.value})} />
          </div><div style={{marginTop:12}}><button className="admin-primary-button" type="submit">Save medicine</button></div></form>
        </Card>
        <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Medicine catalogue</h2><p>All registered medicines.</p></div><input value={q} onChange={(e)=>setQ(e.target.value)} placeholder="Search medicines..." style={{padding:"10px 12px",border:"1px solid #dbe3ef",borderRadius:10}} /></div>
          {filteredMedicines.length===0 ? <EmptyState title="No medicines" description="Add medicines to the catalogue." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Name</th><th>Category</th><th>Strength/Form</th><th>Stock</th><th>Reorder</th><th>Price</th></tr></thead><tbody>{stockRows.filter((m:any)=>filteredMedicines.some((f:any)=>f.id===m.id)).map((m:any)=>(<tr key={m.id}><td><b>{m.name}</b><div style={{fontSize:12,color:"#64748b"}}>{m.generic_name||""}</div></td><td>{m.category||"-"}</td><td>{[m.strength,m.form].filter(Boolean).join(" ")||"-"}</td><td>{m.stock}</td><td>{m.reorder_level}</td><td>{money(m.selling_price)}</td></tr>))}</tbody></table></div>}
        </Card>
      </>}

      {section === "inventory" && <>
        <Card className="admin-chart-card" style={{marginBottom:16}}><div className="admin-card-heading"><div><h2>Add / update batch</h2><p>Quantities, batches and locations.</p></div></div>
          <form onSubmit={onSaveBatch}><div className="admin-form-grid">
            <label className="admin-field"><span>Medicine</span><select value={batchForm.medicine_id} onChange={(e)=>setBatchForm({...batchForm,medicine_id:e.target.value})}><option value="">Select medicine...</option>{medicines.map((m:any)=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
            <TextField id="bn" label="Batch number" value={batchForm.batch_number} onChange={(e:any)=>setBatchForm({...batchForm,batch_number:e.target.value})} />
            <label className="admin-field"><span>Expiry date</span><input type="date" value={batchForm.expiry_date} onChange={(e)=>setBatchForm({...batchForm,expiry_date:e.target.value})} /></label>
            <TextField id="qty" label="Quantity" value={batchForm.quantity} onChange={(e:any)=>setBatchForm({...batchForm,quantity:e.target.value})} />
            <TextField id="loc" label="Location" value={batchForm.location} onChange={(e:any)=>setBatchForm({...batchForm,location:e.target.value})} />
            <TextField id="sup" label="Supplier" value={batchForm.supplier} onChange={(e:any)=>setBatchForm({...batchForm,supplier:e.target.value})} />
            <TextField id="pp" label="Purchase price" value={batchForm.purchase_price} onChange={(e:any)=>setBatchForm({...batchForm,purchase_price:e.target.value})} />
          </div><div style={{marginTop:12}}><button className="admin-primary-button" type="submit">Save batch</button></div></form>
        </Card>
        <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Inventory batches</h2><p>Current stock by batch and location.</p></div></div>
          {inventory.length===0 ? <EmptyState title="No inventory batches" description="Add batches to track stock." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th>Qty</th><th>Location</th><th>Supplier</th></tr></thead><tbody>{inventory.map((b:any)=>(<tr key={b.id}><td>{b.medicine?.name||b.medicine_id}</td><td>{b.batch_number}</td><td>{d(b.expiry_date)}</td><td>{b.quantity}</td><td>{b.location||"-"}</td><td>{b.supplier||"-"}</td></tr>))}</tbody></table></div>}
        </Card>
      </>}

      {section === "prescriptions" && <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Prescription management</h2><p>OPD and IPD prescriptions from doctors.</p></div></div>
        {prescriptions.length===0 ? <EmptyState title="No prescriptions" description="Doctor prescriptions will appear here." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Date</th><th>Patient</th><th>Doctor</th><th>Items</th><th>Status</th></tr></thead><tbody>{prescriptions.map((p:any)=>(<tr key={p.id}><td>{dt(p.created_at)}</td><td>{p.patient_name}</td><td>{p.doctor_name||"-"}</td><td>{(p.items||[]).map((it:any)=>it.medicine_name || it.name || "Medicine").join(", ") || "-"}</td><td>{p.status||"-"}</td></tr>))}</tbody></table></div>}
      </Card>}

      {(section === "dispensing-opd" || section === "dispensing-ipd") && <>
        <Card className="admin-chart-card" style={{marginBottom:16}}><div className="admin-card-heading"><div><h2>{section==="dispensing-ipd"?"IPD":"OPD"} dispensing</h2><p>{section==="dispensing-ipd"?"Inpatient medicine supply.":"Outpatient medicine dispensing."}</p></div></div>
          <form onSubmit={onDispense}><div className="admin-form-grid">
            <TextField id="pid" label="Patient ID" value={dispenseForm.patient_id} onChange={(e:any)=>setDispenseForm({...dispenseForm,patient_id:e.target.value})} />
            {section==="dispensing-ipd" && <TextField id="aid" label="Admission ID" value={dispenseForm.admission_id} onChange={(e:any)=>setDispenseForm({...dispenseForm,admission_id:e.target.value})} />}
            <TextField id="prid" label="Prescription ID (optional)" value={dispenseForm.prescription_id} onChange={(e:any)=>setDispenseForm({...dispenseForm,prescription_id:e.target.value})} />
            <label className="admin-field"><span>Medicine</span><select value={dispenseForm.medicine_id} onChange={(e)=>setDispenseForm({...dispenseForm,medicine_id:e.target.value})}><option value="">Select medicine...</option>{medicines.map((m:any)=><option key={m.id} value={m.id}>{m.name} (stock {(m.batches||[]).reduce((a:number,b:any)=>a+(b.quantity||0),0)})</option>)}</select></label>
            <label className="admin-field"><span>Batch (optional)</span><select value={dispenseForm.batch_id} onChange={(e)=>setDispenseForm({...dispenseForm,batch_id:e.target.value})}><option value="">Auto (FEFO)</option>{inventory.filter((b:any)=>!dispenseForm.medicine_id || String(b.medicine_id)===String(dispenseForm.medicine_id)).map((b:any)=><option key={b.id} value={b.id}>{b.medicine?.name} - {b.batch_number} (qty {b.quantity})</option>)}</select></label>
            <TextField id="dq" label="Quantity" value={dispenseForm.quantity} onChange={(e:any)=>setDispenseForm({...dispenseForm,quantity:e.target.value})} />
            <TextField id="up" label="Unit price (optional)" value={dispenseForm.unit_price} onChange={(e:any)=>setDispenseForm({...dispenseForm,unit_price:e.target.value})} />
            <TextField id="dn" label="Notes" value={dispenseForm.notes} onChange={(e:any)=>setDispenseForm({...dispenseForm,notes:e.target.value})} />
          </div>
          <div style={{marginTop:12, display:"flex", gap:8}}><button className="admin-outline-button" type="button" onClick={addDispenseItem}>Add item</button><button className="admin-primary-button" type="submit" disabled={dispenseItems.length===0}>Dispense</button></div>
          {dispenseItems.length>0 && <div style={{marginTop:12}}><b>Items</b><ul>{dispenseItems.map((it:any,idx:number)=><li key={idx}>{it.medicine_name} x {it.quantity} @ {money(it.unit_price)} <button type="button" className="admin-outline-button" style={{marginLeft:8}} onClick={()=>setDispenseItems((prev)=>prev.filter((_,i)=>i!==idx))}>Remove</button></li>)}</ul></div>}
          </form>
        </Card>
        <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Recent {section==="dispensing-ipd"?"IPD":"OPD"} dispenses</h2></div></div>
          {dispenses.filter((x:any)=>x.type===(section==="dispensing-ipd"?"IPD":"OPD")).length===0 ? <EmptyState title="No dispenses" description="Dispense records will appear here." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Date</th><th>Patient</th><th>Items</th><th>Bill</th></tr></thead><tbody>{dispenses.filter((x:any)=>x.type===(section==="dispensing-ipd"?"IPD":"OPD")).map((x:any)=>(<tr key={x.id}><td>{dt(x.dispensed_at)}</td><td>{x.patient ? ((x.patient.first_name||"")+" "+(x.patient.last_name||"")).trim() || x.patient.username : "-"}</td><td>{(x.items||[]).map((it:any)=>it.medicine?.name+" x"+it.quantity).join(", ")}</td><td>{x.bill?money(x.bill.total_amount):"-"}</td></tr>))}</tbody></table></div>}
        </Card>
      </>}

      {section === "expiry" && <div className="admin-dashboard-grid">
        <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Expired medicines</h2><p>Batches already expired.</p></div></div>{(expiry.expired||[]).length===0 ? <EmptyState title="No expired batches" description="No expired stock." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th>Qty</th></tr></thead><tbody>{expiry.expired.map((b:any)=>(<tr key={b.id}><td>{b.medicine?.name}</td><td>{b.batch_number}</td><td>{d(b.expiry_date)}</td><td>{b.quantity}</td></tr>))}</tbody></table></div>}</Card>
        <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Expiring soon (30 days)</h2><p>Use before expiry.</p></div></div>{(expiry.expiring_soon||[]).length===0 ? <EmptyState title="No expiring batches" description="No batches expiring soon." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th>Qty</th></tr></thead><tbody>{expiry.expiring_soon.map((b:any)=>(<tr key={b.id}><td>{b.medicine?.name}</td><td>{b.batch_number}</td><td>{d(b.expiry_date)}</td><td>{b.quantity}</td></tr>))}</tbody></table></div>}</Card>
      </div>}

      {section === "billing" && <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Pharmacy billing</h2><p>Medicine charges and payments.</p></div></div>
        {bills.length===0 ? <EmptyState title="No bills" description="Dispense bills will appear here." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Date</th><th>Patient</th><th>Total</th><th>Paid</th><th>Status</th><th>Action</th></tr></thead><tbody>{bills.map((b:any)=>(<tr key={b.id}><td>{dt(b.created_at)}</td><td>{b.dispense?.patient ? ((b.dispense.patient.first_name||"")+" "+(b.dispense.patient.last_name||"")).trim() || b.dispense.patient.username : "-"}</td><td>{money(b.total_amount)}</td><td>{money(b.paid_amount)}</td><td>{b.status}</td><td>{b.status!=="paid" ? <button className="admin-primary-button" type="button" onClick={()=>void onPay(b.id, Number(b.total_amount)-Number(b.paid_amount))}>Record payment</button> : <span className="admin-status-pill is-confirmed">Paid</span>}</td></tr>))}</tbody></table></div>}
      </Card>}

      {section === "reports" && <div className="admin-dashboard-grid">
        <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Stock report</h2></div></div><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Medicine</th><th>Stock</th><th>Reorder level</th></tr></thead><tbody>{(reports?.stock||[]).map((r:any)=>(<tr key={r.id}><td>{r.name}</td><td>{r.stock}</td><td>{r.reorder_level}</td></tr>))}</tbody></table></div></Card>
        <Card className="admin-chart-card"><div className="admin-card-heading"><div><h2>Financial report</h2></div></div><div className="admin-form-grid"><div><div className="admin-eyebrow">Bills</div><div>{reports?.billing?._count ?? 0}</div></div><div><div className="admin-eyebrow">Total billed</div><div>{money(reports?.billing?._sum?.total_amount ?? 0)}</div></div><div><div className="admin-eyebrow">Total paid</div><div>{money(reports?.billing?._sum?.paid_amount ?? 0)}</div></div></div></Card>
      </div>}

      {section === "audit" && <Card className="admin-table-card"><div className="admin-card-heading"><div><h2>Audit and approvals</h2><p>Track pharmacy transactions.</p></div></div>
        {audit.length===0 ? <EmptyState title="No audit logs" description="Pharmacy actions will appear here." /> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Time</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead><tbody>{audit.map((a:any)=>(<tr key={a.id}><td>{dt(a.created_at)}</td><td>{a.action}</td><td>{a.entity_type} #{a.entity_id||"-"}</td><td style={{maxWidth:420,whiteSpace:"pre-wrap"}}>{a.details||"-"}</td></tr>))}</tbody></table></div>}
      </Card>}
    </>}
  </div>;
}
