export const formatTsh = (amount: number) => "TSh " + Number(amount || 0).toLocaleString();

export function VisitReceipts({ payments, charges = [], accountId, patientId, balance }: {
  payments: any[]; charges?: any[]; accountId: number; patientId: number; balance: number;
}) {
  const lines = (p: any) => (p.allocations || []).map((a: any) => {
    const charge = charges.find(c => c.id === a.charge_id);
    return `${charge?.label || "Charge #" + a.charge_id} · ${formatTsh(a.amount)}`;
  });
  function print(p: any) {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.title = "Receipt #" + p.id;
    const pre = w.document.createElement("pre");
    pre.textContent = ["MediBook", "Receipt #" + p.id, "Visit bill #" + accountId,
      "Patient ID " + patientId, new Date(p.created_at).toLocaleString(), p.method,
      formatTsh(p.amount), ...lines(p), "Current balance " + formatTsh(balance)].join("\n");
    w.document.body.appendChild(pre);
    w.print();
  }
  return (
    <div className="card admin-table-card visit-receipts-card">
      <div className="admin-card-heading">
        <div>
          <h2>Receipts</h2>
          <p>Payment receipts for this visit bill.</p>
        </div>
      </div>
      {payments.length === 0 ? <p style={{ margin: 0, color: "#64748b" }}>No payments recorded.</p> : (
        <div className="admin-table-wrap">
          <table className="admin-table visit-receipts-table">
            <thead><tr><th>Receipt</th><th>Date</th><th>Method</th><th>Amount</th><th>Action</th></tr></thead>
            <tbody>
              {payments.map((p: any) => (
                <tr key={p.id}>
                  <td><b>#{p.id}</b></td>
                  <td>{new Date(p.created_at).toLocaleString()}</td>
                  <td style={{ textTransform: "capitalize" }}>{String(p.method || "-").replace(/_/g, " ")}</td>
                  <td>{formatTsh(p.amount)}{lines(p).map((line: string) => <div key={line}>{line}</div>)}</td>
                  <td><button type="button" className="admin-outline-button visit-receipts-table__btn" onClick={() => print(p)}>Print receipt</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
