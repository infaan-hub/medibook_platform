import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, BedDouble, Building2, ClipboardPlus, Search, UserPlus, Users } from "lucide-react";
import { useSession, useToast } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { listDoctors } from "../api/doctors";
import {
  approveIpdDischarge,
  createIpdAdmission,
  dischargeIpdAdmission,
  listAdmissiblePatients,
  listIpdAdmissions,
  listIpdDischargeRequests,
  registerAndAdmitIpdPatient,
  rejectIpdDischarge,
  type AdmissiblePatient,
  type IpdAdmission,
} from "../api/ipd";

function fmtDate(value: string | null | undefined): string {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return d.toLocaleDateString();
}

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function previewAdmissionNumber(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `IPD-${y}${m}${day}-AUTO`;
}

function statusLabel(status: string): string {
  return status === "discharged" ? "Discharged (gone)" : "Admitted";
}

export function ReceptionIpdScreen() {
  const { notify } = useToast();
  const { user } = useSession();
  const navigate = useNavigate();
  const canManage = ["reception", "coordinator", "admin"].includes(String(user?.role ?? ""));
  const [rows, setRows] = useState<IpdAdmission[]>([]);
  const [requests, setRequests] = useState<IpdAdmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [requestBusyId, setRequestBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [res, reqRes] = await Promise.all([
        listIpdAdmissions({ status: "admitted", q: q.trim() || undefined }),
        canManage ? listIpdDischargeRequests().catch(() => ({ data: [] as any[] })) : Promise.resolve({ data: [] as any[] }),
      ]);
      setRows((res.data ?? []) as any);
      setRequests(((reqRes as any).data ?? []) as any);
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load IPD admissions.");
    } finally {
      setLoading(false);
    }
  }, [q, canManage]);

  useEffect(() => { void load(); }, [load]);

  async function onDischarge(id: number) {
    if (!window.confirm("Mark this patient as discharged / gone?")) return;
    setBusyId(id);
    try {
      await dischargeIpdAdmission(id);
      notify("success", "Patient discharged.");
      await load();
    } catch (e: any) {
      const msg = e?.message ?? "Could not discharge patient.";
      notify("error", /bill|settle|close|reconcile|payment|discharge/i.test(msg) ? `${msg} Open IPD billing to settle/close the bill first.` : msg);
    } finally {
      setBusyId(null);
    }
  }

  async function onApproveDischarge(id: number) {
    if (!window.confirm("Approve this discharge request and discharge the patient?")) return;
    setRequestBusyId(id);
    try {
      await approveIpdDischarge(id);
      notify("success", "Discharge request approved. Patient discharged.");
      await load();
    } catch (e: any) {
      const msg = e?.message ?? "Could not approve discharge request.";
      notify("error", /bill|settle|close|reconcile|payment|discharge/i.test(msg) ? `${msg} Open IPD billing to settle/close the bill first.` : msg);
    } finally {
      setRequestBusyId(null);
    }
  }

  async function onRejectDischarge(id: number) {
    if (!window.confirm("Reject this discharge request? The patient will remain admitted.")) return;
    setRequestBusyId(id);
    try {
      await rejectIpdDischarge(id);
      notify("success", "Discharge request rejected.");
      await load();
    } catch (e: any) {
      notify("error", e?.message ?? "Could not reject discharge request.");
    } finally {
      setRequestBusyId(null);
    }
  }

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">{canManage ? "Reception / IPD" : "IPD"}</p>
          <h1>Inpatient Department (IPD)</h1>
          <p>All patients currently admitted to IPD.</p>
        </div>
        <div className="admin-header-actions">
          <Link className="admin-outline-button" to={user?.role === "nurse" ? "/nurse/dashboard" : user?.role === "doctor" ? "/doctor/dashboard" : "/reception/dashboard"}><ArrowLeft size={16} /> Back to dashboard</Link>
          {canManage ? <Link to="/ipd/admission" className="admin-primary-button"><ClipboardPlus size={16} /> Request admission</Link> : null}
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={() => void load()} />}

      <Card className="admin-table-card" style={{ marginBottom: 16 }}>
        <div className="admin-card-heading">
          <div>
            <h2>Admitted patients</h2>
            <p>Patients currently assigned as inpatients.</p>
          </div>
          <span className="admin-chart-caption"><Users size={15} /> {rows.length} admitted</span>
        </div>

        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <input
            style={{ flex: 1, padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10 }}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search patient name, MRN, admission number..."
          />
          <button className="admin-outline-button" type="button" onClick={() => void load()}><Search size={15} /> Search</button>
        </div>

        {loading ? <Skeleton lines={6} /> : rows.length === 0 ? (
          <EmptyState title="No admitted patients" description="No patients are currently admitted to IPD. Use Request admission to admit a patient." />
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table doctor-prescription-list__table">
              <thead>
                <tr>
                  <th>Admission #</th>
                  {(user?.role !== "nurse" && user?.role !== "doctor" && user?.role !== "reception") ? <th>MRN</th> : null}
                  <th>Patient</th>
                  {user?.role !== "nurse" ? <th>Admission date</th> : null}
                  <th>Type</th>
                  {(user?.role !== "nurse" && user?.role !== "doctor" && user?.role !== "reception") ? <th>Doctor</th> : null}
                  <th>Ward/Room/Bed</th>
                  {(user?.role !== "nurse" && user?.role !== "doctor" && user?.role !== "reception") ? <th>Status</th> : null}
                  {canManage ? <th /> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const detailTo = user?.role === "doctor" ? `/doctor/ipd/${r.id}` : user?.role === "nurse" ? `/nurse/ipd/${r.id}` : user?.role === "reception" ? `/reception/ipd/${r.id}` : null;
                  const rowClickable = (user?.role === "nurse" || user?.role === "doctor" || user?.role === "reception") && !!detailTo;
                  return (
                  <tr key={r.id} className={rowClickable ? "doctor-prescription-list__row" : undefined} role={rowClickable ? "link" : undefined} tabIndex={rowClickable ? 0 : undefined} onClick={rowClickable ? () => navigate(detailTo!) : undefined} onKeyDown={rowClickable ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate(detailTo!); } } : undefined}>
                    <td><b>{r.admission_number}</b></td>
                    {(user?.role !== "nurse" && user?.role !== "doctor" && user?.role !== "reception") ? <td>{r.patient_mrn}</td> : null}
                    <td>{r.patient_name}</td>
                    {user?.role !== "nurse" ? <td>{fmtDate(r.admission_date)}</td> : null}
                    <td style={{ textTransform: "capitalize" }}>{String(r.admission_type).replace("_", "-")}</td>
                    {(user?.role !== "nurse" && user?.role !== "doctor" && user?.role !== "reception") ? <td>{r.referring_doctor_name || "-"}</td> : null}
                    <td>{[r.room, r.bed].filter(Boolean).join(" / ") || "-"}</td>
                    {(user?.role !== "nurse" && user?.role !== "doctor" && user?.role !== "reception") ? <td><span className="admin-status-pill is-confirmed">{statusLabel(r.status)}</span></td> : null}
                    {canManage ? (
                      <td style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <Link
                          className="admin-outline-button"
                          to={user?.role === "admin" ? `/admin/ipd/billing/${r.id}` : user?.role === "coordinator" ? `/coordinator/ipd/billing/${r.id}` : `/reception/ipd/billing/${r.id}`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          IPD Billing
                        </Link>
                        <button
                          className="admin-outline-button"
                          type="button"
                          disabled={busyId === r.id}
                          onClick={(e) => { e.stopPropagation(); void onDischarge(r.id); }}
                        >
                          {busyId === r.id ? "Saving..." : "Discharge"}
                        </button>
                      </td>
                    ) : null}
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {canManage ? (
        <Card className="admin-table-card">
          <div className="admin-card-heading">
            <div>
              <h2>Discharge requests</h2>
              <p>Doctor/nurse discharge requests waiting for reception decision.</p>
            </div>
            <span className="admin-chart-caption">{requests.filter((r) => r.discharge_request_status === "pending" || r.discharge_request_status === "pending_reception").length} pending</span>
          </div>
          {loading ? <Skeleton lines={4} /> : requests.filter((r) => r.discharge_request_status === "pending" || r.discharge_request_status === "pending_reception").length === 0 ? (
            <EmptyState title="No pending discharge requests" description="Discharge requests approved by doctor will appear here for final approval." />
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Patient</th>
                    <th>Admission no.</th>
                    <th>Room/Bed</th>
                    <th>Requested</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {requests.filter((r) => r.discharge_request_status === "pending" || r.discharge_request_status === "pending_reception").map((r) => (
                    <tr key={r.id}>
                      <td>{r.patient_name}<div style={{ color: "#64748b", fontSize: 12 }}>{r.patient_mrn}</div></td>
                      <td>{r.admission_number}</td>
                      <td>{[r.room, r.bed].filter(Boolean).join(" / ") || "-"}</td>
                      <td>{fmtDate(r.discharge_requested_at || r.updated_at)}</td>
                      <td><span className="admin-status-pill is-pending">Waiting reception</span></td>
                      <td>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                          <button className="admin-primary-button" type="button" disabled={requestBusyId === r.id} onClick={() => void onApproveDischarge(r.id)}>Accept</button>
                          <button className="admin-outline-button" type="button" disabled={requestBusyId === r.id} onClick={() => void onRejectDischarge(r.id)}>Reject</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}
    </div>
  );
}

export function IpdAdmissionListScreen() {
  const [rows, setRows] = useState<AdmissiblePatient[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listAdmissiblePatients(q);
      setRows((res.data ?? []) as any);
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load patients.");
    } finally {
      setLoading(false);
    }
  }, [q]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">IPD / Admission</p>
          <h1>Admit to IPD</h1>
          <p>Patients not currently admitted. Select a patient to admit, or register a new patient.</p>
        </div>
        <div className="admin-header-actions">
          <Link className="admin-outline-button" to="/reception/ipd"><ArrowLeft size={16} /> Back to IPD</Link>
          <Link to="/ipd/admission/patient-new" className="admin-primary-button"><UserPlus size={16} /> Register IPD patient</Link>
        </div>
      </div>
      {error && <ErrorState message={error} onRetry={() => void load()} />}
      <Card className="admin-table-card">
        <div className="admin-card-heading">
          <div>
            <h2>Patients not admitted</h2>
            <p>Only patients without an active IPD admission are shown.</p>
          </div>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); void load(); }} style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <input style={{ flex: 1, padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, username..." />
          <button className="admin-outline-button" type="submit"><Search size={15} /> Search</button>
        </form>
        {loading ? <Skeleton lines={6} /> : rows.length === 0 ? (
          <EmptyState title="No patients available" description="All matching patients are already admitted, or no patients were found. You can register a new patient for IPD." />
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>MRN</th><th>Patient</th><th className="ipd-admit-hide-mobile">Contact</th><th className="ipd-admit-hide-mobile">Gender</th><th /></tr></thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id}>
                    <td><b>{p.mrn}</b></td>
                    <td>{p.name}</td>
                    <td className="ipd-admit-hide-mobile">{p.phone || p.email || "-"}</td>
                    <td className="ipd-admit-hide-mobile" style={{ textTransform: "capitalize" }}>{p.gender || "-"}</td>
                    <td><Link className="admin-primary-button" style={{ padding: "8px 12px", fontSize: 13 }} to={`/ipd/admission/new?patient=${p.id}`}>Admit to IPD</Link></td>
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

type DoctorOpt = { id: number; name: string };

function useDoctorOptions() {
  const [doctors, setDoctors] = useState<DoctorOpt[]>([]);
  useEffect(() => {
    (async () => {
      try {
        const res = await listDoctors({ page_size: 200 } as any);
        const raw = ((res.data as any)?.results ?? (res.data as any) ?? []) as any[];
        setDoctors(raw.map((d: any) => {
          const u = d.user ?? {};
          const first = (d.first_name ?? u.first_name ?? "").trim();
          const last = (d.last_name ?? u.last_name ?? "").trim();
          const fullName = `${first} ${last}`.trim();
          const base = fullName || u.username || d.username || d.name || `Doctor #${d.id}`;
          const name = /^dr\.?\s/i.test(base) ? base : `Dr. ${base}`;
          return { id: Number(d.id), name };
        }));
      } catch {
        setDoctors([]);
      }
    })();
  }, []);
  return doctors;
}

export function IpdAdmitFormScreen() {
  const { notify } = useToast();
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const patientId = Number(sp.get("patient") || 0);
  const doctors = useDoctorOptions();
  const [patient, setPatient] = useState<AdmissiblePatient | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    admission_date: todayIso(),
    admission_type: "walk_in",
    referring_doctor_id: "",
    bed: "",
    room: "",
    status: "admitted",
    notes: "",
  });

  useEffect(() => {
    (async () => {
      if (!patientId) { setLoading(false); return; }
      setLoading(true);
      try {
        const res = await listAdmissiblePatients("", patientId);
        const found = ((res.data ?? []) as any[]).find((p: any) => Number(p.id) === patientId) || null;
        setPatient(found);
        setError(null);
      } catch (e: any) {
        setError(e?.message ?? "Failed to load patient.");
      } finally {
        setLoading(false);
      }
    })();
  }, [patientId]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!patientId) { notify("error", "Select a patient first."); return; }
    setSaving(true);
    try {
      await createIpdAdmission({
        patient_id: patientId,
        admission_date: form.admission_date,
        admission_type: form.admission_type,
        referring_doctor_id: form.referring_doctor_id ? Number(form.referring_doctor_id) : null,
        bed: form.bed,
        room: form.room,
        status: form.status,
        notes: form.notes,
      });
      notify("success", "Patient admitted to IPD.");
      navigate("/reception/ipd", { replace: true });
    } catch (err: any) {
      notify("error", err?.message ?? "Could not admit patient.");
    } finally {
      setSaving(false);
    }
  }

  if (!patientId) {
    return (
      <div className="admin-workspace">
        <div className="admin-page-header"><div><p className="admin-eyebrow">IPD / Admission</p><h1>Admit patient</h1></div></div>
        <EmptyState title="No patient selected" description="Go back and choose a patient to admit." action={<Link className="admin-primary-button" to="/ipd/admission">Back to patient list</Link>} />
      </div>
    );
  }

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">IPD / Admission</p>
          <h1>Admit to IPD</h1>
          <p>Confirm patient details and fill admission information.</p>
        </div>
        <div className="admin-header-actions">
          <Link to="/ipd/admission" className="admin-outline-button"><ArrowLeft size={16} /> Back to patient list</Link>
        </div>
      </div>
      {error && <ErrorState message={error} />}
      {loading ? <Skeleton lines={6} /> : (
        <Card className="admin-table-card" style={{ maxWidth: 860 }}>
          <div className="admin-card-heading"><div><h2>Admission form</h2><p>Patient information is auto-filled from the selected patient.</p></div></div>
          <form onSubmit={onSubmit} style={{ display: "grid", gap: 14 }}>
            <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
              <TextField id="ipd-f-1" label="Patient name" value={patient?.name || `Patient #${patientId}`} onChange={() => {}} disabled />
              <TextField id="ipd-f-2" label="Patient MRN" value={patient?.mrn || `MRN-${String(patientId).padStart(6, "0")}`} onChange={() => {}} disabled />
              <TextField id="ipd-f-3" label="Admission number" value={previewAdmissionNumber()} onChange={() => {}} disabled />
              <TextField id="ipd-f-4" label="Admission date" type="date" value={form.admission_date} onChange={(e) => setForm((f) => ({ ...f, admission_date: e.target.value }))} />
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Admission type</span>
                <select value={form.admission_type} onChange={(e) => setForm((f) => ({ ...f, admission_type: e.target.value }))} style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10 }}>
                  <option value="emergency">Emergency</option>
                  <option value="walk_in">Walk-in</option>
                </select>
              </label>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Referring doctor</span>
                <select value={form.referring_doctor_id} onChange={(e) => setForm((f) => ({ ...f, referring_doctor_id: e.target.value }))} style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10 }}>
                  <option value="">Select doctor (optional)</option>
                  {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </label>
              <TextField id="ipd-f-5" label="Room" value={form.room} onChange={(e) => setForm((f) => ({ ...f, room: e.target.value }))} placeholder="e.g. Room 3" />
              <TextField id="ipd-f-6" label="Bed" value={form.bed} onChange={(e) => setForm((f) => ({ ...f, bed: e.target.value }))} placeholder="e.g. Bed 2" />
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Status</span>
                <select value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))} style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10 }}>
                  <option value="admitted">Admitted</option>
                  <option value="discharged">Discharged / Gone</option>
                </select>
              </label>
            </div>
            <label style={{ display: "grid", gap: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>Notes (optional)</span>
              <textarea value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} rows={3} style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10, resize: "vertical" }} placeholder="Admission notes..." />
            </label>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <Link to="/ipd/admission" className="admin-outline-button">Cancel</Link>
              <button className="admin-primary-button" type="submit" disabled={saving}>{saving ? "Saving..." : "Admit patient"}</button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}

export function IpdPatientNewScreen() {
  const { notify } = useToast();
  const navigate = useNavigate();
  const doctors = useDoctorOptions();
  const [saving, setSaving] = useState(false);
  const [reg, setReg] = useState({
    username: "",
    email: "",
    password: "Patient@123",
    first_name: "",
    last_name: "",
    phone: "",
  });
  const [form, setForm] = useState({
    admission_date: todayIso(),
    admission_type: "walk_in",
    referring_doctor_id: "",
    bed: "",
    room: "",
    status: "admitted",
    notes: "",
  });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await registerAndAdmitIpdPatient({
        patient: { ...reg, role: "patient" },
        admission_date: form.admission_date,
        admission_type: form.admission_type,
        referring_doctor_id: form.referring_doctor_id ? Number(form.referring_doctor_id) : null,
        bed: form.bed,
        room: form.room,
        status: form.status,
        notes: form.notes,
      });
      notify("success", "Patient registered and admitted to IPD.");
      navigate("/reception/ipd", { replace: true });
    } catch (err: any) {
      notify("error", err?.message ?? "Could not register and admit patient.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">IPD / Admission</p>
          <h1>Register &amp; admit IPD patient</h1>
          <p>Register a new patient and admit them to IPD.</p>
        </div>
        <div className="admin-header-actions">
          <Link to="/ipd/admission" className="admin-outline-button"><ArrowLeft size={16} /> Back to patient list</Link>
        </div>
      </div>

      <Card className="admin-table-card" style={{ maxWidth: 920 }}>
        <form onSubmit={onSubmit} style={{ display: "grid", gap: 16 }}>
          <div>
            <div className="admin-card-heading"><div><h2>Patient information</h2><p>Required details for the new patient account.</p></div></div>
            <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
              <TextField id="ipd-f-7" label="First name" value={reg.first_name} onChange={(e) => setReg((r) => ({ ...r, first_name: e.target.value }))} required />
              <TextField id="ipd-f-8" label="Last name" value={reg.last_name} onChange={(e) => setReg((r) => ({ ...r, last_name: e.target.value }))} required />
              <TextField id="ipd-f-9" label="Username" value={reg.username} onChange={(e) => setReg((r) => ({ ...r, username: e.target.value }))} required />
              <TextField id="ipd-f-10" label="Email" type="email" value={reg.email} onChange={(e) => setReg((r) => ({ ...r, email: e.target.value }))} required />
              <TextField id="ipd-f-11" label="Phone" value={reg.phone} onChange={(e) => setReg((r) => ({ ...r, phone: e.target.value }))} />
              <TextField id="ipd-f-12" label="Password" type="text" value={reg.password} onChange={(e) => setReg((r) => ({ ...r, password: e.target.value }))} required />
              <TextField id="ipd-f-13" label="Patient MRN" value="Auto-assigned on save" onChange={() => {}} disabled />
            </div>
          </div>

          <div>
            <div className="admin-card-heading"><div><h2>Admission information</h2><p>IPD admission details.</p></div></div>
            <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
              <TextField id="ipd-f-14" label="Admission number" value={previewAdmissionNumber()} onChange={() => {}} disabled />
              <TextField id="ipd-f-15" label="Admission date" type="date" value={form.admission_date} onChange={(e) => setForm((f) => ({ ...f, admission_date: e.target.value }))} />
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Admission type</span>
                <select value={form.admission_type} onChange={(e) => setForm((f) => ({ ...f, admission_type: e.target.value }))} style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10 }}>
                  <option value="emergency">Emergency</option>
                  <option value="walk_in">Walk-in</option>
                </select>
              </label>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Referring doctor</span>
                <select value={form.referring_doctor_id} onChange={(e) => setForm((f) => ({ ...f, referring_doctor_id: e.target.value }))} style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10 }}>
                  <option value="">Select doctor (optional)</option>
                  {doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </label>
              <TextField id="ipd-f-16" label="Room" value={form.room} onChange={(e) => setForm((f) => ({ ...f, room: e.target.value }))} placeholder="e.g. Room 3" />
              <TextField id="ipd-f-17" label="Bed" value={form.bed} onChange={(e) => setForm((f) => ({ ...f, bed: e.target.value }))} placeholder="e.g. Bed 2" />
              <label style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Status</span>
                <select value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))} style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10 }}>
                  <option value="admitted">Admitted</option>
                  <option value="discharged">Discharged / Gone</option>
                </select>
              </label>
            </div>
            <label style={{ display: "grid", gap: 6, marginTop: 12 }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>Notes (optional)</span>
              <textarea value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} rows={3} style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10, resize: "vertical" }} placeholder="Admission notes..." />
            </label>
          </div>

          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <Link to="/ipd/admission" className="admin-outline-button">Cancel</Link>
            <button className="admin-primary-button" type="submit" disabled={saving}>{saving ? "Saving..." : "Register & admit"}</button>
          </div>
        </form>
      </Card>
    </div>
  );
}

