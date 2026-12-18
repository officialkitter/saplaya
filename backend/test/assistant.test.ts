import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { AddressInfo } from 'node:net';
import type { SupabaseClient } from '@supabase/supabase-js';
import { redactSensitive, runTurn, SYSTEM_PROMPT, type BetaMessageParam, type StreamingClient } from '../src/assistant/agent.js';
import { createAssistantRouter, isAccountProblem } from '../src/assistant/router.js';
import { basketKey, findHelpArticle, isExplicitYes, runTool, toolDefinitions, type AssistantEvent, type ShopApi, type ToolContext, type ToolState } from '../src/assistant/tools.js';

const TOMATO = '11111111-1111-4111-8111-111111111111';
const ONION = '22222222-2222-4222-8222-222222222222';
const products: Record<string, any> = {
  [TOMATO]: { id: TOMATO, name: 'Tomatoes/Nyanya', unit: 'kg', retail_price: 3500, wholesale_price: 3000, wholesale_min_qty: 20, stock: 50, category: 'Vegetables' },
  [ONION]: { id: ONION, name: 'Red onions/Vitunguu', unit: 'kg', retail_price: 4000, stock: 2, category: 'Vegetables' },
};

/** Recorded-style shop API: the same shapes the real endpoints return. */
const shopApi: ShopApi = async (path, init) => {
  if (path.startsWith('/products?')) {
    const q = decodeURIComponent(path.match(/q=([^&]*)/)?.[1] ?? '').toLowerCase();
    return { status: 200, body: { items: Object.values(products).filter((p) => p.name.toLowerCase().includes(q)) } };
  }
  const id = path.match(/^\/products\/(.+)$/)?.[1];
  if (id) return products[id] ? { status: 200, body: products[id] } : { status: 404, body: { error: 'Product not found.' } };
  if (path === '/checkout/quote') {
    const items = (init?.body as any).items.map((item: any) => ({ requested_product_id: item.product_id, product_id: item.product_id, qty: item.qty, unit_price: products[item.product_id].retail_price }));
    const subtotal = items.reduce((sum: number, item: any) => sum + item.unit_price * item.qty, 0);
    return { status: 200, body: { mode: 'retail', items, subtotal, delivery_fee: 2000, amount: subtotal + 2000 } };
  }
  if (path === '/orders') return { status: 200, body: [{ id: 'abcdef12-0000', status: 'delivered', subtotal: 7000, delivery_fee: 0, order_items: [{ product_id: TOMATO, qty: 2, products: { name: 'Tomatoes/Nyanya', unit: 'kg' } }] }] };
  if (path === '/delivery-options') return { status: 200, body: { options: [{ value: 'morning', fee: 0 }] } };
  return { status: 404, body: null };
};

function context(overrides: Partial<ToolState> = {}) {
  const events: AssistantEvent[] = [];
  const ctx: ToolContext = {
    api: shopApi,
    state: { turn: 1, basket: [], lastQuote: null, latestUserText: '', ...overrides },
    memory: { enabled: false, remember: async () => {}, forget: async () => {} },
    emit: (event) => events.push(event),
  };
  return { ctx, events };
}

test('explicit yes is required in English or Swahili; hesitation does not count', () => {
  for (const yes of ['yes', 'Yes.', 'ndiyo', 'Ndio', 'yes please', 'go ahead', 'sawa', 'confirm']) assert.equal(isExplicitYes(yes), true, yes);
  for (const no of ['no', 'hapana', 'yes but remove onions', 'ndiyo lakini', 'maybe', 'what is the total?', '', 'not yet']) assert.equal(isExplicitYes(no), false, no);
});

test('PINs, passwords and card numbers are removed before anything is sent or stored', () => {
  assert.doesNotMatch(redactSensitive('my pin is 4821'), /4821/);
  assert.doesNotMatch(redactSensitive('nenosiri yangu ni simba123'), /simba123/);
  assert.doesNotMatch(redactSensitive('card 4111 1111 1111 1111 please'), /1111/);
  assert.equal(redactSensitive('I want 2 kg of nyanya'), 'I want 2 kg of nyanya');
  assert.equal(redactSensitive('call me on 0752444010'), 'call me on 0752444010');
});

test('tools are streamed eagerly and the system prompt keeps the safety rules', () => {
  assert.ok(toolDefinitions().every((tool) => tool.eager_input_streaming === true));
  assert.match(SYSTEM_PROMPT, /Never ask for, repeat or store PINs/);
  assert.match(SYSTEM_PROMPT, /must come from a tool result/);
  assert.equal(findHelpArticle('malipo')?.topic, 'payment');
});

test('search reads the catalog and invalid input is rejected without calling the API', async () => {
  const { ctx } = context();
  const found = JSON.parse((await runTool('search_products', { query: 'nyanya' }, ctx)).content);
  assert.equal(found.items[0].price_tzs, 3500);
  const bad = await runTool('add_to_basket', { product_id: 'not-a-uuid', qty: 2 }, ctx);
  assert.equal(bad.isError, true);
  assert.match(bad.content, /INVALID_JSON/);
});

test('adding checks stock and emits a basket action', async () => {
  const { ctx, events } = context();
  const added = await runTool('add_to_basket', { product_id: TOMATO, qty: 2 }, ctx);
  assert.equal(added.isError, undefined);
  assert.deepEqual(ctx.state.basket.map((line) => [line.product_id, line.qty]), [[TOMATO, 2]]);
  assert.equal(events[0].type, 'action');
  const tooMany = await runTool('add_to_basket', { product_id: ONION, qty: 5 }, ctx);
  assert.equal(tooMany.isError, true);
  assert.match(tooMany.content, /Only 2 kg/);
});

test('checkout needs a quote from an earlier reply, the same basket and an explicit yes', async () => {
  const { ctx, events } = context({ basket: [{ product_id: TOMATO, qty: 2, name: 'Tomatoes/Nyanya', unit: 'kg' }] });
  assert.equal((await runTool('go_to_checkout', {}, ctx)).isError, true, 'no quote yet');
  const quote = JSON.parse((await runTool('quote_basket', {}, ctx)).content);
  assert.equal(quote.amount, 9000);
  assert.equal(events.find((event) => event.type === 'confirm')?.type, 'confirm');
  ctx.state.latestUserText = 'yes';
  assert.equal((await runTool('go_to_checkout', {}, ctx)).isError, true, 'same reply as the quote');

  ctx.state.turn = 2;
  ctx.state.latestUserText = 'hmm, not sure';
  assert.equal((await runTool('go_to_checkout', {}, ctx)).isError, true, 'no clear yes');

  ctx.state.latestUserText = 'ndiyo';
  ctx.state.basket[0].qty = 3;
  assert.equal((await runTool('go_to_checkout', {}, ctx)).isError, true, 'basket changed after the quote');

  ctx.state.basket[0].qty = 2;
  assert.equal(ctx.state.lastQuote?.basket_key, basketKey(ctx.state.basket));
  const opened = await runTool('go_to_checkout', {}, ctx);
  assert.equal(opened.isError, undefined);
  assert.deepEqual(events.at(-1), { type: 'action', action: { type: 'checkout' } });
});

test('memory only saves when the shopper turned it on, and never secrets', async () => {
  const saved: string[] = [];
  const { ctx } = context();
  assert.equal((await runTool('remember_preference', { key: 'onions', value: '2 kg' }, ctx)).isError, true);
  ctx.memory = { enabled: true, remember: async (key) => { saved.push(key); }, forget: async () => {} };
  assert.equal((await runTool('remember_preference', { key: 'onions', value: '2 kg' }, ctx)).isError, undefined);
  assert.equal((await runTool('remember_preference', { key: 'mpesa pin', value: '1234' }, ctx)).isError, true);
  assert.deepEqual(saved, ['onions']);
});

/** A scripted model: each step is a list of content blocks, ending the turn unless a tool is used. */
function scriptedClient(steps: ((messages: BetaMessageParam[]) => any[])[], seen: Record<string, unknown>[] = []): StreamingClient {
  let index = 0;
  return {
    stream: (params) => {
      seen.push(params);
      const content = steps[Math.min(index, steps.length - 1)](params.messages as BetaMessageParam[]);
      index += 1;
      const listeners: ((delta: string) => void)[] = [];
      return {
        on: (_event, listener) => { listeners.push(listener); },
        finalMessage: async () => {
          for (const block of content) if (block.type === 'text') listeners.forEach((listener) => listener(block.text));
          const usesTool = content.some((block) => block.type === 'tool_use');
          return { id: `m${index}`, type: 'message', role: 'assistant', model: 'scripted', content, stop_reason: usesTool ? 'tool_use' : 'end_turn', stop_sequence: null, usage: {} } as any;
        },
      };
    },
  };
}

const toolUse = (id: string, name: string, input: unknown) => ({ type: 'tool_use', id, name, input });
const text = (value: string) => ({ type: 'text', text: value });

/** Every TZS amount spoken must appear in a tool result of the same conversation. */
function pricesAreGrounded(messages: BetaMessageParam[], reply: string) {
  const toolText = JSON.stringify(messages.filter((message) => message.role === 'user'));
  const amounts = [...reply.matchAll(/TZS\s?([\d,]+)/g)].map((match) => match[1].replace(/,/g, ''));
  return amounts.every((amount) => toolText.includes(amount));
}

test('the loop runs tools, sends cached low-effort requests with fallbacks, and keeps history append-only', async () => {
  const seen: Record<string, unknown>[] = [];
  const client = scriptedClient([
    () => [{ type: 'thinking', thinking: 'search', signature: 'sig' }, toolUse('t1', 'search_products', { query: 'nyanya' })],
    () => [text('Tomatoes are TZS 3,500 per kg. How many kilos?')],
  ], seen);
  const messages: BetaMessageParam[] = [{ role: 'user', content: 'Nina hitaji nyanya' }];
  const { ctx } = context();
  let streamed = '';
  const result = await runTurn({ client, model: 'claude-opus-5-5', messages, tools: ctx, onText: (delta) => { streamed += delta; } });
  assert.equal(result.stopReason, 'end_turn');
  assert.equal(streamed, 'Tomatoes are TZS 3,500 per kg. How many kilos?');
  assert.equal(messages.length, 4);
  assert.equal((messages[1].content as any[])[0].type, 'thinking', 'assistant content stored unchanged');
  assert.ok(pricesAreGrounded(messages, result.text));
  assert.deepEqual(seen[0].cache_control, { type: 'ephemeral' });
  assert.deepEqual(seen[0].output_config, { effort: 'low' });
  assert.deepEqual(seen[0].betas, ['server-side-fallback-2026-07-01']);
  assert.equal(seen[0].fallbacks, 'default');
  assert.equal(seen[0].system, SYSTEM_PROMPT);
});

test('an ungrounded price is caught by the grounding check', () => {
  assert.equal(pricesAreGrounded([{ role: 'user', content: '{"price_tzs":3500}' }], 'That is TZS 2,900.'), false);
});

/** Minimal in-memory stand-in for the Supabase tables the router uses. */
function fakeDb() {
  const tables: Record<string, any[]> = { assistant_sessions: [], assistant_memory: [], assistant_events: [] };
  let nextId = 1;
  const from = (table: string) => {
    let op: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
    let payload: any = null;
    const filters: ((row: any) => boolean)[] = [];
    const run = () => {
      const rows = tables[table];
      const match = rows.filter((row) => filters.every((filter) => filter(row)));
      if (op === 'insert') { const row = { id: `00000000-0000-4000-8000-00000000000${nextId++}`, ...payload }; rows.push(row); return [row]; }
      if (op === 'upsert') { rows.push(payload); return [payload]; }
      if (op === 'update') { match.forEach((row) => Object.assign(row, payload)); return match; }
      if (op === 'delete') { tables[table] = rows.filter((row) => !match.includes(row)); return match; }
      return match;
    };
    const builder: any = {
      select: () => builder,
      insert: (value: any) => { op = 'insert'; payload = value; return builder; },
      upsert: (value: any) => { op = 'upsert'; payload = value; return builder; },
      update: (value: any) => { op = 'update'; payload = value; return builder; },
      delete: () => { op = 'delete'; return builder; },
      eq: (column: string, value: unknown) => { filters.push((row) => row[column] === value); return builder; },
      lt: () => builder,
      order: () => builder,
      limit: () => builder,
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (resolve: (value: unknown) => unknown) => resolve({ data: run(), error: null }),
    };
    return builder;
  };
  return { db: { from } as unknown as SupabaseClient, tables };
}

const asUser = (id: string, anonymous = false) => (req: Request & { userId?: string; isAnonymous?: boolean }, _res: Response, next: NextFunction) => {
  req.userId = id; req.isAnonymous = anonymous; next();
};

async function serve(router: express.Router, run: (base: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use(router);
  const server = app.listen(0);
  try { await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`); } finally { server.close(); }
}

async function turn(base: string, body: unknown) {
  const response = await fetch(`${base}/assistant/turn`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test' }, body: JSON.stringify(body) });
  const raw = await response.text();
  const events = raw.split('\n\n').filter(Boolean).map((chunk) => {
    const [eventLine, dataLine] = chunk.split('\n');
    return { event: eventLine.replace('event: ', ''), data: JSON.parse(dataLine.replace('data: ', '')) };
  });
  return { status: response.status, events };
}

test('the assistant reports itself unavailable without Claude credentials', async () => {
  const { db } = fakeDb();
  await serve(createAssistantRouter({ db, requireUser: asUser('u1'), client: null, model: 'm', shopApi: () => shopApi }), async (base) => {
    assert.equal((await (await fetch(`${base}/assistant/status`)).json()).available, false);
    const response = await fetch(`${base}/assistant/turn`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'hi' }) });
    assert.equal(response.status, 503);
  });
});

test('Swahili conversation: add, read back the total, then checkout only after ndiyo', async () => {
  const { db, tables } = fakeDb();
  const client = scriptedClient([
    // Turn 1: "Nataka nyanya kilo mbili"
    () => [toolUse('a', 'search_products', { query: 'nyanya' })],
    () => [toolUse('b', 'add_to_basket', { product_id: TOMATO, qty: 2 })],
    () => [toolUse('c', 'quote_basket', {})],
    // Tries to check out in the same reply: the gate refuses.
    () => [toolUse('d', 'go_to_checkout', {})],
    () => [text('Nyanya kilo 2, TZS 7,000, usafirishaji TZS 2,000, jumla TZS 9,000. Niendelee?')],
    // Turn 2: "ndiyo"
    () => [toolUse('e', 'go_to_checkout', {})],
    () => [text('Sawa, nakupeleka kwenye malipo.')],
  ]);
  const basketAfterAdd = [{ product_id: TOMATO, qty: 2, name: 'Tomatoes/Nyanya', unit: 'kg' }];
  await serve(createAssistantRouter({ db, requireUser: asUser('u1'), client, model: 'm', shopApi: () => shopApi }), async (base) => {
    const first = await turn(base, { text: 'Nataka nyanya kilo mbili', language: 'sw' });
    assert.equal(first.status, 200);
    assert.equal(first.events[0].event, 'heard');
    assert.ok(first.events.some((event) => event.event === 'action' && event.data.type === 'add'));
    assert.ok(first.events.some((event) => event.event === 'confirm' && event.data.amount === 9000));
    assert.ok(!first.events.some((event) => event.event === 'action' && event.data.type === 'checkout'), 'no checkout in the quoting reply');
    const reply = first.events.filter((event) => event.event === 'text').map((event) => event.data.delta).join('');
    const sessionId = first.events.at(-1)!.data.session_id;
    assert.ok(sessionId);
    assert.ok(pricesAreGrounded(tables.assistant_sessions[0].messages, reply));

    const second = await turn(base, { text: 'ndiyo', language: 'sw', session_id: sessionId, basket: basketAfterAdd });
    assert.ok(second.events.some((event) => event.event === 'action' && event.data.type === 'checkout'));
    assert.equal(tables.assistant_sessions.length, 1, 'same conversation continued');
    assert.equal(tables.assistant_events.length, 2);
  });
});

test('English conversation: a changed basket after the readback blocks checkout', async () => {
  const { db } = fakeDb();
  const client = scriptedClient([
    () => [toolUse('a', 'quote_basket', {})],
    () => [text('2 kg tomatoes, TZS 7,000, delivery TZS 2,000, total TZS 9,000. Shall I continue?')],
    () => [toolUse('b', 'go_to_checkout', {})],
    () => [text('The basket changed, let me get a new total first.')],
  ]);
  await serve(createAssistantRouter({ db, requireUser: asUser('u2'), client, model: 'm', shopApi: () => shopApi }), async (base) => {
    const first = await turn(base, { text: 'checkout please', basket: [{ product_id: TOMATO, qty: 2 }] });
    const sessionId = first.events.at(-1)!.data.session_id;
    const second = await turn(base, { text: 'yes', session_id: sessionId, basket: [{ product_id: TOMATO, qty: 4 }] });
    assert.ok(!second.events.some((event) => event.event === 'action' && event.data.type === 'checkout'));
  });
});

test('a PIN typed to the assistant is never stored or sent to the model', async () => {
  const { db, tables } = fakeDb();
  const seen: Record<string, unknown>[] = [];
  const client = scriptedClient([() => [text('Saplaya will never ask for your PIN. Please keep it private.')]], seen);
  await serve(createAssistantRouter({ db, requireUser: asUser('u3'), client, model: 'm', shopApi: () => shopApi }), async (base) => {
    const result = await turn(base, { text: 'my mpesa pin is 4821, pay now' });
    assert.doesNotMatch(JSON.stringify(result.events), /4821/);
    assert.doesNotMatch(JSON.stringify(seen), /4821/);
    assert.doesNotMatch(JSON.stringify(tables.assistant_sessions), /4821/);
  });
});

test('an account on hold hides the assistant for a while instead of failing every shopper', async () => {
  const { db } = fakeDb();
  let clock = 1_000_000;
  class OrganizationOnHoldError extends Error { status = 400; override name = 'OrganizationOnHoldError'; }
  const client: StreamingClient = { stream: () => ({ on: () => {}, finalMessage: async () => { throw new OrganizationOnHoldError('on hold'); } }) };
  assert.equal(isAccountProblem(new OrganizationOnHoldError('x')), true);
  assert.equal(isAccountProblem(Object.assign(new Error('x'), { status: 401 })), true);
  assert.equal(isAccountProblem(Object.assign(new Error('x'), { status: 529 })), false);
  await serve(createAssistantRouter({ db, requireUser: asUser('u4'), client, model: 'm', shopApi: () => shopApi, now: () => clock }), async (base) => {
    const failed = await turn(base, { text: 'hello' });
    assert.ok(failed.events.some((event) => event.event === 'error'));
    assert.equal((await (await fetch(`${base}/assistant/status`)).json()).available, false);
    const blocked = await fetch(`${base}/assistant/turn`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'hello' }) });
    assert.equal(blocked.status, 503);
    clock += 11 * 60 * 1000;
    assert.equal((await (await fetch(`${base}/assistant/status`)).json()).available, true);
  });
});

test('memory stays off for guests even when requested, and can be deleted', async () => {
  const { db, tables } = fakeDb();
  const client = scriptedClient([() => [toolUse('a', 'remember_preference', { key: 'onions', value: '2 kg' })], () => [text('Okay.')]]);
  await serve(createAssistantRouter({ db, requireUser: asUser('guest', true), client, model: 'm', shopApi: () => shopApi }), async (base) => {
    await turn(base, { text: 'remember I buy 2 kg onions', memory: true });
    assert.equal(tables.assistant_memory.length, 0);
    const deleted = await fetch(`${base}/me/assistant/memory`, { method: 'DELETE' });
    assert.equal(deleted.status, 200);
    assert.equal(tables.assistant_sessions.length, 0);
  });
});

test('the reply language tag is removed from the stream and reported, even when split across chunks', async () => {
  const { languageTagFilter } = await import('../src/assistant/router.js');
  for (const chunks of [['<lang>sw</lang>Nyanya ni TZS 3,500.'], ['<la', 'ng>s', 'w</la', 'ng> Nyanya', ' ni TZS 3,500.'], ['<', 'lang>sw<', '/lang>', 'Nyanya ni TZS 3,500.']]) {
    let text = '';
    const languages: string[] = [];
    const filter = languageTagFilter((delta) => { text += delta; }, (language) => languages.push(language));
    chunks.forEach((chunk) => filter.push(chunk));
    filter.flush();
    assert.equal(text, 'Nyanya ni TZS 3,500.', JSON.stringify(chunks));
    assert.deepEqual(languages, ['sw']);
  }
  let plain = '';
  const filter = languageTagFilter((delta) => { plain += delta; }, () => assert.fail('no tag'));
  ['Tomatoes are ', 'TZS 3,500 < TZS 4,000.'].forEach((chunk) => filter.push(chunk));
  filter.flush();
  assert.equal(plain, 'Tomatoes are TZS 3,500 < TZS 4,000.');
});

test('yes in other languages confirms; hesitation in other languages does not', () => {
  for (const yes of ['oui', 'sí', 'ja', 'نعم', '好的', 'हाँ', 'yego']) assert.equal(isExplicitYes(yes), true, yes);
  for (const no of ['non', 'oui mais', 'لا', 'नहीं']) assert.equal(isExplicitYes(no), false, no);
});

test('the device language is accepted as a hint and bad values are ignored', async () => {
  const { turnInput } = await import('../src/assistant/router.js');
  assert.equal(turnInput.parse({ text: 'hi', language: 'sw-TZ' }).language, 'sw-TZ');
  assert.equal(turnInput.parse({ text: 'hi', language: '<script>' }).language, undefined);
  assert.equal(turnInput.parse({ text: 'hi' }).language, undefined);
});

/** Scripted Gemini: each step is the list of SSE chunks for one request. */
function geminiFetch(steps: unknown[][], seen: any[] = []) {
  let call = 0;
  return async (_url: string, init: { body: string }) => {
    seen.push(JSON.parse(init.body));
    const chunks = steps[call++] ?? [];
    const sseText = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\r\n\r\n`).join('');
    return { ok: true, status: 200, body: new Response(sseText).body, text: async () => sseText };
  };
}
const geminiText = (value: string, finishReason?: string) => ({ candidates: [{ content: { role: 'model', parts: [{ text: value }] }, ...(finishReason ? { finishReason } : {}) }] });
const geminiCall = (name: string, args: unknown) => ({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { id: `c-${name}`, name, args }, thoughtSignature: 'sig' }] } }] });

test('standard model (Gemini): runs tools, keeps signatures, strips the language tag and is the default', async () => {
  const { db, tables } = fakeDb();
  const seen: any[] = [];
  const fetchImpl = geminiFetch([
    [geminiCall('search_products', { query: 'nyanya' })],
    [geminiText('<lang>sw</lang>Nyanya ni '), geminiText('TZS 3,500 kwa kilo. Ngapi?', 'STOP')],
  ], seen);
  await serve(createAssistantRouter({ db, requireUser: asUser('g1'), client: null, model: 'm', proEnabled: false, standard: { apiKey: 'k', model: 'gemini-test', fetchImpl: fetchImpl as any }, shopApi: () => shopApi }), async (base) => {
    const status = await (await fetch(`${base}/assistant/status`)).json();
    assert.equal(status.available, true);
    assert.equal(status.default_tier, 'standard');
    assert.deepEqual(status.tiers.map((tier: any) => [tier.id, tier.available]), [['standard', true], ['pro', false]]);

    const result = await turn(base, { text: 'Nataka nyanya' });
    const reply = result.events.filter((event) => event.event === 'text').map((event) => event.data.delta).join('');
    assert.equal(reply, 'Nyanya ni TZS 3,500 kwa kilo. Ngapi?');
    assert.ok(result.events.some((event) => event.event === 'lang' && event.data.language === 'sw'));
    assert.equal(seen.length, 2);
    assert.ok(!JSON.stringify(seen[0].tools).includes('web_search'), 'no web search on the standard model');
    assert.doesNotMatch(seen[0].systemInstruction.parts[0].text, /web_search/);
    const second = seen[1].contents;
    assert.equal(second[1].parts[0].thoughtSignature, 'sig', 'signature sent back unchanged');
    assert.equal(second[2].parts[0].functionResponse.id, 'c-search_products');
    assert.match(JSON.stringify(second[2].parts[0].functionResponse.response), /3500/);
    assert.equal(tables.assistant_sessions[0].state.engine, 'standard');
  });
});

test('Pro is for members: without a pass Pro is refused and Claude is never called', async () => {
  const { db } = fakeDb();
  const seen: Record<string, unknown>[] = [];
  const client = scriptedClient([() => [text('should not run')]], seen);
  const claimed: boolean[] = [];
  const access = { proUntil: async () => null, claim: async (_user: string, voice: boolean) => { claimed.push(voice); return { allowed: true, messages: 1, voice: 0 }; } };
  await serve(createAssistantRouter({ db, requireUser: asUser('g2'), client, model: 'm', standard: null, access, shopApi: () => shopApi }), async (base) => {
    const response = await fetch(`${base}/assistant/turn`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'hi', tier: 'pro' }) });
    assert.equal(response.status, 402);
    assert.equal((await response.json()).code, 'pro_required');
    assert.equal(seen.length, 0);
    assert.deepEqual(claimed, [], 'a refused message is not counted');
  });
});

test('Pro members use Pro; Standard stops at the daily limit', async () => {
  const { db } = fakeDb();
  const seen: Record<string, unknown>[] = [];
  const client = scriptedClient([() => [text('Karibu')]], seen);
  const calls: [boolean, boolean][] = [];
  const pro = { proUntil: async () => '2099-01-01T00:00:00Z', claim: async (_user: string, voice: boolean, isPro: boolean) => { calls.push([voice, isPro]); return { allowed: true, messages: 99, voice: 0 }; } };
  await serve(createAssistantRouter({ db, requireUser: asUser('p1'), client, model: 'm', standard: null, access: pro, shopApi: () => shopApi }), async (base) => {
    const result = await turn(base, { text: 'hi', tier: 'pro', voice: true });
    assert.ok(result.events.some((event) => event.event === 'text'));
    assert.deepEqual(calls, [[true, true]]);
  });
  const fetchImpl = geminiFetch([[geminiText('never', 'STOP')]], []);
  const full = { proUntil: async () => null, claim: async () => ({ allowed: false, messages: 30, voice: 0 }) };
  await serve(createAssistantRouter({ db, requireUser: asUser('s1'), client: null, model: 'm', standard: { apiKey: 'k', model: 'g', fetchImpl: fetchImpl as any }, access: full, shopApi: () => shopApi }), async (base) => {
    const response = await fetch(`${base}/assistant/turn`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'hi' }) });
    assert.equal(response.status, 429);
    const body = await response.json();
    assert.equal(body.code, 'daily_limit');
    assert.match(body.error, /Pro/);
  });
});

test('a rejected Gemini key hides the standard model for a while', async () => {
  const { db } = fakeDb();
  const fetchImpl = async () => ({ ok: false, status: 400, body: null, text: async () => '{"error":{"status":"INVALID_ARGUMENT","details":[{"reason":"API_KEY_INVALID"}]}}' });
  await serve(createAssistantRouter({ db, requireUser: asUser('g3'), client: null, model: 'm', standard: { apiKey: 'bad', model: 'x', fetchImpl: fetchImpl as any }, shopApi: () => shopApi }), async (base) => {
    const result = await turn(base, { text: 'hi' });
    assert.ok(result.events.some((event) => event.event === 'error'));
    assert.equal((await (await fetch(`${base}/assistant/status`)).json()).available, false);
  });
});

test('an overloaded Gemini model falls back to the next one for the whole turn', async () => {
  const { db } = fakeDb();
  const urls: string[] = [];
  let call = 0;
  const fetchImpl = async (url: string) => {
    urls.push(url);
    call += 1;
    if (url.includes('busy-model')) return { ok: false, status: 503, body: null, text: async () => '{"error":{"code":503}}' };
    const chunks = call === 2 ? [geminiCall('search_products', { query: 'tomatoes' })] : [geminiText('<lang>en</lang>Tomatoes are TZS 3,500 per kg.', 'STOP')];
    const sseText = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('');
    return { ok: true, status: 200, body: new Response(sseText).body, text: async () => sseText };
  };
  await serve(createAssistantRouter({ db, requireUser: asUser('g4'), client: null, model: 'm', standard: { apiKey: 'k', model: 'busy-model', fallbackModels: ['spare-model'], fetchImpl: fetchImpl as any }, shopApi: () => shopApi }), async (base) => {
    const result = await turn(base, { text: 'tomatoes?', place: 'Area D, Dodoma, Tanzania', time_zone: 'Africa/Dar_es_Salaam' });
    const reply = result.events.filter((event) => event.event === 'text').map((event) => event.data.delta).join('');
    assert.equal(reply, 'Tomatoes are TZS 3,500 per kg.');
    assert.deepEqual(urls.map((url) => url.includes('busy-model') ? 'busy' : 'spare'), ['busy', 'spare', 'spare'], 'second step stays on the working model');
  });
});

test('the context carries the shopper location and local time, never an assumed city', async () => {
  const { contextNote } = await import('../src/assistant/agent.js');
  const base = { basket: [], signedIn: false, memoryEnabled: false, memory: {}, now: new Date('2026-12-15T09:00:00Z') };
  const withPlace = contextNote({ ...base, place: 'Area D, Dodoma, Tanzania', timeZone: 'Africa/Dar_es_Salaam' });
  assert.match(withPlace, /Shopper's location: Area D, Dodoma, Tanzania/);
  assert.doesNotMatch(withPlace, /Dar es Salaam/);
  assert.match(contextNote({ ...base, timeZone: 'Europe/Berlin' }), /location: not shared/);
  assert.match(contextNote({ ...base, timeZone: 'Not/AZone' }), /local time/);
});

test('speech in any language is written down as spoken, with its language', async () => {
  const seen: any[] = [];
  const jsonFetch = (async (url: string, init: any) => {
    seen.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ text: 'Nataka nyanya kilo mbili', language: 'sw' }) }] } }] }), { status: 200 });
  }) as typeof fetch;
  const { db } = fakeDb();
  await serve(createAssistantRouter({ db, requireUser: asUser('v1'), client: null, model: 'm', standard: { apiKey: 'k', model: 'g', jsonFetch }, shopApi: () => shopApi }), async (base) => {
    const audio = Buffer.alloc(4000, 1);
    const response = await fetch(`${base}/assistant/transcribe`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: audio });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { text: 'Nataka nyanya kilo mbili', language: 'sw' });
    const part = seen[0].body.contents[0].parts[0];
    assert.equal(part.inlineData.mimeType, 'audio/wav');
    assert.equal(Buffer.from(part.inlineData.data, 'base64').length, 4000);
    assert.match(seen[0].body.contents[0].parts[1].text, /Never translate/);

    const empty = await fetch(`${base}/assistant/transcribe`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: Buffer.alloc(10) });
    assert.equal(empty.status, 400);
    const wrong = await fetch(`${base}/assistant/transcribe`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'hello'.repeat(400) });
    assert.equal(wrong.status, 400);
  });
});

test('photos reach the model, are never stored, and Standard stops at the daily photo limit', async () => {
  const { db, tables } = fakeDb();
  const seen: any[] = [];
  const photo = { mime: 'image/jpeg', data: 'A'.repeat(400) };
  const fetchImpl = geminiFetch([[geminiText('<lang>en</lang>I see tomatoes. TZS 3,500 a kilo here.', 'STOP')]], seen);
  const counted: number[] = [];
  const access = {
    proUntil: async () => null,
    claim: async () => ({ allowed: true, messages: 1, voice: 0 }),
    claimImages: async (_user: string, count: number) => { counted.push(count); return { allowed: counted.reduce((a, b) => a + b, 0) <= 5, images: count, limit: 5 }; },
  };
  await serve(createAssistantRouter({ db, requireUser: asUser('ph1'), client: null, model: 'm', standard: { apiKey: 'k', model: 'g', fetchImpl: fetchImpl as any }, access, shopApi: () => shopApi }), async (base) => {
    const result = await turn(base, { images: [photo], nickname: "Asha", style: "short" });
    assert.equal(result.status, 200);
    assert.equal(result.events.find((event) => event.event === 'heard')?.data.text, 'Photo');
    const parts = seen[0].contents.at(-1).parts;
    assert.equal(parts[1].inlineData.mimeType, 'image/jpeg', 'the photo is sent to the model');
    assert.match(parts[0].text, /Call the shopper: Asha\..*Reply style: short\..*Photos attached to this message: 1/);
    assert.ok(!JSON.stringify(tables.assistant_sessions).includes('AAAA'), 'the photo is not stored');
    assert.match(JSON.stringify(tables.assistant_sessions), /no longer available/);

    const tooMany = await fetch(`${base}/assistant/turn`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test' }, body: JSON.stringify({ text: 'and these', images: [photo, photo, photo, photo, photo].slice(0, 3) }) });
    assert.equal(tooMany.status, 200);
    const over = await fetch(`${base}/assistant/turn`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test' }, body: JSON.stringify({ text: 'one more', images: [photo, photo] }) });
    assert.equal(over.status, 429);
    assert.equal((await over.json()).code, 'photo_limit');
    const empty = await fetch(`${base}/assistant/turn`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test' }, body: JSON.stringify({ text: '' }) });
    assert.equal(empty.status, 400, 'a message needs words or a photo');
  });
});

test('new tools: clear the basket, plan meals from real products, and read today\'s highlights', async () => {
  const { ctx, events } = context({ basket: [{ product_id: TOMATO, qty: 2 }] });
  const cleared = await runTool('clear_basket', {}, ctx);
  assert.deepEqual(JSON.parse(cleared.content), { cleared: 1 });
  assert.deepEqual(ctx.state.basket, []);
  assert.equal((events[0] as any).action.type, 'clear_basket');

  const calls: any[] = [];
  const api: ShopApi = async (path, init) => {
    calls.push([path, init?.body]);
    if (path === '/highlights/plan') return { status: 200, body: { total: 9800, meals: [{ name: 'Rice and beans', description: 'Simple' }], lines: [{ qty: 2, total: 7000, product: products[TOMATO] }] } };
    if (path === '/highlights') return { status: 200, body: { sections: [{ id: 'trending', title: 'Trending', items: [products[TOMATO], { ...products[ONION], stock: 0 }] }], combos: [{ name: 'Pilau kit', total: 12000, lines: [{ qty: 1, product: products[TOMATO] }] }] } };
    return shopApi(path, init);
  };
  const planned = JSON.parse((await runTool('plan_meals', { budget_tzs: 10000, people: 4, days: 2, likes: 'beans' }, { ...ctx, api })).content);
  assert.deepEqual(calls[0], ['/highlights/plan', { budget: 10000, people: 4, days: 2, likes: 'beans', avoid: '', utensils: [] }]);
  assert.equal(planned.total_tzs, 9800);
  assert.equal(planned.lines[0].product_id, TOMATO);
  const highlights = JSON.parse((await runTool('get_highlights', {}, { ...ctx, api })).content);
  assert.equal(highlights.sections[0].items.length, 1, 'out of stock items are left out');
  assert.equal(highlights.combos[0].total_tzs, 12000);
  assert.equal((await runTool('plan_meals', { budget_tzs: 5 }, ctx)).isError, true, 'a tiny budget is refused');
});
