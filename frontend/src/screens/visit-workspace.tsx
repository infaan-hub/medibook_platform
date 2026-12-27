import { useEffect, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { apiGet } from "../api/client";
import { checkIn } from "../api/queue";
import { useSession, useToast } from "../state/app-context";
import { formatTsh } from "../components/VisitReceipts";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { ArrowRight, ClipboardList, Stethoscope } from "lucide-react";

const roleLinks: Record<string, Array<[string, string]>> = {
  reception: [["Appointment check-in", "/reception/check-in"], ["Walk-in", "/reception/walk-in"], ["IPD admissions", "/reception/ipd"], ["Visit billing", "/billing/visits"]],
  doctor: [["OPD appointments", "/doctor/appointments"], ["Consultations", "/doctor/medical-treatment"], ["IPD patients", "/doctor/ipd"]],
  nurse: [["Triage", "/nurse/triage"], ["Procedures", "/nurse/procedure"], ["IPD nursing", "/nurse/ipd"], ["Nursing notes", "/nurse/notes"]],
  pharmacist: [["Prescriptions", "/pharmacy/prescriptions"], ["Dispensing and charges", "/pharmacy/billing"], ["Inventory", "/pharmacy/inventory"]],
  lab_technician: [["Lab orders", "/lab/orders"], ["Results", "/lab/results"]],
  coordinator: [["Patient flow", "/coordinator/patient"], ["Visit billing", "/billing/visits"], ["Appointments", "/coordinator/appointment"]],
  admin: [["Visit billing and tariffs", "/billing/visits"], ["Appointments", "/admin/appointments"], ["Reports", "/pharmacy/reports"]],
};

export function AppointmentCheckInScreen() {
  const { notify } = useToast();
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  async function load() {
    try { setRows((await apiGet<any>("/visit-billing/", { scope: "checkins" })).data ?? []); setError(""); }
    catch (e: any) { setError(e.message); }
  }
  useEffect(() => { void load(); }, []);
  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Reception</p>
          <h1>Appointment check-in</h1>
          <p>Check in an accepted appointment to open its OPD visit bill.</p>
        </div>
        <div className="admin-header-actions">
          <Link className="admin-outline-button" to="/reception/walk-in">Walk-in registration</Link>
          <Link className="admin-outline-button" to="/reception/ipd">IPD admissions</Link>
          <Link className="admin-outline-button" to="/billing/visits">Visit billing</Link>
        </div>
      </div>
      {error ? <ErrorState message={error} onRetry={() => void load()} /> : !rows ? <Skeleton lines={5} /> : rows.length === 0 ? (
        <Card><EmptyState icon={<ClipboardList size={28} />} title="No appointments waiting" description="No appointments waiting for check-in today." /></Card>
      ) : (
        <Card className="admin-table-card">
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Patient</th><th>Appointment</th><th>Time</th><th>Action</th></tr></thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id}>
                    <td>{[a.patient.first_name, a.patient.last_name].filter(Boolean).join(" ") || a.patient.username}</td>
                    <td>#{a.id}</td>
                    <td>{a.start_time}</td>
                    <td>
                      <button className="btn btn--secondary btn--sm" disabled={busy !== null} onClick={async () => { setBusy(a.id); try { await checkIn(a.id); notify("success", "Checked in. OPD bill opened."); await load(); } catch (e: any) { notify("error", e.message); } finally { setBusy(null); } }}>
                        Check in
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

export function VisitWorkspaceScreen() {
  const { user } = useSession();
  const { pathname } = useLocation();
  const role = String(user?.role || "");
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  const [kind, setKind] = useState("all");
  const [q, setQ] = useState("");

  async function load() {
    try { setRows((await apiGet<any>("/visit-billing/", { scope: "worklist" })).data ?? []); setError(""); }
    catch (e: any) { setError(e.message); }
  }
  useEffect(() => { void load(); }, [role]);

  function destination(row: any) {
    if (role === "doctor") return row.admission_id ? "/doctor/ipd/" + row.admission_id : "/doctor/appointments/" + row.appointment_id;
    if (role === "nurse") return "/nurse/procedure/" + row.patient_id + (row.admission_id ? "?admission=" + row.admission_id : "?appointment=" + row.appointment_id);
    if (role === "lab_technician") return "/lab/orders";
    if (role === "pharmacist") return "/pharmacy/prescriptions";
    return "/billing/visits/" + row.id;
  }

  const term = q.trim().toLowerCase();
  const visible = (rows || []).filter((r) => (kind === "all" || r.kind === kind) && (!term || String(r.patient_name || "").toLowerCase().includes(term)));
  const titles: Record<string, string> = { doctor: "Clinical visits", nurse: "Nursing worklist", lab_technician: "Lab worklist", pharmacist: "Pharmacy worklist", reception: "Patient flow", coordinator: "Patient flow and billing overview", admin: "Visit oversight" };
  const subtitles: Record<string, string> = { doctor: "Open encounters and the next actions for your role.", nurse: "Open encounters and the next actions for your role.", lab_technician: "Open encounters and the next actions for your role.", pharmacist: "Open encounters and the next actions for your role.", reception: "Open encounters and the next actions for your role.", coordinator: "Open encounters and the next actions for your role.", admin: "Open encounters and the next actions for your role." };
  const counts = {
    all: (rows || []).length,
    OPD: (rows || []).filter((r) => r.kind === "OPD").length,
    WALK_IN: (rows || []).filter((r) => r.kind === "WALK_IN").length,
    IPD: (rows || []).filter((r) => r.kind === "IPD").length,
  } as Record<string, number>;

  if (role === "doctor" && pathname === "/work/visits") return <Navigate to="/doctor/work/visits" replace />;

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">{role === "doctor" ? "Doctor workspace" : "Workspace"}</p>
          <h1>{titles[role] || "Visit workspace"}</h1>
          <p>{subtitles[role] || "Open encounters and the next actions for your role."}</p>
        </div>
      </div>

      {(roleLinks[role] || []).length > 0 && (
        <Card className="admin-chart-card">
          <div className="admin-card-heading">
            <div>
              <h2>Quick actions</h2>
              <p>Jump to the next step in your workflow.</p>
            </div>
          </div>
          <div className="admin-header-actions" style={{ flexWrap: "wrap" }}>
            {(roleLinks[role] || []).map(([label, to]) => (
              <Link key={to} className="admin-outline-button" to={to}>{label}</Link>
            ))}
          </div>
        </Card>
      )}

      <Card className="admin-table-card">
        <div className="admin-card-heading">
          <div>
            <h2>Active visits</h2>
            <p>Filter and open the encounters assigned to your work.</p>
          </div>
          <div style={{display:"flex",gap:8,alignItems:"center"}}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search patient..." style={{padding:"10px 12px",border:"1px solid #dbe3ef",borderRadius:10,width:"min(220px,100%)"}} />
          </div>
        </div>

        <div className="admin-filter-tabs" style={{ marginBottom: 16, flexWrap: "wrap" }}>
          {(["all", "OPD", "WALK_IN", "IPD"] as const).map((k) => (
            <button key={k} type="button" className={kind === k ? "active" : ""} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {k === "all" ? "All" : k === "WALK_IN" ? "Walk-in" : k} ({counts[k] ?? 0})
            </button>
          ))}
        </div>

        {error ? <ErrorState message={error} onRetry={() => void load()} /> : !rows ? <Skeleton lines={5} /> : !visible.length ? (
          <EmptyState icon={<Stethoscope size={28} />} title="No active visits" description="No active visits in this view." />
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Patient</th><th>Visit</th><th>Billing status</th><th>Action</th></tr></thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.id}>
                    <td>{r.patient_name}</td>
                    <td>{r.kind} #{r.admission_id ?? r.appointment_id}</td>
                    <td>{r.payment_status}{r.totals ? ` · ${r.totals.percent}% · ${formatTsh(r.totals.balance)} balance` : ""}</td>
                    <td>
                      {role === "lab_technician" || role === "pharmacist" ? (r.task_ids || []).map((taskId: number) => (
                        <div key={taskId}>
                          <Link className="admin-table-action admin-table-action--quiet" to={role === "lab_technician" ? "/lab/orders/" + taskId : "/pharmacy/prescriptions?prescription=" + taskId}>
                            {role === "lab_technician" ? "Lab order" : "Prescription"} #{taskId}
                          </Link>
                        </div>
                      )) : (
                        <Link className="admin-table-action admin-table-action--quiet" to={destination(r)}>
                          Open {role === "doctor" ? "clinical record" : role === "nurse" ? "procedure" : "bill"} <ArrowRight size={13} style={{ verticalAlign: "middle" }} />
                        </Link>
                      )}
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
