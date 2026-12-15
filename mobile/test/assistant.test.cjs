const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'assistant.ts'), 'utf8');
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const moduleShim = { exports: {} };
new Function('module', 'exports', 'require', javascript)(moduleShim, moduleShim.exports, require);
const lib = moduleShim.exports;

test('server events split across chunks are parsed once complete', () => {
  const seen = [];
  const parse = lib.createEventParser((event, data) => seen.push([event, data]));
  parse('event: text\ndata: {"delta":"Hab');
  parse('ari"}\n\nevent: done\ndata: {"session_id":"s1"}\n\n');
  assert.deepEqual(seen, [['text', { delta: 'Habari' }], ['done', { session_id: 's1' }]]);
});

test('the UTF-8 fallback keeps characters split between chunks', () => {
  const realDecoder = globalThis.TextDecoder;
  globalThis.TextDecoder = undefined;
  try {
    const decode = lib.createUtf8Decoder();
    const bytes = Buffer.from('Tufaha – 苹果 ✓', 'utf8');
    const text = decode(bytes.subarray(0, 9)) + decode(bytes.subarray(9, 13)) + decode(bytes.subarray(13));
    assert.equal(text, 'Tufaha – 苹果 ✓');
  } finally {
    globalThis.TextDecoder = realDecoder;
  }
});

test('the wake word hears Saplaya and supplier, with or without a request', () => {
  assert.ok(lib.WAKE_WORD.exec('Saplaya'));
  assert.ok(lib.WAKE_WORD.exec('hey supplier add two apples'));
  const match = lib.WAKE_WORD.exec('ok saplaya nipe ndizi tano');
  assert.equal('ok saplaya nipe ndizi tano'.slice(match.index + match[0].length), 'nipe ndizi tano');
  assert.equal(lib.WAKE_WORD.exec('I bought apples'), null);
});

test('reply languages map to speech regions', () => {
  assert.equal(lib.speechRegion('sw'), 'sw-TZ');
  assert.equal(lib.speechRegion('fr-CA'), 'fr-CA');
  const [sentences, rest] = lib.takeSentences('Sawa. Nimeongeza ndizi! Kitu kingine');
  assert.deepEqual(sentences, ['Sawa.', 'Nimeongeza ndizi!']);
  assert.equal(rest, 'Kitu kingine');
});
