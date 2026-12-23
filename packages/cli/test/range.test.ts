import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const BIN = fileURLToPath(new URL('../bin/creditia.mjs', import.meta.url));
const EXE = process.platform === 'win32' ? 'creditia-core.exe' : 'creditia-core';

function findCore(): string | null {
  for (const p of [process.env.CREDITIA_CORE, path.join(ROOT, 'target/release', EXE), path.join(ROOT, 'target/debug', EXE)]) {
    if (p && existsSync(p)) return p;
  }
  return null;
}

function git(cwd: string, args: string[], env: Record<string, string> = {}) {
  return execFileSync(
    'git',
    ['-C', cwd, '-c', 'user.name=Me', '-c', 'user.email=me@example.com', '-c', 'commit.gpgsign=false', ...args],
    { encoding: 'utf8', env: { ...process.env, CREDITIA_HOOK_TIMEOUT: '0', ...env } },
  ).trim();
}

function commitFile(repo: string, file: string, content: string, msg: string, date: string) {
  writeFileSync(path.join(repo, file), content);
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '-m', msg, '--date', date], {
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date,
    GIT_AUTHOR_EMAIL: 'me@example.com',
    GIT_COMMITTER_EMAIL: 'me@example.com',
  });
}

function runCli(args: string[], cwd: string, env: Record<string, string>) {
  return spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1', ...env },
  });
}

test('CLI help documents --since, --until, --last, and <rev1>..<rev2>', () => {
  const en = runCli(['--help', '--lang', 'en'], ROOT, {});
  assert.equal(en.status, 0);
  assert.match(en.stdout, /analyze[\s\S]*--since[\s\S]*--until[\s\S]*--last[\s\S]*<rev1>\.\.<rev2>/);
  assert.match(en.stdout, /summary[\s\S]*--since[\s\S]*--until[\s\S]*--last/);
  assert.match(en.stdout, /fetch[\s\S]*--since[\s\S]*--until[\s\S]*--last[\s\S]*<rev1>\.\.<rev2>/);

  const zh = runCli(['--help', '--lang', 'zh'], ROOT, {});
  assert.equal(zh.status, 0);
  assert.match(zh.stdout, /summary[\s\S]*--since[\s\S]*--until[\s\S]*--last/);
  assert.match(zh.stdout, /fetch[\s\S]*--since[\s\S]*--until[\s\S]*--last[\s\S]*<rev1>\.\.<rev2>/);
});

test('fetch and summary fail fast with localized errors on invalid filters', () => {
  const cases: [string[], RegExp, RegExp][] = [
    [['fetch', '--since', '2026-02-30'], /无效日期/, /invalid date/],
    [['fetch', '--since', '2026-03-20', '--until', '2026-03-01'], /晚于/, /after/],
    [['fetch', '--last', '0d'], /无效时间跨度/, /invalid period/],
    [['fetch', '--last', '7d', '--since', '2026-03-01'], /不能与/, /cannot be combined/],
    [['summary', 'v1..HEAD'], /不支持提交范围/, /not supported/],
    [['summary', '--since', 'not-a-date'], /无效日期/, /invalid date/],
  ];
  for (const [args, zhRe, enRe] of cases) {
    const rZh = runCli([...args, '--lang', 'zh'], ROOT, {});
    assert.equal(rZh.status, 1, `expected exit 1 for ${args.join(' ')} (zh)`);
    assert.match(rZh.stderr, zhRe);

    const rEn = runCli([...args, '--lang', 'en'], ROOT, {});
    assert.equal(rEn.status, 1, `expected exit 1 for ${args.join(' ')} (en)`);
    assert.match(rEn.stderr, enRe);
  }
});

test('fetch --last 7d and summary --since/--until project scoped results across library projects', (t) => {
  const core = findCore();
  if (!core) {
    t.skip('creditia-core binary not built yet');
    return;
  }
  const root = mkdtempSync(path.join(tmpdir(), 'creditia-range-cli-'));
  const env: Record<string, string> = {
    CREDITIA_CORE: core,
    CREDITIA_HOME: path.join(root, 'lib'),
    CREDITIA_TZ: '+00:00',
    HOME: root,
  };
  try {
    const today = new Date().toISOString().slice(0, 10);
    const oldDay = new Date(Date.now() - 25 * 86400 * 1000).toISOString().slice(0, 10);

    // Repo A
    const repoA = path.join(root, 'alpha');
    mkdirSync(repoA, { recursive: true });
    git(repoA, ['init', '-q', '-b', 'main']);
    commitFile(repoA, 'a1.ts', 'export const a1 = 1;\nexport const a2 = 2;\n', 'old a\n\nCreditia-Harness: claude-code', `${oldDay}T12:00:00+0000`);
    git(repoA, ['tag', 'v1.0.0']);
    commitFile(repoA, 'a2.ts', 'export const b1 = 1;\nexport const b2 = 2;\nexport const b3 = 3;\n', 'new a\n\nCreditia-Harness: codex', `${today}T12:00:00+0000`);

    // Repo B
    const repoB = path.join(root, 'beta');
    mkdirSync(repoB, { recursive: true });
    git(repoB, ['init', '-q', '-b', 'main']);
    commitFile(repoB, 'b1.ts', 'export const x1 = 1;\n', 'old b\n\nCreditia-Harness: claude-code', `${oldDay}T12:00:00+0000`);
    commitFile(repoB, 'b2.ts', 'export const y1 = 1;\nexport const y2 = 2;\n', 'new b\n\nCreditia-Harness: codex', `${today}T12:00:00+0000`);

    // Analyze both repos into the library
    assert.equal(runCli(['analyze', '--repo', repoA, '--lang', 'en'], root, env).status, 0);
    assert.equal(runCli(['analyze', '--repo', repoB, '--lang', 'en'], root, env).status, 0);

    const archiveABefore = readFileSync(path.join(repoA, '.creditia/credits.json'), 'utf8');

    // 1. fetch --last 7d renders scoped terminal card with filtered range header
    const fetchLast = runCli(['fetch', '--repo', repoA, '--last', '7d', '--lang', 'en'], root, env);
    assert.equal(fetchLast.status, 0, fetchLast.stderr);
    assert.match(fetchLast.stdout, new RegExp(`alpha.*${today}.*last 7d`));
    assert.match(fetchLast.stdout, /commits 1\s+lines 3/);
    assert.equal(readFileSync(path.join(repoA, '.creditia/credits.json'), 'utf8'), archiveABefore);

    // 2. fetch v1.0.0..HEAD renders rev range in header
    const fetchRev = runCli(['fetch', '--repo', repoA, 'v1.0.0..HEAD', '--lang', 'en'], root, env);
    assert.equal(fetchRev.status, 0, fetchRev.stderr);
    assert.match(fetchRev.stdout, /v1\.0\.0\.\.HEAD/);
    assert.match(fetchRev.stdout, /commits 1\s+lines 3/);

    // 3. summary --since today --until today matches sum of per-project scoped analyze
    const aScoped = JSON.parse(runCli(['analyze', '--repo', repoA, '--since', today, '--until', today, '--json', '--lang', 'en'], root, env).stdout);
    const bScoped = JSON.parse(runCli(['analyze', '--repo', repoB, '--since', today, '--until', today, '--json', '--lang', 'en'], root, env).stdout);
    const sumJsonRes = runCli(['summary', '--since', today, '--until', today, '--json', '--lang', 'en'], root, env);
    assert.equal(sumJsonRes.status, 0, sumJsonRes.stderr);
    const sumJson = JSON.parse(sumJsonRes.stdout);
    assert.equal(sumJson.project.range.since, today);
    assert.equal(sumJson.project.range.until, today);
    assert.equal(sumJson.project.range.filtered, true);
    assert.equal(sumJson.totals.linesAdded, aScoped.totals.linesAdded + bScoped.totals.linesAdded);
    assert.equal(sumJson.totals.commits, aScoped.totals.commits + bScoped.totals.commits);
    assert.equal(sumJson.totals.linesAdded, 5);
    assert.equal(sumJson.totals.commits, 2);

    // Default archive still untouched
    assert.equal(readFileSync(path.join(repoA, '.creditia/credits.json'), 'utf8'), archiveABefore);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
