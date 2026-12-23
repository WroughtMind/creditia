import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BlameCache } from '../src/cache.ts';
import type { FileBlameResult } from '../src/types.ts';

function sampleResult(file: string, head: string): FileBlameResult {
  return { file, head, tzOffset: 0, lines: [] };
}

test('BlameCache hits only when repoRoot, head, filePath, and mtimeMs match', () => {
  const cache = new BlameCache(10);
  const key = { repoRoot: '/repo', head: 'abc123', filePath: '/repo/a.ts', mtimeMs: 1000.4 };
  const val = sampleResult('a.ts', 'abc123');
  cache.set(key, val);

  assert.equal(cache.get({ ...key, mtimeMs: 1000.9 }), val);
  assert.equal(cache.get({ ...key, head: 'def456' }), undefined);
  assert.equal(cache.get({ ...key, mtimeMs: 2000 }), undefined);
  assert.equal(cache.get({ ...key, filePath: '/repo/b.ts' }), undefined);
});

test('BlameCache evicts least recently used entry when capacity is exceeded', () => {
  const cache = new BlameCache(2);
  const k1 = { repoRoot: '/repo', head: 'h1', filePath: '/repo/1.ts', mtimeMs: 1 };
  const k2 = { repoRoot: '/repo', head: 'h1', filePath: '/repo/2.ts', mtimeMs: 1 };
  const k3 = { repoRoot: '/repo', head: 'h1', filePath: '/repo/3.ts', mtimeMs: 1 };

  cache.set(k1, sampleResult('1.ts', 'h1'));
  cache.set(k2, sampleResult('2.ts', 'h1'));
  // Touch k1 so k2 becomes LRU
  assert.ok(cache.get(k1));
  cache.set(k3, sampleResult('3.ts', 'h1'));

  assert.equal(cache.size, 2);
  assert.ok(cache.get(k1));
  assert.equal(cache.get(k2), undefined);
  assert.ok(cache.get(k3));
});

test('BlameCache invalidates by file or repo', () => {
  const cache = new BlameCache(10);
  const k1 = { repoRoot: '/repoA', head: 'h1', filePath: '/repoA/a.ts', mtimeMs: 1 };
  const k2 = { repoRoot: '/repoA', head: 'h1', filePath: '/repoA/b.ts', mtimeMs: 1 };
  const k3 = { repoRoot: '/repoB', head: 'h2', filePath: '/repoB/a.ts', mtimeMs: 1 };

  cache.set(k1, sampleResult('a.ts', 'h1'));
  cache.set(k2, sampleResult('b.ts', 'h1'));
  cache.set(k3, sampleResult('a.ts', 'h2'));

  cache.invalidateFile('/repoA/a.ts');
  assert.equal(cache.get(k1), undefined);
  assert.ok(cache.get(k2));
  assert.ok(cache.get(k3));

  cache.invalidateRepo('/repoA');
  assert.equal(cache.get(k2), undefined);
  assert.ok(cache.get(k3));
});
