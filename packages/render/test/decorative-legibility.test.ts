import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { art, buildModel, STYLES } from '../src/index.ts';
import { SIZES, sized } from '../src/export.ts';
import { canvas } from '../src/pieces/common.ts';
import { defineStyle } from '../src/style.ts';
import { Scene } from '../src/svg.ts';

const raw = JSON.parse(readFileSync(new URL('../fixtures/catnap.json', import.meta.url), 'utf8'));
const model = buildModel(raw, { lang: 'en' });
const styleOf = (id: string) => {
  const st = STYLES.find((s) => s.id === id);
  assert.ok(st, `missing style ${id}`);
  return st;
};

const DECORATIVE_IDS = ['grimoire', 'woodblock', 'ukiyoe'] as const;
const BLACKLETTER = /Pirata One|UnifrakturMaguntia/i;

function scaleOf(svg: string): number {
  const match = /transform="translate\([^)]+\) scale\(([\d.]+)\)"/.exec(svg);
  assert.ok(match, 'sized() SVG should contain scale(...) transform');
  return Number(match[1]);
}

function stainOpacities(svg: string): number[] {
  const results: number[] = [];
  for (const match of svg.matchAll(/<rect\b[^>]*filter="url\(#[^"]*(?:gm-stain|stain)[^"]*\)"[^>]*>/g)) {
    const op = /\bopacity="([\d.]+)"/.exec(match[0]);
    results.push(op ? Number(op[1]) : 1);
  }
  return results;
}

test('grimoire, woodblock, and ukiyoe share cards keep 1200x630 dimensions and social export scale', () => {
  const og = SIZES.find((s) => s.id === 'og')!;
  const square = SIZES.find((s) => s.id === 'square')!;
  for (const id of DECORATIVE_IDS) {
    const a = art('share', model, styleOf(id))!;
    assert.equal(a.w, 1200, `${id} share width`);
    assert.equal(a.h, 630, `${id} share height`);
    const ogScale = scaleOf(sized(a, og.w, og.h).svg);
    const sqScale = scaleOf(sized(a, square.w, square.h).svg);
    assert.ok(ogScale >= 0.85, `${id} og scale ${ogScale} < 0.85`);
    assert.ok(sqScale >= 0.78, `${id} square scale ${sqScale} < 0.78`);
  }
});

test('decorative styles do not apply #rough-* filters to text or chart bar rects', () => {
  for (const id of DECORATIVE_IDS) {
    const st = styleOf(id);
    for (const piece of ['share', 'tier'] as const) {
      const a = art(piece, model, st, { variant: piece === 'tier' ? 'rows' : undefined })!;
      for (const match of a.svg.matchAll(/<text\b[^>]*>/g)) {
        assert.doesNotMatch(match[0], /filter="url\(#[^"]*rough-[^"]*\)"/, `${id}/${piece} text has roughen filter: ${match[0]}`);
      }
      // Verify bar() never emits #rough-* on its rects.
      const probe = new Scene(400, 100);
      st.bar(probe, 10, 10, 180, 24, st.series[0], 0);
      const barSvg = probe.toString();
      assert.doesNotMatch(barSvg, /filter="url\(#[^"]*rough-[^"]*\)"/, `${id} bar() has roughen filter`);
      for (const match of a.svg.matchAll(/<rect\b[^>]*filter="url\(#[^"]*rough-[^"]*\)"[^>]*>/g)) {
        // Only decorative frame/plate rects (stroke-only, fill="none") may use roughen.
        assert.match(match[0], /fill="none"/, `${id}/${piece} filled rect has roughen filter: ${match[0]}`);
      }
    }
  }
});

test('grimoire and woodblock stain overlays stay at or below 0.15 opacity', () => {
  for (const id of ['grimoire', 'woodblock'] as const) {
    const a = art('share', model, styleOf(id))!;
    const ops = stainOpacities(a.svg);
    assert.ok(ops.length > 0, `${id} should retain its stain overlay`);
    for (const op of ops) {
      assert.ok(op <= 0.15, `${id} stain opacity ${op} exceeds 0.15`);
    }
  }
});

test('grimoire data labels and share legend names avoid blackletter while display titles keep Pirata One', () => {
  const grimoire = styleOf('grimoire');
  for (const key of ['body', 'num', 'label', 'mono'] as const) {
    assert.doesNotMatch(grimoire.f[key].family, BLACKLETTER, `grimoire.f.${key} uses blackletter`);
    assert.match(grimoire.f[key].family, /Cormorant Garamond/, `grimoire.f.${key} should use Cormorant Garamond`);
  }
  assert.match(grimoire.f.display.family, /Pirata One/, 'grimoire.f.display should retain Pirata One');

  const a = art('share', model, grimoire)!;
  const textNodes = [...a.svg.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)].map((m) => ({
    attrs: m[1],
    text: m[2].replace(/<[^>]*>/g, '').trim(),
  }));
  const titleNode = textNodes.find((n) => n.text === model.project);
  assert.ok(titleNode, 'share card should render project title');
  assert.match(titleNode.attrs, /Pirata One/, 'grimoire project title should keep Pirata One');

  const agentNames = new Set(model.rows.filter((row) => row.kind === 'agent').map((row) => row.name));
  const legendNodes = textNodes.filter((n) => agentNames.has(n.text));
  assert.ok(legendNodes.length >= 3, `expected at least 3 rendered legend names, got ${legendNodes.length}`);
  for (const legendNode of legendNodes) {
    assert.doesNotMatch(legendNode.attrs, BLACKLETTER, `legend name ${legendNode.text} must not use blackletter`);
  }
  const creditsLabel = textNodes.find((n) => n.text === 'CREDITS');
  assert.ok(creditsLabel, 'share card should include CREDITS label');
  assert.doesNotMatch(creditsLabel.attrs, BLACKLETTER, 'CREDITS label must not use blackletter');
});

test('fixed canvas caps reserves at 16% of height, preserves smaller reserves, and keeps flowing canvases unchanged', () => {
  const smallReserve = defineStyle({
    id: 'test-small-reserve', name: 'Small', en: 'Small', note: '', noteEn: '', dark: false,
    c: { bg: '#fff', paper: '#fff', ink: '#111', soft: '#555', faint: '#999', line: '#ddd', accent: '#000', accent2: '#000' },
    series: ['#111'],
    f: {
      display: { family: 'Inter' }, body: { family: 'Inter' }, num: { family: 'Inter' },
      label: { family: 'Inter' }, mono: { family: 'Inter' },
    },
    reserve: { top: 30, bottom: 40 },
    dot: () => '',
  });
  const smallFixed = canvas(model, smallReserve, 1200, 550, 40, true);
  assert.equal(smallFixed.H, 630);
  assert.equal(smallFixed.c.y, 40 + 30);
  assert.equal(smallFixed.c.h, 550 - 70);

  for (const id of ['ukiyoe', 'ink', 'meadow'] as const) {
    const st = styleOf(id);
    const fixed = canvas(model, st, 1200, 550, 40, true);
    assert.equal(fixed.H, 630, `${id} fixed height`);
    const topReserve = fixed.c.y - 40;
    const bottomReserve = fixed.H - 40 - (fixed.c.y + fixed.c.h);
    assert.ok(topReserve + bottomReserve <= fixed.H * 0.16 + 0.01, `${id} total reserve exceeds 16%`);

    const flowing = canvas(model, st, 1200, 550, 40, false);
    assert.equal(flowing.H, 550 + 80 + st.reserve.top + st.reserve.bottom, `${id} flowing height should keep full reserves`);
  }

  // grimoire compact plate inset reduces from 34 (+8=42) to 18 (+8=26) when b.h <= 600.
  const grimoire = styleOf('grimoire');
  const compactBox = grimoire.plate(new Scene(1200, 630), { x: 40, y: 40, w: 1120, h: 550 });
  assert.equal(compactBox.x, 40 + 26);
  assert.equal(compactBox.h, 550 - 52);
  const tallBox = grimoire.plate(new Scene(1200, 900), { x: 40, y: 40, w: 1120, h: 820 });
  assert.equal(tallBox.x, 40 + 42);
  assert.equal(tallBox.h, 820 - 84);
});
