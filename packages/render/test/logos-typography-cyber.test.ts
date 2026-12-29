import { test } from 'node:test';
import assert from 'node:assert/strict';
import catalogue from '../../schema/agents.json' with { type: 'json' };
import { AGENT_BRANDS, BRAND, LOGO_OF } from '../src/agent-brands.ts';
import { LOGOS } from '../src/logos.ts';
import { logo } from '../src/style.ts';
import { buildModel, art, STYLES, styleById, raster } from '../src/index.ts';
import { measure } from '../src/svg.ts';
import * as classic from '../src/classic/index.ts';
import { fetchSegs, blameSegs, displayWidth } from '../src/classic/text.ts';

test('logo coverage reaches at least 70/78 catalogue agents with brand colors and <= 4096B paths', () => {
  let covered = 0;
  for (const agent of catalogue.agents) {
    const logoKey = LOGO_OF[agent.id];
    const hasLogo = Boolean(logoKey && LOGOS[logoKey]?.d);
    const hasBrand = Boolean(BRAND[agent.id] && BRAND[agent.harness]);
    if (hasLogo && hasBrand) covered++;
  }
  assert.ok(covered >= 70, `expected >= 70 covered agents, got ${covered}/${catalogue.agents.length}`);

  for (const key of [
    'warp',
    'augment',
    'auggie',
    'droid',
    'tabnine-cli',
    'tabnine',
    'lingma',
    'hermes-agent',
    'qoder',
  ]) {
    const logoName = LOGO_OF[key];
    assert.ok(logoName && LOGOS[logoName]?.d, `missing logo for ${key}`);
    assert.ok(BRAND[key], `missing brand color for ${key}`);
  }

  for (const [name, entry] of Object.entries(LOGOS)) {
    const bytes = Buffer.byteLength(entry.d, 'utf8');
    assert.ok(bytes <= 4096, `logo ${name} exceeds 4096 bytes (${bytes})`);
  }
  assert.ok(Object.keys(AGENT_BRANDS).length >= 50);
});

test('V2 fallback logo renders a rounded stroked badge container with centered bold initials', () => {
  const fallback = logo('codemaker', 40, 40, 24, '#334455', { family: 'UnifrakturMaguntia', weight: 400 });
  assert.ok(fallback.startsWith('<g>'), 'fallback should be grouped');
  assert.match(fallback, /<rect[^>]*rx="[^"]+"[^>]*fill="none"[^>]*stroke="#334455"/);
  assert.match(
    fallback,
    /<text[^>]*font-family="Inter, Noto Sans SC"[^>]*font-weight="700"[^>]*text-anchor="middle"[^>]*>C<\/text>/,
  );

  const raw = {
    project: { name: 'Fallback badge test' },
    contributors: [{ id: 'a:codemaker', kind: 'agent', harness: 'codemaker', roles: ['author'] }],
    breakdown: [{ contributor: 'a:codemaker', linesAdded: 100, linesSurviving: 100 }],
    totals: { linesAdded: 100, linesSurviving: 100 },
  };
  const m = buildModel(raw, { group: 'tool' });
  const rendered = art('tier', m, styleById('minimal')!)!;
  assert.match(rendered.svg, /<rect[^>]*rx="[^"]+"[^>]*fill="none"[^>]*stroke="/);
  assert.match(
    rendered.svg,
    /<text[^>]*font-family="Inter, Noto Sans SC"[^>]*font-weight="700"[^>]*text-anchor="middle"[^>]*>C<\/text>/,
  );
});

test('V2 num() emits font-variant-numeric="tabular-nums" across all styles and exports cleanly via resvg', () => {
  const raw = {
    project: { name: 'Tabular Nums Demo' },
    contributors: [
      { id: 'a:warp', kind: 'agent', harness: 'warp', roles: ['author'] },
      { id: 'a:lingma', kind: 'agent', harness: 'lingma', roles: ['author'] },
    ],
    breakdown: [
      { contributor: 'a:warp', linesAdded: 642, linesSurviving: 600 },
      { contributor: 'a:lingma', linesAdded: 358, linesSurviving: 320 },
    ],
    totals: { linesAdded: 1000, linesSurviving: 920, commits: 12 },
  };
  const m = buildModel(raw, { group: 'tool' });
  for (const st of STYLES) {
    const out = art('tier', m, st, { variant: 'rows' })!;
    const pctMatches = [...out.svg.matchAll(/<text\b[^>]*>[^<]*%[^<]*<\/text>/g)];
    assert.ok(pctMatches.length > 0, `${st.id} should render percentage text nodes`);
    for (const match of pctMatches) {
      assert.match(
        match[0],
        /font-variant-numeric="tabular-nums"/,
        `${st.id} percentage node missing tabular-nums: ${match[0]}`,
      );
    }
  }
  // Verify resvg rasterizes SVG with font-variant-numeric="tabular-nums" without error
  const png = raster.png(art('tier', m, styleById('minimal')!)!.svg);
  assert.equal(png[0], 0x89);
  assert.equal(png[1], 0x50);
});

test('cyber title glitch slice scales with fitSize and never overflows canvas bounds on long Chinese titles', () => {
  const longTitle = '多智能体协作代码贡献统计平台';
  const raw = {
    project: { name: longTitle },
    contributors: [
      { id: 'a:claude-code', kind: 'agent', harness: 'claude-code', roles: ['author'] },
      { id: 'a:warp', kind: 'agent', harness: 'warp', roles: ['author'] },
    ],
    breakdown: [
      { contributor: 'a:claude-code', linesAdded: 700, linesSurviving: 680 },
      { contributor: 'a:warp', linesAdded: 300, linesSurviving: 290 },
    ],
    totals: { linesAdded: 1000, linesSurviving: 970, commits: 24 },
  };
  const m = buildModel(raw, { group: 'tool', lang: 'zh' });
  const cyber = styleById('cyber')!;
  const DISP = { family: 'Rajdhani, Noto Sans SC', weight: 700 };

  for (const piece of ['share', 'tier'] as const) {
    const out = art(piece, m, cyber)!;
    const titleNodes = [...out.svg.matchAll(new RegExp(`<text\\b([^>]*)>${longTitle}</text>`, 'g'))];
    assert.equal(titleNodes.length, 4, `${piece} should render 3 RGB/main layers + 1 glitch slice`);
    const sizes = titleNodes.map((n) => Number(/font-size="([0-9.]+)"/.exec(n[1])?.[1]));
    assert.ok(
      sizes.every((s) => Number.isFinite(s) && s === sizes[0]),
      `${piece} glitch slice font-size mismatch: ${sizes}`,
    );
    for (const node of titleNodes) {
      const attrs = node[1];
      const x = Number(/\bx="(-?[0-9.]+)"/.exec(attrs)?.[1]);
      const fs = Number(/font-size="([0-9.]+)"/.exec(attrs)?.[1]);
      const anchor = /text-anchor="([^"]+)"/.exec(attrs)?.[1] ?? 'start';
      const w = measure(longTitle, DISP, fs, 0.02);
      const left = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
      const right = left + w;
      assert.ok(
        left >= 0 && right <= out.w,
        `${piece} title overflows canvas [0, ${out.w}]: [${left.toFixed(1)}, ${right.toFixed(1)}]`,
      );
    }
  }
});

test('classic/text.ts fetchSegs and blameSegs align mixed Chinese and ASCII columns by display width', () => {
  const raw = {
    project: { name: '中文测试项目', range: { from: '2026-01-01', to: '2026-01-10' } },
    contributors: [
      { id: 'a:claude-code', kind: 'agent', harness: 'claude-code', roles: ['author'] },
      { id: 'unattributed', kind: 'unattributed', roles: ['author'] },
      { id: 'h:zh', kind: 'human', name: '张三', roles: ['author'] },
      { id: 'h:en', kind: 'human', name: 'Alex', roles: ['author'] },
    ],
    breakdown: [
      { contributor: 'a:claude-code', linesAdded: 500, linesSurviving: 500 },
      { contributor: 'unattributed', linesAdded: 200, linesSurviving: 200 },
      { contributor: 'h:zh', linesAdded: 150, linesSurviving: 150 },
      { contributor: 'h:en', linesAdded: 150, linesSurviving: 150 },
    ],
    totals: { linesAdded: 1000, linesSurviving: 1000, commits: 10, tokens: 12000 },
  };
  const m = classic.buildModel(raw, { director: false, lang: 'zh', named: true });
  const lines = fetchSegs(m);

  // Metadata rows: 工期, 提交, 代码, Token all align value at display column 8
  const metaRows = lines.filter((l) => l.length === 2 && /^(工期|提交|代码|Token)/.test(l[0].text));
  assert.equal(metaRows.length, 4);
  for (const row of metaRows) {
    assert.equal(displayWidth(row[0].text), 8, `meta label misaligned: ${JSON.stringify(row[0].text)}`);
  }

  // Ranked + human rows: Claude Code, 未确认, 张三, Alex all align bar start at display column 12
  const barRows = lines.filter((l) => l.length === 3 && l[1].text.includes('■'));
  assert.equal(barRows.length, 4);
  for (const row of barRows) {
    assert.equal(displayWidth(row[0].text), 12, `bar label misaligned: ${JSON.stringify(row[0].text)}`);
  }

  // blameSegs: 作者, 会话, 提交, '', PR, 证据 all align value at display column 6
  const blame = blameSegs({
    harness: 'claude-code',
    model: 'claude-opus-4-6',
    session: '1234567890abcdef',
    sessionTime: 1700000000,
    commit: 'abc1234',
    date: '2026-01-05',
    subject: '修复中文排版',
    unit: 'pr:42',
    unitTitle: '对齐列宽 (#42)',
    evidence: 'verified',
  });
  assert.equal(blame.length, 6);
  for (const row of blame) {
    assert.equal(displayWidth(row[0].text), 6, `blame label misaligned: ${JSON.stringify(row[0].text)}`);
  }
});

test('classic display columns count whole graphemes as in CLI output', () => {
  for (const [text, expected] of [
    ['e\u0301', 1],
    ['👩‍💻', 2],
    ['𠀀', 2],
    ['👩‍💻e\u0301𠀀', 5],
  ] as const) {
    assert.equal(displayWidth(text), expected, text);
  }
});
