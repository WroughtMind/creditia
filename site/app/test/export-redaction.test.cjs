const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { redact, CATS } = require('../../../packages/render/src/privacy.ts');

const main = fs.readFileSync(require.resolve('../src/main.ts'), 'utf8');
const packSource = fs.readFileSync(require.resolve('../src/pack/index.ts'), 'utf8');

const sampleRaw = {
  project: { name: 'secret-client-app', repos: ['https://github.com/acme/secret.git'] },
  contributors: [
    { id: 'h:1', kind: 'human', name: 'Alice Private' },
    { id: 'a:codex', kind: 'agent', harness: 'codex' },
  ],
  authors: [{ id: 'h:1', name: 'Alice Private', me: true, linesAdded: 100, by: { 'a:codex': 80, 'h:1': 20 } }],
  directors: [{ id: 'h:1', name: 'Alice Private' }],
  units: [{ id: 'pr:5', title: 'Internal launch secret', commits: ['abcdef1234'] }],
  files: [{ path: 'src/secret/billing.ts', lines: 100, by: { 'a:codex': 80, 'h:1': 20 } }],
  sessions: [{ contributor: 'a:codex', start: 1788224400, end: 1788228000 }],
  clock: Array.from({ length: 7 }, () => Array.from({ length: 24 }, (_, h) => (h === 2 ? 5 : 0))),
};

function makeHarness(lang = 'en') {
  const storage = new Map();
  const store = {
    get: (k) => (storage.has(k) ? storage.get(k) : null),
    set: (k, v) => storage.set(k, String(v)),
  };
  let namedState = true, painted = 0, roamResets = 0, vibeCall = null, assignedUrl = null;
  const elements = new Map();
  const el = (id) => {
    if (!elements.has(id)) {
      elements.set(id, {
        id, hidden: id === '#tools-menu', innerHTML: '', textContent: '', onclick: null,
        setAttribute() {}, getAttribute() {}, classList: { toggle() {} },
        querySelector: () => null, querySelectorAll: () => [],
      });
    }
    return elements.get(id);
  };
  const sec = {
    isConnected: true, innerHTML: '', onclick: null,
    switches: new Map(),
    aliasInput: { value: '', oninput: null, onchange: null },
    querySelector(sel) {
      if (sel === '[data-x="project-alias"]') return this.aliasInput;
      if (sel === '[data-x="safe-share"]') {
        return {
          setAttribute: (k, v) => this.switches.set('safe-share:' + k, v),
          closest: () => ({ classList: { toggle: (c, v) => this.switches.set('safe-share:class:' + c, v) } }),
        };
      }
      const m = /^\[data-x="redact-cat"\]\[data-cat="([^"]+)"\]$/.exec(sel);
      if (m) return { setAttribute: (k, v) => this.switches.set(m[1] + ':' + k, v) };
      return null;
    },
    querySelectorAll: () => [],
  };
  const sheet = el('#sheet');
  sheet.querySelector = (sel) => (sel === '.sec' ? sec : null);

  const helpersSlice = main.slice(main.indexOf('const APP_REDACT_CATS'), main.indexOf('const groupPref'));
  const rebuildSlice = main.slice(main.indexOf('function rebuildModel()'), main.indexOf('// ───────────────────────── 接入'));
  const settingsSlice = main.slice(main.indexOf('type Tab ='), main.indexOf('void boot();'));
  const wireTopSlice = main.slice(main.indexOf('function wireTop()'), main.indexOf('/** 换界面语言'));

  const ctx = vm.createContext({
    store,
    redact,
    state: {
      projects: [{ id: 'p1', name: 'secret-client-app' }],
      current: { id: 'p1', name: 'secret-client-app' },
      raw: structuredClone(sampleRaw),
      viewRaw: null,
      model: null,
      style: { id: 'paper' },
      lang,
      arts: new Map([['share', {}]]),
    },
    $: (sel) => el(sel),
    L: (zh, en) => (ctx.state.lang === 'zh' ? zh : en),
    esc: String,
    icon: () => '',
    closeMenu() {},
    captureSheetOpener: () => null, cleanupSheet() {}, closeSheet() {},
    isDialogOpen: d => !!d?.open,
    openModalDialog: d => { d.open = true; d.hidden = false; },
    withPreservedFocus: (_c, fn) => fn(),
    detachModalOverlays() {}, syncModalOverlays() {},
    closeBtn: () => '',
    closeTop() {},
    toggleMenu() {},
    addEventListener() {},
    setTimeout,
    clearTimeout,
    document: { activeElement: null, querySelector: () => null, querySelectorAll: () => [] },
    window: { setTimeout, clearTimeout },
    URLSearchParams,
    location: { assign: (url) => { assignedUrl = url; } },
    toast() {},
    errText: String,
    setNamed: (v) => { namedState = v; },
    groupPref: () => 'auto',
    petalsOf: () => [],
    mark: { set() {} },
    renderGroup() {},
    renderPlugs() {},
    roamReset: () => { roamResets++; },
    paint: async () => { painted++; },
    buildModel: (raw, opts) => ({ project: raw?.project?.name ?? '', raw, named: opts.named }),
    openVibe: (raw, l, named) => { vibeCall = { raw, lang: l, named }; },
    plugProject: null,
    sheetRedraw: null,
    focusKeys: null,
    toastTimer: 0,
    toastMs: 0,
  });

  const combined = `${helpersSlice}\n${rebuildSlice}\n${wireTopSlice}\n${settingsSlice}\nglobalThis.settings = settings;\nglobalThis.wireTop = wireTop;\nglobalThis.rebuildModel = rebuildModel;\nglobalThis.effectiveRaw = effectiveRaw;\nglobalThis.namesOn = namesOn;`;
  vm.runInContext(ts.transpile(combined, { target: ts.ScriptTarget.ES2022 }), ctx);
  return { ctx, sec, storage, el, getStats: () => ({ namedState, painted, roamResets, vibeCall, assignedUrl }) };
}

test('Export settings tab exposes safe share preset, five category toggles, project alias, and backward-compatible names storage', async () => {
  const { ctx, sec, storage, el, getStats } = makeHarness('en');
  ctx.rebuildModel();
  ctx.wireTop();
  await ctx.settings('export');

  assert.match(sec.innerHTML, /Safe share preset/);
  assert.match(sec.innerHTML, /Hide contributor names/);
  assert.match(sec.innerHTML, /Hide PR \/ commit titles/);
  assert.match(sec.innerHTML, /Hide file paths/);
  assert.match(sec.innerHTML, /Hide working hours/);
  assert.match(sec.innerHTML, /Hide project name/);
  assert.match(sec.innerHTML, /data-x="project-alias"/);

  // Toggle people category -> maps to store.get('names') === 'off'
  const peopleBtn = { dataset: { x: 'redact-cat', cat: 'people' } };
  await sec.onclick({ target: { closest: () => peopleBtn } });
  assert.equal(storage.get('names'), 'off');
  assert.equal(ctx.namesOn(), false);
  assert.equal(getStats().namedState, false);
  assert.equal(ctx.state.raw.contributors[0].name, 'Alice Private');
  assert.equal(ctx.state.viewRaw.contributors[0].name, undefined);

  // Toggle safe-share preset ON -> hides all 5 categories
  const safeBtn = { dataset: { x: 'safe-share' } };
  await sec.onclick({ target: { closest: () => safeBtn } });
  assert.equal(storage.get('names'), 'off');
  assert.equal(storage.get('redact.titles'), 'on');
  assert.equal(storage.get('redact.paths'), 'on');
  assert.equal(storage.get('redact.hours'), 'on');
  assert.equal(storage.get('redact.project'), 'on');
  assert.equal(ctx.state.viewRaw.project.name, 'Untitled project');
  assert.equal(ctx.state.viewRaw.units[0].title, 'PR #5');
  assert.equal(ctx.state.viewRaw.files[0].path, undefined);
  assert.equal(ctx.state.viewRaw.sessions, undefined);
  assert.equal(ctx.state.viewRaw.clock, undefined);
  // Original state.raw remains untouched
  assert.equal(ctx.state.raw.project.name, 'secret-client-app');
  assert.equal(ctx.state.raw.units[0].title, 'Internal launch secret');
  assert.equal(ctx.state.raw.files[0].path, 'src/secret/billing.ts');

  // Set project display alias
  sec.aliasInput.value = 'Internal API';
  await sec.aliasInput.onchange();
  assert.equal(storage.get('redact.alias'), 'Internal API');
  assert.equal(ctx.state.viewRaw.project.name, 'Internal API');
  assert.equal(ctx.state.model.project, 'Internal API');
  assert.equal(ctx.state.raw.project.name, 'secret-client-app');

  // Vibe Replay launcher receives redacted clone
  el('#vibe-open').onclick();
  const statsAfterVibe = getStats();
  assert.equal(statsAfterVibe.vibeCall.raw.project.name, 'Internal API');
  assert.equal(statsAfterVibe.vibeCall.raw.files[0].path, undefined);
  assert.equal(statsAfterVibe.vibeCall.named, false);

  // Card Pack launcher encodes hide and alias query parameters
  el('#booster-pack').onclick();
  const packUrl = getStats().assignedUrl;
  assert.ok(packUrl && packUrl.startsWith('./pack.html?'));
  const params = new URLSearchParams(packUrl.slice('./pack.html?'.length));
  assert.equal(params.get('alias'), 'Internal API');
  assert.equal(params.get('named'), 'false');
  const hideList = (params.get('hide') ?? '').split(',');
  for (const c of ['people', 'titles', 'paths', 'hours', 'project']) assert.ok(hideList.includes(c));
});

test('pack/index.ts parses hide and alias query params and redacts archive before buildModel', () => {
  assert.match(packSource, /params\.get\('hide'\)/);
  assert.match(packSource, /params\.get\('alias'\)/);
  assert.match(packSource, /redact\(raw,\s*hide,\s*\{\s*projectName:\s*alias,\s*lang\s*\}\)/);
  const hide = new Set('project,titles,paths,people,hours'.split(',').filter((x) => CATS.includes(x)));
  const out = redact(sampleRaw, hide, { projectName: 'Internal API', lang: 'en' });
  assert.equal(out.project.name, 'Internal API');
  assert.equal(out.files[0].path, undefined);
  assert.equal(out.units[0].title, 'PR #5');
  assert.equal(out.sessions, undefined);
  assert.equal(sampleRaw.project.name, 'secret-client-app');
});
