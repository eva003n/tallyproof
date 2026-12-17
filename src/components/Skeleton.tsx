export function PageSkeleton({ narrow = false }: { narrow?: boolean }) {
  const block = (h: number) => <div style={{ height: h, borderRadius: 12, background: '#E6E9EE' }} />;
  return (
    <main className={`page${narrow ? ' narrow' : ''}`} aria-busy="true" aria-label="Loading">
      {block(56)}
      {block(120)}
      {block(220)}
    </main>
  );
}
