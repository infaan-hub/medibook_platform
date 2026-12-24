import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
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

export function ReceptionDashboardScreen({ section = "dashboard" }: { section?: "dashboard" | "walk-in" | "queue" | "quick" | "quick-new" }) {
  const { notify } = useToast();
  const [params] = useSearchParams();
  const [queue, setQueue] = useState<WalkInQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [patients, setPatients] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const [regSaving, setRegSaving] = useState(false);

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
    } catch (err: any) { notify("error", err?.message ?? "Registration failed."); }
    finally { setRegSaving(false); }
  }

  async function onCheckIn(e: FormEvent) {
    e.preventDefault();
    if (!selectedPatient?.id) { notify("error", "Select or register a patient first."); return; }
    if (!visit.doctor) { notify("error", "Select a doctor."); return; }
    setSaving(true);
    try {
      await createWalkIn({ patient: selectedPatient.id, doctor: Number(visit.doctor), date: visit.date, start_time: visit.start_time, end_time: visit.end_time, reason: visit.reason, payment_status: visit.payment_status, insurance_provider: visit.insurance_provider, insurance_number: visit.insurance_number });
      notify("success", "Walk-in checked in.");
      await load();
    } catch (err: any) { notify("error", err?.message ?? "Could not create walk-in."); }
    finally { setSaving(false); }
  }

  function printSlip(item: WalkInQueueItem) {
    const w = window.open("", "_blank", "width=420,height=520");
    if (!w) return;
    const patient = item.patient ? `${item.patient.first_name} ${item.patient.last_name}` : "Patient";
    const doctor = item.doctor?.user ? `Dr. ${item.doctor.user.first_name} ${item.doctor.user.last_name}` : "Doctor";
    w.document.write(`<html><body style="font-family:Arial;padding:24px"><h2>MediBook Walk-in Slip</h2><p><b>Queue:</b> #${item.queue_number ?? "-"}</p><p><b>Patient:</b> ${patient}</p><p><b>Doctor:</b> ${doctor}</p><p><b>Date:</b> ${(item as any).date ?? ""}</p><p><b>Time:</b> ${item.start_time} - ${item.end_time}</p><p><b>Status:</b> ${item.status}</p><p><b>Payment:</b> ${(item as any).payment_status ?? "-"}</p><hr/><p>Please wait for your turn.</p><script>window.print()</script></body></html>`);
    w.document.close();
  }

  const title = section === "quick-new" ? "Register Patient" : section === "quick" ? "Quick Patient" : section === "walk-in" ? "Walk-in Check-in" : section === "queue" ? "Reception Queue" : "Reception Dashboard";
  const subtitle = section === "quick-new" ? "Register a new patient for walk-in service." : section === "quick" ? "View all patients and check them in as walk-in when they arrive." : section === "walk-in" ? "Assign doctor, time, and payment for the selected walk-in patient." : section === "queue" ? "Monitor today's walk-in queue and print slips." : "Front desk overview for walk-in patients, queue, and assignments.";

  return <div className="admin-workspace">
    <div className="admin-page-header">
      <div>
        <p className="admin-eyebrow">Reception</p>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <div className="admin-header-actions">
        <Link to="/reception/quick/new" className="admin-primary-button"><UserPlus size={16} /> Quick Patient</Link>
        <Link to="/reception/queue" className="admin-outline-button"><Clock3 size={16} /> Queue</Link>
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
            {patients.map((p) => (
              <tr key={p.id}>
                <td><b>{p.first_name} {p.last_name}</b></td>
                <td>{p.phone || p.email || "-"}</td>
                <td>{p.username}</td>
                <td><Link className="admin-primary-button" to={`/reception/walk-in?patient=${p.id}&name=${encodeURIComponent((p.first_name || "") + " " + (p.last_name || ""))}`}>Check in as walk-in</Link></td>
              </tr>
            ))}
          </tbody></table></div>
        )}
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
            <div style={{ marginTop: 8 }}><Link className="admin-primary-button" to={`/reception/walk-in?patient=${selectedPatient.id}&name=${encodeURIComponent((selectedPatient.first_name || "") + " " + (selectedPatient.last_name || ""))}`}>Check in as walk-in</Link></div>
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

      {section === "walk-in" && <div className="admin-dashboard-grid">
        <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Walk-in check-in</h2><p>Assign doctor, time, and payment status for the selected patient.</p></div><ClipboardCheck size={19} /></div>
          <p style={{ marginBottom: 10, fontSize: 13, opacity: .8 }}>Selected patient: <b>{selectedPatient ? `${selectedPatient.first_name} ${selectedPatient.last_name} (#${selectedPatient.id})` : "None selected"}</b></p>
          {!selectedPatient && <div style={{ marginBottom: 12 }}><Link className="admin-outline-button" to="/reception/quick"><Search size={15} /> Find / register patient first</Link></div>}
          <form onSubmit={onCheckIn}>
            <div className="admin-form-grid">
              <label className="admin-field"><span>Doctor</span>
                <select value={visit.doctor} onChange={(e) => setVisit({ ...visit, doctor: e.target.value })}>
                  <option value="">Select doctor</option>
                  {doctors.map((d: any) => <option key={d.id} value={d.id}>Dr. {d.user?.first_name} {d.user?.last_name}</option>)}
                </select>
              </label>
              <TextField id="vdate" label="Date" type="date" value={visit.date} onChange={(e) => setVisit({ ...visit, date: e.target.value })} />
              <TextField id="vst" label="Start time" type="time" value={visit.start_time} onChange={(e) => setVisit({ ...visit, start_time: e.target.value })} />
              <TextField id="vet" label="End time" type="time" value={visit.end_time} onChange={(e) => setVisit({ ...visit, end_time: e.target.value })} />
              <TextField id="vreason" label="Reason" value={visit.reason} onChange={(e) => setVisit({ ...visit, reason: e.target.value })} />
              <label className="admin-field"><span>Payment</span>
                <select value={visit.payment_status} onChange={(e) => setVisit({ ...visit, payment_status: e.target.value })}>
                  <option value="unpaid">Unpaid</option><option value="paid">Paid</option><option value="insurance">Insurance</option><option value="waived">Waived</option>
                </select>
              </label>
              <TextField id="ins" label="Insurance provider" value={visit.insurance_provider} onChange={(e) => setVisit({ ...visit, insurance_provider: e.target.value })} />
              <TextField id="insn" label="Insurance/member no." value={visit.insurance_number} onChange={(e) => setVisit({ ...visit, insurance_number: e.target.value })} />
            </div>
            <div style={{ marginTop: 12 }}><button className="admin-primary-button" type="submit" disabled={saving || !selectedPatient}>{saving ? "Checking in..." : "Check in walk-in"}</button></div>
          </form>
        </Card>
      </div>}

      {(section === "dashboard" || section === "queue") && <Card className="admin-table-card" style={{ marginTop: 16 }}>
        <div className="admin-card-heading"><div><h2>Today's walk-in queue</h2><p>Track checked-in walk-ins and print visit slips.</p></div><Activity size={19} /></div>
        {queue.length === 0 ? <EmptyState title="No walk-ins yet" description="New walk-ins will appear here." /> : (
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Queue</th><th>Patient</th><th>Doctor</th><th>Time</th><th>Status</th><th>Payment</th><th /></tr></thead><tbody>
            {queue.map((item) => <tr key={item.id}>
              <td><b>#{item.queue_number ?? "-"}</b></td>
              <td>{item.patient ? `${item.patient.first_name} ${item.patient.last_name}` : "Patient"}</td>
              <td>{item.doctor?.user ? `Dr. ${item.doctor.user.first_name} ${item.doctor.user.last_name}` : "-"}</td>
              <td>{item.start_time} - {item.end_time}</td>
              <td><span className={`admin-status ${item.status === "completed" ? "admin-status--good" : "admin-status--pending"}`}>{item.status}</span></td>
              <td>{(item as any).payment_status ?? "-"}</td>
              <td><button className="admin-table-action" onClick={() => printSlip(item)}><Printer size={14} /> Slip</button></td>
            </tr>)}
          </tbody></table></div>
        )}
      </Card>}
    </>}
  </div>;
}
