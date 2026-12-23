import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lumOf, makeExporter, type Art, type Raster } from '../src/export.ts';

type RGBA = [number, number, number, number];

function parseColor(value: string): RGBA {
  const s = value.trim();
  const hex3 = /^#([0-9a-f]{3})$/i.exec(s);
  if (hex3) {
    const [r, g, b] = hex3[1].split('').map((c) => parseInt(c + c, 16));
    return [r, g, b, 1];
  }
  const hex6 = /^#([0-9a-f]{6})$/i.exec(s);
  if (hex6) {
    const h = hex6[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
  }
  const rgba = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(s);
  if (rgba) {
    return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), rgba[4] === undefined ? 1 : Number(rgba[4])];
  }
  throw new Error(`Unsupported color: ${value}`);
}

function composite(fg: RGBA, bg: RGBA): RGBA {
  const a = fg[3];
  return [
    fg[0] * a + bg[0] * (1 - a),
    fg[1] * a + bg[1] * (1 - a),
    fg[2] * a + bg[2] * (1 - a),
    1,
  ];
}

function relLum([r, g, b]: RGBA): number {
  const linear = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrastRatio(c1: RGBA, c2: RGBA): number {
  const l1 = relLum(c1);
  const l2 = relLum(c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test('lumOf() expands 3-digit hex and computes WCAG 2.2 linearized relative luminance', () => {
  assert.equal(lumOf('#000'), 0);
  assert.equal(lumOf('#000000'), 0);
  assert.equal(lumOf('#fff'), 1);
  assert.equal(lumOf('#FFFFFF'), 1);
  assert.ok(Math.abs(lumOf('#111') - lumOf('#111111')) < 1e-12);
  assert.ok(Math.abs(lumOf('#111') - 0.005605391625060351) < 1e-6);
  // sRGB linearization maps #808080 to ~0.21586, not linear ~0.502
  assert.ok(Math.abs(lumOf('#808080') - 0.21586050011389923) < 1e-6);
  assert.ok(lumOf('#767676') > 0.179);
  assert.ok(lumOf('#757575') < 0.179);
  assert.equal(lumOf('not-a-color'), 0);
});

test('exported HTML .replay and footer meet WCAG 2.2 AA (>= 4.5:1) on light, dark, and mid-gray backgrounds', () => {
  const raster: Raster = {
    png() { throw new Error('unexpected PNG'); },
    rgba() { throw new Error('unexpected RGBA'); },
    flat(svg) { return svg; },
  };
  const exporter = makeExporter(raster);
  const art: Art = {
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"/>',
    w: 200,
    h: 100,
    title: 'Contrast Check',
    bg: '#FFF',
    hits: [],
  };

  for (const bg of ['#FFF', '#FFFFFF', '#111', '#111111', '#808080', '#767676', '#757575', '#F3F1EC', '#0A0A0A']) {
    const html = exporter.html([art], { title: 'Test', bg });
    const bgColor = parseColor(bg);

    const replayMatch = /\.replay\{[^}]*background:([^;]+);color:([^;]+)/.exec(html);
    assert.ok(replayMatch, `expected .replay styles for bg=${bg}`);
    const replayBg = composite(parseColor(replayMatch[1]), bgColor);
    const replayFg = parseColor(replayMatch[2]);
    const replayRatio = contrastRatio(replayFg, replayBg);
    assert.ok(
      replayRatio >= 4.5,
      `.replay contrast on ${bg} was ${replayRatio.toFixed(2)}:1 (expected >= 4.5:1)`,
    );

    const footerMatch = /footer\{[^}]*color:([^;]+)/.exec(html);
    assert.ok(footerMatch, `expected footer styles for bg=${bg}`);
    const footerFg = parseColor(footerMatch[1]);
    const footerRatio = contrastRatio(footerFg, bgColor);
    assert.ok(
      footerRatio >= 4.5,
      `footer contrast on ${bg} was ${footerRatio.toFixed(2)}:1 (expected >= 4.5:1)`,
    );
  }

  // Spot-check exact recalibrated tokens for canonical light (#FFF) and dark (#111) exports
  const lightHtml = exporter.html([art], { title: 'Light', bg: '#FFF' });
  assert.match(lightHtml, /\.replay\{[^}]*background:rgba\(17,17,17,\.82\);color:#FFFFFF/);
  assert.match(lightHtml, /footer\{[^}]*color:#595959/);

  const darkHtml = exporter.html([art], { title: 'Dark', bg: '#111' });
  assert.match(darkHtml, /\.replay\{[^}]*background:rgba\(244,244,242,\.88\);color:#111111/);
  assert.match(darkHtml, /footer\{[^}]*color:#A8A8A8/);
});
