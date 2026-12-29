import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { art, buildModel, STYLES } from '../src/index.ts';
import { buildReplay } from '../src/vibe/archive.ts';
import { highlights, toys, type ToyArt } from '../src/vibe/story.ts';
import { posterSvg } from '../src/vibe/posters.ts';
import { legendRows } from '../src/pieces/common.ts';
import { withoutImageBytes } from './svg-assertions.ts';

const creditia = JSON.parse(readFileSync(new URL('../../../credits.json', import.meta.url), 'utf8'));
const toyArt = Object.fromEntries(
  toys.map((toy) => [
    toy,
    'data:image/png;base64,' +
      readFileSync(new URL(`../src/vibe/assets/${toy}.png`, import.meta.url)).toString('base64'),
  ]),
) as ToyArt;

const textNodes = (svg: string) =>
  [...withoutImageBytes(svg).matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)].map((m) =>
    m[1]
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .trim(),
  );

test('Vibe Replay highlights poster shows explicit AI share percentage and 20% band scale in zh and en', () => {
  const replay = buildReplay(creditia);
  for (const lang of ['zh', 'en'] as const) {
    const items = highlights(replay, lang);
    const ai = items.find((b) => b.label === (lang === 'zh' ? 'AI 参与度' : 'AI share'));
    assert.ok(ai, `${lang}: missing AI share highlight`);
    assert.match(ai.unit, /90%.*80–100%/, `${lang}: unit should expose percentage and 20% band`);
    assert.match(ai.detail, /20%/, `${lang}: detail should mention 20% step`);

    const svg = posterSvg(replay, lang, 'highlights', toyArt);
    assert.match(svg, /viewBox="0 0 540 720"/);
    const texts = textNodes(svg);
    assert.ok(
      texts.some((t) => t.includes('90%') && t.includes('80–100%')),
      `${lang}: missing percentage/band on poster`,
    );
    assert.ok(
      texts.some((t) => t.includes('20%')),
      `${lang}: missing 20% tier scale note on poster`,
    );
    assert.ok(
      !texts.includes('最高 L5') && !texts.includes('out of L5'),
      `${lang}: unexplained L5 label should not remain`,
    );
  }
});

test('Chinese receipt uses distinct labels for commits, local written lines, and committed lines with explanatory captions', () => {
  const zhModel = buildModel(creditia, { lang: 'zh' });
  const enModel = buildModel(creditia, { lang: 'en' });
  const minimal = STYLES.find((s) => s.id === 'minimal')!;

  const zhReceipt = art('receipt', zhModel, minimal, { variant: 'slip' })!;
  const zhTexts = textNodes(zhReceipt.svg);
  assert.ok(!zhTexts.includes('提交'), 'Chinese receipt must not have ambiguous bare 提交 label');
  assert.ok(zhTexts.includes('提交次数'), 'Chinese receipt should label commits as 提交次数');
  assert.ok(zhTexts.includes('本地新增'), 'Chinese receipt should label local written lines as 本地新增');
  assert.ok(zhTexts.includes('提交行数'), 'Chinese receipt should label committed lines as 提交行数');
  assert.ok(
    zhTexts.some((t) => t.includes('本机') && t.includes('会话')),
    'Chinese receipt should explain local session lines',
  );
  assert.ok(
    zhTexts.some((t) => t.includes('Git') && t.includes('提交')),
    'Chinese receipt should explain Git committed lines',
  );

  const enReceipt = art('receipt', enModel, minimal, { variant: 'slip' })!;
  const enTexts = textNodes(enReceipt.svg);
  assert.ok(enTexts.includes('Commits') && enTexts.includes('Added') && enTexts.includes('Committed'));
  assert.ok(
    enTexts.some((t) => /local AI sessions/i.test(t)),
    'English receipt should explain local written lines',
  );
  assert.ok(
    enTexts.some((t) => /Git commits/i.test(t)),
    'English receipt should explain Git committed lines',
  );
});

test('Asterisk card includes localized petal-length encoding caption across all 19 styles', () => {
  for (const lang of ['zh', 'en'] as const) {
    const m = buildModel(creditia, { lang });
    const expected =
      lang === 'zh' ? '花瓣长度代表各 AI 工具的新增行占比' : 'Petal length encodes AI tool share of added lines';
    for (const st of STYLES) {
      const scene = art('asterisk', m, st)!;
      const texts = textNodes(scene.svg);
      assert.ok(texts.includes(expected), `${st.id}/${lang}: missing petal-length caption`);
      for (const hit of scene.hits) {
        assert.ok(
          hit.x >= -2 && hit.y >= -2 && hit.x + hit.w <= scene.w + 2 && hit.y + hit.h <= scene.h + 2,
          `${st.id}/${lang}: hit out of bounds`,
        );
      }
    }
  }
});

test('All 7 legend-bearing charts render every series across all 19 styles with group=model and no clipped hits', () => {
  const m = buildModel(creditia, { group: 'model', lang: 'en' });
  const allSeries = legendRows(m);
  assert.equal(allSeries.length, 9, 'credits.json with group=model should have 9 series');
  const chartIds = ['calendar', 'waffle', 'donut', 'mosaic', 'areas', 'versions', 'stream'] as const;

  for (const st of STYLES) {
    for (const id of chartIds) {
      const scene = art(id, m, st)!;
      assert.ok(scene, `${st.id}/${id}`);
      const texts = textNodes(scene.svg);
      const expectedNames = (
        st.id === 'capsule' && (id === 'donut' || id === 'waffle' || id === 'areas')
          ? allSeries.filter((a) => a.kind === 'agent')
          : allSeries
      ).map((row) =>
        st.separateAuthors && (row.kind === 'person' || row.kind === 'people') ? 'No AI trace' : row.name,
      );
      for (const name of expectedNames) {
        assert.ok(
          texts.some((t) => t === name || t.startsWith(name.slice(0, 8))),
          `${st.id}/${id}: missing legend entry "${name}"`,
        );
      }
      for (const hit of scene.hits) {
        assert.ok(
          hit.y >= -2 && hit.y + hit.h <= scene.h + 2,
          `${st.id}/${id}: hit vertically out of bounds ${JSON.stringify(hit)} vs ${scene.w}x${scene.h}`,
        );
      }
    }
  }
});

test('Share card renders localized overflow badge whenever agent models are omitted in group=model', () => {
  for (const lang of ['zh', 'en'] as const) {
    const m = buildModel(creditia, { group: 'model', lang });
    const agents = m.rows.filter((a) => a.kind === 'agent');
    assert.equal(agents.length, 7, 'credits.json with group=model should have 7 agent models');

    for (const st of STYLES) {
      if (st.id === 'capsule') continue;
      const scene = art('share', m, st)!;
      assert.equal(scene.w, 1200, `${st.id}: share width must stay 1200`);
      assert.equal(scene.h, 630 + st.reserve.top + st.reserve.bottom, `${st.id}: share height must stay 630 + reserve`);
      const texts = textNodes(scene.svg);
      const shownAgents = agents.filter((a) => texts.includes(a.name));
      const omitted = agents.length - shownAgents.length;
      assert.ok(omitted > 0, `${st.id}/${lang}: expected some of 7 models to be omitted on single-line share legend`);
      const expectedBadge = lang === 'zh' ? `等 ${omitted} 个` : `+${omitted} more`;
      assert.ok(
        texts.includes(expectedBadge),
        `${st.id}/${lang}: missing overflow badge "${expectedBadge}", got ${JSON.stringify(texts)}`,
      );
      for (const hit of scene.hits) {
        assert.ok(
          hit.x >= -2 && hit.y >= -2 && hit.x + hit.w <= scene.w + 2 && hit.y + hit.h <= scene.h + 2,
          `${st.id}/${lang}: share hit out of bounds ${JSON.stringify(hit)}`,
        );
      }
    }
  }
});
