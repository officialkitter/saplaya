const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'variants.ts'), 'utf8');
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const context = { exports: {} };
vm.runInNewContext(javascript, context);
const v = context.exports;

const drawer = (id, variant, extra = {}) => ({ id, name: 'Banana', unit: 'piece', retail_price: 250, wholesale_price: 200, image_url: `https://img/${id}.jpg`, variant: { family: { id: 'f' }, packs: [], ...variant }, ...extra });

test('packaged price follows the server prices and scales volume prices', () => {
  const product = { retail_price: 1000, wholesale_price: 800, package_prices: { classic: { retail: 1120, wholesale: 896 }, premium: { retail: 1330, wholesale: 1064 } } };
  assert.equal(v.packagedPrice(product, 1000, 'essential'), 1000);
  assert.equal(v.packagedPrice(product, 1000, undefined), 1000);
  assert.equal(v.packagedPrice(product, 1000, 'premium'), 1330);
  assert.equal(v.packagedPrice(product, 800, 'classic'), 896);
  assert.equal(v.packagedPrice(product, 900, 'classic'), 1008);
  assert.equal(v.packagedPrice({ retail_price: 1000, wholesale_price: 800 }, 1000, 'premium'), 1000);
});

test('each packaging level includes the details of the levels below it', () => {
  assert.equal(v.packageFeatures('essential').length, 4);
  assert.equal(v.packageFeatures('classic').length, 8);
  assert.equal(v.packageFeatures('premium').length, 13);
});

test('options group by heading and switching keeps the other choices', () => {
  const drawers = [
    drawer('a', { variety: 'Malindi', color: 'yellow' }),
    drawer('b', { variety: 'Malindi', color: 'green' }),
    drawer('c', { variety: 'Mzuzu', color: 'green' }, { retail_price: 300 }),
    drawer('d', { variety: 'Mzuzu', color: 'yellow', custom: [{ name: 'Shape', value: 'Long' }] }),
  ];
  const groups = v.drawerDimensions(drawers);
  assert.deepEqual([...groups.map((g) => g.label)], ['Type', 'Colour', 'Shape']);
  assert.deepEqual([...groups[2].values], ['Long', '__standard']);
  assert.equal(v.choiceLabel('color', 'yellow'), 'Yellow');
  assert.equal(v.choiceLabel('custom:Shape', '__standard'), 'Standard');
  assert.equal(v.drawerFor(drawers, drawers[1], 'variety', 'Mzuzu').id, 'c');
  assert.equal(v.drawerTitle(drawers[3], drawers), 'Mzuzu · Yellow · Long');
});

test('option photos list each image once', () => {
  const drawers = [drawer('a', {}), drawer('b', {}, { image_url: 'https://img/a.jpg' }), drawer('c', {}, { image_url: null })];
  assert.deepEqual([...v.optionPhotos(drawers).map((p) => p.drawer.id)], ['a']);
});
