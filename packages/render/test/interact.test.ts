import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { INTERACT_CSS, ensureTip, mountHits, placeTip } from '../src/interact.ts';

function createFakeDom() {
  const docListeners: Array<{ type: string; fn: (ev: any) => void; capture: boolean }> = [];
  const makeClassList = () => {
    const set = new Set<string>();
    return {
      add: (c: string) => set.add(c),
      remove: (c: string) => set.delete(c),
      contains: (c: string) => set.has(c),
      toggle: (c: string, force?: boolean) => (force === undefined ? (set.has(c) ? (set.delete(c), false) : (set.add(c), true)) : (force ? (set.add(c), true) : (set.delete(c), false))),
    };
  };
  const makeEl = (tag: string) => {
    const attrs = new Map<string, string>();
    const listeners = new Map<string, Array<(ev: any) => void>>();
    const children: any[] = [];
    const el: any = {
      tagName: tag.toUpperCase(),
      type: '',
      id: '',
      className: '',
      innerHTML: '',
      style: {} as Record<string, string>,
      offsetWidth: 180,
      offsetHeight: 60,
      classList: makeClassList(),
      children,
      parentNode: null,
      setAttribute(k: string, v: string) { attrs.set(k, String(v)); if (k === 'id') el.id = String(v); },
      getAttribute(k: string) { return attrs.has(k) ? attrs.get(k)! : null; },
      removeAttribute(k: string) { attrs.delete(k); },
      appendChild(child: any) { child.parentNode = el; children.push(child); return child; },
      remove() {
        if (!el.parentNode) return;
        const idx = el.parentNode.children.indexOf(el);
        if (idx >= 0) el.parentNode.children.splice(idx, 1);
        el.parentNode = null;
      },
      addEventListener(type: string, fn: (ev: any) => void) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type)!.push(fn);
      },
      dispatch(type: string, ev: any = {}) {
        for (const fn of listeners.get(type) ?? []) fn(ev);
      },
      getBoundingClientRect() { return { left: 100, top: 200, width: 80, height: 40, right: 180, bottom: 240 }; },
    };
    return el;
  };
  const body = makeEl('body');
  const document: any = {
    body,
    createElement: (tag: string) => makeEl(tag),
    querySelector: (sel: string) => {
      if (sel === '.ct-tip') return body.children.find((c: any) => c.className === 'ct-tip') ?? null;
      return null;
    },
    addEventListener(type: string, fn: (ev: any) => void, capture = false) {
      docListeners.push({ type, fn, capture: !!capture });
    },
    dispatchKeydown(key: string) {
      let stopped = false;
      const ev = { key, stopPropagation() { stopped = true; } };
      for (const l of docListeners.filter((x) => x.type === 'keydown' && x.capture)) l.fn(ev);
      if (!stopped) for (const l of docListeners.filter((x) => x.type === 'keydown' && !x.capture)) l.fn(ev);
      return { stopped };
    },
  };
  return { document, body, makeEl };
}

test('INTERACT_CSS resets native button styles, defines :focus-visible ring, and makes active .ct-tip hoverable', () => {
  assert.match(INTERACT_CSS, /\.ct-hit\{[^}]*appearance:none/);
  assert.match(INTERACT_CSS, /\.ct-hit:focus-visible\{[^}]*box-shadow:/);
  assert.match(INTERACT_CSS, /\.ct-tip\.on\{[^}]*pointer-events:auto/);
});

test('mountHits renders semantic button hotspots with ARIA attributes, keyboard focus, hoverable tooltip, and Escape isolation', async () => {
  const dom = createFakeDom();
  const prevDoc = (globalThis as any).document;
  const prevW = (globalThis as any).innerWidth;
  const prevH = (globalThis as any).innerHeight;
  (globalThis as any).document = dom.document;
  (globalThis as any).innerWidth = 1024;
  (globalThis as any).innerHeight = 768;
  try {
    const root = dom.makeEl('div');
    const unmount = mountHits(root, [
      { x: 10, y: 20, w: 100, h: 50, k: 'claude', t: 'Claude Code · 60%', d: ['120 commits', '4,500 lines'] },
      { x: 120, y: 20, w: 100, h: 50, k: 'claude', t: 'Claude Code · 40%' },
    ], 400, 200);

    const tip = dom.document.querySelector('.ct-tip');
    assert.ok(tip, 'tooltip must be created in document.body');
    assert.equal(tip.getAttribute('role'), 'tooltip');
    assert.ok(tip.id, 'tooltip must have a stable id');
    assert.equal(tip.getAttribute('aria-hidden'), 'true');

    const layer = root.children[0];
    assert.equal(layer.className, 'ct-hits');
    assert.equal(layer.children.length, 2);

    const [btn1, btn2] = layer.children;
    assert.equal(btn1.tagName, 'BUTTON');
    assert.equal(btn1.type, 'button');
    assert.equal(btn1.getAttribute('aria-label'), 'Claude Code · 60% — 120 commits, 4,500 lines');
    assert.equal(btn1.getAttribute('aria-describedby'), tip.id);
    assert.equal(btn2.getAttribute('aria-label'), 'Claude Code · 40%');
    assert.equal(btn2.getAttribute('aria-describedby'), tip.id);

    // Focus opens tooltip positioned from getBoundingClientRect() and highlights kin
    btn1.onfocus();
    assert.equal(tip.classList.contains('on'), true);
    assert.equal(tip.getAttribute('aria-hidden'), null);
    assert.equal(btn1.classList.contains('on'), true);
    assert.equal(btn2.classList.contains('kin'), true);
    assert.equal(tip.style.left, '156px'); // (100 + 80/2) + 16
    assert.equal(tip.style.top, '258px');  // 240 + 18

    // Escape closes visible tooltip and stops propagation; second Escape does NOT stop propagation
    const firstEsc = dom.document.dispatchKeydown('Escape');
    assert.equal(firstEsc.stopped, true);
    assert.equal(tip.classList.contains('on'), false);
    assert.equal(tip.getAttribute('aria-hidden'), 'true');
    const secondEsc = dom.document.dispatchKeydown('Escape');
    assert.equal(secondEsc.stopped, false);

    // Pointer hover -> leave -> enter tooltip within 150ms keeps tooltip open
    btn1.onmouseenter({ clientX: 50, clientY: 60 });
    assert.equal(tip.classList.contains('on'), true);
    btn1.onmouseleave();
    assert.equal(tip.classList.contains('on'), true, 'should remain visible during grace delay');
    tip.dispatch('mouseenter');
    await new Promise((r) => setTimeout(r, 180));
    assert.equal(tip.classList.contains('on'), true, 'hovering tooltip must cancel close timer');
    tip.dispatch('mouseleave');
    await new Promise((r) => setTimeout(r, 180));
    assert.equal(tip.classList.contains('on'), false, 'leaving tooltip closes it after grace delay');

    // Blur closes focused tooltip
    btn2.onfocus();
    assert.equal(tip.classList.contains('on'), true);
    btn2.onblur();
    assert.equal(tip.classList.contains('on'), false);

    unmount();
    assert.equal(root.children.length, 0);
  } finally {
    (globalThis as any).document = prevDoc;
    (globalThis as any).innerWidth = prevW;
    (globalThis as any).innerHeight = prevH;
  }
});

test('serialized placeTip.toString() and mountHits.toString() run standalone without external closures', () => {
  const dom = createFakeDom();
  const sandbox: any = {
    document: dom.document,
    innerWidth: 800,
    innerHeight: 600,
    setTimeout,
    clearTimeout,
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(`
    const placeTip = (${placeTip.toString()});
    const mountHits = (${mountHits.toString()});
    globalThis.__run = (root) => mountHits(root, [{ x: 0, y: 0, w: 50, h: 50, t: 'Alice · 100%', d: ['10 commits'] }], 100, 100, placeTip);
  `, ctx);
  const root = dom.makeEl('div');
  const unmount = sandbox.__run(root);
  const btn = root.children[0].children[0];
  assert.equal(btn.tagName, 'BUTTON');
  assert.equal(btn.type, 'button');
  btn.onfocus();
  const tip = dom.document.querySelector('.ct-tip');
  assert.equal(tip.classList.contains('on'), true);
  assert.equal(dom.document.dispatchKeydown('Escape').stopped, true);
  assert.equal(tip.classList.contains('on'), false);
  unmount();
});

test('ensureTip initializes shared tooltip controller once and shares Escape handling', () => {
  const dom = createFakeDom();
  const prevDoc = (globalThis as any).document;
  (globalThis as any).document = dom.document;
  try {
    const t1 = ensureTip();
    const t2 = ensureTip();
    assert.equal(t1, t2);
    assert.equal(t1.getAttribute('role'), 'tooltip');
    assert.equal(t1.id, 'ct-tip');
    t1.classList.add('on');
    assert.equal(dom.document.dispatchKeydown('Escape').stopped, true);
    assert.equal(t1.classList.contains('on'), false);
  } finally {
    (globalThis as any).document = prevDoc;
  }
});
