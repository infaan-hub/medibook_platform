import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Search, UserPlus, ClipboardCheck, Printer } from "lucide-react";
import { createWalkIn, getWalkInQueue, registerWalkInPatient, searchReceptionPatients, type WalkInQueueItem } from "../api/reception";
import { listDoctors } from "../api/doctors";
import { Button, Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { useToast } from "../state/app-context";
import { useRealtimeSync } from "../realtime/socket";

export function ReceptionDashboardScreen({ section = "dashboard" }: { section?: "dashboard" | "walk-in" | "queue" }) {
  const { notify } = useToast();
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
  const [walkin, setWalkin] = useState({
    doctor_id: "",
    appointment_date: new Date().toISOString().slice(0, 10),
    start_time: "09:00",
    end_time: "09:30",
    reason: "",
    notes: "",
    payment_status: "unpaid",
    insurance: "",
  });

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try { const res = await getWalkInQueue(); setQueue((res.data ?? []) as any); setError(null); }
    catch (e: any) { setError(e?.message ?? "Failed to load queue."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void loadQueue(); }, [loadQueue]);
  useEffect(() => { listDoctors({ page_size: 100 }).then((r: any) => setDoctors(r.data?.results ?? [])).catch(() => {}); }, []);
  useRealtimeSync({ refresh: () => { void loadQueue(); }, events: ["appointment.created", "appointment.updated", "user.created"] });

  async function doSearch() {
    try { const res = await searchReceptionPatients(q); setPatients(res.data ?? []); }
    catch (e: any) { notify("error", e?.message ?? "Search failed"); }
  }

  async function registerPatient(e: FormEvent) {
    e.preventDefault();
    setRegSaving(true);
    try {
      const res = await registerWalkInPatient(reg);
      const p = res.data;
      setSelectedPatient(p);
      setPatients((cur) => [p, ...cur]);
      notify("success", "Patient registered.");
      setReg({ username: "", email: "", password: "Patient@123", first_name: "", last_name: "", phone: "", role: "patient" });
    } catch (err: any) { notify("error", err?.message ?? "Registration failed"); }
    finally { setRegSaving(false); }
  }

  async function submitWalkIn(e: FormEvent) {
    e.preventDefault();
    if (!selectedPatient) { notify("error", "Select or register a patient first."); return; }
    if (!walkin.doctor_id) { notify("error", "Select a doctor."); return; }
    setSaving(true);
    try {
      await createWalkIn({ patient_id: selectedPatient.id, ...walkin, doctor_id: Number(walkin.doctor_id) });
      notify("success", "Walk-in patient checked in.");
      setWalkin((c) => ({ ...c, reason: "", notes: "" }));
      await loadQueue();
    } catch (err: any) { notify("error", err?.message ?? "Could not create walk-in."); }
    finally { setSaving(false); }
  }

  function printSlip(item: WalkInQueueItem) {
    const name = item.patient ? `${item.patient.first_name} ${item.patient.last_name}` : "Patient";
    const doctor = item.doctor?.user ? `Dr. ${item.doctor.user.first_name} ${item.doctor.user.last_name}` : "Doctor";
    const w = window.open("", "_blank", "width=420,height=520");
    if (!w) return;
    w.document.write(`<html><body style="font-family:Arial;padding:20px"><h2>MediBook Walk-in Slip</h2><p><b>Queue #:</b> ${item.queue_number}</p><p><b>Patient:</b> ${name}</p><p><b>Doctor:</b> ${doctor}</p><p><b>Time:</b> ${item.start_time} - ${item.end_time}</p><p><b>Status:</b> ${item.status}</p><p><b>Date:</b> ${new Date().toLocaleDateString()}</p><hr/><p>Present this slip at the waiting area.</p><script>window.print()</script></body></html>`);
    w.document.close();
  }

  return <div className="page coordinator-doctors">
    <div className="page__header"><div><h1 className="page__title">Reception / Front Desk</h1><p className="page__subtitle">Walk-in registration, check-in, queue token, and doctor assignment.</p></div></div>

    {(section === "dashboard" || section === "walk-in") && <div style={{display:"grid", gap:16, gridTemplateColumns:"repeat(auto-fit,minmax(320px,1fr))"}}>
      <Card style={{padding:16}}>
        <h2>1) Find patient</h2>
        <div style={{display:"flex", gap:8, marginTop:8}}>
          <input value={q} onChange={(e)=>setQ(e.target.value)} placeholder="Search name, phone, email..." style={{flex:1}} />
          <Button type="button" onClick={()=>void doSearch()}><Search size={16}/> Search</Button>
        </div>
        <div style={{marginTop:10, maxHeight:180, overflow:"auto"}}>
          {patients.map((p)=>(
            <button key={p.id} type="button" onClick={()=>setSelectedPatient(p)} style={{display:"block", width:"100%", textAlign:"left", padding:8, marginBottom:6, border:selectedPatient?.id===p.id?"2px solid #2563eb":"1px solid #ddd", borderRadius:8, background:"#fff"}}>
              <b>{p.first_name} {p.last_name}</b> <span style={{opacity:.7}}>({p.username})</span>
              <div style={{fontSize:12,opacity:.7}}>{p.phone || p.email}</div>
            </button>
          ))}
        </div>
        {selectedPatient && <p style={{marginTop:8}}><b>Selected:</b> {selectedPatient.first_name} {selectedPatient.last_name} ({selectedPatient.phone || selectedPatient.email})</p>}
      </Card>

      <Card style={{padding:16}}>
        <h2>2) Quick register walk-in patient</h2>
        <form onSubmit={registerPatient}>
          <div className="admin-form-grid">
            <TextField id="rfn" label="First name" value={reg.first_name} onChange={(e)=>setReg({...reg, first_name:e.target.value})} required />
            <TextField id="rln" label="Last name" value={reg.last_name} onChange={(e)=>setReg({...reg, last_name:e.target.value})} required />
            <TextField id="run" label="Username" value={reg.username} onChange={(e)=>setReg({...reg, username:e.target.value})} required />
            <TextField id="rem" label="Email" type="email" value={reg.email} onChange={(e)=>setReg({...reg, email:e.target.value})} required />
            <TextField id="rph" label="Phone/ID contact" value={reg.phone} onChange={(e)=>setReg({...reg, phone:e.target.value})} />
            <TextField id="rpw" label="Temp password" value={reg.password} onChange={(e)=>setReg({...reg, password:e.target.value})} required />
          </div>
          <div style={{marginTop:10}}><Button type="submit" disabled={regSaving}><UserPlus size={16}/> {regSaving?"Registering...":"Register patient"}</Button></div>
        </form>
      </Card>
    </div>}

    {(section === "dashboard" || section === "walk-in") && <Card style={{padding:16, marginTop:16}}>
      <h2>3) Walk-in check-in / assign doctor</h2>
      <form onSubmit={submitWalkIn}>
        <div className="admin-form-grid">
          <label className="admin-field"><span>Doctor</span>
            <select value={walkin.doctor_id} onChange={(e)=>setWalkin({...walkin, doctor_id:e.target.value})} required>
              <option value="">Select doctor</option>
              {doctors.map((d:any)=> <option key={d.id} value={d.id}>Dr. {d.user?.first_name} {d.user?.last_name}</option>)}
            </select>
          </label>
          <TextField id="wdate" label="Date" type="date" value={walkin.appointment_date} onChange={(e)=>setWalkin({...walkin, appointment_date:e.target.value})} required />
          <TextField id="wstart" label="Start time" type="time" value={walkin.start_time} onChange={(e)=>setWalkin({...walkin, start_time:e.target.value})} required />
          <TextField id="wend" label="End time" type="time" value={walkin.end_time} onChange={(e)=>setWalkin({...walkin, end_time:e.target.value})} required />
          <TextField id="wreason" label="Visit reason / triage note" value={walkin.reason} onChange={(e)=>setWalkin({...walkin, reason:e.target.value})} />
          <label className="admin-field"><span>Payment status</span>
            <select value={walkin.payment_status} onChange={(e)=>setWalkin({...walkin, payment_status:e.target.value})}>
              <option value="unpaid">Unpaid</option>
              <option value="paid">Paid</option>
              <option value="insurance">Insurance</option>
              <option value="pending">Pending</option>
            </select>
          </label>
          <TextField id="wins" label="Insurance/ID note" value={walkin.insurance} onChange={(e)=>setWalkin({...walkin, insurance:e.target.value})} />
          <TextField id="wnotes" label="Notes" value={walkin.notes} onChange={(e)=>setWalkin({...walkin, notes:e.target.value})} />
        </div>
        <div style={{marginTop:12}}><Button type="submit" disabled={saving}><ClipboardCheck size={16}/> {saving?"Checking in...":"Check in walk-in patient"}</Button></div>
      </form>
    </Card>}

    {(section === "dashboard" || section === "queue") && <Card style={{padding:16, marginTop:16}}>
      <h2>Today's walk-in queue</h2>
      {error && <ErrorState message={error} onRetry={()=>void loadQueue()} />}
      {loading ? <Skeleton lines={4} /> : queue.length===0 ? <EmptyState title="No walk-ins today" description="Checked-in walk-in patients will appear here." /> : (
        <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Token</th><th>Patient</th><th>Doctor</th><th>Time</th><th>Status</th><th></th></tr></thead><tbody>
          {queue.map((item)=> (
            <tr key={item.id}>
              <td><b>#{item.queue_number}</b></td>
              <td>{item.patient ? `${item.patient.first_name} ${item.patient.last_name}` : item.patient_name || "Patient"}</td>
              <td>{item.doctor?.user ? `Dr. ${item.doctor.user.first_name} ${item.doctor.user.last_name}` : item.doctor_name || "-"}</td>
              <td>{item.start_time} - {item.end_time}</td>
              <td>{item.status}</td>
              <td><Button type="button" variant="secondary" onClick={()=>printSlip(item)}><Printer size={14}/> Slip</Button></td>
            </tr>
          ))}
        </tbody></table></div>
      )}
    </Card>}
  </div>;
}
