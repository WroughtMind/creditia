import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

test('creditia status and diff forward the command and every argument without downloading a core', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-cli-pass-'));
  try {
    // Node treats the forwarded command as a script name. Capture its argv in an isolated directory.
    for (const command of ['status', 'diff']) {
      writeFileSync(path.join(dir, command), 'process.stdout.write(JSON.stringify(process.argv.slice(1)))');
      const args = ['--repo', dir, '--json', '--lang', 'en'];
      const r = spawnSync(process.execPath, [bin, command, ...args], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, CREDITIA_CORE: process.execPath, CREDITIA_HOME: path.join(dir, 'lib') },
      });
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(JSON.parse(r.stdout), [path.join(dir, command), ...args]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const exe = process.platform === 'win32' ? 'creditia-core.exe' : 'creditia-core';
const core =
  process.env.CREDITIA_CORE ||
  ['debug', 'release']
    .map((profile) => path.resolve(import.meta.dirname, '../../../target', profile, exe))
    .find((p) => existsSync(p));

test('status and diff report an empty working tree with the local core', { skip: !core }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-cli-empty-'));
  try {
    const init = spawnSync('git', ['-C', dir, 'init', '-q', '-b', 'main'], { encoding: 'utf8' });
    assert.equal(init.status, 0, init.stderr);
    for (const command of ['status', 'diff']) {
      const r = spawnSync(process.execPath, [bin, command, '--repo', dir, '--json', '--lang', 'en'], {
        encoding: 'utf8',
        env: { ...process.env, CREDITIA_CORE: core, CREDITIA_HOME: path.join(dir, 'lib') },
      });
      assert.equal(r.status, 0, r.stderr);
      const v = JSON.parse(r.stdout);
      assert.equal(v.scope, 'working');
      assert.equal(v.totalLines, 0);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
