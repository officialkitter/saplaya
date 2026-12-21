import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildDraft, intakeSystemPrompt, matchCatalog, type CatalogEntry, type Extraction } from '../src/eoffice/intake.ts';
import { consolidate, ledgerSummary, priceMatrix, splitSlips, verifyChain } from '../src/eoffice/logic.ts';
import { allowedTransition, hubsInScope, HttpError, removalError } from '../src/eoffice/router.ts';

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../../eoffice/contracts/fixtures/${name}.json`, import.meta.url), 'utf8'));

test('gateway rules still match the shared contract used by the Go and Java services', () => {
  assert.deepEqual(consolidate(fixture('consolidate').input), fixture('consolidate').output);
  assert.deepEqual(priceMatrix(fixture('matrix').input), fixture('matrix').output);
  assert.deepEqual(splitSlips(fixture('split').input), fixture('split').output);
  assert.deepEqual(ledgerSummary(fixture('ledger').input), fixture('ledger').output);
  assert.deepEqual(verifyChain(fixture('verify').input.entries), fixture('verify').output);
  assert.deepEqual(verifyChain(fixture('verify-tampered').input.entries), fixture('verify-tampered').output);
});

test('morning cutoff is 10:00 East Africa Time; later quotes move out of the run', () => {
  const out = fixture('consolidate').output;
  assert.deepEqual(out.late_quote_ids, ['q4']);
  const tomatoes = out.items.find((item: { name: string }) => item.name === 'Tomatoes');
  assert.equal(tomatoes.total_qty, 3);
  assert.equal(tomatoes.customers, 2);
  // Off-catalog lines with different spacing and case are bought together.
  assert.equal(out.items.find((item: { item_key: string }) => item.item_key.startsWith('off:coriander')).total_qty, 3);
});

test('margin guardrails: only real market prices below the floor need a supervisor', () => {
  const byKey = Object.fromEntries(fixture('matrix').output.items.map((item: { item_key: string }) => [item.item_key, item]));
  assert.equal(byKey.a.price_source, 'baseline');
  assert.equal(byKey.a.needs_approval, false);
  assert.equal(byKey.b.status, 'below_floor');
  assert.equal(byKey.b.needs_approval, true);
  assert.equal(byKey.c.status, 'loss');
  assert.equal(byKey.e.status, 'thin');
  assert.equal(byKey.f.needs_approval, false, 'approved items stay approved');
  assert.equal(fixture('matrix').output.totals.delivery_fees, 6000, 'delivery is shown apart from product margin');
});

test('prompt stays the same as the Python service', () => {
  const contract = readFileSync(new URL('../../eoffice/contracts/intake-prompt.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n').trimEnd();
  assert.equal(intakeSystemPrompt('{today}'), contract);
});

const catalog: CatalogEntry[] = [
  { id: 'c1', name: 'Tomatoes', category: 'Vegetables', unit: 'kg', retail_price: 3000, min_order_qty: 1, grade: null, variety: null },
  { id: 'c2', name: 'Sukuma wiki', category: 'Leafy greens', unit: 'bunch', retail_price: 500, min_order_qty: 1, grade: null, variety: null },
  { id: 'c3', name: 'Sembe maize flour', category: 'Flour', unit: 'kg', retail_price: 2500, min_order_qty: 5, grade: 'Azam', variety: null },
];

test('catalog matching understands Swahili names and refuses weak matches', () => {
  assert.equal(matchCatalog('nyanya', catalog)?.id, 'c1');
  assert.equal(matchCatalog('Sukuma', catalog)?.id, 'c2');
  assert.equal(matchCatalog('Unga wa sembe', catalog)?.id, 'c3');
  assert.equal(matchCatalog('Charcoal bag', catalog), null);
});

test('draft flags what a person must check, keeps micro and off-catalog lines', () => {
  const extraction: Extraction = {
    customer: { name: 'Mama Neema', phone: null, area: 'Kisasa', address: null },
    delivery: { date: '2026-12-20', window: null },
    items: [
      { raw: 'sukuma ya 300', name: 'Sukuma', qty: null, unit: null, grade: null, budget_tzs: 300, notes: null },
      { raw: 'unga sembe 2', name: 'Sembe maize flour', qty: 2, unit: 'kg', grade: null, budget_tzs: null, notes: null },
      { raw: 'mkaa', name: 'Charcoal', qty: null, unit: null, grade: null, budget_tzs: null, notes: null },
    ],
    notes: null,
    ambiguities: [{ field: 'items[2].qty', question: 'How much charcoal?' }],
  };
  const draft = buildDraft(extraction, catalog);
  assert.deepEqual(draft.missing, ['customer.phone', 'delivery.window']);
  const [sukuma, sembe, charcoal] = draft.lines;
  assert.equal(sukuma.line_total, 300);
  assert.equal(sukuma.qty, 0.6);
  assert.equal(sukuma.micro, true);
  assert.equal(sembe.micro, true, 'below the storefront minimum is allowed here and marked');
  assert.equal(sembe.line_total, 5000);
  assert.equal(charcoal.off_catalog, true);
  assert.ok(charcoal.flags.includes('quantity') && charcoal.flags.includes('price'));
  assert.equal(draft.questions.length, 1);
});

test('hub scope: restricted staff only see hubs in their regions', () => {
  const hubs = [{ id: 'h1', region_name: 'Dodoma' }, { id: 'h2', region_name: 'Dar es Salaam' }];
  assert.equal(hubsInScope({ operation_scope_mode: 'global', operation_scopes: [] }, hubs).length, 2);
  assert.deepEqual(hubsInScope({ operation_scope_mode: 'restricted', operation_scopes: [{ country_code: 'TZ', region_name: 'dodoma ' }] }, hubs).map((hub) => hub.id), ['h1']);
  assert.equal(hubsInScope({ operation_scope_mode: 'restricted', operation_scopes: [{ country_code: 'TZ', region_name: null }] }, hubs).length, 2);
  assert.equal(hubsInScope({ operation_scope_mode: 'restricted', operation_scopes: [] }, hubs).length, 0);
});

test('quote status moves only forward, and each step needs the right role', () => {
  assert.equal(allowedTransition('quoted', 'accepted'), 'eoffice.intake');
  assert.equal(allowedTransition('procured', 'packed'), 'eoffice.dispatch');
  assert.equal(allowedTransition('delivered', 'quoted' as never), null);
  assert.equal(allowedTransition('procuring', 'cancelled'), null, 'nothing is cancelled once money is spent at the market');
});

test('mall scope follows the platform operation areas (country / region / district codes)', async () => {
  const { mallsInScope, defaultMall } = await import('../src/eoffice/router.ts');
  const malls = [
    { id: 'dod', region_name: 'Dodoma', country_code: 'TZ', region_code: '03', district_code: null },
    { id: 'dar', region_name: 'Dar es Salaam', country_code: 'TZ', region_code: '02', district_code: null },
    { id: 'ila', region_name: 'Dar es Salaam', country_code: 'TZ', region_code: '02', district_code: 'Ilala' },
  ];
  const restricted = (operation_scopes: object[]) => ({ operation_scope_mode: 'restricted' as const, operation_scopes });
  assert.deepEqual(mallsInScope(restricted([{ country_code: 'TZ', region_code: '03' }]), malls).map((m) => m.id), ['dod']);
  assert.deepEqual(mallsInScope(restricted([{ country_code: 'TZ', region_code: '02', district_code: 'Kinondoni' }]), malls).map((m) => m.id), ['dar']);
  assert.equal(mallsInScope(restricted([{ country_code: 'TZ' }]), malls).length, 3);
  assert.equal(mallsInScope(restricted([{ country_code: 'KE' }]), malls).length, 0);
  assert.equal(defaultMall({ operation_scopes: [{ country_code: 'TZ', region_code: '02' }] }, malls)?.id, 'dar');
});

test('customer message keeps every amount and the quotation code', async () => {
  const { englishMessage, languageCode } = await import('../src/eoffice/message.ts');
  const text = englishMessage({
    code: 'EQ-1001', customer_name: 'Neema Juma', delivery_area: 'Kisasa', delivery_date: '2026-12-20', delivery_window: 'morning',
    delivery_fee: 2000, subtotal: 6500, lines: [{ name: 'Tomatoes', qty: 2, unit: 'kg', line_total: 6000 }, { name: 'Sukuma wiki', qty: 1, unit: 'bunch', line_total: 500 }],
  }, 'Dodoma mall');
  assert.match(text, /EQ-1001/);
  assert.match(text, /TZS 6,000/);
  assert.match(text, /Total: TZS 8,500/);
  assert.match(text, /^Hello Neema,/);
  assert.equal(languageCode('SW'), 'sw');
  assert.equal(languageCode('und'), null);
  assert.equal(languageCode('<script>'), null);
});

test('order messages keep the code and exact amounts for every kind', async () => {
  const { orderMessage, ORDER_MESSAGE_KINDS } = await import('../src/eoffice/message.js');
  const order = { code: 'AB12CD34', customer_name: 'Amina Said', status: 'pending', area: 'Kisasa', delivery_fee: 3000, lines: [{ name: 'Tomatoes', qty: 2, unit: 'kg', line_total: 6000 }, { name: 'Rice', qty: 1.5, unit: 'kg', line_total: 4500 }] };
  for (const kind of ORDER_MESSAGE_KINDS) {
    const text = orderMessage(order, kind);
    assert.match(text, /AB12CD34/);
    assert.match(text, /^Hello Amina,/);
    assert.match(text, /You order, We deliver\.$/);
  }
  const summary = orderMessage(order, 'summary');
  assert.match(summary, /- Rice, 1\.5 kg: TZS 4,500/);
  assert.match(summary, /Total: TZS 13,500/);
});

test('platform orders run end to end; ledger splits channels and the cash drawer', async () => {
  const { allowedTransition: next, channelTotals, cashTotals, channelOf, ORDER_STATUS_FOR } = await import('../src/eoffice/router.ts');
  assert.equal(next('accepted', 'packed'), null, 'office quotations go through the market first');
  assert.equal(next('accepted', 'packed', 'platform'), 'eoffice.dispatch', 'farm-supplied platform orders may skip the market');
  assert.equal(next('procured', 'packed', 'platform'), 'eoffice.dispatch');
  assert.equal(ORDER_STATUS_FOR.dispatched, 'en_route');
  const quotes = [
    { status: 'delivered', source: 'platform', subtotal: 10000, delivery_fee: 2000 },
    { status: 'accepted', source: 'text', subtotal: 5000, delivery_fee: 1000 },
    { status: 'quoted', source: 'manual', subtotal: 9000, delivery_fee: 0 },
    { status: 'delivered', source: 'pos', payment_method: 'cash', subtotal: 3000, delivery_fee: 0 },
    { status: 'delivered', source: 'pos', payment_method: 'mobile_money', subtotal: 4000, delivery_fee: 0 },
    { status: 'cancelled', source: 'pos', payment_method: 'cash', subtotal: 99999, delivery_fee: 0 },
  ];
  assert.deepEqual(channelTotals(quotes), { online: { orders: 1, value: 12000 }, office: { orders: 1, value: 6000 }, store: { orders: 2, value: 7000 } });
  const cash = cashTotals([
    { kind: 'cash_in', amount: 5000 }, { kind: 'expense', amount: 1500, payment_method: 'cash' },
    { kind: 'expense', amount: 800, payment_method: 'mobile_money' }, { kind: 'cash_out', amount: 2000 }, { kind: 'note', amount: null },
  ], quotes);
  assert.equal(cash.drawer, 3000 + 5000 - 2000 - 1500);
  assert.equal(cash.expenses, 2300);
  assert.deepEqual(cash.sales_by_method, { cash: 3000, mobile_money: 4000 });
  assert.equal(channelOf('online.placed'), 'online');
  assert.equal(channelOf('pos.sale'), 'store');
  assert.equal(channelOf('price.set'), 'market');
  assert.equal(channelOf('quote.dispatched'), 'road');
  assert.equal(channelOf('quote.create'), 'office');
});

test('the weekly summary covers every channel and compares with the week before', async () => {
  const { weekSummary } = await import('../src/eoffice/week.ts');
  const q = (id: string, at: string, source: string, subtotal: number, status = 'delivered', phone = '0712345678') =>
    ({ id, status, source, subtotal, delivery_fee: 0, customer_name: `C${id}`, customer_phone: phone, created_at: at, payment_method: null });
  const summary = weekSummary({
    end: '2026-12-20',
    quotes: [
      q('a', '2026-12-14T06:00:00Z', 'platform', 10000),
      q('b', '2026-12-20T05:00:00Z', 'pos', 3000, 'delivered', ''),
      q('c', '2026-12-19T22:30:00Z', 'text', 7000, 'accepted', '0799999999'), // 01:30 on the 20th in Tanzania
      q('d', '2026-12-18T08:00:00Z', 'manual', 9999, 'cancelled'),
      q('e', '2026-12-18T08:00:00Z', 'manual', 5000, 'quoted'),
    ],
    previous: [q('p', '2026-12-10T08:00:00Z', 'text', 10000)],
    lines: [
      { quote_id: 'a', name: 'Tomatoes', unit: 'kg', qty: 2, line_total: 6000 },
      { quote_id: 'c', name: 'Tomatoes', unit: 'kg', qty: 1.5, line_total: 4000 },
      { quote_id: 'd', name: 'Rice', unit: 'kg', qty: 9, line_total: 9999 },
    ],
  });
  assert.equal(summary.start, '2026-12-14');
  assert.deepEqual(summary.totals, { orders: 3, value: 20000, average: 6667, delivered: 2, cancelled: 1, waiting: 1, customers: 2 });
  assert.equal(summary.change.value, 100);
  assert.deepEqual(summary.channels, { online: { orders: 1, value: 10000 }, office: { orders: 1, value: 7000 }, store: { orders: 1, value: 3000 } });
  assert.equal(summary.by_day.at(-1)!.value, 10000, 'the 01:30 order counts on the 20th');
  assert.deepEqual(summary.top_items, [{ name: 'Tomatoes', unit: 'kg', qty: 3.5, value: 10000, orders: 2 }]);
  assert.equal(summary.market, null);
});

test('removing items: database refusals become clear answers, anything else stays an error', () => {
  const cases: [string, number][] = [['ORDER_LOCKED', 409], ['ORDER_PAID_ONLINE', 409], ['WOULD_EMPTY_ORDER', 409], ['ITEM_NOT_IN_ORDER', 400], ['ORDER_NOT_FOUND', 404]];
  for (const [code, status] of cases) {
    const error = removalError(`P0001: ${code}`);
    assert.ok(error instanceof HttpError, code);
    assert.equal((error as HttpError).status, status);
  }
  const other = removalError('connection reset');
  assert.ok(!(other instanceof HttpError));
  // The migration refuses online-paid and dispatched orders and keeps a record of every removal.
  const sql = readFileSync(new URL('../../supabase/migrations/20261230090000_remove_order_items.sql', import.meta.url), 'utf8');
  for (const word of ['ORDER_LOCKED', 'ORDER_PAID_ONLINE', 'WOULD_EMPTY_ORDER', 'order_item_removals', 'cancel_return']) assert.ok(sql.includes(word), word);
});
