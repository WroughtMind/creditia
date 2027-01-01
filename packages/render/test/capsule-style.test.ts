import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { art, buildModel, PIECES, raster, styleById } from '../src/index.ts';
import { createRenderSession, dispatchRender, MAX_REQUEST_BYTES, renderCatalog } from '../src/protocol.ts';
import { nativeBackend } from '../src/native-protocol.ts';
import { nativeFonts } from '../src/fonts.ts';
import { fontPath } from '../src/font-files.ts';
import { resvg } from '../src/resvg.ts';
import type { Art } from '../src/export.ts';
import stickers from '../src/styles/capsule-stickers.json' with { type: 'json' };

const archives = {
  credits: JSON.parse(readFileSync(new URL('../../../credits.json', import.meta.url), 'utf8')),
  catnap: JSON.parse(readFileSync(new URL('../fixtures/catnap.json', import.meta.url), 'utf8')),
};
const style = styleById('capsule')!;
const catalog = renderCatalog();
const pieces = Object.keys(PIECES);

// resvg's getBBox includes glyph outlines outside the viewport. The original ancestor
// transforms are retained; regular shapes, backgrounds and clipping are removed.
function assertTextFits(a: Art, label: string) {
  const artwork = a.svg.replace(/<defs\b[^>]*>[\s\S]*?<\/defs>/g, '');
  const text = artwork.match(/<text\b[^>]*>[\s\S]*?<\/text>|<\/?g\b[^>]*>/g)?.join('') ?? '';
  assert.match(text, /<text\b/, label);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${a.w}" height="${a.h}">${text.replace(/url\(#[^)]+\)/g, '#000')}</svg>`;
  const fonts = nativeFonts(svg).map(fontPath);
  const box = resvg(svg, {
    font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: 'Noto Sans SC' },
  }).getBBox();
  assert.ok(box && box.width > 0 && box.height > 0, label);
  assert.ok(
    box.x >= 0 && box.y >= 0 && box.x + box.width <= a.w && box.y + box.height <= a.h,
    `${label} glyph bounds ${[box.x, box.y, box.width, box.height]} exceed ${a.w}×${a.h}`,
  );
}

test('Pop Capsule publishes every piece on the shared desktop and web wall', () => {
  const entry = catalog.styles.find((s) => s.id === 'capsule')!;
  assert.equal(pieces.length, 25);
  assert.equal(entry.en, 'Pop Capsule');
  assert.equal(entry.name, '胶囊波普');
  assert.equal(entry.motion.material, 'spring');
  assert.deepEqual(new Set(entry.board.map((t) => t.id)), new Set(pieces));
  assert.deepEqual(new Set(entry.pieces.map((p) => p.id)), new Set(pieces));
});

for (const [archiveId, raw] of Object.entries(archives))
  for (const lang of ['zh', 'en'] as const) {
    test(`all ${pieces.length} ${archiveId}/${lang} artworks fit their canvas, rasterize and fit in one session`, async () => {
      const session = createRenderSession(nativeBackend);
      const call = async (request: object) => {
        const response = await dispatchRender({ version: 1, id: 1, ...request }, nativeBackend, session);
        assert.ok(response.ok, JSON.stringify(response.ok ? null : response.error));
        return response.result;
      };
      await call({ op: 'archive', archiveId, raw });
      for (const piece of pieces) {
        const label = `${archiveId}/${lang}/${piece}`;
        const result = (await call({ op: 'render', archiveId, lang, style: 'capsule', piece })) as { art: Art | null };
        const a = result.art;
        assert.ok(a, label);
        assert.equal(a.selection?.style, 'capsule', label);
        assert.match(a.svg, new RegExp(`viewBox="0 0 ${a.w} ${a.h}"`), label);
        assert.doesNotMatch(a.svg, /\b(?:NaN|Infinity|undefined)\b|#FAF6EE/i, label);
        const ids = new Set([...a.svg.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
        for (const m of a.svg.matchAll(/url\(#([^)]*)\)/g)) assert.ok(ids.has(m[1]), `${label} missing paint ${m[1]}`);
        assertTextFits(a, label);
        const png = Buffer.from(raster.png(a.svg, 384));
        assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', label);
        assert.equal(png.readUInt32BE(16), 384, label);
        assert.ok(Math.abs(png.readUInt32BE(20) - (384 * a.h) / a.w) <= 1, label);
        assert.ok(Buffer.byteLength(JSON.stringify(a)) < MAX_REQUEST_BYTES, label);
      }
      assert.equal(session.stats().artworks, pieces.length);
      assert.ok(session.stats().artworkBytes < catalog.limits.artworkBytes);
    });
  }

test('all four resin PNGs retain transparency and opaque color through resvg and outlined SVG', () => {
  assert.deepEqual(Object.keys(stickers).sort(), ['asterisk', 'crown', 'one', 'percent']);
  for (const [key, href] of Object.entries(stickers)) {
    assert.match(href, /^data:image\/png;base64,/, key);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><image width="80" height="80" href="${href}"/></svg>`;
    for (const source of [svg, raster.flat!(svg)]) {
      const { data } = raster.rgba(source, 80);
      assert.equal(data[3], 0, `${key} matte`);
      let opaque = 0,
        antialiased = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 240 && Math.max(data[i], data[i + 2]) - data[i + 1] > 50) opaque++;
        if (data[i + 3] > 0 && data[i + 3] < 241) antialiased++;
      }
      assert.ok(opaque > 100 && antialiased > 0, `${key} decoded color and antialiasing`);
    }
  }
});

test('human authors, model versions and percentages reflect the archive and name preference', () => {
  const m = buildModel(archives.catnap, { lang: 'en', group: 'model' });
  const tier = art('tier', m, style)!;
  for (const author of m.authors) assert.ok(tier.svg.includes(author.name), author.name);
  for (const tool of m.tools) for (const model of tool.models) assert.ok(tier.svg.includes(model.name), model.name);
  for (const id of ['tier', 'donut', 'waffle']) {
    const hits = art(id, m, style)!.hits;
    assert.ok(hits.length, id);
    assert.ok(
      hits.every((hit) => !/^(?:h:|human$|people$)/.test(hit.k ?? '')),
      id,
    );
  }
  const people = art('people', m, style)!;
  assert.ok(people.svg.includes('Mara Okafor'));
  assert.ok(people.svg.includes('lines in commits'));
  const anonymous = art('people', buildModel(archives.catnap, { lang: 'en', named: false }), style)!;
  assert.ok(!JSON.stringify(anonymous).includes('Mara Okafor'));
  const legacy = art('people', buildModel(archives.credits, { lang: 'en' }), style)!;
  assert.ok(legacy.svg.includes('Other contributors'));
  assert.ok(legacy.svg.includes('recorded lines'));
});
