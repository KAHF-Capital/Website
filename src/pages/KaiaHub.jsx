import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import {
  CheckCircle2,
  FlaskConical,
  Loader2,
  Send,
  ShieldCheck,
  Smartphone,
  ThumbsDown,
  ThumbsUp
} from 'lucide-react';
import Header from '../components/Header';
import Footer from './Footer';
import QrCode from '../components/kaia/QrCode';
import { fmt, useKaiaApi } from '../components/kaia/useKaiaApi';
import { useAuth } from '../context/AuthContext';

const TABS = [
  { id: 'setup', label: 'Setup' },
  { id: 'chat', label: 'Chat' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'backtests', label: 'Backtests' },
  { id: 'preferences', label: 'Preferences' }
];

const inputCls = 'w-full rounded-lg border border-ink/15 bg-white px-3 py-2 text-sm text-ink focus:border-ink/40 focus:outline-none focus:ring-2 focus:ring-ink/10';
const btnPrimary = 'inline-flex items-center justify-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-signal transition-colors hover:bg-ink/85 disabled:opacity-50';
const btnSecondary = 'inline-flex items-center justify-center gap-2 rounded-full border border-ink/15 bg-white px-4 py-2 text-sm font-semibold text-ink transition-colors hover:border-ink/30 disabled:opacity-50';

function Card({ title, subtitle, children, className = '', action = null }) {
  return (
    <section className={`rounded-2xl border border-ink/10 bg-white p-6 ${className}`}>
      {(title || action) && (
        <div className="mb-5 flex items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-lg font-semibold tracking-tight text-ink">{title}</h2>}
            {subtitle && <p className="mt-1 text-sm leading-relaxed text-ink/55">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

function Notice({ tone = 'error', children }) {
  const cls = tone === 'error' ? 'border-loss/20 bg-loss/[0.06] text-loss' : tone === 'warn' ? 'border-ink/10 bg-ink/[0.04] text-ink/80' : 'border-win/20 bg-win/[0.06] text-win';
  return <div className={`rounded-xl border px-3.5 py-2.5 text-sm ${cls}`}>{children}</div>;
}

// ---------------------------------------------------------------------------
// Setup: phone -> OTP -> consent -> start texting
// ---------------------------------------------------------------------------

function StartTexting({ config }) {
  if (!config.kaiaNumber) {
    return <Notice tone="warn">Kaia&apos;s texting number isn&apos;t configured yet. Your alerts settings are saved and texts start once it&apos;s live.</Notice>;
  }
  return (
    <div className="flex flex-col items-center gap-5 rounded-xl border border-ink/10 bg-paper p-5 text-center md:flex-row md:text-left">
      <div className="hidden rounded-xl border border-ink/10 bg-white p-2 md:block">
        <QrCode value={`${config.smsHref}`} size={148} />
      </div>
      <div className="flex-1">
        <h3 className="font-semibold text-ink">Start texting Kaia</h3>
        <p className="mt-1 text-sm leading-relaxed text-ink/60">
          <span className="hidden md:inline">Scan with your phone camera to open a text to </span>
          <span className="md:hidden">Tap to open a text to </span>
          <span className="font-mono text-ink">{config.kaiaNumber}</span>. Try &quot;$NVDA&quot; or &quot;BT $NVDA&quot;.
        </p>
        <a href={`${config.smsHref}${config.smsHref.includes('?') ? '&' : '?'}body=${encodeURIComponent('Hi Kaia')}`} className={`${btnPrimary} mt-3 md:hidden`}>
          <Smartphone className="h-4 w-4" /> Start texting Kaia
        </a>
      </div>
    </div>
  );
}

function SetupPanel({ api, profile, config, onProfile, onVerified, autoSend = false }) {
  const [phone, setPhone] = useState(profile.suggested_phone || '');
  const [code, setCode] = useState('');
  const [consent, setConsent] = useState(false);
  const [sent, setSent] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [changing, setChanging] = useState(false);
  const [textLine, setTextLine] = useState(config.kaiaNumber || '');
  const verified = profile.sms_enabled && !changing;
  const autoSent = useRef(false);

  const applyCodeResult = (res, { reminded = false } = {}) => {
    if (res.needs_text) {
      if (res.line) setTextLine(res.line);
      onProfile({ ...profile, sendblue_verified: false, pending_phone_masked: res.phone_masked, otp_pending: false });
      setSent(null);
      setError(reminded ? `Send one text to ${res.line || textLine || 'Kaia'} from this phone, then tap the button again.` : '');
      return;
    }
    onProfile({ ...profile, sendblue_verified: true, otp_pending: true, pending_phone_masked: res.phone_masked });
    setSent(res);
    setError('');
    if (res.dev_code) setCode(res.dev_code);
  };

  const sendCode = async (e, { reminded = false } = {}) => {
    if (e?.preventDefault) e.preventDefault();
    const target = phone.trim();
    if (!target) return;
    setBusy(true);
    setError('');
    try {
      const res = await api('/api/kaia/onboarding', { method: 'POST', body: { action: 'send_code', phone: target } });
      applyCodeResult(res, { reminded });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!autoSend || autoSent.current || verified || profile.sendblue_verified === false) return;
    const target = (profile.suggested_phone || '').trim();
    if (!target) return;
    autoSent.current = true;
    if (phone !== target) setPhone(target);
    let cancelled = false;
    (async () => {
      setBusy(true);
      setError('');
      try {
        const res = await api('/api/kaia/onboarding', { method: 'POST', body: { action: 'send_code', phone: target } });
        if (cancelled) return;
        applyCodeResult(res);
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => { cancelled = true; };
  }, [autoSend, profile.suggested_phone, verified, api]);

  const verify = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await api('/api/kaia/onboarding', { method: 'POST', body: { action: 'verify', code, consent, consent_version: config.consent.version } });
      onVerified();
      onProfile(res.profile);
      setDone(res.welcome_dry_run ? 'Verified. Dry run is on, so the welcome text was logged instead of sent.' : 'Verified. Kaia just texted you a welcome message.');
      setChanging(false);
      setSent(null);
      setCode('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleOptOut = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await api('/api/kaia/profile', { method: 'POST', body: { action: profile.opted_out ? 'opt_in' : 'opt_out' } });
      onProfile(res.profile);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (verified) {
  return (
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card title="Your number" subtitle="Kaia texts this number and answers texts from it.">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-6 w-6 text-win" />
          <div>
              <div className="font-mono text-lg text-ink">{profile.phone_masked}</div>
              <div className="mt-0.5 text-xs text-ink/50">
                Opted in {fmt.dateTime(profile.consent_at)} · consent {profile.consent_version}
            </div>
          </div>
          </div>
          {done && <div className="mt-4"><Notice tone="ok">{done}</Notice></div>}
          {profile.opted_out && <div className="mt-4"><Notice tone="warn">Texts are off (you opted out). Turn them back on below or text START.</Notice></div>}
          {error && <div className="mt-4"><Notice>{error}</Notice></div>}
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" className={btnSecondary} onClick={() => setChanging(true)}>
              Change number
              </button>
            <button type="button" className={btnSecondary} onClick={toggleOptOut} disabled={busy}>
              {profile.opted_out ? 'Turn texts back on' : 'Stop all texts'}
            </button>
        </div>
        </Card>
        <Card title="Text Kaia">
          <StartTexting config={config} />
          <p className="mt-4 text-xs leading-relaxed text-ink/50">
            Reply MORE to an alert for details, BT to backtest it, PAUSE to mute alerts for 24h, HELP for help, STOP to cancel.
          </p>
        </Card>
          </div>
    );
  }

  const waitingOnText = profile.sendblue_verified === false && !sent;
  const messageHref = textLine ? `sms:${textLine}?body=${encodeURIComponent('Hi')}` : config.smsHref;

  return (
    <div className="max-w-lg">
      <Card
        title={waitingOnText ? 'Text Kaia from this phone' : sent || profile.otp_pending ? 'Enter your code' : 'Turn on texts'}
        subtitle={waitingOnText
          ? `Send one message to ${textLine || 'Kaia'}. She replies in that thread with a code. Then enter it here.`
          : sent || profile.otp_pending
            ? `The code was texted to ${sent?.phone_masked || profile.pending_phone_masked || 'your phone'}.`
            : 'Enter your mobile number. Kaia texts a code to it.'}
      >
        <form onSubmit={(e) => sendCode(e, { reminded: waitingOnText })} className="space-y-2">
          <label className="block font-mono text-[11px] uppercase tracking-[0.14em] text-ink/50" htmlFor="kaia-phone">
            Your number
          </label>
          <input id="kaia-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="(415) 555-0199" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} required />
          {waitingOnText && messageHref && (
            <a href={messageHref} className={`${btnPrimary} w-full py-3`}>
              <Smartphone className="h-4 w-4" /> Open a text to {textLine || 'Kaia'}
            </a>
          )}
          <button type="submit" className={waitingOnText ? 'text-sm font-semibold text-ink underline decoration-ink/25 underline-offset-2 hover:decoration-ink disabled:opacity-50' : btnPrimary} disabled={busy || !phone.trim()}>
            {busy && !sent ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {waitingOnText ? 'I sent the text' : sent ? 'Resend the code' : 'Text me a code'}
          </button>
          {sent?.dev_code && <p className="font-mono text-xs text-ink/50">dev: {sent.dev_code}</p>}
        </form>

        {(sent || profile.otp_pending) && (
        <form onSubmit={verify} className="mt-5 space-y-4">
          <div>
            <label className="block font-mono text-[11px] uppercase tracking-[0.14em] text-ink/50" htmlFor="kaia-code">
              Code
            </label>
            <input id="kaia-code" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} placeholder="123456" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className={`${inputCls} mt-1.5 w-40 font-mono tracking-widest`} />
          </div>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-ink/10 bg-paper p-4">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 rounded border-ink/30 accent-ink" />
            <span className="text-xs leading-relaxed text-ink/70">
              {config.consent.text}{' '}
              <Link href="/about#sms" onClick={(e) => e.stopPropagation()} className="font-semibold text-ink underline decoration-ink/25 underline-offset-2 hover:decoration-ink">Text terms</Link>
            </span>
          </label>
          <button type="submit" className={`${btnPrimary} w-full py-2.5`} disabled={busy || code.length !== 6 || !consent || !(sent || profile.otp_pending)}>
            {busy && sent ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
            Turn on texts
          </button>
        </form>
        )}
        {error && <div className="mt-4"><Notice>{error}</Notice></div>}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Chat (same thread and memory as texts)
// ---------------------------------------------------------------------------

function ChatPanel({ api }) {
  const [messages, setMessages] = useState([]);
  const [running, setRunning] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rated, setRated] = useState({});
  const endRef = useRef(null);

  const load = useCallback(async () => {
    const res = await api('/api/kaia/chat');
    setMessages(res.messages);
    setRunning(res.running_backtests || []);
  }, [api]);

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, [load]);

  useEffect(() => {
    if (!running.length) return undefined;
    const t = setInterval(() => load().catch(() => {}), 3000);
    return () => clearInterval(t);
  }, [running.length, load]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  const send = async (value) => {
    const body = (value ?? text).trim();
    if (!body || busy) return;
    setBusy(true);
    setError('');
    setText('');
    setMessages((m) => [...m, { id: `pending_${Date.now()}`, direction: 'inbound', channel: 'web', body, at: new Date().toISOString(), pending: true }]);
    try {
      const res = await api('/api/kaia/chat', { method: 'POST', body: { text: body, client_id: `${Date.now()}-${Math.random().toString(36).slice(2)}` } });
      setMessages(res.messages);
      setRunning(res.running_backtests || []);
    } catch (err) {
      setError(err.message);
      await load().catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const rate = async (id, rating) => {
    setRated((r) => ({ ...r, [id]: rating }));
    await api('/api/kaia/chat', { method: 'POST', body: { action: 'feedback', message_id: id, rating } }).catch(() => {});
  };

                        return (
    <Card title="Chat with Kaia" subtitle="One conversation and memory across iMessage, SMS and the web.">
      <div className="flex h-[520px] flex-col">
        <div className="flex-1 space-y-3 overflow-y-auto rounded-xl bg-paper p-4">
          {!messages.length && <p className="py-16 text-center text-sm text-ink/50">Ask about a ticker ($NVDA), reply MORE to an alert, or type BT $CSX to compare structures.</p>}
          {messages.map((m) => {
            const mine = m.direction === 'inbound';
            return (
              <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                <div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${mine ? 'rounded-br-sm bg-ink text-paper' : 'rounded-bl-sm border border-ink/10 bg-white text-ink'} ${m.pending ? 'opacity-60' : ''}`}>
                              {m.body}
                  {!mine && (m.charts || []).map((src) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={src} src={src.replace(/^https?:\/\/[^/]+/, '')} alt="Chart" loading="lazy" className="mt-2 block w-full max-w-md rounded-lg border border-ink/10" />
                  ))}
                  {m.related_backtest_id && !mine && (
                    <Link href={`/kaia/backtests/${m.related_backtest_id}`} className="mt-1.5 block text-xs font-semibold text-ink underline decoration-ink/25 underline-offset-2 hover:decoration-ink">
                      Open results
                                  </Link>
                              )}
                            </div>
                <div className="mt-1 flex items-center gap-2 px-1 font-mono text-[10px] uppercase tracking-[0.12em] text-ink/40">
                  <span>
                    {m.channel}
                    {m.kind && m.kind !== 'reply' && m.kind !== 'user' ? ` · ${m.kind}` : ''} · {fmt.dateTime(m.at)}
                    {m.dry_run ? ' · dry run' : ''}
                            </span>
                  {!mine && m.kind === 'reply' && (
                    <span className="inline-flex gap-1 normal-case">
                      <button type="button" aria-label="Helpful" onClick={() => rate(m.id, 'up')} className={rated[m.id] === 'up' ? 'text-win' : 'hover:text-ink/70'}>
                        <ThumbsUp className="h-3 w-3" />
                      </button>
                      <button type="button" aria-label="Not helpful" onClick={() => rate(m.id, 'down')} className={rated[m.id] === 'down' ? 'text-loss' : 'hover:text-ink/70'}>
                        <ThumbsDown className="h-3 w-3" />
                      </button>
                    </span>
                  )}
                </div>
                          </div>
                        );
          })}
          {busy && (
            <div className="flex items-center gap-2 text-xs text-ink/50">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Kaia is typing…
            </div>
          )}
          {running.length > 0 && !busy && (
            <div className="flex items-center gap-2 text-xs text-ink/50">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Backtest running, results will appear here.
                  </div>
          )}
          <div ref={endRef} />
        </div>
        {error && <div className="mt-2"><Notice>{error}</Notice></div>}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {['MORE', 'BT $NVDA', '$CSX dark pool', 'what are my settings?'].map((q) => (
            <button key={q} type="button" onClick={() => send(q)} disabled={busy} className="rounded-full border border-ink/10 bg-white px-3 py-1 font-mono text-[11px] text-ink/65 transition-colors hover:border-ink/25 hover:text-ink">
              {q}
            </button>
          ))}
        </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
            send();
          }}
          className="mt-2 flex gap-2"
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Text Kaia…" className={inputCls} maxLength={2000} />
          <button type="submit" className={btnPrimary} disabled={busy || !text.trim()}>
            <Send className="h-4 w-4" /> Send
                    </button>
                  </form>
                </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Alerts and backtests
// ---------------------------------------------------------------------------

export function structureName(s) {
  return s === 'call' ? 'Long call' : s === 'put' ? 'Long put' : s === 'straddle' ? 'ATM straddle' : s || '—';
}

function ReturnPill({ value }) {
  if (typeof value !== 'number') return <span className="text-ink/35">—</span>;
  return <span className={`font-mono ${value >= 0 ? 'text-win' : 'text-loss'}`}>{fmt.pct(value, 2, true)}</span>;
}

function AlertsPanel({ api }) {
  const router = useRouter();
  const [alerts, setAlerts] = useState(null);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(null);

  useEffect(() => {
    api('/api/kaia/alerts')
      .then((res) => setAlerts(res.alerts))
      .catch((err) => setError(err.message));
  }, [api]);

  const backtest = async (alertId) => {
    setRunning(alertId);
    setError('');
    try {
      const res = await api('/api/kaia/backtests', { method: 'POST', body: { config: { alert_id: alertId } } });
      router.push(`/kaia/backtests/${res.job_id}`);
    } catch (err) {
      setError(err.message);
      setRunning(null);
    }
  };

  return (
    <Card title="Alert history" subtitle="Every alert traces to a KAHF backend signal. Forward returns fill in after T+1 and T+5 trading days.">
      {error && <div className="mb-3"><Notice>{error}</Notice></div>}
      {!alerts ? (
        <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-ink/35" /></div>
      ) : !alerts.length ? (
        <p className="py-10 text-center text-sm text-ink/50">No alerts yet. They&apos;ll show up here as Kaia texts them.</p>
                ) : (
                  <div className="divide-y divide-ink/10">
          {alerts.map((a) => (
            <div key={a.alert_id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/kaia/alerts/${encodeURIComponent(a.alert_id)}`} className="text-xl font-semibold tracking-tight text-ink transition-colors hover:text-ink/60">
                    ${a.ticker}
                  </Link>
                  <span className="font-mono text-[11px] text-ink/45">{fmt.date(a.signal_date)} · sent {fmt.dateTime(a.sent_at)}</span>
                  {a.status === 'retracted' && <span className="rounded bg-loss/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-loss">Retracted</span>}
                  {a.digest && <span className="rounded bg-ink/5 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ink/60">Digest</span>}
                            </div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink/55 [&_b]:font-medium [&_b]:text-ink">
                  {a.notional ? <span>Notional <b>{fmt.usd(a.notional)}</b></span> : null}
                  {a.volume_ratio ? <span>Volume <b>{a.volume_ratio.toFixed(1)}x</b> 7-day avg</span> : null}
                  {a.structure ? <span>Read <b>{structureName(a.structure)}{a.strike ? ` $${a.strike}` : ''}</b>{a.hit_rate ? ` · ${a.hit_rate}% hit rate` : ''}</span> : null}
                  <span>T+1d <ReturnPill value={a.forward_returns?.t1d?.return_pct} /></span>
                  <span>T+5d <ReturnPill value={a.forward_returns?.t5d?.return_pct} /></span>
                            </div>
                          </div>
              <div className="flex shrink-0 gap-2">
                {a.backtest_job_id && (
                  <Link href={`/kaia/backtests/${a.backtest_job_id}`} className={btnSecondary}>
                    Results
                  </Link>
                )}
                <button type="button" className={btnPrimary} onClick={() => backtest(a.alert_id)} disabled={running === a.alert_id}>
                  {running === a.alert_id ? <Loader2 className="h-4 w-4 animate-spin" /> : <FlaskConical className="h-4 w-4" />}
                              Backtest this
                            </button>
                          </div>
                        </div>
          ))}
                  </div>
                )}
    </Card>
  );
}

function BacktestsPanel({ api }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api('/api/kaia/backtests')
      .then((res) => setRows(res.backtests))
      .catch((err) => setError(err.message));
  }, [api]);
  return (
    <Card title="Your backtests" subtitle="Text BT $TICKER, reply BT to an alert, or ask Kaia to compare structures.">
      {error && <Notice>{error}</Notice>}
      {!rows ? (
        <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-ink/35" /></div>
      ) : !rows.length ? (
        <p className="py-10 text-center text-sm text-ink/50">No backtests yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left font-mono text-[10px] uppercase tracking-[0.14em] text-ink/40 [&_th]:font-normal">
              <tr>
                <th className="py-2 pr-3">Ticker</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Top structure</th>
                <th className="py-2 pr-3 text-right">Sharpe</th>
                <th className="py-2 pr-3 text-right">Win rate</th>
                <th className="py-2 pr-3">Source</th>
                <th className="py-2">Run</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/10">
              {rows.map((b) => (
                <tr key={b.id} className="transition-colors hover:bg-paper">
                  <td className="py-2.5 pr-3 font-semibold">
                    <Link href={`/kaia/backtests/${b.id}`} className="hover:text-ink/60">${b.ticker}</Link>
                  </td>
                  <td className="py-2 pr-3 capitalize">{b.status}</td>
                  <td className="py-2 pr-3">{b.summary_metrics?.label || '—'}</td>
                  <td className="py-2 pr-3 text-right font-mono">{b.summary_metrics?.sharpe ?? '—'}</td>
                  <td className="py-2 pr-3 text-right font-mono">{typeof b.summary_metrics?.win_rate === 'number' ? `${b.summary_metrics.win_rate}%` : '—'}</td>
                  <td className="py-2 pr-3 text-ink/55">{b.source.replace('_', ' ')}</td>
                  <td className="py-2 text-ink/55">{fmt.dateTime(b.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
              </div>
            )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Preferences
// ---------------------------------------------------------------------------

function Toggle({ checked, onChange, label, hint }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-ink/10 p-3.5 transition-colors hover:border-ink/20">
      <span>
        <span className="block text-sm font-semibold text-ink">{label}</span>
        {hint && <span className="mt-0.5 block text-xs leading-relaxed text-ink/50">{hint}</span>}
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 shrink-0 rounded border-ink/30 accent-ink" />
                    </label>
  );
}

const tickersToText = (list) => (list || []).join(', ');
const textToTickers = (s) => [...new Set(String(s || '').split(/[\s,]+/).map((t) => t.replace(/^\$/, '').trim().toUpperCase()).filter(Boolean))];

function PreferencesPanel({ api, profile, config, onProfile }) {
  const p = profile.preferences;
  const [form, setForm] = useState(() => ({
    mode: p.watchlist.mode,
    tickers: tickersToText(p.watchlist.tickers),
    sectors: p.watchlist.sectors || [],
    muted: tickersToText(p.watchlist.muted),
    minNotionalM: p.min_notional ? Math.round(p.min_notional / 1e6) : 0,
    timezone: profile.timezone,
    quiet: p.quiet_hours,
    marketHoursOnly: p.market_hours_only,
    maxPerDay: p.max_alerts_per_day,
    digest: p.digest,
    brief: p.brief || { enabled: false, time: '07:30' },
    pauseUntil: profile.paused_until ? profile.paused_until.slice(0, 10) : ''
  }));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  const save = async (e) => {
    e?.preventDefault();
    setBusy(true);
    setError('');
    setStatus('');
    const oldMuted = new Set(p.watchlist.muted || []);
    const newMuted = new Set(textToTickers(form.muted));
    try {
      const res = await api('/api/kaia/profile', {
        method: 'POST',
        body: {
          action: 'update_preferences',
          preferences: {
            watchlist_mode: form.mode,
            set_tickers: textToTickers(form.tickers),
            set_sectors: form.sectors,
            mute_tickers: [...newMuted].filter((t) => !oldMuted.has(t)),
            unmute_tickers: [...oldMuted].filter((t) => !newMuted.has(t)),
            min_notional: Number(form.minNotionalM || 0) * 1e6,
            timezone: form.timezone,
            quiet_hours: form.quiet,
            market_hours_only: form.marketHoursOnly,
            max_alerts_per_day: Number(form.maxPerDay),
            digest: { enabled: form.digest.enabled, interval_minutes: Number(form.digest.interval_minutes) },
            brief: { enabled: form.brief.enabled, time: form.brief.time },
            paused_until: form.pauseUntil ? new Date(`${form.pauseUntil}T23:59:00`).toISOString() : null
          }
        }
      });
      onProfile(res.profile);
      setStatus('Saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-5">
      <Card title="Watchlist" subtitle="Which backend signals reach your phone. These are delivery filters; they don't change what counts as a signal.">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            {[
              ['all', 'Every signal'],
              ['custom', 'Only my tickers and sectors']
            ].map(([v, label]) => (
              <label key={v} className="flex items-center gap-2 text-sm text-ink/80">
                <input type="radio" name="mode" checked={form.mode === v} onChange={() => set({ mode: v })} className="accent-ink" /> {label}
                    </label>
            ))}
                  </div>
                  <div>
            <label className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink/50">Tickers</label>
            <input value={form.tickers} onChange={(e) => set({ tickers: e.target.value })} placeholder="NVDA, AAPL, CSX" className={`${inputCls} mt-1`} disabled={form.mode !== 'custom'} />
          </div>
          <div className="md:col-span-2">
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink/50">Sectors</span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {config.sectors.map((s) => {
                const on = form.sectors.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    disabled={form.mode !== 'custom'}
                    onClick={() => set({ sectors: on ? form.sectors.filter((x) => x !== s) : [...form.sectors, s] })}
                    className={`rounded-full border px-3 py-1 text-xs ${on ? 'border-ink bg-ink text-paper' : 'border-ink/15 text-ink/55 hover:text-ink'} disabled:opacity-40`}
                  >
                    {s}
                  </button>
                );
              })}
                  </div>
          </div>
                  <div>
            <label className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink/50">Muted tickers</label>
            <input value={form.muted} onChange={(e) => set({ muted: e.target.value })} placeholder="TSLA" className={`${inputCls} mt-1`} />
                  </div>
          <div>
            <label className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink/50">Minimum notional ($M)</label>
            <input type="number" min="0" step="50" value={form.minNotionalM} onChange={(e) => set({ minNotionalM: e.target.value })} className={`${inputCls} mt-1`} />
                </div>
        </div>
      </Card>

      <Card title="When Kaia texts">
        <div className="grid gap-4 md:grid-cols-2">
                    <div>
            <label className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink/50">Timezone</label>
            <select value={form.timezone} onChange={(e) => set({ timezone: e.target.value })} className={`${inputCls} mt-1`}>
              {[...new Set([form.timezone, ...config.timezones])].map((tz) => (
                <option key={tz} value={tz}>
                  {tz.replace('_', ' ')}
                </option>
              ))}
            </select>
                    </div>
                      <div>
            <label className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink/50">Max alerts per day</label>
            <input type="number" min={config.bounds.maxAlertsPerDay.min} max={config.bounds.maxAlertsPerDay.max} value={form.maxPerDay} onChange={(e) => set({ maxPerDay: e.target.value })} className={`${inputCls} mt-1`} />
                      </div>
          <div className="space-y-2">
            <Toggle checked={form.quiet.enabled} onChange={(v) => set({ quiet: { ...form.quiet, enabled: v } })} label="Quiet hours" hint="No alerts overnight, in your timezone." />
            {form.quiet.enabled && (
              <div className="flex items-center gap-2 text-sm">
                <input type="time" value={form.quiet.start} onChange={(e) => set({ quiet: { ...form.quiet, start: e.target.value } })} className={inputCls} />
                <span className="text-ink/50">to</span>
                <input type="time" value={form.quiet.end} onChange={(e) => set({ quiet: { ...form.quiet, end: e.target.value } })} className={inputCls} />
                    </div>
                  )}
                </div>
          <div className="space-y-2">
            <Toggle checked={form.digest.enabled} onChange={(v) => set({ digest: { ...form.digest, enabled: v } })} label="Digest mode" hint="Bundle alerts into one text every N minutes." />
            {form.digest.enabled && (
              <div className="flex items-center gap-2 text-sm">
                <span className="text-ink/50">Every</span>
                <input type="number" min={config.bounds.digestInterval.min} max={config.bounds.digestInterval.max} value={form.digest.interval_minutes} onChange={(e) => set({ digest: { ...form.digest, interval_minutes: e.target.value } })} className={`${inputCls} w-24`} />
                <span className="text-ink/50">minutes</span>
                      </div>
            )}
                  </div>
          <div className="space-y-2">
            <Toggle checked={form.brief.enabled} onChange={(v) => set({ brief: { ...form.brief, enabled: v } })} label="Morning brief" hint="One text on trading days: the most unusual names, what cleared, and your paper trades." />
            {form.brief.enabled && (
              <div className="flex items-center gap-2 text-sm">
                <span className="text-ink/50">At</span>
                <input type="time" value={form.brief.time} onChange={(e) => set({ brief: { ...form.brief, time: e.target.value } })} className={`${inputCls} w-32`} />
                <span className="text-ink/50">your time</span>
              </div>
            )}
          </div>
          <Toggle checked={form.marketHoursOnly} onChange={(v) => set({ marketHoursOnly: v })} label="Market hours only" hint="Weekdays 9:30am-4pm ET." />
                      <div>
            <label className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink/50">Pause alerts until</label>
            <div className="mt-1 flex gap-2">
              <input type="date" value={form.pauseUntil} onChange={(e) => set({ pauseUntil: e.target.value })} className={inputCls} />
              {form.pauseUntil && (
                <button type="button" className={btnSecondary} onClick={() => set({ pauseUntil: '' })}>
                  Resume
                </button>
              )}
                      </div>
                      </div>
                  </div>
      </Card>

      {error && <Notice>{error}</Notice>}
      <div className="flex items-center gap-3">
        <button type="submit" className={btnPrimary} disabled={busy}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save preferences
        </button>
        {status && <span className="text-sm font-semibold text-win">{status}</span>}
                </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function KaiaHub() {
  const router = useRouter();
  const { api, ready, signedIn, devBypass, user } = useKaiaApi();
  const { hasActiveSubscription, refreshUserData } = useAuth();
  const subscribed = Boolean(user) && hasActiveSubscription();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [confirmPhone, setConfirmPhone] = useState(false);
  const claimStarted = useRef(null);
  const refreshRef = useRef(refreshUserData);
  refreshRef.current = refreshUserData;
  const tab = TABS.some((t) => t.id === router.query.tab) ? router.query.tab : null;
  const sessionId = router.isReady && typeof router.query.session_id === 'string' ? router.query.session_id : null;
  const fromCheckout = Boolean(sessionId || confirmPhone || router.query.confirm === '1');

  const load = useCallback(async () => {
    try {
      setData(await api('/api/kaia/profile'));
    } catch (err) {
      setError(err.message);
    }
  }, [api]);

  useEffect(() => {
    if (!ready || !signedIn || !router.isReady) return undefined;
    let cancelled = false;
    (async () => {
      try {
        if (sessionId && claimStarted.current !== sessionId) {
          claimStarted.current = sessionId;
          setConfirmPhone(true);
          await api('/api/claim-subscription', { method: 'POST', body: { sessionId } });
          await refreshRef.current();
          const nextQuery = { ...router.query, tab: 'setup' };
          delete nextQuery.session_id;
          router.replace({ pathname: '/kaia', query: nextQuery }, undefined, { shallow: true });
        }
        if (!cancelled) await load();
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
          await load();
        }
      }
    })();
    return () => { cancelled = true; };
  }, [ready, signedIn, router.isReady, sessionId, load, api, router]);

  const active = tab || (fromCheckout || (data && !data.profile.sms_enabled) ? 'setup' : 'chat');
  const setTab = (id) => router.replace({ pathname: '/kaia', query: { ...router.query, tab: id } }, undefined, { shallow: true });
  const onProfile = useCallback((profile) => setData((d) => ({ ...d, profile })), []);
  const statusPill = useMemo(() => {
    if (!data) return null;
    const p = data.profile;
    if (!p.sms_enabled) return ['Phone not connected', 'bg-ink/5 text-ink/70'];
    if (p.opted_out) return ['Texts off', 'bg-ink/5 text-ink/70'];
    if (p.paused_until) return [`Paused until ${fmt.dateTime(p.paused_until)}`, 'bg-ink/5 text-ink/70'];
    return [`Texting ${p.phone_masked}`, 'bg-signal/50 text-ink'];
  }, [data]);

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <Head>
        <title>Kaia · KAHF Capital</title>
        <meta name="robots" content="noindex" />
      </Head>
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-20 pt-12">
        <div className="mb-8">
          <h1 className="text-4xl font-semibold tracking-[-0.03em] text-ink sm:text-5xl">{data && !data.profile.sms_enabled ? 'Turn on texts' : 'Your Kaia'}</h1>
          {data && !data.profile.sms_enabled && (
            <p className="mt-3 max-w-lg text-ink/60">You&apos;re in the right place. This is the only step left.</p>
          )}
          {statusPill && data?.profile.sms_enabled && <span className={`mt-4 inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${statusPill[1]}`}>{statusPill[0]}</span>}
        </div>

        {devBypass && (
          <div className="mb-4">
            <Notice tone="warn">Development mode: acting as a local dev user. Production requires signing in.</Notice>
          </div>
        )}

        {!ready ? (
          <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-ink/35" /></div>
        ) : !signedIn ? (
          <Card className="max-w-lg">
            <h2 className="text-3xl font-semibold tracking-tight text-ink">{fromCheckout ? 'Sign in to turn on texts' : 'Sign in to use Kaia'}</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink/65">
              {fromCheckout ? 'Use the email from checkout. Next you send one text from your phone.' : 'Create an account, then subscribe. After checkout you come back here.'}
            </p>
            <div className="mt-6 flex flex-col gap-2 sm:flex-row">
              <Link href={`/signup?redirect=${encodeURIComponent(`/kaia?tab=setup${sessionId ? `&session_id=${sessionId}` : ''}`)}`} className={btnPrimary}>Create account</Link>
              <Link href={`/login?redirect=${encodeURIComponent(`/kaia?tab=setup${sessionId ? `&session_id=${sessionId}` : ''}`)}`} className={btnSecondary}>Sign in</Link>
            </div>
          </Card>
        ) : error ? (
          <Notice>{error}</Notice>
        ) : !data ? (
          <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-ink/35" /></div>
        ) : (
          <>
            {!(data && !data.profile.sms_enabled) && user && !subscribed && (
              <div className="mb-8 flex flex-col items-start justify-between gap-3 rounded-2xl bg-ink px-5 py-4 text-paper sm:flex-row sm:items-center">
                <p className="text-sm text-paper/80">
                  <span className="font-semibold text-paper">Her texts come with a subscription.</span>{' '}
                  You’re signed in. After checkout, connect your phone and she writes when a read clears.
                </p>
                <Link href="/pricing" className="inline-flex shrink-0 items-center rounded-full bg-signal px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-white">Subscribe</Link>
              </div>
            )}
            {data.profile.sms_enabled && (
            <nav className="mb-8 flex gap-7 overflow-x-auto border-b border-ink/10" role="tablist" aria-label="Kaia sections">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active === t.id}
                  onClick={() => setTab(t.id)}
                  className={`-mb-px whitespace-nowrap border-b-2 pb-3 text-sm font-medium transition-colors ${active === t.id ? 'border-ink text-ink' : 'border-transparent text-ink/50 hover:text-ink'}`}
                >
                  {t.label}
                </button>
              ))}
            </nav>
            )}
            {active === 'setup' && <SetupPanel api={api} profile={data.profile} config={data.config} onProfile={onProfile} onVerified={() => setTab('setup')} autoSend={fromCheckout} />}
            {active === 'chat' && <ChatPanel api={api} />}
            {active === 'alerts' && <AlertsPanel api={api} />}
            {active === 'backtests' && <BacktestsPanel api={api} />}
            {active === 'preferences' && <PreferencesPanel api={api} profile={data.profile} config={data.config} onProfile={onProfile} />}
            {data.profile.sms_enabled && <p className="mt-10 max-w-3xl text-xs leading-relaxed text-ink/45">{data.config.disclaimers.onboarding}</p>}
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}
