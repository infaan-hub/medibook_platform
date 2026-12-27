export const formatTsh = (amount: number) => "TSh " + Number(amount || 0).toLocaleString();

export function VisitReceipts({ payments, accountId, patientId, balance }: {
  payments: any[]; accountId: number; patientId: number; balance: number;
}) {
  function print(p: any) {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.title = "Receipt #" + p.id;
    const pre = w.document.createElement("pre");
    pre.textContent = ["MediBook", "Receipt #" + p.id, "Visit bill #" + accountId,
      "Patient ID " + patientId, new Date(p.created_at).toLocaleString(), p.method,
      formatTsh(p.amount), "Current balance " + formatTsh(balance)].join("\n");
    w.document.body.appendChild(pre);
    w.print();
  }
  return <section><h2>Receipts</h2>{payments.length === 0 ? <p>No payments recorded.</p> :
    payments.map(p => <div key={p.id}><p>Receipt #{p.id} · {new Date(p.created_at).toLocaleString()} · {p.method} · {formatTsh(p.amount)}</p>
      <button type="button" onClick={()=>print(p)}>Print receipt</button></div>)}</section>;
}
