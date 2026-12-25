import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock3,
  FileText,
  FlaskConical,
  Hourglass,
  Lock,
  Pencil,
  Printer,
  User as UserIcon,
  XCircle,
} from "lucide-react";
import { listLabOrders, updateLabOrder, type LabOrder } from "../api/lab-orders";
import { Card, EmptyState, ErrorState, Skeleton, TextField } from "../components/ui";
import { useToast } from "../state/app-context";
import { useRealtimeSync } from "../realtime/socket";
import {
  flagLabel,
  isResultEditableToday,
  isVitalsPanelTest,
  referenceLabel,
  resultLabel,
  statusLabel,
} from "../lib/lab-orders";

function flag(order: LabOrder) {
  const v = Number(order.result_value);
  if (!order.result_value || Number.isNaN(v)) return "unknown";
  if (order.reference_min != null && v < order.reference_min) return "low";
  if (order.reference_max != null && v > order.reference_max) return "high";
  if (order.reference_min != null || order.reference_max != null) return "normal";
  return "unknown";
}

/* ---- Dashboard chart helpers (/lab/dashboard only) ---- */

const LAB_STATUS_META = {
  pending: {
    label: "Pending",
    color: "#f3a629",
    gradient: "linear-gradient(90deg, #f3a629, #ffc55c)",
  },
  resulted: {
    label: "Resulted",
    color: "#0a9f94",
    gradient: "linear-gradient(90deg, #0a9f94, #45c8bd)",
  },
  cancelled: {
    label: "Cancelled",
    color: "#e05d5d",
    gradient: "linear-gradient(90deg, #dc4c4c, #f08b8b)",
  },
} as const;

function share(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

function localDayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function fmtDateTime(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function donutBackground(segments: Array<{ value: number; color: string }>): string {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);
  if (!total) return "conic-gradient(#e8eef1 0% 100%)";
  let cursor = 0;
  const stops = segments
    .filter((segment) => segment.value > 0)
    .map((segment) => {
      const start = (cursor / total) * 100;
      cursor += segment.value;
      const end = (cursor / total) * 100;
      return `${segment.color} ${start}% ${end}%`;
    });
  return `conic-gradient(${stops.join(", ")})`;
}

function MetricCard({
  label,
  value,
  icon,
  tone,
  detail,
  viz,
}: {
  label: string;
  value: number | string;
  icon: ReactNode;
  tone: string;
  detail: string;
  viz?: ReactNode;
}) {
  return (
    <Card className="admin-metric lab-metric">
      <span className={`admin-metric__icon ${tone}`}>{icon}</span>
      <span className="admin-metric__label">{label}</span>
      <strong>{value}</strong>
      <span className="admin-metric__detail">{detail}</span>
      {viz ? <div className="lab-metric__viz">{viz}</div> : null}
    </Card>
  );
}

function MiniBar({ percent, gradient, label }: { percent: number; gradient: string; label: string }) {
  const width = Math.max(0, Math.min(100, percent));
  return (
    <div className="lab-kpi-bar" role="img" aria-label={label}>
      {width > 0 ? <i style={{ width: `${width}%`, background: gradient }} /> : null}
    </div>
  );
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
  const [editResultId, setEditResultId] = useState<number | null>(null);
  const [editResultValue, setEditResultValue] = useState("");
  const [editResultNotes, setEditResultNotes] = useState("");
  const [resultSaving, setResultSaving] = useState(false);
  const [resultEditError, setResultEditError] = useState<string | null>(null);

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

  const stats = useMemo(() => {
    const total = rows.length;
    const ordered = rows.filter((r) => r.status === "ordered").length;
    const inProgress = rows.filter((r) => r.status === "in_progress").length;
    const pending = ordered + inProgress;
    const resulted = rows.filter((r) => r.status === "resulted").length;
    const cancelled = rows.filter((r) => r.status === "cancelled").length;
    const today = localDayKey(new Date());
    const overdue = rows.filter(
      (r) =>
        (r.status === "ordered" || r.status === "in_progress") &&
        Boolean(r.result_due_date) &&
        (r.result_due_date as string) < today
    ).length;
    const trend = Array.from({ length: 7 }, (_, index) => {
      const day = new Date();
      day.setHours(0, 0, 0, 0);
      day.setDate(day.getDate() - (6 - index));
      return {
        key: localDayKey(day),
        label: day.toLocaleDateString(undefined, { weekday: "short" }),
        date: `${String(day.getMonth() + 1).padStart(2, "0")}/${String(day.getDate()).padStart(2, "0")}`,
        isToday: index === 6,
        count: 0,
      };
    });
    const byDay = new Map(trend.map((day) => [day.key, day]));
    for (const row of rows) {
      const orderedAt = new Date(row.ordered_at);
      if (Number.isNaN(orderedAt.getTime())) continue;
      const match = byDay.get(localDayKey(orderedAt));
      if (match) match.count += 1;
    }
    const trendTotal = trend.reduce((sum, day) => sum + day.count, 0);
    const trendMax = Math.max(1, ...trend.map((day) => day.count));
    return { total, ordered, inProgress, pending, resulted, cancelled, overdue, trend, trendTotal, trendMax };
  }, [rows]);

  const pendingRows = rows.filter((r) => r.status !== "resulted");
  const resultRows = rows.filter((r) => r.status === "resulted");
  const isResultListView = section === "results" && !params.id;
  const isDoctorResultView = section === "results" && Boolean(params.id);

  const pendingShare = share(stats.pending, stats.total);
  const resultedShare = share(stats.resulted, stats.total);
  const cancelledShare = share(stats.cancelled, stats.total);
  const statusSegments = [
    { key: "pending", ...LAB_STATUS_META.pending, value: stats.pending, percent: pendingShare },
    { key: "resulted", ...LAB_STATUS_META.resulted, value: stats.resulted, percent: resultedShare },
    { key: "cancelled", ...LAB_STATUS_META.cancelled, value: stats.cancelled, percent: cancelledShare },
  ];

  function pick(o: LabOrder) {
    setSelected(o);
    setForm({ status: o.status || "in_progress", result_value: o.result_value || "", result_notes: o.result_notes || "" });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    try {
      const res = await updateLabOrder(selected.id, { status: form.status as any, result_value: form.result_value, result_notes: form.result_notes });
      if (res.data) {
        setSelected(res.data);
        setForm({ status: res.data.status || "in_progress", result_value: res.data.result_value || "", result_notes: res.data.result_notes || "" });
      }
      notify("success", "Lab order updated.");
      await load();
    } catch (err: any) { notify("error", err?.message ?? "Update failed."); }
    finally { setSaving(false); }
  }

  function startResultEdit(order: LabOrder) {
    if (!isResultEditableToday(order)) {
      setEditResultId(null);
      setResultEditError(null);
      // Re-render so a result that crossed midnight flips to the locked state.
      setRows((current) => [...current]);
      notify("error", "Lab results can only be amended on the day they were confirmed.");
      return;
    }
    setEditResultId(order.id);
    setEditResultValue(order.result_value || "");
    setEditResultNotes(order.result_notes || "");
    setResultEditError(null);
  }

  function cancelResultEdit() {
    setEditResultId(null);
    setResultEditError(null);
  }

  async function saveResultEdit(e: FormEvent) {
    e.preventDefault();
    if (editResultId === null || resultSaving) return;
    const current = rows.find((row) => row.id === editResultId);
    if (!current) {
      setResultEditError("This result is no longer available.");
      return;
    }
    if (!isResultEditableToday(current)) {
      setEditResultId(null);
      setResultEditError(null);
      setRows((cur) => [...cur]);
      notify("error", "Lab results can only be amended on the day they were confirmed.");
      return;
    }
    if (!editResultValue.trim()) {
      setResultEditError("Enter the result value before saving.");
      return;
    }
    setResultEditError(null);
    setResultSaving(true);
    try {
      const res = await updateLabOrder(current.id, {
        status: "resulted",
        result_value: editResultValue.trim(),
        result_notes: editResultNotes.trim(),
      });
      const updated = res.data;
      if (updated) {
        setRows((cur) => cur.map((row) => (row.id === updated.id ? updated : row)));
        if (selected?.id === updated.id) {
          setSelected(updated);
          setForm({ status: updated.status || "resulted", result_value: updated.result_value || "", result_notes: updated.result_notes || "" });
        }
      } else {
        await load();
      }
      setEditResultId(null);
      notify("success", "Result updated for this lab order.");
    } catch (err: any) {
      const message = err?.message ?? "Could not update this result.";
      setResultEditError(message);
      notify("error", message);
    } finally {
      setResultSaving(false);
    }
  }

  function printReport(o: LabOrder) {
    const w = window.open("", "_blank", "width=600,height=700");
    if (!w) return;
    const patient = (o as any).patient_name || `Patient #${o.patient}`;
    w.document.write(`<html><body style="font-family:Arial;padding:24px"><h2>MediBook Lab Report</h2><p><b>Patient:</b> ${patient}</p><p><b>Test:</b> ${o.test_name}</p><p><b>Status:</b> ${o.status}</p><p><b>Result:</b> ${o.result_value || "-"} ${o.unit || ""}</p><p><b>Reference:</b> ${o.reference_min ?? "-"} - ${o.reference_max ?? "-"} ${o.unit || ""}</p><p><b>Flag:</b> ${flag(o)}</p><p><b>Notes:</b> ${o.result_notes || "-"}</p><p><b>Date:</b> ${new Date().toLocaleString()}</p><script>window.print()</script></body></html>`);
    w.document.close();
  }

  const title = section === "orders" ? "Lab Orders" : section === "results" ? "Lab Results" : "Lab Dashboard";
  const subtitle = section === "orders"
    ? "Open incoming lab orders to enter and confirm results."
    : section === "results"
      ? "All confirmed lab results. Results can only be amended on the day they were confirmed."
      : "Lab workflow overview for orders, samples, and results.";
  const showDashboardAnalytics = section === "dashboard" && !params.id;
  const selectedLocked = Boolean(
    selected && selected.status === "resulted" && !isResultEditableToday(selected)
  );
  const selectedConfirmed = selected?.status === "resulted";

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
      {showDashboardAnalytics && <>
        <div className="admin-metrics">
          <MetricCard
            label="Total orders"
            value={stats.total}
            detail="All lab orders"
            tone="admin-metric__icon--blue"
            icon={<FileText size={19} />}
            viz={<>
              <div
                className="lab-kpi-stack"
                role="img"
                aria-label={`Pending ${stats.pending}, resulted ${stats.resulted}, cancelled ${stats.cancelled}`}
              >
                {stats.pending > 0 ? <i style={{ width: `${(stats.pending / stats.total) * 100}%`, background: LAB_STATUS_META.pending.gradient }} /> : null}
                {stats.resulted > 0 ? <i style={{ width: `${(stats.resulted / stats.total) * 100}%`, background: LAB_STATUS_META.resulted.gradient }} /> : null}
                {stats.cancelled > 0 ? <i style={{ width: `${(stats.cancelled / stats.total) * 100}%`, background: LAB_STATUS_META.cancelled.gradient }} /> : null}
              </div>
              <span className="lab-kpi-caption">
                {stats.total === 0
                  ? "No orders yet"
                  : `${stats.pending} pending · ${stats.resulted} resulted · ${stats.cancelled} cancelled`}
              </span>
            </>}
          />
          <MetricCard
            label="Pending"
            value={stats.pending}
            detail="Ordered / in progress"
            tone="admin-metric__icon--amber"
            icon={<Clock3 size={19} />}
            viz={<>
              <MiniBar
                percent={pendingShare}
                gradient={LAB_STATUS_META.pending.gradient}
                label={`${pendingShare}% of all orders pending`}
              />
              <span className="lab-kpi-caption">{pendingShare}% of all orders · awaiting result</span>
            </>}
          />
          <MetricCard
            label="Resulted"
            value={stats.resulted}
            detail="Results entered/verified"
            tone="admin-metric__icon--teal"
            icon={<CheckCircle2 size={19} />}
            viz={<>
              <MiniBar
                percent={resultedShare}
                gradient={LAB_STATUS_META.resulted.gradient}
                label={`${resultedShare}% of all orders resulted`}
              />
              <span className="lab-kpi-caption">{resultedShare}% completion rate</span>
            </>}
          />
          <MetricCard
            label="Cancelled"
            value={stats.cancelled}
            detail="Cancelled orders"
            tone="admin-metric__icon--rose"
            icon={<XCircle size={19} />}
            viz={<>
              <MiniBar
                percent={cancelledShare}
                gradient={LAB_STATUS_META.cancelled.gradient}
                label={`${cancelledShare}% of all orders cancelled`}
              />
              <span className="lab-kpi-caption">
                {stats.cancelled > 0 ? `${cancelledShare}% of all orders` : "No cancellations"}
              </span>
            </>}
          />
        </div>

        <div className="lab-analytics-grid">
          <Card className="admin-chart-card lab-status-card">
            <div className="admin-card-heading">
              <div>
                <h2>Order status breakdown</h2>
                <p>Share of all lab orders at each stage of the workflow.</p>
              </div>
              <span className="lab-live-chip"><Activity size={13} /> Live</span>
            </div>
            <div className="lab-status-overview">
              <div
                className="lab-donut"
                style={{ background: donutBackground(statusSegments) }}
                role="img"
                aria-label={`${stats.total} total orders: ${stats.pending} pending, ${stats.resulted} resulted, ${stats.cancelled} cancelled`}
              >
                <span className="lab-donut__center">
                  <strong>{stats.total}</strong>
                  <small>{stats.total === 1 ? "order" : "orders"}</small>
                </span>
              </div>
              <div className="lab-status-legend">
                {statusSegments.map((segment) => (
                  <div className="lab-status-legend__item" key={segment.key}>
                    <div className="lab-status-legend__top">
                      <span className="lab-status-legend__name">
                        <i style={{ background: segment.color }} />
                        {segment.label}
                      </span>
                      <span className="lab-status-legend__value">
                        <b>{segment.value}</b>
                        <em>{segment.percent}%</em>
                      </span>
                    </div>
                    <div className="lab-status-legend__track">
                      {segment.value > 0 ? <i style={{ width: `${segment.percent}%`, background: segment.gradient }} /> : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="lab-analytics-foot">
              <CheckCircle2 size={14} />
              <span>
                {stats.resulted} of {stats.total} orders resulted ({resultedShare}%)
                {stats.overdue > 0 ? ` · ${stats.overdue} past due` : ""}
              </span>
            </div>
          </Card>

          <Card className="admin-chart-card lab-flow-card">
            <div className="admin-card-heading">
              <div>
                <h2>Lab workflow</h2>
                <p>How orders move from placement to confirmed result.</p>
              </div>
              <ClipboardList size={18} />
            </div>
            <div
              className="lab-flow"
              role="img"
              aria-label={`Ordered ${stats.ordered}, in progress ${stats.inProgress}, resulted ${stats.resulted}`}
            >
              <div className="lab-flow__step">
                <span className="lab-flow__dot lab-flow__dot--ordered"><FileText size={15} /></span>
                <strong>{stats.ordered}</strong>
                <span className="lab-flow__name">Ordered</span>
              </div>
              <span className="lab-flow__arrow" aria-hidden="true"><ArrowRight size={15} /></span>
              <div className="lab-flow__step">
                <span className="lab-flow__dot lab-flow__dot--in_progress"><Hourglass size={15} /></span>
                <strong>{stats.inProgress}</strong>
                <span className="lab-flow__name">In progress</span>
              </div>
              <span className="lab-flow__arrow" aria-hidden="true"><ArrowRight size={15} /></span>
              <div className="lab-flow__step">
                <span className="lab-flow__dot lab-flow__dot--resulted"><CheckCircle2 size={15} /></span>
                <strong>{stats.resulted}</strong>
                <span className="lab-flow__name">Resulted</span>
              </div>
            </div>
            <div className="lab-flow__completion">
              <div className="lab-flow__completion-top">
                <span>Completion rate</span>
                <b>{resultedShare}%</b>
              </div>
              <div
                className="lab-flow__completion-track"
                role="img"
                aria-label={`${resultedShare}% completion rate`}
              >
                <i style={{ width: `${resultedShare}%` }} />
              </div>
              <p>
                {stats.pending} awaiting result
                {stats.cancelled > 0 ? ` · ${stats.cancelled} cancelled` : ""}
                {stats.overdue > 0 ? ` · ${stats.overdue} past due` : ""}
              </p>
            </div>
          </Card>

          <Card className="admin-chart-card lab-trend-card">
            <div className="admin-card-heading">
              <div>
                <h2>Orders received</h2>
                <p>New lab orders placed over the last 7 days.</p>
              </div>
              <span className="lab-trend-total">{stats.trendTotal} in 7 days</span>
            </div>
            <div
              className="lab-trend"
              role="img"
              aria-label={`Orders per day over the last 7 days: ${stats.trend.map((day) => `${day.label} ${day.count}`).join(", ")}`}
            >
              {stats.trend.map((day) => (
                <div className={`lab-trend__col${day.isToday ? " lab-trend__col--today" : ""}`} key={day.key}>
                  <span className="lab-trend__value">{day.count}</span>
                  <div className="lab-trend__track">
                    <i
                      style={{
                        height: `${day.count ? Math.max(10, Math.round((day.count / stats.trendMax) * 100)) : 3}%`,
                      }}
                    />
                  </div>
                  <span className="lab-trend__label">{day.label}</span>
                  <small className="lab-trend__date">{day.date}</small>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </>}

      <div className={`admin-dashboard-grid${section === "dashboard" ? "" : " admin-dashboard-grid--single"}`}>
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
                {pendingRows.length} order{pendingRows.length === 1 ? "" : "s"}
              </span>
            ) : (
              <FlaskConical size={19} />
            )}
          </div>
          {pendingRows.length === 0 ? (
            <EmptyState
              title="No lab orders"
              description={
                section === "orders"
                  ? "Open doctor-ordered tests will appear here. Confirmed results are in Lab Results."
                  : "New doctor-ordered tests waiting for lab action will appear here."
              }
            />
          ) : section === "orders" ? (
            <div className="lab-order-list">
              {pendingRows.map((o) => {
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
              {pendingRows.map((o) => (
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

        {isResultListView && <Card className="admin-chart-card lab-confirmed-results-card">
          <div className="admin-card-heading">
            <div>
              <h2>Confirmed lab results</h2>
              <p>
                All results confirmed by the lab. A result can be amended only on the day it was
                confirmed; older results are locked.
              </p>
            </div>
            <span className="lab-count-badge">
              {resultRows.length} result{resultRows.length === 1 ? "" : "s"}
            </span>
          </div>
          {resultRows.length === 0 ? (
            <EmptyState
              title="No confirmed results"
              description="Confirmed results will appear here after a lab result is verified."
            />
          ) : (
            <div className="lab-result-list">
              {resultRows.map((o) => {
                const editable = isResultEditableToday(o);
                const editing = editResultId === o.id;
                const flagText = flagLabel(o);
                return (
                  <article
                    key={o.id}
                    className="lab-confirmed-result-card"
                    aria-label={`Confirmed result for lab order #${o.id}`}
                  >
                    <div className="lab-confirmed-result-card__main">
                      <span className="lab-confirmed-result-card__icon">
                        <CheckCircle2 size={19} />
                      </span>
                      <div className="lab-confirmed-result-card__body">
                        <div className="lab-confirmed-result-card__title">
                          <strong>{o.test_name}</strong>
                          <span className={`lab-status lab-status--${o.status}`}>{statusLabel(o.status)}</span>
                          {flagText ? (
                            <span className={`lab-flag lab-flag--${o.flag ?? "unknown"}`}>{flagText}</span>
                          ) : null}
                          {editable ? (
                            <span className="lab-edit-window">
                              <Clock3 size={12} /> Editable today only
                            </span>
                          ) : (
                            <span className="lab-locked-chip">
                              <Lock size={12} /> Locked
                            </span>
                          )}
                        </div>
                        <div className="lab-order-card__meta">
                          <span><UserIcon size={13} /> {o.patient_name || `Patient #${o.patient}`}</span>
                          <span>
                            <CheckCircle2 size={13} /> Confirmed {fmtDateTime(o.resulted_at)}
                          </span>
                          {o.ordered_by ? <span>Ordered by Dr. {o.ordered_by}</span> : null}
                          <span>Order #{o.id}</span>
                        </div>
                        <div className="lab-confirmed-result-card__value">
                          <span>Result</span>
                          <b>{resultLabel(o)}</b>
                          <span className="lab-confirmed-result-card__ref">Reference: {referenceLabel(o)}</span>
                        </div>
                        {o.result_notes ? (
                          <p className="lab-confirmed-result-card__notes">{o.result_notes}</p>
                        ) : null}
                      </div>
                      <div className="lab-confirmed-result-card__actions">
                        {editable && !editing ? (
                          <button
                            type="button"
                            className="admin-outline-button"
                            onClick={() => startResultEdit(o)}
                            aria-label={`Amend result for lab order #${o.id} ${o.test_name}`}
                          >
                            <Pencil size={15} /> Amend result
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="admin-outline-button"
                          onClick={() => printReport(o)}
                        >
                          <Printer size={15} /> Print report
                        </button>
                        <Link
                          to={`/lab/orders/${o.id}`}
                          className="admin-outline-button"
                          aria-label={`Open lab order #${o.id} for ${o.test_name}`}
                        >
                          View order <ChevronRight size={15} />
                        </Link>
                      </div>
                    </div>

                    {!editable ? (
                      <div className="lab-notice lab-notice--locked" role="note">
                        <Lock size={15} />
                        <div>
                          <strong>Result locked</strong>
                          <p>
                            This result was confirmed on {fmtDateTime(o.resulted_at)}. Lab results
                            can only be amended on the day they were confirmed.
                          </p>
                        </div>
                      </div>
                    ) : null}

                    {editing ? (
                      <form className="lab-result-amend" onSubmit={saveResultEdit} noValidate>
                        <label className="admin-field">
                          <span>Result value{o.unit ? ` (${o.unit})` : ""}</span>
                          <div className="lab-input-with-unit">
                            <input
                              id={`amend-result-value-${o.id}`}
                              type="text"
                              value={editResultValue}
                              onChange={(e) => {
                                setEditResultValue(e.target.value);
                                if (resultEditError) setResultEditError(null);
                              }}
                              placeholder={o.unit ? `Enter result in ${o.unit}` : "Enter measured result"}
                              autoComplete="off"
                            />
                            {o.unit ? <span className="lab-input-unit">{o.unit}</span> : null}
                          </div>
                        </label>
                        <label className="admin-field">
                          <span>Result notes <small>Optional</small></span>
                          <textarea
                            id={`amend-result-notes-${o.id}`}
                            rows={2}
                            value={editResultNotes}
                            onChange={(e) => setEditResultNotes(e.target.value)}
                            placeholder="Interpretation or remark"
                          />
                        </label>
                        {resultEditError ? (
                          <p className="lab-form-error lab-result-amend__error" role="alert">
                            <AlertTriangle size={14} /> {resultEditError}
                          </p>
                        ) : null}
                        <div className="lab-result-amend__actions">
                          <button
                            type="submit"
                            className="admin-primary-button"
                            disabled={resultSaving}
                          >
                            <CheckCircle2 size={15} />
                            {resultSaving ? "Saving..." : "Save updated result"}
                          </button>
                          <button
                            type="button"
                            className="admin-outline-button"
                            disabled={resultSaving}
                            onClick={cancelResultEdit}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </Card>}

        {(section === "dashboard" || isDoctorResultView) && <Card className="admin-chart-card">
          <div className="admin-card-heading">
            <div>
              <h2>
                {selectedLocked
                  ? "Confirmed result"
                  : selectedConfirmed
                    ? "Amend confirmed result"
                    : "Result entry / verification"}
              </h2>
              <p>
                {selectedLocked
                  ? "This result was confirmed before today and can no longer be changed."
                  : selectedConfirmed
                    ? "Update this result on the day it was confirmed."
                    : "Update status, enter result, and print report."}
              </p>
            </div>
            <FileText size={19} />
          </div>
          {!selected ? (
            <p style={{ opacity: .75 }}>Select a lab order.</p>
          ) : selectedLocked ? (
            <div className="lab-confirmed">
              <div className="lab-notice lab-notice--locked" role="note">
                <Lock size={16} />
                <div>
                  <strong>Result locked</strong>
                  <p>
                    This result was confirmed on {fmtDateTime(selected.resulted_at)}. Lab results
                    can only be amended on the day they were confirmed.
                  </p>
                </div>
              </div>
              <div className="lab-confirmed__grid">
                <div>
                  <span>Result value</span>
                  <strong>{resultLabel(selected)}</strong>
                </div>
                <div>
                  <span>Reference range</span>
                  <strong>{referenceLabel(selected)}</strong>
                </div>
                <div className="lab-confirmed__notes">
                  <span>Result notes</span>
                  <p>{selected.result_notes || "No result notes recorded."}</p>
                </div>
              </div>
              <div className="lab-result-actions">
                <button
                  className="admin-outline-button"
                  type="button"
                  onClick={() => printReport(selected)}
                >
                  <Printer size={14} /> Print report
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={submit}>
              <p><b>{selected.test_name}</b> — {(selected as any).patient_name || `Patient #${selected.patient}`}</p>
              <p style={{ fontSize: 13, opacity: .75, marginBottom: 10 }}>Reference: {selected.reference_min ?? "-"} to {selected.reference_max ?? "-"} {selected.unit || ""}</p>
              <div className="admin-form-grid">
                <label className="admin-field"><span>Status</span>
                  <select value={form.status} disabled={selectedConfirmed} onChange={(e) => setForm({ ...form, status: e.target.value })}>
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
                <button className="admin-primary-button" type="submit" disabled={saving}>
                  {saving ? "Saving..." : selectedConfirmed ? "Save updated result" : "Save result"}
                </button>
                <button className="admin-outline-button" type="button" onClick={() => printReport(selected)}><Printer size={14} /> Print report</button>
              </div>
            </form>
          )}
        </Card>}
      </div>
    </>}
  </div>;
}
