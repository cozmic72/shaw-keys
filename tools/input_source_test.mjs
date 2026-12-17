// Input source: whether the user types Latin for the layout to remap ("mapped")
// or on their own OS Shavian keyboard ("os"). The letters tell us which, and
// punctuation follows them: on IGC `-` is bound to 𐑡, so remapping an OS
// keyboard's hyphen made a passage hyphen untypable. See docs/decisions.md,
// "Punctuation follows the letters' keyboard".
//
// Usage: node tools/input_source_test.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const layoutKeys = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, `keyboard_layout_${name}.json`), 'utf8'));
const IGC = layoutKeys('igc');
const JAFL = layoutKeys('jafl');
const TWO_LAYER = layoutKeys('2layer');

let passed = 0, failed = 0;
async function check(name, fn) {
  try { await fn(); console.log('  ok  ' + name); passed++; }
  catch (e) { console.log('FAIL  ' + name + '\n        ' + e.message); failed++; }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function assertEq(got, want, what) {
  assert(got === want, `${what}: got ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
}

const PEEP = '\u{10450}';

// The library keeps the source at module scope, so each case gets a fresh import.
let loadCount = 0;
async function loadLibrary() {
  const keyboardElement = { id: 'shawKeys', style: { display: 'block' } };
  globalThis.window = {};
  globalThis.document = {
    activeElement: null,
    addEventListener() {}, removeEventListener() {},
    querySelector: () => null, querySelectorAll: () => [],
    getElementsByTagName: () => [],
    getElementById: (id) => (id === 'shawKeys' ? keyboardElement : null),
    contains: () => true,
  };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.InputEvent = class {
    constructor(type, init) { Object.assign(this, init); this.type = type; this.defaultPrevented = false; }
    preventDefault() { this.defaultPrevented = true; }
  };
  Object.defineProperty(globalThis, 'navigator', {
    value: { platform: 'MacIntel', userAgent: 'node' }, configurable: true });
  const { ShawKeys } = await import(`../shaw-keys.js?t=${++loadCount}`);
  ShawKeys._internal.registerLayout('igc', IGC);
  ShawKeys._internal.registerLayout('jafl', JAFL);
  ShawKeys._internal.registerLayout('2layer', TWO_LAYER);
  return ShawKeys;
}

// One `input` event through the host-pipeline translator, as shaw-type's typing
// field sees it: the browser has already appended `data` to the field.
function typeVia(api, data, { trusted = true, inputType = 'insertText', isComposing = false, layout = 'igc' } = {}) {
  const event = { data, inputType, isComposing, isTrusted: trusted, target: { selectionStart: data.length } };
  return api.translateInputEvent(event, data, layout, true).eventData;
}

await check('the source starts as "mapped", and IGC remaps ; and -', async () => {
  const api = await loadLibrary();
  assertEq(api.getInputSource(), 'mapped', 'initial source');
  assertEq(typeVia(api, ';'), IGC.keys[';'], ';');
  assertEq(typeVia(api, '-'), IGC.keys['-'], '-');
});

await check('a trusted Shavian letter switches the source to "os"', async () => {
  const api = await loadLibrary();
  assertEq(typeVia(api, PEEP), PEEP, 'the Shavian letter itself');
  assertEq(api.getInputSource(), 'os', 'source');
});

await check('after an OS-typed letter, ; - and digits pass through unchanged', async () => {
  const api = await loadLibrary();
  typeVia(api, PEEP);
  for (const ch of [';', '-', '1']) assertEq(typeVia(api, ch), ch, ch);
  assertEq(api.getInputSource(), 'os', 'punctuation must not move the source');
});

await check('a trusted mapped Latin letter switches back to "mapped" and remaps', async () => {
  const api = await loadLibrary();
  typeVia(api, PEEP);
  assertEq(typeVia(api, 'a'), IGC.keys.a, 'a');
  assertEq(api.getInputSource(), 'mapped', 'source');
  assertEq(typeVia(api, '-'), IGC.keys['-'], '- after a mapped letter');
});

await check('untrusted events (Shaw Keys taps) do not change the source', async () => {
  const api = await loadLibrary();
  typeVia(api, PEEP, { trusted: false });
  assertEq(api.getInputSource(), 'mapped', 'after an untrusted Shavian letter');
  typeVia(api, PEEP);
  assertEq(typeVia(api, 'a', { trusted: false }), IGC.keys.a, 'an untrusted a still remaps');
  assertEq(api.getInputSource(), 'os', 'after an untrusted Latin letter');
});

await check('a paste does not change the source', async () => {
  const api = await loadLibrary();
  typeVia(api, PEEP, { inputType: 'insertFromPaste' });
  assertEq(api.getInputSource(), 'mapped', 'source');
});

await check('trusted Shavian composition (Android) switches the source to "os"', async () => {
  for (const options of [{ inputType: 'insertCompositionText', isComposing: true }, { isComposing: true }]) {
    const api = await loadLibrary();
    typeVia(api, PEEP, options);
    assertEq(api.getInputSource(), 'os', `source after ${JSON.stringify(options)}`);
  }
});

await check('untrusted Shavian composition does not change the source', async () => {
  const api = await loadLibrary();
  typeVia(api, PEEP, { inputType: 'insertCompositionText', isComposing: true, trusted: false });
  assertEq(api.getInputSource(), 'mapped', 'source');
});

await check('Latin composition does not change the source', async () => {
  const api = await loadLibrary();
  typeVia(api, PEEP);
  typeVia(api, 'a', { inputType: 'insertCompositionText', isComposing: true });
  typeVia(api, 'a', { isComposing: true });
  assertEq(api.getInputSource(), 'os', 'source');
});

await check('a shifted Latin letter the layout binds switches to "mapped" and remaps', async () => {
  const api = await loadLibrary();
  typeVia(api, PEEP, { layout: 'jafl' });
  assertEq(typeVia(api, 'A', { layout: 'jafl' }), JAFL.keys.A, 'A on jafl');
  assertEq(api.getInputSource(), 'mapped', 'source');
});

await check('a shifted Latin letter the layout leaves unbound changes nothing', async () => {
  const api = await loadLibrary();
  typeVia(api, PEEP, { layout: '2layer' });
  assert(!TWO_LAYER.keys.Y, '2layer now binds Y; pick another unbound capital');
  assertEq(typeVia(api, 'Y', { layout: '2layer' }), 'Y', 'Y on 2layer');
  assertEq(api.getInputSource(), 'os', 'source');
});

await check('a Latin letter bound to punctuation still remaps under "os"', async () => {
  for (const [layout, key, keys] of [['jafl', 'p', JAFL.keys], ['2layer', 'y', TWO_LAYER.keys]]) {
    const api = await loadLibrary();
    typeVia(api, PEEP, { layout });
    assertEq(typeVia(api, key, { layout }), keys[key], `${key} on ${layout}`);
    assertEq(api.getInputSource(), 'mapped', `source after ${key} on ${layout}`);
  }
});

await check('space never changes the source, and stays a space', async () => {
  const api = await loadLibrary();
  assertEq(typeVia(api, ' '), ' ', 'space under "mapped"');
  assertEq(api.getInputSource(), 'mapped', 'source');
  typeVia(api, PEEP);
  assertEq(typeVia(api, ' '), ' ', 'space under "os"');
  assertEq(api.getInputSource(), 'os', 'source');
});

await check('setInputSource restores a saved source, so punctuation passes from the start', async () => {
  const api = await loadLibrary();
  api.setInputSource('os');
  assertEq(typeVia(api, '-'), '-', '-');
  api.setInputSource('mapped');
  assertEq(typeVia(api, '-'), IGC.keys['-'], '- once restored to "mapped"');
});

await check('setInputSource refuses an unknown source', async () => {
  const api = await loadLibrary();
  let threw = false;
  try { api.setInputSource('keyboard'); } catch (e) { threw = e.message.includes('keyboard'); }
  assert(threw, 'accepted "keyboard"');
  assertEq(api.getInputSource(), 'mapped', 'source');
});

await check('isShavianText tests the first code point', async () => {
  const api = await loadLibrary();
  assert(api.isShavianText(PEEP + 'a'), 'a Shavian letter');
  assert(!api.isShavianText('a' + PEEP), 'a Latin letter');
  assert(!api.isShavianText('·'), 'the namer dot');
});

// The library's own interception path must follow the same rule.
function fakeInput() {
  const listeners = {};
  return {
    tagName: 'INPUT', type: 'text', value: '',
    selectionStart: 0, selectionEnd: 0, isContentEditable: false,
    setSelectionRange(s, e) { this.selectionStart = s; this.selectionEnd = e; },
    getAttribute: () => null, hasAttribute: () => false,
    removeAttribute() {}, setAttribute() {},
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    removeEventListener() {}, dispatchEvent: () => true,
    _fire(type, ev) { (listeners[type] || []).forEach(fn => fn(ev)); },
  };
}

function pressInto(field, data) {
  const event = new globalThis.InputEvent('beforeinput',
    { bubbles: true, cancelable: true, inputType: 'insertText', data, isTrusted: true });
  field._fire('beforeinput', event);
  if (event.defaultPrevented) return;
  field.value += data;
  field.setSelectionRange(field.value.length, field.value.length);
}

await check('enableInterception notes the source while the keyboard is hidden', async () => {
  const api = await loadLibrary();
  const field = fakeInput();
  api.enableInterception(field, { layout: 'igc' });
  globalThis.document.getElementById('shawKeys').style.display = 'none';
  pressInto(field, PEEP);
  assertEq(api.getInputSource(), 'os', 'source');
});

await check('enableInterception: after an OS-typed letter, - inserts itself', async () => {
  const api = await loadLibrary();
  const field = fakeInput();
  api.enableInterception(field, { layout: 'igc' });
  pressInto(field, '-');
  pressInto(field, PEEP);
  pressInto(field, '-');
  assertEq(field.value, IGC.keys['-'] + PEEP + '-', 'field');
  assertEq(api.getInputSource(), 'os', 'source');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
