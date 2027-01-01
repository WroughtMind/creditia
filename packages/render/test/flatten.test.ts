import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Resvg } from '@resvg/resvg-js';
import { raster, fontFiles } from '../src/index.ts';
import { flattenSvg } from '../src/flatten.ts';

test('多处不同渐变的完整文字转路径后保持全部像素，包含祖先和文字自身变换', () => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="700" height="260"><defs><linearGradient id="gold" x2=".3" y2="1"><stop stop-color="#ffe588"/><stop offset="1" stop-color="#654321"/></linearGradient><linearGradient id="blue"><stop stop-color="blue"/><stop offset="1" stop-color="cyan"/></linearGradient></defs><g transform="translate(10 4)"><text x="25" y="90" font-family="Inter" font-size="70" fill="url(#gold)">CATNAP</text><text x="300" y="190" font-family="Inter" font-size="38" fill="url(#blue)" transform="rotate(-8 300 190)">Different title</text></g></svg>';
  const flat = raster.flat(svg);
  assert.doesNotMatch(flat, /url\(#\)|\bid=""|<text\b/);
  assert.deepEqual(raster.rgba(flat, 700), raster.rgba(svg, 700));
});

test('同一渐变的多个不同尺寸词组各保留自己的实际渐变坐标', () => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="240"><defs><radialGradient id="ink"><stop stop-color="#ff5533"/><stop offset="1" stop-color="#2233aa"/></radialGradient></defs><text x="30" y="90" font-family="Inter" font-size="62" fill="url(#ink)">Wide title</text><text x="300" y="180" font-family="Inter" font-size="22" fill="url(#ink)">Small</text></svg>';
  const flat = raster.flat(svg);
  assert.doesNotMatch(flat, /url\(#\)|\bid=""|<text\b/);
  assert.deepEqual(raster.rgba(flat, 600), raster.rgba(svg, 600));
});

test('普通文字转路径保持原有一次解析，不增加栅格化', () => {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80"><text x="10" y="50" font-family="Inter" font-size="30">Creditia</text></svg>';
  let calls = 0;
  const flat = flattenSvg(svg, (source) => {
    calls++;
    return new Resvg(source, { font: { fontFiles: fontFiles(), loadSystemFonts: false } }).toString();
  });
  assert.equal(calls, 1);
  assert.doesNotMatch(flat, /<text\b/);
});

test('渐变解析保留祖先字体继承和百分比位置，等同显式排版环境', () => {
  const wrap = (text: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="150"><defs><linearGradient id="gold"><stop stop-color="#fff488"/><stop offset="1" stop-color="#604020"/></linearGradient></defs>${text}</svg>`;
  const inherited = wrap(
    '<g font-family="Inter" font-size="64" font-weight="700"><text x="30" y="95" fill="url(#gold)">Creditia</text></g>',
  );
  const explicit = wrap(
    '<g><text x="30" y="95" font-family="Inter" font-size="64" font-weight="700" fill="url(#gold)">Creditia</text></g>',
  );
  const percentage = wrap('<text x="10%" y="65%" font-family="Inter" font-size="64" fill="url(#gold)">Creditia</text>');
  const absolute = wrap('<text x="50" y="97.5" font-family="Inter" font-size="64" fill="url(#gold)">Creditia</text>');
  for (const [source, reference] of [
    [inherited, explicit],
    [percentage, absolute],
  ]) {
    const flat = raster.flat(source);
    assert.doesNotMatch(flat, /url\(#\)|\bid=""/);
    assert.deepEqual(raster.rgba(flat, 500), raster.rgba(raster.flat(reference), 500));
  }
});

test('渐变文本跳过可丢弃首遍，剥离无关图像与兄弟元素，并缓存相同渐变上下文', () => {
  const gradDefs =
    '<defs><linearGradient id="gold"><stop stop-color="#ffe588"/><stop offset="1" stop-color="#654321"/></linearGradient><linearGradient id="blue"><stop stop-color="blue"/><stop offset="1" stop-color="cyan"/></linearGradient></defs>';
  const unrelatedImage =
    '<image x="0" y="0" width="10" height="10" href="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="/>';
  const unrelatedRect = '<rect x="0" y="0" width="700" height="260" fill="#111"/>';

  // Two distinct gradient texts -> U = 2, total calls = U + 1 = 3 (skips throwaway first pass).
  const twoDistinct = `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="260">${gradDefs}${unrelatedImage}${unrelatedRect}<g transform="translate(10 4)"><text x="25" y="90" font-family="Inter" font-size="70" fill="url(#gold)">CATNAP</text><text x="300" y="190" font-family="Inter" font-size="38" fill="url(#blue)">TITLE</text></g></svg>`;
  const seenInputs: string[] = [];
  const flatDistinct = flattenSvg(twoDistinct, (source) => {
    seenInputs.push(source);
    return new Resvg(source, { font: { fontFiles: fontFiles(), loadSystemFonts: false } }).toString();
  });
  assert.equal(seenInputs.length, 3, 'two unique gradient texts should run 2 isolation passes + 1 final pass');
  assert.doesNotMatch(seenInputs[0], /<image\b|<rect\b/, 'isolation pass strips unrelated image and sibling elements');
  assert.doesNotMatch(seenInputs[1], /<image\b|<rect\b/, 'isolation pass strips unrelated image and sibling elements');
  assert.doesNotMatch(flatDistinct, /url\(#\)|\bid=""|<text\b/);
  assert.deepEqual(raster.rgba(flatDistinct, 700), raster.rgba(twoDistinct, 700));

  // Two identical gradient texts in identical ancestor context -> U = 1, total calls = 2.
  const twoIdentical = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="120">${gradDefs}<g transform="translate(8 4)"><text x="20" y="80" font-family="Inter" font-size="48" fill="url(#gold)">SAME</text></g><g transform="translate(8 4)"><text x="20" y="80" font-family="Inter" font-size="48" fill="url(#gold)">SAME</text></g></svg>`;
  let identicalCalls = 0;
  const flatIdentical = flattenSvg(twoIdentical, (source) => {
    identicalCalls++;
    return new Resvg(source, {
      font: { fontFiles: fontFiles(), loadSystemFonts: false },
      shapeRendering: 2,
      textRendering: 1,
      imageRendering: 0,
    }).toString();
  });
  assert.equal(identicalCalls, 2, 'identical gradient text contexts should reuse cached resolved gradient');
  assert.doesNotMatch(flatIdentical, /url\(#\)|\bid=""|<text\b/);
  assert.equal(
    [...flatIdentical.matchAll(/<linearGradient\b/g)].length,
    1,
    'cached gradient should be emitted only once',
  );
  assert.equal(flatIdentical, raster.flat(twoIdentical));

  // userSpaceOnUse text gradient stays single-pass.
  const userSpace =
    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100"><defs><linearGradient id="u" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="300" y2="0"><stop stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient></defs><text x="10" y="60" font-family="Inter" font-size="40" fill="url(#u)">Creditia</text></svg>';
  let userSpaceCalls = 0;
  flattenSvg(userSpace, (source) => {
    userSpaceCalls++;
    return new Resvg(source, { font: { fontFiles: fontFiles(), loadSystemFonts: false } }).toString();
  });
  assert.equal(userSpaceCalls, 1, 'userSpaceOnUse text gradient should remain single-pass');
});
