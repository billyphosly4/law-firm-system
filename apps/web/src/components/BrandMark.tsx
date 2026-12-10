export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brass-400 font-display text-lg font-bold text-ink-950 shadow-[0_0_24px_rgba(216,181,106,0.18)]">
        LF
      </div>
      {!compact && (
        <div className="leading-tight">
          <p className="font-display text-lg tracking-wide text-ink-50">LexFlow</p>
          <p className="text-[10px] uppercase tracking-[0.24em] text-ink-400">Practice OS</p>
        </div>
      )}
    </div>
  );
}
