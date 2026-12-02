import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { unzipSync, strFromU8 } from 'fflate';
import { art, buildModel, PIECES, pieceVariants, raster } from '../src/index.ts';
import { imprint } from '../src/styles/imprint.ts';
import { IMPRINT_BOARD } from '../src/boards.ts';
import { factsOf } from '../src/imprint/facts.ts';
import { composeEdition } from '../src/imprint/edition.ts';
import { families, identifyModel } from '../src/imprint/model-families.ts';
import { renderCatalog } from '../src/protocol.ts';
import { renderRequest } from '../src/native-protocol.ts';

const sample = JSON.parse(readFileSync(new URL('../fixtures/catnap.json', import.meta.url), 'utf8'));
const base = { schemaVersion: 0, project: { name: 'new project' }, contributors: [], breakdown: [], units: [] };
const visibleText = (svg: string) => [...svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map(m => m[1].replace(/<[^>]+>/g, '')).join(' ');
const normalize = (svg: string) => svg.replace(/\bc[0-9a-z]+-/g, 'scene-');
const creditia = JSON.parse(readFileSync(new URL('../../../credits.json', import.meta.url), 'utf8'));
const forbidden = /人类作者|项目署名|第一份署名档案|署名文件|就给自己|署了名|署名章|开工先给自己署名派|新增代码署名榜|片尾署名|署名圆环|页脚署名|其他贡献者|姓名已隐藏|据项目档案开具|按档案记录的小时统计|e5e95a19|479146ee|Other contributors|Human author/i;
const ids = IMPRINT_BOARD.map(tile => tile.id);
function edition(raw: unknown, lang: 'en' | 'zh' = 'zh') {
  const m = buildModel(raw, { lang });
  return composeEdition(m, id => art(id, m, imprint));
}
test('each archive prints the complete shared catalog in both languages, without placeholder credits', async () => {
  assert.equal(ids.length, 25);
  assert.deepEqual([...ids].sort(), Object.keys(PIECES).sort());
  for (const raw of [creditia, sample]) for (const lang of ['zh', 'en'] as const) {
    const folio = await edition(raw, lang);
    assert.deepEqual(folio.skipped, []);
    assert.deepEqual(folio.prints.map(p => p.id), ids);
    for (const { id, art: print, name } of folio.prints) {
      const markup = [name, print.title, print.svg.replace(/base64,[A-Za-z0-9+/=]+/g, ''), JSON.stringify(print.hits)].join(' ');
      assert.doesNotMatch(markup, forbidden, id);
      assert.doesNotMatch(markup, /\b(?:NaN|Infinity|undefined)\b/, id);
      const { data } = raster.rgba(print.svg, 128);
      assert.ok(data.some((v, i) => i % 4 < 3 && v !== data[i % 4]), id);
    }
  }
});

test('blank archives and absent series produce no invented data, tied clock peaks remain tied', async () => {
  assert.equal((await edition(base)).prints.length, 0);
  const sparse = await edition({ ...base, totals: { commits: 9 } });
  assert.ok(sparse.prints.some(p => p.id === 'share'));
  for (const id of ['calendar', 'clock', 'versions', 'evidence']) assert.ok(sparse.skipped.includes(id), id);
  const clock = Array.from({ length: 7 }, () => Array(24).fill(0));
  clock[0][0] = clock[0][23] = 2;
  const tied = await edition({ ...base, clock });
  assert.match(tied.prints.find(p => p.id === 'clock')!.art.svg, /并列/);
});

test('the cover selects the recorded milestone and the calendar finds the longest run anywhere', () => {
  const cover = (raw: unknown) => art('share', buildModel(raw), imprint)!;
  assert.deepEqual(cover(creditia).hits[0], { x: 53, y: 109, w: 531, h: 395, t: '13', d: ['活跃开发的天数', '写下 71,278 行', '留存至今 74%'] });
  assert.match(visibleText(cover(creditia).svg), /2 个工具 · 6 个模型/);
  assert.match(visibleText(art('calendar', buildModel(creditia), imprint)!.svg), /周三只添了 1 行/);
  const days = ['2024-03-02', '2024-02-28', '2024-03-01', '2024-02-29', '2024-01-13'].map(date => ({date, by: {codex: 2}}));
  const m = buildModel({ ...base, days, totals: { commits: 8 } });
  assert.deepEqual(factsOf(m).opening.map(d => d.date), ['2024-02-28','2024-02-29','2024-03-01','2024-03-02']);
  assert.equal(factsOf(m).total, 10);
  assert.equal(art('share', m, imprint)!.hits[0].t, '5');
  assert.deepEqual(cover({ ...base, totals: { commits: 8 } }).hits[0].d, ['累计提交次数', '一步一步推进', 'new project']);
  assert.deepEqual(cover({ ...base, days, totals: { days: 1, commits: 8, linesAdded: 10 } }).hits[0].d, ['累计提交次数', '新增 10 行', '最长连更 4 天']);
  assert.deepEqual(cover({ ...base, totals: { linesAdded: 34 } }).hits[0].d, ['新增代码行数','new project','写进了仓库']);
  assert.match(visibleText(cover({ ...base, totals: { days: 4, linesAdded: 120, commits: 9 } }).svg), /累计 9 次提交/);
  assert.match(cover({ ...base, totals: { days: 4, linesAdded: 120 } }).svg, /持续推进中/);
});

test('named people have separate credits and tool shares keep the whole-project denominator in every layout', () => {
  const m = buildModel(sample, { sign: 'Ada', lang: 'en' });
  const tier = art('tier', m, imprint)!;
  assert.ok(tier.svg.includes('Mara Okafor') && tier.svg.includes('Ada'));
  assert.ok(tier.hits.some(h => h.t === 'Mara Okafor' && h.d?.includes('380 lines added')));
  assert.ok(tier.hits.filter(h => h.t === 'Mara Okafor').every(h => !JSON.stringify(h).includes('%')));
  assert.ok(tier.svg.includes(m.agents[0].pct.toFixed(1) + '%'));
  const hidden = buildModel(sample, { named: false });
  for (const id of ids) for (const variant of new Set([undefined, ...pieceVariants(imprint, id)])) {
    const print = art(id, hidden, imprint, { variant })!;
    const copy = print.svg.replace(/base64,[A-Za-z0-9+/=]+/g, '') + JSON.stringify(print.hits);
    assert.doesNotMatch(copy, forbidden, id + '/' + variant);
    assert.doesNotMatch(copy, /Mara Okafor|>Lin</, id + '/' + variant);
  }
});
test('tool metadata on a human record never turns their lines into a model credit', () => {
  const raw = {
    ...base,
    contributors: [
      { id: 'h:ada', kind: 'human', name: 'Ada', harness: 'codex', model: 'human-tool-setting' },
      { id: 'a:codex/gpt-6-astra', kind: 'agent', harness: 'codex', model: 'gpt-6-astra' },
    ],
    breakdown: [{ contributor: 'h:ada', linesAdded: 60 }, { contributor: 'a:codex/gpt-6-astra', linesAdded: 40 }],
  };
  for (const group of ['tool', 'model'] as const) {
    const m = buildModel(raw, { group, lang: 'en' });
    const tier = art('tier', m, imprint)!;
    assert.deepEqual(m.agents.map(a => a.pct), [40]);
    assert.ok(tier.hits.some(h => h.t === 'Ada' && h.d?.includes('60 lines added')));
    assert.equal(factsOf(m).partners.models, 1);
    assert.doesNotMatch(tier.svg, /human-tool-setting/);
  }
  for (const placeholder of ['其他贡献者', '人类作者', '姓名已隐藏']) {
    const legacy = structuredClone(raw);
    legacy.contributors[0].name = placeholder;
    const m = buildModel(legacy, { sign: placeholder });
    for (const id of ['tier','roll','people','byline','persona','vinyl']) {
      const print = art(id, m, imprint);
      if (print) assert.doesNotMatch(visibleText(print.svg) + JSON.stringify(print.hits), forbidden, id);
    }
  }
});

test('print masters accept every catalog display name and raw ID, and preserve an unlisted suffix', () => {
  function render(name: string) {
    const id = 'a:codex/' + name;
    const m = buildModel({
      ...base,
      contributors: [{ id, kind: 'agent', harness: 'codex', model: name }],
      breakdown: [{ contributor: id, linesAdded: 10 }],
    });
    return art('byline', m, imprint)!;
  }
  for (const family of families)
    for (const example of family.models) {
      const display = render(example.name),
        raw = render(example.id);
      assert.equal(identifyModel(example.id).full, example.name);
      assert.equal(normalize(raw.svg), normalize(display.svg), example.id);
      assert.match(raw.svg, /data:image\/png;base64,/);
      assert.ok(raw.svg.includes('aria-label="' + example.name + '"'), example.name);
    }
  const unknown = render('gpt-9.2-future-preview-1234');
  assert.ok(unknown.hits.some((hit) => hit.t.includes('1234')));
  assert.match(unknown.svg, /aria-label="gpt"/);
});
test('end credits combine aliases into one inscription and include session-only models', () => {
  const names = ['gpt-6.2-astra', 'GPT-6.2 Astra', 'gemini-4-carbon'];
  const contributors = names.map((model, i) => ({ id: 'model-' + i, kind: 'agent', model, harness: 'codex' }));
  const m = buildModel({
    ...base,
    contributors,
    breakdown: [
      { contributor: 'model-0', linesAdded: 31 },
      { contributor: 'model-1', linesAdded: 4 },
    ],
    sessions: [{ contributor: 'model-2', start: 1, end: 2 }],
  });
  const print = art('roll', m, imprint)!;
  const astra = print.hits.filter((h) => h.t === identifyModel(names[0]).full);
  assert.equal(astra.length, 1);
  assert.ok(astra[0].d?.includes('35 行新增'));
  const chat = print.hits.find((h) => h.t === identifyModel(names[2]).full);
  assert.ok(chat?.d?.includes('1 次工作会话'));
  assert.ok(!chat?.d?.some((s) => s.includes('行新增')));
});
test('the native catalog, transparent cover and both portable file formats agree', async () => {
  const raw = creditia;
  const catalog = renderCatalog().styles.find((st) => st.id === 'imprint')!;
  for (const id of ['share', 'calendar', 'clock', 'receipt', 'tier', 'badge', 'byline', 'roll']) {
    const def = catalog.pieces.find((p) => p.id === id)!;
    assert.equal(def.defaultVariant, 'imprint');
    assert.ok(def.variants.some((v) => v.id === 'imprint'));
  }
  const ask = async (args: object) => {
    const response = await renderRequest({ version: 1, id: 'prints', raw, ...args });
    assert.ok(response.ok, JSON.stringify(response.ok ? null : response.error));
    return response.result as any;
  };
  const trans = await ask({ op: 'render', style: 'imprint', piece: 'share', transparent: true });
  assert.equal(raster.rgba(trans.art.svg, 120).data[3], 0);
  const result = await ask({ op: 'imprint', format: 'zip' }),
    members = unzipSync(Buffer.from(result.bytes, 'base64'));
  assert.ok(members['index.html'] && members['share.svg'] && members['receipt.png'] && members['badge.svg']);
  assert.equal(Object.keys(members).length, 51);
  const index = strFromU8(members['index.html']);
  assert.match(index, /href="share.png"/);
  assert.doesNotMatch(index, forbidden);
  for (const id of ids) {
    const original = art(id, buildModel(raw), imprint)!;
    assert.ok(members[id + '.svg']);
    const png = Buffer.from(members[id + '.png']);
    assert.equal(png.readUInt32BE(16), original.w * 2, id);
    assert.equal(png.readUInt32BE(20), original.h * 2, id);
  }
  const html = await ask({ op: 'imprint', format: 'html', lang: 'en' });
  assert.equal(html.mime, 'text/html');
  const source = Buffer.from(html.bytes, 'base64').toString();
  assert.equal((source.match(/<figure id=/g) || []).length, 25);
  assert.equal((source.match(/src="data:image\/svg\+xml;base64,/g) || []).length, 25);
  assert.doesNotMatch(source, forbidden);
  assert.ok(!((await renderRequest({version: 1, id: 1, op: 'imprint', raw, format: 'png'})).ok));
});

test('the creditia imprint command writes usable HTML and ZIP archives', () => {
  const cli = fileURLToPath(new URL('../../cli/bin/creditia.mjs', import.meta.url));
  const archive = fileURLToPath(new URL('../fixtures/catnap.json', import.meta.url));
  const directory = mkdtempSync(join(tmpdir(), 'creditia-imprint-'));
  try {
    for (const format of ['html', 'zip']) {
      const out = join(directory, 'catnap.' + format);
      const receipt = execFileSync(process.execPath, [cli, 'imprint', '--credits', archive, '--out', out, '--lang', 'en', '--json'], {cwd: directory, encoding: 'utf8'});
      const bytes = readFileSync(out);
      assert.deepEqual(JSON.parse(receipt), { path: out, bytes: bytes.length });
      const html = format === 'html' ? bytes.toString() : strFromU8(unzipSync(bytes)['index.html']);
      assert.match(html, /catnap · Imprint/);
      assert.equal((html.match(/<figure id=/g) || []).length, 25);
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
