import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildModel, separateAuthorShares } from '../src/data.ts';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/catnap.json', import.meta.url), 'utf8'));

test('buildModel with group=model preserves exact tools rows across options and separateAuthorShares', () => {
  for (const lang of ['zh', 'en'] as const) {
    for (const named of [true, false]) {
      for (const separateAuthors of [false, true]) {
        const byTool = buildModel(fixture, { lang, named, separateAuthors, group: 'tool' });
        const byModel = buildModel(fixture, { lang, named, separateAuthors, group: 'model' });
        assert.deepEqual(
          byModel.tools,
          byTool.rows,
          `mismatch for lang=${lang} named=${named} separateAuthors=${separateAuthors}`,
        );
      }
    }
  }

  const mTool = buildModel(fixture, { lang: 'en', named: true, group: 'tool' });
  const mModel = buildModel(fixture, { lang: 'en', named: true, group: 'model' });
  assert.deepEqual(separateAuthorShares(mModel, true).tools, separateAuthorShares(mTool, true).rows);
  assert.deepEqual(separateAuthorShares(mModel, false).tools, separateAuthorShares(mTool, false).rows);
});

test('buildModel with group=model does not re-scan non-ranking archive sections for tools', () => {
  const fields = ['authors', 'timeline', 'days', 'files', 'versions'] as const;

  const instrument = () => {
    const raw = structuredClone(fixture);
    const counts: Record<string, number> = Object.fromEntries(fields.map((f) => [f, 0]));
    for (const f of fields) {
      const value = raw[f];
      Object.defineProperty(raw, f, {
        enumerable: true,
        get() {
          counts[f]++;
          return value;
        },
      });
    }
    return { raw, counts };
  };

  const toolRun = instrument();
  const toolModel = buildModel(toolRun.raw, { group: 'tool' });

  const modelRun = instrument();
  const modelModel = buildModel(modelRun.raw, { group: 'model' });

  assert.deepEqual(modelModel.tools, toolModel.rows);
  assert.deepEqual(modelRun.counts, toolRun.counts);
  for (const f of ['authors', 'timeline', 'days', 'files'] as const) {
    assert.equal(modelRun.counts[f], 1, `expected ${f} to be scanned once, got ${modelRun.counts[f]}`);
  }
});
