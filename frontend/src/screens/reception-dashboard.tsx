import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Activity, ArrowLeft, CheckCircle2, ClipboardCheck, Clock3, Printer, Search, Shield, Stethoscope, UserPlus, Users } from "lucide-react";
import { createWalkIn, getWalkInQueue, registerWalkInPatient, searchUnassignedWalkInPatients, type WalkInQueueItem } from "../api/reception";
import { listInsuranceProfiles, PAYER_TYPE_OPTIONS, type PatientInsuranceProfile } from "../api/insurance";
import { getAppointment, listAllAppointments } from "../api/appointments";
import { listDoctors } from "../api/doctors";
import { apiGet } from "../api/client";
import { Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { useToast } from "../state/app-context";
import { useRealtimeSync } from "../realtime/socket";

function MetricCard({ label, value, icon, tone, detail, pct = 0 }: { label: string; value: number | string; icon: ReactNode; tone: string; detail: string; pct?: number }) {
  const safePct = Math.max(0, Math.min(100, pct));
  const r = 18; const c = 2 * Math.PI * r; const off = c - (safePct / 100) * c;
  return <Card className="admin-metric" style={{ position: "relative", overflow: "hidden" }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
      <div>
        <span className={`admin-metric__icon ${tone}`}>{icon}</span>
        <span className="admin-metric__label">{label}</span>
        <strong style={{ fontSize: 28, lineHeight: 1.1, display: "block" }}>{value}</strong>
        <span className="admin-metric__detail">{detail}</span>
      </div>
      <svg width="52" height="52" viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r={r} fill="none" stroke="#e5e7eb" strokeWidth="5" />
        <circle cx="22" cy="22" r={r} fill="none" stroke="#2563eb" strokeWidth="5" strokeDasharray={c} strokeDashoffset={off} strokeLinecap="round" transform="rotate(-90 22 22)" />
        <text x="22" y="25" textAnchor="middle" fontSize="9" fill="#475569">{safePct}%</text>
      </svg>
    </div>
    <div style={{ marginTop: 10, height: 6, background: "#e5e7eb", borderRadius: 999, overflow: "hidden" }}>
      <div style={{ width: `${safePct}%`, height: "100%", background: "linear-gradient(90deg,#2563eb,#14b8a6)", borderRadius: 999 }} />
    </div>
  </Card>;
}

export function ReceptionDashboardScreen({ section = "dashboard" }: { section?: "dashboard" | "walk-in" | "walk-in-doctor" | "queue" | "quick" | "quick-new" }) {
  const { notify } = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [queue, setQueue] = useState<WalkInQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [queueSearch, setQueueSearch] = useState("");
  const [appointments, setAppointments] = useState<any[]>([]);
  const [patients, setPatients] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null);
  const [selectedDoctor, setSelectedDoctor] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const [regSaving, setRegSaving] = useState(false);
  const [receipt, setReceipt] = useState<WalkInQueueItem | null>(null);
  const [insProfiles, setInsProfiles] = useState<PatientInsuranceProfile[]>([]);
  const [payerTouched, setPayerTouched] = useState(false);
  const [payer, setPayer] = useState({
    payer_type: "cash",
    insurance_profile_id: "",
    insurance_auth_no: "",
    insurance_copay_percent: "0",
    insurance_notes: "",
  });

  const [reg, setReg] = useState({ username: "", email: "", password: "Patient@123", first_name: "", last_name: "", phone: "", role: "patient" });
  const tzToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dar_es_Salaam", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const [visit, setVisit] = useState({ doctor: "", date: tzToday(), start_time: "09:00", end_time: "09:15", reason: "Walk-in visit", payment_status: "unpaid" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [qRes, dRes, pRes, aRes] = await Promise.all([
        getWalkInQueue(),
        listDoctors({ page_size: 100 }),
        searchUnassignedWalkInPatients(""),
        listAllAppointments({ page_size: 100 } as any).catch(() => null),
      ]);
      setQueue((qRes.data ?? []) as any);
      setDoctors(((dRes.data as any)?.results ?? (dRes.data as any) ?? []) as any[]);
      setPatients((pRes.data ?? []) as any[]);
      const apptData: any = (aRes as any)?.data;
      setAppointments((apptData?.results ?? apptData ?? []) as any[]);
      setError(null);
    } catch (e: any) { setError(e?.message ?? "Failed to load reception data."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  // Auto-fill the selected patient's default insurance profile when checking in.
  useEffect(() => {
    const pid = Number(selectedPatient?.id || 0);
    if (!pid) {
      setInsProfiles([]);
      setPayerTouched(false);
      setPayer({ payer_type: "cash", insurance_profile_id: "", insurance_auth_no: "", insurance_copay_percent: "0", insurance_notes: "" });
      return;
    }
    let active = true;
    setPayerTouched(false);
    listInsuranceProfiles(pid)
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res.data) ? res.data : [];
        setInsProfiles(list);
        const def = list.find((p) => p.is_active !== false && p.is_default) || list.find((p) => p.is_active !== false);
        setPayer({
          payer_type: def ? "insurance" : "cash",
          insurance_profile_id: def ? String(def.id) : "",
          insurance_auth_no: def?.auth_no || "",
          insurance_copay_percent: "0",
          insurance_notes: "",
        });
      })
      .catch(() => {
        if (!active) return;
        setInsProfiles([]);
        setPayer({ payer_type: "cash", insurance_profile_id: "", insurance_auth_no: "", insurance_copay_percent: "0", insurance_notes: "" });
      });
    return () => { active = false; };
  }, [selectedPatient?.id]);

  useEffect(() => {
    const pid = params.get("patient");
    let active = true;
    if (section === "walk-in-doctor") {
      setSelectedPatient(null);
      if (pid && Number.isSafeInteger(Number(pid)) && Number(pid) > 0) {
        void searchUnassignedWalkInPatients("", Number(pid)).then(res => {
          if (!active) return;
          const patient = res.data?.[0];
          if (patient) setSelectedPatient(patient);
          else notify("error", "This patient is already assigned or unavailable.");
        }).catch(err => { if (active) notify("error", err?.message || "Could not check patient assignment."); });
      }
    }
    const reason = params.get("reason");
    const payment_status = params.get("payment_status");
    if (reason || payment_status) {
      setVisit((v) => ({
        ...v,
        reason: reason ?? v.reason,
        payment_status: payment_status ?? v.payment_status,
      }));
    }
    return () => { active = false; };
  }, [params, section, notify]);
  useRealtimeSync({ refresh: () => { void load(); }, events: ["appointment.created", "appointment.updated"] });

  const stats = useMemo(() => {
    const waiting = queue.filter((x) => ["pending","confirmed","checked_in"].includes(x.status)).length;
    const checkedIn = queue.filter((x) => x.status === "checked_in").length;
    const completed = queue.filter((x) => ["completed","no_show","cancelled"].includes(x.status)).length;
    return { total: queue.length, waiting, checkedIn, completed };
  }, [queue]);

  const statusBars = useMemo(() => {
    const counts: Record<string, number> = {};
    queue.forEach((item) => { const k = item.status || "unknown"; counts[k] = (counts[k] || 0) + 1; });
    const entries = Object.entries(counts);
    const max = Math.max(...entries.map(([, v]) => v), 1);
    return { entries, max };
  }, [queue]);

  const paymentBars = useMemo(() => {
    const counts: Record<string, number> = { unpaid: 0, paid: 0, waived: 0 };
    queue.forEach((item: any) => { const k = (item.payment_status || "unpaid").toLowerCase(); counts[k] = (counts[k] || 0) + 1; });
    const entries = Object.entries(counts);
    const max = Math.max(...entries.map(([, v]) => v), 1);
    const paid = counts.paid || 0;
    const total = queue.length || 1;
    return { entries, max, paidPct: Math.round((paid / total) * 100) };
  }, [queue]);

  const doctorCounts = useMemo(() => {
    const m = new Map<number, number>();
    queue.forEach((item: any) => { const id = item.doctor?.id ?? item.doctor_id; if (id) m.set(id, (m.get(id) || 0) + 1); });
    return m;
  }, [queue]);

  async function onSearch(e: FormEvent) {
    e.preventDefault();
    try { const res = await searchUnassignedWalkInPatients(q); setPatients((res.data ?? []) as any[]); }
    catch (err: any) { notify("error", err?.message ?? "Search failed."); }
  }

  async function onRegister(e: FormEvent) {
    e.preventDefault();
    setRegSaving(true);
    try {
      const res = await registerWalkInPatient(reg);
      const p = (res.data as any);
      setSelectedPatient(p);
      notify("success", "Patient registered.");
      setReg({ username: "", email: "", password: "Patient@123", first_name: "", last_name: "", phone: "", role: "patient" });
      await load();
    } catch (err: any) { notify("error", err?.message ?? "Registration failed."); }
    finally { setRegSaving(false); }
  }

  async function onAssignDoctorDirect(d: any) {
    if (!selectedPatient?.id) { notify("error", "Select a patient first."); return; }
    setSaving(true);
    setSelectedDoctor(d);
    try {
      const payload: any = {
        patient: selectedPatient.id,
        doctor: d.id,
        date: visit.date,
        reason: visit.reason || "Walk-in visit",
        payment_status: visit.payment_status,
      };
      // Only send payer details when the receptionist touched the payer fields or
      // a non-cash profile was auto-filled; otherwise the backend auto-applies
      // the patient's default insurance profile on the new visit account.
      if (payerTouched || payer.payer_type !== "cash") {
        payload.payer_type = payer.payer_type;
        if (payer.payer_type !== "cash") {
          if (payer.insurance_profile_id) payload.insurance_profile_id = Number(payer.insurance_profile_id);
          if (payer.insurance_auth_no.trim()) payload.insurance_auth_no = payer.insurance_auth_no.trim();
          payload.insurance_copay_percent = Number(payer.insurance_copay_percent || 0);
          if (payer.insurance_notes.trim()) payload.insurance_notes = payer.insurance_notes.trim();
        }
      }
      const res = await createWalkIn(payload);
      setReceipt((res.data as any) ?? null);
      notify("success", "Walk-in assigned.");
      setSelectedPatient(null);
      navigate("/reception/walk-in/doctor", { replace: true });
      await load();
    } catch (err: any) { notify("error", err?.message ?? "Could not assign walk-in."); }
    finally { setSaving(false); }
  }

  function printSlip(item: any) {
    const w = window.open("", "_blank", "width=420,height=520");
    if (!w) return;
    const patient = item.patient_name || (item.patient ? `${item.patient.first_name || ""} ${item.patient.last_name || ""}`.trim() : ((item.patient_first_name || item.patient_last_name) ? `${item.patient_first_name || ""} ${item.patient_last_name || ""}`.trim() : "Patient"));
    const doctor = item.doctor_name ? `Dr. ${item.doctor_name}` : (item.doctor?.user ? ((item.doctor.user.first_name || item.doctor.user.last_name) ? `Dr. ${item.doctor.user.first_name || ""} ${item.doctor.user.last_name || ""}`.trim() : `Dr. ${(item.doctor.user as any).username || (item.doctor as any).id || ""}`) : "Doctor");
    const startConsult = item.consultation_started_at || item.checked_in_at;
    const startLabel = startConsult ? new Date(startConsult).toLocaleString() : (item.appointment_date || (item as any).date || "-");
    w.document.write(`<html><body style="font-family:Arial;padding:24px"><h2>MediBook Walk-in Slip</h2><p><b>Queue number:</b> #${item.queue_number ?? "-"}</p><p><b>Patient ID:</b> ${item.patient?.id ?? item.patient ?? "-"}</p><p><b>Patient:</b> ${patient}</p><p><b>Doctor ID:</b> ${(item as any).doctor?.id ?? item.doctor ?? "-"}</p><p><b>Doctor:</b> ${doctor}</p><p><b>Start consultation:</b> ${startLabel}</p><p><b>Status:</b> ${item.status}</p><p><b>Payment:</b> ${item.payment_status ?? "-"}</p><hr/><p>Please wait for your turn.</p><script>window.print()</script></body></html>`);
    w.document.close();
  }

  const title = section === "quick-new" ? "Register Patient" : section === "quick" ? "Quick Patient" : section === "walk-in-doctor" ? "Assign Doctor" : section === "walk-in" ? "Walk-in Check-in" : section === "queue" ? "Reception Queue" : "Reception Dashboard";
  const subtitle = section === "quick-new" ? "Register a new patient for walk-in service." : section === "quick" ? "View all patients and check them in as walk-in when they arrive." : section === "walk-in-doctor" ? "Choose a doctor, assign the selected patient, and print receipt." : section === "walk-in" ? "Select a patient then assign a doctor for walk-in service." : section === "queue" ? "All assigned walk-in patients queue." : "Front desk overview for walk-in patients, queue, and assignments.";

  return <div className="admin-workspace">
    <div className="admin-page-header">
      <div>
        <p className="admin-eyebrow">Reception</p>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {section !== "dashboard" ? (
        <div className="admin-header-actions">
          <Link to="/reception/dashboard" className="treat-back-btn"><ArrowLeft size={16} /> Back to dashboard</Link>
        </div>
      ) : null}
    </div>

    {error && <ErrorState message={error} onRetry={() => void load()} />}
    {loading ? <Skeleton lines={6} /> : <>
      {section === "dashboard" && <div className="admin-metrics">
        <MetricCard label="Walk-ins today" value={stats.total} detail="All walk-in appointments" tone="admin-metric__icon--blue" icon={<ClipboardCheck size={19} />} pct={stats.total ? 100 : 0} />
        <MetricCard label="Waiting" value={stats.waiting} detail="Need attention" tone="admin-metric__icon--amber" icon={<Clock3 size={19} />} pct={stats.total ? Math.round((stats.waiting / stats.total) * 100) : 0} />
        <MetricCard label="Checked in" value={stats.checkedIn} detail="Ready for nurse/doctor" tone="admin-metric__icon--teal" icon={<CheckCircle2 size={19} />} pct={stats.total ? Math.round((stats.checkedIn / stats.total) * 100) : 0} />
        <MetricCard label="Doctors" value={doctors.length} detail="Available for assignment" tone="admin-metric__icon--violet" icon={<Stethoscope size={19} />} pct={doctors.length ? Math.min(100, doctors.length * 10) : 0} />
      </div>}

      {section === "dashboard" && <div className="admin-dashboard-grid">
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Queue status</h2><p>Today’s walk-in flow by status.</p></div><span className="admin-chart-caption"><Activity size={15} /> Live data</span></div>
          <div className="admin-bar-chart">
            {statusBars.entries.length ? statusBars.entries.map(([status, count]) => (
              <div className="admin-bar-row" key={status}><span>{status}</span><div><i style={{ width: `${Math.max((count / statusBars.max) * 100, count ? 8 : 0)}%` }} /></div><strong>{count}</strong></div>
            )) : <EmptyState title="No walk-in activity yet" description="Walk-in status chart will appear here." />}
          </div>
        </Card>
        <Card className="admin-chart-card admin-breakdown">
          <div className="admin-card-heading"><div><h2>Payment overview</h2><p>Walk-in payment status breakdown.</p></div><ClipboardCheck size={19} /></div>
          <div className="admin-donut" style={{ ["--donut" as any]: `${paymentBars.paidPct}%` }}><span>{paymentBars.paidPct}%<small>Paid</small></span></div>
          <div className="admin-legend">
            {paymentBars.entries.map(([k, v]) => <span key={k}><i className={`admin-dot ${k === "paid" ? "admin-dot--teal" : "admin-dot--amber"}`} /> {k} <b>{v}</b></span>)}
          </div>
        </Card>
      </div>}

      {section === "quick-new" && <div className="admin-dashboard-grid">
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Register new patient</h2><p>Register a new patient for walk-in service.</p></div></div>
          <form onSubmit={onRegister}>
            <div className="admin-form-grid">
              <TextField id="rfn" label="First name" value={reg.first_name} onChange={(e) => setReg({ ...reg, first_name: e.target.value })} />
              <TextField id="rln" label="Last name" value={reg.last_name} onChange={(e) => setReg({ ...reg, last_name: e.target.value })} />
              <TextField id="run" label="Username" value={reg.username} onChange={(e) => setReg({ ...reg, username: e.target.value })} />
              <TextField id="rem" label="Email" value={reg.email} onChange={(e) => setReg({ ...reg, email: e.target.value })} />
              <TextField id="rph" label="Phone" value={reg.phone} onChange={(e) => setReg({ ...reg, phone: e.target.value })} />
              <TextField id="rpw" label="Temp password" value={reg.password} onChange={(e) => setReg({ ...reg, password: e.target.value })} />
            </div>
            <div style={{ marginTop: 10 }}><button className="admin-primary-button" type="submit" disabled={regSaving}>{regSaving ? "Registering..." : "Register patient"}</button></div>
          </form>
        </Card>
      </div>}

      {(section === "walk-in" || section === "quick") && <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Walk-in registration</h2><p>Select a patient, then assign a doctor to create the visit and bill.</p></div>
          <Link to="/reception/quick/new" className="admin-primary-button" style={{ color: "#fff" }}><UserPlus size={16} /> New patient</Link></div>
        <form onSubmit={onSearch} style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
          <input value={q} onChange={e=>setQ(e.target.value)} placeholder="Search name, phone or username" style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10, flex: 1, minWidth: 0 }} />
          <button className="admin-outline-button" type="submit"><Search size={15} /> Search</button>
        </form>
        {patients.length === 0 ? <EmptyState title="No patients found" /> : <table className="admin-table">
          <thead><tr><th>Patient</th><th>Contact</th><th>Action</th></tr></thead>
          <tbody>{patients.map(p=><tr key={p.id}><td>{p.first_name} {p.last_name}</td><td>{p.phone || p.email || "-"}</td>
            <td><Link className="admin-primary-button" style={{ color: "#fff" }} to={`/reception/walk-in/doctor?patient=${p.id}&name=${encodeURIComponent([p.first_name,p.last_name].filter(Boolean).join(" "))}`}>Assign doctor</Link></td></tr>)}</tbody>
        </table>}
      </Card>}

      {section === "walk-in-doctor" && <div className="admin-dashboard-grid">
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Assign doctor</h2><p>Select a doctor and assign the checked-in patient as walk-in.</p></div><Stethoscope size={19} /></div>
          <p style={{ marginBottom: 10, fontSize: 13, opacity: .8 }}><b>Patient:</b> {selectedPatient ? `${selectedPatient.first_name || ""} ${selectedPatient.last_name || ""}`.trim() : "Not selected"}</p>
          {selectedPatient && (
            <div style={{ border: "1px solid #e5edf5", borderRadius: 10, padding: 12, marginBottom: 12, display: "grid", gap: 10, background: "#fbfdff" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <strong style={{ fontSize: 13 }}>Payer &amp; insurance</strong>
                <Link
                  to={`/reception/insurance-bills/new?patient=${selectedPatient.id}&name=${encodeURIComponent(`${selectedPatient.first_name || ""} ${selectedPatient.last_name || ""}`.trim() || selectedPatient.username || `Patient #${selectedPatient.id}`)}&returnTo=${encodeURIComponent(`/reception/walk-in/doctor?patient=${selectedPatient.id}&name=${encodeURIComponent(`${selectedPatient.first_name || ""} ${selectedPatient.last_name || ""}`.trim() || selectedPatient.username || "")}`)}`}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 10px", borderRadius: 8, background: "#09A99E", color: "#ffffff", fontSize: 12, fontWeight: 600, lineHeight: 1, whiteSpace: "nowrap", textDecoration: "none" }}
                >
                  <Shield size={14} aria-hidden="true" />
                  <span>Add insurance</span>
                </Link>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
                <label className="admin-field">
                  <span>Payer type</span>
                  <select
                    value={payer.payer_type}
                    onChange={(e) => {
                      const next = e.target.value;
                      setPayerTouched(true);
                      setPayer((f) => {
                        const existing = insProfiles.find((p) => String(p.id) === f.insurance_profile_id);
                        const fallback = existing || insProfiles.find((p) => p.is_active !== false && p.is_default) || insProfiles.find((p) => p.is_active !== false);
                        return {
                          ...f,
                          payer_type: next,
                          insurance_profile_id: next === "cash" ? f.insurance_profile_id : (f.insurance_profile_id || (fallback ? String(fallback.id) : "")),
                          insurance_auth_no: next === "cash" ? f.insurance_auth_no : (f.insurance_auth_no || fallback?.auth_no || ""),
                        };
                      });
                    }}
                  >
                    {PAYER_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>
                {payer.payer_type !== "cash" && (
                  <>
                    <label className="admin-field">
                      <span>Insurance profile (auto-fill)</span>
                      <select
                        value={payer.insurance_profile_id}
                        onChange={(e) => {
                          const pid = e.target.value;
                          const picked = insProfiles.find((p) => String(p.id) === pid);
                          setPayerTouched(true);
                          setPayer((f) => ({
                            ...f,
                            insurance_profile_id: pid,
                            insurance_auth_no: picked?.auth_no && !f.insurance_auth_no ? picked.auth_no : f.insurance_auth_no,
                          }));
                        }}
                      >
                        <option value="">Use patient's default / existing snapshot</option>
                        {insProfiles.map((p) => (
                          <option key={p.id} value={String(p.id)}>
                            {p.provider} · {p.member_no}{p.scheme ? ` · ${p.scheme}` : ""}{p.is_default ? " (default)" : ""}{p.is_active === false ? " (inactive)" : ""}
                          </option>
                        ))}
                      </select>
                      {insProfiles.length === 0 && (
                        <span style={{ fontSize: 12, color: "#64748b" }}>No saved insurance profiles for this patient. The visit will open with insurance payer as selected; details can be completed in billing.</span>
                      )}
                    </label>
                    <label className="admin-field">
                      <span>Authorization / pre-approval no.</span>
                      <input
                        type="text"
                        value={payer.insurance_auth_no}
                        onChange={(e) => { setPayerTouched(true); setPayer((f) => ({ ...f, insurance_auth_no: e.target.value })); }}
                        placeholder="Optional auth code"
                      />
                    </label>
                    <label className="admin-field">
                      <span>Copay % (patient share)</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={payer.insurance_copay_percent}
                        onChange={(e) => { setPayerTouched(true); setPayer((f) => ({ ...f, insurance_copay_percent: e.target.value })); }}
                      />
                    </label>
                    <label className="admin-field" style={{ gridColumn: "1 / -1" }}>
                      <span>Coverage note</span>
                      <input
                        type="text"
                        value={payer.insurance_notes}
                        onChange={(e) => { setPayerTouched(true); setPayer((f) => ({ ...f, insurance_notes: e.target.value })); }}
                        placeholder="Optional coverage note for this visit"
                      />
                    </label>
                  </>
                )}
              </div>
            </div>
          )}
          {!selectedPatient && <div style={{ display: "grid", gap: 8, marginBottom: 12 }}>
            <h3>Patients awaiting doctor assignment</h3>
            <form onSubmit={onSearch} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search patient..." style={{ padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10, flex: 1, minWidth: 0 }} />
              <button className="admin-outline-button" type="submit">Search</button>
            </form>
            {patients.length ? patients.map(p => <button key={p.id} type="button" className="admin-outline-button"
              onClick={() => navigate(`/reception/walk-in/doctor?patient=${p.id}`)}>
              {[p.first_name, p.last_name].filter(Boolean).join(" ") || p.username}
            </button>) : <p>No unassigned patients found.</p>}
          </div>}
          <div style={{ display: "grid", gap: 8 }}>
            {selectedPatient && doctors.map((d: any) => {
              const count = doctorCounts.get(d.id) || 0;
              return <div key={d.id} style={{ padding: 12, border: "1px solid #e5e7eb", borderRadius: 10, background: "#fff", display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                <div>
                  <b>{(() => { const fn=d.first_name || d.user?.first_name || ""; const ln=d.last_name || d.user?.last_name || ""; const full=`${fn} ${ln}`.trim(); return full ? `Dr. ${full}` : (d.user?.username || d.username ? `Dr. ${d.user?.username || d.username}` : `Doctor #${d.id}`); })()}</b>
                  <div style={{ fontSize: 12, opacity: .75 }}>{d.specialties?.[0]?.name || "General"}</div>
                  <div style={{ fontSize: 12, opacity: .75 }}>{count} patients today</div>
                </div>
                <button className="admin-primary-button" type="button" disabled={saving || !selectedPatient} onClick={() => { setVisit((v)=>({ ...v, doctor: String(d.id) })); setSelectedDoctor(d); void onAssignDoctorDirect(d); }}>{saving && selectedDoctor?.id===d.id ? "Assigning..." : "Assign"}</button>
              </div>;
            })}
            {!doctors.length && <EmptyState title="No doctors found" />}
          </div>
        </Card>

        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Walk-in appointment queue receipt</h2><p>Generated after assignment.</p></div><ClipboardCheck size={19} /></div>
          {!receipt ? <EmptyState title="No receipt yet" description="Assign a doctor to generate walk-in queue receipt." /> : <div style={{ padding: 14, border: "1px solid #bfdbfe", background: "#eff6ff", borderRadius: 10 }}>
            <p><b>Queue number:</b> {receipt.queue_number ?? "-"}</p>
            <p><b>Patient ID:</b> {receipt.patient?.id ?? selectedPatient?.id ?? "-"}</p>
            <p><b>Patient:</b> {receipt.patient ? `${receipt.patient.first_name} ${receipt.patient.last_name}` : selectedPatient?.first_name}</p>
            <p><b>Doctor ID:</b> {(receipt as any).doctor?.id ?? selectedDoctor?.id ?? "-"}</p>
            <p><b>Doctor:</b> {receipt.doctor?.user ? ((receipt.doctor.user.first_name || receipt.doctor.user.last_name) ? `Dr. ${receipt.doctor.user.first_name || ""} ${receipt.doctor.user.last_name || ""}`.trim() : `Dr. ${(receipt.doctor.user as any).username || (receipt as any).doctor?.id}`) : (selectedDoctor ? ((selectedDoctor.user?.first_name || selectedDoctor.user?.last_name) ? `Dr. ${selectedDoctor.user?.first_name || ""} ${selectedDoctor.user?.last_name || ""}`.trim() : `Dr. ${selectedDoctor.user?.username || selectedDoctor.id}`) : "-")}</p>
            <p><b>Start consultation:</b> {(receipt as any).consultation_started_at || (receipt as any).checked_in_at ? new Date((receipt as any).consultation_started_at || (receipt as any).checked_in_at).toLocaleString() : new Date().toLocaleString()}</p>
            <p><b>Status:</b> {receipt.status}</p>
            <p><b>Payment:</b> Record payment in visit billing.</p>
            <Link className="admin-outline-button" to="/billing/visits">Open visit billing</Link>
            <div style={{ marginTop: 10 }}><button className="admin-outline-button" type="button" onClick={() => printSlip(receipt)}><Printer size={14} /> Print queue receipt</button></div>
          </div>}
        </Card>
      </div>}

      {(section === "dashboard" || section === "queue") && <Card className="admin-table-card" style={{ marginTop: 16 }}>
        <div className="admin-card-heading">
          <div><h2>Appointment queue</h2><p>Walk-in patients and booked doctor appointments. Tap a row to view details and print receipt.</p></div>
          <div style={{display:"flex",gap:8,alignItems:"center"}}>
            <input value={queueSearch} onChange={(e) => setQueueSearch(e.target.value)} placeholder="Search patient..." style={{padding:"10px 12px",border:"1px solid #dbe3ef",borderRadius:10,width:"min(220px,100%)"}} />
          </div>
        </div>
        {(() => {
          const walkins = (queue || [])
            .filter((item: any) => !(item.consultation_started_at && !["done", "completed", "cancelled", "rejected", "expired", "no_show"].includes(String(item.status || "").toLowerCase())))
            .map((item: any) => {
            const patientName = item.patient_name || ((item.patient?.first_name || item.patient?.last_name) ? `${item.patient?.first_name || ""} ${item.patient?.last_name || ""}`.trim() : (item.patient_first_name || item.patient_last_name ? `${item.patient_first_name || ""} ${item.patient_last_name || ""}`.trim() : "Patient"));
            const doctorName = item.doctor_name ? `Dr. ${item.doctor_name}` : (item.doctor?.user ? ((item.doctor.user.first_name || item.doctor.user.last_name) ? `Dr. ${item.doctor.user.first_name || ""} ${item.doctor.user.last_name || ""}`.trim() : "-") : "-");
            const startConsult = item.consultation_started_at || item.checked_in_at;
            const startLabel = startConsult ? new Date(startConsult).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : (item.appointment_date || (item as any).date || "-");
            return { key: `walkin-${item.id}`, id: item.id, type: "walkin" as const, queue_number: item.queue_number ?? "-", patientName: patientName || "Patient", doctorName, startLabel, status: item.status, payment: item.payment_status || "-", consultation_started_at: item.consultation_started_at };
          });
          const appts = (appointments || [])
            .filter((a: any) => ["pending", "accepted", "confirmed", "checked_in", "completed", "in_progress", "done"].includes(String(a.status || "").toLowerCase()))
            .filter((a: any) => !(a.consultation_started_at && !["done", "completed", "cancelled", "rejected", "expired", "no_show"].includes(String(a.status || "").toLowerCase())))
            .map((a: any) => {
              const p = a.patient || a.patient_detail || {};
              const d = a.doctor || a.doctor_detail || {};
              const patientName = a.patient_name || `${p.first_name || ""} ${p.last_name || ""}`.trim() || p.username || "Patient";
              const doctorName = a.doctor_name ? `Dr. ${a.doctor_name}` : ((d.first_name || d.last_name) ? `Dr. ${d.first_name || ""} ${d.last_name || ""}`.trim() : (d.user ? `Dr. ${d.user.first_name || ""} ${d.user.last_name || ""}`.trim() : "-"));
              const startLabel = a.checked_in_at ? new Date(a.checked_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : (a.start_time || a.appointment_date || "-");
              return { key: `appt-${a.id}`, id: a.id, type: "appointment" as const, queue_number: a.queue_number ?? a.queue_position ?? "-", patientName, doctorName, startLabel, status: a.status, payment: a.payment_status || a.payment?.status || "-" };
            });
          const term = queueSearch.trim().toLowerCase();
          const rows = [...walkins, ...appts].filter((r) => !term || r.patientName.toLowerCase().includes(term));
          if (rows.length === 0) return <EmptyState title="No queue items found" description={term ? "Try a different patient name." : "Assigned walk-ins and booked appointments will appear here."} />;
          return (
            <div className="admin-table-wrap">
              <table className="admin-table doctor-prescription-list__table">
                <thead><tr><th>Queue</th><th>Patient</th><th>Doctor</th><th>Start consultation</th><th>Status</th><th>Payment</th><th>Type</th></tr></thead>
                <tbody>
                  {rows.map((item) => {
                    const to = `/reception/queue/${item.id}?type=${item.type}`;
                    return (
                      <tr key={item.key} className="doctor-prescription-list__row" role="link" tabIndex={0} onClick={() => navigate(to)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate(to); } }}>
                        <td><b>#{item.queue_number ?? "-"}</b></td>
                        <td>{item.patientName}</td>
                        <td>{item.doctorName}</td>
                        <td>{item.startLabel}</td>
                        <td><span className={`admin-status ${String(item.status) === "completed" || String(item.status) === "done" ? "admin-status--good" : "admin-status--pending"}`}>{item.status}</span></td>
                        <td>{item.payment}</td>
                        <td>{item.type === "walkin" ? "Walk-in" : "Online"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })()}
      </Card>}
    </>}
  </div>;
}

export function ReceptionQueueDetailScreen() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const type = params.get("type") || "walkin";
  const [item, setItem] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [visitAccountId, setVisitAccountId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (type === "appointment") {
        const [res, listRes] = await Promise.all([
          getAppointment(Number(id)),
          listAllAppointments({ page_size: 100 } as any).catch(() => null),
        ]);
        const base: any = res.data as any;
        const apptData: any = (listRes as any)?.data;
        const rows = (apptData?.results ?? apptData ?? []) as any[];
        const fromList = rows.find((a: any) => String(a.id) === String(id));
        setItem({ ...(fromList || {}), ...base, __type: "appointment" });
      } else {
        const res = await getWalkInQueue();
        const found = ((res.data ?? []) as any[]).find((x: any) => String(x.id) === String(id));
        if (!found) throw new Error("Queue item not found.");
        setItem({ ...found, __type: "walkin" });
      }
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load queue item.");
    } finally {
      setLoading(false);
    }
  }, [id, type]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!item) return;
    const apptId = Number(item.appointment_id || (item.__type === "appointment" ? item.id : 0));
    if (!Number.isFinite(apptId) || apptId <= 0) { setVisitAccountId(null); return; }
    void apiGet<any>("/visit-billing/", { appointment_id: apptId }).then((res) => {
      const rows = Array.isArray(res.data) ? res.data : (Array.isArray((res.data as any)?.data) ? (res.data as any).data : []);
      const found = rows[0];
      setVisitAccountId(found?.id ?? null);
    }).catch(() => setVisitAccountId(null));
  }, [item]);

  function fmtStart(value: any) {
    if (!value) return "-";
    const d = new Date(value);
    if (!Number.isNaN(d.getTime()) && String(value).includes("-")) return d.toLocaleString();
    return String(value);
  }

  function printReceipt() {
    if (!item) return;
    const patientName = item.patient_name || [item.patient?.first_name, item.patient?.last_name].filter(Boolean).join(" ") || item.patient?.username || "Patient";
    const doctorName = item.doctor_name ? "Dr. " + item.doctor_name : item.doctor?.user ? "Dr. " + [item.doctor.user.first_name, item.doctor.user.last_name].filter(Boolean).join(" ") : "-";
    const w = window.open("", "_blank", "width=420,height=600");
    if (!w) return;
    const heading = w.document.createElement("h2");
    heading.textContent = "MediBook Queue Receipt";
    w.document.body.appendChild(heading);
    const lines = [
      ["Type", item.__type === "walkin" ? "Walk-in" : "Online appointment"],
      ["Queue number", String(item.queue_number ?? item.queue_position ?? "-")],
      ["Patient", patientName], ["Doctor", doctorName],
      ["Start consultation", fmtStart(item.consultation_started_at || item.checked_in_at || item.start_time || item.appointment_date)],
      ["Status", item.status || "-"], ["Payment", item.payment_status || item.payment?.status || "-"]
    ];
    for (const [label, value] of lines) {
      const line = w.document.createElement("p");
      line.textContent = label + ": " + value;
      w.document.body.appendChild(line);
    }
    w.focus();
    w.print();
  }
  if (loading) return <div className="admin-workspace"><Skeleton lines={5} /></div>;
  if (error || !item) return <div className="admin-workspace"><ErrorState message={error || "Queue item not found."} onRetry={() => void load()} /></div>;

  const isWalkin = item.__type === "walkin";
  const patientName = item.patient_name || [item.patient?.first_name, item.patient?.last_name].filter(Boolean).join(" ") || item.patient?.username || "Patient";
  const patientPhone = item.patient?.phone || item.patient_phone || item.phone || "-";
  const patientEmail = item.patient?.email || item.patient_email || "-";
  const doctorName = item.doctor_name ? "Dr. " + item.doctor_name : item.doctor?.user ? "Dr. " + [item.doctor.user.first_name, item.doctor.user.last_name].filter(Boolean).join(" ") : "-";
  const queueNo = item.queue_number ?? item.queue_position ?? "-";
  const start = item.consultation_started_at || item.checked_in_at || item.start_time || item.appointment_date || "-";

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Reception queue</p>
          <h1>Queue details</h1>
          <p>Patient queue information and receipt.</p>
        </div>
        <div className="admin-header-actions">
          <Link className="treat-back-btn" to="/reception/queue"><ArrowLeft size={16} /> Back to queue</Link>
        </div>
      </div>

      <div className="admin-dashboard-grid">
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Patient information</h2><p>Queue and patient details.</p></div></div>
          <div className="medicine-detail-grid">
            {([
              ["Queue number", "#" + queueNo],
              ["Type", isWalkin ? "Walk-in" : "Online appointment"],
              ["Patient", patientName],
              ["Phone", patientPhone],
              ["Email", patientEmail],
              ["Doctor", doctorName],
              ["Status", String(item.status || "-")],
              ["Payment", String(item.payment_status || item.payment?.status || "-")],
              ["Start consultation", fmtStart(start)],
            ] as [string, string][]).map(([label, value]) => (
              <div key={label} className="medicine-detail-grid__item">
                <span className="medicine-detail-grid__label">{label}</span>
                <strong className="medicine-detail-grid__value">{value}</strong>
              </div>
            ))}
          </div>
        </Card>

        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Doctor appointment queue receipt</h2><p>Print receipt for this patient.</p></div><ClipboardCheck size={19} /></div>
          <div style={{ padding: 14, border: "1px solid #bfdbfe", background: "#eff6ff", borderRadius: 10 }}>
            <p><b>Queue number:</b> #{queueNo}</p>
            <p><b>Type:</b> {isWalkin ? "Walk-in" : "Online appointment"}</p>
            <p><b>Patient:</b> {patientName}</p>
            <p><b>Doctor:</b> {doctorName}</p>
            <p><b>Start consultation:</b> {fmtStart(start)}</p>
            <p><b>Status:</b> {item.status || "-"}</p>
            <p><b>Payment:</b> {item.payment_status || item.payment?.status || "-"}</p>
            {String(item.status || "").toLowerCase() === "done" && !item.admission_id && (
              <p style={{ marginTop: 8, color: "#1d4ed8" }}><b>Appointment completed:</b> confirm all bills, then open discharge summary.</p>
            )}
            <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button className="admin-primary-button" type="button" onClick={printReceipt} style={{ color: "#fff" }}><Printer size={14} /> Print queue receipt</button>
              {visitAccountId && <Link className="admin-outline-button" to={`/billing/visits/${visitAccountId}`}>Confirm bills</Link>}
              {visitAccountId && <Link className="admin-outline-button" to={`/reception/discharge/${visitAccountId}`}>Discharge summary</Link>}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
