const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function loadTilt() {
  const source = fs.readFileSync(require.resolve('../src/tactile-tilt.ts'), 'utf8').replace(/^export /gm, '');
  const ctx = vm.createContext({});
  vm.runInContext(
    ts.transpile(source, { target: ts.ScriptTarget.ES2022 }) +
      '\nglobalThis.tiltVars = tiltVars; globalThis.attachTactileTilt = attachTactileTilt;',
    ctx,
  );
  return ctx;
}

function fakeEl() {
  const props = new Map();
  const listeners = new Map();
  return {
    props,
    listeners,
    style: {
      setProperty: (k, v) => props.set(k, v),
      removeProperty: (k) => props.delete(k),
    },
    getBoundingClientRect: () => ({ left: 100, top: 200, width: 400, height: 200 }),
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
  };
}

test('tiltVars clamps coordinates and computes matching CSS custom properties', () => {
  const { tiltVars } = loadTilt();
  const center = tiltVars(300, 300, { left: 100, top: 200, width: 400, height: 200 });
  assert.equal(center['--rx'], '0.00deg');
  assert.equal(center['--ry'], '0.00deg');
  assert.equal(center['--x'], '50.00%');
  assert.equal(center['--y'], '50.00%');
  assert.equal(center['--glint'], '0.55');

  const clamped = tiltVars(
    999,
    -50,
    { left: 100, top: 200, width: 400, height: 200 },
    { maxX: 10, maxY: 12, glint: '0.6' },
  );
  assert.equal(clamped['--rx'], '5.00deg');
  assert.equal(clamped['--ry'], '6.00deg');
  assert.equal(clamped['--x'], '100.00%');
  assert.equal(clamped['--y'], '0.00%');
  assert.equal(clamped['--glint'], '0.6');
});

test('attachTactileTilt resets on pointerleave, touch input, inactive predicate, and reduced-motion changes', () => {
  const { attachTactileTilt } = loadTilt();
  const el = fakeEl();
  let active = true;
  let reducedListener = null;
  const reducedMotion = {
    matches: false,
    addEventListener: (_t, fn) => {
      reducedListener = fn;
    },
    removeEventListener: () => {
      reducedListener = null;
    },
  };
  const ctrl = attachTactileTilt(el, { isActive: () => active, reducedMotion });

  el.listeners.get('pointermove')({ pointerType: 'mouse', clientX: 500, clientY: 200 });
  assert.equal(el.props.get('--glint'), '0.55');
  assert.notEqual(el.props.get('--rx'), undefined);

  // Touch input immediately resets
  el.listeners.get('pointermove')({ pointerType: 'touch', clientX: 500, clientY: 200 });
  assert.equal(el.props.size, 0);

  // Re-engage on mouse, then pause via isActive -> sync resets immediately
  el.listeners.get('pointermove')({ pointerType: 'mouse', clientX: 500, clientY: 200 });
  assert.equal(el.props.size, 5);
  active = false;
  ctrl.sync();
  assert.equal(el.props.size, 0);

  // Re-engage, then trigger prefers-reduced-motion change
  active = true;
  el.listeners.get('pointermove')({ pointerType: 'mouse', clientX: 500, clientY: 200 });
  assert.equal(el.props.size, 5);
  reducedMotion.matches = true;
  reducedListener();
  assert.equal(el.props.size, 0);

  ctrl.destroy();
  assert.equal(el.listeners.size, 0);
  assert.equal(reducedListener, null);
});

test('switching Focus context stages updates stage attribute without re-invoking drawArt and pauses tilt in README modes', async () => {
  const main = fs.readFileSync(require.resolve('../src/main.ts'), 'utf8');
  const from = main.indexOf('function openFocus(');
  const code = ts.transpile(main.slice(from, main.indexOf('// ───────────────────────── 漫游', from)), {
    target: ts.ScriptTarget.ES2022,
  });
  const attrs = new Map();
  const classes = new Set();
  let drawCalls = 0;
  const kit = {
    id: 'minimal-light',
    variants: () => ['original'],
    current: () => 'original',
    pieceName: () => 'Share',
    variantName: (x) => x,
    name: () => 'Minimal',
    preview: async () => ({ blob: true }),
    animated: () => false,
    dot: '',
  };
  const big = {
    style: {},
    classList: {
      add: (n) => classes.add(n),
      remove: (n) => classes.delete(n),
      contains: (n) => classes.has(n),
      toggle: (n, on) => (on ? classes.add(n) : classes.delete(n)),
    },
    getBoundingClientRect: () => ({ width: 800, height: 420 }),
  };
  const artEl = {
    style: {},
    classList: { contains: () => false },
    replaceChildren() {},
  };
  const stageEl = { setAttribute: (k, v) => attrs.set(k, v) };
  const xp = { disabled: true };
  const focus = {
    open: false,
    hidden: true,
    innerHTML: '',
    querySelectorAll: () => [],
    querySelector: (s) => {
      if (s === '.xp') return xp;
      if (s === '.big') return big;
      if (s === '.big .art') return artEl;
      if (s === '.big-stage') return stageEl;
      return null;
    },
  };
  const ctx = vm.createContext({
    state: { style: kit, raw: {}, current: { name: 'catnap' }, arts: new Map(), lang: 'zh' },
    $: () => focus,
    curVariant: () => 'original',
    changeVariant: async () => {},
    document: {
      activeElement: null,
      querySelectorAll: () => [{ dataset: { k: 'share#' } }],
      querySelector: () => null,
      body: { classList: { add() {}, remove() {} } },
    },
    HTMLElement: class {},
    isDialogOpen: (d) => !!d?.open,
    openModalDialog: (d, o) => {
      d.open = true;
      d.hidden = false;
      d._onClose = o?.onClose;
    },
    closeModalDialog: (d) => {
      d.open = false;
      d.hidden = true;
      d._onClose?.();
    },
    withPreservedFocus: (_c, fn) => fn(),
    detachModalOverlays() {},
    syncModalOverlays() {},
    resolveGroup: () => 'tool',
    MODEL_VARIANTS: {},
    closeBtn: () => '',
    esc: (x) => x,
    L: (zh) => zh,
    icon: () => '',
    innerHeight: 900,
    mountPreview() {},
    releasePreview() {},
    mountRoamHits() {},
    drawArt: async () => {
      drawCalls++;
      return { svg: '<svg/>', w: 1200, h: 630, title: 'share', hits: [] };
    },
    kitById: () => kit,
    closeFormats() {},
    addEventListener() {},
    removeEventListener() {},
    toggleFormats() {},
    doExport() {},
    toast() {},
    errText: String,
    closeFocus: null,
    focusKeys: null,
  });
  vm.runInContext(code, ctx);
  ctx.openFocus('share', 'share#');
  await new Promise(setImmediate);
  assert.equal(drawCalls, 1);
  assert.equal(attrs.get('data-stage'), 'bare');
  assert.equal(classes.has('tilt-on'), true);

  const click = (dataset) =>
    focus.onclick({
      target: { closest: () => ({ dataset, closest: () => null, parentElement: {} }) },
      stopPropagation() {},
    });

  for (const stage of ['readme-light', 'readme-dark', 'social', 'frame', 'bare']) {
    click({ stage });
    assert.equal(attrs.get('data-stage'), stage);
    const shouldTilt = stage !== 'readme-light' && stage !== 'readme-dark';
    assert.equal(classes.has('tilt-on'), shouldTilt);
  }
  assert.equal(drawCalls, 1, 'switching context stages must not re-trigger drawArt');

  // Toggling 3D tilt off disables .tilt-on
  click({ act: 'tilt' });
  assert.equal(classes.has('tilt-on'), false);
  click({ act: 'tilt' });
  assert.equal(classes.has('tilt-on'), true);
});
