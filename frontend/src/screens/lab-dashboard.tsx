import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  Activity,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FileText,
  FlaskConical,
  Printer,
  User as UserIcon,
} from "lucide-react";
import { listLabOrders, updateLabOrder, type LabOrder } from "../api/lab-orders";
import { Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { useToast } from "../state/app-context";
import { useRealtimeSync } from "../realtime/socket";
import { flagLabel, isVitalsPanelTest, resultLabel, statusLabel } from "../lib/lab-orders";

function flag(order: LabOrder) {
  const v = Number(order.result_value);
  if (!order.result_value || Number.isNaN(v)) return "unknown";
  if (order.reference_min != null && v < order.reference_min) return "low";
  if (order.reference_max != null && v > order.reference_max) return "high";
  if (order.reference_min != null || order.reference_max != null) return "normal";
  return "unknown";
}

function MetricCard({ label, value, icon, tone, detail }: { label: string; value: number | string; icon: ReactNode; tone: string; detail: string }) {
  return <Card className="admin-metric"><span className={`admin-metric__icon ${tone}`}>{icon}</span><span className="admin-metric__label">{label}</span><strong>{value}</strong><span className="admin-metric__detail">{detail}</span></Card>;
}

export function LabDashboardScreen({ section = "dashboard" }: { section?: "dashboard" | "orders" | "results" }) {
  const params = useParams();
  const [sp] = useSearchParams();
  const { notify } = useToast();
  const [rows, setRows] = useState<LabOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<LabOrder | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ status: "in_progress", result_value: "", result_notes: "" });

  const load = useCallback(async () => {
    setLoading(true);
    try { const res = await listLabOrders(); setRows((res.data ?? []) as any); setError(null); }
    catch (e: any) { setError(e?.message ?? "Failed to load lab orders."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const wanted = params.id ? Number(params.id) : (sp.get("order") ? Number(sp.get("order")) : null);
    if (wanted && rows.length) {
      const found = rows.find((r) => r.id === wanted);
      if (found) pick(found);
    }
  }, [rows, params.id, sp]);
  useRealtimeSync({ refresh: () => { void load(); }, events: ["platform.data.updated", "appointment.updated"] });

  const stats = useMemo(() => ({
    total: rows.length,
    pending: rows.filter((r) => r.status === "ordered" || r.status === "in_progress").length,
    resulted: rows.filter((r) => r.status === "resulted").length,
    cancelled: rows.filter((r) => r.status === "cancelled").length,
  }), [rows]);

  function pick(o: LabOrder) {
    setSelected(o);
    setForm({ status: o.status || "in_progress", result_value: o.result_value || "", result_notes: o.result_notes || "" });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    try {
      await updateLabOrder(selected.id, { status: form.status as any, result_value: form.result_value, result_notes: form.result_notes });
      notify("success", "Lab order updated.");
      await load();
    } catch (err: any) { notify("error", err?.message ?? "Update failed."); }
    finally { setSaving(false); }
  }

  function printReport(o: LabOrder) {
    const w = window.open("", "_blank", "width=600,height=700");
    if (!w) return;
    const patient = (o as any).patient_name || `Patient #${o.patient}`;
    w.document.write(`<html><body style="font-family:Arial;padding:24px"><h2>MediBook Lab Report</h2><p><b>Patient:</b> ${patient}</p><p><b>Test:</b> ${o.test_name}</p><p><b>Status:</b> ${o.status}</p><p><b>Result:</b> ${o.result_value || "-"} ${o.unit || ""}</p><p><b>Reference:</b> ${o.reference_min ?? "-"} - ${o.reference_max ?? "-"} ${o.unit || ""}</p><p><b>Flag:</b> ${flag(o)}</p><p><b>Notes:</b> ${o.result_notes || "-"}</p><p><b>Date:</b> ${new Date().toLocaleString()}</p><script>window.print()</script></body></html>`);
    w.document.close();
  }

  const title = section === "orders" ? "Lab Orders" : section === "results" ? "Lab Results" : "Lab Dashboard";
  const subtitle = section === "orders" ? "Review incoming lab test orders." : section === "results" ? "Enter, verify, and print lab results." : "Lab workflow overview for orders, samples, and results.";

  return <div className="admin-workspace">
    <div className="admin-page-header">
      <div>
        <p className="admin-eyebrow">Medical Laboratory (MLT)</p>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <div className="admin-header-actions">
        <Link to="/lab/orders" className="admin-outline-button"><FileText size={16} /> Orders</Link>
        <Link to="/lab/results" className="admin-primary-button"><FlaskConical size={16} /> Results</Link>
      </div>
    </div>

    {error && <ErrorState message={error} onRetry={() => void load()} />}
    {loading ? <Skeleton lines={6} /> : <>
      {section === "dashboard" && !params.id && <div className="admin-metrics">
        <MetricCard label="Total orders" value={stats.total} detail="All lab orders" tone="admin-metric__icon--blue" icon={<FileText size={19} />} />
        <MetricCard label="Pending" value={stats.pending} detail="Ordered / in progress" tone="admin-metric__icon--amber" icon={<Clock3 size={19} />} />
        <MetricCard label="Resulted" value={stats.resulted} detail="Results entered/verified" tone="admin-metric__icon--teal" icon={<CheckCircle2 size={19} />} />
        <MetricCard label="Cancelled" value={stats.cancelled} detail="Cancelled orders" tone="admin-metric__icon--violet" icon={<Activity size={19} />} />
      </div>}

      <div className={`admin-dashboard-grid${section === "orders" ? " admin-dashboard-grid--single" : ""}`}>
        {(section === "dashboard" || section === "orders") && <Card className="admin-chart-card">
          <div className="admin-card-heading">
            <div>
              <h2>{section === "orders" ? "Lab orders" : "Lab order queue"}</h2>
              <p>
                {section === "orders"
                  ? "Open an order to review what was ordered, enter its result, and confirm it."
                  : "Doctor-ordered tests waiting for lab action."}
              </p>
            </div>
            {section === "orders" ? (
              <span className="lab-count-badge">
                {rows.length} order{rows.length === 1 ? "" : "s"}
              </span>
            ) : (
              <FlaskConical size={19} />
            )}
          </div>
          {rows.length === 0 ? (
            <EmptyState title="No lab orders" description="Doctor-ordered lab tests will appear here." />
          ) : section === "orders" ? (
            <div className="lab-order-list">
              {rows.map((o) => {
                const isVitals = isVitalsPanelTest(o.test_name);
                const flagText = flagLabel(o);
                return (
                  <Link
                    key={o.id}
                    to={`/lab/orders/${o.id}`}
                    className="lab-order-card"
                    aria-label={`Open lab order #${o.id} for ${o.test_name}`}
                  >
                    <span className={`lab-order-card__icon${isVitals ? " lab-order-card__icon--vitals" : ""}`}>
                      {isVitals ? <Activity size={19} /> : <FlaskConical size={19} />}
                    </span>
                    <span className="lab-order-card__main">
                      <span className="lab-order-card__title">
                        <strong>{o.test_name}</strong>
                        <span className={`lab-status lab-status--${o.status}`}>{statusLabel(o.status)}</span>
                        {flagText ? (
                          <span className={`lab-flag lab-flag--${o.flag ?? "unknown"}`}>{flagText}</span>
                        ) : null}
                      </span>
                      <span className="lab-order-card__meta">
                        <span><UserIcon size={13} /> {o.patient_name || `Patient #${o.patient}`}</span>
                        <span>
                          <CalendarDays size={13} />{" "}
                          {o.result_due_date ? `Due ${o.result_due_date}` : "No due date"}
                        </span>
                        {o.ordered_by ? <span>Ordered by Dr. {o.ordered_by}</span> : null}
                        <span>Order #{o.id}</span>
                      </span>
                      <span className="lab-order-card__result">
                        {o.result_value ? (
                          <>Result: <b>{resultLabel(o)}</b></>
                        ) : (
                          "Result pending"
                        )}
                        {o.result_notes ? <span>· {o.result_notes}</span> : null}
                      </span>
                    </span>
                    <span className="lab-order-card__go">
                      View order <ChevronRight size={16} />
                    </span>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div style={{ display: "grid", gap: 8, maxHeight: 520, overflow: "auto" }}>
              {rows.map((o) => (
                <button key={o.id} type="button" onClick={() => pick(o)} style={{ textAlign: "left", padding: 12, border: selected?.id === o.id ? "2px solid #2563eb" : "1px solid #e5e7eb", borderRadius: 10, background: "#fff" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <b>{o.test_name}</b>
                    <span className={`admin-status ${o.status === "resulted" ? "admin-status--good" : "admin-status--pending"}`}>{o.status}</span>
                  </div>
                  <div style={{ fontSize: 12, opacity: .75, marginTop: 4 }}>Patient: {o.patient_name || o.patient} • Order #{o.id}</div>
                  <div style={{ fontSize: 12, opacity: .75 }}>Result: {o.result_value || "Pending"} {o.unit || ""}</div>
                </button>
              ))}
            </div>
          )}
        </Card>}

        {(section === "dashboard" || section === "results") && <Card className="admin-chart-card">
          <div className="admin-card-heading"><div><h2>Result entry / verification</h2><p>Update status, enter result, and print report.</p></div><FileText size={19} /></div>
          {!selected ? <p style={{ opacity: .75 }}>Select a lab order.</p> : (
            <form onSubmit={submit}>
              <p><b>{selected.test_name}</b> — {(selected as any).patient_name || `Patient #${selected.patient}`}</p>
              <p style={{ fontSize: 13, opacity: .75, marginBottom: 10 }}>Reference: {selected.reference_min ?? "-"} to {selected.reference_max ?? "-"} {selected.unit || ""}</p>
              <div className="admin-form-grid">
                <label className="admin-field"><span>Status</span>
                  <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                    <option value="ordered">Ordered</option>
                    <option value="in_progress">In progress / sample collected</option>
                    <option value="resulted">Resulted / verified</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </label>
                <TextField id="rv" label={`Result value (${selected.unit || "value"})`} value={form.result_value} onChange={(e) => setForm({ ...form, result_value: e.target.value })} />
                <TextField id="rn" label="Result notes" value={form.result_notes} onChange={(e) => setForm({ ...form, result_notes: e.target.value })} />
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                <button className="admin-primary-button" type="submit" disabled={saving}>{saving ? "Saving..." : "Save result"}</button>
                <button className="admin-outline-button" type="button" onClick={() => printReport(selected)}><Printer size={14} /> Print report</button>
              </div>
            </form>
          )}
        </Card>}
      </div>
    </>}
  </div>;
}
