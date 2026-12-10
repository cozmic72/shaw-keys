// Regression test: the live keyboard's queries must not reach the settings
// preview, which mounts a clone of `.keyboard-body` (keys included) wherever the
// host puts the picker. A picker earlier in the page than #shawKeys used to win
// an unscoped `document.querySelector('.keyboard-body')`, so a layout switch
// stamped `structure-imperial` on the preview and the mobile CSS hid the real
// keyboard's top row: IGC lost its number row.
//
// Usage: node tools/live_keyboard_scope_test.mjs

let passed = 0, failed = 0;
function check(name, fn) {
  try { fn(); console.log('  ok  ' + name); passed++; }
  catch (e) { console.log('FAIL  ' + name + '\n        ' + e.message); failed++; }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

// Just enough DOM for the library's selectors: compound simple selectors
// (#id, .class, [attr], [attr="value"]) joined by descendant combinators.
class StubElement {
  constructor({ id = '', className = '', attributes = {} } = {}, children = []) {
    this.id = id;
    this.className = className;
    this.attributes = { ...attributes };
    this.innerHTML = '';
    this.children = [];
    this.parentNode = null;
    children.forEach(child => this.appendChild(child));
  }
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  get classList() {
    const element = this;
    const classes = () => element.className.split(/\s+/).filter(Boolean);
    const write = (list) => { element.className = list.join(' '); };
    return {
      contains: (name) => classes().includes(name),
      add: (...names) => write([...new Set([...classes(), ...names])]),
      remove: (...names) => write(classes().filter(c => !names.includes(c))),
      toggle: (name, force) => {
        const on = force === undefined ? !classes().includes(name) : force;
        write(on ? [...new Set([...classes(), name])] : classes().filter(c => c !== name));
      },
    };
  }
  getAttribute(name) { return name in this.attributes ? this.attributes[name] : null; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener() {}
  // makeKeysClickable swaps each key for a clone; keeping the same object lets
  // the test see which keys it wired.
  cloneNode() { return this; }
  replaceChild() {}
}

const SIMPLE_SELECTOR = /#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g;

function matchesCompound(element, compound) {
  for (const [, id, cls, attr, value] of compound.matchAll(SIMPLE_SELECTOR)) {
    if (id && element.id !== id) return false;
    if (cls && !element.classList.contains(cls)) return false;
    if (attr && (value === undefined ? element.getAttribute(attr) === null
                                     : element.getAttribute(attr) !== value)) return false;
  }
  return true;
}

function matches(element, selector) {
  const compounds = selector.trim().split(/\s+/);
  if (!matchesCompound(element, compounds.pop())) return false;
  let ancestor = element.parentNode;
  while (compounds.length && ancestor) {
    if (matchesCompound(ancestor, compounds[compounds.length - 1])) compounds.pop();
    ancestor = ancestor.parentNode;
  }
  return compounds.length === 0;
}

function descendants(root) {
  return root.children.flatMap(child => [child, ...descendants(child)]);
}

function keyboardBody(extraClass) {
  return new StubElement({ className: `keyboard-body ${extraClass}`.trim() }, [
    new StubElement({ className: 'keyboard-row hide-mobile-non-imperial' }, [
      new StubElement({ className: 'key', attributes: { 'data-key': '1' } }),
    ]),
  ]);
}

// The picker's preview is mounted BEFORE #shawKeys in document order, the
// arrangement that let it win an unscoped query.
const previewBody = keyboardBody('sk-preview-body');
const liveBody = keyboardBody('');
const root = new StubElement({}, [
  new StubElement({ id: 'vkSettingsMount' }, [previewBody]),
  new StubElement({ id: 'shawKeys' }, [liveBody]),
]);

globalThis.window = globalThis;
globalThis.document = {
  addEventListener() {}, removeEventListener() {},
  querySelector: (selector) => descendants(root).find(el => matches(el, selector)) || null,
  querySelectorAll: (selector) => descendants(root).filter(el => matches(el, selector)),
  getElementsByTagName: () => [],
  getElementById: (id) => descendants(root).find(el => el.id === id) || null,
};
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
Object.defineProperty(globalThis, 'navigator', {
  value: { platform: 'MacIntel', userAgent: 'node' }, configurable: true });

const { ShawKeys } = await import('../shaw-keys.js');
const { updateKeyboardLabels, makeKeysClickable } = ShawKeys._internal;

const PEEP = '\u{10450}';
const previewKey = previewBody.children[0].children[0];
const liveKey = liveBody.children[0].children[0];

check('switching to IGC stamps the live keyboard, not the preview', () => {
  updateKeyboardLabels({ '1': PEEP }, 'igc', { keys: { '1': PEEP } });
  assert(liveBody.classList.contains('structure-imperial'),
    `live body lacks structure-imperial: "${liveBody.className}"`);
  assert(liveBody.classList.contains('layout-igc'), `live body lacks layout-igc: "${liveBody.className}"`);
  assert(!previewBody.classList.contains('structure-imperial'),
    `preview body was restamped: "${previewBody.className}"`);
});

check('switching back to a compact layout clears the live keyboard', () => {
  updateKeyboardLabels({}, 'qwerty', { keys: {} });
  assert(!liveBody.classList.contains('structure-imperial'),
    `live body kept structure-imperial: "${liveBody.className}"`);
  assert(liveBody.classList.contains('layout-qwerty') && !liveBody.classList.contains('layout-igc'),
    `live body has the wrong layout class: "${liveBody.className}"`);
});

check('relabelling leaves the preview keys alone', () => {
  updateKeyboardLabels({ '1': PEEP }, 'igc', { keys: { '1': PEEP } });
  assert(liveKey.getAttribute('data-shavian') === PEEP, 'live key was not labelled');
  assert(previewKey.getAttribute('data-shavian') === null, 'preview key was labelled as live');
});

check('only live keys are wired for tapping', () => {
  const wired = [];
  previewKey.addEventListener = (type) => wired.push(['preview', type]);
  liveKey.addEventListener = (type) => wired.push(['live', type]);
  makeKeysClickable({ '1': PEEP });
  assert(wired.some(([which]) => which === 'live'), 'live key was not wired');
  assert(!wired.some(([which]) => which === 'preview'), 'preview key was wired for input');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
