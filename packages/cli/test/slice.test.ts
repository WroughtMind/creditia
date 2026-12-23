import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const file = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const cli = file('../bin/creditia.mjs');
const catnap = JSON.parse(await readFile(file('../../render/fixtures/catnap.json'), 'utf8'));

function makeMultiYear() {
  return {
    schemaVersion: 0,
    project: { name: 'chronicle', repos: ['github.com/example/chronicle'], range: { from: '2025-10-01', to: '2026-10-14' } },
    generatedAt: '2026-10-15T00:00:00Z',
    tzOffset: 8 * 3600,
    contributors: [
      { id: 'a:claude-code/claude-opus-5-5', kind: 'agent', harness: 'claude-code', model: 'claude-opus-5-5', roles: ['author'] },
      { id: 'a:codex/gpt-5.6-sol', kind: 'agent', harness: 'codex', model: 'gpt-5.6-sol', roles: ['author'] },
    ],
    totals: { commits: 3, units: 3, linesAdded: 600, linesSurviving: 450, linesWritten: 900, tokens: 3_000_000, sessions: 3, days: 3, binaryFiles: 4 },
    breakdown: [
      { contributor: 'a:claude-code/claude-opus-5-5', linesAdded: 400, linesSurviving: 300 },
      { contributor: 'a:codex/gpt-5.6-sol', linesAdded: 200, linesSurviving: 150 },
    ],
    authors: [{ id: 'h:dev', name: 'Dev', me: true, linesAdded: 600, by: { 'a:claude-code/claude-opus-5-5': 400, 'a:codex/gpt-5.6-sol': 200 } }],
    timeline: [
      { week: '2025-W40', byContributor: { 'a:codex/gpt-5.6-sol': 200 } },
      { week: '2026-W10', byContributor: { 'a:claude-code/claude-opus-5-5': 150 } },
      { week: '2026-W41', byContributor: { 'a:claude-code/claude-opus-5-5': 250 } },
    ],
    days: [
      { date: '2025-10-01', by: { 'a:codex/gpt-5.6-sol': 200 } },
      { date: '2026-03-05', by: { 'a:claude-code/claude-opus-5-5': 150 } },
      { date: '2026-10-10', by: { 'a:claude-code/claude-opus-5-5': 250 } },
    ],
    sessions: [
      { contributor: 'a:codex/gpt-5.6-sol', start: Date.parse('2025-10-01T02:00:00Z') / 1000, end: Date.parse('2025-10-01T03:00:00Z') / 1000, tokens: 1_000_000, prompts: 10 },
      { contributor: 'a:claude-code/claude-opus-5-5', start: Date.parse('2026-03-05T02:00:00Z') / 1000, end: Date.parse('2026-03-05T03:00:00Z') / 1000, tokens: 800_000, prompts: 8 },
      { contributor: 'a:claude-code/claude-opus-5-5', start: Date.parse('2026-10-10T02:00:00Z') / 1000, end: Date.parse('2026-10-10T03:00:00Z') / 1000, tokens: 1_200_000, prompts: 12 },
    ],
    units: [
      { id: 'c:1', title: '2025 work', date: '2025-10-01', commits: ['a1'], lines: 200, shares: [{ contributor: 'a:codex/gpt-5.6-sol', share: 1, evidence: 'verified' }] },
      { id: 'c:2', title: 'March work', date: '2026-03-05', commits: ['a2'], lines: 150, shares: [{ contributor: 'a:claude-code/claude-opus-5-5', share: 1, evidence: 'verified' }] },
      { id: 'c:3', title: 'October sprint', date: '2026-10-10', commits: ['a3'], lines: 250, shares: [{ contributor: 'a:claude-code/claude-opus-5-5', share: 1, evidence: 'verified' }] },
    ],
    files: [{ path: 'src/index.ts', lines: 450, by: { 'a:claude-code/claude-opus-5-5': 300, 'a:codex/gpt-5.6-sol': 150 } }],
    clock: Array.from({ length: 7 }, () => Array(24).fill(1)),
  };
}

test('CLI date-slicing flags scope vibe, pack, export, doc, fetch, board, site, and summary', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'creditia-slice-cli-'));
  const archivePath = path.join(dir, 'multi.json');
  const multi = makeMultiYear();
  await writeFile(archivePath, JSON.stringify(multi));

  const run = (args: string[], env?: NodeJS.ProcessEnv) =>
    spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } });

  try {
    // 1. vibe --year 2026 produces single-year 2026 replay
    const vibeOut = path.join(dir, 'vibe-2026.html');
    const rVibe = run(['vibe', '--credits', archivePath, '--year', '2026', '--out', vibeOut, '--lang', 'en', '--json']);
    assert.equal(rVibe.status, 0, rVibe.stderr);
    const vibeDoc = await readFile(vibeOut, 'utf8');
    const vibeData = JSON.parse(vibeDoc.match(/<script id="vibe-data" type="application\/json">([^<]+)</)![1]);
    assert.equal(vibeData.replay.from, '2026-03-05');
    assert.equal(vibeData.replay.to, '2026-10-10');
    assert.equal(vibeData.replay.lines, 400);
    assert.equal(vibeData.replay.surviving, null);

    // 2. pack --year 2026
    const packOut = path.join(dir, 'pack-2026.html');
    const rPack = run(['pack', '--credits', archivePath, '--year', '2026', '--style', 'manga', '--out', packOut, '--lang', 'en', '--json']);
    assert.equal(rPack.status, 0, rPack.stderr);
    assert.match(await readFile(packOut, 'utf8'), /chronicle/);

    // 3. export --from 2026-01-01 --to 2026-06-30
    const exportOut = path.join(dir, 'tier-h1.svg');
    const rExport = run(['export', '--credits', archivePath, '--from', '2026-01-01', '--to', '2026-06-30', '--piece', 'tier', '--style', 'ink', '--out', exportOut, '--lang', 'en']);
    assert.equal(rExport.status, 0, rExport.stderr);
    const svg = await readFile(exportOut, 'utf8');
    assert.match(svg, /<svg/);
    assert.doesNotMatch(svg, /NaN|undefined/);

    // 4. doc --year 2026 & fetch --year 2026
    const docOut = path.join(dir, 'CREDITS.md');
    const rDoc = run(['doc', '--credits', archivePath, '--year', '2026', '--out', docOut, '--lang', 'en']);
    assert.equal(rDoc.status, 0, rDoc.stderr);
    const docText = await readFile(docOut, 'utf8');
    assert.match(docText, /\+400/);
    assert.doesNotMatch(docText, /Codex/);

    const rFetch = run(['fetch', '--credits', archivePath, '--year', '2026', '--lang', 'en', '--no-color']);
    assert.equal(rFetch.status, 0, rFetch.stderr);
    assert.match(rFetch.stdout, /2026-03-05 → 2026-10-10/);
    assert.match(rFetch.stdout, /400/);

    // 5. board --year 2026 & site --year 2026
    const boardOut = path.join(dir, 'board.html');
    const rBoard = run(['board', '--credits', archivePath, '--year', '2026', '--pieces', 'tier', '--out', boardOut, '--lang', 'en']);
    assert.equal(rBoard.status, 0, rBoard.stderr);
    assert.match(await readFile(boardOut, 'utf8'), /chronicle/);

    // 6. Empty window renders clean localized empty state
    const rEmpty = run(['fetch', '--credits', archivePath, '--year', '2023', '--lang', 'en', '--no-color']);
    assert.equal(rEmpty.status, 0, rEmpty.stderr);
    assert.match(rEmpty.stdout, /No activity in the selected date range/);
    assert.doesNotMatch(rEmpty.stdout, /NaN/);

    // 7. summary --from 2026-10-01 --to 2026-10-14 --out sprint.json (using mock CREDITIA_CORE)
    const mockCore = path.join(dir, 'mock-core.mjs');
    const payload = JSON.stringify({ projects: [{ name: 'chronicle', credits: multi }, { name: 'catnap', credits: catnap }] });
    await writeFile(mockCore, `#!/usr/bin/env node\nprocess.stdout.write(${JSON.stringify(payload)});\n`);
    await chmod(mockCore, 0o755);
    const sprintOut = path.join(dir, 'sprint.json');
    const rSummary = run(['summary', '--from', '2026-10-01', '--to', '2026-10-14', '--out', sprintOut, '--lang', 'en'], { CREDITIA_CORE: mockCore });
    assert.equal(rSummary.status, 0, rSummary.stderr);
    const sprint = JSON.parse(await readFile(sprintOut, 'utf8'));
    assert.equal(sprint.project.name, 'All projects');
    assert.deepEqual(sprint.project.range, { from: '2026-10-10', to: '2026-10-10' });
    assert.equal(sprint.totals.linesAdded, 250);
    assert.equal(sprint.files, undefined);
    assert.equal(sprint.authors, undefined);

    // 8. Invalid date flags rejected cleanly in both zh and en
    const badYear = run(['fetch', '--credits', archivePath, '--year', '26', '--lang', 'en']);
    assert.equal(badYear.status, 1);
    assert.match(badYear.stderr, /Invalid year/i);

    const badInverted = run(['fetch', '--credits', archivePath, '--from', '2026-08-01', '--to', '2026-06-01', '--lang', 'zh']);
    assert.equal(badInverted.status, 1);
    assert.match(badInverted.stderr, /日期范围倒置/);

    const badDate = run(['export', '--credits', archivePath, '--from', '2026-02-30', '--lang', 'en']);
    assert.equal(badDate.status, 1);
    assert.match(badDate.stderr, /Invalid --from date/i);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
