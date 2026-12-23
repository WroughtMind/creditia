import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATS, CAT_NAMES, DEFAULT_PROJECT_NAME, RISK_NAMES, check, redact } from '../src/privacy.ts';
import { buildModel } from '../src/data.ts';
import { styleById } from '../src/styles/index.ts';
import { mosaic, clock, lanes } from '../src/pieces/charts.ts';
import { codemap } from '../src/pieces/map.ts';
import { persona, tcg } from '../src/pieces/collectibles.ts';
import { buildReplay } from '../src/vibe/archive.ts';
import { posterIds, posterSvg } from '../src/vibe/posters.ts';
import { highlights, personas, toys, type ToyArt } from '../src/vibe/story.ts';

const dummyArt = Object.fromEntries(toys.map((id) => [id, 'data:image/png;base64,iVBORw0KGgo='])) as ToyArt;

const sensitiveArchive = {
  schemaVersion: 0,
  project: {
    name: 'client-secret-ops@corp.internal',
    author: 'Alice Secret',
    repos: ['https://alice:topsecret@git.corp.internal/acme/client-secret-ops.git'],
    range: { from: '2026-09-01', to: '2026-09-10' },
  },
  totals: { commits: 12, units: 2, linesAdded: 420, linesSurviving: 380, days: 4, tokens: 120000, sessions: 3 },
  contributors: [
    { id: 'h:alice', kind: 'human', name: 'Alice Secret' },
    { id: 'a:claude-code/claude-sonnet-4-5', kind: 'agent', harness: 'claude-code', model: 'claude-sonnet-4-5' },
    { id: 'a:codex/gpt-5-codex', kind: 'agent', harness: 'codex', model: 'gpt-5-codex' },
  ],
  authors: [{ id: 'h:alice', name: 'Alice Secret', me: true, linesAdded: 420, by: { 'a:claude-code/claude-sonnet-4-5': 300, 'a:codex/gpt-5-codex': 80, 'h:alice': 40 } }],
  directors: [{ id: 'h:alice', name: 'Alice Secret' }],
  breakdown: [
    { contributor: 'a:claude-code/claude-sonnet-4-5', linesAdded: 300, linesSurviving: 280 },
    { contributor: 'a:codex/gpt-5-codex', linesAdded: 80, linesSurviving: 70 },
    { contributor: 'h:alice', linesAdded: 40, linesSurviving: 30 },
  ],
  units: [
    { id: 'pr:9', title: 'Rotate prod sk-ant-abcdefghijklmnopqrstuvwx key', commits: ['abcdef123456'], date: '2026-09-05', lines: 250 },
    { id: 'c:2', title: 'Fix /Users/alice/private-repo/config.ts', commits: ['9876543210ab'], date: '2026-09-06', lines: 170 },
  ],
  files: [
    { path: 'src/billing/secret-ledger.ts', lines: 180, by: { 'a:claude-code/claude-sonnet-4-5': 120, 'a:codex/gpt-5-codex': 60 } },
    { path: 'src/auth/internal-sso.ts', lines: 140, by: { 'a:claude-code/claude-sonnet-4-5': 100, 'h:alice': 40 } },
    { path: 'src/ops/deploy-prod.ts', lines: 100, by: { 'a:claude-code/claude-sonnet-4-5': 80, 'a:codex/gpt-5-codex': 20 } },
  ],
  days: [
    { date: '2026-09-01', by: { 'a:claude-code/claude-sonnet-4-5': 150 } },
    { date: '2026-09-02', by: { 'a:claude-code/claude-sonnet-4-5': 150, 'a:codex/gpt-5-codex': 80 } },
  ],
  sessions: [
    { contributor: 'a:claude-code/claude-sonnet-4-5', start: 1788224400, end: 1788228000, tokens: 80000, prompts: 5 },
    { contributor: 'a:codex/gpt-5-codex', start: 1788310800, end: 1788314400, tokens: 40000, prompts: 3 },
  ],
  clock: Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => (d === 1 && h === 3 ? 7 : 0))),
};

test('check() scans project.name under project category rather than titles and exposes bilingual labels', () => {
  assert.ok(CATS.includes('project'));
  for (const cat of CATS) {
    assert.equal(CAT_NAMES[cat].length, 2);
    assert.ok(CAT_NAMES[cat][0] && CAT_NAMES[cat][1]);
  }
  assert.ok(RISK_NAMES.email[0] && RISK_NAMES.email[1]);

  const rep = check(sensitiveArchive);
  assert.equal(rep.cats.project.n, 1);
  assert.deepEqual(rep.cats.project.samples, ['client-secret-ops@corp.internal']);
  const projectRisks = rep.risks.filter((r) => r.cat === 'project');
  assert.equal(projectRisks.length, 1);
  assert.equal(projectRisks[0].kind, 'email');
  assert.ok(!rep.risks.some((r) => r.cat === 'titles' && r.text.includes('client-secret-ops@corp.internal')));
});

test('redact() replaces project.name with placeholder or custom alias without mutating input and clears project risks', () => {
  const hiddenEn = redact(sensitiveArchive, new Set(['project']), { lang: 'en' });
  assert.equal(hiddenEn.project.name, DEFAULT_PROJECT_NAME.en);
  assert.equal(sensitiveArchive.project.name, 'client-secret-ops@corp.internal');
  assert.equal(check(hiddenEn).cats.project.n, 0);
  assert.equal(check(hiddenEn).risks.filter((r) => r.cat === 'project').length, 0);

  const hiddenZh = redact(sensitiveArchive, new Set(['project']), { lang: 'zh' });
  assert.equal(hiddenZh.project.name, DEFAULT_PROJECT_NAME.zh);
  assert.equal(check(hiddenZh).cats.project.n, 0);

  const aliased = redact(sensitiveArchive, new Set(), { projectName: 'Internal API' });
  assert.equal(aliased.project.name, 'Internal API');
  assert.equal(check(aliased).risks.filter((r) => r.cat === 'project').length, 0);

  const full = redact(sensitiveArchive, new Set(CATS), { projectName: 'Internal API', lang: 'en' });
  assert.equal(check(full).risks.length, 0);
  assert.equal(full.project.author, undefined);
  assert.equal(full.project.repos, undefined);
  assert.equal(full.sessions, undefined);
  assert.equal(full.clock, undefined);
});

test('renderers cleanly handle fully redacted archives without leaking sensitive fields', () => {
  const redacted = redact(sensitiveArchive, new Set(['project', 'titles', 'paths', 'people', 'hours', 'repos']), {
    projectName: 'Internal API',
    lang: 'en',
  });

  const replay = buildReplay(redacted, false);
  assert.equal(replay.name, 'Internal API');
  assert.deepEqual(replay.directors, []);
  assert.deepEqual(replay.humans, []);
  assert.equal(replay.peak, null);
  assert.equal(replay.roll.lastStop, null);
  assert.equal(replay.shared?.path, '');

  const posterOutputs = posterIds.map((id) => posterSvg(replay, 'en', id, dummyArt)).join('\n');
  const storyOutput = JSON.stringify({ traits: personas(replay, 'en'), highlights: highlights(replay, 'en') });

  const model = buildModel(redacted, { lang: 'en', named: false, sign: '' });
  const style = styleById('ink')!;
  const mosaicScene = mosaic(model, style, {});
  const mapScene = codemap(model, style, {});
  const personaScene = persona(model, style, {});
  const tcgScene = tcg(model, style, {});
  assert.ok(mosaicScene && mapScene && personaScene && tcgScene);
  assert.equal(clock(model, style, {}), null);
  assert.equal(lanes(model, style, {}), null);

  const rendered = [
    posterOutputs,
    storyOutput,
    mosaicScene.toString(),
    JSON.stringify(mosaicScene.hits),
    mapScene.toString(),
    JSON.stringify(mapScene.hits),
    personaScene.toString(),
    tcgScene.toString(),
  ].join('\n');

  assert.ok(rendered.includes('Internal API'));
  for (const forbidden of [
    'client-secret-ops',
    'corp.internal',
    'Alice Secret',
    'Rotate prod',
    'secret-ledger.ts',
    'internal-sso.ts',
    'deploy-prod.ts',
    'private-repo',
    '03:00',
  ]) {
    assert.ok(!rendered.includes(forbidden), `Redacted output should not contain ${forbidden}`);
  }
});
