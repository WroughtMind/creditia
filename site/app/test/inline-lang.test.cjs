const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const mainSrc = fs.readFileSync(require.resolve('../src/main.ts'), 'utf8');
const settingsStart = mainSrc.indexOf('type Tab =');
const settingsEnd = mainSrc.indexOf('\nvoid boot();', settingsStart);
const settingsSrc = mainSrc.slice(settingsStart, settingsEnd);

const studioHtml = fs.readFileSync(path.resolve(__dirname, '../src/pack/studio.html'), 'utf8');
const indexHtml = fs.readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8');

function makeElement(initialAttrs = {}) {
  const attrs = new Map(Object.entries(initialAttrs));
  const classes = new Set();
  const el = {
    innerHTML: '',
    textContent: '',
    style: {},
    dataset: {},
    className: '',
    href: '',
    offsetHeight: 60,
    isConnected: true,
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
    hasAttribute(k) {
      return attrs.has(k);
    },
    cloneNode() {
      return makeElement(Object.fromEntries(attrs));
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 400, height: 60 };
    },
    append() {},
    remove() {},
  };
  return el;
}

test('settings General tab renders BCP 47 lang attributes on both language radio buttons', async () => {
  for (const currentLang of ['zh', 'en']) {
    const sec = { innerHTML: '', isConnected: true, onclick: null, querySelectorAll: () => [] };
    const sheet = {
      open: false,
      hidden: true,
      innerHTML: '',
      onclick: null,
      querySelector: (sel) => (sel === '.sec' ? sec : null),
    };
    const ctx = vm.createContext({
      $: () => sheet,
      closeMenu() {},
      closeToolsMenu() {},
      closeBtn: () => '',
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
      L: (zh, en) => (currentLang === 'zh' ? zh : en),
      esc: String,
      icon: () => '',
      LOGOS: {},
      logoNow: () => 'star',
      autoDefault: () => true,
      namesOn: () => false,
      setLang() {},
      store: { set() {} },
      sheetRedraw: null,
      plugProject: null,
      state: { lang: currentLang },
    });
    vm.runInContext(ts.transpile(settingsSrc, { target: ts.ScriptTarget.ES2022 }), ctx);
    await ctx.settings('general');
    assert.match(sec.innerHTML, /<button data-lang="zh" lang="zh-CN" role="radio"[^>]*>中文<\/button>/);
    assert.match(sec.innerHTML, /<button data-lang="en" lang="en" role="radio"[^>]*>English<\/button>/);
  }
});

test('Card Pack Studio template marks English .pack-lettering with lang="en"', () => {
  assert.match(studioHtml, /<div class="pack-lettering" lang="en">PROJECT<br>CARD<br>PACK<span>\.<\/span><\/div>/);
});

test('landing page static HTML sets initial lang="en" on #lang and #hero-text', () => {
  assert.match(indexHtml, /<button id="lang" lang="en" aria-label="Switch to English">EN<\/button>/);
  assert.match(indexHtml, /<span id="hero-text" lang="en">See who writes your code\.<\/span>/);
});

test('landing page applyLang() and renderHero() keep #lang and #hero-text lang attributes in sync', () => {
  const heroStart = indexHtml.indexOf('let heroIdx = 0');
  const heroEnd = indexHtml.indexOf('\n/** 轮播', heroStart);
  const heroSrc = indexHtml.slice(heroStart, heroEnd);

  const applyStart = indexHtml.indexOf('function applyLang() {');
  const applyEnd = indexHtml.indexOf('\n// 换语言：', applyStart);
  const applySrc = indexHtml.slice(applyStart, applyEnd);

  const langBtn = makeElement({ lang: 'en', 'aria-label': 'Switch to English' });
  const heroText = makeElement({ lang: 'en' });
  const heroTitle = makeElement();
  const els = { lang: langBtn, 'hero-text': heroText, 'hero-title': heroTitle };

  const document = {
    documentElement: { lang: 'zh' },
    title: '',
    querySelector: (sel) => (sel === '.title h1' ? heroTitle : null),
    querySelectorAll: () => [],
    createElement: () => makeElement(),
  };

  const timers = [];
  const ctx = vm.createContext({
    document,
    $: (id) => els[id],
    lang: () => (document.documentElement.lang === 'en' ? 'en' : 'zh'),
    t: (k) => k,
    RM: false,
    EASE: 'ease',
    MARK: '',
    heroMark: null,
    liveMark: () => null,
    field() {},
    lines() {},
    usage() {},
    pickWay() {},
    USE: { cur: 0 },
    zoomSetup() {},
    table() {},
    setTimeout: (fn) => {
      timers.push(fn);
      return timers.length;
    },
  });

  vm.runInContext(heroSrc + '\n' + applySrc, ctx);

  // Chinese page: #lang switches to English, #hero-text starts on English headline
  ctx.applyLang();
  assert.equal(langBtn.textContent, 'EN');
  assert.equal(langBtn.getAttribute('lang'), 'en');
  assert.equal(langBtn.getAttribute('aria-label'), 'Switch to English');
  assert.equal(heroText.getAttribute('lang'), 'en');

  // Rotating to Chinese headline in zh mode removes lang from #hero-text (animated path)
  ctx.renderHero(1, true);
  assert.equal(heroText.getAttribute('lang'), null);

  // Rotating to second Chinese headline in zh mode keeps lang removed (non-animated path)
  ctx.renderHero(2, false);
  assert.equal(heroText.getAttribute('lang'), null);

  // Rotating back to English headline in zh mode restores lang="en" (animated path)
  ctx.renderHero(0, true);
  assert.equal(heroText.getAttribute('lang'), 'en');

  // Switching page to English updates #lang to zh and removes redundant lang on #hero-text
  document.documentElement.lang = 'en';
  ctx.applyLang();
  assert.equal(langBtn.textContent, '中');
  assert.equal(langBtn.getAttribute('lang'), 'zh');
  assert.equal(langBtn.getAttribute('aria-label'), '切换到中文');
  assert.equal(heroText.getAttribute('lang'), null);

  // Switching back to Chinese restores #lang to en and #hero-text to lang="en"
  document.documentElement.lang = 'zh';
  ctx.applyLang();
  assert.equal(langBtn.textContent, 'EN');
  assert.equal(langBtn.getAttribute('lang'), 'en');
  assert.equal(langBtn.getAttribute('aria-label'), 'Switch to English');
  assert.equal(heroText.getAttribute('lang'), 'en');
});
