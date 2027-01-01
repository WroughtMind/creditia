import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FONTS, referencedFonts, nativeFonts, portableFontFamilies, familiesIn } from '../src/fonts.ts';
import { CLASSIC_FONTS, deriveClassicFonts, fontsFor } from '../src/classic/fonts.ts';

test('font selection includes actual fallback faces and inherited tspan weights without loading unrelated families', () => {
  const svg =
    '<svg><g font-family="Inter, Noto Sans SC" font-weight="700"><text>字<tspan font-family="Noto Serif SC" font-weight="500">中</tspan></text></g><text font-family="Courier Prime" font-style="italic">words</text></svg>';
  assert.deepEqual(
    referencedFonts(svg).map((f) => [f.family, f.weight, !!f.italic]),
    [
      ['Inter', 700, false],
      ['Noto Sans SC', 700, false],
      ['Noto Serif SC', 500, false],
      ['Courier Prime', 400, true],
    ],
  );
  assert.deepEqual(referencedFonts('<svg><path d="M0 0"/></svg>'), []);
});

test('legacy badges and unspecified font families use the bundled native fallback', () => {
  const svg = '<svg><text font-family="Georgia, serif" font-weight="700">name</text><text>字</text></svg>';
  const portable = portableFontFamilies(svg);
  assert.ok(portable.includes('font-family="Noto Sans SC"'));
  assert.deepEqual(
    referencedFonts(svg).map((f) => [f.family, f.weight]),
    [
      ['Noto Sans SC', 700],
      ['Noto Sans SC', 400],
    ],
  );
  assert.deepEqual(referencedFonts(portable), referencedFonts(svg));
  const pinned = '<svg><text font-family="Inter, Noto Sans SC">name</text></svg>';
  assert.equal(portableFontFamilies(pinned), pinned);
  assert.deepEqual(
    referencedFonts('<svg><text font-family="noto sans sc" font-weight="600">name</text></svg>').map((f) => f.weight),
    [700],
  );
});

test('SVG entity-quoted families resolve the same bundled faces as CSS stacks', () => {
  assert.deepEqual(familiesIn('&quot;Press Start 2P&quot;, &#39;Noto Sans SC&#39;'), [
    'Press Start 2P',
    'Noto Sans SC',
  ]);
  assert.deepEqual(
    referencedFonts(
      '<svg><text font-family="&quot;Press Start 2P&quot;, &apos;Noto Sans SC&apos;">字</text></svg>',
    ).map((f) => f.family),
    ['Press Start 2P', 'Noto Sans SC'],
  );
});

test('nativeFonts skips Noto Sans SC 400Regular for Latin-only text and includes it when CJK fallback is needed', () => {
  const latinOnly = '<svg><text font-family="Inter" font-weight="700">Creditia — 734 commits · ❯</text></svg>';
  assert.equal(
    nativeFonts(latinOnly).some((f) => f.family === 'Noto Sans SC' && f.weight === 400),
    false,
  );

  const cjkFallback = '<svg><text font-family="Inter">Creditia 中文</text></svg>';
  assert.equal(
    nativeFonts(cjkFallback).some((f) => f.family === 'Noto Sans SC' && f.weight === 400),
    true,
  );

  const numericEntityCjk = '<svg><text font-family="Inter">Creditia &#x4e2d;</text></svg>';
  assert.equal(
    nativeFonts(numericEntityCjk).some((f) => f.family === 'Noto Sans SC' && f.weight === 400),
    true,
  );
});

test('CLASSIC_FONTS derives 35 faces across 22 families from FONTS in exact fallback order', () => {
  const expectedFaces: [string, number][] = [
    ['Inter', 400],
    ['Inter', 500],
    ['Inter', 600],
    ['Inter', 700],
    ['JetBrains Mono', 400],
    ['JetBrains Mono', 700],
    ['Instrument Serif', 400],
    ['Newsreader', 400],
    ['Newsreader', 500],
    ['Noto Sans SC', 400],
    ['Noto Sans SC', 500],
    ['Noto Sans SC', 700],
    ['Noto Serif SC', 400],
    ['Noto Serif SC', 500],
    ['Cinzel', 500],
    ['Cinzel', 700],
    ['Cinzel Decorative', 700],
    ['Playfair Display', 500],
    ['Playfair Display', 700],
    ['Playfair Display', 900],
    ['Libre Baskerville', 400],
    ['Libre Baskerville', 700],
    ['Oswald', 400],
    ['Oswald', 600],
    ['Poiret One', 400],
    ['Limelight', 400],
    ['UnifrakturMaguntia', 400],
    ['VT323', 400],
    ['Press Start 2P', 400],
    ['Monoton', 400],
    ['Archivo Black', 400],
    ['Anton', 400],
    ['ZCOOL XiaoWei', 400],
    ['ZCOOL QingKe HuangYou', 400],
    ['Ma Shan Zheng', 400],
  ];
  assert.equal(CLASSIC_FONTS.length, 35);
  assert.equal(new Set(CLASSIC_FONTS.map((f) => f.family)).size, 22);
  assert.deepEqual(
    CLASSIC_FONTS.map((f) => [f.family, f.weight]),
    expectedFaces,
  );

  assert.deepEqual(
    CLASSIC_FONTS.filter((f) => f.family === 'Noto Sans SC').map((f) => f.weight),
    [400, 500, 700],
  );
  assert.deepEqual(
    CLASSIC_FONTS.filter((f) => f.family === 'Noto Serif SC').map((f) => f.weight),
    [400, 500],
  );

  for (const face of CLASSIC_FONTS) {
    const source = FONTS.find((f) => f.family === face.family && f.weight === face.weight && !f.italic);
    assert.ok(source, `Expected ${face.family} ${face.weight} in FONTS`);
    assert.deepEqual(face, {
      family: source.family,
      weight: source.weight,
      pkg: source.pkg,
      dir: source.dir,
      cjk: source.cjk,
    });
  }
});

test('fontsFor selects baseline and theme families in CLASSIC_FONTS order', () => {
  const faces = fontsFor({
    sans: 'Inter, Noto Sans SC',
    display: 'Cinzel, Playfair Display',
    num: 'JetBrains Mono',
    labelFont: 'Oswald',
    deco: 'Ma Shan Zheng',
  });
  assert.deepEqual(
    faces.map((f) => [f.family, f.weight]),
    [
      ['Inter', 400],
      ['Inter', 500],
      ['Inter', 600],
      ['Inter', 700],
      ['JetBrains Mono', 400],
      ['JetBrains Mono', 700],
      ['Noto Sans SC', 400],
      ['Noto Sans SC', 500],
      ['Noto Sans SC', 700],
      ['Cinzel', 500],
      ['Cinzel', 700],
      ['Playfair Display', 500],
      ['Playfair Display', 700],
      ['Playfair Display', 900],
      ['Oswald', 400],
      ['Oswald', 600],
      ['Ma Shan Zheng', 400],
    ],
  );
});

test('deriveClassicFonts excludes italic faces and throws on missing family or weight', () => {
  const derived = deriveClassicFonts(FONTS, [['Courier Prime']]);
  assert.deepEqual(
    derived.map((f) => [f.family, f.weight]),
    [
      ['Courier Prime', 400],
      ['Courier Prime', 700],
    ],
  );
  assert.throws(() => deriveClassicFonts(FONTS, [['Nonexistent Family']]), /missing from FONTS: Nonexistent Family/);
  assert.throws(() => deriveClassicFonts(FONTS, [['Inter', [400, 900]]]), /missing from FONTS: Inter 900/);
});
