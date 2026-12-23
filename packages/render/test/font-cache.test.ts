import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { art, buildModel, fontFiles, raster, STYLES } from '../src/index.ts';
import { embeddedFonts } from '../src/embed-fonts.ts';
import { FONT_BUFFER_CACHE_LIMIT, fontBuffer, fontBufferCacheStats } from '../src/font-files.ts';
import { matchingFace } from '../src/fonts.ts';

test('repeated raster.flat(), raster.rgba(), raster.png(), and embeddedFonts() reuse cached font buffers', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="80"><defs><linearGradient id="g"><stop stop-color="#ffd166"/><stop offset="1" stop-color="#ef476f"/></linearGradient></defs><text x="16" y="54" font-family="Inter" font-size="36" fill="url(#g)">Creditia</text></svg>';

  // Warm up cache on first pass.
  const firstFlat = raster.flat(svg);
  const firstRgba = raster.rgba(svg, 320);
  const firstPng = raster.png(svg, 320);
  const afterWarm = fontBufferCacheStats();
  assert.ok(afterWarm.entries > 0, 'font buffer cache should hold loaded faces');
  assert.ok(afterWarm.bytes <= FONT_BUFFER_CACHE_LIMIT, 'font buffer cache must stay within 24 MiB limit');

  const inter400 = matchingFace('Inter', 400, false)!;
  const bufBefore = fontBuffer(inter400);

  // Repeat flat, rgba, and png calls; no additional disk reads should occur.
  for (let i = 0; i < 4; i++) {
    assert.equal(raster.flat(svg), firstFlat);
    assert.deepEqual(raster.rgba(svg, 320), firstRgba);
    assert.deepEqual(raster.png(svg, 320), firstPng);
  }
  const afterRasterRepeat = fontBufferCacheStats();
  assert.equal(afterRasterRepeat.reads, afterWarm.reads, 'repeated raster calls should not re-read cached font files from disk');

  // embeddedFonts shares the same bounded cache; repeating it adds zero disk reads.
  const embedded = embeddedFonts(svg);
  assert.ok(embedded.includes('@font-face'));
  const afterEmbedWarm = fontBufferCacheStats();
  assert.equal(embeddedFonts(svg), embedded);
  const afterEmbedRepeat = fontBufferCacheStats();
  assert.equal(afterEmbedRepeat.reads, afterEmbedWarm.reads, 'repeated embeddedFonts calls should reuse cached font buffers');

  const bufAfter = fontBuffer(inter400);
  assert.equal(bufAfter, bufBefore, 'cached Buffer instance should be reused');
  assert.ok(afterEmbedRepeat.bytes <= FONT_BUFFER_CACHE_LIMIT);
});

test('pruned font selection and optimized flattenSvg preserve exact RGBA pixels on real gradient artworks', () => {
  const data = JSON.parse(readFileSync(new URL('../fixtures/catnap.json', import.meta.url), 'utf8'));
  const allFonts = fontFiles();
  for (const lang of ['en', 'zh'] as const) {
    const model = buildModel(data, { lang });
    for (const styleId of ['baroque', 'capsule']) {
      const style = STYLES.find(s => s.id === styleId)!;
      const piece = art('tier', model, style)!;
      const expected = new Resvg(piece.svg, {
        font: { fontFiles: allFonts, loadSystemFonts: false, defaultFontFamily: 'Noto Sans SC' },
        fitTo: { mode: 'width', value: 480 },
        shapeRendering: 2, textRendering: 1, imageRendering: 0,
      }).render().asPng();
      assert.deepEqual(Buffer.from(raster.png(piece.svg, 480)), expected, `${styleId}/${lang} png parity`);
      const flat = raster.flat(piece.svg);
      assert.doesNotMatch(flat, /url\(#\)|\bid=""|<text\b/, `${styleId}/${lang} flat has no anonymous gradients or text`);
    }
  }
});
