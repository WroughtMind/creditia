import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { safeJson, injectSiteHtml, renderEnHtml } from './build.ts';
import { buildModel } from '../packages/render/src/data.ts';
import { mapShares } from './map-shares.ts';
import catnap from '../packages/render/fixtures/catnap.json' with { type: 'json' };

test('code map keeps the five tool colors and unattributed lines in both languages', () => {
  for (const lang of ['zh', 'en']) {
    const model = buildModel(catnap, { lang });
    const rows = mapShares(model);
    assert.deepEqual(
      rows.map((r) => r.key),
      ['claude-code', 'codex', 'cursor', 'kimi', 'grok', 'unattributed'],
    );
    for (const row of rows) {
      const source = model.all.find((r) => r.key === row.key);
      assert.equal(row.pct, Number(((100 * source.lines) / model.linesAdded).toFixed(1)));
      assert.equal(row.name, source.name);
      assert.equal(row.model, source.models[0]?.name ?? '');
    }
    assert.throws(() => mapShares({ ...model, all: [] }), /code map share/);
  }
});

const INERT_BREAKOUT = '</script><meta name=creditia-inert-test content=1><!--';
const DOLLAR_PATTERNS = "$' $& $` $$";

test('safeJson escapes < and Unicode line separators while preserving JSON semantics', () => {
  const input = {
    breakout: INERT_BREAKOUT,
    upper: '</SCRIPT>',
    lines: 'a\u2028b\u2029c',
    dollars: DOLLAR_PATTERNS,
  };
  const serialized = safeJson(input);
  assert.equal(serialized.includes('<'), false);
  assert.equal(serialized.includes('\u2028'), false);
  assert.equal(serialized.includes('\u2029'), false);
  assert.ok(serialized.includes('\\u003c/script>'));
  assert.ok(serialized.includes('\\u003c/SCRIPT>'));
  assert.ok(serialized.includes('\\u2028'));
  assert.ok(serialized.includes('\\u2029'));
  assert.deepEqual(JSON.parse(serialized), input);
  assert.deepEqual(structuredClone(vm.runInNewContext(`(${serialized})`)), input);
});

test('injectSiteHtml and renderEnHtml prevent </script> breakout and $-pattern expansion', () => {
  const template = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  const contributorName = `${INERT_BREAKOUT} ${DOLLAR_PATTERNS}`;
  const data = {
    self: {
      zh: { rows: [{ name: contributorName, pct: 100, color: '#000000', j: 0 }] },
      en: { rows: [{ name: contributorName, pct: 100, color: '#000000', j: 0 }] },
    },
  };
  const logo = `<svg aria-hidden="true" data-test="${DOLLAR_PATTERNS}"></svg>`;

  const indexHtml = injectSiteHtml(template, data, logo);
  const enHtml = renderEnHtml(indexHtml);

  for (const [label, html] of [
    ['index.html', indexHtml],
    ['en.html', enHtml],
  ]) {
    assert.equal(html.includes(INERT_BREAKOUT), false, `${label} must not contain raw breakout marker`);
    assert.equal(html.includes('</script><meta'), false, `${label} must not contain raw </script><meta`);
    assert.ok(html.includes('\\u003c/script>'), `${label} must contain escaped \\u003c/script>`);
    assert.equal(html.includes('/*__DATA__*/'), false, `${label} must replace /*__DATA__*/`);
    assert.equal(html.includes('<!--__LOGO__-->'), false, `${label} must replace <!--__LOGO__-->`);
    assert.ok(html.includes(logo), `${label} must preserve literal $ sequences in logo`);

    // Extract the injected DATA assignment and verify it evaluates cleanly without $-pattern corruption.
    const match = html.match(/<script>\n(const DATA = [^\n]+;)\nconst EN = /);
    assert.ok(match, `${label} must preserve intact inline <script> block around const DATA`);
    const parsed = structuredClone(vm.runInNewContext(`${match[1]} DATA;`));
    assert.deepEqual(parsed, data, `${label} DATA must decode to the exact original payload`);
  }
});
