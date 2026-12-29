import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useToast } from "../state/app-context";
import { Card, EmptyState, ErrorState, Skeleton } from "../components/ui";
import { getLabOrder } from "../api/lab-orders";
import { listEquipment } from "../api/equipment";
import { pharmacyAction } from "../api/pharmacy";

function money(v: any) { return "TSh " + new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Math.round(Number(v || 0))); }

export function LabOrderEquipScreen() {
  const { id } = useParams<{ id: string }>();
  const orderId = Number(id);
  const navigate = useNavigate();
  const { notify } = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<any>(null);
  const [equip, setEquip] = useState<any[]>([]);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!Number.isFinite(orderId) || orderId <= 0) { setError("Invalid lab order."); setLoading(false); return; }
    setLoading(true);
    try {
      const [orderRes, eqRes]: any[] = await Promise.all([getLabOrder(orderId), listEquipment()]);
      setOrder((orderRes as any)?.data ?? orderRes ?? null);
      setEquip(((eqRes as any)?.data ?? eqRes ?? []) as any[]);
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load equipment.");
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => { void load(); }, [load]);

  const selected = equip.filter((e: any) => Number(qty[e.id] || 0) > 0);

  async function submit() {
    if (selected.length === 0) { notify("error", "Select at least one equipment and quantity."); return; }
    const patientId = Number(order?.patient);
    if (!Number.isFinite(patientId) || patientId <= 0) { notify("error", "Patient not found for this lab order."); return; }
    setSaving(true);
    try {
      const items = selected.map((e: any) => ({ equipment_id: e.id, quantity: Number(qty[e.id]) }));
      await pharmacyAction({
        action: "confirm_equipment_request",
        patient_id: patientId,
        context: "lab",
        admission_id: order?.admission ?? undefined,
        appointment_id: order?.appointment ?? undefined,
        notes: `Lab test equipment - order #${orderId} ${order?.test_name || ""}`.trim(),
        items,
      });
      notify("success", "Equipment confirmed and added to patient bill.");
      navigate(`/lab/orders/${orderId}#result`);
    } catch (e: any) {
      notify("error", e?.message ?? "Could not confirm equipment request.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="admin-workspace">
      <div className="admin-page-header">
        <div>
          <p className="admin-eyebrow">Medical Laboratory (MLT)</p>
          <h1>Request equipments</h1>
          <p>{order ? `${order.test_name || "Lab order"} · ${order.patient_name || "Patient"}` : "Select equipment for this lab test."}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link className="treat-back-btn" to={`/lab/orders/${orderId}`}><ArrowLeft size={16} /> Back to order</Link>
        </div>
      </div>

      {error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
      {loading ? <Skeleton lines={6} /> : (
        <Card className="admin-table-card">
          <div className="admin-card-heading">
            <div>
              <h2>Equipment</h2>
              <p>Select equipment used for this test and confirm. It will be added to the patient bill.</p>
            </div>
          </div>
          {equip.length === 0 ? <EmptyState title="No equipment" description="No equipment available." /> : (
            <>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead><tr><th>Equipment</th><th>Unit price</th><th>Qty used</th></tr></thead>
                  <tbody>
                    {equip.map((e: any) => (
                      <tr key={e.id}>
                        <td>{e.name}</td>
                        <td>{money(e.unit_price)}</td>
                        <td style={{ width: 140 }}>
                          <input className="field__input" type="number" min="0" step="1" value={qty[e.id] ?? ""} onChange={(ev) => setQty({ ...qty, [e.id]: ev.target.value })} placeholder="0" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button className="admin-primary-button" type="button" disabled={saving} onClick={() => void submit()}>{saving ? "Saving..." : "Confirm equipment"}</button>
                <Link className="admin-outline-button" to={`/lab/orders/${orderId}`}>Cancel</Link>
              </div>
            </>
          )}
        </Card>
      )}
    </div>
  );
}
