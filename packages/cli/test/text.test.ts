// 文本形式：CREDITS.md 的标记区间合并、版本段落
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
  const bin = fileURLToPath(new URL('../bin/creditia.mjs', import.meta.url));
  const fixture = fileURLToPath(new URL('../../render/fixtures/catnap.json', import.meta.url));
  const cwd = mkdtempSync(path.join(tmpdir(), 'creditia-text-cli-'));
  const run = (...args: string[]) => execFileSync(process.execPath,
    ['--import', `data:text/javascript,${encodeURIComponent(guard)}`, bin, ...args], { cwd, encoding: 'utf8' });
  try {
    assert.match(run('--help'), /creditia </);
    run('doc', '--credits', fixture, '--out', 'CREDITS.md');
    assert.ok(readFileSync(path.join(cwd, 'CREDITS.md'), 'utf8').includes(MARK_START));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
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
  assert.equal(segs[0][0].color, 'codex');
  const rowColors = segs.slice(2, 5).map((ln) => ln[0].color);
  assert.deepEqual(rowColors, ['codex', 'goose', 'unattributed']);
  assert.ok(segs.flat().every((s) => !s.color || !s.color.includes('/')));

  const bin = fileURLToPath(new URL('../bin/creditia.mjs', import.meta.url));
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
