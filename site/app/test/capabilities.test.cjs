const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const capsSource = fs.readFileSync(require.resolve('../src/capabilities.ts'), 'utf8');
const mainSource = fs.readFileSync(require.resolve('../src/main.ts'), 'utf8');

function loadCapabilitiesModule() {
  const exportsObj = {};
  const ctx = vm.createContext({ exports: exportsObj, URLSearchParams, Object, Boolean });
  vm.runInContext(ts.transpile(capsSource, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), ctx);
  return exportsObj;
}

function loadSlice(ctx, from, to) {
  const start = mainSource.indexOf(from);
  assert.notEqual(start, -1, `missing slice start: ${from}`);
  const end = to ? mainSource.indexOf(to, start) : mainSource.length;
  assert.notEqual(end, -1, `missing slice end: ${to}`);
  vm.runInContext(ts.transpile(mainSource.slice(start, end), { target: ts.ScriptTarget.ES2022 }), ctx);
}

const { WEB_CAPABILITIES, DESKTOP_SIM_CAPABILITIES, resolveCapabilities } = loadCapabilitiesModule();

test('resolveCapabilities disables desktop-only features in web/demo builds and allows opt-in in dev mode', () => {
  assert.deepEqual(resolveCapabilities({ demo: true, dev: false, search: '' }), WEB_CAPABILITIES);
  assert.deepEqual(
    resolveCapabilities({ demo: true, dev: true, search: '?desktop', simulateDesktop: true }),
    WEB_CAPABILITIES,
  );
  assert.deepEqual(
    resolveCapabilities({ demo: false, dev: false, search: '?desktop', simulateDesktop: true }),
    WEB_CAPABILITIES,
  );
  assert.deepEqual(resolveCapabilities({ demo: false, dev: true, search: '' }), WEB_CAPABILITIES);
  assert.deepEqual(resolveCapabilities({ demo: false, dev: true, search: '?desktop' }), DESKTOP_SIM_CAPABILITIES);
  assert.deepEqual(resolveCapabilities({ demo: false, dev: true, search: '?fresh' }), DESKTOP_SIM_CAPABILITIES);
  assert.deepEqual(resolveCapabilities({ demo: false, dev: true, simulateDesktop: true }), DESKTOP_SIM_CAPABILITIES);
});

test('settings() hides Data tab, App icon, and Catch up toggle in web mode while preserving General, Export, and About', async () => {
  const apiCalls = [];
  const sec = {
    innerHTML: '',
    isConnected: true,
    onclick: null,
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  const sheet = {
    open: false,
    hidden: true,
    innerHTML: '',
    onclick: null,
    querySelector: (s) => (s === '.sec' ? sec : null),
  };
  const ctx = vm.createContext({
    caps: WEB_CAPABILITIES,
    $: () => sheet,
    closeMenu() {},
    closeToolsMenu() {},
    closeBtn: () => '',
    markEl: () => '',
    BRAND: [],
    captureSheetOpener: () => null,
    cleanupSheet() {},
    closeSheet() {},
    isDialogOpen: (d) => !!d?.open,
    openModalDialog: (d) => {
      d.open = true;
      d.hidden = false;
    },
    withPreservedFocus: (_c, fn) => fn(),
    detachModalOverlays() {},
    syncModalOverlays() {},
    L: (_, en) => en,
    esc: String,
    icon: () => '',
    autoDefault: () => true,
    logoNow: () => 'star',
    LOGOS: { star: { svg: '<svg/>', name: ['星号', 'Asterisk'] } },
    namesOn: () => true,
    setNamed() {},
    roamReset() {},
    rebuildModel() {},
    paint: async () => {},
    state: { lang: 'en', raw: null, arts: new Map() },
    store: { get: () => null, set() {} },
    sheetRedraw: null,
    plugProject: null,
    api: async (cmd) => {
      apiCalls.push(cmd);
      return [];
    },
    errText: String,
    toast() {},
    fmt: String,
    nameOf: String,
    setLang: async () => {},
  });
  loadSlice(ctx, 'type Tab =', 'void boot();');

  await ctx.settings('general');
  assert.match(sheet.innerHTML, /data-tab="general"/);
  assert.match(sheet.innerHTML, /data-tab="export"/);
  assert.match(sheet.innerHTML, /data-tab="about"/);
  assert.doesNotMatch(sheet.innerHTML, /data-tab="data"/);
  assert.match(sec.innerHTML, /data-lang="en"/);
  assert.doesNotMatch(sec.innerHTML, /data-logo=/);
  assert.doesNotMatch(sec.innerHTML, /data-fresh/);

  // Requesting 'data' tab directly falls back to 'general' and avoids desktop API calls.
  await ctx.settings('data');
  assert.match(sheet.innerHTML, /data-tab="general" class="on"/);
  assert.match(sec.innerHTML, /<h3>General<\/h3>/);
  assert.deepEqual(apiCalls, []);

  // Export tab remains intact.
  await ctx.settings('export');
  assert.match(sec.innerHTML, /Save to/);
  assert.match(sec.innerHTML, /Show contributor names/);

  // Simulated desktop mode still exposes Data tab, App icon, and Catch up toggle.
  ctx.caps = DESKTOP_SIM_CAPABILITIES;
  await ctx.settings('general');
  assert.match(sheet.innerHTML, /data-tab="data"/);
  assert.match(sec.innerHTML, /data-logo="star"/);
  assert.match(sec.innerHTML, /data-fresh/);
});

test('projectSettings() hides desktop-only analysis, git watch, integrations, and link folder controls in web mode', async () => {
  let plugCalls = 0;
  const sheet = { open: false, hidden: true, innerHTML: '', querySelector: () => null };
  const project = {
    id: 'catnap',
    name: 'catnap',
    path: '~/code/catnap',
    paths: ['~/code/catnap', '~/code/catnap-manual'],
    pathKinds: { '~/code/catnap-manual': 'manual' },
    lastAnalyzed: 1700000000,
    exists: true,
  };
  const ctx = vm.createContext({
    caps: WEB_CAPABILITIES,
    $: () => sheet,
    closeMenu() {},
    closeBtn: () => '',
    markEl: () => '',
    markOf: () => null,
    captureSheetOpener: () => null,
    cleanupSheet() {},
    closeSheet() {},
    isDialogOpen: (d) => !!d?.open,
    openModalDialog: (d) => {
      d.open = true;
      d.hidden = false;
    },
    withPreservedFocus: (_c, fn) => fn(),
    detachModalOverlays() {},
    syncModalOverlays() {},
    UNREAD: [],
    autoOwn: () => null,
    autoDefault: () => true,
    canAnalyze: () => false,
    L: (_, en) => en,
    esc: String,
    short: String,
    icon: () => '',
    dayOf: () => 'Nov 14, 2023',
    sheetRedraw: null,
    plugProject: null,
    plugs: null,
    state: { projects: [project], current: project, lang: 'en' },
    api: async () => ({}),
    renderPlugs() {},
    async loadPlugs() {
      plugCalls++;
    },
  });
  loadSlice(ctx, 'function projectSettings(', '// ───────────────────────── 设置');

  ctx.projectSettings(project);
  await new Promise(setImmediate);
  assert.equal(plugCalls, 0);
  assert.match(sheet.innerHTML, /Last analyzed/);
  assert.match(sheet.innerHTML, /Remove from library/);
  assert.doesNotMatch(sheet.innerHTML, /data-x="re"/);
  assert.doesNotMatch(sheet.innerHTML, /On new commits/);
  assert.doesNotMatch(sheet.innerHTML, /Integrations/);
  assert.doesNotMatch(sheet.innerHTML, /data-x="link"/);
  assert.doesNotMatch(sheet.innerHTML, /data-x="unlink"/);
});

test('toggleMenu() omits Add folder footer and rowMenu() omits Re-analyze and reveal controls in web mode', () => {
  let discoverCalls = 0;
  const appended = [];
  const qEl = { value: '', focus() {}, oninput: null, onkeydown: null };
  const plist = {
    children: [],
    querySelector: () => null,
    querySelectorAll: () => [],
    insertBefore(node) {
      this.children.push(node);
    },
    get lastElementChild() {
      return this.children[this.children.length - 1];
    },
    onclick: null,
    onscroll: null,
  };
  const menu = {
    hidden: true,
    innerHTML: '',
    style: {},
    querySelector: (s) => (s === '#add' && menu.innerHTML.includes('id="add"') ? { onclick: null } : null),
    appendChild(node) {
      appended.push(node);
    },
    getBoundingClientRect: () => ({ top: 0, right: 400 }),
    contains: () => false,
  };
  const pill = { setAttribute() {}, getBoundingClientRect: () => ({ left: 50 }), contains: () => false };
  const project = { id: 'catnap', name: 'catnap', path: '~/code/catnap', exists: true };
  const nodes = { '#menu': menu, '#project': pill, '#q': qEl, '#plist': plist };

  const ctx = vm.createContext({
    caps: WEB_CAPABILITIES,
    $: (s) => nodes[s],
    closeFocus() {},
    closeSheet() {},
    closeToolsMenu() {},
    icon: () => '',
    L: (_, en) => en,
    esc: String,
    short: String,
    MOD: '⌘',
    analyzing: false,
    found: null,
    demo: true,
    ALL_ID: '__all__',
    markEl: () => '',
    markOf: () => null,
    UNREAD: [],
    revealLabel: () => 'Show in Finder',
    canAnalyze: () => false,
    innerWidth: 1280,
    innerHeight: 900,
    state: { projects: [project], current: project, lang: 'en' },
    discover: async () => {
      discoverCalls++;
      return [];
    },
    fillMarks: async () => {},
    document: {
      createElement: () => ({
        className: '',
        innerHTML: '',
        style: {},
        offsetHeight: 80,
        setAttribute() {},
        content: { children: [] },
      }),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
    },
    WeakMap,
    Map,
    Date,
    Math,
    setTimeout: () => 0,
  });
  loadSlice(ctx, 'let filling =', 'async function removeProject(');

  ctx.toggleMenu();
  assert.doesNotMatch(menu.innerHTML, /id="add"/);
  assert.doesNotMatch(menu.innerHTML, /Add folder/);
  assert.equal(discoverCalls, 0);

  const moreBtn = {
    dataset: { more: 'catnap' },
    getAttribute: () => 'false',
    setAttribute() {},
    getBoundingClientRect: () => ({ top: 40, bottom: 60, right: 380 }),
  };
  ctx.rowMenu(moreBtn);
  assert.equal(appended.length, 1);
  assert.doesNotMatch(appended[0].innerHTML, /data-r="re"/);
  assert.doesNotMatch(appended[0].innerHTML, /data-r="open"/);
  assert.match(appended[0].innerHTML, /data-r="settings"/);
  assert.match(appended[0].innerHTML, /data-r="remove"/);

  // Simulated desktop mode renders Add folder and Re-analyze.
  menu.hidden = true;
  ctx.caps = DESKTOP_SIM_CAPABILITIES;
  ctx.toggleMenu();
  assert.match(menu.innerHTML, /id="add"/);
  appended.length = 0;
  ctx.rowMenu(moreBtn);
  assert.match(appended[0].innerHTML, /data-r="re"/);
  assert.doesNotMatch(appended[0].innerHTML, /data-r="open"/);
});

test('CMDS and wireKeys() block Cmd/Ctrl+O and Cmd/Ctrl+R in web mode without preventing default or calling handlers', () => {
  const ran = [];
  let keyListener = null;
  const ctx = vm.createContext({
    caps: WEB_CAPABILITIES,
    OS: 'mac',
    analyzing: false,
    state: { current: { id: 'catnap', exists: true } },
    $: () => ({ hidden: true }),
    toggleMenu: () => ran.push('switch'),
    closeMenu: () => {},
    addProject: () => ran.push('add'),
    reanalyze: () => ran.push('reanalyze'),
    projectSettings: () => ran.push('project'),
    settings: () => ran.push('settings'),
    setView: () => {},
    stepStyle: () => {},
    exportsOpen: false,
    renderExports: () => {},
    document: { querySelector: () => null },
    addEventListener: (_type, fn) => {
      keyListener = fn;
    },
  });
  loadSlice(ctx, 'type Cmd =', '// ───────────────────────── 项目切换');
  ctx.wireKeys();

  const fire = (key) => {
    let prevented = false;
    keyListener({
      key,
      metaKey: true,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      preventDefault() {
        prevented = true;
      },
      stopPropagation() {},
    });
    return prevented;
  };

  assert.equal(fire('o'), false);
  assert.equal(fire('r'), false);
  assert.deepEqual(ran, []);

  assert.equal(fire(','), true);
  assert.deepEqual(ran, ['settings']);

  // Simulated desktop mode allows Cmd/Ctrl+O and Cmd/Ctrl+R.
  ctx.caps = DESKTOP_SIM_CAPABILITIES;
  assert.equal(fire('o'), true);
  assert.equal(fire('r'), true);
  assert.deepEqual(ran, ['settings', 'add', 'reanalyze']);
});
