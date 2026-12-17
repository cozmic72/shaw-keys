// Rewrite the five built-in keyboard_layout_*.json from the iOS/Mac app's
// mappings, with the owner's rulings applied (docs/decisions.md, "The built-in
// layouts are the app's full-size mappings").
//
// Usage: node tools/import_app_layouts.mjs "<shaw-imperial>/shaw-ios/Shaw Keys/Shaw Keys Core/Resources"

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const LIBRARY_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SPACE_BAR = ' ';
// The app's face for a key that types nothing.
const BLANK_FACE = ' ';

// The web hides the `, 1 and \ keys on phones, so their letters stay reachable here.
const PHONE_SUBSTITUTES = { '"': '𐑶', '}': '𐑠', '>': '·' };

const QWERTY_HYPHEN = { '-': '-' };

const QWERTY_COMPOUNDS = {
    '𐑼': [['𐑩', '𐑮']],
    '𐑸': [['𐑭', '𐑮']],
    '𐑹': [['𐑷', '𐑮']],
    '𐑿': [['𐑘', '𐑵']],
    '𐑽': [['𐑾', '𐑮']],
};

export const BUILT_INS = {
    imperial: { app: 'imperial', faces: PHONE_SUBSTITUTES },
    igc: { app: 'igc', faces: PHONE_SUBSTITUTES, droppedSpellings: { '𐑾': [['𐑦', '𐑩']] } },
    qwerty: { app: 'shaw-qwerty', faces: QWERTY_HYPHEN, ligatures: QWERTY_COMPOUNDS },
    '2layer': { app: '2layer' },
    jafl: { app: 'jafl' },
};

export function parseAppMapping(text) {
    return JSON.parse(text.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*/g, (comment, string) => string ?? ''));
}

export function webLayoutOf(appMapping, webLayout, rulings) {
    const keys = {};
    for (const [token, face] of Object.entries(appMapping.keys)) {
        if (face !== BLANK_FACE) keys[token] = face;
    }
    for (const [token, face] of Object.entries(rulings.faces || {})) {
        if (!(token in keys)) throw new Error(`The app no longer binds ${JSON.stringify(token)}, which a ruling replaces.`);
        if (keys[token] === face) throw new Error(`The app now binds ${JSON.stringify(token)} to ${JSON.stringify(face)}; remove that ruling from BUILT_INS.`);
        keys[token] = face;
    }
    keys[SPACE_BAR] = SPACE_BAR;

    const ligatures = Object.assign({}, appMapping.ligatures);
    if (rulings.ligatures) {
        if (Object.keys(ligatures).length) throw new Error('The app now gives this layout ligatures of its own.');
        Object.assign(ligatures, rulings.ligatures);
    }
    for (const [result, dropped] of Object.entries(rulings.droppedSpellings || {})) {
        ligatures[result] = withoutSpellings(ligatures[result] || [], dropped, result);
        if (!ligatures[result].length) delete ligatures[result];
    }

    return Object.assign({}, webLayout, { keys: keys, ligatures: ligatures });
}

function withoutSpellings(spellings, dropped, result) {
    const droppedKeys = new Set(dropped.map(spelling => JSON.stringify(spelling)));
    const kept = spellings.filter(spelling => !droppedKeys.has(JSON.stringify(spelling)));
    if (kept.length !== spellings.length - droppedKeys.size) {
        throw new Error(`The app no longer spells ${result} as ${[...droppedKeys].join(', ')}.`);
    }
    return kept;
}

function main(resourcesDir) {
    for (const [name, rulings] of Object.entries(BUILT_INS)) {
        const appMapping = parseAppMapping(fs.readFileSync(path.join(resourcesDir, `${rulings.app}-mapping.json`), 'utf8'));
        const webPath = path.join(LIBRARY_DIR, `keyboard_layout_${name}.json`);
        const webLayout = JSON.parse(fs.readFileSync(webPath, 'utf8'));
        fs.writeFileSync(webPath, JSON.stringify(webLayoutOf(appMapping, webLayout, rulings), null, 2) + '\n');
    }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    if (process.argv.length !== 3) {
        console.error('Usage: node tools/import_app_layouts.mjs <app Resources directory>');
        process.exit(1);
    }
    main(process.argv[2]);
}
