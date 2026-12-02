// GET|POST /api/kaia/jobs/tick  (cron: Authorization: Bearer <CRON_SECRET>)
// Drains inbound jobs, polls backend signals, sends due digests, sweeps stuck
// backtests, records forward returns and checks global spend.

import { allowMethods, requireCron, sendError } from '../../../../lib/kaia/auth.js';
import { runTick } from '../../../../lib/kaia/jobs.js';

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  try {
    requireCron(req);
    const source = req.query?.source === 'publisher' ? 'publisher' : 'schedule';
    return res.status(200).json(await runTick({ source }));
  } catch (err) {
    return sendError(res, err);
  }
}
