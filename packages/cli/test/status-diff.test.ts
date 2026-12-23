import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const bin = path.join(import.meta.dirname, '../src/cli.ts');

test('creditia --help exposes status and diff in zh and en', () => {
  for (const lang of ['zh', 'en'] as const) {
    const r = spawnSync(process.execPath, [bin, '--help', '--lang', lang], {
      encoding: 'utf8',
      env: { ...process.env, CREDITIA_LANG: lang },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /\bstatus\b/, `missing status in ${lang} help`);
    assert.match(r.stdout, /\bdiff\b/, `missing diff in ${lang} help`);
  }
});

test('creditia status and diff forward to creditia-core', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-cli-pass-'));
  try {
    const git = (...a: string[]) => spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8' });
    git('init', '-q', '-b', 'main');
    const env = { ...process.env, CREDITIA_HOME: path.join(dir, 'lib') };
    const st = spawnSync(process.execPath, [bin, 'status', '--repo', dir, '--json', '--lang', 'en'], {
      encoding: 'utf8',
      env,
    });
    if (st.status === 0) {
      const v = JSON.parse(st.stdout);
      assert.equal(v.scope, 'working');
      assert.equal(v.totalLines, 0);
      const df = spawnSync(process.execPath, [bin, 'diff', '--repo', dir, '--json', '--lang', 'en'], {
        encoding: 'utf8',
        env,
      });
      assert.equal(df.status, 0, df.stderr);
      const dv = JSON.parse(df.stdout);
      assert.equal(dv.scope, 'working');
      assert.equal(dv.totalLines, 0);
    } else {
      // When creditia-core binary is not built in CI render job, forwarding still attempts to invoke it
      assert.match(st.stderr + st.stdout, /creditia-core|download/i);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
