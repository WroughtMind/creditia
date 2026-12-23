// 跨项目汇总：几个项目的档案并成一份，行数相加，路径和项带上项目名，每种作品都能画
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildModel, STYLES, PIECES, art } from '../src/index.ts';
import { mergeCredits } from '../src/merge.ts';

const raw = JSON.parse(readFileSync(new URL('../fixtures/catnap.json', import.meta.url), 'utf8'));

test('两个项目并成一份：行数相加、贡献方合并、文件和项带上项目名、版本不合并', () => {
  const other = structuredClone(raw);
  other.project.name = 'beacon';
  const m = mergeCredits([{ name: 'catnap', raw }, { name: 'beacon', raw: other }], 'en');
  assert.equal(m.project.name, 'All projects');
  assert.equal(m.totals.linesAdded, raw.totals.linesAdded * 2);
  assert.equal(m.breakdown.length, raw.breakdown.length);
  const cc = m.breakdown.find((b: any) => b.contributor === 'a:claude-code/claude-opus-5-5');
  assert.equal(cc.byEvidence.verified.linesAdded, 2 * raw.breakdown.find((b: any) => b.contributor === 'a:claude-code/claude-opus-5-5').byEvidence.verified.linesAdded);
  assert.equal(cc.byVersion, undefined);
  assert.deepEqual(m.versions, []);
  assert.ok(m.files.every((f: any) => /^(catnap|beacon)\//.test(f.path)));
  assert.ok(m.units.every((u: any) => /^(catnap|beacon):/.test(u.id)));
  assert.equal(m.days.length, raw.days.length);
  assert.equal(m.clock[2][10], raw.clock[2][10] * 2);
  assert.deepEqual(m.projects.map((p: any) => p.name), ['catnap', 'beacon']);
  // 占比和单个项目一样（两份一样的档案）
  const a = buildModel(raw, { lang: 'en' }), b = buildModel(m, { lang: 'en' });
  assert.deepEqual(b.rows.map((r) => [r.key, Math.round(r.pct)]), a.rows.map((r) => [r.key, Math.round(r.pct)]));
  for (const [id, p] of Object.entries(PIECES)) for (const v of p.variants ?? [undefined]) {
    const x = art(id, b, STYLES[0], { variant: v });
    assert.ok(!x || !/NaN|undefined/.test(x.svg), `${id}/${v}`);
  }
});

test('v0 telemetry fields on totals and sessions merge cleanly across old and enriched archives', () => {
  const enrichedA = structuredClone(raw);
  enrichedA.totals.tokenBreakdown = { input: 1000, output: 200, cacheRead: 300, cacheWrite: 50, reasoning: 25 };
  enrichedA.totals.costUsd = 0.25;
  enrichedA.totals.compactions = 2;
  enrichedA.totals.subagents = 1;
  enrichedA.sessions = [
    {
      id: 'sess-root',
      contributor: 'a:claude-code/claude-opus-5-5',
      start: 1700000000,
      end: 1700000600,
      tokens: 1575,
      tokenBreakdown: { input: 1000, output: 200, cacheRead: 300, cacheWrite: 50, reasoning: 25 },
      costUsd: 0.25,
      reasoningEffort: 'high',
      thinking: true,
      contextWindow: '1m',
      compactions: 2,
      mcpServers: ['github', 'postgres'],
      review: false,
      prompts: 3,
    },
    {
      id: 'sess-root:agent-1',
      parentSession: 'sess-root',
      role: 'subagent',
      contributor: 'a:claude-code/claude-opus-5-5',
      start: 1700000100,
      end: 1700000300,
      tokens: 0,
      review: false,
      prompts: 1,
    },
  ];
  const enrichedB = structuredClone(raw);
  enrichedB.project.name = 'beacon';
  enrichedB.totals.tokenBreakdown = { input: 500, output: 100, tool: 40 };
  enrichedB.totals.costUsd = 0.10;
  enrichedB.totals.compactions = 1;
  enrichedB.totals.subagents = 2;

  const m = mergeCredits([
    { name: 'catnap', raw: enrichedA },
    { name: 'beacon', raw: enrichedB },
    { name: 'legacy', raw },
  ], 'en');
  assert.equal(m.schemaVersion, 0);
  assert.deepEqual(m.totals.tokenBreakdown, {
    input: 1500,
    output: 300,
    cacheRead: 300,
    cacheWrite: 50,
    reasoning: 25,
    tool: 40,
  });
  assert.ok(Math.abs(m.totals.costUsd - 0.35) < 1e-9);
  assert.equal(m.totals.compactions, 3);
  assert.equal(m.totals.subagents, 3);
  assert.ok(m.sessions.some((s: any) => s.parentSession === 'sess-root' && s.role === 'subagent'));
});
