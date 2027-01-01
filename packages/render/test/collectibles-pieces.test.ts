import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { art, buildModel, raster, STYLES, styleById } from '../src/index.ts';
import { CLASSIC_BOARD, V2_BOARD } from '../src/boards.ts';
import { BRIDGED, bridgeArt } from '../src/classic/bridge.ts';
import { themeById } from '../src/classic/themes.ts';
import { pieceName, pieceQ } from '../src/classic/catalog.ts';
import { facesOf, familiesIn } from '../src/fonts.ts';
import { individualStickers, resolvePersona, resolveRarity } from '../src/pieces/collectibles.ts';
import { collectibleMedia } from '../src/pieces/collectible-media.ts';
import { collectorPack, PACK_PIECES } from '../src/pack.ts';

const read = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const archives = [read('../../../credits.json'), read('../fixtures/catnap.json')];
const dimensions = { persona: [760, 960], stickers: [960, 1100], tcg: [740, 1040], vinyl: [1080, 740] };
const ink = (svg: string) => svg.replace(/<[^>]+>/g, '');

for (const raw of archives) {
  for (const lang of ['zh', 'en'] as const) {
    for (const look of ['manga', 'cyber', 'minimal', 'noir', 'pastel', 'cutout']) {
      test(raw.project.name + ' / ' + lang + ' / ' + look + ' prints all four collectibles', () => {
        const m = buildModel(raw, { lang }), st = styleById(look)!;
        for (const id of PACK_PIECES) {
          const a = art(id, m, st)!;
          assert.deepEqual([a.w, a.h], dimensions[id]);
          assert.doesNotMatch(a.svg, /\b(?:NaN|undefined|Infinity)\b|data:image\/webp/i);
          assert.match(a.svg, /<image\b[^>]+href="data:image\/png;base64,/);
          for (const match of a.svg.matchAll(/font-family="([^"]+)"/g)) {
            assert.ok(familiesIn(match[1]).every(f => facesOf(f).length), match[1]);
          }
          const pixels = raster.rgba(a.svg, a.w / 4);
          assert.deepEqual([pixels.w, pixels.h], [a.w / 4, a.h / 4]);
          const colors = new Set<number>();
          for (let i = 0; i < pixels.data.length; i += 4 * 7) {
            if (pixels.data[i + 3] > 200) colors.add((pixels.data[i] << 16) | (pixels.data[i + 1] << 8) | pixels.data[i + 2]);
          }
          assert.ok(colors.size > 100, id + ' contains detailed painted art');
          assert.ok(a.hits.length && a.hits.every(h => h.w > 0 && h.h > 0 && h.x >= 0 && h.y >= 0 && h.x + h.w <= a.w && h.y + h.h <= a.h));
        }
      });
    }
  }
}

test('the eight compact print assets are the exact PNGs embedded in the renderer', () => {
  assert.equal(Object.keys(collectibleMedia).length, 8);
  for (const [key, url] of Object.entries(collectibleMedia)) {
    const png = readFileSync(new URL('../assets/collectibles/' + key + '.png', import.meta.url));
    assert.equal(url, 'data:image/png;base64,' + png.toString('base64'));
    assert.equal(png.readUInt32BE(0), 0x89504e47);
    assert.ok(png.length <= 50_000);
    const expected = key === 'holo_core_art' ? [360, 240] : key === 'vinyl_disc' ? [320, 320] : [260, 260];
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], expected);
    if (key !== 'holo_core_art') assert.ok(png.includes(Buffer.from('tRNS')), key + ' has an alpha palette');
  }
});

test('real signal thresholds and their tie order choose all six toys', () => {
  const pick = (raw: object) => resolvePersona(buildModel(raw)).toy;
  const contributors = (pairs: [string, string][]) => pairs.map(([harness, model]) => ({ kind: 'agent', harness, model, id: 'a:' + harness + '/' + model }));
  const clock = (night: number, midday: number) => [Array.from({length: 24}, (_, i) => i === 3 ? night : i === 12 ? midday : 0)];
  assert.equal(pick({ contributors: contributors([['a','1'],['a','2'],['b','3'],['b','4']]), clock: clock(5, 0) }), 'council_crown');
  assert.equal(pick({ contributors: contributors([['a','same'],['b','same'],['c','same']]) }), 'council_crown');
  assert.equal(pick({ clock: clock(1, 3), totals: {tokens: 5e8} }), 'midnight_lamp');
  assert.equal(pick({ clock: clock(1, 4) }), 'resin_stamp');
  assert.equal(pick({ totals: {linesAdded: 500, sessions: 2, tokens: 5e8} }), 'edict_toy');
  assert.equal(pick({ totals: {linesAdded: 499, sessions: 1, tokens: 5e8}, human: {prompts: 2} }), 'token_furnace');
  assert.equal(pick({ totals: { tokens: 5e8 - 1 } }), 'resin_stamp');
  const agents = contributors([['a','1'], ['b','2']]);
  const two = { contributors: agents, breakdown: agents.map(c => ({contributor: c.id, linesAdded: 20})) };
  assert.equal(pick({ ...two, files: [{by: {'a:a/1': 6, 'a:b/2': 2}}] }), 'duo_controllers');
  assert.equal(pick({ ...two, files: [{by: {a: 20}}, {by: {b: 20}}] }), 'resin_stamp');
  assert.equal(pick(two), 'duo_controllers');
  assert.equal(pick({}), 'resin_stamp');
});

test('human and bot lines never become an AI partner or ensemble track, even when they dominate the archive', () => {
  const raw = {
    project: {name: 'Studio & Co.'}, directors: [{name: 'Rae Director'}],
    contributors: [{id:'h:human',kind:'human',name:'Sam Committer'}, {id:'a:codex/gpt',kind:'agent',harness:'codex',model:'gpt'},
      {id:'a:dependabot',kind:'bot',harness:'dependabot'}],
    breakdown: [{contributor:'h:human',linesAdded:700}, {contributor:'a:dependabot',linesAdded:250}, {contributor:'a:codex/gpt',linesAdded:50}],
  };
  for (const group of ['tool', 'model'] as const) {
    const m = buildModel(raw, {lang:'en', group}), st = styleById('minimal')!;
    for (const id of PACK_PIECES) {
      const a = art(id, m, st)!;
      assert.doesNotMatch(ink(a.svg), /Sam Committer|Dependabot|70\.0%|25\.0%/);
      assert.match(ink(a.svg), /5\.0%/);
      if (id !== 'stickers') assert.equal(ink(a.svg).split('Rae Director').length, 2, 'one separate director credit');
      assert.doesNotMatch(ink(art(id, buildModel(raw, {lang:'en', group, named:false}), st)!.svg), /Rae Director|Sam Committer/);
    }
  }
  const empty = art('stickers', buildModel({}, {lang:'en'}), styleById('pastel')!)!;
  assert.doesNotMatch(ink(empty.svg), /00:00/);
  assert.equal(empty.hits.length, 7);
});

test('seven non-overlapping inspection targets correspond to seven separately printable transparent dies', () => {
  const m = buildModel(archives[1]), sheet = art('stickers', m, styleById('pastel')!)!;
  const dies = individualStickers(m);
  assert.deepEqual(dies.map(d => d.id), sheet.hits.map(h => h.k));
  assert.equal(new Set(dies.map(d => d.id)).size, 7);
  for (const [i, a] of sheet.hits.entries()) {
    for (const b of sheet.hits.slice(i + 1)) {
      assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
    }
    const { w, h, data } = raster.rgba(dies[i].svg, dies[i].w / 2);
    assert.equal(data[3], 0);
    assert.equal(data[4 * ((h >> 1) * w + (w >> 1)) + 3], 255);
  }
});

test('both wall catalogs, classic names and piece motions reach the same resting artwork', () => {
  const raw = archives[0], m = buildModel(raw, {lang:'en'}), st = styleById('minimal')!;
  for (const id of PACK_PIECES) {
    for (const board of [V2_BOARD, CLASSIC_BOARD]) assert.ok(board.slice(0, 5).some(tile => tile.id === id));
    assert.ok(BRIDGED.includes(id) && pieceName(id, 'zh') !== id && pieceQ(id, 'en'));
    const legacy = bridgeArt(id, {raw}, themeById('minimal-light')!, {lang:'en'})!;
    assert.deepEqual([legacy.w, legacy.h], dimensions[id]);
    assert.ok(raster.png(legacy.svg, 160).byteLength > 2000);
    const pixels = (t?: number) => raster.rgba(art(id, m, st, { t })!.svg, 150).data;
    assert.notDeepEqual(pixels(0), pixels(.45));
    assert.notDeepEqual(pixels(.45), pixels(1));
    assert.deepEqual(pixels(1), pixels());
  }
});

test('resolveRarity and tcg reflect archive metrics across R, SR, SSR, and UR without NaN', () => {
  const st = styleById('holo')!;
  const days = (n: number) => Array.from({ length: n }, (_, i) => ({
    date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
    by: { 'a:claude/sonnet': 10 },
  }));
  const agents = (pairs: [string, string][]) => pairs.map(([harness, model]) => ({
    kind: 'agent', harness, model, id: `a:${harness}/${model}`,
  }));

  const empty = buildModel({}, { lang: 'en' });
  assert.equal(resolveRarity(empty).tier, 'R');
  assert.ok(Number.isFinite(resolveRarity(empty).score));
  const emptyCard = art('tcg', empty, st)!;
  assert.match(ink(emptyCard.svg), /STAGE · R/);
  assert.doesNotMatch(ink(emptyCard.svg), /STAGE · SSR|NaN/);

  const medium = buildModel({
    project: { name: 'Medium Repo' },
    totals: { linesAdded: 4_500, linesSurviving: 3_000, commits: 45, sessions: 12 },
    contributors: agents([['claude', 'sonnet'], ['codex', 'gpt']]),
    daily: days(12),
  }, { lang: 'en' });
  assert.equal(resolveRarity(medium).tier, 'SR');
  const srCard = art('tcg', medium, st)!;
  assert.match(ink(srCard.svg), /STAGE · SR/);
  assert.match(ink(srCard.svg), /SR · FOIL EDITION/);

  const high = buildModel(archives[0], { lang: 'zh' });
  assert.equal(resolveRarity(high).tier, 'SSR');
  const ssrCard = art('tcg', high, st)!;
  assert.match(ink(ssrCard.svg), /纪念卡 · SSR/);
  assert.match(ink(ssrCard.svg), /SSR · 纪念闪卡/);

  const ultra = buildModel(archives[1], { lang: 'en' });
  assert.equal(resolveRarity(ultra).tier, 'UR');
  const urCard = art('tcg', ultra, st)!;
  assert.match(ink(urCard.svg), /STAGE · UR/);
  assert.match(ink(urCard.svg), /UR · PRISM FOIL/);
});

test('vinyl hit targets are localized in zh and fall back to sleeveSub in anonymous mode', () => {
  const st = styleById('capsule')!;
  const zhNamed = buildModel(archives[1], { lang: 'zh' });
  const zhArt = art('vinyl', zhNamed, st)!;
  assert.ok(zhArt.hits.length > 0);
  for (const hit of zhArt.hits) {
    assert.doesNotMatch(hit.t, /Producer \/ Director/);
    assert.ok(hit.d.every(line => typeof line === 'string' && line.length > 0));
  }

  const zhAnon = buildModel({ project: { name: 'Anon LP' }, totals: { commits: 18 }, daily: [{ date: '2026-02-01', by: { 'a:codex/gpt': 12 } }] }, { lang: 'zh', named: false });
  const anonArt = art('vinyl', zhAnon, st)!;
  const topHit = anonArt.hits[0];
  assert.doesNotMatch(topHit.t, /Producer \/ Director/);
  assert.match(topHit.d[0], /18 次提交/);

  const enAnon = buildModel({ project: { name: 'Anon LP' }, totals: { commits: 18 }, daily: [{ date: '2026-02-01', by: { 'a:codex/gpt': 12 } }] }, { lang: 'en', named: false });
  assert.match(art('vinyl', enAnon, st)!.hits[0].d[0], /18 COMMITS/);
});

test('all collectibles and individualStickers adopt active Style palettes and registered typography', () => {
  const m = buildModel(archives[1], { lang: 'en' });
  const styles = ['capsule', 'cyber', 'minimal', 'baroque', 'terminal', 'holo', 'keycap'].map(id => styleById(id)!);
  const fontsOf = (svg: string) => new Set([...svg.matchAll(/font-family="([^"]+)"/g)].map(match => match[1]));

  for (const id of PACK_PIECES) {
    const svgs = styles.map(st => ({ st, art: art(id, m, st)! }));
    for (const { st, art: a } of svgs) {
      assert.doesNotMatch(a.svg, /\b(?:NaN|undefined|Infinity)\b/i, `${id}/${st.id}`);
      for (const fam of fontsOf(a.svg)) {
        assert.ok(familiesIn(fam).every(f => facesOf(f).length), `${id}/${st.id}: ${fam}`);
      }
      const px = raster.rgba(a.svg, a.w / 4);
      assert.deepEqual([px.w, px.h], [a.w / 4, a.h / 4]);
    }
    const capsuleArt = svgs[0].art, cyberArt = svgs[1].art, baroqueArt = svgs[3].art;
    assert.notEqual(capsuleArt.svg, cyberArt.svg);
    assert.notDeepEqual([...fontsOf(capsuleArt.svg)], [...fontsOf(cyberArt.svg)]);
    assert.notDeepEqual([...fontsOf(capsuleArt.svg)], [...fontsOf(baroqueArt.svg)]);
  }

  // individualStickers defaults to capsule for single-arg callers and switches when passed a Style
  const norm = (svg: string) => svg.replace(/\bc[0-9a-z]+-/g, 's-');
  const defaultDies = individualStickers(m);
  const capsuleDies = individualStickers(m, styleById('capsule')!);
  const cyberDies = individualStickers(m, styleById('cyber')!);
  const packCyber = collectorPack(m, styleById('cyber')!);
  assert.deepEqual(defaultDies.map(d => ({ ...d, svg: norm(d.svg) })), capsuleDies.map(d => ({ ...d, svg: norm(d.svg) })));
  assert.deepEqual(packCyber.stickers.map(d => ({ ...d, svg: norm(d.svg) })), cyberDies.map(d => ({ ...d, svg: norm(d.svg) })));
  for (let i = 0; i < defaultDies.length; i++) {
    assert.notEqual(capsuleDies[i].svg, cyberDies[i].svg);
    assert.notDeepEqual([...fontsOf(capsuleDies[i].svg)], [...fontsOf(cyberDies[i].svg)]);
    for (const fam of fontsOf(cyberDies[i].svg)) {
      assert.ok(familiesIn(fam).every(f => facesOf(f).length), `sticker/${cyberDies[i].id}: ${fam}`);
    }
    const { w, h, data } = raster.rgba(cyberDies[i].svg, cyberDies[i].w / 2);
    assert.equal(data[3], 0, 'transparent corner preserved');
    assert.equal(data[4 * ((h >> 1) * w + (w >> 1)) + 3], 255, 'opaque sticker center preserved');
  }

  // Every registered Style renders all four collectibles with valid registered fonts
  for (const st of STYLES) {
    for (const id of PACK_PIECES) {
      const a = art(id, m, st)!;
      assert.doesNotMatch(a.svg, /\b(?:NaN|undefined|Infinity)\b/i, `${id}/${st.id}`);
      for (const fam of fontsOf(a.svg)) {
        assert.ok(familiesIn(fam).every(f => facesOf(f).length), `${id}/${st.id}: ${fam}`);
      }
    }
  }
});
