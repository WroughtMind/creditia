import { withoutImageBytes } from './svg-assertions.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { art, buildModel, PIECES, raster, styleById } from '../src/index.ts';
import { FONTS, familiesIn, nativeFonts } from '../src/fonts.ts';
import { fontPath } from '../src/font-files.ts';
import { VARIANT_NAMES } from '../src/registry.ts';
import { holo, keycap } from '../src/styles/collectibles.ts';
import { Scene } from '../src/svg.ts';

const archives = {
  creditia: JSON.parse(readFileSync(new URL('../../../credits.json', import.meta.url), 'utf8')),
  catnap: JSON.parse(readFileSync(new URL('../fixtures/catnap.json', import.meta.url), 'utf8')),
};
const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pieces = Object.keys(PIECES);

test('holo body and caption inks retain 7:1 contrast over the actual foil-backed plate', () => {
  const luminance = (rgb: number[]) =>
    rgb.reduce((sum, byte, i) => {
      const c = byte / 255;
      return sum + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    }, 0);
  const s = new Scene(640, 360);
  holo.ground(s, { x: 0, y: 0, w: s.w, h: s.h }, buildModel(archives.catnap));
  const content = holo.plate(s, { x: 20, y: 20, w: 600, h: 320 });
  const pixels = new Resvg(s.toString(), { font: { loadSystemFonts: false } }).render().pixels;
  let lightest = 0;
  for (let y = content.y + 16; y < content.y + content.h - 16; y += 3) {
    for (let x = content.x + 26; x < content.x + content.w - 26; x += 3) {
      const i = (y * s.w + x) * 4;
      lightest = Math.max(lightest, luminance([pixels[i], pixels[i + 1], pixels[i + 2]]));
    }
  }
  for (const ink of [holo.c.ink, holo.c.soft, holo.c.faint, holo.c.accent, holo.c.accent2]) {
    const light = luminance([1, 3, 5].map((i) => parseInt(ink.slice(i, i + 2), 16)));
    assert.ok((light + 0.05) / (lightest + 0.05) >= 7, ink);
  }
});

for (const style of [holo, keycap]) {
  test(`${style.id} uses registered typefaces and real default layouts`, () => {
    assert.equal(styleById(style.id), style);
    for (const font of Object.values(style.f))
      for (const family of familiesIn(font.family)) {
        assert.ok(
          FONTS.some((face) => face.family === family && face.weight === font.weight),
          family,
        );
      }
    for (const [piece, layout] of Object.entries(style.prefer)) {
      assert.ok(PIECES[piece].variants?.includes(layout) && VARIANT_NAMES[layout], `${piece}/${layout}`);
      const model = buildModel(archives.catnap);
      const normal = (svg: string) => svg.replace(/\bc[0-9a-z]+-/g, 'scene-');
      assert.equal(normal(art(piece, model, style)!.svg), normal(art(piece, model, style, { variant: layout })!.svg));
    }
  });

  for (const [archive, raw] of Object.entries(archives))
    for (const lang of ['zh', 'en'] as const) {
      test(`${style.id} / ${archive} / ${lang} renders all ${pieces.length} works as SVG and PNG`, () => {
        const model = buildModel(raw, { lang });
        assert.equal(pieces.length, 25);
        for (const id of pieces) {
          const picture = art(id, model, style);
          assert.ok(picture, id);
          assert.match(picture.svg, /^<svg\b/);
          assert.doesNotMatch(withoutImageBytes(picture.svg), /\b(?:NaN|Infinity|undefined)\b/);
          const width = Math.min(picture.w, 320);
          const renderer = new Resvg(picture.svg, {
            font: { fontFiles: nativeFonts(picture.svg).map(fontPath), loadSystemFonts: false },
            fitTo: { mode: 'width', value: width },
          });
          const bitmap = renderer.render(),
            png = bitmap.asPng();
          assert.deepEqual(png.subarray(0, 8), pngHeader, id);
          assert.equal(png.readUInt32BE(16), width, id);
          assert.ok(Math.abs(png.readUInt32BE(20) - (picture.h * width) / picture.w) <= 1, id);
          const rgba = bitmap.pixels;
          const pixels = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.byteLength / 4);
          assert.ok(
            pixels.some((pixel) => pixel !== pixels[0]),
            `${id}: empty raster`,
          );
        }
      });
    }

  test(`${style.id} keeps real authors in their own credits and preserves the denominator`, () => {
    const m = buildModel(archives.catnap, { lang: 'en' });
    for (const group of ['tool', 'model'] as const) {
      const grouped = buildModel(archives.catnap, { group, lang: 'en' });
      for (const id of ['tier', 'badge', 'share'])
        for (const variant of PIECES[id].variants ?? [undefined]) {
          const result = art(id, grouped, style, { variant })!;
          assert.ok(
            result.hits.every((hit) => !hit.k?.startsWith('h:') && !['people', 'noai'].includes(hit.k ?? '')),
            id,
          );
        }
      const share = art('share', grouped, style)!;
      assert.deepEqual(
        share.hits.find((hit) => hit.k === 'human')?.d,
        grouped.authors.map((author) => author.name),
      );
      const lead = grouped.agents[0],
        hit = share.hits.find((hit) => hit.k === lead.key)!;
      assert.ok(
        hit.d?.some((text) => text.includes(lead.pct.toFixed(1) + '%')),
        lead.name,
      );
    }
    assert.ok(art('people', m, style)!.hits.some((hit) => hit.t === 'Mara Okafor'));
    const hidden = art('share', buildModel(archives.catnap, { lang: 'en', named: false }), style)!;
    assert.doesNotMatch(JSON.stringify(hidden), /Mara Okafor|Lin/);
    const mosaic = art('mosaic', m, style)!;
    for (const name of ['pick.ts', 'main.rs']) assert.ok(mosaic.svg.includes('>' + name + '<'), name);
    const unknown = buildModel(archives.creditia, { lang: 'en' });
    assert.equal(unknown.authors.length, 0);
    const oldCredits = art('people', unknown, style)!;
    assert.ok(oldCredits.hits.some((hit) => hit.d?.includes('6,747 lines') && hit.d.includes('No AI trace')));
    assert.ok(!oldCredits.svg.includes('%'));
    const matrix = art('waffle', m, style)!;
    const cells = matrix.hits.filter((hit) => hit.w === hit.h);
    assert.equal(cells.length, 100);
    assert.ok(cells.some((hit) => hit.k === 'noai'));
    assert.ok(cells.every((hit) => !hit.k?.startsWith('h:')));
  });

  test(`${style.id} stock and collectible accent both contribute pixels in resvg`, () => {
    const s = new Scene(640, 230);
    style.ground(s, { x: 0, y: 0, w: 640, h: 230 }, buildModel(archives.catnap));
    style.plate(s, { x: 22, y: 22, w: 596, h: 186 });
    const svg = s.toString();
    const photos = [...svg.matchAll(/<image\b[^>]*href="data:image\/png;base64,([^"]+)"[^>]*\/>/g)];
    assert.equal(photos.length, 2);
    const pixels = (source: string) => new Resvg(source, { font: { loadSystemFonts: false } }).render().pixels;
    const withPhotos = pixels(svg);
    for (const [tag, data] of photos) {
      assert.deepEqual(Buffer.from(data, 'base64').subarray(0, 8), pngHeader);
      assert.notDeepEqual(pixels(svg.replace(tag, '')), withPhotos, 'embedded PNG must paint');
    }
  });

  test(`${style.id} outlined wall and desktop images keep standalone PNG references and identical pixels`, () => {
    const model = buildModel(archives.catnap);
    for (const [piece, variant] of [
      ['byline', 'line'],
      ['roll', 'ed'],
      ['share', undefined],
    ] as const) {
      const { svg } = art(piece, model, style, { variant })!;
      const flat = raster.flat(svg);
      const images = [...flat.matchAll(/href="(data:image\/png;base64,[^"]+)"/g)].map((match) => match[1]);
      assert.ok(images.length);
      assert.equal(images.length, new Set(images).size, 'each material appears only once');
      assert.match(flat.slice(0, flat.indexOf('>')), /xmlns:xlink="http:\/\/www.w3.org\/1999\/xlink"/);
      const font = { fontFiles: nativeFonts(svg).map(fontPath), loadSystemFonts: false };
      let expanded = new Resvg(svg, { font }).toString();
      if (!expanded.includes('xmlns:xlink='))
        expanded = expanded.replace('<svg ', '<svg xmlns:xlink="http://www.w3.org/1999/xlink" ');
      const pixels = (source: string) =>
        new Resvg(source, { font, fitTo: { mode: 'width', value: 320 } }).render().pixels;
      assert.equal(Buffer.compare(pixels(flat), pixels(expanded)), 0, piece);
    }
  });
}
