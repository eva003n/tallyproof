export function VerifyExplainer() {
  return (
    <section className="grid-2">
      <div className="card tight" style={{ gap: 10 }}>
        <h3 style={{ fontSize: 15 }}>This page shows</h3>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.8 }}>
          <li>Whether the hash exists</li><li>The election and time it was recorded</li><li>Its position in the ledger</li>
        </ul>
      </div>
      <div className="card tight" style={{ gap: 10 }}>
        <h3 style={{ fontSize: 15 }}>This page never shows</h3>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.8 }}>
          <li>Your name, email or invite code</li><li>Which candidates you chose</li><li>Any link between a receipt and a ballot</li>
        </ul>
      </div>
    </section>
  );
}
