// Recent Massive headlines for one ticker, checked once before an alert goes out.
// A cash buyout at or below the suggested call or straddle strike replaces that read.

import { addDays } from './runtime.js';

const API_BASE = 'https://api.massive.com';
const DEAL = /\b(acquir\w*|acquisition|buyout|bought out|merger)\b/i;
const OTHER = /\b(fda|complete response letter|\bcrl\b|bankruptcy|chapter 11|secondary offering)\b/i;
const SHARE = /\$\s*(\d{1,5}(?:\.\d{1,2})?)\s*(?:per share|a share|\/share)/gi;

function blob(article) {
  return [article?.title, article?.description, ...(article?.keywords || [])].filter(Boolean).join(' ');
}

/** Upfront cash per share. Ignores a deal size in billions and a contingent "up to" amount. */
export function cashDealPrice(text) {
  const body = String(text || '');
  if (!DEAL.test(body)) return null;
  const prices = [];
  for (const match of body.matchAll(SHARE)) {
    const before = body.slice(Math.max(0, match.index - 48), match.index);
    if (/\bup to\b|\bcontingent\b/i.test(before)) continue;
    const price = Number(match[1]);
    if (price > 0) prices.push(price);
  }
  return prices.length ? prices[0] : null;
}

function score(article) {
  const text = blob(article);
  if (cashDealPrice(text) != null) return 3;
  if (DEAL.test(text)) return 2;
  if (OTHER.test(text)) return 1;
  return 0;
}

function inWindow(published, signalDate) {
  const day = String(published || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{4}-\d{2}-\d{2}$/.test(signalDate || '')) return false;
  return day >= addDays(signalDate, -7) && day <= addDays(signalDate, 2);
}

function money(value) {
  return Number.isInteger(value) ? String(value) : String(value);
}

function clip(text, max) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trim()}…`;
}

/**
 * The one headline worth putting on the alert, if any.
 * A call or straddle struck at or above a cash deal is withheld.
 */
export function readHeadline(signal, articles) {
  const ranked = (articles || [])
    .filter((article) => inWindow(article.published, signal?.date))
    .map((article) => ({ article, score: score(article) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || String(b.article.published).localeCompare(String(a.article.published)));
  const best = ranked[0]?.article;
  if (!best) return null;
  const price = cashDealPrice(blob(best));
  const strike = Number(signal?.strike);
  const structure = String(signal?.structure || '').toLowerCase();
  const aboveDeal = price != null
    && Number.isFinite(strike)
    && (structure === 'call' || structure === 'straddle')
    && strike >= price;
  const publisher = best.publisher || 'Headline';
  let sentence = `${publisher}: ${clip(best.title, 110)}.`;
  if (aboveDeal) {
    const name = structure === 'straddle' ? 'straddle' : 'call';
    sentence += ` Cash deal is $${money(price)} a share, so the $${money(strike)} ${name} is above the deal and is not the read.`;
  } else if (price != null) {
    sentence += ` Cash deal is $${money(price)} a share.`;
  }
  return {
    sentence,
    dealPrice: price,
    withhold: aboveDeal,
    publisher,
    title: best.title
  };
}

/** Copy of the signal with the headline attached, and the structure removed when the deal caps it. */
export function applyHeadline(signal, articles) {
  const note = readHeadline(signal, articles);
  if (!note) return { ...signal, headline_checked: true };
  const next = { ...signal, headline: note.sentence, headline_checked: true };
  if (note.withhold) {
    next.structure_withheld = signal.structure;
    next.deal_price = note.dealPrice;
    next.structure = null;
  }
  return next;
}

export async function fetchRecentHeadlines(ticker) {
  const key = process.env.POLYGON_API_KEY;
  const symbol = String(ticker || '').trim().toUpperCase();
  if (!key || !symbol) return [];
  const url = `${API_BASE}/v2/reference/news?ticker=${encodeURIComponent(symbol)}&limit=10&order=desc&sort=published_utc&apiKey=${encodeURIComponent(key)}`;
  const response = await fetch(url);
  if (!response.ok) return [];
  const data = await response.json();
  return (data.results || []).map((row) => ({
    title: row.title || '',
    description: row.description || '',
    keywords: Array.isArray(row.keywords) ? row.keywords : [],
    published: row.published_utc || '',
    publisher: row.publisher?.name || null
  }));
}
