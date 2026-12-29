import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const indexHtml = readFileSync(new URL('./index.html', import.meta.url), 'utf8');

function extractSlice(startMarker, endMarker) {
  const start = indexHtml.indexOf(startMarker);
  assert.notEqual(start, -1, `missing start marker: ${startMarker}`);
  const end = indexHtml.indexOf(endMarker, start);
  assert.notEqual(end, -1, `missing end marker: ${endMarker}`);
  return indexHtml.slice(start, end);
}

function makeFakeElement(id = '', { hidden = false, focusable = [] } = {}) {
  const attrs = new Map();
  const classes = new Set();
  const listeners = new Map();
  const el = {
    id,
    hidden,
    isConnected: true,
    dataset: {},
    textContent: '',
    src: '',
    alt: '',
    classList: {
      toggle(name, force) {
        if (force === undefined) {
          if (classes.has(name)) {
            classes.delete(name);
            return false;
          }
          classes.add(name);
          return true;
        }
        if (force) classes.add(name);
        else classes.delete(name);
        return !!force;
      },
      contains(name) {
        return classes.has(name);
      },
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    closest(sel) {
      if (sel === '[hidden]') return el.hidden ? el : null;
      return null;
    },
    querySelectorAll() {
      return focusable;
    },
    querySelector(sel) {
      return el._children?.[sel] ?? null;
    },
    focus() {
      el._doc.activeElement = el;
    },
    animate() {
      return { finished: Promise.resolve(), cancel() {} };
    },
  };
  return el;
}

function loadTooltipAndModalRuntime() {
  const tipAndTrapSrc = extractSlice('const TIPS = new Set();', '\n// 一个 rAF 循环带所有会动的东西');
  const qlSrc = extractSlice('function quickLook(el) {', '\n// 自己动手：');

  const keyListeners = [];
  let nextTimerId = 1;
  const timers = new Map();

  const doc = { activeElement: null };
  const closeBtn = makeFakeElement('ql-close');
  closeBtn._doc = doc;
  const qlTitle = makeFakeElement('ql-title');
  const qlImg = makeFakeElement('ql-img');
  const qlCard = makeFakeElement('ql-card');
  const ql = makeFakeElement('ql', { hidden: true, focusable: [closeBtn] });
  ql._doc = doc;
  ql._children = { '.x': closeBtn, b: qlTitle, img: qlImg, '.card': qlCard };

  const lb = makeFakeElement('lb', { hidden: true });
  lb._doc = doc;

  const ctx = vm.createContext({
    Set,
    document: doc,
    RM: true,
    EASE: 'ease',
    D: { qlOpener: null },
    lb,
    $: (id) => (id === 'ql' ? ql : id === 'lb' ? lb : null),
    addEventListener(type, fn) {
      if (type === 'keydown') keyListeners.push(fn);
    },
    setTimeout(fn) {
      const id = nextTimerId++;
      timers.set(id, fn);
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
  });

  vm.runInContext(`${tipAndTrapSrc}\n${qlSrc}`, ctx);

  const fireKeydown = (key, { shiftKey = false } = {}) => {
    let prevented = false;
    const ev = {
      key,
      shiftKey,
      preventDefault() {
        prevented = true;
      },
    };
    for (const fn of keyListeners) fn(ev);
    return prevented;
  };

  const flushTimers = () => {
    const pending = [...timers.entries()];
    timers.clear();
    for (const [, fn] of pending) fn();
  };

  return { ctx, doc, ql, closeBtn, lb, fireKeydown, flushTimers, timers };
}

test('Quick Look (#ql) traps Tab / Shift+Tab inside dialog and closes on Escape restoring opener focus', () => {
  const { ctx, doc, ql, closeBtn, fireKeydown } = loadTooltipAndModalRuntime();
  const fileBtn = makeFakeElement('exported-file');
  fileBtn._doc = doc;
  fileBtn.dataset = { img: '1', name: 'catnap.png', url: 'blob:catnap' };
  const outsideBtn = makeFakeElement('glab');
  outsideBtn._doc = doc;

  fileBtn.focus();
  ctx.quickLook(fileBtn);
  assert.equal(ql.hidden, false);
  assert.equal(doc.activeElement, closeBtn, 'opening #ql must move focus to close button');

  // Tab and Shift+Tab must stay trapped on #ql close button instead of escaping to .glab
  assert.equal(fireKeydown('Tab'), true, 'Tab must be prevented inside single-button #ql');
  assert.equal(doc.activeElement, closeBtn, 'Tab must keep focus inside #ql');

  assert.equal(fireKeydown('Tab', { shiftKey: true }), true, 'Shift+Tab must be prevented inside #ql');
  assert.equal(doc.activeElement, closeBtn, 'Shift+Tab must keep focus inside #ql');

  // Even if focus somehow moved outside #ql, Tab pulls it back and Escape still closes #ql
  outsideBtn.focus();
  assert.equal(fireKeydown('Tab'), true);
  assert.equal(doc.activeElement, closeBtn, 'Tab from outside while #ql is open must restore focus inside #ql');

  outsideBtn.focus();
  assert.equal(fireKeydown('Escape'), true, 'Escape must be handled globally while #ql is open');
  assert.equal(ql.hidden, true, 'Escape must close #ql');
  assert.equal(doc.activeElement, fileBtn, 'closing #ql must restore focus to the original file button');
});

test('makeTip tracks hover and focus triggers separately so cross-trigger focus+hover+blur closes and clears aria-describedby', () => {
  const { ctx, doc, fireKeydown, flushTimers } = loadTooltipAndModalRuntime();
  const panel = makeFakeElement('agtip', { hidden: true });
  const claudeBtn = makeFakeElement('claude');
  const cursorBtn = makeFakeElement('cursor');
  claudeBtn._doc = doc;
  cursorBtn._doc = doc;

  const tip = ctx.makeTip({ el: panel, delay: 150 });

  // 1. Focus Claude Code icon
  tip.focusTrigger(claudeBtn);
  assert.equal(tip.open, true);
  assert.equal(panel.hidden, false);
  assert.equal(claudeBtn.getAttribute('aria-describedby'), 'agtip');

  // 2. Hover Cursor icon, then leave Cursor icon
  tip.enterTrigger(cursorBtn);
  assert.equal(tip.open, true);
  assert.equal(claudeBtn.getAttribute('aria-describedby'), null);
  assert.equal(cursorBtn.getAttribute('aria-describedby'), 'agtip');

  tip.leaveTrigger(cursorBtn);

  // 3. Shift+Tab blurs Claude Code icon back to #herodl
  tip.blurTrigger(claudeBtn);
  flushTimers();

  assert.equal(tip.open, false, 'tooltip must close once both hovered and focused triggers have left');
  assert.equal(panel.hidden, true, 'tooltip panel must be hidden');
  assert.equal(
    cursorBtn.getAttribute('aria-describedby'),
    null,
    'Cursor icon must not retain aria-describedby="agtip"',
  );
  assert.equal(
    claudeBtn.getAttribute('aria-describedby'),
    null,
    'Claude Code icon must not retain aria-describedby="agtip"',
  );

  // 4. Same-trigger focus + hover leave keeps tooltip open until blur
  tip.focusTrigger(claudeBtn);
  tip.enterTrigger(claudeBtn);
  tip.leaveTrigger(claudeBtn);
  flushTimers();
  assert.equal(tip.open, true, 'leaving pointer on still-focused trigger must keep tooltip open');
  assert.equal(claudeBtn.getAttribute('aria-describedby'), 'agtip');

  // 5. Hovering tooltip panel keeps it open after blur, then leaving panel closes it
  panel.dispatch('pointerenter');
  tip.blurTrigger(claudeBtn);
  flushTimers();
  assert.equal(tip.open, true, 'hovering tooltip panel must keep tooltip open');
  panel.dispatch('pointerleave');
  flushTimers();
  assert.equal(tip.open, false);
  assert.equal(claudeBtn.getAttribute('aria-describedby'), null);

  // 6. Escape dismisses tooltip and clears aria-describedby without moving focus
  claudeBtn.focus();
  tip.focusTrigger(claudeBtn);
  assert.equal(tip.open, true);
  fireKeydown('Escape');
  assert.equal(tip.open, false);
  assert.equal(claudeBtn.getAttribute('aria-describedby'), null);
  assert.equal(doc.activeElement, claudeBtn, 'Escape must not move focus away from trigger');
});
