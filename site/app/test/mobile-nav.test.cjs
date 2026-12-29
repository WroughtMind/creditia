const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const main = fs.readFileSync(require.resolve('../src/main.ts'), 'utf8');
const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
const css = fs.readFileSync(require.resolve('../src/style.css'), 'utf8');

function mkEl(extra = {}) {
  const attrs = new Map();
  return {
    hidden: false,
    innerHTML: '',
    textContent: '',
    title: '',
    style: {},
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.get(k) ?? null;
    },
    contains(node) {
      return node === this;
    },
    ...extra,
  };
}

test('index.html and style.css wire the mobile overflow menu and stacked settings breakpoint', () => {
  assert.match(html, /id="tools-more"[^>]*data-icon="more"/);
  assert.match(html, /id="tools-menu"[^>]*role="menu"[^>]*hidden/);
  assert.match(css, /@media\s*\(max-width:\s*720px\)[\s\S]*#top\s*\{[^}]*padding:\s*0 16px/);
  assert.match(
    css,
    /@media\s*\(max-width:\s*720px\)[\s\S]*#tools #vibe-open,\s*#tools #group,\s*#tools #group \+ \.sep,\s*#tools #booster-pack\s*\{\s*display:\s*none;\s*\}/,
  );
  assert.match(css, /@media\s*\(max-width:\s*720px\)[\s\S]*#sheet \.panel\.wide\s*\{[^}]*grid-template-columns:\s*1fr/);
});

test('applyLang localizes the mobile overflow trigger in both Chinese and English', () => {
  const source = main.slice(main.indexOf('function applyLang('), main.indexOf('function wireTop('));
  const ids = {
    '.vibe-label': mkEl(),
    '#booster-pack': mkEl(),
    '#gear': mkEl(),
    '#tools-more': mkEl(),
    '#project': mkEl(),
    '#dots': mkEl(),
    '#dock': mkEl(),
    '#view': mkEl(),
    '#roam-controls': mkEl({ querySelectorAll: () => [] }),
    '#roam-panel': mkEl({ hidden: true }),
    '#home': mkEl(),
  };
  const viewBtns = [mkEl(), mkEl()];
  const ctx = vm.createContext({
    state: { lang: 'zh' },
    MOD: '⌘',
    L: (zh, en) => (ctx.state.lang === 'zh' ? zh : en),
    icon: () => '<svg/>',
    roam: { els: new Map() },
    tileA11y() {},
    renderRoamJumps() {},
    syncRoamNav() {},
    $: (sel) => ids[sel],
    document: {
      documentElement: { lang: '' },
      querySelectorAll: () => viewBtns,
    },
  });
  vm.runInContext(ts.transpile(source, { target: ts.ScriptTarget.ES2022 }), ctx);

  ctx.applyLang();
  assert.equal(ids['#tools-more'].getAttribute('aria-label'), '更多操作');
  assert.equal(ids['#tools-more'].title, '更多操作');

  ctx.state.lang = 'en';
  ctx.applyLang();
  assert.equal(ids['#tools-more'].getAttribute('aria-label'), 'More actions');
  assert.equal(ids['#tools-more'].title, 'More actions');
});

test('toggleToolsMenu renders Replay, Group, and Card Pack, invokes original handlers, and closes on selection or outside click', async () => {
  const source = main.slice(main.indexOf('let toolsMenuOff'), main.indexOf('/** 换界面语言'));
  const calls = [];
  const listeners = new Map();
  let active;
  const items = Array.from({ length: 4 }, () =>
    mkEl({
      focus() {
        active = this;
      },
    }),
  );
  const toolsMenu = mkEl({ hidden: true, querySelectorAll: () => items, contains: (el) => items.includes(el) });
  const toolsMore = mkEl({
    focus() {
      active = this;
    },
  });
  const vibeOpen = mkEl({
    hidden: false,
    click() {
      calls.push('vibe');
    },
  });
  const boosterPack = mkEl({
    click() {
      calls.push('pack');
    },
  });
  const els = {
    '#tools-menu': toolsMenu,
    '#tools-more': toolsMore,
    '#vibe-open': vibeOpen,
    '#booster-pack': boosterPack,
  };
  const ctx = vm.createContext({
    $: (sel) => els[sel],
    state: { raw: { ok: true }, lang: 'en' },
    L: (_zh, en) => en,
    hasModels: () => true,
    groupOf: () => 'tool',
    pickGroup: (g) => {
      calls.push('group:' + g);
    },
    closeMenu: () => calls.push('closeMenu'),
    closeFocus: null,
    closeSheet: () => calls.push('closeSheet'),
    closeStyles: () => calls.push('closeStyles'),
    setTimeout: (fn) => {
      fn();
      return 1;
    },
    document: {
      get activeElement() {
        return active;
      },
      addEventListener(type, fn) {
        listeners.set(type, fn);
      },
      removeEventListener(type, fn) {
        if (listeners.get(type) === fn) listeners.delete(type);
      },
    },
  });
  vm.runInContext(ts.transpile(source, { target: ts.ScriptTarget.ES2022 }), ctx);

  ctx.toggleToolsMenu();
  assert.equal(toolsMenu.hidden, false);
  assert.equal(toolsMore.getAttribute('aria-expanded'), 'true');
  assert.match(toolsMenu.innerHTML, /Replay/);
  assert.match(toolsMenu.innerHTML, /By tool/);
  assert.match(toolsMenu.innerHTML, /By model/);
  assert.match(toolsMenu.innerHTML, /Card Pack/);

  const press = (key) => toolsMenu.onkeydown({ key, target: active, preventDefault() {} });
  assert.equal(active, items[0]);
  assert.ok(items.every((el) => el.tabIndex === -1));
  press('ArrowUp');
  assert.equal(active, items[3]);
  press('ArrowDown');
  assert.equal(active, items[0]);
  press('End');
  assert.equal(active, items[3]);
  press('Home');
  assert.equal(active, items[0]);
  press('Tab');
  assert.equal(toolsMenu.hidden, true);
  assert.equal(active, toolsMore);
  ctx.toggleToolsMenu(true);
  assert.equal(active, items[3]);

  // Selecting "By model" invokes pickGroup and closes popover
  toolsMenu.onclick({
    target: { closest: (sel) => (sel === '[data-tm-group]' ? { dataset: { tmGroup: 'model' } } : null) },
  });
  assert.equal(toolsMenu.hidden, true);
  assert.equal(toolsMore.getAttribute('aria-expanded'), 'false');
  assert.ok(calls.includes('group:model'));

  // Reopen and trigger Replay
  ctx.toggleToolsMenu();
  toolsMenu.onclick({
    target: { closest: (sel) => (sel === '[data-tm]' ? { dataset: { tm: 'vibe' } } : null) },
  });
  assert.equal(toolsMenu.hidden, true);
  assert.ok(calls.includes('vibe'));

  // Reopen and trigger Card Pack
  ctx.toggleToolsMenu();
  toolsMenu.onclick({
    target: { closest: (sel) => (sel === '[data-tm]' ? { dataset: { tm: 'pack' } } : null) },
  });
  assert.equal(toolsMenu.hidden, true);
  assert.ok(calls.includes('pack'));

  // Reopen and click outside
  ctx.toggleToolsMenu();
  assert.equal(toolsMenu.hidden, false);
  const off = listeners.get('click');
  assert.equal(typeof off, 'function');
  off({ target: {} });
  assert.equal(toolsMenu.hidden, true);
  assert.equal(listeners.has('click'), false);
});
