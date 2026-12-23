import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeExporter, type Art } from '../src/export.ts';

const exporter = makeExporter({
  png: () => new Uint8Array(),
  rgba: () => ({ w: 1, h: 1, data: new Uint8Array(4) }),
  flat: (svg) => svg,
});

const baseSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="300"><rect width="100" height="300" fill="#111"/></svg>';

test('exported HTML scroll credits include keyboard Play/Pause button, focusin pause, and localized labels', () => {
  const cssArt: Art = {
    w: 100, h: 300, svg: baseSvg, hits: [], bg: '#111111', title: 'Credits',
    motion: { kind: 'scroll', viewW: 100, viewH: 150, secs: 10, keys: [{ offset: 0, y: 0 }, { offset: 1, y: 150 }] },
  };
  const matArt: Art = {
    ...cssArt,
    motion: { ...cssArt.motion!, material: { style: 'cutout', layers: [] } },
  };

  const zhHtml = exporter.html([cssArt, matArt], { title: 'Credits', lang: 'zh' });
  assert.equal((zhHtml.match(/class="toggle"/g) || []).length, 2);
  assert.match(zhHtml, /aria-label="暂停动画"/);
  assert.match(zhHtml, /aria-pressed="false"/);
  assert.match(zhHtml, /\.screen:hover \.ct-art,\.screen\.paused \.ct-art,\.screen\.focus-paused \.ct-art\{animation-play-state:paused\}/);
  assert.match(zhHtml, /addEventListener\('focusin'/);
  assert.match(zhHtml, /addEventListener\('focusout'/);
  assert.match(zhHtml, /onMediaChange=/);

  const enHtml = exporter.html([cssArt], { title: 'Credits', lang: 'en' });
  assert.match(enHtml, /aria-label="Pause animation"/);
  assert.match(enHtml, /"play":"Play animation"/);
});
