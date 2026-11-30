import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

const MAX_WINNERS = 6;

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
    <li data-spot data-read className="spot ledger-row relative grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-3 border-b border-ink/10 px-1 py-4 sm:grid-cols-[3rem_minmax(0,1fr)_auto] sm:gap-5 sm:px-2 sm:py-5">
      <span className="font-mono text-xs text-ink/35">{String(rank + 1).padStart(2, '0')}</span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="font-display text-2xl font-medium tracking-tight text-ink sm:text-3xl">{w.ticker}</span>
          {w.structure_label && (
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink/45">{w.structure_label}</span>
          )}
        </div>
        <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.12em] text-ink/40">Scored {fmtDate(w.date)}</p>
      </div>
      <span className="font-mono text-xl font-medium text-win sm:text-2xl">{fmtPct(w.estimated_return_pct)}</span>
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
    <section id="top-trades" className="scroll-mt-24 px-4 pb-20 pt-4">
      <div className="mx-auto max-w-6xl">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-pine">Largest marked moves</p>
            <h2 className="mt-2 font-display text-4xl font-medium tracking-tight text-ink sm:text-5xl">Top trades</h2>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-ink/60">
            Selected winners, ranked by the marked options move. The full log, losses included, is on the track record.
          </p>
        </div>

        {loading ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-20 animate-pulse rounded-xl border border-ink/10 bg-white" />
            ))}
          </div>
        ) : (
          <ol className="border-t border-ink/10">
            {winners.map((w, i) => (
              <WinnerRow key={`${w.ticker}-${w.date}-${i}`} w={w} rank={i} />
            ))}
          </ol>
        )}

        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Link
            href="/wins"
            className="inline-flex items-center gap-2 self-start rounded-full bg-ink px-5 py-3 text-sm font-semibold text-signal transition-colors hover:bg-pine"
          >
            Open the full log <ArrowRight className="h-4 w-4" />
          </Link>
          {disclaimer && (
            <p className="max-w-xl text-[11px] leading-relaxed text-ink/45">
              Showing selected top performers only — not representative of all reads. {disclaimer}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
