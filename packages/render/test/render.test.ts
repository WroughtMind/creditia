import { withoutImageBytes } from './svg-assertions.ts';
// 渲染测试：全部作品 × 全部风格都能出图；没有「主导」；人名默认不出现；导出格式文件头正确；交互区域在画面内
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { Resvg } from '@resvg/resvg-js';
import { buildModel, STYLES, PIECES, MODEL_VARIANTS, art, frames, raster } from '../src/index.ts';
import { makeExporter, sized } from '../src/export.ts';
import { creditsBlock, fetchSegs, summaryProjectsSegs, cols, truncCols, fracBar, modelSummary, sparkline, commitsComment, prComment, releaseNotes, stampedComment, shieldsBadge, SHIELDS_LOGO, mergeMarked } from '../src/text.ts';
import { hanzi, modelName, resolveGroup } from '../src/data.ts';
import * as C from '../src/classic/data.ts';
import { creditsOf } from '../src/pieces/roll.ts';
import { markOf } from '../src/pieces/common.ts';
import { el } from '../src/svg.ts';
import { familiesIn } from '../src/fonts.ts';

const raw = JSON.parse(readFileSync(new URL('../fixtures/catnap.json', import.meta.url), 'utf8'));
const m = buildModel(raw);
const ex = makeExporter(raster, (d) => new Uint8Array(deflateSync(d)));

test('带数字词的像素字体在浏览器 SVG 中正确引用，导出字形不变', () => {
  const text = el('text', { x: 4, y: 32, fontFamily: 'Press Start 2P, Noto Sans SC', fontSize: 22, fill: '#fff' }, 'catnap 48.3%');
  assert.match(text, /font-family="&quot;Press Start 2P&quot;, Noto Sans SC"/);
  assert.deepEqual(familiesIn(/font-family="([^"]+)"/.exec(text)![1]), ['Press Start 2P', 'Noto Sans SC']);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="45">${text}</svg>`;
  const old = svg.replace(/&quot;Press Start 2P&quot;/g, 'Press Start 2P');
  assert.deepEqual(raster.rgba(svg, 300).data, raster.rgba(old, 300).data);
});

test('模型：agent 按工具归组，其他贡献者按名字进排名，合计 100%，没有主导者', () => {
  assert.deepEqual(m.rows.map((r) => r.key), ['claude-code', 'codex', 'cursor', 'kimi', 'grok', 'h:mara okafor', 'unattributed']);
  assert.equal(m.rows.find((r) => r.kind === 'person')!.name, 'Mara Okafor');
  const sum = m.rows.reduce((s, r) => s + r.pct, 0);
  assert.ok(Math.abs(sum - 100) < 0.05, `占比合计 ${sum}`);
  // 「你」不是贡献者行：自己的提交没有 AI 证据就是未确认
  assert.ok(!m.rows.some((r) => r.name === 'Lin'));
  assert.deepEqual(m.authors.map((a) => [a.name, a.me]), [['Lin', true], ['Mara Okafor', false]]);
  assert.ok(Math.abs(m.authors.reduce((s, a) => s + a.pct, 0) - 100) < 0.05);
  // 不署名：名字换成「其他贡献者」
  const anon = buildModel(raw, { named: false });
  assert.ok(anon.rows.some((r) => r.key === 'people' && r.name === '其他贡献者'));
  assert.ok(!JSON.stringify(anon.rows).includes('Mara'));
  assert.equal(m.agents[0].models.map((x) => x.name).join(','), 'Claude Opus 5.5,Claude Fable 5.1');
  assert.ok(m.hand.prompts > 0 && m.hand.written > m.hand.committed);
});

test('模型名好读', () => {
  assert.equal(modelName('claude-opus-5-5'), 'Claude Opus 5.5');
  assert.equal(modelName('gpt-5.6-sol'), 'GPT-5.6 Sol');
  assert.equal(modelName('kimi-k3'), 'Kimi K3');
  assert.equal(modelName('auto'), 'Auto');
});

test('星号作品保留小份额工具的名称、百分比和提示，不折叠为其他', () => {
  const tools = ['claude-code', 'codex', 'cursor', 'kimi', 'grok', 'gemini-cli', 'aider', 'cline'];
  const sample = {
    schemaVersion: 0, project: { name: 'Small shares' },
    totals: { linesAdded: 10000, linesSurviving: 10000 },
    contributors: tools.map((tool) => ({ id: tool, kind: 'agent', harness: tool })),
    breakdown: tools.map((tool, i) => ({ contributor: tool, linesAdded: i === 0 ? 9993 : 1, linesSurviving: i === 0 ? 9993 : 1 })),
  };
  const model = buildModel(sample, { lang: 'en' });
  for (const st of STYLES) {
    const scene = art('asterisk', model, st)!;
    assert.equal(scene.hits[0].d?.length, tools.length);
    for (const row of model.all) {
      assert.ok(scene.svg.includes(row.name), `${st.id}: missing ${row.name}`);
      assert.ok(scene.hits.some((h) => h.t === row.name), `${st.id}: missing tooltip for ${row.name}`);
    }
    assert.ok(!scene.hits.some((h) => h.k === 'other'));
    assert.equal((markOf(model, st, 0, 0, 24).match(/<path /g) ?? []).length, tools.length);
    for (const hit of scene.hits) assert.ok(hit.x >= 0 && hit.y >= 0 && hit.x + hit.w <= scene.w && hit.y + hit.h <= scene.h);
  }
});

test('作品落款的工具份额和颜色不随模型排名改变', () => {
  const sample = {
    schemaVersion: 0, project: { name: 'Model ranking' }, totals: { linesAdded: 180 },
    contributors: [
      { id: 'a:claude-code/model-a', kind: 'agent', harness: 'claude-code', model: 'model-a' },
      { id: 'a:claude-code/model-b', kind: 'agent', harness: 'claude-code', model: 'model-b' },
      { id: 'a:codex/model-c', kind: 'agent', harness: 'codex', model: 'model-c' },
    ],
    breakdown: [
      { contributor: 'a:claude-code/model-a', linesAdded: 50 },
      { contributor: 'a:claude-code/model-b', linesAdded: 50 },
      { contributor: 'a:codex/model-c', linesAdded: 80 },
    ],
  };
  const byTool = buildModel(sample, { group: 'tool' }), byModel = buildModel(sample, { group: 'model' });
  for (const st of STYLES) assert.equal(markOf(byTool, st, 0, 0, 24), markOf(byModel, st, 0, 0, 24), st.id);
});

test('汉字数字', () => {
  assert.equal(hanzi(56), '五十六');
  assert.equal(hanzi(10), '十');
  assert.equal(hanzi(105), '一百〇五');
  assert.equal(hanzi(0), '〇');
});

test('每种作品在每种风格下都能出图，交互区域都在画面里', () => {
  for (const st of STYLES) {
    for (const [id, p] of Object.entries(PIECES)) {
      for (const v of p.variants ?? [undefined]) {
        const a = art(id, m, st, { variant: v });
        assert.ok(a, `${id}/${v}/${st.id}`);
        assert.ok(a!.svg.startsWith('<svg') && a!.svg.endsWith('</svg>'), `${id}/${st.id}`);
        assert.ok(!/NaN|undefined/.test(withoutImageBytes(a!.svg)), `${id}/${v}/${st.id} 有 NaN 或 undefined`);
        assert.ok(a!.hits.length > 0, `${id}/${v}/${st.id} 没有交互区域`);
        for (const h of a!.hits) assert.ok(h.x >= -2 && h.y >= -2 && h.x + h.w <= a!.w + 2 && h.y + h.h <= a!.h + 2, `${id}/${v}/${st.id} 区域越界 ${JSON.stringify(h)}`);
      }
    }
  }
});

test('赛博英文标题中的特殊字符不会让环形图预览消失', () => {
  const a = art('donut', buildModel(raw, { lang: 'en' }), STYLES.find((s) => s.id === 'cyber')!, { variant: 'ring' })!;
  assert.doesNotThrow(() => new Resvg(a.svg, { font: { loadSystemFonts: false } }));
});

test('不写「主导」；其他贡献者默认写 git 名字，关掉署名后一个名字都不出现', () => {
  const all = STYLES.flatMap((st) => Object.keys(PIECES).map((id) => art(id, m, st)?.svg ?? '')).join('');
  assert.ok(!all.includes('主导'));
  assert.ok(all.includes('Mara Okafor'));
  const anon = buildModel(raw, { named: false });
  const hidden = STYLES.flatMap((st) => Object.keys(PIECES).map((id) => art(id, anon, st)?.svg ?? '')).join('') + creditsBlock(anon) + creditsBlock(anon, 10, 'contributor');
  assert.ok(!hidden.includes('Mara'), '关掉署名后还有名字');
  const named = buildModel(raw, { sign: 'Lin' });
  const svg = art('hand', named, STYLES[0])!.svg + art('roll', named, STYLES[0])!.svg;
  assert.ok(svg.includes('Lin'));
  assert.ok(!creditsBlock(m).includes('主导'));
});

test('片尾字幕：职务来自数据，相同名单合并', () => {
  const secs = creditsOf(m);
  assert.ok(secs[0].credits.some((c) => c.name === 'Claude Code'));
  const heads = secs.map((s) => s.head);
  assert.equal(new Set(heads).size, heads.length);
});

test('风格之间不是换色：同一作品的 SVG 结构差异大', () => {
  const sizes = STYLES.map((st) => art('tier', m, st)!.svg.length);
  assert.ok(new Set(sizes).size === STYLES.length);
});

test('导出：PNG、PDF、GIF、SVG、HTML 文件头正确', async () => {
  const st = STYLES.find((s) => s.id === 'cyber')!;
  const a = art('share', m, st)!;
  const png = ex.png(a, 1);
  assert.deepEqual([...png.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  const pdf = await ex.pdf(a, 1);
  assert.equal(new TextDecoder().decode(pdf.slice(0, 8)), '%PDF-1.4');
  assert.ok(new TextDecoder().decode(pdf.slice(-6)).includes('%%EOF'));
  const gif = ex.gif(frames('tier', m, st, {}, 3), { width: 200 });
  assert.equal(new TextDecoder().decode(gif.slice(0, 6)), 'GIF89a');
  const svg = ex.svg(a);
  assert.ok(svg.includes('<path') && !svg.includes('<text'), 'SVG 应该把文字转成路径');
  const html = ex.html([a], { title: 't' });
  assert.ok(html.includes('mountHits') && html.includes('<svg'));
  const og = sized(a, 1200, 630);
  assert.equal(og.w, 1200);
  assert.ok(og.hits.every((h) => h.x >= 0 && h.x + h.w <= 1200));
});

test('终端名片：圆角盒框、五瓣徽标、1/8 分数块、多模型、Sparkline 与画像标签', () => {
  const segs = fetchSegs(m, 'tool', { width: 80 });
  const lines = segs.map((l) => l.map((s) => s.text).join(''));
  assert.ok(lines[0].startsWith('╭') && lines[0].endsWith('╮'));
  assert.ok(lines[lines.length - 1].startsWith('╰') && lines[lines.length - 1].endsWith('╯'));
  for (const line of lines) assert.equal(cols(line), 80, `行宽应严格等于 80：${line}`);
  // 标题含五瓣 * 徽标、项目名与写法画像标签
  assert.ok(lines[1].includes('*****') && lines[1].includes(m.project));
  assert.match(lines[2], /\[.+\]/);
  // 工具行含 Claude Code 与两个模型
  const claudeLine = lines.find((l) => l.includes('Claude Code'))!;
  assert.ok(claudeLine && claudeLine.includes('Claude Opus 5.5'));
  // 底部含 Sparkline 字符
  const footer = lines[lines.length - 2];
  assert.match(footer, /[▁▂▃▄▅▆▇█]/);
});

test('终端名片：truncCols、1/8 分数块、多模型 +N、64~96 列零溢出与 --compact', () => {
  // truncCols 中英文混合截断
  assert.equal(truncCols('Claude Code (Opus 4.6)', 16), 'Claude Code (Op…');
  assert.equal(cols(truncCols('Claude Code (Opus 4.6)', 16)), 16);
  assert.equal(truncCols('未确认 / Unattributed', 16), '未确认 / Unattr…');
  assert.ok(cols(truncCols('未确认 / Unattributed', 16)) <= 16);
  assert.equal(truncCols('中文项目名称很长很长', 10), '中文项目…');
  assert.ok(cols(truncCols('中文项目名称很长很长', 10)) <= 10);

  // 1/8 分数块精度：0.4% 显示 1/8 细条 ▏ 而非 4% 整块 █，总宽恒为 25
  const tiny = fracBar(0.4, 25);
  assert.equal(tiny.filled, '▏');
  assert.equal(cols(tiny.filled + tiny.track), 25);
  const low = fracBar(1.2, 25);
  assert.equal(low.filled, '▎');
  assert.equal(cols(low.filled + low.track), 25);
  assert.equal(fracBar(0, 25).filled, '');
  assert.equal(fracBar(100, 25).filled, '█'.repeat(25));

  // 构造含超长名、0.4% 低占比与 4 个模型的测试数据
  const rich = buildModel({
    schemaVersion: 0,
    project: { name: '超长中文项目名称 / Very Long Project Name', range: { from: '2026-01-01', to: '2026-03-01' } },
    totals: { commits: 42, linesAdded: 10000 },
    contributors: [
      { id: 'a:claude-code/claude-opus-4-6', kind: 'agent', harness: 'claude-code', model: 'claude-opus-4-6' },
      { id: 'a:claude-code/claude-sonnet-4-5', kind: 'agent', harness: 'claude-code', model: 'claude-sonnet-4-5' },
      { id: 'a:claude-code/claude-haiku-4-5', kind: 'agent', harness: 'claude-code', model: 'claude-haiku-4-5' },
      { id: 'a:claude-code/claude-opus-4-1', kind: 'agent', harness: 'claude-code', model: 'claude-opus-4-1' },
      { id: 'a:codex/gpt-5', kind: 'agent', harness: 'codex', model: 'gpt-5' },
      { id: 'unattributed', kind: 'unattributed' },
    ],
    breakdown: [
      { contributor: 'a:claude-code/claude-opus-4-6', linesAdded: 5000 },
      { contributor: 'a:claude-code/claude-sonnet-4-5', linesAdded: 2500 },
      { contributor: 'a:claude-code/claude-haiku-4-5', linesAdded: 1500 },
      { contributor: 'a:claude-code/claude-opus-4-1', linesAdded: 460 },
      { contributor: 'a:codex/gpt-5', linesAdded: 40 },
      { contributor: 'unattributed', linesAdded: 500 },
    ],
    days: [],
  });

  // 4 个模型显示前 3 个 +1
  const claudeRow = rich.all.find((a) => a.key === 'claude-code')!;
  assert.match(modelSummary(claudeRow), /^Claude Opus 4\.6 · Claude Sonnet 4\.5 · Claude Haiku 4\.5 \+1$/);
  // 无时间数据时省略 Sparkline
  assert.equal(sparkline(rich), '');

  // 在 64 / 80 / 96 列宽度下，左右边框严格对齐
  for (const w of [64, 80, 96]) {
    const lines = fetchSegs(rich, 'tool', { width: w }).map((l) => l.map((s) => s.text).join(''));
    for (const line of lines) assert.equal(cols(line), w, `width=${w}: ${line}`);
    const codexLine = lines.find((l) => l.includes('Codex'))!;
    assert.ok(codexLine.includes('▏'), '0.4% 工具应显示 1/8 细条 ▏');
  }

  // --group model 模式在次级列显示所属工具名
  const byModel = buildModel(raw, { group: 'model' });
  assert.equal(modelSummary(byModel.all[0]), 'Claude Code');

  // --compact 模式关闭圆角盒框并保留 1/8 进度条与多模型 +1
  const compactLines = fetchSegs(rich, 'tool', { compact: true }).map((l) => l.map((s) => s.text).join(''));
  assert.ok(!compactLines.some((l) => /[╭╮╰╯│]/.test(l)));
  assert.ok(compactLines.some((l) => l.includes('+1')));
  assert.ok(compactLines.some((l) => l.includes('Codex') && l.includes('▏')));

  // summaryProjectsSegs 在盒框与 compact 模式下均保持对齐
  const projects = [
    { name: 'creditia', range: { from: '2026-01-01', to: '2026-03-01' }, linesAdded: 12345 },
    { name: '一个特别特别长的中文与 English 混合项目名', range: { from: '2026-02-01', to: '2026-03-01' }, linesAdded: 890 },
  ];
  const projBox = summaryProjectsSegs(projects, 'zh', { width: 80 }).map((l) => l.map((s) => s.text).join(''));
  for (const line of projBox) assert.equal(cols(line), 80, `summary project width=80: ${line}`);
  assert.ok(projBox.some((l) => l.includes('+12,345 行')));
  const projCompact = summaryProjectsSegs(projects, 'en', { compact: true, width: 80 }).map((l) => l.map((s) => s.text).join(''));
  assert.ok(!projCompact.some((l) => /[╭╮╰╯│]/.test(l)));
  assert.ok(projCompact.some((l) => l.includes('+12,345 lines')));
});

test('终端名片：扩展汉字、韩文、emoji 与组合字符的已知宽度、按字素簇截断与 64/80/96 列独立校宽', () => {
  const knownWidths: [string, number][] = [
    ['星图🚀', 6],
    ['汉字𠀀', 6],
    ['테스트🚀', 8],
    ['Cafe\u0301', 4],
    ['👨‍👩‍👧‍👦', 2],
    ['🇺🇸', 2],
    ['❤️', 2],
    ['❤', 1],
    ['ｱｲｳ', 3],
    ['ＡＢ', 4],
    ['a\u200bb', 2],
  ];
  for (const [sample, expected] of knownWidths) {
    assert.equal(cols(sample), expected, `cols(${JSON.stringify(sample)}) 应为 ${expected}`);
  }

  // truncCols 按字素簇截断：不拆散组合字符或 emoji，且不超过目标列宽
  assert.equal(truncCols('星图🚀abc', 6), '星图…');
  assert.equal(truncCols('汉字𠀀abc', 6), '汉字…');
  assert.equal(truncCols('테스트🚀', 7), '테스트…');
  assert.equal(truncCols('Cafe\u0301', 4), 'Cafe\u0301');
  assert.equal(truncCols('Cafe\u0301XYZ', 5), 'Cafe\u0301…');
  assert.equal(truncCols('Cafe\u0301X', 4), 'Caf…');
  assert.equal(truncCols('👨‍👩‍👧‍👦abc', 3), '👨‍👩‍👧‍👦…');

  // 独立于 cols() 校验 64/80/96 列输出：用已知宽度替换样本名后，其余全为单宽 ASCII / 框线 / 块字符，按码点计数应严格等于列宽
  const singleColRe = /^[\x20-\x7E╭╮╰╯─│├┤▏▎▍▌▋▊▉█░▁▂▃▄▅▆▇→…·]+$/;
  const samples: [string, number][] = [
    ['星图🚀', 6],
    ['汉字𠀀', 6],
    ['테스트🚀', 8],
    ['Cafe\u0301', 4],
  ];
  for (const [name, nameWidth] of samples) {
    const sampleRaw = structuredClone(raw);
    sampleRaw.project = { ...sampleRaw.project, name };
    const sampleModel = buildModel(sampleRaw, { lang: 'en' });
    for (const w of [64, 80, 96]) {
      const lines = fetchSegs(sampleModel, 'tool', { width: w }).map((l) => l.map((s) => s.text).join(''));
      assert.ok(lines[1].includes(name), `width=${w} 标题行应包含 ${name}`);
      for (const line of lines) {
        const normalized = line.replace(name, 'x'.repeat(nameWidth));
        assert.match(normalized, singleColRe, `width=${w} 存在未预期的宽字符或组合字符：${JSON.stringify(normalized)}`);
        assert.equal([...normalized].length, w, `width=${w} (${JSON.stringify(name)}) 真实列宽应严格等于 ${w}：${line}`);
      }
    }
  }
});

test('银幕滚动的 GIF：取景框扫过整张字幕', () => {
  const st = STYLES.find((s) => s.id === 'cinema')!;
  const fr = frames('roll', m, st, { variant: 'scroll' });
  assert.ok(fr.length > 30);
  assert.equal(fr[0].h, Math.round((1080 * 9) / 16));
  assert.notEqual(fr[0].svg, fr[fr.length - 1].svg);
});

// ───────────────────────── 按模型分组 ─────────────────────────

/** 只留一个工具（Claude Code，两个模型） */
const single = (() => {
  const one = structuredClone(raw);
  const keep = new Set(one.contributors.filter((c: any) => c.harness === 'claude-code' || c.kind !== 'agent').map((c: any) => c.id));
  one.contributors = one.contributors.filter((c: any) => keep.has(c.id));
  one.breakdown = one.breakdown.filter((b: any) => keep.has(b.contributor));
  return one;
})();

test('分组：默认按工具（不按占比自动切换）；指定按模型才按模型', () => {
  assert.equal(resolveGroup(raw), 'tool');
  assert.equal(m.group, 'tool');
  assert.equal(resolveGroup(single), 'tool');
  const ms = buildModel(single, { group: 'model' });
  assert.equal(ms.group, 'model');
  assert.deepEqual(ms.rows.filter((r) => r.kind === 'agent').map((r) => r.name), ['Claude Opus 5.5', 'Claude Fable 5.1']);
  assert.equal(buildModel(single).group, 'tool');
  assert.equal(buildModel(raw, { group: 'model' }).group, 'model');
});

test('按模型分组：key 是「工具/模型」，占比合计不变，按工具的排名还在 tools 里，两套渲染器数字一致', () => {
  const mm = buildModel(raw, { group: 'model' });
  assert.ok(mm.rows.some((r) => r.key === 'claude-code/claude-opus-5-5' && r.tool === 'claude-code' && r.toolName === 'Claude Code'));
  const sum = mm.rows.reduce((s, r) => s + r.pct, 0);
  assert.ok(Math.abs(sum - 100) < 0.5, `占比合计 ${sum}`);
  assert.deepEqual(mm.tools.map((r) => r.key), m.rows.map((r) => r.key));
  // 按周、按天的 key 也换成了模型
  assert.ok(mm.weeks.some((w) => 'claude-code/claude-fable-5-1' in w.by));
  const cm = C.buildModel(raw, { director: false, lang: 'zh', group: 'model' });
  for (const r of mm.rows) {
    // 原版渲染器把贡献者单列在 humans 里
    const c = [...cm.rows, ...cm.humans].find((x) => x.key === r.key);
    assert.ok(c, r.key);
    assert.ok(Math.abs(c!.pct - r.pct) < 0.05, `${r.key}: ${c!.pct} vs ${r.pct}`);
  }
});

test('按模型分组：每种作品在每种风格下都能出图；英文里没有中日文；分层画模型的版式（分段、分组、内外环、分部、明细、分块……）也能画按工具的', () => {
  const mm = buildModel(single, { lang: 'en', group: 'model' });
  for (const st of STYLES) {
    for (const [id, p] of Object.entries(PIECES)) {
      for (const v of p.variants ?? [undefined]) {
        const a = art(id, mm, st, { variant: v });
        assert.ok(a && !/NaN|undefined/.test(withoutImageBytes(a.svg)), `${id}/${v}/${st.id}`);
        const left = (a!.svg.replace(/<[^>]+>/g, ' ') + JSON.stringify(a!.hits)).match(/[　-鿿＀-￯]+/g);
        assert.equal(left, null, `${id}/${v}/${st.id}: ${left}`);
      }
    }
  }
  for (const [id, v] of Object.entries(MODEL_VARIANTS).flatMap(([id, vs]) => vs.map((v) => [id, v]))) {
    const a = art(id, m, STYLES[0], { variant: v })!;
    assert.ok(a.hits.some((h) => /Claude Fable 5\.1/.test(JSON.stringify(h))), `${id}/${v} 没有分出模型`);
  }
});

test('旧档案：按天、按文件的 key 是工具名时，按模型分组也能画', () => {
  const old = structuredClone(single);
  for (const d of old.days ?? []) d.by = Object.fromEntries(Object.entries(d.by).map(([k, v]) => [k.startsWith('a:') ? k.slice(2).split('/')[0] : k, v]));
  const mm = buildModel(old, { group: 'model' });
  for (const id of ['calendar', 'mosaic', 'codemap']) assert.ok(art(id, mm, STYLES[0], {}), id);
});

test('PR 评论按分支上的提交汇总；Release 说明只换掉上次放的那段', () => {
  const units = [
    { commits: ['aaaaaaa1111111111'], lines: 300, shares: [{ contributor: 'a:claude-code/claude-opus-5-5', share: 1 }] },
    { commits: ['bbbbbbb2222222222'], lines: 100, shares: [{ contributor: 'a:codex/gpt-5.6-sol', share: 0.998 }, { contributor: 'unattributed', share: 0.002 }] },
    { commits: ['ccccccc3333333333'], lines: 999, shares: [{ contributor: 'a:kimi/kimi-k3', share: 1 }] },
  ];
  const mm = { ...m, units, lang: 'en' as const };
  const s = commitsComment(mm, ['aaaaaaa1111111111', 'bbbbbbb']);
  // 不设门槛：0.2% 的未确认也写出来（<1%），并附带占比条、基线对比与 <details> 明细
  assert.ok(s.startsWith('**creditia** · Claude Code (Claude Opus 5.5) 75% · Codex (GPT-5.6 Sol) 25% · Unattributed <1%\n'), s);
  assert.match(s, /`[█░]{20}` AI 100% · [+-]\d+\.\d+% vs main/);
  assert.ok(s.includes('<details>') && s.includes('<summary>Breakdown (+400 lines)</summary>') && s.includes('</details>'), s);
  assert.equal(commitsComment(mm, ['0000000deadbeef']), '');
  const once = mergeMarked('My notes', '### Credits\n\nA 60%');
  assert.ok(once.startsWith('My notes\n\n<!-- creditia:release -->'), once);
  const twice = mergeMarked(once, '### Credits\n\nB 40%');
  assert.equal(twice.split("<!-- creditia:release -->").length, 2);
  assert.ok(twice.includes('B 40%') && !twice.includes('A 60%') && twice.startsWith('My notes'), twice);
});

test('富文本战报：prComment、releaseNotes 与 stampedComment 输出占比条、基线对比和折叠明细，空数据返回空串', () => {
  const unitId = (m.units[0] as any)?.id;
  assert.ok(unitId);
  const pr = prComment(m, unitId);
  assert.ok(pr.startsWith('**creditia** · '), pr);
  assert.match(pr, /`[█░]{20}` AI /);
  assert.ok(pr.includes('<details>') && pr.includes('</details>'), pr);
  assert.equal(prComment(m, 'pr:999999'), '');

  const tag = m.versions[0]?.tag;
  assert.ok(tag);
  const rel = releaseNotes(m, tag);
  assert.ok(rel.startsWith('### Credits\n\n'), rel);
  assert.match(rel, /`[█░]{20}` AI /);
  assert.ok(rel.includes('<details>') && rel.includes('</details>'), rel);
  assert.equal(releaseNotes(m, 'v99.99.99'), '');

  const stamped = stampedComment([
    { lines: 'claude-code/claude-opus-5-5 60, codex/gpt-5.6-sol 20 / 100', added: 100 },
  ], 'zh', m);
  assert.ok(stamped.startsWith('**creditia** · '), stamped);
  assert.match(stamped, /`[█░]{20}` AI 80% · 较主干 /);
  assert.ok(stamped.includes('<details>') && stamped.includes('按提交盖章'), stamped);
  assert.equal(stampedComment([{ added: 20 }], 'zh', m), '');
});

test('shieldsBadge：覆盖 Simple Icons 扩展映射、未收录工具保留品牌色、支持前 3 名与 +N 汇总', () => {
  const replit = shieldsBadge([['replit', 62], ['warp', 18], ['v0', 10], ['cursor', 6], ['zed', 4]], 'en') as any;
  assert.equal(replit.namedLogo, SHIELDS_LOGO.replit);
  assert.equal(replit.color, 'FD5402');
  assert.equal(replit.message, 'Replit Agent 62% · Warp Agent 18% · v0 10% · +2');

  const top2 = shieldsBadge([['mistral-vibe', 50], ['github-actions', 30], ['dependabot', 15], ['renovate', 5]], 'zh', 2) as any;
  assert.equal(top2.namedLogo, 'mistralai');
  assert.equal(top2.color, 'FA520F');
  assert.ok(top2.message.endsWith(' · +2'), top2.message);

  // 未收录 Simple Icons 的工具省略 namedLogo 但保留 BRAND 品牌色
  const unlisted = shieldsBadge([['aider', 80]], 'en') as any;
  assert.equal(unlisted.namedLogo, undefined);
  assert.equal(unlisted.color, '14B014');
});

test('creditsBlock：group=model 时将模型列切换为所属工具列且无整列空值，每行带对齐占比条', () => {
  const byModel = buildModel(raw, { lang: 'zh', group: 'model' });
  const md = creditsBlock(byModel);
  assert.match(md, /\| 模型(?: \/ 贡献者)? \| 所属工具 \| 占比 \| 新增行 \| 留存行 \|/);
  assert.ok(!md.includes('| 工具 | 模型 |'), md);
  assert.match(md, /\| Claude Opus 5\.5 \| Claude Code \| \d+\.\d+% `[█░]{10}` \|/);
  const byTool = buildModel(raw, { lang: 'zh', group: 'tool' });
  const mdTool = creditsBlock(byTool);
  assert.match(mdTool, /\| 工具(?: \/ 贡献者)? \| 模型 \| 占比 \| 新增行 \| 留存行 \|/);
  assert.match(mdTool, /\| Claude Code \| .+ \| \d+\.\d+% `[█░]{10}` \|/);
});

test('按贡献者看：每位提交者一行，合计 100%；只说是谁提交的，不说谁手写的', () => {
  const s = creditsBlock(m, 10, 'contributor');
  assert.ok(s.includes('| 贡献者 | 占比 | 新增行 | 其中 |'), s);
  assert.ok(/\| Lin \| 99\.2% \|/.test(s) && /\| Mara Okafor \| 0\.8% \| \+380 \| 没有 AI 记录 0\.8% \|/.test(s), s);
  assert.ok(!s.includes('手写'));
  const tool = creditsBlock(m);
  assert.ok(tool.includes('| 工具 / 贡献者 |') && tool.includes('| Mara Okafor |'));
  const lines = fetchSegs(m, 'contributor', { width: 80 }).map((l) => l.map((x) => x.text).join(''));
  assert.ok(lines.some((l) => l.includes('│ Lin')) && lines.some((l) => l.includes('│ Mara Okafor')));
  const compactContrib = fetchSegs(m, 'contributor', { compact: true }).map((l) => l.map((x) => x.text).join(''));
  assert.ok(compactContrib.some((l) => l.startsWith('Lin')) && compactContrib.some((l) => l.startsWith('Mara Okafor')));
  // 贡献者卡片：只有一位提交者时没有
  assert.ok(art('people', m, STYLES[0]));
  assert.equal(art('people', buildModel({ ...raw, authors: raw.authors.slice(0, 1) }), STYLES[0]), null);
});

test('星号：每个风格都画得出，瓣跟着动画长出来', () => {
  for (const st of STYLES) {
    const a = art('asterisk', m, st, {})!;
    assert.ok(a && a.svg.includes('<path'), st.id);
    assert.ok(a.hits.some((h) => /Claude Code/.test(JSON.stringify(h))), st.id);
  }
  const fr = frames('asterisk', m, STYLES[0], {}, 4);
  assert.equal(fr.length, 5);
  assert.notEqual(fr[0].svg, fr[4].svg);
});
