import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ScriptedLlm,
  TestClock,
  classifyResponse,
  createUser,
  inbound,
  isClassifyCall,
  isReactionCall,
  setup,
  textResponse
} from './helpers.mjs';
import { SendblueProvider } from '../../lib/kaia/messaging/sendblue.js';
import { chooseReaction, chooseReactionRules, normalizeReaction, reactToInbound } from '../../lib/kaia/reactions.js';
import { setLlmProviderForTests } from '../../lib/kaia/llm.js';
import { processInbound } from '../../lib/kaia/inbound.js';
import { queryEvents } from '../../lib/kaia/store.js';

test('normalizeReaction accepts one tapback and rejects everything else', () => {
  assert.equal(normalizeReaction('love'), 'love');
  assert.equal(normalizeReaction(' Love '), null);
  assert.equal(normalizeReaction('question'), 'question');
  assert.equal(normalizeReaction('🔥'), '🔥');
  assert.equal(normalizeReaction('👍🏽'), '👍🏽');
  assert.equal(normalizeReaction('\u2764'), '\u2764\uFE0F');
  assert.equal(normalizeReaction('\u2764\uFE0F'), '\u2764\uFE0F');
  assert.equal(normalizeReaction('🔥🔥'), null);
  assert.equal(normalizeReaction('hello🔥'), null);
  assert.equal(normalizeReaction('-love'), null);
  assert.equal(normalizeReaction('null'), null);
  assert.equal(normalizeReaction(null), null);
  assert.equal(normalizeReaction(''), null);
});

test('rules tap back short social texts and skip questions and commands', () => {
  assert.equal(chooseReactionRules('thanks, that was perfect'), 'love');
  assert.equal(chooseReactionRules('lol'), 'laugh');
  assert.equal(chooseReactionRules('got it'), 'like');
  assert.equal(chooseReactionRules('wow'), 'emphasize');
  assert.equal(chooseReactionRules('what did $NVDA print?'), null);
  assert.equal(chooseReactionRules('BT $NVDA'), null);
  assert.equal(chooseReactionRules('MORE'), null);
});

test('an explicit null from the model is left alone', async () => {
  const llm = new ScriptedLlm(() => textResponse('{"reaction": null}'));
  setup({ llm });
  assert.equal(await chooseReaction({ text: 'thanks so much' }), null);
});

test('a broken model response falls back to the rules', async () => {
  const llm = new ScriptedLlm(() => textResponse('not json'));
  setup({ llm });
  assert.equal(await chooseReaction({ text: 'thanks' }), 'love');
});

test('with no model, short thanks still gets a heart', async () => {
  setLlmProviderForTests(null);
  assert.equal(await chooseReaction({ text: 'thank you' }), 'love');
  assert.equal(await chooseReaction({ text: 'what is $AAPL doing?' }), null);
});

function recordingSendblue() {
  return {
    name: 'sendblue',
    channel: 'imessage',
    reactions: [],
    sent: [],
    async sendTypingIndicator() {
      return true;
    },
    async sendReaction({ messageHandle, reaction }) {
      this.reactions.push({ messageHandle, reaction });
      return { ok: true, error: null };
    },
    async send(to, text) {
      this.sent.push({ to, text });
      return { providerMessageId: `out_${this.sent.length}`, status: 'sent', channel: 'imessage' };
    }
  };
}

function socialLlm(reaction) {
  return new ScriptedLlm((req) => {
    if (isReactionCall(req)) return textResponse(JSON.stringify({ reaction }));
    if (isClassifyCall(req)) return classifyResponse('small_talk');
    return textResponse('Anytime.');
  });
}

test('an iMessage gets the tapback the model chose, and the reply still sends', async () => {
  const llm = socialLlm('🔥');
  setup({ clock: new TestClock('2026-11-05T15:00:00Z'), llm });
  await createUser();
  const adapter = recordingSendblue();
  const res = await processInbound({ adapter, inbound: inbound('that print is wild', { id: 'rxn-1' }) });
  assert.equal(res.status, 'replied');
  assert.deepEqual(adapter.reactions, [{ messageHandle: 'rxn-1', reaction: '🔥' }]);
  assert.equal(adapter.sent.length, 1);
  const events = await queryEvents({ types: 'message_reaction' });
  assert.equal(events.length, 1);
  assert.equal(events[0].properties.sent, true);
  assert.equal(events[0].properties.reaction, '🔥');
  assert.equal(llm.calls.filter(isReactionCall).length, 1);
});

test('a question the model leaves alone gets a reply and no tapback', async () => {
  setup({ clock: new TestClock('2026-11-05T15:00:00Z'), llm: socialLlm(null) });
  await createUser();
  const adapter = recordingSendblue();
  const res = await processInbound({ adapter, inbound: inbound('what did $NVDA print?', { id: 'rxn-q' }) });
  assert.equal(res.status, 'replied');
  assert.deepEqual(adapter.reactions, []);
  assert.equal(adapter.sent.length, 1);
  assert.equal((await queryEvents({ types: 'message_reaction' })).length, 0);
});

test('SMS does not ask for a tapback', async () => {
  const llm = socialLlm('love');
  setup({ clock: new TestClock('2026-11-05T15:00:00Z'), llm });
  await createUser();
  const adapter = recordingSendblue();
  await processInbound({ adapter, inbound: inbound('thanks', { id: 'rxn-sms', channel: 'sms' }) });
  assert.deepEqual(adapter.reactions, []);
  assert.equal(llm.calls.filter(isReactionCall).length, 0);
});

test('dry run records the chosen tapback and does not send it', async () => {
  setup({ dryRun: true, clock: new TestClock('2026-11-05T15:00:00Z'), llm: socialLlm('love') });
  await createUser();
  const adapter = recordingSendblue();
  await processInbound({ adapter, inbound: inbound('thanks', { id: 'rxn-dry' }) });
  assert.deepEqual(adapter.reactions, []);
  const events = await queryEvents({ types: 'message_reaction' });
  assert.equal(events.length, 1);
  assert.equal(events[0].properties.sent, false);
  assert.equal(events[0].properties.reason, 'dry_run');
  assert.equal(events[0].properties.reaction, 'love');
});

test('the reactions flag skips the model entirely', async () => {
  const llm = socialLlm('love');
  setup({ clock: new TestClock('2026-11-05T15:00:00Z'), llm });
  await createUser();
  const adapter = recordingSendblue();
  process.env.KIMI_MESSAGE_REACTIONS = 'false';
  try {
    const result = await reactToInbound({
      adapter,
      userId: 'user_a',
      channel: 'imessage',
      text: 'thanks',
      messageHandle: 'rxn-off'
    });
    assert.deepEqual(result, { sent: false, reaction: null, reason: 'disabled' });
    assert.equal(llm.calls.filter(isReactionCall).length, 0);
  } finally {
    delete process.env.KIMI_MESSAGE_REACTIONS;
  }
});

test('a mismatched Sendblue from-number falls back to the account line', async () => {
  let sentFrom = null;
  const sb = new SendblueProvider({
    apiKey: 'key',
    apiSecret: 'secret',
    fromNumber: '+16455550199',
    fetch: async (url, init) => {
      if (String(url).endsWith('/lines')) return { ok: true, json: async () => ({ numbers: ['+12255448890'] }) };
      sentFrom = JSON.parse(init.body).from_number;
      return { ok: true, json: async () => ({ status: 'OK', message_handle: 'm1' }) };
    }
  });
  const result = await sb.send('+14249770553', 'your code is 123456', null, { preReplyOverride: true });
  assert.equal(result.status, 'sent');
  assert.equal(sentFrom, '+12255448890');
});

test('Sendblue posts the reaction to the documented endpoint', async () => {
  let seen;
  const sb = new SendblueProvider({
    apiKey: 'key',
    apiSecret: 'secret',
    fromNumber: '+19175551234',
    fetch: async (url, init) => {
      seen = { url, body: JSON.parse(init.body), key: init.headers['sb-api-key-id'] };
      return { ok: true, json: async () => ({ status: 'OK', reaction: 'love' }) };
    }
  });
  assert.deepEqual(await sb.sendReaction({ messageHandle: 'HANDLE', reaction: 'love' }), { ok: true, error: null });
  assert.equal(seen.url, 'https://api.sendblue.com/api/send-reaction');
  assert.equal(seen.key, 'key');
  assert.deepEqual(seen.body, { from_number: '+19175551234', message_handle: 'HANDLE', reaction: 'love' });

  const denied = new SendblueProvider({
    apiKey: 'key',
    apiSecret: 'secret',
    fromNumber: '+19175551234',
    fetch: async () => ({
      ok: false,
      status: 422,
      json: async () => ({ status: 'ERROR', message: 'unsupported_on_this_line' })
    })
  });
  assert.deepEqual(await denied.sendReaction({ messageHandle: 'HANDLE', reaction: '👀' }), {
    ok: false,
    error: 'unsupported_on_this_line'
  });
});
