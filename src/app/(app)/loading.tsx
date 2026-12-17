// Shown at once on every tap while the next screen loads, so the app never feels frozen.
export default function Loading() {
  return (
    <div className="flex h-40 items-center justify-center" role="status" aria-label="Loading">
      <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-300 border-t-slate-800" />
    </div>
  );
}
