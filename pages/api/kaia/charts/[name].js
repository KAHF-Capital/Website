// GET /api/kaia/charts/<signature>.png?d=<payload>
// Renders a signed chart payload (see lib/kaia/charts.js) as a PNG for
// iMessage attachments and web chat. Unsigned or altered payloads 404.

import { ImageResponse } from 'next/og';
import { decodeChart, verifyChart } from '../../../../lib/kaia/chart-sign.js';

export const config = { runtime: 'edge' };

const W = 1200;
const H = 675;
const PLOT = { x: 120, y: 170, w: 1020, h: 380 };
const C = { bg: '#141613', paper: '#F3F1EA', signal: '#D6F25C', loss: '#F2735C', grid: '#3A3D38', muted: '#A9ABA4' };

function money(n) {
  const abs = Math.abs(n);
  const body = abs >= 1e6 ? `${(abs / 1e6).toFixed(1)}M` : abs >= 1e4 ? `${Math.round(abs / 1e3)}K` : abs >= 1e3 ? `${(abs / 1e3).toFixed(1)}K` : `${Math.round(abs)}`;
  return `${n < 0 ? '-' : ''}$${body}`;
}

function bounds(values, includeZero) {
  let lo = Math.min(...values, ...(includeZero ? [0] : []));
  let hi = Math.max(...values, ...(includeZero ? [0] : []));
  if (lo === hi) {
    lo -= 1;
    hi += 1;
  }
  const pad = (hi - lo) * 0.08;
  return [lo - pad, hi + pad];
}

function plotY(v, lo, hi) {
  return PLOT.y + PLOT.h - ((v - lo) / (hi - lo)) * PLOT.h;
}

function plotX(i, n) {
  return PLOT.x + (PLOT.w * i) / Math.max(1, n - 1);
}

function path(points) {
  return points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
}

/** Labels at the real high, low, and reference line; drop any that would overlap. */
function axisLabels(entries) {
  const kept = [];
  for (const entry of [...entries].sort((a, b) => a.y - b.y)) {
    if (!kept.length || entry.y - kept[kept.length - 1].y >= 30) kept.push(entry);
  }
  return kept;
}

function svgImage(parts) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join('')}</svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

function equityLayer(chart) {
  const ys = chart.y;
  const [lo, hi] = bounds(ys, false);
  const pts = ys.map((v, i) => [plotX(i, ys.length), plotY(v, lo, hi)]);
  const up = ys[ys.length - 1] >= ys[0];
  return {
    image: svgImage([
      `<line x1="${PLOT.x}" y1="${PLOT.y + PLOT.h}" x2="${PLOT.x + PLOT.w}" y2="${PLOT.y + PLOT.h}" stroke="${C.grid}" stroke-width="2"/>`,
      `<line x1="${PLOT.x}" y1="${plotY(ys[0], lo, hi).toFixed(1)}" x2="${PLOT.x + PLOT.w}" y2="${plotY(ys[0], lo, hi).toFixed(1)}" stroke="${C.grid}" stroke-width="2" stroke-dasharray="8 8"/>`,
      `<path d="${path(pts)}" fill="none" stroke="${up ? C.signal : C.loss}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>`
    ]),
    yLabels: axisLabels([
      { v: money(Math.max(...ys)), y: plotY(Math.max(...ys), lo, hi) },
      { v: money(ys[0]), y: plotY(ys[0], lo, hi) },
      { v: money(Math.min(...ys)), y: plotY(Math.min(...ys), lo, hi) }
    ]),
    xLabels: [chart.a || '', chart.b || '']
  };
}

function payoffLayer(chart) {
  const xs = chart.x;
  const ys = chart.y;
  const [lo, hi] = bounds(ys, true);
  const pts = ys.map((v, i) => [plotX(i, ys.length), plotY(v, lo, hi)]);
  const zeroY = plotY(0, lo, hi);
  const segments = [];
  for (let i = 1; i < pts.length; i += 1) {
    const color = (ys[i - 1] + ys[i]) / 2 >= 0 ? C.signal : C.loss;
    segments.push(`<path d="${path([pts[i - 1], pts[i]])}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round"/>`);
  }
  const spotX = chart.spot ? PLOT.x + ((chart.spot - xs[0]) / (xs[xs.length - 1] - xs[0])) * PLOT.w : null;
  return {
    image: svgImage([
      `<line x1="${PLOT.x}" y1="${zeroY.toFixed(1)}" x2="${PLOT.x + PLOT.w}" y2="${zeroY.toFixed(1)}" stroke="${C.grid}" stroke-width="2"/>`,
      spotX ? `<line x1="${spotX.toFixed(1)}" y1="${PLOT.y}" x2="${spotX.toFixed(1)}" y2="${PLOT.y + PLOT.h}" stroke="${C.muted}" stroke-width="2" stroke-dasharray="8 8"/>` : '',
      ...segments
    ]),
    yLabels: axisLabels([
      { v: '$0', y: zeroY },
      { v: money(Math.max(...ys)), y: plotY(Math.max(...ys), lo, hi) },
      { v: money(Math.min(...ys)), y: plotY(Math.min(...ys), lo, hi) }
    ]),
    xLabels: [`$${xs[0]}`, chart.spot ? `spot $${chart.spot}` : '', `$${xs[xs.length - 1]}`]
  };
}

export default async function handler(req) {
  const url = new URL(req.url);
  const signature = (url.pathname.split('/').pop() || '').replace(/\.png$/, '');
  const payload = url.searchParams.get('d') || '';
  if (!(await verifyChart(payload, signature))) return new Response('Not found', { status: 404 });
  const chart = decodeChart(payload);
  const valid = chart && Array.isArray(chart.y) && chart.y.length >= 2 && (chart.k === 'e' || (chart.k === 'p' && Array.isArray(chart.x) && chart.x.length === chart.y.length));
  if (!valid) return new Response('Bad chart', { status: 400 });
  const layer = chart.k === 'e' ? equityLayer(chart) : payoffLayer(chart);

  return new ImageResponse(
    (
      <div style={{ width: W, height: H, display: 'flex', position: 'relative', background: C.bg, color: C.paper, fontFamily: 'sans-serif' }}>
        <img src={layer.image} width={W} height={H} style={{ position: 'absolute', left: 0, top: 0 }} />
        <div style={{ position: 'absolute', left: 64, top: 48, display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: 44, fontWeight: 700 }}>{String(chart.t || '').slice(0, 60)}</div>
          <div style={{ fontSize: 26, color: C.muted, marginTop: 8 }}>{String(chart.s || '').slice(0, 90)}</div>
        </div>
        {layer.yLabels.map((label) => (
          <div key={`${label.v}-${label.y}`} style={{ position: 'absolute', left: 20, top: label.y - 14, width: 88, display: 'flex', justifyContent: 'flex-end', fontSize: 22, color: C.muted }}>
            {label.v}
          </div>
        ))}
        <div style={{ position: 'absolute', left: PLOT.x, top: PLOT.y + PLOT.h + 18, width: PLOT.w, display: 'flex', justifyContent: 'space-between', fontSize: 22, color: C.muted }}>
          {layer.xLabels.map((label, i) => (
            <div key={`${label}-${i}`} style={{ display: 'flex' }}>{label}</div>
          ))}
        </div>
        <div style={{ position: 'absolute', right: 64, bottom: 28, display: 'flex', fontSize: 20, color: C.muted }}>KAHF Capital · research, not investment advice</div>
      </div>
    ),
    { width: W, height: H, headers: { 'Cache-Control': 'public, max-age=31536000, immutable' } }
  );
}
