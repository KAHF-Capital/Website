import crypto from 'crypto';
import { KAIA_CONFIG } from './kaia.config.js';
import { TOOL_DEFINITIONS } from './tools.js';

/** Changes whenever the model would see a different system prompt or tool list. */
export function promptHash() {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ system: KAIA_CONFIG.systemPrompt, tools: TOOL_DEFINITIONS }))
    .digest('hex')
    .slice(0, 16);
}
