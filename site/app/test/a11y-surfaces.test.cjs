const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '../../..');
const raw = JSON.parse(fs.readFileSync(path.join(root, 'packages/render/fixtures/catnap.json'), 'utf8'));
const { buildModel, STYLES, art } = require('../../../packages/render/src/index.ts');
const { collectorPack } = require('../../../packages/render/src/pack.ts');
const { buildReplay } = require('../../../packages/render/src/vibe/archive.ts');
const { posterIds, posterSummary } = require('../../../packages/render/src/vibe/posters.ts');
const { toys } = require('../../../packages/render/src/vibe/story.ts');
const { renderScene, initial } = require('../src/vibe/scenes.ts');

function makeElement(tag) {
  const attrs = new Map();
  const children = [];
  return {
    tagName: String(tag).toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    alt: '',
    src: '',
    title: '',
    ariaLabel: '',
    hidden: false,
    dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    classList: { add() {}, remove() {}, toggle() {} },
    children,
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    appendChild(child) { children.push(child); return child; },
    append(...nodes) { children.push(...nodes); },
    replaceChildren(...nodes) { children.length = 0; children.push(...nodes); },
    querySelector(sel) {
      if (sel === 'img') return children.find((c) => c.tagName === 'IMG') || null;
      if (sel === 'canvas') return children.find((c) => c.tagName === 'CANVAS') || null;
      return null;
    },
    addEventListener() {},
    removeEventListener() {},
    remove() {},
    focus() {},
    showModal() {},
    close() {},
    getContext() { return { drawImage() {}, clearRect() {} }; },
  };
}

test('Wall mountPreview sets img.alt to art.altText and Focus mounts aria-describedby with art.longDesc', () => {
  const main = fs.readFileSync(require.resolve('../src/main.ts'), 'utf8');
  const snippet = main.slice(main.indexOf('const previewURLs ='), main.indexOf('/** 只给正在查看的卡片'));
  const js = ts.transpile(snippet, { target: ts.ScriptTarget.ES2022 });
  const ctx = vm.createContext({
    document: { createElement: (tag) => makeElement(tag) },
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
  });
  vm.runInContext(js + '\nglobalThis.mountPreview = mountPreview;', ctx);

  const sampleArt = art('tier', buildModel(raw, { lang: 'en' }), STYLES[0]);
  const artEl = makeElement('div');
  ctx.mountPreview(artEl, sampleArt, {});
  const img = artEl.querySelector('img');
  assert.ok(img);
  assert.equal(img.alt, sampleArt.altText);
  assert.ok(img.alt.includes('Claude Code') && img.alt.includes('48.3%'));

  // Verify Focus overlay source wires #focus-art-desc via aria-describedby
  assert.match(main, /desc\.id = 'focus-art-desc';/);
  assert.match(main, /desc\.textContent = a\.longDesc;/);
  assert.match(main, /artEl\.querySelector\('img'\)\?\.setAttribute\('aria-describedby', desc\.id\);/);
});

test('Roam mountRoamPreview sets canvas aria-label to art.altText', () => {
  const roamSrc = fs.readFileSync(require.resolve('../src/roam-preview.ts'), 'utf8')
    .replace(/^import\s+type\s+.*$/gm, '')
    .replace(/^export\s+/gm, '');
  const js = ts.transpile(roamSrc, { target: ts.ScriptTarget.ES2022 });
  const ctx = vm.createContext({
    document: { createElement: (tag) => makeElement(tag) },
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
    Image: class { decode() { return Promise.resolve(); } },
    console,
  });
  vm.runInContext(js + '\nglobalThis.mountRoamPreview = mountRoamPreview;', ctx);

  const sampleArt = art('tier', buildModel(raw, { lang: 'en' }), STYLES[0]);
  const container = makeElement('div');
  ctx.mountRoamPreview(container, sampleArt, {}, 400);
  const canvas = container.querySelector('canvas');
  assert.ok(canvas);
  assert.equal(canvas.getAttribute('role'), 'img');
  assert.equal(canvas.getAttribute('aria-label'), sampleArt.altText);
  assert.ok(canvas.getAttribute('aria-label').includes('Claude Code'));
});

test('Card Pack Studio wires altText and longDesc into fan buttons, inspector dialog, and sticker dies', () => {
  const pack = collectorPack(buildModel(raw, { lang: 'en' }), STYLES.find((s) => s.id === 'holo') || STYLES[0]);
  const studioHtml = fs.readFileSync(path.join(root, 'site/app/src/pack/studio.html'), 'utf8');
  assert.match(studioHtml, /id="print-desc" class="sr-only"/);

  const ids = new Map();
  for (const id of ['sealed', 'collection', 'inspector', 'pack', 'tear', 'notice', 'edition-name', 'foil-art', 'back', 'print-tilt', 'rip', 'print', 'print-desc', 'print-name', 'print-size', 'peeler', 'close', 'fan', 'dies']) {
    const el = makeElement(id === 'print' || id === 'foil-art' ? 'img' : id === 'inspector' ? 'dialog' : 'div');
    el.id = id;
    el.parentElement = makeElement('div');
    ids.set(id, el);
  }
  const packDataEl = makeElement('script');
  packDataEl.textContent = JSON.stringify(pack);
  ids.set('pack-data', packDataEl);

  const studioJs = fs.readFileSync(path.join(root, 'site/app/src/pack/studio.js'), 'utf8');
  const ctx = vm.createContext({
    document: {
      documentElement: { outerHTML: '<html></html>' },
      body: makeElement('body'),
      getElementById: (id) => ids.get(id) || null,
      createElement: (tag) => makeElement(tag),
      querySelectorAll: () => [],
    },
    Image: function () { return makeElement('img'); },
    Blob: function (parts) { this.parts = parts; },
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
    matchMedia: () => ({ matches: false }),
    location: { href: 'http://localhost/pack.html' },
    addEventListener() {},
    setTimeout,
    clearTimeout,
  });
  vm.runInContext(studioJs, ctx);

  // Fan buttons expose altText
  const fanButtons = ids.get('fan').children;
  assert.equal(fanButtons.length, 4);
  for (let i = 0; i < fanButtons.length; i++) {
    assert.equal(fanButtons[i].getAttribute('aria-label'), pack.cards[i].altText);
  }

  // Opening inspector sets print.alt, #print-desc text, and aria-describedby
  fanButtons[0].onclick();
  assert.equal(ids.get('print').alt, pack.cards[0].altText);
  assert.equal(ids.get('print-desc').textContent, pack.cards[0].longDesc);
  assert.equal(ids.get('print').getAttribute('aria-describedby'), 'print-desc');
  assert.equal(ids.get('inspector').getAttribute('aria-describedby'), 'print-desc');

  // Sticker buttons expose key metrics in ariaLabel and title
  const dieButtons = ids.get('dies').children;
  assert.equal(dieButtons.length, 7);
  for (let i = 0; i < dieButtons.length; i++) {
    assert.ok(dieButtons[i].ariaLabel.includes(pack.stickers[i].altText));
    assert.ok(dieButtons[i].title.includes(pack.stickers[i].altText));
  }
});

test('Replay poster deck exposes structured altText on front SVG and side card buttons', () => {
  const replay = buildReplay(raw);
  const toyArt = Object.fromEntries(toys.map((id) => [id, 'data:image/png;base64,iVBORw0KGgo=']));
  for (const lang of ['zh', 'en']) {
    const html = renderScene(replay, { ...initial(lang), scene: 7, deck: true, poster: 0 }, toyArt);
    const front = posterSummary(replay, lang, posterIds[0]);
    const right = posterSummary(replay, lang, posterIds[1]);
    const left = posterSummary(replay, lang, posterIds[2]);
    assert.ok(html.includes(`<title id="`), 'front poster SVG missing <title>');
    assert.ok(html.includes(`<desc id="`), 'front poster SVG missing <desc>');
    assert.ok(html.includes(`aria-label="${front.altText}"`));
    assert.ok(html.includes(`class="card right-card" data-act="next-poster" aria-label="${right.altText}"`));
    assert.ok(html.includes(`class="card left-card" data-act="prev-poster" aria-label="${left.altText}"`));
  }
});
