import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Activity, CheckCircle2, ClipboardCheck, Clock3, Printer, Search, Stethoscope, UserPlus, Users } from "lucide-react";
import { createWalkIn, getWalkInQueue, registerWalkInPatient, searchReceptionPatients, type WalkInQueueItem } from "../api/reception";
import { listDoctors } from "../api/doctors";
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

const QUICK_CHECKIN_KEY = "mb.reception.quickCheckins";
function readQuickCheckins(): any[] { try { return JSON.parse(localStorage.getItem(QUICK_CHECKIN_KEY) || "[]"); } catch { return []; } }
function saveQuickCheckins(items: any[]) { localStorage.setItem(QUICK_CHECKIN_KEY, JSON.stringify(items)); }

export function ReceptionDashboardScreen({ section = "dashboard" }: { section?: "dashboard" | "walk-in" | "walk-in-doctor" | "queue" | "quick" | "quick-new" }) {
  const { notify } = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [queue, setQueue] = useState<WalkInQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [patients, setPatients] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null);
  const [selectedDoctor, setSelectedDoctor] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const [regSaving, setRegSaving] = useState(false);
  const [receipt, setReceipt] = useState<WalkInQueueItem | null>(null);
  const [quickCheckins, setQuickCheckins] = useState<any[]>(() => readQuickCheckins());

  const [reg, setReg] = useState({ username: "", email: "", password: "Patient@123", first_name: "", last_name: "", phone: "", role: "patient" });
  const [visit, setVisit] = useState({ doctor: "", date: new Date().toISOString().slice(0,10), start_time: "09:00", end_time: "09:15", reason: "Walk-in visit", payment_status: "unpaid", insurance_provider: "", insurance_number: "" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [qRes, dRes, pRes] = await Promise.all([getWalkInQueue(), listDoctors({ page_size: 100 }), searchReceptionPatients("")]);
      setQueue((qRes.data ?? []) as any);
      setDoctors(((dRes.data as any)?.results ?? (dRes.data as any) ?? []) as any[]);
      setPatients((pRes.data ?? []) as any[]);
      setError(null);
    } catch (e: any) { setError(e?.message ?? "Failed to load reception data."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const pid = params.get("patient");
    const name = params.get("name");
    if (pid && !selectedPatient) setSelectedPatient({ id: Number(pid), first_name: name || "Selected", last_name: "", username: "" });
    const reason = params.get("reason");
    const payment_status = params.get("payment_status");
    const insurance_provider = params.get("insurance_provider");
    const insurance_number = params.get("insurance_number");
    if (reason || payment_status || insurance_provider || insurance_number) {
      setVisit((v) => ({
        ...v,
        reason: reason ?? v.reason,
        payment_status: payment_status ?? v.payment_status,
        insurance_provider: insurance_provider ?? v.insurance_provider,
        insurance_number: insurance_number ?? v.insurance_number,
      }));
    }
  }, [params]);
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
    const counts: Record<string, number> = { unpaid: 0, paid: 0, insurance: 0, waived: 0 };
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
    try { const res = await searchReceptionPatients(q); setPatients((res.data ?? []) as any[]); }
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
      const res = await createWalkIn({ patient: selectedPatient.id, doctor: d.id, date: visit.date, reason: visit.reason || "Walk-in visit", payment_status: visit.payment_status || "unpaid", insurance_provider: visit.insurance_provider || "", insurance_number: visit.insurance_number || "" } as any);
      setReceipt((res.data as any) ?? null);
      const next = readQuickCheckins().filter((x:any) => x.id !== selectedPatient.id);
      saveQuickCheckins(next); setQuickCheckins(next);
      notify("success", "Walk-in assigned.");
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
            {paymentBars.entries.map(([k, v]) => <span key={k}><i className={`admin-dot ${k === "paid" ? "admin-dot--teal" : k === "insurance" ? "admin-dot--violet" : "admin-dot--amber"}`} /> {k} <b>{v}</b></span>)}
          </div>
        </Card>
      </div>}

      {section === "quick" && <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>All patients</h2><p>Search patients and check them in as walk-in when they arrive.</p></div><Link to="/reception/quick/new" className="admin-primary-button"><UserPlus size={16} /> New patient</Link></div>
        <form onSubmit={onSearch} style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <input style={{ flex: 1, padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, username..." />
          <button className="admin-outline-button" type="submit"><Search size={15} /> Search</button>
        </form>
        {patients.length === 0 ? <EmptyState title="No patients found" description="Register a new patient using Quick Patient button." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Patient</th><th>Contact</th><th>Username</th><th /></tr></thead><tbody>
            {patients.map((p) => {
              const checked = quickCheckins.some((x:any) => x.id === p.id);
              return (
              <tr key={p.id}>
                <td><b>{p.first_name} {p.last_name}</b></td>
                <td>{p.phone || p.email || "-"}</td>
                <td>{p.username}</td>
                <td>{checked ? <span className="admin-status admin-status--good">Checked-in</span> : <button className="admin-primary-button" type="button" onClick={() => setSelectedPatient(p)}>Check in as walk-in</button>}</td>
              </tr>
            ); })}
          </tbody></table></div>
        )}
        {selectedPatient && !quickCheckins.some((x:any)=>x.id===selectedPatient.id) && <div style={{ marginTop: 14, padding: 14, border: "1px solid #bfdbfe", background: "#eff6ff", borderRadius: 10 }}>
          <h3 style={{ marginTop: 0 }}>Walk-in check-in: {selectedPatient.first_name} {selectedPatient.last_name}</h3>
          <div className="admin-form-grid">
            <TextField id="qreason" label="Reason" value={visit.reason} onChange={(e) => setVisit({ ...visit, reason: e.target.value })} />
            <label className="admin-field"><span>Payment</span>
              <select value={visit.payment_status} onChange={(e) => setVisit({ ...visit, payment_status: e.target.value })}>
                <option value="unpaid">Unpaid</option><option value="paid">Paid</option><option value="insurance">Insurance</option><option value="waived">Waived</option>
              </select>
            </label>
            <TextField id="qins" label="Insurance provider (optional)" value={visit.insurance_provider} onChange={(e) => setVisit({ ...visit, insurance_provider: e.target.value })} />
            <TextField id="qinsn" label="Insurance/member no. (optional)" value={visit.insurance_number} onChange={(e) => setVisit({ ...visit, insurance_number: e.target.value })} />
          </div>
          <div style={{ marginTop: 10 }}>
            <button className="admin-primary-button" type="button" onClick={() => {
              const item = { id: selectedPatient.id, first_name: selectedPatient.first_name, last_name: selectedPatient.last_name, phone: selectedPatient.phone, email: selectedPatient.email, username: selectedPatient.username, reason: visit.reason || "Walk-in visit", payment_status: visit.payment_status || "unpaid", insurance_provider: visit.insurance_provider || "", insurance_number: visit.insurance_number || "", checked_in_at: new Date().toISOString() };
              const next = [item, ...readQuickCheckins().filter((x:any)=>x.id !== item.id)];
              saveQuickCheckins(next); setQuickCheckins(next);
              notify("success", "Patient checked in. Assign a doctor.");
              navigate(`/reception/walk-in/doctor?patient=${selectedPatient.id}&name=${encodeURIComponent((selectedPatient.first_name || "") + " " + (selectedPatient.last_name || ""))}&reason=${encodeURIComponent(item.reason)}&payment_status=${encodeURIComponent(item.payment_status)}&insurance_provider=${encodeURIComponent(item.insurance_provider)}&insurance_number=${encodeURIComponent(item.insurance_number)}`);
            }}>Confirm check-in</button>
          </div>
        </div>}
      </Card>}

      {section === "quick-new" && <div className="admin-dashboard-grid">
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Find or register patient</h2><p>Search existing patient or register a new one.</p></div><Search size={19} /></div>
          <form onSubmit={onSearch} style={{ display: "flex", gap: 8, marginBottom: 12 }}>
            <input style={{ flex: 1, padding: "10px 12px", border: "1px solid #dbe3ef", borderRadius: 10 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone, username..." />
            <button className="admin-outline-button" type="submit"><Search size={15} /> Search</button>
          </form>
          <div style={{ display: "grid", gap: 8, marginBottom: 14 }}>
            {patients.map((p) => (
              <button key={p.id} type="button" onClick={() => setSelectedPatient(p)} style={{ textAlign: "left", padding: 10, border: selectedPatient?.id === p.id ? "2px solid #2563eb" : "1px solid #e5e7eb", borderRadius: 10, background: "#fff" }}>
                <b>{p.first_name} {p.last_name}</b> <span style={{ opacity: .7 }}>({p.username})</span>
                <div style={{ fontSize: 12, opacity: .75 }}>{p.phone || p.email || "No contact"}</div>
              </button>
            ))}
          </div>
          {selectedPatient && <div style={{ padding: 12, border: "1px solid #bfdbfe", background: "#eff6ff", borderRadius: 10, marginBottom: 12 }}>
            <b>Selected:</b> {selectedPatient.first_name} {selectedPatient.last_name} (#{selectedPatient.id})
            <div style={{ marginTop: 8 }}><Link className="admin-primary-button" to={`/reception/walk-in/doctor?patient=${selectedPatient.id}&name=${encodeURIComponent((selectedPatient.first_name || "") + " " + (selectedPatient.last_name || ""))}`}>Check in as walk-in</Link></div>
          </div>}
          <div style={{ borderTop: "1px solid #eef2f7", paddingTop: 12 }}>
            <h3 style={{ marginBottom: 8 }}>Register new patient</h3>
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
          </div>
        </Card>
      </div>}

      {section === "walk-in" && <Card className="admin-table-card">
        <div className="admin-card-heading"><div><h2>Checked-in patients (from Quick)</h2><p>Patients checked in on Quick page. Assign a doctor to complete walk-in.</p></div><Link to="/reception/quick" className="admin-outline-button"><UserPlus size={16} /> Go to Quick</Link></div>
        {quickCheckins.length === 0 ? <EmptyState title="No checked-in patients" description="Check in patients from /reception/quick first." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Patient</th><th>Contact</th><th>Reason</th><th>Payment</th><th /></tr></thead><tbody>
            {quickCheckins.map((p: any) => (
              <tr key={p.id}>
                <td><b>{p.first_name} {p.last_name}</b></td>
                <td>{p.phone || p.email || "-"}</td>
                <td>{p.reason || "-"}</td>
                <td>{p.payment_status || "unpaid"}</td>
                <td><Link className="admin-primary-button" to={`/reception/walk-in/doctor?patient=${p.id}&name=${encodeURIComponent((p.first_name || "") + " " + (p.last_name || ""))}&reason=${encodeURIComponent(p.reason || "")}&payment_status=${encodeURIComponent(p.payment_status || "unpaid")}&insurance_provider=${encodeURIComponent(p.insurance_provider || "")}&insurance_number=${encodeURIComponent(p.insurance_number || "")}`}>Assign a doctor</Link></td>
              </tr>
            ))}
          </tbody></table></div>
        )}
      </Card>}

      {section === "walk-in-doctor" && <div className="admin-dashboard-grid">
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Assign doctor</h2><p>Select a doctor and assign the checked-in patient as walk-in.</p></div><Stethoscope size={19} /></div>
          <p style={{ marginBottom: 10, fontSize: 13, opacity: .8 }}><b>Patient:</b> {selectedPatient ? `${selectedPatient.first_name || ""} ${selectedPatient.last_name || ""}`.trim() : "Not selected"}</p>
          {!selectedPatient && <div style={{ marginBottom: 12 }}><Link className="admin-outline-button" to="/reception/walk-in">Select patient first</Link></div>}
          <div style={{ display: "grid", gap: 8 }}>
            {doctors.map((d: any) => {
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
            <p><b>Payment:</b> {(receipt as any).payment_status ?? visit.payment_status}</p>
            <div style={{ marginTop: 10 }}><button className="admin-outline-button" type="button" onClick={() => printSlip(receipt)}><Printer size={14} /> Print queue receipt</button></div>
          </div>}
        </Card>
      </div>}

      {(section === "dashboard" || section === "queue") && <Card className="admin-table-card" style={{ marginTop: 16 }}>
        <div className="admin-card-heading"><div><h2>Walk-in appointment queue</h2><p>All assigned walk-in patients.</p></div><Activity size={19} /></div>
        {queue.length === 0 ? <EmptyState title="No walk-ins yet" description="Assigned walk-ins will appear here." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Queue</th><th>Patient</th><th>Doctor</th><th>Start consultation</th><th>Status</th><th>Payment</th><th /></tr></thead><tbody>
            {queue.map((item: any) => {
              const patientName = item.patient_name || ((item.patient?.first_name || item.patient?.last_name) ? `${item.patient?.first_name || ""} ${item.patient?.last_name || ""}`.trim() : (item.patient_first_name || item.patient_last_name ? `${item.patient_first_name || ""} ${item.patient_last_name || ""}`.trim() : "Patient"));
              const doctorName = item.doctor_name ? `Dr. ${item.doctor_name}` : (item.doctor?.user ? ((item.doctor.user.first_name || item.doctor.user.last_name) ? `Dr. ${item.doctor.user.first_name || ""} ${item.doctor.user.last_name || ""}`.trim() : "-") : "-");
              const startConsult = item.consultation_started_at || item.checked_in_at;
              const startLabel = startConsult ? new Date(startConsult).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : (item.appointment_date || (item as any).date || "-");
              return <tr key={item.id}>
              <td><b>#{item.queue_number ?? "-"}</b></td>
              <td>{patientName || "Patient"}</td>
              <td>{doctorName}</td>
              <td>{startLabel}</td>
              <td><span className={`admin-status ${item.status === "completed" ? "admin-status--good" : "admin-status--pending"}`}>{item.status}</span></td>
              <td>{item.payment_status || "-"}</td>
              <td><button className="admin-table-action" onClick={() => printSlip(item)}><Printer size={14} /> Slip</button></td>
            </tr>; })}
          </tbody></table></div>
        )}
      </Card>}
    </>}
  </div>;
}
