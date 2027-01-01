const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function parseColor(value) {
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

function composite(fg, bg) {
  const a = fg[3];
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
}

function relLum([r, g, b]) {
  const linear = (v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrastRatio(c1, c2) {
  const l1 = relLum(c1);
  const l2 = relLum(c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function assertContrast(label, fg, bg, min) {
  const fgRgba = Array.isArray(fg) ? fg : parseColor(fg);
  const bgRgba = Array.isArray(bg) ? bg : parseColor(bg);
  const resolvedFg = fgRgba[3] < 1 ? composite(fgRgba, bgRgba) : fgRgba;
  const ratio = contrastRatio(resolvedFg, bgRgba);
  assert.ok(ratio >= min, `${label}: ${ratio.toFixed(2)}:1 < ${min}:1`);
}

function extractVar(block, name) {
  const re = new RegExp(`${name}\\s*:\\s*([^;]+);`);
  const m = re.exec(block);
  assert.ok(m, `missing CSS variable ${name}`);
  return m[1].trim();
}

test('web app styles (site/app/src/style.css) meet WCAG 2.2 AA in light and dark themes', () => {
  const css = read('site/app/src/style.css');
  const lightRoot = /:root\s*\{([^}]+)\}/.exec(css)?.[1];
  const darkRoot = /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root\s*\{([^}]+)\}/.exec(css)?.[1];
  assert.ok(lightRoot && darkRoot, 'expected light and dark :root blocks');

  const bgL = parseColor(extractVar(lightRoot, '--bg'));
  const glassL = composite(parseColor(extractVar(lightRoot, '--glass')), bgL);
  const faintL = extractVar(lightRoot, '--faint');
  const edgeL = extractVar(lightRoot, '--edge');

  const bgD = parseColor(extractVar(darkRoot, '--bg'));
  const glass2D = composite(parseColor(extractVar(darkRoot, '--glass2')), bgD);
  const faintD = extractVar(darkRoot, '--faint');
  const edgeD = extractVar(darkRoot, '--edge');

  assertContrast('app light --faint on --bg', faintL, bgL, 4.5);
  assertContrast('app light --faint on --glass', faintL, glassL, 4.5);
  assertContrast('app dark --faint on --bg', faintD, bgD, 4.5);
  assertContrast('app dark --faint on --glass2', faintD, glass2D, 4.5);
  assertContrast('app light --edge on --bg', edgeL, bgL, 3.0);
  assertContrast('app light --edge on --glass', edgeL, glassL, 3.0);
  assertContrast('app dark --edge on --glass2', edgeD, glass2D, 3.0);

  const swLight = /\.sw button,\s*#sheet \.switch\s*\{[^}]*background:\s*([^;]+);/.exec(css)?.[1];
  const swDark =
    /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*\.sw button,\s*#sheet \.switch\s*\{\s*background:\s*([^;]+);/.exec(
      css,
    )?.[1];
  assert.ok(swLight && swDark, 'expected light and dark off-state switch backgrounds');
  assertContrast('app light off switch vs --bg', swLight, bgL, 3.0);
  assertContrast('app light off switch vs #FFF thumb', swLight, '#FFFFFF', 3.0);
  assertContrast('app dark off switch vs --bg', swDark, bgD, 3.0);
  assertContrast('app dark off switch vs #FFF thumb', swDark, '#FFFFFF', 3.0);

  const goneLight = /\.menu \.item\.gone b,\s*\.menu \.item\.gone > span\s*\{\s*color:\s*([^;]+);/.exec(css)?.[1];
  const goneDark =
    /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*\.menu \.item\.gone b,\s*\.menu \.item\.gone > span\s*\{\s*color:\s*([^;]+);/.exec(
      css,
    )?.[1];
  assert.ok(goneLight && goneDark, 'expected explicit solid colors for .menu .item.gone');
  assertContrast('app light .item.gone on --bg', goneLight, bgL, 4.5);
  assertContrast('app dark .item.gone on --bg', goneDark, bgD, 4.5);
  assertContrast('app dark .item.gone on --glass2', goneDark, glass2D, 4.5);
});

test('landing page (site/index.html) tokens and AGC accents meet WCAG 2.2 AA', () => {
  const html = read('site/index.html');
  const lightRoot = /:root\s*\{([^}]+)\}/.exec(html)?.[1];
  const darkMediaRoot =
    /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{([^}]+)\}/.exec(
      html,
    )?.[1];
  const darkAttrRoot = /:root\[data-theme="dark"\]\s*\{([^}]+)\}/.exec(html)?.[1];
  assert.ok(lightRoot && darkMediaRoot && darkAttrRoot, 'expected light and dark landing :root blocks');

  const bgL = parseColor(extractVar(lightRoot, '--bg'));
  const heroL = parseColor(extractVar(lightRoot, '--hero'));
  const termL = parseColor(extractVar(lightRoot, '--term'));
  assertContrast('site light --faint on --bg', extractVar(lightRoot, '--faint'), bgL, 4.5);

  for (const [label, block] of [
    ['media dark', darkMediaRoot],
    ['attr dark', darkAttrRoot],
  ]) {
    const cardD = parseColor(extractVar(block, '--card'));
    assertContrast(`site ${label} --faint on --card`, extractVar(block, '--faint'), cardD, 4.5);
  }

  const termD = /\.term \.d\s*\{\s*color:\s*([^;]+);/.exec(html)?.[1];
  assert.ok(termD, 'expected .term .d rule');
  assertContrast('site .term .d on --term', termD, termL, 4.5);

  const lbBg = /#lb\s*\{[^}]*background:\s*([^;]+);/.exec(html)?.[1];
  const lbNum = /#lb \.bar \.n\s*\{[^}]*color:\s*([^;]+);/.exec(html)?.[1];
  assert.ok(lbBg && lbNum, 'expected #lb and #lb .bar .n rules');
  assertContrast('site #lb .bar .n on light backdrop', lbNum, composite(parseColor(lbBg), bgL), 4.5);
  assertContrast('site #lb .bar .n on dark backdrop', lbNum, composite(parseColor(lbBg), parseColor('#0C0C0B')), 4.5);

  const agcDarkSrc = /const AGC\s*=\s*\{([^}]+)\}/.exec(html)?.[1];
  const agcLightSrc = /const AGC_LIGHT\s*=\s*\{([^}]+)\}/.exec(html)?.[1];
  assert.ok(agcDarkSrc && agcLightSrc, 'expected AGC and AGC_LIGHT maps');

  const darkColors = [...agcDarkSrc.matchAll(/#[0-9a-f]{6}/gi)].map((m) => m[0]);
  const lightColors = [...agcLightSrc.matchAll(/#[0-9a-f]{6}/gi)].map((m) => m[0]);
  assert.equal(darkColors.length, 5);
  assert.equal(lightColors.length, 5);

  const heroD = parseColor(extractVar(darkAttrRoot, '--hero'));
  for (const hex of lightColors) {
    assertContrast(`site light AGC ${hex} on --hero`, hex, heroL, 4.5);
  }
  for (const hex of darkColors) {
    assertContrast(`site dark AGC ${hex} on dark --hero`, hex, heroD, 4.5);
    assertContrast(`site dark AGC ${hex} on --term`, hex, termL, 4.5);
  }
});

test('Replay styles (site/app/src/vibe/style.css) meet WCAG 2.2 SC 1.4.11 (>= 3.0:1)', () => {
  const css = read('site/app/src/vibe/style.css');
  const borderColor = /\.language,\.bar-button[^}]*border:1px solid\s*(#[0-9a-f]{3,6})/i.exec(css)?.[1];
  assert.ok(borderColor, 'expected Replay control border color');
  assertContrast('Replay control border vs #FFF', borderColor, '#FFFFFF', 3.0);

  const clockGrad = /\.clock-strip i\{[^}]*background:linear-gradient\(([^)]+)\)/.exec(css)?.[1];
  assert.ok(clockGrad, 'expected .clock-strip i gradient');
  const stops = [...clockGrad.matchAll(/#[0-9a-f]{3,6}/gi)].map((m) => m[0]);
  assert.ok(stops.length >= 2, 'expected at least 2 gradient stops in .clock-strip i');
  for (const stop of stops) {
    assertContrast(`Replay .clock-strip i stop ${stop} vs #FFF`, stop, '#FFFFFF', 3.0);
  }
});

test('Card Pack styles (site/app/src/pack/studio.css) meet WCAG 2.2 AA', () => {
  const css = read('site/app/src/pack/studio.css');
  const chromeGrad = /--chrome:linear-gradient\(([^)]+)\)/.exec(css)?.[1];
  assert.ok(chromeGrad, 'expected --chrome gradient');
  const stops = [...chromeGrad.matchAll(/#[0-9a-f]{6}/gi)].map((m) => m[0]);
  assert.ok(stops.length >= 9, 'expected --chrome gradient stops');

  const brandColor = /\.pack-brand\{[^}]*color:(#[0-9a-f]{3,6})/i.exec(css)?.[1];
  const bandColor = /\.pack-band\{[^}]*color:(#[0-9a-f]{3,6})/i.exec(css)?.[1];
  const countColor = /\.pack-count\{[^}]*color:(#[0-9a-f]{3,6})/i.exec(css)?.[1];
  assert.ok(brandColor && bandColor && countColor, 'expected foil text colors');

  for (const [name, fg] of [
    ['.pack-brand', brandColor],
    ['.pack-band', bandColor],
    ['.pack-count', countColor],
  ]) {
    for (const stop of stops) {
      assertContrast(`Card Pack ${name} (${fg}) on --chrome stop ${stop}`, fg, stop, 4.5);
    }
  }

  const dieBorder = /\.die\{[^}]*border-color:(#[0-9a-f]{3,6})/i.exec(css)?.[1];
  assert.ok(dieBorder, 'expected .die border-color');
  assertContrast('Card Pack .die border vs #1C1925', dieBorder, '#1C1925', 3.0);
});
