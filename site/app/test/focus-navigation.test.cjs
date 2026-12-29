const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const main = fs.readFileSync(require.resolve('../src/main.ts'), 'utf8');
const from = main.indexOf('function openFocus(');
const code = ts.transpile(main.slice(from, main.indexOf('// ───────────────────────── 漫游', from)), {
  target: ts.ScriptTarget.ES2022,
});
const tick = () => new Promise(setImmediate);

function scene(keys = ['share#', 'tier#', 'roll#']) {
  const winListeners = new Map();
  const elListeners = new Map();
  const addTo = (map, type, fn) => {
    if (!map.has(type)) map.set(type, new Set());
    map.get(type).add(fn);
  };
  const removeFrom = (map, type, fn) => map.get(type)?.delete(fn);
  const dispatch = (map, type, ev) =>
    [...(map.get(type) ?? [])].forEach((fn) => {
      fn(ev);
    });

  const variantCalls = [];
  const released = [];
  const focused = [];
  let currentVariant = 'original';
  const kit = {
    id: 'minimal-light',
    variants: () => ['original', 'alt', 'wide'],
    current: () => 'original',
    pieceName: (id) => id,
    variantName: (x) => x,
    name: () => 'Minimal',
    dot: '',
    preview: async (a) => ({ blob: a.title }),
    animated: () => false,
  };
  const xp = { disabled: true };
  const artEl = {
    style: {},
    classList: { add() {}, remove() {}, toggle() {} },
    replaceChildren() {},
    scrollIntoView() {},
    remove() {},
  };
  const focus = {
    hidden: true,
    innerHTML: '',
    querySelectorAll: () => [],
    querySelector: (s) => (s === '.xp' ? xp : ['.kits', '.vs .on'].includes(s) ? null : artEl),
    addEventListener: (type, fn) => addTo(elListeners, type, fn),
    removeEventListener: (type, fn) => removeFrom(elListeners, type, fn),
  };

  const ctx = vm.createContext({
    state: { style: kit, raw: {}, arts: new Map(), lang: 'en' },
    $: () => focus,
    HTMLElement: class {},
    isDialogOpen: (d) => !!d.open,
    openModalDialog(d, options) {
      d.open = true;
      d.hidden = false;
      d.options = options;
    },
    closeModalDialog(d, { restoreFocus }) {
      d.open = false;
      d.hidden = true;
      d.options.onClose();
      if (restoreFocus) d.options.restoreFocus()?.focus();
    },
    withPreservedFocus: (_el, fn) => fn(),
    detachModalOverlays() {},
    syncModalOverlays() {},
    curVariant: () => currentVariant,
    requestedVariant: () => currentVariant,
    changeVariant: async (_id, _k, v) => {
      currentVariant = v;
      variantCalls.push(v);
    },
    document: {
      activeElement: null,
      querySelectorAll: () => keys.map((k) => ({ dataset: { k } })),
      querySelector: (sel) => {
        const m = sel.match(/^\.tile\[data-k="([^"]+)"\] \.art$/);
        if (m) return { focus: () => focused.push(m[1]) };
        return { scrollIntoView() {}, classList: { remove() {} } };
      },
      body: { classList: { add() {}, remove() {} } },
    },
    resolveGroup: () => 'tool',
    MODEL_VARIANTS: {},
    closeBtn: () => '',
    esc: (x) => x,
    L: (_zh, en) => en,
    icon: (name) => `<i data-ic="${name}"></i>`,
    innerHeight: 900,
    mountPreview() {},
    releasePreview: (el) => released.push(el),
    mountRoamHits() {},
    drawArt: async (id) => ({ svg: `<svg id="${id}"/>`, w: 1200, h: 630, title: id, hits: [] }),
    kitById: () => kit,
    closeFormats() {},
    addEventListener: (type, fn) => addTo(winListeners, type, fn),
    removeEventListener: (type, fn) => removeFrom(winListeners, type, fn),
    toggleFormats() {},
    doExport() {},
    toast() {},
    errText: String,
    closeFocus: null,
    focusKeys: null,
  });
  vm.runInContext(code, ctx);

  const targetOf = (matchedSelectors = []) => ({
    closest: (sel) => {
      const parts = sel.split(',').map((s) => s.trim());
      return parts.some((p) => matchedSelectors.includes(p)) ? {} : null;
    },
  });

  const swipe = (
    dx,
    dy,
    { matched = [], pointerId = 1, pointerType = 'touch', midMove = true, secondFinger = false } = {},
  ) => {
    const startX = 200,
      startY = 300;
    dispatch(elListeners, 'pointerdown', {
      pointerId,
      pointerType,
      isPrimary: true,
      button: 0,
      clientX: startX,
      clientY: startY,
      target: targetOf(matched),
    });
    if (secondFinger) {
      dispatch(elListeners, 'pointerdown', {
        pointerId: pointerId + 1,
        pointerType: 'touch',
        isPrimary: false,
        clientX: startX + 40,
        clientY: startY,
        target: targetOf(),
      });
    }
    if (midMove) {
      dispatch(winListeners, 'pointermove', {
        pointerId,
        clientX: startX + dx * 0.5,
        clientY: startY + dy * 0.5,
      });
    }
    dispatch(winListeners, 'pointerup', {
      pointerId,
      clientX: startX + dx,
      clientY: startY + dy,
    });
  };

  const clickAct = (act) =>
    focus.onclick({
      target: { closest: () => ({ dataset: { act }, closest: () => null, parentElement: {} }) },
      stopPropagation() {},
    });

  return { ctx, focus, winListeners, elListeners, variantCalls, released, focused, swipe, clickAct };
}

test('renders mobile stepper counter, boundary disabled states, and updated desktop arrow tooltips', async () => {
  const s = scene(['share#', 'tier#', 'roll#']);
  s.ctx.openFocus('share', 'share#');
  await tick();

  assert.match(s.focus.innerHTML, /class="nav prev glass"[^>]*disabled[^>]*title="Previous \(←\)"/);
  assert.match(s.focus.innerHTML, /class="nav next glass"[^>]*title="Next \(→\)"/);
  assert.match(s.focus.innerHTML, /class="vs" title="Layout \(↑ ↓\)"/);
  assert.match(s.focus.innerHTML, /<nav class="stepper glass"[^>]*>/);
  assert.match(s.focus.innerHTML, /<button class="step prev" data-act="prev" disabled/);
  assert.match(s.focus.innerHTML, /<span class="pos">1 \/ 3<\/span>/);
  assert.match(s.focus.innerHTML, /<button class="step next" data-act="next" {2}aria-label="Next">/);

  s.clickAct('next');
  await tick();
  assert.match(s.focus.innerHTML, /<span class="pos">2 \/ 3<\/span>/);
  assert.doesNotMatch(s.focus.innerHTML, /<button class="step prev" data-act="prev" disabled/);
  assert.doesNotMatch(s.focus.innerHTML, /<button class="step next" data-act="next" disabled/);

  s.clickAct('next');
  await tick();
  assert.match(s.focus.innerHTML, /<span class="pos">3 \/ 3<\/span>/);
  assert.match(s.focus.innerHTML, /<button class="step next" data-act="next" disabled/);
});

test('pinch zoom cancels a pending swipe without consuming the next single-finger gesture', async () => {
  const s = scene(['share#', 'tier#', 'roll#']);
  s.ctx.openFocus('share', 'share#');
  await tick();
  s.swipe(-90, 0, { secondFinger: true });
  await tick();
  assert.match(s.focus.innerHTML, /<span class="pos">1 \/ 3<\/span>/);
  s.swipe(-90, 0);
  await tick();
  assert.match(s.focus.innerHTML, /<span class="pos">2 \/ 3<\/span>/);
  const css = fs.readFileSync(require.resolve('../src/style.css'), 'utf8');
  for (const selector of ['#focus', '#focus .big', '#focus .strip .vs, #focus .strip .stages']) {
    const rule = css.split(selector + ' {')[1]?.split('}')[0];
    assert.match(rule, /touch-action:\s*pan-[xy]\s+pinch-zoom/);
  }
});

test('horizontal swipes step between cards while vertical drags and control-originating gestures are ignored', async () => {
  const s = scene(['share#', 'tier#', 'roll#']);
  s.ctx.openFocus('share', 'share#');
  await tick();

  // Swipe inside .strip, .kits, .fmts, or button is ignored
  for (const selector of ['.strip', '.kits', '.fmts', 'button']) {
    s.swipe(-100, 0, { matched: [selector] });
    await tick();
    assert.match(
      s.focus.innerHTML,
      /<span class="pos">1 \/ 3<\/span>/,
      `should ignore swipe starting inside ${selector}`,
    );
  }

  // Vertical scroll gesture locks vertical axis and does not switch card
  s.swipe(-60, -120);
  await tick();
  assert.match(s.focus.innerHTML, /<span class="pos">1 \/ 3<\/span>/);

  // Horizontal swipe left advances to next card
  s.swipe(-90, 10);
  await tick();
  assert.match(s.focus.innerHTML, /<span class="pos">2 \/ 3<\/span>/);

  // Trailing backdrop click right after swipe does not close Focus
  s.focus.onclick({ target: s.focus, closest: () => null });
  assert.equal(s.focus.hidden, false);

  // Horizontal swipe right returns to previous card
  s.swipe(90, -8);
  await tick();
  assert.match(s.focus.innerHTML, /<span class="pos">1 \/ 3<\/span>/);
});

test('ArrowLeft/ArrowRight step cards and ArrowUp/ArrowDown cycle layout variants', async () => {
  const s = scene(['share#', 'tier#', 'roll#']);
  s.ctx.openFocus('share', 'share#');
  await tick();

  assert.equal(s.ctx.focusKeys({ key: 'ArrowRight' }), true);
  await tick();
  assert.match(s.focus.innerHTML, /<span class="pos">2 \/ 3<\/span>/);

  assert.equal(s.ctx.focusKeys({ key: 'ArrowLeft' }), true);
  await tick();
  assert.match(s.focus.innerHTML, /<span class="pos">1 \/ 3<\/span>/);

  assert.equal(s.ctx.focusKeys({ key: 'ArrowDown' }), true);
  await tick();
  assert.deepEqual(s.variantCalls, ['alt']);

  assert.equal(s.ctx.focusKeys({ key: 'ArrowUp' }), true);
  await tick();
  assert.deepEqual(s.variantCalls, ['alt', 'original']);
});

test('closing Focus removes all pointer and keyboard listeners and refocuses the last viewed tile', async () => {
  const s = scene(['share#', 'tier#', 'roll#']);
  s.ctx.openFocus('share', 'share#');
  await tick();

  s.swipe(-90, 0);
  await tick();
  assert.equal(s.elListeners.get('pointerdown')?.size, 1);
  assert.equal(s.winListeners.get('pointermove')?.size, 1);
  assert.equal(s.winListeners.get('pointerup')?.size, 1);
  assert.equal(s.winListeners.get('pointercancel')?.size, 1);
  assert.equal(s.winListeners.get('resize')?.size, 1);

  assert.equal(s.focus.open, true);
  s.ctx.closeFocus();
  assert.equal(s.focus.open, false);
  assert.equal(s.elListeners.get('pointerdown')?.size, 0);
  assert.equal(s.winListeners.get('pointermove')?.size, 0);
  assert.equal(s.winListeners.get('pointerup')?.size, 0);
  assert.equal(s.winListeners.get('pointercancel')?.size, 0);
  assert.equal(s.winListeners.get('resize')?.size, 0);
  assert.equal(s.ctx.focusKeys, null);
  assert.equal(s.ctx.closeFocus, null);
  assert.deepEqual(s.focused, ['tier#']);
});
