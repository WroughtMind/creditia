const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
const css = fs.readFileSync(require.resolve('../src/style.css'), 'utf8');
const main = fs.readFileSync(require.resolve('../src/main.ts'), 'utf8');

const load = (ctx, from, to) =>
  vm.runInContext(
    ts.transpile(main.slice(main.indexOf(from), main.indexOf(to, main.indexOf(from))), {
      target: ts.ScriptTarget.ES2022,
    }),
    ctx,
  );
const tick = () => new Promise(setImmediate);
function deferred() {
  let resolve, reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}

function createScene() {
  const nodes = new Map();
  const makeNode = (hidden = false, dataset = {}) => ({
    hidden,
    innerHTML: '',
    textContent: '',
    title: '',
    dataset,
    style: {},
    attrs: new Map(),
    setAttribute(k, v) {
      this.attrs.set(k, v);
    },
    getAttribute(k) {
      return this.attrs.get(k);
    },
    querySelectorAll() {
      return [];
    },
  });
  nodes.set('#vibe-open', makeNode(true));
  nodes.set('#booster-pack', makeNode(true));
  nodes.set('.vibe-label', makeNode(false));
  const panBtns = ['left', 'up', 'down', 'right'].map((pan) => makeNode(false, { pan }));
  const roamControls = makeNode(true);
  roamControls.querySelectorAll = (s) => (s === 'button[data-pan]' ? panBtns : []);
  nodes.set('#roam-controls', roamControls);
  nodes.set('#roam-panel', makeNode(true));
  const viewBtns = [makeNode(false), makeNode(false)];
  const ctx = vm.createContext({
    state: {
      projects: [],
      current: null,
      raw: null,
      model: null,
      arts: new Map(),
      variants: {},
      openSeq: 0,
      token: 0,
      lang: 'zh',
      size: 'native',
      style: { id: 'minimal', warm() {} },
    },
    $: (s) => {
      if (!nodes.has(s)) nodes.set(s, makeNode(false));
      return nodes.get(s);
    },
    document: {
      documentElement: { lang: 'zh' },
      querySelectorAll: (s) => (s === '#view button' ? viewBtns : []),
    },
    MOD: '⌘',
    icon: () => '',
    SPIN: () => '',
    esc: (s) => String(s),
    short: (s) => String(s),
    toolsOf: () => '',
    closeFocus() {},
    store: { set() {} },
    roam: { els: new Map() },
    tileA11y() {},
    roamReset() {},
    slotWall() {},
    mark: { set() {} },
    markOf: () => null,
    UNREAD: [],
    loading: null,
    markErr: false,
    syncStatus() {},
    settleMark() {},
    applyView() {},
    setTimeout: (f) => {
      f();
      return 0;
    },
    groupPref: () => 'tool',
    namesOn: () => true,
    setGroup() {},
    setNamed() {},
    buildModel: (raw) => ({ project: raw?.project?.name ?? 'demo' }),
    petalsOf: () => [],
    renderGroup() {},
    renderPlugs() {},
    paint: async () => {},
    emptyView: null,
    emptyErr: false,
    empty() {},
    L: (zh, en) => (ctx.state.lang === 'zh' ? zh : en),
    errText: String,
    welcomeDraw: null,
    BRAND: [],
    scanning: false,
    discover: async () => [],
    markError() {},
    api: async () => [],
  });
  return { ctx, nodes, panBtns };
}

test('index.html gives #vibe-open and #booster-pack shared .tool-btn class, type="button", and initial hidden state', () => {
  const vibeTag = html.match(/<button\b[^>]*\bid="vibe-open"[^>]*>/)?.[0];
  const boosterTag = html.match(/<button\b[^>]*\bid="booster-pack"[^>]*>/)?.[0];
  assert.ok(vibeTag, 'missing #vibe-open button');
  assert.ok(boosterTag, 'missing #booster-pack button');

  assert.match(vibeTag, /\bclass="[^"]*\btool-btn\b[^"]*"/);
  assert.match(vibeTag, /\btype="button"/);
  assert.match(vibeTag, /\bhidden\b/);

  assert.match(boosterTag, /\bclass="[^"]*\btool-btn\b[^"]*"/);
  assert.match(boosterTag, /\btype="button"/);
  assert.match(boosterTag, /\bhidden\b/);
});

test('style.css aligns .tools .tool-btn and .vibe-open to monochrome :root tokens for light and dark modes', () => {
  const toolBtnRule = css.match(/\.tools\s+\.tool-btn\s*\{([^}]*)\}/)?.[1];
  const toolBtnHoverRule = css.match(/\.tools\s+\.tool-btn:hover\s*\{([^}]*)\}/)?.[1];
  assert.ok(toolBtnRule, 'missing .tools .tool-btn rule');
  assert.ok(toolBtnHoverRule, 'missing .tools .tool-btn:hover rule');

  assert.match(toolBtnRule, /border:\s*0\b/);
  assert.match(toolBtnRule, /background:\s*transparent\b/);
  assert.match(toolBtnRule, /height:\s*30px\b/);
  assert.match(toolBtnRule, /padding:\s*0 11px\b/);
  assert.match(toolBtnRule, /border-radius:\s*var\(--r-pill\)/);
  assert.match(toolBtnRule, /font-size:\s*var\(--t-small\)/);
  assert.match(toolBtnRule, /color:\s*var\(--soft\)/);
  assert.match(toolBtnRule, /cursor:\s*pointer\b/);
  assert.match(toolBtnRule, /var\(--dur-1\)/);
  assert.match(toolBtnRule, /var\(--ease\)/);

  assert.match(toolBtnHoverRule, /background:\s*var\(--glass2\)/);
  assert.match(toolBtnHoverRule, /color:\s*var\(--ink\)/);

  // #tools .vibe-open may keep narrow-viewport spacing, but must not override colors/backgrounds/borders
  const vibeOpenOverrides = [...css.matchAll(/#tools\s+\.vibe-open[^{]*\{([^}]*)\}/g)];
  for (const [, body] of vibeOpenOverrides) {
    assert.doesNotMatch(body, /(?:^|[;\s])(?:color|background(?:-[a-z-]+)?|border(?:-[a-z-]+)?)\s*:/i);
  }
  assert.match(css, /@media\s*\(max-width:\s*640px\)\s*\{[\s\S]*?#tools\s+\.vibe-open\s*\{[^}]*padding:/);
  assert.doesNotMatch(css, /#8242db/i);

  const vibeIconRule = css.match(/\.vibe-open\s+span:first-child\s*\{([^}]*)\}/)?.[1];
  assert.ok(vibeIconRule, 'missing .vibe-open span:first-child rule');
  assert.match(vibeIconRule, /font-size:\s*var\(--t-meta\)/);
  assert.match(vibeIconRule, /color:\s*var\(--(?:soft|ink)\)/);

  // Dark mode overrides the monochrome tokens used by .tool-btn
  const darkBlock = css.match(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{([\s\S]*?)\n\}/)?.[1];
  assert.ok(darkBlock, 'missing dark mode token block');
  assert.match(darkBlock, /--ink:/);
  assert.match(darkBlock, /--soft:/);
  assert.match(darkBlock, /--glass2:/);
});

test('applyLang updates toolbar and roam control labels for Chinese and English', () => {
  const { ctx, panBtns } = createScene();
  load(ctx, 'function applyLang(', 'function wireTop(');

  ctx.state.lang = 'zh';
  ctx.applyLang();
  assert.equal(ctx.$('.vibe-label').textContent, '项目回顾');
  assert.equal(ctx.$('#booster-pack').textContent, '纪念卡包');
  assert.equal(ctx.$('#roam-controls').getAttribute('aria-label'), '漫游导航');
  assert.deepEqual(
    panBtns.map((b) => [b.dataset.pan, b.getAttribute('aria-label'), b.title]),
    [
      ['left', '向左平移', '向左平移'],
      ['up', '向上平移', '向上平移'],
      ['down', '向下平移', '向下平移'],
      ['right', '向右平移', '向右平移'],
    ],
  );
  assert.equal(ctx.$('#home').innerHTML, '回到起点');
  assert.equal(ctx.$('#roam-map-toggle').getAttribute('aria-label'), '空间导航小地图');
  assert.equal(ctx.$('#roam-map').getAttribute('aria-label'), '点击小地图跳转到对应画布位置');
  assert.equal(ctx.$('#roam-jumps').getAttribute('aria-label'), '作品快捷跳转');

  ctx.state.lang = 'en';
  ctx.applyLang();
  assert.equal(ctx.$('.vibe-label').textContent, 'Replay');
  assert.equal(ctx.$('#booster-pack').textContent, 'Card Pack');
  assert.equal(ctx.$('#roam-controls').getAttribute('aria-label'), 'Roam navigation');
  assert.deepEqual(
    panBtns.map((b) => [b.dataset.pan, b.getAttribute('aria-label'), b.title]),
    [
      ['left', 'Pan left', 'Pan left'],
      ['up', 'Pan up', 'Pan up'],
      ['down', 'Pan down', 'Pan down'],
      ['right', 'Pan right', 'Pan right'],
    ],
  );
  assert.equal(ctx.$('#home').innerHTML, 'Back to start');
  assert.equal(ctx.$('#roam-map-toggle').getAttribute('aria-label'), 'Spatial minimap');
  assert.equal(ctx.$('#roam-map').getAttribute('aria-label'), 'Click minimap to glide to canvas position');
  assert.equal(ctx.$('#roam-jumps').getAttribute('aria-label'), 'Quick jump to artwork');
});

test('applyLang refreshes expanded #roam-panel jump chips and column range labels on language switch', () => {
  const { ctx } = createScene();
  const roamNavSrc = fs.readFileSync(require.resolve('../src/roam-nav.ts'), 'utf8').replace(/^export /gm, '');
  vm.runInContext(
    ts.transpile(roamNavSrc, { target: ts.ScriptTarget.ES2022 }) + '\nglobalThis.roamNavSnapshot = roamNavSnapshot;',
    ctx,
  );
  ctx.home = () => [0, 0];
  ctx.pitch = () => 500;
  ctx.rcw = () => 444;
  ctx.innerWidth = 1200;
  ctx.innerHeight = 800;
  ctx.roamMapBounds = null;
  ctx.mod = (a, n) => ((a % n) + n) % n;
  ctx.roam = {
    els: new Map(),
    x: 0,
    y: 0,
    cols: new Map([
      [0, { items: [{ y: 0, h: 400 }] }],
      [1, { items: [{ y: 0, h: 400 }] }],
    ]),
  };
  ctx.state.style = {
    id: 'minimal',
    warm() {},
    board: [{ id: 'poster' }, { id: 'badge' }],
    pieceName: (id, lang) => {
      const names = {
        poster: lang === 'zh' ? '海报' : 'Poster',
        badge: lang === 'zh' ? '徽章' : 'Badge',
      };
      return names[id] ?? id;
    },
  };
  load(ctx, 'function renderRoamJumps(', 'function wireRoam(');
  load(ctx, 'function applyLang(', 'function wireTop(');

  ctx.$('#roam-panel').hidden = false;

  ctx.state.lang = 'zh';
  ctx.applyLang();
  assert.match(ctx.$('#roam-jumps').innerHTML, /海报/);
  assert.match(ctx.$('#roam-jumps').innerHTML, /徽章/);
  assert.equal(ctx.$('#roam-range').textContent, '列 0..1');
  assert.equal(ctx.$('#roam-map-toggle').getAttribute('aria-label'), '空间导航小地图');

  ctx.state.lang = 'en';
  ctx.applyLang();
  assert.match(ctx.$('#roam-jumps').innerHTML, /Poster/);
  assert.match(ctx.$('#roam-jumps').innerHTML, /Badge/);
  assert.equal(ctx.$('#roam-range').textContent, 'Cols 0..1');
  assert.equal(ctx.$('#roam-map-toggle').getAttribute('aria-label'), 'Spatial minimap');
});

test('openProject keeps #vibe-open and #booster-pack hidden until the active archive resolves', async () => {
  const { ctx } = createScene();
  const slowA = deferred();
  const slowB = deferred();
  ctx.creditsOf = async (p) => (p.id === 'A' ? slowA.promise : slowB.promise);
  load(ctx, 'async function openProject(', '// ───────────────────────── 全部项目');
  load(ctx, 'function rebuildModel(', '// ───────────────────────── 接入');

  // Simulate buttons being visible from a previously loaded project
  ctx.$('#vibe-open').hidden = false;
  ctx.$('#booster-pack').hidden = false;

  const openA = ctx.openProject({ id: 'A', name: 'Alpha' });
  await tick();
  assert.equal(ctx.$('#vibe-open').hidden, true);
  assert.equal(ctx.$('#booster-pack').hidden, true);

  // Switch rapidly to project B before A resolves
  const openB = ctx.openProject({ id: 'B', name: 'Beta' });
  await tick();
  assert.equal(ctx.$('#vibe-open').hidden, true);
  assert.equal(ctx.$('#booster-pack').hidden, true);

  // Stale project A resolves: must not reveal toolbar buttons
  slowA.resolve({ project: { name: 'Alpha' } });
  await openA;
  assert.equal(ctx.$('#vibe-open').hidden, true);
  assert.equal(ctx.$('#booster-pack').hidden, true);

  // Active project B resolves: both toolbar buttons become visible
  slowB.resolve({ project: { name: 'Beta' } });
  await openB;
  assert.equal(ctx.$('#vibe-open').hidden, false);
  assert.equal(ctx.$('#booster-pack').hidden, false);
});

test('welcome hides both #vibe-open and #booster-pack', () => {
  const { ctx } = createScene();
  ctx.$('#vibe-open').hidden = false;
  ctx.$('#booster-pack').hidden = false;
  load(ctx, 'function welcome()', '/** 分析跑完');
  ctx.welcome();
  assert.equal(ctx.$('#vibe-open').hidden, true);
  assert.equal(ctx.$('#booster-pack').hidden, true);
});
