import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const cliBin = path.join(import.meta.dirname, '../src/cli.ts');
const repoRoot = path.resolve(import.meta.dirname, '../../..');

function findCoreBinary(): string | null {
  const candidates = [
    process.env.CREDITIA_CORE,
    path.join(repoRoot, 'target/debug/creditia-core'),
    path.join(repoRoot, 'target/release/creditia-core'),
  ].filter((p): p is string => Boolean(p));
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

const git = (cwd: string, ...args: string[]) =>
  spawnSync(
    'git',
    ['-C', cwd, '-c', 'user.name=tester', '-c', 'user.email=tester@example.com', '-c', 'commit.gpgsign=false', ...args],
    {
      encoding: 'utf8',
    },
  ).stdout.trim();

test('Node CLI passes through whole-file and single-line blame to creditia-core', (t) => {
  const coreBin = findCoreBinary();
  if (!coreBin) {
    t.skip('creditia-core binary not built yet');
    return;
  }
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-cli-blame-'));
  const home = mkdtempSync(path.join(tmpdir(), 'creditia-cli-home-'));
  try {
    git(dir, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(dir, 'hello.ts'), 'export const a = 1;\nexport const b = 2;\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'add hello\n\nCreditia-Harness: claude-code\nCreditia-Model: claude-opus-4-6');
    const head = git(dir, 'rev-parse', 'HEAD');

    const env = {
      ...process.env,
      CREDITIA_CORE: coreBin,
      CREDITIA_DATA_DIR: path.join(home, 'lib'),
      HOME: home,
    };

    const whole = spawnSync(process.execPath, [cliBin, 'blame', 'hello.ts', '--json', '--repo', dir], {
      encoding: 'utf8',
      env,
    });
    assert.equal(whole.status, 0, whole.stderr);
    const wholeJson = JSON.parse(whole.stdout);
    assert.equal(wholeJson.file, 'hello.ts');
    assert.equal(wholeJson.head, head);
    assert.equal(wholeJson.lines.length, 2);
    assert.equal(wholeJson.lines[0].line, 1);
    assert.equal(wholeJson.lines[0].harness, 'claude-code');
    assert.equal(wholeJson.lines[0].model, 'claude-opus-4-6');
    assert.equal(wholeJson.lines[1].line, 2);

    const single = spawnSync(process.execPath, [cliBin, 'blame', 'hello.ts:2', '--json', '--repo', dir], {
      encoding: 'utf8',
      env,
    });
    assert.equal(single.status, 0, single.stderr);
    const singleJson = JSON.parse(single.stdout);
    assert.equal(singleJson.file, 'hello.ts');
    assert.equal(singleJson.line, 2);
    assert.equal(singleJson.harness, 'claude-code');
    assert.equal(singleJson.model, 'claude-opus-4-6');
    assert.equal(singleJson.commit, wholeJson.lines[1].commit);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});
