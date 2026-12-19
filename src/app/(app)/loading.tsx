export default function AppLoading() {
  return (
    <div className="space-y-5 animate-pulse">
      <div className="h-9 w-56 rounded-lg bg-[var(--surface-muted)]" />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="h-20 rounded-xl bg-[var(--surface-muted)]" />
        <div className="h-20 rounded-xl bg-[var(--surface-muted)]" />
        <div className="h-20 rounded-xl bg-[var(--surface-muted)]" />
        <div className="h-20 rounded-xl bg-[var(--surface-muted)]" />
      </div>
      <div className="h-64 rounded-xl bg-[var(--surface-muted)]" />
    </div>
  );
}
