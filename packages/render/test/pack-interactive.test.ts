import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildModel, raster, styleById } from '../src/index.ts';
import { mergeCredits } from '../src/merge.ts';
import { collectorPack, packDocument, PACK_PIECES } from '../src/pack.ts';
import { passportPages } from '../src/pieces/passport.ts';

const catnap = JSON.parse(readFileSync(new URL('../fixtures/catnap.json', import.meta.url), 'utf8'));
const creditia = JSON.parse(readFileSync(new URL('../../../credits.json', import.meta.url), 'utf8'));
const manga = styleById('manga')!;
const ink = (svg: string) => svg.replace(/<[^>]+>/g, '');

test('single-project collectorPack preserves 4 cards + 7 stickers, adds vinyl interactive data, and omits passport', () => {
  const m = buildModel(catnap, { lang: 'zh' });
  const pack = collectorPack(m, manga);
  assert.deepEqual(pack.cards.map(c => c.id), [...PACK_PIECES]);
  assert.equal(pack.stickers.length, 7);
  assert.equal(pack.passport, undefined);
  assert.ok(pack.vinyl);
  assert.equal(pack.vinyl.w, 600);
  assert.equal(pack.vinyl.h, 600);
  assert.doesNotMatch(pack.vinyl.discSvg, /\b(?:NaN|undefined|Infinity)\b/);
  assert.ok(pack.vinyl.sideA.tracks.length >= 1);
  assert.ok(pack.vinyl.sideB.tracks.length >= 4);
  const disc = raster.rgba(pack.vinyl.discSvg, 200);
  assert.equal(disc.data[3], 0, 'vinyl disc corners are transparent');
  assert.equal(disc.data[4 * ((disc.h >> 1) * disc.w + (disc.w >> 1)) + 3], 255, 'vinyl disc center is opaque');
});

test('vinylInteractive respects named: false privacy flag', () => {
  const raw = {
    project: { name: 'SecretLab' },
    directors: [{ name: 'Alice Private' }],
    contributors: [{ id: 'h:1', kind: 'human', name: 'Bob Private' }, { id: 'a:codex/gpt', kind: 'agent', harness: 'codex', model: 'gpt' }],
    breakdown: [{ contributor: 'a:codex/gpt', linesAdded: 120 }],
  };
  const pack = collectorPack(buildModel(raw, { lang: 'en', named: false }), manga);
  const serialized = JSON.stringify(pack.vinyl);
  assert.doesNotMatch(serialized, /Alice Private|Bob Private/);
});

test('multi-project merge generates Annual Passport zine with pagination (up to 4 projects per visa page)', () => {
  const projectDefs = [
    { name: 'catnap', from: '2025-01-04', to: '2025-04-12', lines: 12400, commits: 142 },
    { name: 'creditia', from: '2025-03-01', to: '2025-09-20', lines: 38900, commits: 318 },
    { name: 'super-long-monorepo-workspace-orchestrator-platform-v2', from: '2025-05-10', to: '2025-10-05', lines: 8450, commits: 64 },
    { name: 'nebula-ui', from: '2025-06-15', to: '2025-11-01', lines: 5120, commits: 49 },
    { name: '星尘引擎工具链年度归档项目', from: '2025-08-01', to: '2025-12-20', lines: 22100, commits: 185 },
  ];
  const parts = projectDefs.map(def => {
    const clone = structuredClone(catnap);
    clone.project = { name: def.name, range: { from: def.from, to: def.to } };
    clone.totals = { ...clone.totals, linesAdded: def.lines, commits: def.commits };
    return { name: def.name, raw: clone };
  });
  const merged = mergeCredits(parts, 'zh');
  const m = buildModel(merged, { lang: 'zh' });
  const pack = collectorPack(m, manga);

  assert.equal(pack.cards.length, 5);
  assert.equal(pack.cards[4]!.id, 'passport');
  assert.ok(pack.passport);
  // Cover + ceil(5 / 4) = 3 pages
  assert.equal(pack.passport.pages.length, 3);
  assert.deepEqual(pack.passport.pages.map(p => p.id), ['passport-cover', 'passport-page-1', 'passport-page-2']);

  const allVisaText = pack.passport.pages.slice(1).map(p => ink(p.svg)).join('\n');
  for (const def of projectDefs) {
    assert.ok(allVisaText.includes(def.from), 'missing start date ' + def.from);
    assert.ok(allVisaText.includes(def.to), 'missing end date ' + def.to);
    assert.ok(allVisaText.includes(def.lines.toLocaleString('en-US')), 'missing lines ' + def.lines);
    assert.ok(allVisaText.includes(String(def.commits)), 'missing commits ' + def.commits);
  }
  for (const page of pack.passport.pages) {
    assert.doesNotMatch(page.svg, /\b(?:NaN|undefined|Infinity)\b/);
    const png = raster.png(page.svg, 240);
    assert.ok(png.byteLength > 2000, page.id + ' rasterizes to valid PNG');
  }
});

test('passportPages returns null for single-project archives and works for 2-project merges in both locales', () => {
  assert.equal(passportPages(buildModel(catnap), manga), null);
  const merged = mergeCredits([{ name: 'catnap', raw: catnap }, { name: 'creditia', raw: creditia }], 'en');
  const pages = passportPages(buildModel(merged, { lang: 'en' }), manga);
  assert.ok(pages);
  assert.equal(pages.length, 2); // cover + 1 visa page
});

test('offline packDocument never embeds raw credits.json paths or private commit titles', () => {
  const sensitive = structuredClone(catnap);
  sensitive.files = [{ path: '/Users/secret/private-key-loader.ts', lines: 100, by: { 'a:codex': 100 } }];
  sensitive.units = [{ id: 'c:99', title: 'rotate sk-secret-token-xyz987654', commits: ['deadbeef'] }];
  const merged = mergeCredits([{ name: 'alpha', raw: sensitive }, { name: 'beta', raw: creditia }], 'en');
  const pack = collectorPack(buildModel(merged, { lang: 'en', named: false }), manga);
  const html = packDocument(pack, {
    html: '<!doctype html><html lang="@@LANG@@"><head><title>@@TITLE@@</title><style>@@CSS@@</style></head><body>@@MARK@@<script id="pack-data" type="application/json">@@DATA@@</script><script>@@ZIP@@</script><script>@@SCRIPT@@</script></body></html>',
    css: '',
    script: '',
    zip: '',
  });
  assert.doesNotMatch(html, /private-key-loader|sk-secret-token-xyz987654|\/Users\/secret/);
});
