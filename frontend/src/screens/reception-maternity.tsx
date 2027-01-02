import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Baby, ChevronRight, Search } from "lucide-react";
import { apiGet } from "../api/client";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useRealtimeSync } from "../realtime/socket";

function day(value: unknown): string {
  if (!value) return "—";
  const s = String(value);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s;
}

function nameOf(r: any): string {
  const p = r?.patient;
  const full = `${p?.first_name || ""} ${p?.last_name || ""}`.trim();
  return full || r?.record?.full_name || `Patient #${r?.patient_id ?? ""}`;
}

function statusTone(status: string) {
  if (status === "completed") return "success";
  if (status === "delivered") return "info";
  if (status === "discharged") return "warning";
  if (status === "admitted") return "info";
  return "muted";
}

export function ReceptionMaternityScreen() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "completed">("all");

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const res = await apiGet<any[]>("/rch/");
      setItems(res.data ?? []);
    } catch (e: any) {
      setError(e?.message || "Unable to load maternity records.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useRealtimeSync({ refresh: () => { void load(true); }, events: ["platform.data.updated"], resources: ["rch"] });

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items
      .filter((r) => r.status === "accepted" || r.status === "completed")
      .filter((r) => {
        const m = r.maternity;
        if (filter === "active") return m && m.status !== "completed";
        if (filter === "completed") return m?.status === "completed";
        return true;
      })
      .filter((r) => {
        if (!q) return true;
        return [nameOf(r), r.record?.anc_number, r.maternity?.status, r.maternity?.delivery_place, String(r.id)]
          .join(" ").toLowerCase().includes(q);
      });
  }, [items, search, filter]);

  const counts = useMemo(() => {
    const base = items.filter((r) => r.status === "accepted" || r.status === "completed");
    return {
      all: base.length,
      active: base.filter((r) => r.maternity && r.maternity.status !== "completed").length,
      completed: base.filter((r) => r.maternity?.status === "completed").length,
    };
  }, [items]);

  if (loading) return <div className="page"><div style={{ marginBottom: 8 }}><Link to="/reception/dashboard" className="treat-back-btn"><ArrowLeft size={16} /> Back</Link></div><Skeleton lines={6} /></div>;
  if (error) return <div className="page"><ErrorState message={error} onRetry={() => void load()} /></div>;

  return (
    <div className="page">
      <div className="doctor-page-header">
        <div>
          <p className="doctor-eyebrow">Reception</p>
          <h1>Maternity service</h1>
          <p>View maternity cases registered from RCH clinic (delivery, newborn and postnatal status).</p>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 12, marginBottom: 16 }}>
        <Card className="admin-metric"><span className="admin-metric__label">RCH cases</span><strong style={{ fontSize: 28 }}>{counts.all}</strong><span className="admin-metric__detail">Accepted/completed records</span></Card>
        <Card className="admin-metric"><span className="admin-metric__label">Active maternity</span><strong style={{ fontSize: 28 }}>{counts.active}</strong><span className="admin-metric__detail">Admitted / delivered / discharged</span></Card>
        <Card className="admin-metric"><span className="admin-metric__label">Completed maternity</span><strong style={{ fontSize: 28 }}>{counts.completed}</strong><span className="admin-metric__detail">Maternity service completed</span></Card>
      </div>

      <Card className="admin-table-card rch-toolbar-card">
        <div className="admin-table-toolbar rch-toolbar">
          <div className="admin-search">
            <Search size={16} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search mother, ANC number, status..." aria-label="Search maternity" />
          </div>
          <div className="admin-filter-tabs">
            {([["all","All",counts.all],["active","Active",counts.active],["completed","Completed",counts.completed]] as const).map(([key,label,count]) => (
              <button key={key} type="button" className={filter === key ? "active" : ""} onClick={() => setFilter(key)}>{label} ({count})</button>
            ))}
          </div>
        </div>
      </Card>

      {rows.length === 0 ? (
        <Card className="admin-table-card">
          <EmptyState title="No maternity records" description="Maternity cases will appear here when RCH records are accepted and maternity service is started." />
        </Card>
      ) : (
        <div className="rch-clinic-list">
          {rows.map((r) => {
            const m = r.maternity;
            const tone = statusTone(m?.status || "");
            return (
              <Link key={r.id} to={`/reception/maternity/${r.id}`} className="rch-clinic-row">
                <div className="rch-clinic-row__main">
                  <strong>{nameOf(r)}</strong>
                  <small>
                    RCH #{r.id} · ANC: {r.record?.anc_number || "—"}
                    {m?.delivery_date ? ` · Delivery: ${day(m.delivery_date)}` : ""}
                    {m?.delivery_place ? ` · ${m.delivery_place}` : ""}
                  </small>
                </div>
                <span className={`psych-case-status psych-case-status--${tone}`}>
                  {m?.status ? String(m.status).replace("_", " ") : "not started"}
                </span>
                <ChevronRight size={16} />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
