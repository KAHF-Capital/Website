import React from 'react';

const MAX_WINNERS = 5;

function fmtPct(v) {
  if (v === null || v === undefined) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
}

function fmtDate(iso) {
  try {
    return new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return iso;
  }
}

function WinnerRow({ w, rank }) {
  return (
    <li className="ledger-row relative grid grid-cols-[2rem_minmax(0,1fr)_auto] items-baseline gap-4 border-b border-ink/10 py-4 pl-3 sm:grid-cols-[3rem_minmax(0,1fr)_auto]">
      <span className="font-mono text-xs text-ink/35">{String(rank + 1).padStart(2, '0')}</span>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-xl font-semibold tracking-tight text-ink">{w.ticker}</span>
        {w.structure_label && (
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink/45">{w.structure_label}</span>
        )}
        <span className="font-mono text-[11px] text-ink/35">{fmtDate(w.date)}</span>
      </div>
      <span className="font-mono text-lg text-win">{fmtPct(w.estimated_return_pct)}</span>
    </li>
  );
}

export default function HomeTopReads({ alerts = null, disclaimer = '', loading = false }) {
  const winners = (alerts || [])
    .filter((a) => a.result === 'win' && a.estimated_return_pct > 0)
    .sort((a, b) => b.estimated_return_pct - a.estimated_return_pct)
    .slice(0, MAX_WINNERS);

  if (!loading && winners.length === 0) return null;

  return (
    <section id="top-trades" className="scroll-mt-24 px-4 pb-24">
      <div className="mx-auto max-w-6xl">
        <h2 className="mb-4 font-mono text-[11px] font-normal uppercase tracking-[0.16em] text-ink/45">Largest marked moves</h2>
        {loading ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-lg bg-ink/5" />
            ))}
          </div>
        ) : (
          <ol className="border-t border-ink/10">
            {winners.map((w, i) => (
              <WinnerRow key={`${w.ticker}-${w.date}-${i}`} w={w} rank={i} />
            ))}
          </ol>
        )}
        {disclaimer && (
          <p className="mt-6 max-w-3xl text-[11px] leading-relaxed text-ink/45">
            Selected top performers only, not representative of all reads. {disclaimer}
          </p>
        )}
      </div>
    </section>
  );
}
