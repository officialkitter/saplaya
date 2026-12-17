const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'product-images.ts'), 'utf8');
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const context = { exports: {} };
vm.runInNewContext(javascript, context);
const images = context.exports;

test('cleaned photos load at the size the screen needs', () => {
  const url = 'https://x.supabase.co/storage/v1/object/public/catalog-product-images/catalog/clean/abc-w1200.webp';
  assert.equal(images.photoSizeUrl(url, 400), url.replace('-w1200', '-w400'));
  assert.equal(images.photoSizeUrl(url, 800), url.replace('-w1200', '-w800'));
  assert.equal(images.photoSizeUrl('https://x.co/old.jpg', 400), 'https://x.co/old.jpg');
});

test('a product without a photo gets a white tile with its name, never a stock photo', () => {
  assert.equal('productPhotoUrl' in images, false);
  const tile = decodeURIComponent(images.generatedProductPhotoUri('Mango'));
  assert.match(tile, /fill="#ffffff"/);
  assert.match(tile, /Mango/);
});
