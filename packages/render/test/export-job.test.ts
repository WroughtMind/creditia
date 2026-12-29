import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { exportArtwork } from '../src/export-job.ts';
import type { Art, Raster } from '../src/export.ts';

test('PDF resolution follows the fitted viewport and A4 uses physical paper dimensions', async () => {
  const widths: number[] = [];
  const raster: Raster = {
    png() {
      throw new Error('unexpected PNG');
    },
    flat(svg) {
      return svg;
    },
    rgba(_svg, width) {
      widths.push(width!);
      return { w: 1, h: 1, data: Uint8Array.of(20, 40, 60, 255) };
    },
  };
  const art: Art = {
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="10000"/>',
    w: 1000,
    h: 10000,
    title: 'Long roll',
    bg: '#fff',
    hits: [],
  };
  const deflate = (bytes: Uint8Array) => new Uint8Array(deflateSync(bytes));
  await exportArtwork(art, { format: 'pdf', size: '320x240' }, raster, deflate);
  assert.equal(widths.at(-1), 960, 'a small fitted page retains full export resolution');
  const a4 = await exportArtwork(art, { format: 'pdf', size: 'a4' }, raster, deflate);
  assert.equal(widths.at(-1), 2480);
  assert.ok(new TextDecoder().decode(a4.bytes).includes('/MediaBox [0 0 595.28 841.89]'));
});

test('animated HTML export preserves $ replacement patterns literally without corrupting the document', async () => {
  const title = "demo-$`$&$$'$$marker";
  const expectedAriaLabel = 'aria-label="demo-$`$&amp;$$\'$$marker"';
  const makeFrame = (opacity: number): Art => ({
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" opacity="${opacity}"/></svg>`,
    w: 120,
    h: 80,
    title,
    bg: '#111111',
    hits: [],
  });
  const frames = [makeFrame(0.5), makeFrame(1)];
  const animation = {
    frames,
    times: [0, 1],
    timeline: { durationMs: 1000, holdMs: 500, fps: 20, loop: true },
  };
  const raster: Raster = {
    png() {
      throw new Error('unexpected PNG');
    },
    rgba() {
      throw new Error('unexpected RGBA');
    },
    flat(svg) {
      return svg;
    },
    embed(svg) {
      return svg.replace(
        '</svg>',
        () =>
          `<style>@font-face{font-family:"demo-$\`$&$$'$$font";src:url("data:font/woff2;base64,AA==")}</style><text>${title.replace(/&/g, '&amp;')}</text></svg>`,
      );
    },
  };

  for (const fontMode of ['outline', 'embed'] as const) {
    const exported = await exportArtwork(frames[1], { format: 'html', fontMode }, raster, undefined, animation);
    const html = new TextDecoder().decode(exported.bytes);

    const doctypes = html.match(/<!doctype html>/gi) ?? [];
    assert.equal(doctypes.length, 1, `expected exactly one <!doctype html> in ${fontMode} mode`);
    assert.ok(html.includes(expectedAriaLabel), `expected literal title in aria-label for ${fontMode} mode`);

    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    const playerScript = scripts.find((s) => s.includes('function htmlPlayer'));
    assert.ok(playerScript, `expected htmlPlayer script block in ${fontMode} mode`);
    assert.doesNotThrow(
      () => new Function(playerScript),
      `expected syntactically valid htmlPlayer script in ${fontMode} mode`,
    );

    assert.equal((html.match(/<\/head>/g) ?? []).length, 1, `expected single </head> in ${fontMode} mode`);
    assert.equal((html.match(/<\/body>/g) ?? []).length, 1, `expected single </body> in ${fontMode} mode`);

    if (fontMode === 'embed') {
      const head = html.slice(0, html.indexOf('</head>'));
      assert.ok(
        head.includes('@font-face{font-family:"demo-$`$&$$\'$$font"'),
        'expected embedded @font-face CSS before </head> with literal $ sequences',
      );
    }
  }
});
