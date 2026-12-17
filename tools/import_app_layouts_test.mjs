// The converter from the app's mappings to the built-in layouts, and the
// layouts it wrote.
//
// Usage: node tools/import_app_layouts_test.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BUILT_INS, parseAppMapping, webLayoutOf } from './import_app_layouts.mjs';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// custom-layouts.js pulls in shaw-keys.js, which touches the DOM at module scope.
globalThis.window = globalThis;
globalThis.document = {
    addEventListener() {}, removeEventListener() {},
    querySelectorAll: () => [], querySelector: () => null,
    getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }),
};
globalThis.localStorage = {
    _v: {}, getItem(k) { return this._v[k] ?? null; },
    setItem(k, v) { this._v[k] = String(v); }, removeItem(k) { delete this._v[k]; },
};
const { CustomLayouts } = await import(pathToFileURL(path.join(HERE, 'custom-layouts.js')));
const { ShawKeys } = await import(pathToFileURL(path.join(HERE, 'shaw-keys.js')));

let passed = 0, failed = 0;
function check(name, fn) {
    try { fn(); console.log('  ok  ' + name); passed++; }
    catch (e) { console.log('FAIL  ' + name + '\n        ' + e.message); failed++; }
}
function assertThrows(fn, expectedMessage, msg) {
    try { fn(); } catch (e) {
        if (e.message.includes(expectedMessage)) return;
        throw new Error(`${msg}: threw ${JSON.stringify(e.message)}`);
    }
    throw new Error(msg + ': did not throw');
}
function assertEqual(actual, expected, msg) {
    const a = JSON.stringify(actual), e = JSON.stringify(expected);
    if (a !== e) throw new Error(`${msg}: expected ${e}, got ${a}`);
}

const WEB = { displayName: 'Web name', shavianDisplayName: '𐑢𐑧𐑚', keys: { a: '𐑨', ' ': ' ' }, ligatures: {} };
const APP = parseAppMapping(`{
  "geometry": "imperial",
  // A comment, and a "//" inside a string survives.
  "keys": { "a": "𐑪", "A": " ", "/": "//", "\\"": "'", "}": "]", ">": "|" },
  "ligatures": { "𐑼": [["𐑩", "𐑮"]], "𐑾": [["𐑦", "𐑩"]] },
  "option": { "a": "ɒ" }
}`);

check('app faces replace the web keys; blank faces stay unbound; the space bar is bound', () => {
    const layout = webLayoutOf(APP, WEB, BUILT_INS.jafl);
    assertEqual(layout.keys, { a: '𐑪', '/': '//', '"': "'", '}': ']', '>': '|', ' ': ' ' }, 'keys');
});

check('the blank-face rule matches the import of an app layout file', () => {
    const imported = ShawKeys._internal.splitImportedLayout({ formatVersion: 2, keys: APP.keys }).bare.keys;
    assertEqual(webLayoutOf(APP, WEB, BUILT_INS.jafl).keys, imported, 'keys');
});

check('the web metadata is kept and the app-only fields are dropped', () => {
    const layout = webLayoutOf(APP, WEB, BUILT_INS.jafl);
    assertEqual(Object.keys(layout), ['displayName', 'shavianDisplayName', 'keys', 'ligatures'], 'fields');
    assertEqual(layout.displayName, 'Web name', 'displayName');
});

check('imperial and igc keep the browser substitutes for the keys phones hide', () => {
    for (const name of ['imperial', 'igc']) {
        const keys = webLayoutOf(APP, WEB, BUILT_INS[name]).keys;
        assertEqual([keys['"'], keys['}'], keys['>']], ['𐑶', '𐑠', '·'], name);
    }
});

check("qwerty's - key types a hyphen; Shift+- keeps the app's face", () => {
    const keys = webLayoutOf({ keys: { '-': '–', '_': '—' } }, WEB, BUILT_INS.qwerty).keys;
    assertEqual([keys['-'], keys['_']], ['-', '—'], 'faces');
});

check('qwerty keeps its five compound ligatures', () => {
    const layout = webLayoutOf({ keys: { '-': '–' } }, WEB, BUILT_INS.qwerty);
    assertEqual(layout.ligatures, {
        '𐑼': [['𐑩', '𐑮']], '𐑸': [['𐑭', '𐑮']], '𐑹': [['𐑷', '𐑮']],
        '𐑿': [['𐑘', '𐑵']], '𐑽': [['𐑾', '𐑮']],
    }, 'ligatures');
});

check("igc leaves out the app's 𐑾 from 𐑦𐑩 and keeps its other spellings", () => {
    assertEqual(Object.keys(webLayoutOf(APP, WEB, BUILT_INS.igc).ligatures), ['𐑼'], 'igc');
    assertEqual(Object.keys(webLayoutOf(APP, WEB, BUILT_INS.jafl).ligatures), ['𐑼', '𐑾'], 'jafl');
    const twoSpellings = { keys: APP.keys, ligatures: { '𐑾': [['𐑦', '𐑩'], ['𐑦', '𐑼']] } };
    assertEqual(webLayoutOf(twoSpellings, WEB, BUILT_INS.igc).ligatures, { '𐑾': [['𐑦', '𐑼']] }, 'other spelling');
});

check('a ruling the app no longer matches is an error', () => {
    assertThrows(() => webLayoutOf({ keys: APP.keys, ligatures: {} }, WEB, BUILT_INS.igc),
        'no longer spells 𐑾 as ["𐑦","𐑩"]', '𐑾 from 𐑦𐑩 absent');
    assertThrows(() => webLayoutOf({ keys: { '-': '–' }, ligatures: { '𐑼': [['𐑩', '𐑮']] } }, WEB, BUILT_INS.qwerty),
        'ligatures of its own', 'app qwerty ligatures');
    assertThrows(() => webLayoutOf({ keys: { '_': '—' } }, WEB, BUILT_INS.qwerty),
        'no longer binds "-"', 'qwerty - key unbound');
    assertThrows(() => webLayoutOf({ keys: { '-': '-' } }, WEB, BUILT_INS.qwerty),
        'now binds "-" to "-"; remove that ruling', 'app - key already a hyphen');
    const withoutBrace = Object.assign({}, APP.keys);
    delete withoutBrace['}'];
    assertThrows(() => webLayoutOf({ keys: withoutBrace, ligatures: APP.ligatures }, WEB, BUILT_INS.imperial),
        'no longer binds "}"', 'substitute key missing');
});

for (const name of Object.keys(BUILT_INS)) {
    check(`keyboard_layout_${name}.json passes validateLayout`, () => {
        const { keys, ligatures } = JSON.parse(fs.readFileSync(path.join(HERE, `keyboard_layout_${name}.json`), 'utf8'));
        CustomLayouts.validateLayout({ keys: keys, ligatures: ligatures });
    });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
