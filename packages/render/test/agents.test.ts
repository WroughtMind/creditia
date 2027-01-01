import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import catalogue from '../../schema/agents.json' with { type: 'json' };
import vendorSchema from '../../schema/vendors.json' with { type: 'json' };
import { TOOL_NAMES } from '../src/tool-names.ts';
import { buildModel, art, STYLES, styleById, exporter } from '../src/index.ts';
import * as classic from '../src/classic/index.ts';
import { AGENT_BRANDS, BRAND, brandColor } from '../src/agent-brands.ts';
import { LOGO_OF, brandOf, logo } from '../src/style.ts';
import { LOGOS } from '../src/logos.ts';
import { BRANDS, logoSvg, logoUri, colorOf } from '../src/classic/brand.ts';
import { mark } from '../src/classic/ui.ts';
import { splitModel, material, VENDOR_BY_BRAND } from '../src/vibe/models.ts';
import { heroIcons } from '../../../site/hero-icons.ts';

/** Explicit allowlist of public catalog agents without an official sourced logo. */
const UNSOURCED_LOGO_ALLOWLIST = new Set(['codemaker', 'loaf', 'ona', 'promptscript']);

test('every catalogue entry reaches both renderers under its canonical tool identity', async () => {
  for (const agent of catalogue.agents) {
    assert.ok(agent.tier === 'tier1' || agent.tier === 'tier2', agent.id);
    const key = agent.harness;
    const raw = { project: { name: 'Agent rendering fixture' }, contributors: [{ id: `a:${key}`, kind: 'agent', harness: key, roles: ['author'] }], breakdown: [{ contributor: `a:${key}`, linesAdded: 20, linesSurviving: 20 }], totals: { linesAdded: 20, linesSurviving: 20 } };
    const modern = buildModel(raw, { group: 'tool' });
    const old = classic.buildModel(raw, { director: false, lang: 'zh', group: 'tool' });
    assert.equal(modern.rows[0].name, TOOL_NAMES[key], agent.id);
    assert.equal(old.rows[0].name, TOOL_NAMES[key], agent.id);
    assert.equal(modern.rows[0].pct, 100, agent.id);
    assert.equal(old.rows[0].pct, 100, agent.id);
    const svg = art('badge', modern, STYLES[0])!.svg;
    const oldSvg = (await classic.art('badge', old, classic.themeById('minimal-light')!, { lang: 'zh' }))!.svg;
    for (const result of [svg, oldSvg]) assert.ok(result.startsWith('<svg') && !/NaN|undefined/.test(result), agent.id);
    // Credits must include authors even when no sourced logo is available.
    for (const variant of ['classic', 'opening', 'production', 'slate', 'crew']) {
      const output = classic.FORMS.roll.render(old, classic.themeById('cinema')!, { lang: 'zh', variant });
      assert.ok(JSON.stringify(output.tree).includes(TOOL_NAMES[key]), `${agent.id}/${variant} omitted its author`);
    }
    if (!LOGO_OF[key]) {
      const initials = TOOL_NAMES[key].split(/[\s-]+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
      assert.ok(JSON.stringify(mark(key, classic.themeById('minimal-light')!, 24)).includes(initials), agent.id);
    }
  }
});

test('new sourced marks resolve identically in both renderers, including model grouping', () => {
  for (const [id, brand] of Object.entries(AGENT_BRANDS)) {
    assert.equal(LOGO_OF[id], BRANDS[id].logo, id);
    const entry = LOGOS[brand.logo];
    assert.ok(entry, `missing LOGOS entry for ${id} (${brand.logo})`);
    const payload = entry.d;
    assert.ok(payload.length > 0 && Buffer.byteLength(payload) <= 4096, id);
    assert.ok(logoSvg(`${id}/some-model`)?.includes(payload), id);
    assert.ok(logoUri(`${id}/some-model`, '#252525')?.startsWith('data:image/svg+xml;base64,'), id);
    if (brand.onDark) assert.equal(colorOf(id, classic.themeById('cinema')!), brand.onDark, id);
  }
  for (const a of catalogue.agents) if (a.id !== 'antigravity') assert.equal(LOGO_OF[a.id], LOGO_OF[a.harness], a.id);
});

const DARK_BRANDS = ['command-code', 'lovable', 'v0', 'pi', 'hermes-agent', 'qoder', 'openhands', 'goose', 'continue', 'devin'];

test('BRAND and BRANDS share a single source of truth without color conflicts', () => {
  const brandKeys = Object.keys(BRAND).sort();
  const classicKeys = Object.keys(BRANDS).sort();
  assert.deepEqual(brandKeys, classicKeys);
  assert.ok(brandKeys.length >= 42);
  for (const id of brandKeys) {
    assert.equal(BRAND[id], BRANDS[id].color, id);
    assert.equal(brandColor(id), BRAND[id], id);
    assert.equal(brandOf(id), BRAND[id], id);
  }
  assert.equal(BRANDS.cursor.color, BRAND.cursor);
  assert.equal(BRANDS.grok.color, BRAND.grok);
  assert.equal(BRANDS.kimi.color, BRAND.kimi);
});

test('dark-mode brandOf and brandColor return #E6E6E3 for all 10 dark brands and undefined for non-brand keys', () => {
  for (const id of DARK_BRANDS) {
    assert.equal(BRANDS[id]?.onDark, '#E6E6E3', id);
    assert.equal(brandOf(id, true), '#E6E6E3', id);
    assert.equal(brandColor(id, true), '#E6E6E3', id);
    assert.equal(brandColor(`${id}/model`, true), '#E6E6E3', `${id}/model`);
    assert.equal(brandOf(id), BRAND[id], `${id} default light`);
  }
  for (const key of ['unknown-tool', 'h:Alice', 'unattributed', 'other', 'toString']) {
    assert.equal(brandColor(key, false), undefined, `${key} light`);
    assert.equal(brandColor(key, true), undefined, `${key} dark`);
    assert.equal(brandOf(key, false), undefined, `${key} brandOf light`);
    assert.equal(brandOf(key, true), undefined, `${key} brandOf dark`);
  }
});

test('catalog brand logo coverage matches schema with explicit 4-agent allowlist (74/78)', () => {
  const missing: string[] = [];
  let resolved = 0;

  for (const agent of catalogue.agents) {
    const modernLogo = LOGO_OF[agent.harness];
    const classicLogo = BRANDS[agent.harness]?.logo;
    if (modernLogo && classicLogo && LOGOS[modernLogo]) {
      assert.equal(modernLogo, classicLogo, `${agent.id}: modern vs classic logo mismatch`);
      assert.ok(logoSvg(agent.harness), `${agent.id}: classic logoSvg missing`);
      assert.ok(!logo(agent.harness, 12, 12, 24, '#252525').includes('<text'), `${agent.id}: modern logo fell back to initials`);
      resolved++;
    } else {
      missing.push(agent.id);
      assert.ok(logo(agent.harness, 12, 12, 24, '#252525').includes('<text'), `${agent.id}: expected initials fallback`);
    }
  }

  assert.deepEqual(
    missing.sort(),
    [...UNSOURCED_LOGO_ALLOWLIST].sort(),
    `Catalog logo drift detected! Missing logos outside allowlist: ${missing.filter((id) => !UNSOURCED_LOGO_ALLOWLIST.has(id)).join(', ')}`,
  );
  assert.equal(resolved, catalogue.agents.length - UNSOURCED_LOGO_ALLOWLIST.size);
  assert.equal(resolved, 74);
  assert.equal(catalogue.agents.length, 78);
});

test('all shared agent marks rasterize cleanly in light and dark themes (modern resvg + classic satori)', async () => {
  const lightStyle = styleById('ink')!;
  const darkStyle = styleById('noir')!;
  const lightTheme = classic.themeById('minimal-light')!;
  const darkTheme = classic.themeById('minimal-dark')!;

  const syncedIds = Object.keys(AGENT_BRANDS);
  assert.equal(syncedIds.length, 53);

  for (const id of syncedIds) {
    // 1. Direct modern logo() rasterization in light & dark ink
    for (const [bg, fill] of [['#FFFFFF', '#252525'], ['#111111', '#E6E6E3']] as const) {
      const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><rect width="48" height="48" fill="${bg}"/>${logo(id, 24, 24, 32, fill)}</svg>`;
      const rgba = classic.raster.rgba(doc, 48);
      const bgR = parseInt(bg.slice(1, 3), 16);
      let changed = 0;
      for (let i = 0; i < rgba.data.length; i += 4) {
        if (Math.abs(rgba.data[i] - bgR) > 15) changed++;
      }
      assert.ok(changed >= 10, `${id} rendered blank in modern resvg (${bg})`);
    }

    // 2. Full modern + classic card PNG export on light & dark themes
    const raw = {
      project: { name: 'Mark check' },
      contributors: [{ id: `a:${id}`, kind: 'agent', harness: id, roles: ['author'] }],
      breakdown: [{ contributor: `a:${id}`, linesAdded: 42, linesSurviving: 42 }],
      totals: { linesAdded: 42, linesSurviving: 42 },
    };
    const mModern = buildModel(raw, { group: 'tool' });
    const mClassic = classic.buildModel(raw, { director: false, lang: 'en', group: 'tool' });
    for (const st of [lightStyle, darkStyle]) {
      const a = art('badge', mModern, st)!;
      const png = exporter.png(a, 1);
      assert.ok(png.length > 200, `${id}: modern ${st.id} PNG empty`);
    }
    for (const th of [lightTheme, darkTheme]) {
      const a = (await classic.art('tier', mClassic, th, { lang: 'en' }))!;
      const png = classic.raster.png(a.svg, 320);
      assert.ok(png.length > 500, `${id}: classic ${th.id} PNG empty`);
    }
  }
});

test('generated logo paths preserve the coordinates and arc flags of the source SVGs', () => {
  for (const [id, mark] of Object.entries(LOGOS)) {
    const svg = readFileSync(new URL('../assets/logos/' + id + '.svg', import.meta.url), 'utf8');
    const paths = [...svg.matchAll(/<path\b[^>]*\sd="([^"]+)"/g)].map(m => m[1].trim());
    assert.equal(mark.d, paths.join(' ').replace(/\s+/g, ' '), id);
  }
});

test('site/hero-icons.ts renders all 77 hero marks from the shared renderer registry', () => {
  const icons = heroIcons();
  assert.equal(icons.length, 77);
  assert.equal(new Set(icons.map((i) => i.id)).size, 77);
  for (const icon of icons) {
    assert.ok(icon.name.length > 0, icon.id);
    assert.ok(icon.svg.startsWith('<svg ') && icon.svg.endsWith('</svg>'), icon.id);
    assert.ok(!/NaN|undefined/.test(icon.svg), icon.id);
  }
});

test('vibe model vendor classification stays in sync with packages/schema/vendors.json', () => {
  assert.equal(vendorSchema.vendors.length, 15);
  for (const entry of vendorSchema.vendors) {
    const mat = material(entry.brand as Parameters<typeof material>[0]);
    assert.equal(mat.logo, entry.logo, `logo mismatch for ${entry.vendor}`);
    assert.ok(LOGOS[entry.logo], `missing vendor logo ${entry.logo}`);
    assert.equal(VENDOR_BY_BRAND[entry.brand as keyof typeof VENDOR_BY_BRAND], entry.vendor);
  }

  const aliasCases: [string, string, string][] = [
    ['claude-sonnet-4-5', 'claude', 'anthropic'],
    ['gpt-5.1-codex', 'gpt', 'openai'],
    ['o4-mini', 'gpt', 'openai'],
    ['google/gemini-2.5-pro', 'gemini', 'google'],
    ['deepseek-v3', 'deepseek', 'deepseek'],
    ['qwen3-coder-plus', 'qwen', 'alibaba'],
    ['qvq-72b-preview', 'qwen', 'alibaba'],
    ['kimi-k3', 'kimi', 'moonshot'],
    ['grok-4', 'grok', 'xai'],
    ['composer-2', 'composer', 'cursor'],
    ['glm-5', 'glm', 'zhipu'],
    ['z.ai/glm-4.6', 'glm', 'zhipu'],
    ['z.ai', 'glm', 'zhipu'],
    ['minimax-m2', 'minimax', 'minimax'],
    ['doubao-seed-1.6', 'doubao', 'bytedance'],
    ['seedance-1.0', 'doubao', 'bytedance'],
    ['llama-3.3-70b', 'llama', 'meta'],
    ['mistral-large', 'mistral', 'mistral'],
    ['mixtral-8x7b', 'mistral', 'mistral'],
    ['ministral-8b', 'mistral', 'mistral'],
    ['magistral-medium', 'mistral', 'mistral'],
    ['amazon.nova-pro', 'nova', 'aws'],
    ['nova-lite', 'nova', 'aws'],
    ['command-r-plus', 'command', 'cohere'],
    ['cohere/command-a', 'command', 'cohere'],
  ];

  const seenVendors = new Set<string>();
  for (const [model, expectedBrand, expectedVendor] of aliasCases) {
    const parsed = splitModel(model);
    assert.equal(parsed.brand, expectedBrand, `splitModel(${model}).brand`);
    assert.equal(VENDOR_BY_BRAND[parsed.brand as keyof typeof VENDOR_BY_BRAND], expectedVendor, `vendor for ${model}`);
    seenVendors.add(expectedVendor);
  }
  assert.equal(seenVendors.size, 15);
  assert.equal(splitModel('indigo-7-xl').brand, 'unknown');
});
