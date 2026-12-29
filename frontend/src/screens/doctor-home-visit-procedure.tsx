import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { apiGet } from "../api/client";
import { listEquipment } from "../api/equipment";
import { pharmacyAction } from "../api/pharmacy";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { useToast } from "../state/app-context";

function money(v: any) {
  return "TSh " + new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Math.round(Number(v || 0)));
}

export function DoctorHomeVisitProcedureScreen() {
  const { id } = useParams(); // appointment id
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const patientId = Number(params.get("patient") || 0);
  const appointmentId = Number(id || 0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [equip, setEquip] = useState<any[]>([]);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [context, setContext] = useState("procedure");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res: any = await listEquipment();
      setEquip((res as any)?.data ?? res ?? []);
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load equipment.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const selected = equip.filter((e: any) => Number(qty[e.id] || 0) > 0);
  const total = selected.reduce((sum: number, e: any) => sum + (Number(qty[e.id] || 0) * Number(e.price || 0)), 0);

  async function submit() {
    if (!Number.isFinite(patientId) || patientId <= 0) { notify("error", "Missing patient for this appointment."); return; }
    if (!Number.isFinite(appointmentId) || appointmentId <= 0) { notify("error", "Missing appointment."); return; }
    if (selected.length === 0) { notify("error", "Select at least one equipment and quantity."); return; }
    setBusy(true);
    try {
      const items = selected.map((e: any) => ({ equipment_id: e.id, quantity: Number(qty[e.id]) }));
      await pharmacyAction({
        action: "confirm_equipment_request",
        patient_id: patientId,
        appointment_id: appointmentId,
        context,
        notes: `Home visit medical procedure (appointment #${appointmentId})`,
        items,
      });
      notify("success", "Medical procedure recorded and bill connected.");
      navigate("/doctor/home-visit");
    } catch (e: any) {
      notify("error", e?.message ?? "Could not record procedure.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Doctor home visit</p>
          <h1>Medical procedure</h1>
          <p>Select equipment used for this home-visit appointment. The procedure bill is connected to the visit bill summary.</p>
        </div>
        <div className="admin-header-actions">
          <Link className="treat-back-btn" to="/doctor/home-visit"><ArrowLeft size={16} /> Back</Link>
        </div>
      </div>

      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}

      <Card className="admin-table-card">
        <div className="admin-card-heading">
          <div>
            <h2>Equipment / procedure items</h2>
            <p>Appointment #{appointmentId || "-"} · Patient #{patientId || "-"}</p>
          </div>
          <label className="admin-field" style={{ maxWidth: 260 }}>
            <span>Context</span>
            <select value={context} onChange={(e) => setContext(e.target.value)}>
              <option value="procedure">Procedure</option>
              <option value="treatment">Treatment</option>
              <option value="vital">Vital</option>
              <option value="lab">Test/Lab</option>
            </select>
          </label>
        </div>

        {loading ? <Skeleton lines={6} /> : equip.length === 0 ? <EmptyState title="No equipment" description="No equipment found." /> : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Equipment</th><th>Stock</th><th>Price</th><th>Qty used</th><th>Line total</th></tr></thead>
              <tbody>
                {equip.map((e: any) => {
                  const q = Number(qty[e.id] || 0);
                  return (
                    <tr key={e.id}>
                      <td>{e.name}<div style={{ fontSize: 12, color: "#64748b" }}>{e.test_name || e.kind || ""}</div></td>
                      <td>{e.stock ?? 0}</td>
                      <td>{money(e.price)}</td>
                      <td>
                        <input
                          type="number"
                          min={0}
                          max={Number(e.stock || 0)}
                          value={qty[e.id] ?? ""}
                          onChange={(ev) => setQty({ ...qty, [e.id]: ev.target.value })}
                          style={{ width: 90, padding: "8px 10px", border: "1px solid #dbe3ef", borderRadius: 8 }}
                        />
                      </td>
                      <td>{q > 0 ? money(q * Number(e.price || 0)) : "-"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div style={{ marginTop: 12, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <button className="admin-primary-button" type="button" disabled={busy || loading} onClick={() => void submit()}>
            {busy ? "Saving..." : "Confirm procedure & bill"}
          </button>
          <span style={{ color: "#64748b" }}>{selected.length} item(s) selected</span>
          <span style={{ color: "#0f172a", fontWeight: 600 }}>Total: {money(total)}</span>
        </div>
      </Card>
    </div>
  );
}
