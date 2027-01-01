import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildModel } from '../src/data.ts';
import { PERSONA_REGISTRY } from '../src/persona.ts';
import { resolvePersona } from '../src/pieces/collectible-facts.ts';
import { collectibleMedia } from '../src/pieces/collectible-media.ts';
import { buildReplay } from '../src/vibe/archive.ts';
import { headline, personas, toys } from '../src/vibe/story.ts';

const load = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const creditia = load('../../../credits.json');
const catnap = load('../fixtures/catnap.json');

const base = { project: { name: 'Contract Fixture' } };
const contributors = (pairs: [string, string][]) =>
  pairs.map(([harness, model]) => ({ id: `a:${harness}/${model}`, kind: 'agent', harness, model, roles: ['author'] }));
const clock = (night: number, midday: number) => [
  Array.from({ length: 24 }, (_, h) => (h === 3 ? night : h === 12 ? midday : 0)),
];
const days = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ date: `2026-03-${String(i + 1).padStart(2, '0')}`, by: {} }));

const edgeFixtures: readonly [string, string, Record<string, unknown>][] = [
  ['credits.json', 'conductor', creditia],
  ['catnap.json', 'conductor', catnap],
  ['sparse archive', 'opening', base],
  ['conductor via 4 models across 2 tools', 'conductor', { ...base, contributors: contributors([['a', 'm1'], ['a', 'm2'], ['b', 'm3'], ['b', 'm4']]), clock: clock(5, 0) }],
  ['conductor via 3 tools sharing one model', 'conductor', { ...base, contributors: contributors([['a', 'same'], ['b', 'same'], ['c', 'same']]) }],
  ['night via peak < 6', 'night', { ...base, clock: clock(4, 1) }],
  ['night via 25% night share', 'night', { ...base, clock: clock(1, 3), totals: { tokens: 5e8 } }],
  ['below 25% night share falls through to opening', 'opening', { ...base, clock: clock(1, 4) }],
  ['edict via sessions denominator at 250 lines/session', 'edict', { ...base, totals: { linesAdded: 500, sessions: 2, tokens: 5e8 } }],
  ['edict via prompts denominator at 250 lines/prompt', 'edict', { ...base, totals: { linesAdded: 500, sessions: 10 }, human: { prompts: 2 } }],
  ['burner at 500M tokens when just below edict threshold', 'burner', { ...base, totals: { linesAdded: 499, sessions: 1, tokens: 5e8 }, human: { prompts: 2 } }],
  ['below 500M tokens falls through to opening', 'opening', { ...base, totals: { tokens: 5e8 - 1 } }],
  ['duet via shared file with model ids', 'duet', {
    ...base,
    contributors: contributors([['a', '1'], ['b', '2']]),
    breakdown: [{ contributor: 'a:a/1', linesAdded: 20 }, { contributor: 'a:b/2', linesAdded: 20 }],
    files: [{ path: 'src/app.ts', lines: 8, by: { 'a:a/1': 6, 'a:b/2': 2 } }],
  }],
  ['duet via shared file with bare tool ids', 'duet', {
    ...base,
    contributors: contributors([['claude-code', 'claude-opus-5-5'], ['codex', 'gpt-5']]),
    breakdown: [{ contributor: 'a:claude-code/claude-opus-5-5', linesAdded: 20 }, { contributor: 'a:codex/gpt-5', linesAdded: 20 }],
    files: [{ path: 'src/app.ts', lines: 10, by: { 'claude-code': 6, codex: 4 } }],
  }],
  ['duet via no-files >=10% share fallback', 'duet', {
    ...base,
    contributors: contributors([['a', '1'], ['b', '2']]),
    breakdown: [{ contributor: 'a:a/1', linesAdded: 20 }, { contributor: 'a:b/2', linesAdded: 20 }],
  }],
  ['separate files with two equal tools falls through to opening', 'opening', {
    ...base,
    contributors: contributors([['a', '1'], ['b', '2']]),
    breakdown: [{ contributor: 'a:a/1', linesAdded: 20 }, { contributor: 'a:b/2', linesAdded: 20 }],
    files: [{ path: 'a.ts', lines: 20, by: { a: 20 } }, { path: 'b.ts', lines: 20, by: { b: 20 } }],
  }],
  ['finisher via 7-day streak', 'finisher', { ...base, days: days(7) }],
  ['autopilot via >=200 lines and >=85% AI share', 'autopilot', {
    ...base,
    contributors: [{ id: 'a:codex/gpt-5', kind: 'agent', harness: 'codex', model: 'gpt-5' }, { id: 'h:dev', kind: 'human', name: 'Dev' }],
    breakdown: [{ contributor: 'a:codex/gpt-5', linesAdded: 170 }, { contributor: 'h:dev', linesAdded: 30 }],
  }],
  ['favorite when below 85% AI share with single tool', 'favorite', {
    ...base,
    contributors: [{ id: 'a:codex/gpt-5', kind: 'agent', harness: 'codex', model: 'gpt-5' }, { id: 'h:dev', kind: 'human', name: 'Dev' }],
    breakdown: [{ contributor: 'a:codex/gpt-5', linesAdded: 169 }, { contributor: 'h:dev', linesAdded: 31 }],
  }],
  ['bots and reviewer-only agents do not trigger conductor or duet', 'favorite', {
    ...base,
    contributors: [
      { id: 'a:codex/gpt-5', kind: 'agent', harness: 'codex', model: 'gpt-5', roles: ['author'] },
      { id: 'a:codex/auto-review', kind: 'agent', harness: 'codex', model: 'auto-review', roles: ['reviewer'] },
      { id: 'a:claude-code/reviewer', kind: 'agent', harness: 'claude-code', model: 'claude-4', roles: ['reviewer'] },
      { id: 'a:cursor/reviewer', kind: 'agent', harness: 'cursor', model: 'composer-2', roles: ['reviewer'] },
      { id: 'a:dependabot', kind: 'bot', harness: 'dependabot' },
    ],
    breakdown: [{ contributor: 'a:codex/gpt-5', linesAdded: 50 }, { contributor: 'a:dependabot', linesAdded: 500 }],
  }],
];

test('collectible resolvePersona and Vibe Replay headline agree across all archives and edge cases', () => {
  for (const [label, expectedId, raw] of edgeFixtures) {
    const replay = buildReplay(raw);
    for (const lang of ['zh', 'en'] as const) {
      const collectible = resolvePersona(buildModel(raw, { lang }));
      const vibe = headline(replay, lang);
      assert.equal(vibe.id, expectedId, `${label} (${lang}): expected persona id ${expectedId}, got ${vibe.id}`);
      assert.equal(collectible.title, vibe.title, `${label} (${lang}): title mismatch (${collectible.title} !== ${vibe.title})`);
      assert.ok(Object.hasOwn(collectibleMedia, collectible.toy), `${label}: invalid collectible toy ${collectible.toy}`);
      assert.ok(toys.includes(vibe.toy), `${label}: invalid vibe toy ${vibe.toy}`);
      assert.doesNotMatch(vibe.reason, /\b(?:NaN|undefined|Infinity)\b/);
    }
  }
});

test('every canonical persona in the registry maps to valid collectible and vibe assets', () => {
  for (const def of Object.values(PERSONA_REGISTRY)) {
    assert.ok(Object.hasOwn(collectibleMedia, def.collectibleToy), `${def.id} -> ${def.collectibleToy}`);
    assert.ok(toys.includes(def.vibeToy), `${def.id} -> ${def.vibeToy}`);
    assert.ok(def.zh && def.en && def.zh !== def.en);
  }
});

test('credits.json and catnap.json keep multi-trait stickers while sharing primary persona', () => {
  for (const raw of [creditia, catnap]) {
    const replay = buildReplay(raw);
    const traits = personas(replay, 'en');
    assert.ok(traits.length > 1);
    assert.equal(traits[0].id, 'conductor');
    assert.equal(traits[0].title, resolvePersona(buildModel(raw, { lang: 'en' })).title);
  }
});
