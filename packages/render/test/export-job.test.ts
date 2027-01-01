import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { Resvg } from '@resvg/resvg-js';
import { exportArtwork, exportSize } from '../src/export-job.ts';
import { SIZES, sized, type Art, type Raster } from '../src/export.ts';

function parseChunks(bytes: Uint8Array) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  assert.deepEqual([...bytes.subarray(0, 8)], sig, 'PNG signature');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: { type: string; data: Uint8Array; crc: number }[] = [];
  for (let off = 8; off < bytes.length;) {
    const len = view.getUint32(off);
    const type = String.fromCharCode(bytes[off + 4], bytes[off + 5], bytes[off + 6], bytes[off + 7]);
    const data = bytes.subarray(off + 8, off + 8 + len);
    const crc = view.getUint32(off + 8 + len);
    chunks.push({ type, data, crc });
    off += 12 + len;
    if (type === 'IEND') break;
  }
  return chunks;
}

test('PDF resolution follows the fitted viewport and A4 uses physical paper dimensions', async () => {
  const widths: number[] = [];
  const raster: Raster = {
    png() { throw new Error('unexpected PNG'); }, flat(svg) { return svg; },
    rgba(_svg, width) { widths.push(width!); return { w: 1, h: 1, data: Uint8Array.of(20, 40, 60, 255) }; },
  };
  const art: Art = { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="10000"/>', w: 1000, h: 10000, title: 'Long roll', bg: '#fff', hits: [] };
  const deflate = (bytes: Uint8Array) => new Uint8Array(deflateSync(bytes));
  await exportArtwork(art, { format: 'pdf', size: '320x240' }, raster, deflate);
  assert.equal(widths.at(-1), 960, 'a small fitted page retains full export resolution');
  const a4 = await exportArtwork(art, { format: 'pdf', size: 'a4' }, raster, deflate);
  assert.equal(widths.at(-1), 2480);
  assert.ok(new TextDecoder().decode(a4.bytes).includes('/MediaBox [0 0 595.28 841.89]'));
});

test('APNG exports valid 24-bit RGBA chunks with acTL, fcTL, IDAT, fdAT and shared delays', async () => {
  const raster: Raster = {
    png: (svg, width) => new Uint8Array(new Resvg(svg, { fitTo: width ? { mode: 'width', value: Math.round(width) } : undefined }).render().asPng()),
    rgba: (svg, width) => { const img = new Resvg(svg, { fitTo: width ? { mode: 'width', value: Math.round(width) } : undefined }).render(); return { w: img.width, h: img.height, data: new Uint8Array(img.pixels) }; },
    flat: svg => svg,
  };
  const deflate = (bytes: Uint8Array) => new Uint8Array(deflateSync(bytes));
  const frameAt = (color: string, alpha: number): Art => ({
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"><rect x="4" y="4" width="52" height="32" rx="6" fill="${color}" fill-opacity="${alpha}"/></svg>`,
    w: 60, h: 40, title: 'Anim', bg: 'transparent', hits: [],
  });
  const frames = [frameAt('#d97757', 0.4), frameAt('#10a37f', 0.7), frameAt('#4c8df6', 1)];
  const animation = { frames, times: [0, 0.5, 1], timeline: { durationMs: 600, holdMs: 1200, fps: 20, loop: true } };
  const out = await exportArtwork(frames[2], { format: 'apng', width: 60 }, raster, deflate, animation);
  assert.equal(out.mime, 'image/apng');
  assert.equal(out.ext, 'apng');
  const chunks = parseChunks(out.bytes);
  assert.deepEqual(chunks.map(c => c.type), ['IHDR', 'acTL', 'fcTL', 'IDAT', 'fcTL', 'fdAT', 'fcTL', 'fdAT', 'IEND']);
  const ihdr = new DataView(chunks[0].data.buffer, chunks[0].data.byteOffset, chunks[0].data.byteLength);
  assert.equal(ihdr.getUint32(0), 60);
  assert.equal(ihdr.getUint32(4), 40);
  assert.equal(chunks[0].data[8], 8, '8-bit depth');
  assert.equal(chunks[0].data[9], 6, 'true-color RGBA (color type 6)');
  const actl = new DataView(chunks[1].data.buffer, chunks[1].data.byteOffset, chunks[1].data.byteLength);
  assert.equal(actl.getUint32(0), 3, 'num_frames');
  assert.equal(actl.getUint32(4), 0, 'loop forever');
  const fctls = chunks.filter(c => c.type === 'fcTL').map(c => new DataView(c.data.buffer, c.data.byteOffset, c.data.byteLength));
  assert.deepEqual(fctls.map(v => v.getUint16(20)), [300, 300, 1200]);
  assert.deepEqual(fctls.map(v => v.getUint16(22)), [1000, 1000, 1000]);
  assert.deepEqual(fctls.map(v => v.getUint32(0)), [0, 1, 3], 'monotonic sequence numbers across fcTL and fdAT');
  const fdats = chunks.filter(c => c.type === 'fdAT').map(c => new DataView(c.data.buffer, c.data.byteOffset, c.data.byteLength));
  assert.deepEqual(fdats.map(v => v.getUint32(0)), [2, 4]);
  const once = await exportArtwork(frames[2], { format: 'apng', width: 60 }, raster, deflate, { ...animation, timeline: { ...animation.timeline, loop: false } });
  const onceActl = parseChunks(once.bytes).find(c => c.type === 'acTL')!;
  assert.equal(new DataView(onceActl.data.buffer, onceActl.data.byteOffset, onceActl.data.byteLength).getUint32(4), 1, 'non-looping plays once');
  await assert.rejects(() => exportArtwork(frames[0], { format: 'apng' }, raster, deflate), /no animation/);
  await assert.rejects(() => exportArtwork(frames[0], { format: 'apng', width: 9000 }, raster, deflate, animation), /1 to 8192/);
});

test('SIZES includes wide, xhs and wallpaper presets', () => {
  assert.deepEqual(exportSize('wide'), { id: 'wide', name: '16:9 横屏 1920×1080', w: 1920, h: 1080 });
  assert.deepEqual(exportSize('xhs'), { id: 'xhs', name: '小红书 3:4 1080×1440', w: 1080, h: 1440 });
  assert.deepEqual(exportSize('wallpaper'), { id: 'wallpaper', name: '桌面壁纸 2560×1440', w: 2560, h: 1440 });
  for (const id of ['wide', 'xhs', 'wallpaper']) assert.ok(SIZES.some(s => s.id === id));
});

test('sized() defaults to card framing and watermark on non-native exports, with plain and no-watermark fallbacks', async () => {
  const lightArt: Art = { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#f7f5f0"/></svg>', w: 400, h: 300, title: 'Light', bg: '#f7f5f0', hits: [] };
  const darkArt: Art = { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#121418"/></svg>', w: 400, h: 300, title: 'Dark', bg: '#121418', hits: [] };
  const cardLight = sized(lightArt, 1080, 1440);
  assert.match(cardLight.svg, /id="creditia-card-bg"/);
  assert.match(cardLight.svg, /id="creditia-card-clip"/);
  assert.match(cardLight.svg, /id="creditia-card-shadow"/);
  assert.match(cardLight.svg, /data-creditia-watermark="true"/);
  assert.ok(cardLight.svg.includes('fill="#111111"'), 'light background uses dark watermark ink');
  const cardDark = sized(darkArt, 1920, 1080);
  assert.ok(cardDark.svg.includes('fill="#ffffff"'), 'dark background uses light watermark ink');
  const plainNoWm = sized(lightArt, 1080, 1440, { frame: 'plain', watermark: false });
  assert.doesNotMatch(plainNoWm.svg, /creditia-card-bg/);
  assert.doesNotMatch(plainNoWm.svg, /creditia-card-shadow/);
  assert.doesNotMatch(plainNoWm.svg, /data-creditia-watermark/);
  const raster: Raster = { png: () => new Uint8Array(), rgba: () => ({ w: 1, h: 1, data: new Uint8Array(4) }), flat: svg => svg };
  const nativeOut = await exportArtwork(lightArt, { format: 'svg', size: 'native' }, raster);
  const nativeSvg = new TextDecoder().decode(nativeOut.bytes);
  assert.doesNotMatch(nativeSvg, /creditia-card-bg/);
  assert.doesNotMatch(nativeSvg, /data-creditia-watermark/);
  const xhsPlain = await exportArtwork(lightArt, { format: 'svg', size: 'xhs', frame: 'plain', watermark: false }, raster);
  const xhsPlainSvg = new TextDecoder().decode(xhsPlain.bytes);
  assert.doesNotMatch(xhsPlainSvg, /creditia-card-bg/);
  assert.doesNotMatch(xhsPlainSvg, /data-creditia-watermark/);
  const xhsCard = await exportArtwork(lightArt, { format: 'svg', size: 'xhs' }, raster);
  const xhsCardSvg = new TextDecoder().decode(xhsCard.bytes);
  assert.match(xhsCardSvg, /creditia-card-bg/);
  assert.match(xhsCardSvg, /data-creditia-watermark="true"/);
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
    png() { throw new Error('unexpected PNG'); },
    rgba() { throw new Error('unexpected RGBA'); },
    flat(svg) { return svg; },
    embed(svg) {
      return svg.replace(
        '</svg>',
        () => `<style>@font-face{font-family:"demo-$\`$&$$'$$font";src:url("data:font/woff2;base64,AA==")}</style><text>${title.replace(/&/g, '&amp;')}</text></svg>`,
      );
    },
  };

  for (const fontMode of ['outline', 'embed'] as const) {
    const exported = await exportArtwork(frames[1], { format: 'html', fontMode }, raster, undefined, animation);
    const html = new TextDecoder().decode(exported.bytes);

    const doctypes = html.match(/<!doctype html>/gi) ?? [];
    assert.equal(doctypes.length, 1, `expected exactly one <!doctype html> in ${fontMode} mode`);
    assert.ok(html.includes(expectedAriaLabel), `expected literal title in aria-label for ${fontMode} mode`);

    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
    const playerScript = scripts.find(s => s.includes('function htmlPlayer'));
    assert.ok(playerScript, `expected htmlPlayer script block in ${fontMode} mode`);
    assert.doesNotThrow(() => new Function(playerScript), `expected syntactically valid htmlPlayer script in ${fontMode} mode`);

    assert.equal((html.match(/<\/head>/g) ?? []).length, 1, `expected single </head> in ${fontMode} mode`);
    assert.equal((html.match(/<\/body>/g) ?? []).length, 1, `expected single </body> in ${fontMode} mode`);

    if (fontMode === 'embed') {
      const head = html.slice(0, html.indexOf('</head>'));
      assert.ok(head.includes("@font-face{font-family:\"demo-$`$&$$'$$font\""), 'expected embedded @font-face CSS before </head> with literal $ sequences');
    }
  }
});
