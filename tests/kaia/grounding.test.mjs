import test from 'node:test';
import assert from 'node:assert/strict';
import { ScriptedLlm, TestClock, classifyResponse, createUser, isClassifyCall, isSummaryCall, setup, textResponse, toolUseResponse } from './helpers.mjs';
import { extractClaims, findUngrounded } from '../../lib/kaia/grounding.js';
import { handleAgentTurn } from '../../lib/kaia/agent.js';
import { getConversation, listUserMessages, queryEvents } from '../../lib/kaia/store.js';

test('figures are read with their units; dates, times, small counts, and contract tickers are skipped', () => {
  const claims = extractClaims('$NVDA printed $630M on Dec 1 at 10:42, 3.0x volume, IV 21% vs 28% realized. Top 3 names. O:AAPL261231C00350000 expires 2026-12-31. Trade #3.');
  assert.deepEqual(claims.map((c) => c.raw), ['$630M', '3.0x', '21%', '28%']);
});

test('figures match their sources after rounding and unit changes; invented ones do not', () => {
  const sources = [JSON.stringify({ notional_usd: 630282815.82, volume_ratio: 3.02, implied_volatility: 0.2133, realized: 0.2752, iv_minus_realized_20: -0.0619 })];
  assert.deepEqual(findUngrounded('$630M, 3.0x, IV 21% vs 28% realized, 6 points below.', sources), []);
  assert.deepEqual(findUngrounded('The 45 strike is $412 with a 61% hit rate.', sources), ['45', '$412', '61%']);
});

function printsLlm({ fixOnRetry }) {
  return new ScriptedLlm((req) => {
    if (isClassifyCall(req)) return classifyResponse('market_question');
    if (isSummaryCall(req)) return textResponse('Asks about $NVDA.');
    const last = req.messages[req.messages.length - 1];
    if (typeof last.content === 'string' && last.content.includes('<grounding_check>')) {
      return textResponse(fixOnRetry ? '$NVDA printed $1480M off-exchange.' : '$NVDA printed $1480M off-exchange and should run to $412.');
    }
    if (Array.isArray(last.content) && last.content[0]?.type === 'tool_result') return textResponse('$NVDA printed $1480M off-exchange and should run to $412.');
    return toolUseResponse('get_recent_dark_pool_prints', { ticker: 'NVDA' });
  });
}

test('a reply with an invented figure goes back to the model once and the fix is sent', async () => {
  setup({ clock: new TestClock('2026-11-05T15:00:00Z'), llm: printsLlm({ fixOnRetry: true }) });
  await createUser();
  await handleAgentTurn({ userId: 'user_a', text: 'NVDA dark pool?', channel: 'web' });
  const reply = (await listUserMessages('user_a')).find((m) => m.direction === 'outbound');
  assert.equal(reply.body, '$NVDA printed $1480M off-exchange.');
  const [retry] = await queryEvents({ types: 'grounding_retry' });
  assert.deepEqual(retry.properties.still_ungrounded, []);
  assert.ok(!(await getConversation('user_a')).flagged);
});

test('a figure still unsupported after the retry flags the conversation for review', async () => {
  setup({ clock: new TestClock('2026-11-05T15:00:00Z'), llm: printsLlm({ fixOnRetry: false }) });
  await createUser();
  await handleAgentTurn({ userId: 'user_a', text: 'NVDA dark pool?', channel: 'web' });
  const conversation = await getConversation('user_a');
  assert.equal(conversation.flagged, true);
  assert.ok(conversation.flag_reasons.includes('ungrounded_numbers'));
});

test('tool calls in one response run together and come back in the order asked', async () => {
  let seen = null;
  const llm = new ScriptedLlm((req) => {
    if (isClassifyCall(req)) return classifyResponse('settings');
    if (isSummaryCall(req)) return textResponse('Ranks by win rate.');
    const last = req.messages[req.messages.length - 1];
    if (Array.isArray(last.content) && last.content[0]?.type === 'tool_result') {
      seen = last.content.map((b) => [b.tool_use_id, Boolean(b.is_error)]);
      return textResponse('Saved.');
    }
    return {
      content: [
        { type: 'tool_use', id: 'tu_a', name: 'get_preferences', input: {} },
        { type: 'tool_use', id: 'tu_b', name: 'update_playbook', input: { rank_by: 'win_rate' } },
        { type: 'tool_use', id: 'tu_c', name: 'get_playbook', input: {} }
      ],
      usage: { input_tokens: 700, output_tokens: 30 },
      stopReason: 'tool_use'
    };
  });
  setup({ clock: new TestClock('2026-11-05T15:00:00Z'), llm });
  await createUser();
  await handleAgentTurn({ userId: 'user_a', text: 'rank my backtests by win rate', channel: 'web' });
  assert.deepEqual(seen, [['tu_a', false], ['tu_b', false], ['tu_c', false]]);
});
