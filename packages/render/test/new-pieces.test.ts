import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { art, buildModel, PIECES, STYLES, raster } from '../src/index.ts';
import { CLASSIC_BOARD, V2_BOARD, svgBoard } from '../src/boards.ts';
import { BRIDGED, bridgeArt } from '../src/classic/bridge.ts';
import { ORDERED_THEMES, pieceName, pieceQ } from '../src/classic/catalog.ts';
import { renderCatalog } from '../src/protocol.ts';

const creditsRaw = JSON.parse(readFileSync(new URL('../../../credits.json', import.meta.url), 'utf8'));
const catnapRaw = JSON.parse(readFileSync(new URL('../fixtures/catnap.json', import.meta.url), 'utf8'));
const textOf = (svg: string) => svg.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const NEW_FOUR = ['hand', 'pulse', 'supply', 'passport'] as const;

test('buildModel 解析 hand.agentReviews、agent.wheres、coverage、audit 与并发扫描线统计', () => {
  const m = buildModel(creditsRaw, { lang: 'zh' });
  assert.equal(m.hand.prompts, 242);
  assert.equal(m.hand.plans, 98);
  assert.equal(m.hand.agentReviews, 85);
  assert.equal(m.concurrency.peak, 12);
  assert.equal(m.concurrency.overlaps, 693);
  assert.equal(m.concurrency.totalTokens, 1129281257);
  assert.equal(m.audit.level, 'standard');
  assert.equal(m.audit.head.slice(0, 7), '6fde2e1');
  assert.equal(m.audit.conflictLines, 7);
  assert.equal(m.audit.binaryFiles, 148);
  assert.equal(m.coverage.length, 1);
  assert.equal(m.coverage[0].best, 'verified');
  assert.equal(m.coverage[0].verifiedShare, 0.185);
  assert.ok(m.agents.some((a) => a.wheres.includes('local')));
  assert.ok(m.agents.some((a) => a.providers.includes('relay')));
  assert.ok(m.agents.some((a) => a.providers.includes('openai')));
});

test('真实档案 credits.json 上 pulse、supply、passport 与 hand 完整呈现核心指标', () => {
  const mZh = buildModel(creditsRaw, { lang: 'zh' });
  const mEn = buildModel(creditsRaw, { lang: 'en' });
  const st = STYLES[0];

  const pulseZh = art('pulse', mZh, st)!;
  assert.ok(pulseZh);
  const pulseText = textOf(pulseZh.svg);
  assert.match(pulseText, /12×/);
  assert.match(pulseText, /693/);
  assert.match(pulseText, /11\.29 亿/);
  assert.match(pulseText, /85/);

  const supplyZh = art('supply', mZh, st)!;
  assert.ok(supplyZh);
  const supplyText = textOf(supplyZh.svg);
  assert.match(supplyText, /本地运行/);
  assert.match(supplyText, /Relay/);
  assert.match(supplyText, /OpenAI/);
  assert.match(supplyText, /85/);

  const passportZh = art('passport', mZh, st)!;
  assert.ok(passportZh);
  const passportText = textOf(passportZh.svg);
  assert.match(passportText, /standard/i);
  assert.match(passportText, /18\.5%/);
  assert.match(passportText, /\b7\b/);
  assert.match(passportText, /\b148\b/);
  assert.match(passportText, /6fde2e1/);

  const handZh = art('hand', mZh, st)!;
  assert.ok(handZh);
  const handText = textOf(handZh.svg);
  assert.match(handText, /\b242\b/);
  assert.match(handText, /\b98\b/);
  assert.match(handText, /\b85\b/);

  // 英文与 model 分组切换
  for (const id of NEW_FOUR) {
    const enArt = art(id, mEn, st)!;
    assert.ok(enArt, `en/${id}`);
    assert.doesNotMatch(enArt.svg, /\b(?:NaN|Infinity|undefined)\b/);
    const modelArt = art(id, buildModel(creditsRaw, { lang: 'en', group: 'model' }), st)!;
    assert.ok(modelArt, `model/${id}`);
    assert.doesNotMatch(modelArt.svg, /\b(?:NaN|Infinity|undefined)\b/);
  }
});

test('全部 29 套对外风格均包含 hand、pulse、supply 与 passport 且可稳定渲染与动画展开', () => {
  const catalog = renderCatalog();
  const visibleIds = new Set(catalog.styles.filter((s) => s.renderer === 'svg').map((s) => s.id));
  const visibleV2 = STYLES.filter((s) => visibleIds.has(s.id));
  assert.equal(ORDERED_THEMES.length + visibleV2.length, 29);

  for (const id of NEW_FOUR) {
    assert.ok(PIECES[id]?.animated, `${id} registered with animated: true`);
    assert.ok(V2_BOARD.some((t) => t.id === id), `V2_BOARD has ${id}`);
    assert.ok(CLASSIC_BOARD.some((t) => t.id === id), `CLASSIC_BOARD has ${id}`);
    assert.ok(BRIDGED.includes(id), `BRIDGED has ${id}`);
    assert.ok(pieceName(id, 'zh') !== id && pieceQ(id, 'en'), `catalog labels for ${id}`);
  }

  // 所有 V2 风格使用同一套含四者的 svgBoard
  for (const st of visibleV2) {
    const board = svgBoard(st.id);
    for (const id of NEW_FOUR) assert.ok(board.some((t) => t.id === id), `${st.id} board has ${id}`);
  }

  const m = buildModel(creditsRaw, { lang: 'zh' });
  for (const st of visibleV2) {
    for (const id of NEW_FOUR) {
      const a = art(id, m, st)!;
      assert.ok(a, `${st.id}/${id}`);
      assert.doesNotMatch(a.svg, /\b(?:NaN|Infinity|undefined)\b/, `${st.id}/${id}`);
      assert.ok(a.hits.length > 0, `${st.id}/${id} hits`);
      assert.ok(a.hits.every((h) => h.w > 0 && h.h > 0 && h.x >= -1 && h.y >= -1 && h.x + h.w <= a.w + 1 && h.y + h.h <= a.h + 1), `${st.id}/${id} hit bounds`);
      // 终帧不留多余的 motion- clipPath
      assert.doesNotMatch(a.svg, /id="[^"]*motion-\d+"/, `${st.id}/${id} static clean`);
      // 动画中间帧合法
      const mid = art(id, m, st, { t: 0.45 })!;
      assert.ok(mid && mid.w === a.w && mid.h === a.h, `${st.id}/${id} mid frame`);
      assert.doesNotMatch(mid.svg, /\b(?:NaN|Infinity|undefined)\b/, `${st.id}/${id} mid frame`);
    }
  }

  for (const theme of ORDERED_THEMES) {
    for (const id of NEW_FOUR) {
      const a = bridgeArt(id, { raw: creditsRaw }, theme, { lang: 'zh' })!;
      assert.ok(a, `classic/${theme.id}/${id}`);
      assert.doesNotMatch(a.svg, /\b(?:NaN|Infinity|undefined)\b/, `classic/${theme.id}/${id}`);
      assert.ok(raster.png(a.svg, 240).byteLength > 1000, `classic/${theme.id}/${id} png`);
    }
  }
});

test('缺失可选字段与最小夹具时新作品稳定降级或返回 null', () => {
  const st = STYLES[0];

  // 完全空档案
  const empty = buildModel({}, { lang: 'zh' });
  assert.equal(art('pulse', empty, st), null);
  assert.equal(art('supply', empty, st), null);
  assert.equal(art('passport', empty, st), null);
  assert.equal(art('hand', empty, st), null);

  // 少于 3 条会话时 pulse 返回 null
  const twoSessions = buildModel({
    project: { name: 'tiny' },
    sessions: [
      { contributor: 'a:codex', start: 1000, end: 1100, tokens: 10 },
      { contributor: 'a:codex', start: 1050, end: 1200, tokens: 20 },
    ],
  });
  assert.equal(art('pulse', twoSessions, st), null);

  // 仅有 plans 或 agentReviews 时 hand 仍能渲染
  const onlyPlans = buildModel({ project: { name: 'planner' }, human: { plans: 12 } });
  const handPlans = art('hand', onlyPlans, st);
  assert.ok(handPlans);
  assert.match(textOf(handPlans.svg), /\b12\b/);

  // 缺失 where、provider、coverage 的旧档案：supply 自动折叠层级，passport 稳定降级
  const legacy = buildModel({
    project: { name: 'legacy' },
    contributors: [{ id: 'a:codex/gpt-5', kind: 'agent', harness: 'codex', model: 'gpt-5', roles: ['author'] }],
    breakdown: [{ contributor: 'a:codex/gpt-5', linesAdded: 500, byEvidence: { declared: { linesAdded: 500 } } }],
    totals: { linesAdded: 500 },
  }, { lang: 'zh' });
  const legacySupply = art('supply', legacy, st);
  assert.ok(legacySupply);
  assert.doesNotMatch(textOf(legacySupply.svg), /运行环境|模型供应商/);
  const legacyPassport = art('passport', legacy, st);
  assert.ok(legacyPassport);
  assert.match(textOf(legacyPassport.svg), /未记录分段覆盖区间/);

  // catnap.json 无 where/provider，supply 自动折叠层级且不报错
  const catnap = buildModel(catnapRaw, { lang: 'en' });
  for (const id of NEW_FOUR) {
    const a = art(id, catnap, st);
    assert.ok(a, `catnap/${id}`);
    assert.doesNotMatch(a.svg, /\b(?:NaN|Infinity|undefined)\b/);
  }
});
