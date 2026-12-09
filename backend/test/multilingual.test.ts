import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createGoogleTranslator, englishName, interpretSearch, queryTokens, swahiliTerms } from '../src/multilingual.js';

test('bilingual catalog names are shown in English only, keeping grade and variety', () => {
  const cases: [string, string][] = [
    ['Tomatoes/Nyanya- Grade B', 'Tomatoes - Grade B'],
    ['Cooking oil/ Mafuta ya kupikia', 'Cooking oil'],
    ['Banana/Ndizi, Bukoba', 'Banana, Bukoba'],
    ['Banana/ Ndizi Mzuzu (Plantain)', 'Banana (Plantain)'],
    ['Papaya/ Papai  Grade- B', 'Papaya - Grade B'],
    ['Garlic/ Swaumu Grade- A', 'Garlic - Grade A'],
    ['Avocado/parachichi-Grade B', 'Avocado - Grade B'],
    ['Bell pepper/Hoho, Green- Premium', 'Bell pepper, Green- Premium'],
    ['Squash/ Butternut- Grade A', 'Squash Butternut - Grade A'],
    ['Solanum /Nyanya Chungu- Grade B', 'Solanum - Grade B'],
    ['Onions/ Vitunguu', 'Onions'],
    ['Kale', 'Kale'],
    ['Potato, Irish', 'Potato, Irish'],
    ['Sweet-potato leaves- Matembele', 'Sweet-potato leaves- Matembele'],
  ];
  for (const [stored, shown] of cases) assert.equal(englishName(stored), shown, stored);
});

test('Swahili shopping words map to English catalog terms, phrases first', () => {
  assert.deepEqual(swahiliTerms('Nataka nyanya kilo mbili'), ['tomatoes']);
  assert.deepEqual(swahiliTerms('vitunguu saumu'), ['garlic']);
  assert.deepEqual(swahiliTerms('viazi vitamu na mchele'), ['potato, sweet', 'rice']);
  assert.deepEqual(swahiliTerms('MAHARAGE!'), ['beans']);
  assert.deepEqual(swahiliTerms('tomatoes'), []);
  assert.deepEqual(queryTokens('Nataka nyanya kilo mbili please'), ['nyanya']);
});

const catalog = [
  { id: '1', name: 'Tomatoes/Nyanya- Grade B' },
  { id: '2', name: 'Potato, sweet' },
  { id: '3', name: 'Rice-Mbeya' },
  { id: '4', name: 'Onions/ Vitunguu' },
  { id: '5', name: 'Garlic/ Swaumu- Essential' },
];
const search = (term: string) => catalog.filter((item) => item.name.toLowerCase().includes(term.toLowerCase()));

test('a Swahili search with no direct match is understood without Google', async () => {
  let called = false;
  const translate = async () => { called = true; return null; };
  const { results, interpretation } = await interpretSearch('viazi vitamu na mchele', search, translate, (item) => item.id);
  assert.deepEqual(results.map((item) => item.id), ['2', '3']);
  assert.equal(interpretation?.via, 'swahili');
  assert.equal(called, false);
});

test('other languages go through the translator and match English names', async () => {
  const translate = async (text: string) => (text === 'tomates' ? { text: 'tomatoes', source: 'fr' } : null);
  const { results, interpretation } = await interpretSearch('tomates', search, translate, (item) => item.id);
  assert.deepEqual(results.map((item) => item.id), ['1']);
  assert.deepEqual(interpretation, { query: 'tomates', terms: ['tomatoes'], via: 'google', language: 'fr' });
});

test('plural translations still match singular catalog names', async () => {
  const translate = async () => ({ text: 'sweet potatoes', source: 'es' });
  const { results } = await interpretSearch('batatas', search, translate, (item) => item.id);
  assert.deepEqual(results.map((item) => item.id), ['2']);
});

test('no translator or no translation means no results, never an error', async () => {
  assert.deepEqual((await interpretSearch('xyzzy', search, null, (item) => item.id)).results, []);
  assert.deepEqual((await interpretSearch('xyzzy', search, async () => null, (item) => item.id)).results, []);
});

test('the Google translator calls v2 with target English, caches, and fails soft', async () => {
  const calls: { url: string; body: any }[] = [];
  const fetchImpl = (async (url: string, init: any) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ data: { translations: [{ translatedText: 'onions', detectedSourceLanguage: 'fr' }] } }), { status: 200 });
  }) as unknown as typeof fetch;
  const translate = createGoogleTranslator({ apiKey: 'k', fetchImpl });
  assert.deepEqual(await translate('oignons'), { text: 'onions', source: 'fr' });
  assert.deepEqual(await translate('Oignons'), { text: 'onions', source: 'fr' });
  assert.equal(calls.length, 1, 'second lookup served from cache');
  assert.match(calls[0].url, /translation\.googleapis\.com\/language\/translate\/v2/);
  assert.deepEqual(calls[0].body, { q: 'oignons', target: 'en', format: 'text' });

  const failing = createGoogleTranslator({ apiKey: 'k', fetchImpl: (async () => new Response('denied', { status: 403 })) as unknown as typeof fetch });
  assert.equal(await failing('oignons'), null);
  const throwing = createGoogleTranslator({ apiKey: 'k', fetchImpl: (async () => { throw new Error('offline'); }) as unknown as typeof fetch });
  assert.equal(await throwing('oignons'), null);
});
