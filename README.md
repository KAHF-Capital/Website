# KAHF Capital

The website for KAHF Capital and Kaia, the texting agent that sends a read when dark pool activity on a name clears her filters. Live at [www.kahfcapital.com](https://www.kahfcapital.com).

## Stack

- Next.js 14 (pages router) on Vercel
- Firebase Auth and Firestore
- Stripe Payment Links and webhook for billing
- Vercel Blob for the daily dark pool files and the published reads
- Sendblue (iMessage/SMS) for Kaia's texts, with Twilio as an alternative
- Anthropic for Kaia's replies, Massive (Polygon) for market data

## Pages

| Path | What it is |
| --- | --- |
| `/` | Home |
| `/kaia` | Kaia: chat, phone setup, preferences, alerts, backtests |
| `/wins` | Track record |
| `/pricing` | Plans and checkout |
| `/about`, `/terms`, `/privacy` | Company and legal |
| `/login`, `/signup`, `/forgot-password`, `/account` | Account |
| `/subscribe/success` | Where Stripe sends people after checkout |
| `/ticker/[symbol]` | Per-ticker dark pool summary (listed in the sitemap) |
| `/admin/kaia` | Admin dashboard |

Retired paths (`/kahf-ai`, `/scanner`, `/calculator`, and others) and the old `/kimi` paths are redirected in `next.config.js`.

## Layout

```
pages/          Routes. Page files are thin wrappers around src/pages.
pages/api/      API routes. Kaia's are under pages/api/kaia.
src/            Page components, shared components, auth context.
lib/            Shared server and client code.
lib/kaia/       Kaia: agent, tools, alert engine, messaging, store.
scripts/        Data pipeline and maintenance scripts.
tests/kaia/     Kaia's tests.
docs/kaia/      Kaia's design notes and setup guide.
process-csv.js  Daily ingest: processes the day's trades and publishes reads.
```

## Running it

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3000
```

Other commands:

```bash
npm test               # Kaia's test suite
npm run build          # production build
npm run process-csv    # daily ingest
npm run kaia:seed      # fill the local dev store with sample data
npm run kaia:replay    # replay past signals through the alert engine in dry run
```

Environment variables are listed in `.env.example`. Kaia's still use the `KIMI_` prefix, and her Firestore collections the `kimi_` prefix, from before she was renamed. See `docs/kaia/README.md` for her setup, and `FIREBASE_SETUP.md` for Firebase.
