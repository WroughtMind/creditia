import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { Resvg } from '@resvg/resvg-js';
import { makeExporter, sized, type Art } from '../src/export.ts';
import type { ScrollMotion } from '../src/scroll-motion.ts';

const body = '<rect width="10" height="10" fill="#ff0000"/><rect y="10" width="10" height="10" fill="#0000ff"/>';
const reel = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="20">${body}</svg>`;
const motion: ScrollMotion = { kind: 'scroll', viewW: 10, viewH: 10, secs: 2, keys: [{ offset: 0, y: 0 }, { offset: 1, y: 10 }], material: { style: 'cutout', layers: [] } };
function sample(y: number, progress?: number): Art {
  return { w: 10, h: 10, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 ${y} 10 10">${body}</svg>`, hits: [], bg: '#ffffff', title: 'Crop', crop: { svg: reel, w: 10, h: 20, y, motion, ...(progress === undefined ? {} : { progress }) } };
}
function exporter() {
  const calls: { width: number; height: number }[] = [];
  return { calls, ex: makeExporter({ png: (svg, width) => new Uint8Array(new Resvg(svg, { fitTo: { mode: 'width', value: width! } }).render().asPng()), flat: s => s, rgba: (svg, width) => {
    const image = new Resvg(svg, { fitTo: { mode: 'width', value: width! } }).render();
    calls.push({ width: image.width, height: image.height });
    return { w: image.width, h: image.height, data: new Uint8Array(image.pixels) };
  } }, bytes => new Uint8Array(deflateSync(bytes))) };
}

test('材质长卷保留显式 crop.y，progress 缺省或与阅读轴不同都不改裁位', () => {
  for (const progress of [undefined, 1]) {
    const frames = [0, 3, 7, 10].map(y => sample(y, progress));
    const { ex, calls } = exporter();
    const actual = ex.gif(frames, { width: 10 });
    assert.deepEqual(calls, [{ width: 30, height: 20 }], 'one full atlas rasterization');
    const expected = ex.gif(frames.map(({ crop, ...a }) => a), { width: 10 });
    assert.deepEqual(actual, expected, 'complete GIF pixels equal independent SVG viewport rendering');
  }
});

test('材质长卷与普通帧混用仍保留 CSS 留白颜色，每卷只栅格一次', () => {
  for (const color of ['#ff0000', 'rgb(255, 0, 0)', 'red', '#f00']) {
    const frames = [0, 3, 7, 10].map(y => sized({ ...sample(y), bg: color }, 100, 100, .1));
    for (const mixed of [false, true]) {
      const input = mixed ? [{ ...frames[0], crop: undefined }, ...frames] : frames;
      const { ex, calls } = exporter();
      const actual = ex.gif(input, { width: 100 });
      assert.equal(calls.filter(c => c.width === 240 && c.height === 160).length, 1, 'one full atlas even in a mixed sequence');
      assert.equal(calls.filter(c => c.width === 1 && c.height === 1).length, color.length === 7 && color[0] === '#' ? 0 : 1, 'nonhex CSS uses only one cached 1px swatch');
      const expected = ex.gif(input.map(({ crop, ...a }) => a), { width: 100 });
      assert.deepEqual(actual, expected, `${color}: final encoded pixels and padding match the original SVG renderer`);
    }
  }
});


test('材质图集保留共享时间线、单次播放和透明背景编码', () => {
  const transparentReel = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="20"><rect width="5" height="20" fill="#ff0000"/></svg>';
  const frames = [0, 10].map((y, i) => ({ ...sample(y, i), bg: 'transparent', frameDelay: 50, crop: { ...sample(y, i).crop!, svg: transparentReel } }));
  const { ex, calls } = exporter();
  const gif = ex.gif(frames, { width: 10, delays: [370, 1230], repeat: -1 });
  const controls = [...gif.keys()].filter(i => gif[i] === 0x21 && gif[i + 1] === 0xf9 && gif[i + 2] === 4);
  assert.equal(controls.length, 2);
  assert.deepEqual(controls.map(i => (gif[i + 4] + 256 * gif[i + 5]) * 10), [370, 1230]);
  assert.ok(controls.every(i => (gif[i + 3] & 1) === 1), 'transparent palette entry survives the compositor');
  assert.ok(controls.every(i => (gif[i + 3] >> 2 & 7) === 2), 'transparent frames clear the preceding frame');
  assert.ok(!new TextDecoder().decode(gif).includes('NETSCAPE2.0'), 'repeat=-1 omits the looping extension');
  assert.deepEqual(calls, [{ width: 30, height: 20 }], 'one atlas for the entire clip');
});

test('材质图集导出 APNG 复用单次图集栅格，保留透明通道、单次播放与共享时长', async () => {
  const transparentReel = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="20"><rect width="5" height="20" fill="#ff0000" fill-opacity="0.5"/></svg>';
  const frames = [0, 10].map((y, i) => ({ ...sample(y, i), bg: 'transparent', frameDelay: 50, crop: { ...sample(y, i).crop!, svg: transparentReel } }));
  const { ex, calls } = exporter();
  const apng = await ex.apng(frames, { width: 10, delays: [370, 1230], repeat: -1 });
  assert.deepEqual([...apng.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(apng.buffer, apng.byteOffset, apng.byteLength);
  const chunks: { type: string; data: Uint8Array }[] = [];
  for (let off = 8; off < apng.length;) {
    const len = view.getUint32(off);
    const type = String.fromCharCode(apng[off + 4], apng[off + 5], apng[off + 6], apng[off + 7]);
    chunks.push({ type, data: apng.subarray(off + 8, off + 8 + len) });
    off += 12 + len;
    if (type === 'IEND') break;
  }
  assert.deepEqual(chunks.map(c => c.type), ['IHDR', 'acTL', 'fcTL', 'IDAT', 'fcTL', 'fdAT', 'IEND']);
  assert.equal(chunks[0].data[9], 6, '8-bit RGBA preserves smooth alpha');
  const actl = new DataView(chunks[1].data.buffer, chunks[1].data.byteOffset, chunks[1].data.byteLength);
  assert.equal(actl.getUint32(0), 2);
  assert.equal(actl.getUint32(4), 1, 'repeat=-1 sets num_plays=1');
  const delays = chunks.filter(c => c.type === 'fcTL').map(c => new DataView(c.data.buffer, c.data.byteOffset, c.data.byteLength).getUint16(20));
  assert.deepEqual(delays, [370, 1230]);
  assert.deepEqual(calls, [{ width: 30, height: 20 }], 'one atlas for the entire APNG clip');
});
