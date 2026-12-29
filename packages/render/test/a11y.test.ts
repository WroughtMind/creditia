import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  A11Y_LABELS,
  SR_ONLY_CSS,
  a11yLabels,
  createStatusRegion,
  resolveA11yLang,
} from '../src/a11y.ts';
import { INTERACT_CSS } from '../src/interact.ts';
import { makeExporter, type Art } from '../src/export.ts';

const ex = makeExporter({
  png: () => new Uint8Array(),
  rgba: () => ({ w: 1, h: 1, data: new Uint8Array(4) }),
  flat: (s) => s,
});

const staticArt: Art = {
  w: 600,
  h: 400,
  svg: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#111"/></svg>',
  hits: [],
  bg: '#111111',
  title: 'Catnap Credits',
};

const cssScrollArt: Art = {
  ...staticArt,
  h: 1200,
  motion: {
    kind: 'scroll',
    viewW: 600,
    viewH: 400,
    secs: 8,
    keys: [
      { offset: 0, y: 0 },
      { offset: 1, y: 800 },
    ],
  },
};

const materialScrollArt: Art = {
  ...cssScrollArt,
  motion: {
    ...cssScrollArt.motion!,
    material: { style: 'cutout', layers: [] },
  },
};

test('a11y.ts exports localized labels, .sr-only CSS, and createStatusRegion()', () => {
  assert.equal(resolveA11yLang(undefined), 'zh');
  assert.equal(resolveA11yLang('zh'), 'zh');
  assert.equal(resolveA11yLang('zh-CN'), 'zh');
  assert.equal(resolveA11yLang('en'), 'en');
  assert.equal(resolveA11yLang('en-US'), 'en');
  assert.deepEqual(a11yLabels('zh'), A11Y_LABELS.zh);
  assert.deepEqual(a11yLabels('en'), A11Y_LABELS.en);
  assert.match(SR_ONLY_CSS, /\.sr-only\{[^}]*position:absolute/);

  const attrs = new Map<string, string>();
  const mockEl: any = {
    tagName: '',
    className: '',
    setAttribute(name: string, value: string) {
      attrs.set(name, value);
    },
    getAttribute(name: string) {
      return attrs.get(name) ?? null;
    },
  };
  const mockDoc = {
    createElement(tag: string) {
      mockEl.tagName = tag.toUpperCase();
      return mockEl;
    },
  };
  const region = createStatusRegion(mockDoc as any);
  assert.equal(region.tagName, 'SPAN');
  assert.equal(region.className, 'ct-status');
  assert.equal(region.getAttribute('role'), 'status');
  assert.equal(region.getAttribute('aria-live'), 'polite');
  assert.equal(region.getAttribute('aria-atomic'), 'true');
});

test('single-artwork and wall HTML exports wrap content in <main> with <h1 class="sr-only">', () => {
  const single = ex.html([staticArt], { title: 'My <Project> & Credits' });
  assert.match(single, /<body>\s*<main><h1 class="sr-only">My &lt;Project&gt; &amp; Credits<\/h1>/);
  assert.match(single, /<\/main>\s*<footer>/);
  assert.ok(single.includes(SR_ONLY_CSS));
  assert.ok(single.includes('body:not(.wall) main{'));

  const wall = ex.html([staticArt, staticArt], { title: 'Gallery Wall' });
  assert.match(wall, /<body class="wall">\s*<main><h1 class="sr-only">Gallery Wall<\/h1>/);
  assert.match(wall, /<\/main>\s*<footer>/);
});

test('scroll HTML exports make <figure class="screen"> keyboard-focusable and localize .replay button', () => {
  for (const sample of [cssScrollArt, materialScrollArt]) {
    const zhHtml = ex.html([sample], { title: '片尾字幕' });
    assert.match(zhHtml, /<html lang="zh">/);
    assert.match(
      zhHtml,
      new RegExp(`<figure class="screen[^"]*" tabindex="0" role="region" aria-label="${A11Y_LABELS.zh.creditsRegion}"`),
    );
    assert.match(
      zhHtml,
      new RegExp(`<button type="button" class="replay" aria-label="${A11Y_LABELS.zh.replay}">↻</button>`),
    );
    assert.ok(!zhHtml.includes('aria-label="replay"'));
    assert.match(zhHtml, /\.screen:focus-visible\{outline:2px solid /);

    const enHtml = ex.html([sample], { title: 'Credits', lang: 'en' });
    assert.match(enHtml, /<html lang="en">/);
    assert.match(
      enHtml,
      new RegExp(`<figure class="screen[^"]*" tabindex="0" role="region" aria-label="${A11Y_LABELS.en.creditsRegion}"`),
    );
    assert.match(
      enHtml,
      new RegExp(`<button type="button" class="replay" aria-label="${A11Y_LABELS.en.replay}">↻</button>`),
    );
  }
});

test('INTERACT_CSS includes forced-colors fallback rules for active/kin hotspots and tooltips', () => {
  assert.match(INTERACT_CSS, /@media\s*\(forced-colors:\s*active\)/);
  assert.match(INTERACT_CSS, /\.ct-hit\.on\{outline:2px solid Highlight\}/);
  assert.match(INTERACT_CSS, /\.ct-hit\.kin\{outline:1px dashed CanvasText\}/);
  assert.match(INTERACT_CSS, /\.ct-tip\{border:1px solid CanvasText\}/);
});

test('CreditiaCard source uses centralized a11y primitives without aria-pressed or host role mutation', () => {
  const cardSource = readFileSync(new URL('../../embed/src/creditia-card.ts', import.meta.url), 'utf8');
  assert.ok(cardSource.includes("from '../../render/src/a11y.ts'"));
  assert.ok(cardSource.includes('createStatusRegion('));
  assert.ok(cardSource.includes('a11yLabels('));
  assert.ok(!cardSource.includes('aria-pressed'), 'dynamic Play/Pause button must not set aria-pressed');
  assert.ok(!cardSource.includes("setAttribute('role', 'status')"), 'must not mutate host role on error');
  assert.ok(!cardSource.includes('this.replaceChildren()'), 'must not detach persistent status region');
});
