import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { buildModel, STYLES, art, raster } from '../src/index.ts';
import { makeExporter } from '../src/export.ts';
import { artText } from '../src/text.ts';
import * as C from '../src/classic/index.ts';
import { collectorPack } from '../src/pack.ts';
import { buildReplay } from '../src/vibe/archive.ts';
import { posterIds, posterSummary, posterSvg } from '../src/vibe/posters.ts';
import { headline, highlights, toys, type ToyArt } from '../src/vibe/story.ts';
import { nativeBackend } from '../src/native-protocol.ts';

const raw = JSON.parse(readFileSync(new URL('../fixtures/catnap.json', import.meta.url), 'utf8'));
const ex = makeExporter(nativeBackend.raster, (d) => new Uint8Array(deflateSync(d)));
const dummyToyArt = Object.fromEntries(toys.map((id) => [id, 'data:image/png;base64,iVBORw0KGgo='])) as ToyArt;

function decodePdfStr(token: string): string {
  if (token.startsWith('(') && token.endsWith(')')) {
    return token.slice(1, -1).replace(/\\([()\\])/g, '$1');
  }
  if (token.startsWith('<FEFF') && token.endsWith('>')) {
    const hex = token.slice(5, -1);
    const units: number[] = [];
    for (let i = 0; i < hex.length; i += 4) units.push(parseInt(hex.slice(i, i + 4), 16));
    return String.fromCharCode(...units);
  }
  return token;
}

test('art(), classicArt(), and classicFrames() produce localized altText and longDesc in zh and en', async () => {
  const style = STYLES.find((s) => s.id === 'ink')!;
  const theme = C.themeById('minimal-light')!;

  for (const lang of ['zh', 'en'] as const) {
    const m = buildModel(raw, { lang });
    const modern = art('tier', m, style)!;
    assert.ok(modern.altText && modern.altText.length > 0 && modern.altText.length <= 200);
    assert.ok(modern.longDesc && modern.longDesc.length > 0);
    assert.ok(modern.altText.includes('catnap'));
    assert.ok(modern.altText.includes('Claude Code'));
    assert.ok(modern.altText.includes('48.3%'));
    assert.ok(modern.altText.includes('734'));
    assert.ok(modern.altText.includes('50,190'));
    assert.ok(modern.longDesc.includes('Claude Code'));
    assert.ok(modern.longDesc.includes('Codex'));
    assert.ok(modern.longDesc.includes('Claude Opus 5.5'));
    assert.ok(modern.longDesc.includes('Mara Okafor'));

    const cm = C.buildModel(raw, { director: false, lang, group: 'auto', named: true });
    const classic = (await C.art('tier', cm, theme, { lang, variant: 'original' }))!;
    assert.ok(classic.altText && classic.altText.length > 0 && classic.altText.length <= 200);
    assert.ok(classic.longDesc && classic.longDesc.length > 0);
    assert.ok(classic.altText.includes('catnap') && classic.altText.includes('Claude Code') && classic.altText.includes('48.3%'));
    assert.ok(classic.longDesc.includes('Codex') && classic.longDesc.includes('Mara Okafor'));

    const classicBadge = (await C.art('badge', cm, theme, { lang }))!;
    assert.ok(classicBadge.altText && classicBadge.altText.includes('Claude Code'));
    assert.ok(classicBadge.longDesc && classicBadge.longDesc.includes('734'));

    const classicAnimation = await C.frames('tier', cm, theme, { lang, variant: 'original' }, 2);
    assert.ok(classicAnimation.length >= 2);
    for (const f of classicAnimation) {
      assert.equal(f.altText, classic.altText);
      assert.equal(f.longDesc, classic.longDesc);
    }

    if (lang === 'en') {
      const cjk = /[\u3000-\u9fff\uff00-\uffef]/;
      assert.doesNotMatch(modern.altText, cjk);
      assert.doesNotMatch(modern.longDesc, cjk);
      assert.doesNotMatch(classic.altText, cjk);
      assert.doesNotMatch(classic.longDesc, cjk);
    }
  }
});

test('artText() respects named=false privacy flag, includes handFacts when enabled, and handles minimal archives', () => {
  const anon = buildModel(raw, { lang: 'en', named: false });
  const { altText, longDesc } = artText(anon, 'Credits');
  assert.ok(!altText.includes('Mara') && !longDesc.includes('Mara'), 'private contributor name leaked');

  const withHand = { ...buildModel(raw, { lang: 'en' }), showHand: true };
  const handDesc = artText(withHand, 'Credits').longDesc;
  assert.ok(handDesc.includes('Developer:') && handDesc.includes('prompts'), handDesc);

  const empty = buildModel({ project: { name: 'Empty' } }, { lang: 'en' });
  const emptyText = artText(empty, 'Credits');
  assert.ok(emptyText.altText.length > 0 && !/NaN|undefined/.test(emptyText.altText));
  assert.ok(emptyText.longDesc.length > 0 && !/NaN|undefined/.test(emptyText.longDesc));
});

test('SVG export emits unique title/desc with ARIA links in both outline and embed modes with zero pixel diff', () => {
  const style = STYLES.find((s) => s.id === 'ink')!;
  const a = art('share', buildModel(raw, { lang: 'en' }), style)!;

  for (const fontMode of ['outline', 'embed'] as const) {
    const svg1 = ex.svg(a, fontMode);
    const svg2 = ex.svg(a, fontMode);

    const root1 = /^<svg\b[^>]*>/.exec(svg1)![0];
    const root2 = /^<svg\b[^>]*>/.exec(svg2)![0];
    assert.match(root1, /\brole="img"/);
    const titleId1 = /aria-labelledby="([^"]+)"/.exec(root1)?.[1];
    const descId1 = /aria-describedby="([^"]+)"/.exec(root1)?.[1];
    const titleId2 = /aria-labelledby="([^"]+)"/.exec(root2)?.[1];
    const descId2 = /aria-describedby="([^"]+)"/.exec(root2)?.[1];

    assert.ok(titleId1 && descId1 && titleId2 && descId2);
    assert.notEqual(titleId1, titleId2, 'inline SVG title IDs must be unique');
    assert.notEqual(descId1, descId2, 'inline SVG desc IDs must be unique');
    assert.ok(svg1.includes(`<title id="${titleId1}">`));
    assert.ok(svg1.includes(`<desc id="${descId1}">`));
    assert.ok(svg1.includes('Claude Code') && svg1.includes('48.3%'));
  }

  // Zero pixel diff between raw art SVG and exported outline SVG
  const basePixels = raster.rgba(a.svg, 360).data;
  const exportedPixels = raster.rgba(ex.svg(a, 'outline'), 360).data;
  assert.deepEqual(exportedPixels, basePixels);
});

test('HTML export attaches visually-hidden longDesc and aria-describedby to each figure', () => {
  const style = STYLES.find((s) => s.id === 'ink')!;
  const a = art('share', buildModel(raw, { lang: 'zh' }), style)!;
  const html = ex.html([a], { title: a.title, lang: 'zh' });
  assert.ok(html.includes('.ct-sr{'));
  assert.ok(html.includes('id="a0" aria-describedby="a0-desc"'));
  assert.ok(html.includes('<p class="ct-sr" id="a0-desc">'));
  assert.ok(html.includes('Claude Code') && html.includes('50,190'));
});

test('PDF export emits Tagged PDF catalog, StructTreeRoot, Figure node, Lang, and Alt text in zh and en', async () => {
  const style = STYLES.find((s) => s.id === 'ink')!;
  for (const lang of ['en', 'zh'] as const) {
    const a = art('share', buildModel(raw, { lang }), style)!;
    const pdf = await ex.pdf(a, 1);
    const text = new TextDecoder('latin1').decode(pdf);

    assert.ok(text.startsWith('%PDF-1.4'));
    assert.ok(text.includes('/MarkInfo << /Marked true >>'));
    assert.ok(text.includes('/StructTreeRoot '));
    assert.ok(text.includes('/Type /StructTreeRoot'));
    assert.ok(text.includes('/S /Document'));
    assert.ok(text.includes('/S /Figure'));
    assert.ok(text.includes('/StructParents 0'));
    assert.ok(text.includes('/Figure << /MCID 0 >> BDC'));
    assert.ok(text.includes(`/Lang (${lang})`));

    const altMatch = /\/S \/Figure[^\n]*\/Alt (\([^)]*\)|<[0-9A-F]+>)/.exec(text);
    assert.ok(altMatch, `missing /Alt in ${lang} PDF`);
    const decodedAlt = decodePdfStr(altMatch[1]);
    assert.ok(decodedAlt.includes('catnap'), decodedAlt);
    assert.ok(decodedAlt.includes('Claude Code'), decodedAlt);
    assert.ok(decodedAlt.includes('48.3%'), decodedAlt);
    assert.ok(decodedAlt.includes('734'), decodedAlt);
  }
});

test('collectorPack() populates altText and longDesc on all cards and stickers in zh and en', () => {
  const style = STYLES.find((s) => s.id === 'holo') ?? STYLES[0];
  for (const lang of ['zh', 'en'] as const) {
    const pack = collectorPack(buildModel(raw, { lang }), style);
    assert.equal(pack.cards.length, 4);
    for (const card of pack.cards) {
      assert.ok(card.altText && card.altText.length <= 200, `${lang}/${card.id}`);
      assert.ok(card.longDesc && card.longDesc.includes('Claude Code'), `${lang}/${card.id}`);
    }
    assert.equal(pack.stickers.length, 7);
    for (const sticker of pack.stickers) {
      assert.ok(sticker.altText && sticker.altText.length <= 200, `${lang}/${sticker.id}`);
      assert.ok(sticker.longDesc && sticker.longDesc.includes('catnap'), `${lang}/${sticker.id}`);
    }
    const copilot = pack.stickers.find((s) => s.id === 'co-pilot')!;
    assert.ok(copilot.altText.includes('Claude Code') && copilot.altText.includes('48.3%'));
    const seal = pack.stickers.find((s) => s.id === 'seal')!;
    assert.ok(seal.altText.includes('734'));
  }
});

test('posterSvg() embeds structured title/desc and ARIA links for all 3 Replay posters in zh and en', () => {
  const replay = buildReplay(raw);
  const seenIds = new Set<string>();
  for (const lang of ['zh', 'en'] as const) {
    const h = headline(replay, lang);
    const metrics = highlights(replay, lang);
    for (const id of posterIds) {
      const summary = posterSummary(replay, lang, id);
      assert.ok(summary.altText.length > 0 && summary.altText.length <= 200);
      assert.ok(summary.longDesc.length > 0);
      const svg = posterSvg(replay, lang, id, dummyToyArt);
      const root = /^<svg\b[^>]*>/.exec(svg)![0];
      const titleId = /aria-labelledby="([^"]+)"/.exec(root)?.[1];
      const descId = /aria-describedby="([^"]+)"/.exec(root)?.[1];
      assert.ok(titleId && descId);
      assert.ok(!seenIds.has(titleId) && !seenIds.has(descId));
      seenIds.add(titleId);
      seenIds.add(descId);
      assert.ok(svg.includes(`<title id="${titleId}">`));
      assert.ok(svg.includes(`<desc id="${descId}">`));
      if (id === 'persona') {
        assert.ok(summary.altText.includes(h.title) && summary.altText.includes('catnap'));
      } else if (id === 'highlights') {
        for (const m of metrics) {
          assert.ok(summary.longDesc.includes(m.label), `missing label ${m.label}`);
          assert.ok(summary.longDesc.includes(m.value), `missing value ${m.value}`);
        }
      } else {
        assert.ok(summary.altText.includes(replay.work?.title || 'catnap'));
        assert.ok(summary.longDesc.includes(String(replay.work?.lines ?? replay.lines).replace(/\B(?=(\d{3})+(?!\d))/g, ',')));
      }
    }
  }
});
