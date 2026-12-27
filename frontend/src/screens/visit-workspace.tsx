import { useEffect, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { apiGet } from "../api/client";
import { checkIn } from "../api/queue";
import { useSession, useToast } from "../state/app-context";
import { formatTsh } from "../components/VisitReceipts";

const roleLinks: Record<string, Array<[string,string]>> = {
  reception: [["Appointment check-in","/reception/check-in"],["Walk-in","/reception/walk-in"],["IPD admissions","/reception/ipd"],["Visit billing","/billing/visits"]],
  doctor: [["OPD appointments","/doctor/appointments"],["Consultations","/doctor/medical-treatment"],["IPD patients","/doctor/ipd"]],
  nurse: [["Triage","/nurse/triage"],["Procedures","/nurse/procedure"],["IPD nursing","/nurse/ipd"],["Nursing notes","/nurse/notes"]],
  pharmacist: [["Prescriptions","/pharmacy/prescriptions"],["Dispensing and charges","/pharmacy/billing"],["Inventory","/pharmacy/inventory"]],
  lab_technician: [["Lab orders","/lab/orders"],["Results","/lab/results"]],
  coordinator: [["Patient flow","/coordinator/patient"],["Visit billing","/billing/visits"],["Appointments","/coordinator/appointment"]],
  admin: [["Visit billing and tariffs","/billing/visits"],["Appointments","/admin/appointments"],["Reports","/pharmacy/reports"]],
};

export function AppointmentCheckInScreen() {
  const { notify } = useToast();
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  async function load() {
    try { setRows((await apiGet<any>("/visit-billing/", { scope: "checkins" })).data ?? []); setError(""); }
    catch (e:any) { setError(e.message); }
  }
  useEffect(()=>{ void load(); }, []);
  return <div className="admin-workspace"><h1>Appointment check-in</h1>
    <p>Check in an accepted appointment to open its OPD visit bill.</p>
    <p><Link to="/reception/walk-in">Walk-in registration</Link> · <Link to="/reception/ipd">IPD admissions</Link> · <Link to="/billing/visits">Visit billing</Link></p>
    {error ? <p>{error} <button onClick={()=>void load()}>Retry</button></p> : !rows ? <p>Loading…</p> : rows.length === 0 ? <p>No appointments waiting for check-in today.</p> :
      <table className="admin-table"><thead><tr><th>Patient</th><th>Appointment</th><th>Time</th><th></th></tr></thead><tbody>
        {rows.map(a=><tr key={a.id}><td>{[a.patient.first_name,a.patient.last_name].filter(Boolean).join(" ") || a.patient.username}</td><td>#{a.id}</td><td>{a.start_time}</td><td>
          <button disabled={busy !== null} onClick={async()=>{setBusy(a.id); try { await checkIn(a.id); notify("success","Checked in. OPD bill opened."); await load(); } catch(e:any) { notify("error",e.message); } finally {setBusy(null);} }}>Check in</button>
        </td></tr>)}</tbody></table>}
  </div>;
}

export function VisitWorkspaceScreen() {
  const { user } = useSession();
  const { pathname } = useLocation();
  const role = String(user?.role || "");
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  const [kind, setKind] = useState("all");
  async function load() {
    try { setRows((await apiGet<any>("/visit-billing/", { scope: "worklist" })).data ?? []); setError(""); }
    catch(e:any) { setError(e.message); }
  }
  useEffect(()=>{ void load(); }, [role]);
  function destination(row:any) {
    if (role === "doctor") return row.admission_id ? "/doctor/ipd/"+row.admission_id : "/doctor/appointments/"+row.appointment_id;
    if (role === "nurse") return "/nurse/procedure/"+row.patient_id+(row.admission_id ? "?admission="+row.admission_id : "?appointment="+row.appointment_id);
    if (role === "lab_technician") return "/lab/orders";
    if (role === "pharmacist") return "/pharmacy/prescriptions";
    return "/billing/visits/"+row.id;
  }
  const visible = (rows || []).filter(r=>kind === "all" || r.kind === kind);
  const titles: Record<string,string> = { doctor:"Clinical visits", nurse:"Nursing worklist", lab_technician:"Lab worklist", pharmacist:"Pharmacy worklist", reception:"Patient flow", coordinator:"Patient flow and billing overview", admin:"Visit oversight" };
  if (role === "doctor" && pathname === "/work/visits") return <Navigate to="/doctor/work/visits" replace />;
  return <div className="admin-workspace"><h1>{titles[role] || "Visit workspace"}</h1>
    <p>Open encounters and the next actions for your role.</p>
    <nav style={{display:"flex",gap:12,flexWrap:"wrap"}}>{(roleLinks[role] || []).map(([label,to])=><Link key={to} className="admin-outline-button" to={to}>{label}</Link>)}</nav>
    <h2>Active visits</h2>
    <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>{["all","OPD","WALK_IN","IPD"].map(k=><button key={k} type="button" aria-pressed={kind===k} onClick={()=>setKind(k)}>{k === "all" ? "All" : k}</button>)}</div>
    {error ? <p>{error} <button onClick={()=>void load()}>Retry</button></p> : !rows ? <p>Loading…</p> : !visible.length ? <p>No active visits in this view.</p> :
      <table className="admin-table"><thead><tr><th>Patient</th><th>Visit</th><th>Billing status</th><th>Action</th></tr></thead><tbody>
        {visible.map(r=><tr key={r.id}><td>{r.patient_name}</td><td>{r.kind} #{r.admission_id ?? r.appointment_id}</td>
          <td>{r.payment_status}{r.totals ? ` · ${r.totals.percent}% · ${formatTsh(r.totals.balance)} balance` : ""}</td>
          <td>{role === "lab_technician" || role === "pharmacist" ? (r.task_ids || []).map((taskId:number) =>
            <div key={taskId}><Link to={role === "lab_technician" ? "/lab/orders/"+taskId : "/pharmacy/prescriptions?prescription="+taskId}>
              {role === "lab_technician" ? "Lab order" : "Prescription"} #{taskId}
            </Link></div>) :
            <Link to={destination(r)}>Open {role === "doctor" ? "clinical record" : role === "nurse" ? "procedure" : "bill"}</Link>}</td>
        </tr>)}</tbody></table>}
  </div>;
}
