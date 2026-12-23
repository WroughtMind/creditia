import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  availableYears,
  buildModel,
  formatWindowLabel,
  isSubWindow,
  isValidDate,
  isValidYear,
  parseDateWindow,
  sliceCredits,
} from '../src/index.ts';
import { mergeCredits } from '../src/merge.ts';
import { buildReplay } from '../src/vibe/archive.ts';
import { posterIds, posterSvg } from '../src/vibe/posters.ts';
import { highlights, toys, type ToyArt } from '../src/vibe/story.ts';
import { creditsBlock, fetchSegs } from '../src/text.ts';

const catnap = JSON.parse(readFileSync(new URL('../fixtures/catnap.json', import.meta.url), 'utf8'));
const art = Object.fromEntries(
  toys.map((toy) => [toy, 'data:image/png;base64,' + readFileSync(new URL(`../src/vibe/assets/${toy}.png`, import.meta.url)).toString('base64')]),
) as ToyArt;

function multiYearArchive() {
  return {
    schemaVersion: 0,
    project: { name: 'atlas', repos: ['github.com/example/atlas'], range: { from: '2025-11-10', to: '2026-06-20' } },
    generatedAt: '2026-06-21T00:00:00Z',
    tzOffset: 8 * 3600,
    level: 'standard',
    versions: [
      { tag: 'v1.0.0', date: '2025-12-01' },
      { tag: 'v2.0.0', date: '2026-03-15' },
    ],
    coverage: [
      { name: '2025-11', from: '2025-11-10', to: '2026-02-28', best: 'declared', verifiedShare: 0.4 },
      { name: '2026-03', from: '2026-03-01', to: '2026-06-20', best: 'verified', verifiedShare: 0.9 },
    ],
    contributors: [
      { id: 'a:claude-code/claude-opus-5-5', kind: 'agent', harness: 'claude-code', model: 'claude-opus-5-5', roles: ['author'] },
      { id: 'a:codex/gpt-5.6-sol', kind: 'agent', harness: 'codex', model: 'gpt-5.6-sol', roles: ['author'] },
      { id: 'a:cursor/composer-2', kind: 'agent', harness: 'cursor', model: 'composer-2', roles: ['author'] },
      { id: 'h:lin', kind: 'human', name: 'Lin', roles: ['author'] },
    ],
    totals: {
      commits: 5,
      units: 3,
      linesAdded: 1000,
      linesSurviving: 720,
      linesWritten: 1500,
      tokens: 9_000_000,
      sessions: 3,
      days: 3,
      binaryFiles: 12,
    },
    breakdown: [
      { contributor: 'a:claude-code/claude-opus-5-5', linesAdded: 400, linesSurviving: 300 },
      { contributor: 'a:codex/gpt-5.6-sol', linesAdded: 350, linesSurviving: 260 },
      { contributor: 'a:cursor/composer-2', linesAdded: 250, linesSurviving: 160 },
    ],
    authors: [
      { id: 'h:lin', name: 'Lin', me: true, linesAdded: 1000, by: { 'a:claude-code/claude-opus-5-5': 400 } },
    ],
    human: { prompts: 90, plans: 12, reviews: 5, tabAssistedLines: 30, agentReviews: 4 },
    timeline: [
      { week: '2025-W46', byContributor: { 'a:cursor/composer-2': 250 } },
      { week: '2026-W03', byContributor: { 'a:claude-code/claude-opus-5-5': 400 } },
      { week: '2026-W25', byContributor: { 'a:codex/gpt-5.6-sol': 350 } },
    ],
    days: [
      { date: '2025-11-10', by: { 'a:cursor/composer-2': 250 } },
      { date: '2026-01-15', by: { 'a:claude-code/claude-opus-5-5': 400 } },
      { date: '2026-06-20', by: { 'a:codex/gpt-5.6-sol': 350 } },
    ],
    clock: Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => (d === 0 && h === 14 ? 5 : 0))),
    files: [{ path: 'src/app.ts', lines: 720, by: { 'a:claude-code/claude-opus-5-5': 400, 'a:codex/gpt-5.6-sol': 320 } }],
    sessions: [
      // 2025-11-10 10:00 +08:00
      { contributor: 'a:cursor/composer-2', start: Date.parse('2025-11-10T02:00:00Z') / 1000, end: Date.parse('2025-11-10T03:00:00Z') / 1000, tokens: 2_000_000, prompts: 20 },
      // 2026-01-15 02:30 +08:00 (2026-01-14T18:30Z)
      { contributor: 'a:claude-code/claude-opus-5-5', start: Date.parse('2026-01-14T18:30:00Z') / 1000, end: Date.parse('2026-01-14T19:15:00Z') / 1000, tokens: 4_000_000, prompts: 35 },
      // 2026-06-20 02:45 +08:00 (2026-06-19T18:45Z)
      { contributor: 'a:codex/gpt-5.6-sol', start: Date.parse('2026-06-19T18:45:00Z') / 1000, end: Date.parse('2026-06-19T19:30:00Z') / 1000, tokens: 3_000_000, prompts: 35 },
    ],
    units: [
      { id: 'pr:1', title: 'Initial setup', date: '2025-11-10', version: 'v1.0.0', commits: ['c1'], lines: 250, shares: [{ contributor: 'a:cursor/composer-2', share: 1, evidence: 'verified' }] },
      { id: 'pr:2', title: 'Core engine', date: '2026-01-15', version: 'v2.0.0', commits: ['c2', 'c3'], lines: 400, shares: [{ contributor: 'a:claude-code/claude-opus-5-5', share: 1, evidence: 'verified' }] },
      { id: 'pr:3', title: 'Polish', date: '2026-06-20', version: null, commits: ['c4', 'c5'], lines: 350, shares: [{ contributor: 'a:codex/gpt-5.6-sol', share: 1, evidence: 'verified' }] },
    ],
  };
}

test('single-year slicing recomputes dated metrics and omits lifetime-only fields', () => {
  const raw = multiYearArchive();
  assert.deepEqual(availableYears(raw), ['2026', '2025']);
  assert.equal(isSubWindow(raw, { from: '2026-01-01', to: '2026-12-31' }), true);
  assert.equal(isSubWindow(raw, { from: '2025-01-01', to: '2026-12-31' }), false);

  const sliced = sliceCredits(raw, { from: '2026-01-01', to: '2026-12-31' });
  assert.deepEqual(sliced.project.range, { from: '2026-01-15', to: '2026-06-20' });
  assert.equal(sliced.days.length, 2);
  assert.equal(sliced.timeline.length, 2);
  assert.equal(sliced.sessions.length, 2);
  assert.equal(sliced.units.length, 2);
  assert.deepEqual(sliced.versions, [{ tag: 'v2.0.0', date: '2026-03-15' }]);
  assert.deepEqual(sliced.coverage.map((c: any) => [c.from, c.to]), [['2026-01-01', '2026-02-28'], ['2026-03-01', '2026-06-20']]);
  assert.deepEqual(sliced.breakdown, [
    { contributor: 'a:claude-code/claude-opus-5-5', linesAdded: 400 },
    { contributor: 'a:codex/gpt-5.6-sol', linesAdded: 350 },
  ]);
  assert.deepEqual(sliced.totals, {
    linesAdded: 750,
    days: 2,
    units: 2,
    commits: 4,
    sessions: 2,
    tokens: 7_000_000,
  });
  assert.deepEqual(sliced.human, { prompts: 70 });
  // Lifetime-only fields must be omitted
  assert.equal(sliced.files, undefined);
  assert.equal(sliced.authors, undefined);
  assert.equal(sliced.clock, undefined);
  assert.equal(sliced.totals.linesSurviving, undefined);
  assert.equal(sliced.totals.linesWritten, undefined);
  assert.equal(sliced.totals.binaryFiles, undefined);
  // 2025-only contributor must not leak into 2026 slice
  assert.ok(!sliced.contributors.some((c: any) => c.id === 'a:cursor/composer-2'));
});

test('custom inclusive date boundaries and one-sided windows work accurately', () => {
  const raw = multiYearArchive();
  const exactDay = sliceCredits(raw, { from: '2026-01-15', to: '2026-01-15' });
  assert.deepEqual(exactDay.project.range, { from: '2026-01-15', to: '2026-01-15' });
  assert.equal(exactDay.totals.linesAdded, 400);
  assert.equal(exactDay.totals.commits, 2);
  assert.equal(exactDay.totals.sessions, 1);

  const fromOnly = sliceCredits(raw, { from: '2026-06-01' });
  assert.deepEqual(fromOnly.project.range, { from: '2026-06-20', to: '2026-06-20' });
  assert.equal(fromOnly.totals.linesAdded, 350);

  const toOnly = sliceCredits(raw, { to: '2025-12-31' });
  assert.deepEqual(toOnly.project.range, { from: '2025-11-10', to: '2025-12-01' });
  assert.equal(toOnly.versions.length, 1);
  assert.equal(toOnly.totals.linesAdded, 250);
});

test('sessions timezone offset determines local calendar date across UTC midnight', () => {
  // 2026-01-01T02:00:00Z is 2025-12-31 18:00 at -08:00, but 2026-01-01 10:00 at +08:00
  const ts = Date.parse('2026-01-01T02:00:00Z') / 1000;
  const base = {
    schemaVersion: 0,
    project: { name: 'tz-demo', range: { from: '2025-12-30', to: '2026-01-02' } },
    generatedAt: '2026-01-03T00:00:00Z',
    contributors: [{ id: 'a:codex/gpt-5.6-sol', kind: 'agent', harness: 'codex', model: 'gpt-5.6-sol', roles: ['author'] }],
    totals: { sessions: 1, tokens: 500, linesAdded: 0, days: 0, units: 0, commits: 0 },
    breakdown: [],
    days: [],
    units: [],
    sessions: [{ contributor: 'a:codex/gpt-5.6-sol', start: ts, end: ts + 600, tokens: 500, prompts: 3 }],
  };

  const pacific2025 = sliceCredits({ ...base, tzOffset: -8 * 3600 }, { from: '2025-01-01', to: '2025-12-31' });
  assert.equal(pacific2025.sessions.length, 1);
  assert.equal(pacific2025.totals.tokens, 500);
  assert.equal(pacific2025.human.prompts, 3);

  const pacific2026 = sliceCredits({ ...base, tzOffset: -8 * 3600 }, { from: '2026-01-01', to: '2026-12-31' });
  assert.equal(pacific2026.sessions.length, 0);
  assert.equal(pacific2026.totals.tokens, 0);

  const shanghai2026 = sliceCredits({ ...base, tzOffset: 8 * 3600 }, { from: '2026-01-01', to: '2026-12-31' });
  assert.equal(shanghai2026.sessions.length, 1);
});

test('buildReplay derives hourly activity from filtered sessions and keeps single-year range', () => {
  const raw = multiYearArchive();
  const full = buildReplay(raw);
  assert.equal(full.from.slice(0, 4), '2025');
  assert.equal(full.to.slice(0, 4), '2026');
  assert.equal(full.hoursSource, 'commits');
  assert.equal(full.peak, 14);

  const y2026 = buildReplay(raw, true, { from: '2026-01-01', to: '2026-12-31' });
  assert.equal(y2026.from.slice(0, 4), '2026');
  assert.equal(y2026.to.slice(0, 4), '2026');
  assert.equal(y2026.lines, 750);
  assert.equal(y2026.surviving, null);
  assert.equal(y2026.hoursSource, 'sessions');
  assert.equal(y2026.peak, 2); // Both 2026 sessions start at 02:xx +08:00
  assert.equal(y2026.hours[2], 2);
  assert.equal(y2026.modelCount, 2);
  const retainedCard = highlights(y2026, 'en').find((h) => h.label === 'Retained');
  assert.equal(retainedCard?.value, '—');

  // Without dated sessions in sub-window, hourly chart is omitted (peak === null)
  const noSessions = { ...raw, sessions: undefined };
  const rNoSessions = buildReplay(noSessions, true, { from: '2026-01-01', to: '2026-12-31' });
  assert.equal(rNoSessions.peak, null);
  assert.equal(rNoSessions.hoursSource, null);
});

test('empty date window produces clean localized empty states without NaN', () => {
  const raw = multiYearArchive();
  const emptySlice = sliceCredits(raw, { from: '2024-01-01', to: '2024-12-31' });
  assert.deepEqual(emptySlice.project.range, { from: '2024-01-01', to: '2024-12-31' });
  assert.equal(emptySlice.totals.linesAdded, 0);
  assert.equal(emptySlice.totals.commits, 0);
  assert.equal(emptySlice.totals.days, 0);

  const mZh = buildModel(emptySlice, { lang: 'zh' });
  const mEn = buildModel(emptySlice, { lang: 'en' });
  assert.match(creditsBlock(mZh), /所选时间范围内无活动记录/);
  assert.match(creditsBlock(mEn), /No activity in the selected date range/);
  assert.match(fetchSegs(mEn).map((l) => l.map((s) => s.text).join('')).join('\n'), /No activity in the selected date range/);

  const replay = buildReplay(emptySlice);
  assert.equal(replay.from, '2024-01-01');
  assert.equal(replay.to, '2024-12-31');
  assert.equal(replay.peak, null);
  for (const id of posterIds) {
    const svg = posterSvg(replay, 'en', id, art);
    assert.doesNotMatch(svg.replace(/data:image\/png;base64,[A-Za-z0-9+/=]+/g, ''), /NaN|undefined/);
  }
});

test('mergeCredits slices each project before aggregating and omits lifetime-only fields', () => {
  const a = multiYearArchive();
  const b = structuredClone(catnap);
  b.project.name = 'catnap';

  const merged = mergeCredits(
    [{ name: 'atlas', raw: a }, { name: 'catnap', raw: b }],
    'en',
    { from: '2026-06-01', to: '2026-06-30' },
  );
  assert.equal(merged.project.name, 'All projects');
  assert.ok(merged.project.range.from >= '2026-06-01');
  assert.ok(merged.project.range.to <= '2026-06-30');
  assert.equal(merged.files, undefined);
  assert.equal(merged.authors, undefined);
  assert.equal(merged.clock, undefined);
  assert.equal(merged.totals.linesSurviving, undefined);
  assert.equal(merged.totals.linesWritten, undefined);
  assert.equal(merged.totals.binaryFiles, undefined);
  // Atlas contributes 350 lines in June 2026 (on 2026-06-20)
  const atlasSummary = merged.projects.find((p: any) => p.name === 'atlas');
  assert.equal(atlasSummary.linesAdded, 350);
  // Catnap bare-tool days are normalized to agent lines (not misclassified as human)
  const model = buildModel(merged, { lang: 'en' });
  assert.ok(model.agents.length > 0);
  assert.ok(model.linesAdded > 350);
});

test('date window validation rejects invalid dates, years, combinations, and inverted ranges', () => {
  assert.equal(isValidDate('2026-02-28'), true);
  assert.equal(isValidDate('2026-02-30'), false);
  assert.equal(isValidDate('2026-13-01'), false);
  assert.equal(isValidDate('26-01-01'), false);
  assert.equal(isValidYear('2026'), true);
  assert.equal(isValidYear('26'), false);
  assert.equal(isValidYear('abcd'), false);

  assert.deepEqual(parseDateWindow({ year: '2026' }, 'en'), { from: '2026-01-01', to: '2026-12-31' });
  assert.equal(parseDateWindow({}, 'en'), null);
  assert.equal(formatWindowLabel(null, 'zh'), '全部时间');
  assert.equal(formatWindowLabel(null, 'en'), 'All time');
  assert.equal(formatWindowLabel({ from: '2026-01-01', to: '2026-12-31' }, 'en'), '2026');

  assert.throws(() => parseDateWindow({ year: '26' }, 'en'), /four-digit year/i);
  assert.throws(() => parseDateWindow({ year: '26' }, 'zh'), /四位年份/);
  assert.throws(() => parseDateWindow({ from: '2026-02-30' }, 'en'), /Invalid --from date/i);
  assert.throws(() => parseDateWindow({ to: '2026-99-01' }, 'zh'), /无效结束日期/);
  assert.throws(() => parseDateWindow({ from: '2026-07-01', to: '2026-06-01' }, 'en'), /Inverted date range/i);
  assert.throws(() => parseDateWindow({ from: '2026-07-01', to: '2026-06-01' }, 'zh'), /日期范围倒置/);
  assert.throws(() => parseDateWindow({ year: '2026', from: '2026-01-01' }, 'en'), /Cannot combine --year/i);
});
