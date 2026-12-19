export default function LeagueLoading() {
  return (
    <div className="min-h-screen bg-bg px-4 py-6 md:px-6">
      <div className="mx-auto max-w-[1280px] space-y-5 animate-pulse">
        <div className="h-10 w-56 rounded-md bg-surface-low" />
        <div className="grid gap-4 md:grid-cols-3">
          <div className="h-28 rounded-lg bg-surface-low" />
          <div className="h-28 rounded-lg bg-surface-low" />
          <div className="h-28 rounded-lg bg-surface-low" />
        </div>
        <div className="h-64 rounded-lg bg-surface-low" />
      </div>
    </div>
  );
}
