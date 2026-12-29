// 文本形式：CREDITS.md 的标记区间合并、版本段落
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { creditsBlock, fetchSegs, mergeCreditsMd, MARK_START, MARK_END } from '../../render/src/text.ts';
import { buildModel } from '../../render/src/data.ts';

test('help and doc work without graphic engines or font assets', () => {
  const guard = `
    import { registerHooks } from 'node:module';
    registerHooks({
      resolve(specifier, context, next) {
        if (/^(satori|@resvg\\/resvg-js|@expo-google-fonts)(\\/|$)/.test(specifier)
          || /(?:metrics\\.json|\\.ttf|\\.otf)$/.test(specifier)) {
          throw new Error('Unexpected font or graphics import: ' + specifier);
        }
        return next(specifier, context);
      }
    });
  `;
  const bin = path.resolve(import.meta.dirname, '../bin/creditia.mjs');
  const fixture = path.resolve(import.meta.dirname, '../../render/fixtures/catnap.json');
  const cwd = mkdtempSync(path.join(tmpdir(), 'creditia-text-cli-'));
  const run = (args: string[], env: NodeJS.ProcessEnv = process.env) => execFileSync(process.execPath,
    ['--import', `data:text/javascript,${encodeURIComponent(guard)}`, bin, ...args], { cwd, encoding: 'utf8', env });
  try {
    const helpZh = run(['--help']);
    assert.match(helpZh, /creditia </);
    assert.ok(!helpZh.includes('--harness'), 'zh help should not expose --harness');
    assert.match(helpZh, /capture\s+--agent/);
    assert.match(helpZh, /stamp\s+--agent/);
    const helpEn = run(['--help', '--lang', 'en']);
    assert.ok(!helpEn.includes('--harness'), 'en help should not expose --harness');
    assert.match(helpEn, /capture\s+--agent/);
    assert.match(helpEn, /stamp\s+--agent/);
    run(['doc', '--credits', fixture, '--out', 'CREDITS.md']);
    assert.ok(readFileSync(path.join(cwd, 'CREDITS.md'), 'utf8').includes(MARK_START));
    const card = run(['fetch', '--credits', fixture], { ...process.env, NO_COLOR: '1' });
    assert.ok(card.includes('╭') && card.includes('Claude Code'));
    assert.ok(!/\x1b\[/.test(card), 'NO_COLOR=1 时不应包含 ANSI 转义符');
    const compactCard = run(['fetch', '--credits', fixture, '--compact'], { ...process.env, NO_COLOR: '1' });
    assert.ok(!compactCard.includes('╭') && compactCard.includes('Claude Code'));
    assert.ok(!/\x1b\[/.test(compactCard), '--compact + NO_COLOR=1 不应包含 ANSI 转义符');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('export --list shows unified catalog in zh and en while keeping --json compatible', () => {
  const bin = path.resolve(import.meta.dirname, '../bin/creditia.mjs');
  const run = (...args: string[]) => execFileSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
  const listZh = run('export', '--list');
  assert.ok(listZh.includes('卡片\n'));
  assert.ok(listZh.includes('\n风格\n'));
  assert.ok(!listZh.includes('原版主题'));
  assert.ok(!listZh.includes('新风格'));
  assert.ok(listZh.includes('minimal-light'));
  assert.ok(listZh.includes('ink'));

  const listEn = run('export', '--list', '--lang', 'en');
  assert.ok(listEn.includes('Cards\n'));
  assert.ok(listEn.includes('\nStyles\n'));
  assert.ok(!listEn.includes('Cards (classic themes)'));
  assert.ok(!listEn.includes('Classic themes'));
  assert.ok(!listEn.includes('Newer styles'));
  assert.ok(listEn.includes('minimal-light'));
  assert.ok(listEn.includes('ink'));

  const listJson = JSON.parse(run('export', '--list', '--json'));
  assert.ok(Array.isArray(listJson.pieces) && listJson.pieces.length > 0);
  assert.ok(Array.isArray(listJson.v2pieces) && listJson.v2pieces.length > 0);
  assert.equal(listJson.styles.length, 29);
});

function fakeModel() {
  return buildModel({
    project: { name: '示例项目', range: { from: '2025-03-01', to: '2025-08-31' } },
    generatedAt: '2025-09-01T12:00:00+08:00',
    totals: { commits: 1240, units: 355, linesAdded: 357916 },
    breakdown: [
      { contributor: 'a:codex/gpt-5.6-sol', linesAdded: 312045, linesSurviving: 97531, byVersion: { 'v0.1.0': 100 }, byEvidence: {} },
      { contributor: 'unattributed', linesAdded: 45871, linesSurviving: 12240, byVersion: {}, byEvidence: {} },
    ],
    contributors: [
      { id: 'a:codex/gpt-5.6-sol', kind: 'agent', harness: 'codex', model: 'gpt-5.6-sol', roles: ['author'] },
      { id: 'unattributed', kind: 'unattributed', roles: [] },
    ],
    human: { prompts: 12, reviews: 3 },
    coverage: [{ from: '2025-03-01', to: '2025-03-31', best: 'inferred' }],
    versions: [{ tag: 'v0.1.0', date: '2025-04-02' }],
    units: [
      { id: 'pr:12', title: '修一个并发 bug (#12)', date: '2025-03-28', version: 'v0.1.0', commits: ['x'], areas: ['core'], lines: 40, shares: [{ contributor: 'a:codex/gpt-5.6-sol', share: 1, evidence: 'verified' }] },
    ],
  });
}

test('creditsBlock：工具表、版本段落，默认不写开发者那一段，表头使用留存行', () => {
  const s = creditsBlock(fakeModel());
  assert.match(s, /\| 工具 \| 模型 \| 占比 \| 新增行 \| 留存行 \|/);
  assert.match(s, /\| Codex \| GPT-5\.6 Sol \| 87\.2% \| \+312,045 \| 97,531 \|/);
  assert.match(s, /未确认 \| — \| 12\.8%/);
  assert.ok(!s.includes('**开发者**'), '默认不写开发者的提示词与审阅');
  assert.match(s, /## v0\.1\.0 · 2025-04-02/);
  assert.match(s, /- #12 修一个并发 bug — Codex/);
  assert.match(s, /<sub>creditia · 2025-09-01<\/sub>/);
  assert.ok(!s.includes('主导'));
  assert.ok(!s.includes('没有逐行日志'), '不放长篇叠甲声明');
});

test('mergeCreditsMd 只改标记区间，区间外的手写内容原样保留', () => {
  const first = mergeCreditsMd(null, 'BLOCK1');
  assert.ok(first.startsWith('# Credits'));
  assert.ok(first.includes(MARK_START) && first.includes(MARK_END));
  // 区间外前后各加一段手写内容
  const handwritten = '前言：这段是我自己写在最前面的。\n\n' + first + '\n## 手写段落\n\n这里是我自己加的。\n';
  const again = mergeCreditsMd(handwritten, 'BLOCK2');
  assert.ok(again.includes('BLOCK2'));
  assert.ok(!again.includes('BLOCK1'));
  assert.ok(again.startsWith('前言：'));
  assert.ok(again.includes('## 手写段落'));
  assert.equal((again.match(new RegExp(MARK_START, 'g')) ?? []).length, 1);
});

test('没有标记时，新块追加在文件末尾', () => {
  const s = mergeCreditsMd('# 我自己的 Credits\n\n手写内容\n', 'BLOCK');
  assert.ok(s.includes('手写内容'));
  assert.ok(s.indexOf('手写内容') < s.indexOf(MARK_START));
});

test('fetchSegs 在 --group model 下输出规范工具键，CLI 终端卡片保留品牌色并适配深色品牌', () => {
  const raw = {
    project: { name: '模型分组项目', range: { from: '2025-03-01', to: '2025-08-31' } },
    generatedAt: '2025-09-01T12:00:00+08:00',
    totals: { commits: 20, units: 5, linesAdded: 1000 },
    breakdown: [
      { contributor: 'a:codex/gpt-5.6-sol', linesAdded: 600, linesSurviving: 500, byVersion: {}, byEvidence: {} },
      { contributor: 'a:goose/claude-sonnet-4', linesAdded: 300, linesSurviving: 250, byVersion: {}, byEvidence: {} },
      { contributor: 'unattributed', linesAdded: 100, linesSurviving: 80, byVersion: {}, byEvidence: {} },
    ],
    contributors: [
      { id: 'a:codex/gpt-5.6-sol', kind: 'agent', harness: 'codex', model: 'gpt-5.6-sol', roles: ['author'] },
      { id: 'a:goose/claude-sonnet-4', kind: 'agent', harness: 'goose', model: 'claude-sonnet-4', roles: ['author'] },
      { id: 'unattributed', kind: 'unattributed', roles: [] },
    ],
  };
  const m = buildModel(raw, { group: 'model' });
  const segs = fetchSegs(m);
  assert.equal(segs[1][1].color, 'codex');
  const rowColors = segs.slice(4, 7).map((ln) => ln[1].color);
  assert.deepEqual(rowColors, ['codex', 'goose', 'unattributed']);
  assert.ok(segs.flat().every((s) => !s.color || !s.color.includes('/')));

  const compactSegs = fetchSegs(m, 'tool', { compact: true });
  assert.equal(compactSegs[0][0].color, 'codex');
  assert.deepEqual(compactSegs.slice(1, 4).map((ln) => ln[0].color), ['codex', 'goose', 'unattributed']);
  assert.ok(compactSegs.flat().every((s) => !s.color || !s.color.includes('/')));

  const bin = path.resolve(import.meta.dirname, '../bin/creditia.mjs');
  const cwd = mkdtempSync(path.join(tmpdir(), 'creditia-fetch-color-'));
  const creditsFile = path.join(cwd, 'credits.json');
  writeFileSync(creditsFile, JSON.stringify(raw));
  const ttyHook = `data:text/javascript,${encodeURIComponent('Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true });')}`;
  try {
    const colored = execFileSync(process.execPath, ['--import', ttyHook, bin, 'fetch', '--credits', creditsFile, '--group', 'model'], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '' },
    });
    // codex (#10A37F -> 16;163;127) 与深色品牌 goose (onDark #E6E6E3 -> 230;230;227)
    assert.ok(colored.includes('\x1b[38;2;16;163;127m'), 'codex color missing in --group model');
    assert.ok(colored.includes('\x1b[38;2;230;230;227m'), 'goose onDark color missing in --group model');

    const noColorFlag = execFileSync(process.execPath, ['--import', ttyHook, bin, 'fetch', '--credits', creditsFile, '--group', 'model', '--no-color'], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '' },
    });
    assert.ok(!noColorFlag.includes('\x1b['), '--no-color should disable ANSI escape sequences');

    const noColorEnv = execFileSync(process.execPath, ['--import', ttyHook, bin, 'fetch', '--credits', creditsFile, '--group', 'model'], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1' },
    });
    assert.ok(!noColorEnv.includes('\x1b['), 'NO_COLOR should disable ANSI escape sequences');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

function displayWidth(s: string): number {
  let w = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0;
    const wide = (cp >= 0x2e80 && cp <= 0x9fff)
      || (cp >= 0xf900 && cp <= 0xfaff)
      || (cp >= 0xff00 && cp <= 0xff60)
      || (cp >= 0x3000 && cp <= 0x303f);
    w += wide ? 2 : 1;
  }
  return w;
}

test('fetchSegs displays cost, acceptance rate, and human overrides within 80 columns (en & zh)', () => {
  const raw = {
    project: { name: 'pricing-demo', range: { from: '2026-10-01', to: '2026-10-10' } },
    generatedAt: '2026-10-10T12:00:00Z',
    totals: {
      commits: 10,
      units: 4,
      linesAdded: 1200,
      costUsd: 3.6,
      costSource: 'catalog' as const,
      acceptanceRate: 0.75,
      humanOverrides: 2,
    },
    breakdown: [
      { contributor: 'a:claude-code/claude-sonnet-4-5', linesAdded: 900, linesSurviving: 800, byVersion: {}, byEvidence: {}, costUsd: 3.6, costSource: 'catalog' as const, acceptanceRate: 0.75, humanOverrides: 2 },
      { contributor: 'unattributed', linesAdded: 300, linesSurviving: 300, byVersion: {}, byEvidence: {} },
    ],
    contributors: [
      { id: 'a:claude-code/claude-sonnet-4-5', kind: 'agent' as const, harness: 'claude-code', model: 'claude-sonnet-4-5', roles: ['author'] },
      { id: 'unattributed', kind: 'unattributed' as const, roles: [] },
    ],
    human: { prompts: 8, reviews: 1, overrides: 2 },
    coverage: [],
    versions: [],
    units: [],
  };

  for (const lang of ['en', 'zh'] as const) {
    const m = buildModel(raw, lang);
    const lines = fetchSegs(m).map(row => row.map(seg => seg.text).join(''));
    const text = lines.join('\n');
    assert.ok(text.includes('$3.60'), `${lang} missing $3.60:\n${text}`);
    assert.ok(text.includes('75.0%'), `${lang} missing 75.0%:\n${text}`);
    assert.ok(text.includes('2'), `${lang} missing overrides 2:\n${text}`);
    for (const line of lines) {
      assert.ok(displayWidth(line) <= 80, `${lang} line exceeds 80 cols (${displayWidth(line)}): ${line}`);
    }
  }

  // Blended cost gets a ~ prefix
  const blended = buildModel({
    ...raw,
    totals: { ...raw.totals, costUsd: 1.5, costSource: 'blended' as const },
  }, 'en');
  const blendedText = fetchSegs(blended).map(row => row.map(seg => seg.text).join('')).join('\n');
  assert.ok(blendedText.includes('~$1.50'), `blended missing ~$1.50:\n${blendedText}`);
});

test('fetchSegs omits ROI line for legacy archives without cost/acceptance/overrides', () => {
  const m = fakeModel();
  const text = fetchSegs(m).map(row => row.map(seg => seg.text).join('')).join('\n');
  assert.ok(!text.includes('费用'), text);
  assert.ok(!text.includes('采纳'), text);
  assert.ok(!text.includes('覆盖'), text);
});
