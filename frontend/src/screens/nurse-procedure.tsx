import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useToast, useSession } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { listIpdAdmissions } from "../api/ipd";
import { listEquipment } from "../api/equipment";
import { pharmacyAction } from "../api/pharmacy";
import { listPharmacyPrescriptions, listEquipmentUsages } from "../api/pharmacy";

function dataOf<T>(res: any): T { return (res as any)?.data ?? (res as any); }
function money(v: any) { return "TSh " + new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Math.round(Number(v || 0))); }
function pname(p:any, fallback:string) { if (!p) return fallback; const n = (((p.first_name||"")+" "+(p.last_name||"")).trim() || p.username); return n || fallback; }

type Row = { patient_id:number; patient_name:string; source:string; admission_id?:number; needs:string[]; ref?:any };

export function NurseProcedureScreen() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [admRes, presRes]: any[] = await Promise.all([listIpdAdmissions().catch(()=>({data:[]})), listPharmacyPrescriptions().catch(()=>({data:[]}))]);
      const admissions = (dataOf<any[]>(admRes) || []).filter((a:any)=> String(a.status || "").toLowerCase() !== "discharged");
      const prescriptions = dataOf<any[]>(presRes) || [];
      const map = new Map<number, Row>();
      for (const a of admissions) {
        const pid = Number(a.patient_id);
        if (!Number.isFinite(pid) || pid <= 0) continue;
        const name = pname(a.patient, "Patient #"+pid);
        const existing = map.get(pid);
        const needs = ["Treatment","Prescription","Test","Vital"];
        if (existing) { existing.source = existing.source.includes("IPD") ? existing.source : existing.source + ", IPD"; existing.admission_id = existing.admission_id || a.id; needs.forEach(n=>{ if(!existing.needs.includes(n)) existing.needs.push(n); }); existing.ref = existing.ref || a; }
        else map.set(pid, { patient_id: pid, patient_name: name, source: "IPD", admission_id: a.id, needs, ref: a });
      }
      for (const p of prescriptions) {
        const pid = Number(p.patient_id);
        if (!Number.isFinite(pid) || pid <= 0) continue;
        const name = p.patient_name || ("Patient #"+pid);
        const hasPending = (p.items||[]).some((it:any)=>!(Math.max(0, Number(it.quantity||0)-Number(it.dispensed_qty||0))<=0 && Number(it.quantity||0)>0));
        if (!hasPending && !(p.items||[]).length) continue;
        const existing = map.get(pid);
        const need = "Prescription";
        if (existing) { if(!existing.source.includes("Walk-in/OPD")) existing.source = existing.source + ", Walk-in/OPD"; if(!existing.needs.includes(need)) existing.needs.push(need); }
        else map.set(pid, { patient_id: pid, patient_name: name, source: "Walk-in/OPD", needs: [need, "Treatment", "Test", "Vital"] });
      }
      setRows(Array.from(map.values()).sort((a,b)=>a.patient_name.localeCompare(b.patient_name)));
      setError(null);
    } catch (e:any) { setError(e?.message ?? "Failed to load procedures."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return (
    <div className="admin-workspace">
      <div className="admin-page-header"><div><p className="admin-eyebrow">Nurse</p><h1>Medical Procedures</h1><p>Walk-in and IPD patients with treatment, prescription, test, or vital needs requiring equipment.</p></div></div>
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Patients</h2><p>Select a patient to view needs and request equipment.</p></div></div>
        {loading ? <Skeleton lines={5} /> : rows.length === 0 ? <EmptyState title="No patients" description="No walk-in/IPD patients with procedure needs found." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Patient</th><th>Source</th><th>Needs</th><th></th></tr></thead>
            <tbody>{rows.map((r)=> (
              <tr key={r.patient_id}><td><b>{r.patient_name}</b></td><td>{r.source}</td><td>{r.needs.join(", ")}</td><td><Link className="admin-outline-button" to={"/nurse/procedure/"+r.patient_id + (r.admission_id ? ("?admission="+r.admission_id) : "")}>Open</Link></td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}

export function NurseProcedureDetailScreen() {
  const { id } = useParams();
  const { user } = useSession();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [patientName, setPatientName] = useState<string>("");
  const [admission, setAdmission] = useState<any>(null);
  const [prescriptions, setPrescriptions] = useState<any[]>([]);
  const [usages, setUsages] = useState<any[]>([]);
  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [admRes, presRes, usageRes]: any[] = await Promise.all([
        listIpdAdmissions().catch(()=>({data:[]})),
        listPharmacyPrescriptions().catch(()=>({data:[]})),
        listEquipmentUsages({ patient_id: Number(id), used_by: (user as any)?.id ? Number((user as any).id) : undefined }).catch(()=>({data:[]}))
      ]);
      const admissions = dataOf<any[]>(admRes) || [];
      const adm = admissions.find((a:any)=> String(a.patient_id) === String(id) && String(a.status||"").toLowerCase() !== "discharged") || admissions.find((a:any)=> String(a.patient_id) === String(id)) || null;
      setAdmission(adm);
      const pres = (dataOf<any[]>(presRes) || []).filter((p:any)=> String(p.patient_id) === String(id));
      setPrescriptions(pres);
      setUsages(dataOf<any[]>(usageRes) || []);
      const name = adm ? pname(adm.patient, "Patient #"+id) : (pres[0]?.patient_name || ("Patient #"+id));
      setPatientName(name);
      setError(null);
    } catch (e:any) { setError(e?.message ?? "Failed to load."); }
    finally { setLoading(false); }
  }, [id, (user as any)?.id]);
  useEffect(() => { void load(); }, [load]);
  if (loading) return <div className="admin-workspace"><Skeleton lines={5} /></div>;
  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;
  const requestTo = "/nurse/procedure/"+id+"/request" + (admission?.id ? ("?admission="+admission.id) : "");
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div><p className="admin-eyebrow">Nurse Procedure</p><h1>{patientName}</h1><p>Patient #{id}{admission ? (" ? Admission #"+admission.id+" ("+(admission.status||"-")+")") : " ? Walk-in/OPD"}</p></div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          <Link className="admin-outline-button" to="/nurse/procedure">Back</Link>
          <Link className="admin-primary-button" to={requestTo}>Request equipment</Link>
        </div>
      </div>
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Clinical needs requiring equipment</h2><p>Treatment, prescription, test, or vital activities for this patient may require equipment. Request and confirm equipment used.</p></div></div>
        <div style={{display:"grid",gap:10}}>
          <div><b>Patient:</b> {patientName}</div>
          <div><b>Source:</b> {admission ? "IPD" : "Walk-in/OPD"}{admission ? (" (ward "+(admission.ward || "-")+", bed "+(admission.bed_number || "-")+")") : ""}</div>
          <div><b>Needs:</b> Treatment, Prescription, Test, Vital</div>
        </div>
      </Card>
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Prescriptions / treatment items</h2><p>Prescriptions for this patient (may require equipment during administration).</p></div></div>
        {prescriptions.length === 0 ? <EmptyState title="No prescriptions found" description="No prescriptions found for this patient. You can still request equipment for treatment/test/vital needs." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Date</th><th>Prescription</th><th>Items</th><th>Status</th></tr></thead>
            <tbody>{prescriptions.map((p:any)=>{
              const pending = (p.items||[]).some((it:any)=>!(Math.max(0, Number(it.quantity||0)-Number(it.dispensed_qty||0))<=0 && Number(it.quantity||0)>0));
              return <tr key={p.id}><td>{new Date(p.created_at).toLocaleString()}</td><td>#{p.id}</td><td>{(p.items||[]).map((it:any)=>it.medicine?.name || it.medication || "Medicine").join(", ") || "-"}</td><td>{pending ? "Pending" : "Dispensed"}</td></tr>;
            })}</tbody>
          </table></div>
        )}
      </Card>
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Medical procedures (confirmed)</h2><p>Equipment requests/procedures you confirmed for this patient.</p></div></div>
        {usages.length === 0 ? <EmptyState title="No confirmed procedures" description="Confirmed equipment requests for this patient will appear here." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Date</th><th>Context</th><th>Equipment</th><th>Qty</th><th>Total</th></tr></thead>
            <tbody>{usages.map((u:any)=> (
              <tr key={u.id}><td>{new Date(u.created_at).toLocaleString()}</td><td>{u.context || "-"}</td><td>{u.equipment?.name || ("#"+u.equipment_id)}</td><td>{u.quantity}</td><td>{money(u.total_price)}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}

export function NurseProcedureRequestScreen() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [equip, setEquip] = useState<any[]>([]);
  const [patientName, setPatientName] = useState<string>("");
  const [qty, setQty] = useState<Record<number, string>>({});
  const [context, setContext] = useState("vital");
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [eqRes, admRes, presRes]: any[] = await Promise.all([listEquipment(), listIpdAdmissions().catch(()=>({data:[]})), listPharmacyPrescriptions().catch(()=>({data:[]}))]);
      setEquip(dataOf<any[]>(eqRes) || []);
      const admissions = dataOf<any[]>(admRes) || [];
      const adm = admissions.find((a:any)=> String(a.patient_id) === String(id)) || null;
      const pres = (dataOf<any[]>(presRes) || []).find((p:any)=> String(p.patient_id) === String(id)) || null;
      setPatientName(adm ? pname(adm.patient, "Patient #"+id) : (pres?.patient_name || ("Patient #"+id)));
      setError(null);
    }
    catch(e:any){ setError(e?.message ?? "Failed to load equipment."); }
    finally { setLoading(false); }
  }, [id]);
  useEffect(()=>{ void load(); }, [load]);
  const selected = equip.filter((e:any)=> Number(qty[e.id]||0) > 0);
  const submit = async () => {
    if (selected.length === 0) { notify("error","Select at least one equipment and quantity."); return; }
    const patientId = Number(id);
    if (!Number.isFinite(patientId) || patientId <= 0) { notify("error","Invalid patient."); return; }
    try {
      const items = selected.map((e:any)=>({ equipment_id: e.id, quantity: Number(qty[e.id]) }));
      const admissionId = new URLSearchParams(window.location.search).get("admission");
      const res:any = await pharmacyAction({ action: "confirm_equipment_request", patient_id: patientId, context, admission_id: admissionId ? Number(admissionId) : undefined, notes: "Requested for procedure ("+context+") - patient #" + patientId + (patientName ? " " + patientName : ""), items });
      notify("success", "Equipment request confirmed.");
      navigate("/nurse/procedure/" + id);
    } catch (e:any) { notify("error", e?.message ?? "Could not confirm equipment request."); }
  };
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div><p className="admin-eyebrow">Nurse Procedure</p><h1>Request equipment</h1><p>{patientName ? (patientName + " ? ") : ""}Select equipment used for treatment/prescription/test/vital and confirm.</p></div>
        <div style={{display:"flex",gap:8}}><Link className="admin-outline-button" to={"/nurse/procedure/"+id}>Back</Link></div>
      </div>
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Equipment</h2><p>Enter quantity for each item used.</p></div>
          <label className="admin-field" style={{maxWidth:260}}><span>Context</span>
            <select value={context} onChange={(e)=>setContext(e.target.value)}>
              <option value="vital">Vital</option><option value="treatment">Treatment</option><option value="prescription">Prescription</option><option value="lab">Test/Lab</option><option value="procedure">Procedure</option>
            </select>
          </label>
        </div>
        {loading ? <Skeleton lines={6} /> : equip.length === 0 ? <EmptyState title="No equipment" description="No equipment found." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Equipment</th><th>Stock</th><th>Price</th><th>Qty used</th></tr></thead>
            <tbody>{equip.map((e:any)=>(<tr key={e.id}><td>{e.name}<div style={{fontSize:12,color:"#64748b"}}>{e.test_name || e.kind || ""}</div></td><td>{e.stock ?? 0}</td><td>{money(e.price)}</td><td><input type="number" min={0} max={Number(e.stock||0)} value={qty[e.id] ?? ""} onChange={(ev)=>setQty({...qty, [e.id]: ev.target.value})} style={{width:90,padding:"8px 10px",border:"1px solid #dbe3ef",borderRadius:8}} /></td></tr>))}</tbody>
          </table></div>
        )}
        <div style={{marginTop:12,display:"flex",gap:8,alignItems:"center"}}><button className="admin-primary-button" type="button" onClick={()=>void submit()}>Confirm request</button><span style={{color:"#64748b"}}>{selected.length} item(s) selected</span></div>
      </Card>
    </div>
  );
}
