import React, { useEffect, useRef, useState } from 'react';

// Growth of $100k with a flat $5k in every read: realized P/L lands on the
// exit date — expiration for calls/puts, the take-profit/stop-loss date for
// managed straddles (step-forward — nothing is known before the exit); open
// reads are added as one final marked-to-market point at today.
function buildEquityCurve(alerts) {
  const START = 100000;
  const PER_POSITION = 5000;

  const scored = alerts.filter((a) => a.result !== 'flat');
  const realized = scored.filter(
    (a) => (a.status === 'settled' && a.expiration) || (a.status === 'closed' && (a.exit_date || a.expiration))
  );
  const open = scored.filter((a) => a.status === 'open');
  if (realized.length === 0) return null;

  const pnlByExit = {};
  for (const a of realized) {
    const exitDate = a.status === 'closed' ? (a.exit_date || a.expiration) : a.expiration;
    pnlByExit[exitDate] = (pnlByExit[exitDate] || 0) + PER_POSITION * (a.estimated_return_pct / 100);
  }

  const firstSignal = alerts.reduce((m, a) => (a.date < m ? a.date : m), '9999-12-31');
  const points = [{ date: firstSignal, value: START, open: false }];
  let equity = START;
  for (const d of Object.keys(pnlByExit).sort()) {
    equity += pnlByExit[d];
    points.push({ date: d, value: equity, open: false });
  }

  const openPnl = open.reduce((s, a) => s + PER_POSITION * (a.estimated_return_pct / 100), 0);
  if (open.length > 0) {
    points.push({ date: new Date().toISOString().slice(0, 10), value: equity + openPnl, open: true });
  }

  return { points, settledEquity: equity, openCount: open.length, perPosition: PER_POSITION, start: START };
}

const INCEPTION = '2021-01-01';

function parseDay(dateStr) {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function formatDay(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function shiftYears(dateStr, years) {
  const date = parseDay(dateStr);
  date.setFullYear(date.getFullYear() + years);
  return formatDay(date);
}

function yearsBetween(startStr, endStr) {
  const start = parseDay(startStr);
  const end = parseDay(endStr);
  const yearDelta = end.getFullYear() - start.getFullYear();
  const sameMonthDay = start.getMonth() === end.getMonth() && start.getDate() === end.getDate();
  if (sameMonthDay && yearDelta > 0) return yearDelta;
  return (end - start) / (365.25 * 24 * 60 * 60 * 1000);
}

// Equity at the open of `dateStr`: the last point strictly before it, or the
// starting balance when the window begins before any read.
function equityBefore(points, dateStr, fallback) {
  let value = fallback;
  for (const point of points) {
    if (point.date < dateStr) value = point.value;
    else break;
  }
  return value;
}

function buildPeriodReturns(curve) {
  const { points, start } = curve;
  const end = points[points.length - 1];
  const endDate = end.date;
  const year = endDate.slice(0, 4);
  const windows = [
    { id: 'ytd', label: 'YTD', start: `${year}-01-01` },
    { id: 'l12', label: 'Last 12 months', start: shiftYears(endDate, -1) },
    { id: 't3y', label: 'T3Y', start: shiftYears(endDate, -3) },
    { id: 't5y', label: 'T5Y', start: shiftYears(endDate, -5) },
    { id: 'itd', label: 'Inception', note: 'Jan 1, 2021', start: INCEPTION }
  ];

  return windows.map((window) => {
    const startValue = equityBefore(points, window.start, start);
    const ratio = startValue > 0 ? end.value / startValue : 1;
    const cumulative = (ratio - 1) * 100;
    const elapsed = yearsBetween(window.start, endDate);
    const annualized = elapsed > 0 && ratio > 0
      ? (Math.pow(ratio, 1 / elapsed) - 1) * 100
      : cumulative;
    return { ...window, cumulative, annualized };
  });
}

function PeriodReturnChart({ periods }) {
  const [mode, setMode] = useState('cumulative');
  const annualized = mode === 'annualized';
  const valueOf = (period) => (annualized && period.id !== 'ytd' ? period.annualized : period.cumulative);
  const split = periods.some((period) => valueOf(period) < 0);
  const max = Math.max(...periods.map((period) => Math.abs(valueOf(period))), 1);

  return (
    <div className="border-t border-ink/10 px-5 py-5 sm:px-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-medium tracking-tight text-ink">Period returns</h3>
          <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-ink/40">Same $100,000 account</p>
        </div>
        <div className="inline-flex rounded-full border border-ink/10 p-0.5" role="group" aria-label="Return type">
          {['cumulative', 'annualized'].map((choice) => (
            <button
              key={choice}
              type="button"
              aria-pressed={mode === choice}
              onClick={() => setMode(choice)}
              className={`rounded-full px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] ${mode === choice ? 'bg-ink text-paper' : 'text-ink/50 hover:text-ink'}`}
            >
              {choice}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-3 sm:hidden">
        {periods.map((period) => {
          const value = valueOf(period);
          const up = value >= 0;
          const width = Math.max(4, (Math.abs(value) / max) * 100);
          return (
            <div key={period.id} className="grid grid-cols-[6.5rem_1fr_4.6rem] items-center gap-2">
              <div className="min-w-0">
                <div className="font-mono text-[10px] uppercase leading-tight tracking-[0.08em] text-ink/55">{period.label}</div>
                {period.note && <div className="font-mono text-[10px] text-ink/35">{period.note}</div>}
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-ink/5">
                <div className={`h-full rounded-full ${up ? 'bg-pine' : 'bg-loss'}`} style={{ width: `${width}%` }} />
              </div>
              <div className={`text-right font-mono text-xs font-medium ${up ? 'text-win' : 'text-loss'}`}>
                {up ? '+' : ''}{value.toFixed(1)}%
              </div>
            </div>
          );
        })}
      </div>
      <div className="hidden grid-cols-5 gap-4 sm:grid">
        {periods.map((period) => {
          const value = valueOf(period);
          const up = value >= 0;
          const barRem = Math.max(0.4, (Math.abs(value) / max) * (split ? 3 : 6.25));
          const pct = `${up ? '+' : ''}${value.toFixed(1)}%`;
          return (
            <div key={period.id} className="flex min-w-0 flex-col items-center text-center">
              {split ? (
                <div className="relative h-36 w-full">
                  <div className="absolute inset-x-2 top-1/2 h-px bg-ink/15" />
                  <div
                    className={`absolute left-1/2 w-7 -translate-x-1/2 sm:w-10 ${up ? 'bottom-1/2 rounded-t bg-pine' : 'top-1/2 rounded-b bg-loss'}`}
                    style={{ height: `${barRem}rem` }}
                  />
                  <div
                    className={`absolute left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-xs font-medium sm:text-sm ${up ? 'text-win' : 'text-loss'}`}
                    style={up
                      ? { bottom: `calc(50% + ${barRem}rem + 0.3rem)` }
                      : { top: `calc(50% + ${barRem}rem + 0.3rem)` }}
                  >
                    {pct}
                  </div>
                </div>
              ) : (
                <div className="flex h-36 w-full flex-col items-center justify-end">
                  <div className={`mb-1 font-mono text-xs font-medium sm:text-sm ${up ? 'text-win' : 'text-loss'}`}>{pct}</div>
                  <div className="w-7 rounded-t bg-pine sm:w-10" style={{ height: `${barRem}rem` }} />
                </div>
              )}
              <div className="mt-2 font-mono text-[9px] uppercase leading-tight tracking-[0.08em] text-ink/55 sm:text-[10px] sm:tracking-[0.12em]">
                {period.label}
              </div>
              <div className="min-h-[14px] font-mono text-[9px] text-ink/35 sm:text-[10px]">
                {period.note || ''}
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-4 text-[11px] leading-relaxed text-ink/45">
        {annualized
          ? 'Annualized is the yearly rate over that window. Year-to-date stays the total change since January 1.'
          : 'Cumulative is the total change over that window.'}{' '}
        Inception is January 1, 2021, and the account stays at $100,000 until the first read.
      </p>
    </div>
  );
}

export default function GrowthChart({ alerts, kicker = null, className = 'mb-10', showPeriods = false }) {
  const curve = buildEquityCurve(alerts);
  const svgRef = useRef(null);
  const boxRef = useRef(null);
  const frame = useRef(0);
  const [hover, setHover] = useState(null);
  const [drawn, setDrawn] = useState(() => (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ));

  useEffect(() => {
    if (drawn) return undefined;
    const el = boxRef.current;
    if (!el) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setDrawn(true);
    }, { threshold: 0.35 });
    observer.observe(el);
    return () => observer.disconnect();
  }, [drawn]);

  if (!curve || curve.points.length < 2) return null;

  const { points, start } = curve;
  const W = 800;
  const H = 240;
  const PAD = { top: 16, right: 16, bottom: 28, left: 64 };

  const t0 = new Date(`${points[0].date}T00:00:00`).getTime();
  const t1 = new Date(`${points[points.length - 1].date}T00:00:00`).getTime();
  const values = points.map((p) => p.value).concat(start);
  const vMin = Math.min(...values);
  const vMax = Math.max(...values);
  const span = Math.max(vMax - vMin, 1) * 0.08;
  const yLo = vMin - span;
  const yHi = vMax + span;

  const x = (d) => PAD.left + ((new Date(`${d}T00:00:00`).getTime() - t0) / Math.max(t1 - t0, 1)) * (W - PAD.left - PAD.right);
  const y = (v) => PAD.top + (1 - (v - yLo) / (yHi - yLo)) * (H - PAD.top - PAD.bottom);

  const coords = points.map((p) => ({ px: x(p.date), py: y(p.value), open: p.open }));
  const lastSettledIdx = points[points.length - 1].open ? coords.length - 2 : coords.length - 1;
  const solidPath = coords.slice(0, lastSettledIdx + 1).map((c, i) => `${i === 0 ? 'M' : 'L'}${c.px.toFixed(1)},${c.py.toFixed(1)}`).join(' ');
  const dashedPath = points[points.length - 1].open
    ? `M${coords[lastSettledIdx].px.toFixed(1)},${coords[lastSettledIdx].py.toFixed(1)} L${coords[coords.length - 1].px.toFixed(1)},${coords[coords.length - 1].py.toFixed(1)}`
    : null;
  const areaPath = `${coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.px.toFixed(1)},${c.py.toFixed(1)}`).join(' ')} L${coords[coords.length - 1].px.toFixed(1)},${(H - PAD.bottom).toFixed(1)} L${coords[0].px.toFixed(1)},${(H - PAD.bottom).toFixed(1)} Z`;

  const active = Math.min(hover == null ? points.length - 1 : hover, points.length - 1);
  const shown = points[active];
  const shownReturn = ((shown.value - start) / start) * 100;
  const finalUp = points[points.length - 1].value >= start;
  const shownUp = shown.value >= start;
  const line = finalUp ? '#1C4A34' : '#A33B32';
  const money = (v) => Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(v);
  const fmtDate = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const compact = (v) => Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 0 }).format(v);

  const gridValues = [start, yHi - span, yLo + span].filter((v, i, arr) => arr.findIndex((o) => Math.abs(o - v) < (yHi - yLo) * 0.06) === i);
  const hoverLeft = (coords[active].px / W) * 100;
  const hoverTop = (coords[active].py / H) * 100;
  const flip = hoverLeft > 72;

  const onScrub = (event) => {
    const svg = svgRef.current;
    if (!svg) return;
    const clientX = event.clientX;
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      const rel = ((clientX - rect.left) / rect.width) * W;
      let best = 0;
      let dist = Infinity;
      for (let i = 0; i < coords.length; i += 1) {
        const d = Math.abs(coords[i].px - rel);
        if (d < dist) {
          dist = d;
          best = i;
        }
      }
      setHover((prev) => (prev === best ? prev : best));
    });
  };

  return (
    <div ref={boxRef} className={`overflow-hidden rounded-2xl border border-ink/10 bg-white ${className}`}>
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-ink/10 px-5 py-4 sm:px-6">
        <div>
          {kicker && (
            <p className="mb-1 font-mono text-[11px] uppercase tracking-[0.16em] text-pine">{kicker}</p>
          )}
          <h2 className="font-display text-2xl font-medium tracking-tight text-ink">Growth of $100,000</h2>
          <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.14em] text-ink/40">
            {hover == null ? 'Scrub the curve' : `${fmtDate(shown.date)}${shown.open ? ' · open mark' : ''}`}
          </p>
        </div>
        <div className="text-right">
          <div className={`font-mono text-2xl font-medium ${shownUp ? 'text-win' : 'text-loss'}`}>{money(shown.value)}</div>
          <div className={`font-mono text-sm ${shownUp ? 'text-win' : 'text-loss'}`}>
            {shownReturn >= 0 ? '+' : ''}{shownReturn.toFixed(1)}% from start
          </div>
        </div>
      </div>
      <div className="px-2 pb-2 pt-4 sm:px-4">
        <div
          className="relative cursor-crosshair"
          onPointerMove={onScrub}
          onPointerLeave={() => setHover(null)}
        >
          <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="h-auto w-full touch-pan-y" role="img" aria-label={`Hypothetical growth of $100,000 investing $5,000 per read: currently ${money(points[points.length - 1].value)}`}>
            {gridValues.map((v) => (
              <g key={v}>
                <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="#141613" strokeOpacity={v === start ? 0.28 : 0.08} strokeWidth="1" strokeDasharray={v === start ? '3 4' : undefined} />
                <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#141613" fillOpacity="0.45" className="font-mono">
                  {compact(v)}
                </text>
              </g>
            ))}
            <path className={drawn ? 'chart-area is-drawn' : 'chart-area'} d={areaPath} fill={finalUp ? 'rgba(28,74,52,0.08)' : 'rgba(163,59,50,0.08)'} />
            <path className={drawn ? 'chart-line is-drawn' : 'chart-line'} pathLength="1" d={solidPath} fill="none" stroke={line} strokeWidth="2.25" strokeLinejoin="round" />
            {dashedPath && (
              <path className={drawn ? 'chart-dash is-drawn' : 'chart-dash'} d={dashedPath} fill="none" stroke={line} strokeWidth="2.25" strokeDasharray="5 5" strokeLinejoin="round" />
            )}
            {coords.map((c, i) => (
              <circle key={i} cx={c.px} cy={c.py} r={i === active ? 0 : 2.25} fill={line} fillOpacity={i === active ? 0 : 0.85} />
            ))}
            <line x1={coords[active].px} x2={coords[active].px} y1={PAD.top} y2={H - PAD.bottom} stroke="#141613" strokeOpacity="0.35" />
            <circle cx={coords[active].px} cy={coords[active].py} r="6.5" fill="#141613" />
            <circle cx={coords[active].px} cy={coords[active].py} r="3" fill="#D6F25C" />
            <text x={PAD.left} y={H - 8} fontSize="11" fill="#141613" fillOpacity="0.45" className="font-mono">{fmtDate(points[0].date)}</text>
            <text x={W - PAD.right} y={H - 8} textAnchor="end" fontSize="11" fill="#141613" fillOpacity="0.45" className="font-mono">{fmtDate(points[points.length - 1].date)}</text>
          </svg>
          {hover != null && (
            <div
              className="pointer-events-none absolute z-10 rounded-lg bg-ink px-3 py-2 text-paper shadow-phone"
              style={{
                left: `${hoverLeft}%`,
                top: `${hoverTop}%`,
                transform: `translate(${flip ? 'calc(-100% - 14px)' : '14px'}, -50%)`
              }}
            >
              <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-paper/50">{fmtDate(shown.date)}</div>
              <div className="mt-0.5 font-mono text-sm text-signal">{money(shown.value)}</div>
              <div className={`font-mono text-xs ${shownReturn >= 0 ? 'text-signal' : 'text-[#f0b4ae]'}`}>
                {shownReturn >= 0 ? '+' : ''}{shownReturn.toFixed(1)}%{shown.open ? ' · open' : ''}
              </div>
            </div>
          )}
        </div>
      </div>
      {showPeriods && <PeriodReturnChart periods={buildPeriodReturns(curve)} />}
      <p className="px-5 pb-4 text-[11px] leading-relaxed text-ink/45 sm:px-6">
        Hypothetical: $5,000 allocated to every read at signal. Calls and puts held to expiry; straddles exit at +40% take-profit or −30% stop-loss. Each step is an exit date.
        {curve.openCount > 0 && ' Dashed segment adds the current mark-to-market value of open positions.'}
        {' '}Not live-traded; excludes commissions and slippage.
      </p>
    </div>
  );
}
