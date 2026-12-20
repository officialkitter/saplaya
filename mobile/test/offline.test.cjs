const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'offline.ts'), 'utf8');
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText;
const store = new Map();
const AsyncStorage = {
  getItem: async (key) => (store.has(key) ? store.get(key) : null),
  setItem: async (key, value) => { store.set(key, value); },
  removeItem: async (key) => { store.delete(key); },
  multiRemove: async (keys) => { keys.forEach((key) => store.delete(key)); },
};
const context = {
  exports: {},
  require: (name) => {
    if (name === '@react-native-async-storage/async-storage') return { __esModule: true, default: AsyncStorage };
    if (name === '@react-native-community/netinfo') return { __esModule: true, default: { addEventListener: () => () => {} } };
    if (name === 'react') return { useEffect: () => {}, useState: (value) => [value, () => {}] };
    if (name === './prefs') return { pref: () => true };
    return {};
  },
};
vm.runInNewContext(javascript, context);
const { withSavedCopy, isOnline, isNetworkFailure } = context.exports;
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test('the last good copy is served when there is no signal', async () => {
  assert.equal(JSON.stringify(await withSavedCopy('products', async () => ({ items: [1, 2] }))), '{"items":[1,2]}');
  await settle();
  const offline = await withSavedCopy('products', async () => { throw new Error('Network request failed.'); });
  assert.equal(JSON.stringify(offline), '{"items":[1,2]}');
  assert.equal(isOnline(), false);
  await withSavedCopy('products', async () => ({ items: [3] }));
  assert.equal(isOnline(), true);
});

test('server refusals are not hidden behind a saved copy, and nothing saved still fails', async () => {
  await assert.rejects(withSavedCopy('products', async () => { throw new Error('The request failed (404).'); }), /404/);
  await assert.rejects(withSavedCopy('never-saved', async () => { throw new Error('The request timed out.'); }), /timed out/);
  assert.equal(isNetworkFailure(new Error('Network request failed.')), true);
  assert.equal(isNetworkFailure(new Error('Not allowed')), false);
});
