const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '../../..');
const mainSource = fs.readFileSync(require.resolve('../src/main.ts'), 'utf8');
const styleSource = fs.readFileSync(require.resolve('../src/style.css'), 'utf8');
const landingSource = fs.readFileSync(path.join(root, 'site/index.html'), 'utf8');

test('toast pauses auto-dismiss on focusin, resumes on focusout, and keeps actionable toasts open with a dismiss button', () => {
  const from = mainSource.indexOf('type Act =');
  const to = mainSource.indexOf('/** 原生端的错误', from);
  const wireStart = mainSource.indexOf("  const t = $('#toast');");
  const wireEnd = mainSource.indexOf("  $('#booster-pack')", wireStart);
  const toastCode = ts.transpile(
    mainSource.slice(from, to) + '\nfunction wireToast() {\n' + mainSource.slice(wireStart, wireEnd) + '\n}',
    { target: ts.ScriptTarget.ES2022 },
  );

  const timers = new Map();
  let nextTimer = 1;
  const listeners = new Map();
  const msgEl = { textContent: '' };
  const toastEl = {
    hidden: true,
    innerHTML: '',
    onclick: null,
    matches: () => false,
    contains: (node) => node === childBtn,
    querySelector: (s) => (s === '.msg' ? msgEl : null),
    addEventListener: (type, fn) => listeners.set(type, fn),
  };
  const childBtn = { dataset: { i: '0' } };
  const doc = { activeElement: null, querySelector: () => null };

  const ctx = vm.createContext({
    $: () => toastEl,
    document: doc,
    L: (_zh, en) => en,
    esc: (x) => String(x),
    icon: () => '<svg/>',
    SPIN: () => '',
    markEl: () => '',
    setTimeout: (fn, ms) => { const id = nextTimer++; timers.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
  });
  vm.runInContext(toastCode, ctx);
  ctx.wireToast();

  // Non-actionable toast schedules timer, focusin cancels it, focusout resumes it
  ctx.toast('Saved', 2600);
  assert.equal(toastEl.hidden, false);
  assert.equal(timers.size, 1);
  listeners.get('focusin')();
  assert.equal(timers.size, 0, 'focusin must cancel pending auto-dismiss');
  listeners.get('focusout')({ relatedTarget: childBtn });
  assert.equal(timers.size, 0, 'focus moving within toast must not restart timer');
  listeners.get('focusout')({ relatedTarget: null });
  assert.equal(timers.size, 1, 'focus leaving toast restarts timer');

  // Hovering while focus leaves still keeps timer paused
  listeners.get('mouseenter')();
  assert.equal(timers.size, 0);
  listeners.get('focusin')();
  listeners.get('focusout')({ relatedTarget: null });
  assert.equal(timers.size, 0, 'pointer hover must keep timer paused after focusout');
  listeners.get('mouseleave')();
  assert.equal(timers.size, 1);

  // Actionable toast disables auto-dismiss and renders a dismiss button
  timers.clear();
  let ran = 0;
  ctx.toast('Failed', 8000, { acts: [{ label: 'Retry', run: () => ran++ }] });
  assert.equal(timers.size, 0, 'actionable toast must not auto-dismiss');
  assert.match(toastEl.innerHTML, /data-act="dismiss"/);
  toastEl.onclick({ target: { closest: () => ({ dataset: { act: 'dismiss' } }) } });
  assert.equal(toastEl.hidden, true);
  assert.equal(ran, 0);
});

test('style.css stops .tile.slot pulsing under prefers-reduced-motion: reduce', () => {
  const mediaIdx = styleSource.lastIndexOf('@media (prefers-reduced-motion: reduce)');
  assert.ok(mediaIdx > 0);
  const block = styleSource.slice(mediaIdx);
  assert.match(block, /\.tile\.slot\b[^}]*animation:\s*none/);
});

test('landing page exposes global and local pause controls and live prefers-reduced-motion handling', () => {
  assert.match(landingSource, /id="motion-toggle"/);
  assert.match(landingSource, /id="field-toggle"/);
  assert.match(landingSource, /id="use-toggle"/);
  assert.match(landingSource, /rmQuery\.addEventListener\('change'/);
  assert.doesNotMatch(landingSource, /const RM = matchMedia/);
});
