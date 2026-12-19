/**
 * Writes the shared contract fixtures from the gateway's TypeScript rules.
 * The Go and Java services are tested against these files, so all three always agree.
 * Run: cd backend && npx tsx ../eoffice/contracts/make-fixtures.ts
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

import { extractionJsonSchema, intakeSystemPrompt } from '../../backend/src/eoffice/intake.ts';
import { consolidate, ledgerSummary, priceMatrix, splitSlips, verifyChain, GENESIS_HASH } from '../../backend/src/eoffice/logic.ts';

const dir = new URL('./fixtures/', import.meta.url);
const save = (name: string, input: unknown, output: unknown) =>
  writeFileSync(new URL(`${name}.json`, dir), `${JSON.stringify({ input, output }, null, 2)}\n`);

const T = 'aaaaaaaa-0000-4000-8000-00000000000';
const consolidateInput = {
  date: '2026-12-20', run: 'morning' as const, cutoff: '10:00',
  zones: { Vegetables: 'Fresh produce', Grains: 'Grains and flour', Fruit: 'Fruit' },
  lines: [
    { line_id: 'l1', quote_id: 'q1', quote_code: 'EQ-1001', customer_name: 'Amina', created_at: '2026-12-19T15:00:00Z', catalog_product_id: `${T}1`, name: 'Tomatoes', unit: 'kg', grade: null, category: 'Vegetables', qty: 2.5, line_total: 7500 },
    { line_id: 'l2', quote_id: 'q2', quote_code: 'EQ-1002', customer_name: 'Baraka', created_at: '2026-12-20T06:30:00Z', catalog_product_id: `${T}1`, name: 'Tomatoes', unit: 'kg', grade: null, category: 'Vegetables', qty: 0.5, line_total: 1500 },
    { line_id: 'l3', quote_id: 'q2', quote_code: 'EQ-1002', customer_name: 'Baraka', created_at: '2026-12-20T06:30:00Z', catalog_product_id: null, name: 'Coriander ', unit: 'bunch', grade: null, category: 'Herbs', qty: 1, line_total: 200 },
    { line_id: 'l4', quote_id: 'q3', quote_code: 'EQ-1003', customer_name: 'Chausiku', created_at: '2026-12-20T06:59:59Z', catalog_product_id: `${T}2`, name: 'Sembe maize flour', unit: 'kg', grade: 'Azam', category: 'Grains', qty: 5, line_total: 12500 },
    { line_id: 'l5', quote_id: 'q4', quote_code: 'EQ-1004', customer_name: 'Daudi', created_at: '2026-12-20T07:00:00Z', catalog_product_id: `${T}1`, name: 'Tomatoes', unit: 'kg', grade: null, category: 'Vegetables', qty: 1, line_total: 3000 },
    { line_id: 'l6', quote_id: 'q1', quote_code: 'EQ-1001', customer_name: 'Amina', created_at: '2026-12-19T15:00:00Z', catalog_product_id: null, name: 'coriander', unit: 'Bunch', grade: null, category: 'Herbs', qty: 2, line_total: 400 },
    { line_id: 'l7', quote_id: 'q1', quote_code: 'EQ-1001', customer_name: 'Amina', created_at: '2026-12-19T15:00:00Z', catalog_product_id: `${T}3`, name: 'Bananas', unit: 'bunch', grade: null, category: 'Fruit', qty: 0.333, line_total: 1000 },
  ],
};
save('consolidate', consolidateInput, consolidate(consolidateInput));

const matrixInput = {
  floor_pct: 15, delivery_fees: 6000,
  items: [
    { item_key: 'a', name: 'Tomatoes', total_qty: 3, selling_value: 9000, baseline_buy_price: 2200, actual_buy_price: null, approved: false },
    { item_key: 'b', name: 'Sembe', total_qty: 5, selling_value: 12500, baseline_buy_price: null, actual_buy_price: 2200, approved: false },
    { item_key: 'c', name: 'Coriander', total_qty: 3, selling_value: 600, baseline_buy_price: null, actual_buy_price: 250, approved: false },
    { item_key: 'd', name: 'Bananas', total_qty: 0.333, selling_value: 1000, baseline_buy_price: null, actual_buy_price: null, approved: false },
    { item_key: 'e', name: 'Onions', total_qty: 4, selling_value: 10000, baseline_buy_price: 1800, actual_buy_price: 2050, approved: false },
    { item_key: 'f', name: 'Rice', total_qty: 10, selling_value: 38000, baseline_buy_price: 3000, actual_buy_price: 3300, approved: true },
    { item_key: 'g', name: 'Garlic', total_qty: 0.25, selling_value: 1000, baseline_buy_price: null, actual_buy_price: 3500, approved: false },
  ],
};
save('matrix', matrixInput, priceMatrix(matrixInput));

const splitInput = {
  quotes: [
    { id: 'q2', code: 'EQ-1002', customer_name: 'Baraka', customer_phone: '0712000002', delivery_area: 'Area D', delivery_address: null, delivery_window: 'morning', delivery_fee: 2000 },
    { id: 'q1', code: 'EQ-1001', customer_name: 'Amina', customer_phone: '0712000001', delivery_area: 'Kisasa', delivery_address: 'Near the school', delivery_window: 'morning', delivery_fee: 3000 },
    { id: 'q3', code: 'EQ-1003', customer_name: 'Chausiku', customer_phone: '0712000003', delivery_area: 'Area D', delivery_address: null, delivery_window: 'morning', delivery_fee: 1000 },
    { id: 'q9', code: 'EQ-1009', customer_name: 'No lines', customer_phone: '0712000009', delivery_area: 'Kisasa', delivery_address: null, delivery_window: 'morning', delivery_fee: 500 },
  ],
  lines: [
    { line_id: 'l1', quote_id: 'q1', name: 'Tomatoes', unit: 'kg', grade: null, qty: 2.5, line_total: 7500 },
    { line_id: 'l6', quote_id: 'q1', name: 'Coriander', unit: 'bunch', grade: null, qty: 2, line_total: 400 },
    { line_id: 'l2', quote_id: 'q2', name: 'Tomatoes', unit: 'kg', grade: null, qty: 0.5, line_total: 1500 },
    { line_id: 'l4', quote_id: 'q3', name: 'Sembe maize flour', unit: 'kg', grade: 'Azam', qty: 5, line_total: 12500 },
  ],
};
save('split', splitInput, splitSlips(splitInput));

const ledgerInput = {
  quotes: [
    { delivery_date: '2026-12-20', status: 'delivered', subtotal: 9100, delivery_fee: 3000, has_micro: true },
    { delivery_date: '2026-12-20', status: 'cancelled', subtotal: 5000, delivery_fee: 1000, has_micro: false },
    { delivery_date: '2026-12-21', status: 'accepted', subtotal: 12500, delivery_fee: 1000, has_micro: false },
    { delivery_date: '2026-12-20', status: 'packed', subtotal: 1500, delivery_fee: 2000, has_micro: false },
  ],
  batches: [
    { batch_date: '2026-12-20', bought_sales: 10600, market_cost: 8150 },
    { batch_date: '2026-12-19', bought_sales: 0, market_cost: 0 },
  ],
};
save('ledger', ledgerInput, ledgerSummary(ledgerInput));

// A small hash chain exactly as the database trigger builds it, plus a tampered copy.
const bodies = [
  '2026-12-20T06:00:00.000001Z|11111111-1111-4111-8111-111111111111|Amina Staff|quote.create|quote|q1||{"code": "EQ-1001", "lines": 3}',
  '2026-12-20T06:05:10.250000Z|11111111-1111-4111-8111-111111111111|Amina Staff|quote.accepted|quote|q1||{"code": "EQ-1001", "from": "quoted"}',
  '2026-12-20T07:12:00.000000Z|22222222-2222-4222-8222-222222222222|Juma Runner|price.set|batch|b1||{"changes": [{"item": "Tomatoes", "was": null, "price": 2400}]}',
];
let prev = GENESIS_HASH;
const entries = bodies.map((body, index) => {
  const hash = createHash('sha256').update(`${prev}|${body}`, 'utf8').digest('hex');
  const entry = { id: index + 1, body, prev_hash: prev, hash };
  prev = hash;
  return entry;
});
save('verify', { entries }, verifyChain(entries));
const tampered = entries.map((entry) => (entry.id === 2 ? { ...entry, body: entry.body.replace('quoted', 'cancelled') } : entry));
save('verify-tampered', { entries: tampered }, verifyChain(tampered));
console.log('fixtures written');

// ---------- Smart Intake contract: field list and prompt ----------



/** Flattens a JSON schema to "path: type|type" lines, so two schema generators can be compared. */
export function flatten(schema: any, path = '', out: string[] = []): string[] {
  const options = schema.anyOf ?? [schema];
  const types = new Set<string>();
  for (const option of options) {
    if (option.enum) types.add(`enum(${[...option.enum].sort().join(',')})`);
    else if (option.type === 'object') { types.add('object'); for (const [key, value] of Object.entries(option.properties ?? {})) flatten(value, `${path}.${key}`, out); }
    else if (option.type === 'array') { types.add('array'); flatten(option.items, `${path}[]`, out); }
    else for (const type of [option.type].flat()) types.add(type === 'integer' ? 'number' : type);
  }
  out.push(`${path || '$'}: ${[...types].sort().join('|')}`);
  return out.sort();
}
writeFileSync(new URL('./intake.fields.json', import.meta.url), `${JSON.stringify(flatten(extractionJsonSchema()), null, 2)}\n`);
writeFileSync(new URL('./intake-prompt.txt', import.meta.url), `${intakeSystemPrompt('{today}')}\n`);
console.log('intake contract written');
