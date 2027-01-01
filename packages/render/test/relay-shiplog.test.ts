import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { buildModel, STYLES, PIECES, art, frames, raster } from '../src/index.ts';
import { makeExporter } from '../src/export.ts';
import { ORDERED_THEMES } from '../src/classic/catalog.ts';
import { bridgeStyle, BRIDGED } from '../src/classic/bridge.ts';
import { analyzeRelay } from '../src/pieces/relay.ts';
import { analyzeShipLog, cleanUnitTitle } from '../src/pieces/shiplog.ts';
import { withoutImageBytes } from './svg-assertions.ts';

const creditsRaw = JSON.parse(readFileSync(new URL('../../../credits.json', import.meta.url), 'utf8'));
const catnapRaw = JSON.parse(readFileSync(new URL('../fixtures/catnap.json', import.meta.url), 'utf8'));
const ex = makeExporter(raster, (d) => new Uint8Array(deflateSync(d)));
const SKIP_STYLES = new Set(['minimal', 'noir', 'glass', 'cinema', 'terminal']);
const visibleV2Styles = STYLES.filter((s) => !SKIP_STYLES.has(s.id));
const normalized = (svg: string) => svg.replace(/\bc[0-9a-z]+-/g, 'scene-');

test('relay 与 shiplog 已注册且接入 classic 桥接', () => {
  assert.ok(PIECES.relay?.animated);
  assert.ok(PIECES.shiplog?.animated);
  assert.ok(BRIDGED.includes('relay'));
  assert.ok(BRIDGED.includes('shiplog'));
  assert.equal(visibleV2Styles.length, 14);
  assert.equal(ORDERED_THEMES.length, 15);
});

test('relay 与 shiplog 在真实档案 credits.json 上兼容全部 29 套风格并通过 PNG 栅格化', () => {
  const m = buildModel(creditsRaw, { group: 'model', lang: 'zh' });
  const allStyles = [...visibleV2Styles, ...ORDERED_THEMES.map((t) => bridgeStyle(t))];
  assert.equal(allStyles.length, 29);

  for (const st of allStyles) {
    for (const id of ['relay', 'shiplog'] as const) {
      const a = art(id, m, st);
      assert.ok(a, `${id}/${st.id} should render`);
      assert.ok(a!.svg.startsWith('<svg') && a!.svg.endsWith('</svg>'), `${id}/${st.id}`);
      assert.ok(!/\b(?:NaN|Infinity|undefined)\b/.test(withoutImageBytes(a!.svg)), `${id}/${st.id} invalid value`);
      assert.ok(a!.hits.length > 0, `${id}/${st.id} missing hits`);
      for (const h of a!.hits) {
        assert.ok(h.x >= -2 && h.y >= -2 && h.x + h.w <= a!.w + 2 && h.y + h.h <= a!.h + 2, `${id}/${st.id} hit out of bounds: ${JSON.stringify(h)}`);
      }
      const png = ex.png(a!, 0.25);
      assert.deepEqual([...png.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${id}/${st.id} png header`);
    }
  }
});

test('relay 在 credits.json 上准确识别高接力核心文件及其真实交替段数与多模型占比', () => {
  const mModel = buildModel(creditsRaw, { group: 'model', lang: 'zh' });
  const summary = analyzeRelay(mModel);
  assert.ok(summary);
  const mainTs = summary!.files.find((f) => f.path === 'apps/desktop/src/main.ts');
  const mainRs = summary!.files.find((f) => f.path === 'crates/cli/src/main.rs');
  assert.ok(mainTs, 'missing apps/desktop/src/main.ts');
  assert.ok(mainRs, 'missing crates/cli/src/main.rs');
  assert.equal(mainTs!.segs.length, 226);
  assert.equal(mainRs!.segs.length, 179);
  assert.ok(mainTs!.keys.length >= 2);
  assert.ok(mainRs!.keys.length >= 2);

  const a = art('relay', mModel, STYLES[0])!;
  assert.ok(a.svg.includes('main.ts'));
  assert.ok(a.svg.includes('main.rs'));
  assert.ok(a.svg.includes('226'));
  assert.ok(a.svg.includes('179'));
  const tsHit = a.hits.find((h) => h.t === 'apps/desktop/src/main.ts');
  const rsHit = a.hits.find((h) => h.t === 'crates/cli/src/main.rs');
  assert.ok(tsHit && JSON.stringify(tsHit).includes('226'), `tsHit: ${JSON.stringify(tsHit)}`);
  assert.ok(rsHit && JSON.stringify(rsHit).includes('179'), `rsHit: ${JSON.stringify(rsHit)}`);
  assert.ok(tsHit!.d!.some((line) => /%/.test(line)), 'tsHit should include model share percentage');
});

test('shiplog 在 credits.json 上正确聚合 90 个 PR 与 24 个多模型合写 PR，并清洗 trailer 文本', () => {
  const mModel = buildModel(creditsRaw, { group: 'model', lang: 'zh' });
  const mTool = buildModel(creditsRaw, { group: 'tool', lang: 'zh' });

  const modelLog = analyzeShipLog(mModel);
  const toolLog = analyzeShipLog(mTool);
  assert.ok(modelLog && toolLog);
  assert.equal(modelLog!.isPrMode, true);
  assert.equal(modelLog!.totalCount, 90);
  assert.equal(modelLog!.multiCount, 24);
  assert.equal(toolLog!.totalCount, 90);
  assert.equal(toolLog!.multiCount, 5);

  // trailer 清洗测试
  assert.equal(
    cleanUnitTitle('docs: creditia 自己的 credits 档案 Creditia-Harness: claude-code Creditia-Model: claude-fable-5-1'),
    'docs: creditia 自己的 credits 档案',
  );
  assert.equal(
    cleanUnitTitle('fix: foo Co-authored-by: Bot <bot@example.com>'),
    'fix: foo',
  );

  // 渲染出的 SVG 和 hits 均不含原始 trailer
  const aModel = art('shiplog', mModel, STYLES[0])!;
  const aTool = art('shiplog', mTool, STYLES[0])!;
  assert.ok(!/Creditia-Harness:|Creditia-Model:/i.test(aModel.svg + JSON.stringify(aModel.hits)));
  assert.ok(aModel.svg.includes('90'));
  assert.ok(aModel.svg.includes('24'));
  assert.ok(aTool.svg.includes('5'));

  // 包含带 trailer 标题的提交回退模式也能安全清洗
  const commitOnly = {
    ...creditsRaw,
    units: creditsRaw.units.filter((u: any) => !String(u.id).startsWith('pr:')),
  };
  const mCommit = buildModel(commitOnly, { group: 'model', lang: 'zh' });
  const commitLog = analyzeShipLog(mCommit);
  assert.ok(commitLog && !commitLog.isPrMode && commitLog.totalCount > 0);
  const aCommit = art('shiplog', mCommit, STYLES[0])!;
  assert.ok(!/Creditia-Harness:|Creditia-Model:/i.test(aCommit.svg + JSON.stringify(aCommit.hits)));
});

test('frames() 为 relay 与 shiplog 生成完整动效帧且 t=1 终帧与静态 art() 一致', () => {
  const m = buildModel(creditsRaw, { group: 'model', lang: 'zh' });
  for (const st of [STYLES[0], bridgeStyle(ORDERED_THEMES[0]), STYLES.find((s) => s.id === 'ink')!]) {
    for (const id of ['relay', 'shiplog'] as const) {
      const staticArt = art(id, m, st)!;
      const seq = frames(id, m, st, {}, 6);
      assert.equal(seq.length, 7, `${id}/${st.id}`);
      assert.equal(normalized(seq[6].svg), normalized(staticArt.svg), `${id}/${st.id} t=1 parity`);
      assert.notEqual(normalized(seq[1].svg), normalized(seq[6].svg), `${id}/${st.id} should animate`);
      assert.equal(new Set(seq.map((f) => `${f.w}x${f.h}`)).size, 1, `${id}/${st.id} stable dimensions`);
    }
  }
});

test('空数据与单方数据优雅降级返回 null，英文模式无中日文，隐藏姓名不泄露', () => {
  // catnap.json 没有 runs，relay 返回 null
  assert.equal(art('relay', buildModel(catnapRaw), STYLES[0]), null);

  // 单模型 runs 无交替，relay 返回 null
  const singleRunArchive = {
    ...catnapRaw,
    files: [{ path: 'src/a.ts', lines: 100, by: { 'claude-code': 100 }, runs: [['claude-code', 50], ['claude-code', 50]] }],
  };
  assert.equal(art('relay', buildModel(singleRunArchive), STYLES[0]), null);

  // 空 units，shiplog 返回 null
  const noUnitsArchive = { ...catnapRaw, units: [] };
  assert.equal(art('shiplog', buildModel(noUnitsArchive), STYLES[0]), null);

  // 英文模式无中日文残留
  const enRelayArchive = {
    ...catnapRaw,
    files: [
      { path: 'src/core/engine.ts', lines: 120, by: { 'claude-code': 70, codex: 50 }, runs: [['claude-code', 40], ['codex', 30], ['claude-code', 30], ['codex', 20]] },
    ],
  };
  const mEn = buildModel(enRelayArchive, { lang: 'en', named: false });
  for (const id of ['relay', 'shiplog'] as const) {
    const a = art(id, mEn, STYLES[0])!;
    assert.ok(a, id);
    const text = a.svg.replace(/<[^>]+>/g, ' ') + JSON.stringify(a.hits);
    assert.equal(text.match(/[　-鿿＀-￯]+/g), null, `${id} en leaked CJK`);
    assert.ok(!text.includes('Mara Okafor'), `${id} leaked hidden author name`);
  }
});
