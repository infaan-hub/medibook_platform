import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useToast } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { listIpdAdmissions } from "../api/ipd";
import { listEquipment, recordEquipmentUsage } from "../api/equipment";

function dataOf<T>(res: any): T { return (res as any)?.data ?? (res as any); }
function money(v: any) { return "TSh " + new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Math.round(Number(v || 0))); }

export function NurseProcedureScreen() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<any[]>([]);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res: any = await listIpdAdmissions();
      const items = dataOf<any[]>(res) || [];
      setRows(items.filter((a:any)=> String(a.status || "").toLowerCase() !== "discharged"));
      setError(null);
    } catch (e:any) { setError(e?.message ?? "Failed to load procedures."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return (
    <div className="admin-workspace">
      <div className="admin-page-header"><div><p className="admin-eyebrow">Nurse</p><h1>Medical Procedures</h1><p>Patients with treatment/prescription/test/vital needs requiring equipment.</p></div></div>
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Patients</h2><p>Select a patient to view needs and request equipment.</p></div></div>
        {loading ? <Skeleton lines={5} /> : rows.length === 0 ? <EmptyState title="No patients" description="No active inpatients found." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Patient</th><th>Admission</th><th>Status</th><th></th></tr></thead>
            <tbody>{rows.map((a:any)=>{
              const p = a.patient; const name = p ? (((p.first_name||"")+" "+(p.last_name||"")).trim() || p.username) : ("Patient #"+a.patient_id);
              return <tr key={a.id}><td><b>{name}</b></td><td>#{a.id}</td><td>{a.status || "-"}</td><td><Link className="admin-outline-button" to={"/nurse/procedure/"+a.id}>Open</Link></td></tr>;
            })}</tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}

export function NurseProcedureDetailScreen() {
  const { id } = useParams();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [row, setRow] = useState<any>(null);
  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const res: any = await listIpdAdmissions();
      const items = dataOf<any[]>(res) || [];
      setRow(items.find((a:any)=> String(a.id) === String(id)) || null);
      setError(null);
    } catch (e:any) { setError(e?.message ?? "Failed to load."); }
    finally { setLoading(false); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  if (loading) return <div className="admin-workspace"><Skeleton lines={5} /></div>;
  if (error) return <div className="admin-workspace"><ErrorState message={error} onRetry={() => void load()} /></div>;
  if (!row) return <div className="admin-workspace"><EmptyState title="Not found" description="Patient/admission not found." /></div>;
  const p = row.patient; const name = p ? (((p.first_name||"")+" "+(p.last_name||"")).trim() || p.username) : ("Patient #"+row.patient_id);
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div><p className="admin-eyebrow">Nurse Procedure</p><h1>{name}</h1><p>Admission #{row.id} ? status {row.status || "-"}</p></div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          <Link className="admin-outline-button" to="/nurse/procedure">Back</Link>
          <Link className="admin-primary-button" to={"/nurse/procedure/"+row.id+"/request"}>Request equipment</Link>
        </div>
      </div>
      <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Clinical needs</h2><p>Treatment, prescription, test or vital activities may require equipment. Use Request equipment to select and confirm usage.</p></div></div>
        <div style={{display:"grid",gap:8}}>
          <div><b>Patient:</b> {name}</div>
          <div><b>Admission ID:</b> {row.id}</div>
          <div><b>Ward/bed:</b> {row.ward || "-"} / {row.bed_number || "-"}</div>
          <div><b>Admission status:</b> {row.status || "-"}</div>
          <p style={{margin:"8px 0 0",color:"#64748b"}}>When performing treatment, prescriptions, lab tests, or vitals for this patient, request/confirm equipment below so stock and expenses are tracked.</p>
        </div>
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
  const [admission, setAdmission] = useState<any>(null);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [context, setContext] = useState("vital");
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [eqRes, admRes]: any[] = await Promise.all([listEquipment(), listIpdAdmissions()]);
      setEquip(dataOf<any[]>(eqRes) || []);
      const items = dataOf<any[]>(admRes) || [];
      setAdmission(items.find((a:any)=> String(a.id) === String(id)) || null);
      setError(null);
    }
    catch(e:any){ setError(e?.message ?? "Failed to load equipment."); }
    finally { setLoading(false); }
  }, [id]);
  useEffect(()=>{ void load(); }, [load]);
  const selected = equip.filter((e:any)=> Number(qty[e.id]||0) > 0);
  const submit = async () => {
    if (selected.length === 0) { notify("error","Select at least one equipment and quantity."); return; }
    try {
      for (const e of selected) {
        await recordEquipmentUsage(e.id, { quantity: Number(qty[e.id]), context, patient_id: Number((admission as any)?.patient_id || 0) || undefined, notes: "Requested for procedure/admission #" + id + (admission?.patient ? " (" + (((admission.patient.first_name||"")+" "+(admission.patient.last_name||"")).trim() || admission.patient.username) + ")" : "") });
      }
      notify("success", "Equipment request confirmed and stock updated.");
      navigate("/nurse/procedure/" + id);
    } catch (e:any) { notify("error", e?.message ?? "Could not confirm equipment request."); }
  };
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div><p className="admin-eyebrow">Nurse Procedure</p><h1>Request equipment</h1><p>{admission?.patient ? ((((admission.patient.first_name||"")+" "+(admission.patient.last_name||"")).trim() || admission.patient.username) + " ? ") : ""}Select equipment used for treatment/prescription/test/vital and confirm.</p></div>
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
