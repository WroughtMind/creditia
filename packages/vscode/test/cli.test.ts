import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolveGitContext, runFileBlame } from '../src/cli.ts';

const cwd = process.cwd();
const repoRoot = existsSync(path.join(cwd, 'Cargo.toml')) ? cwd : path.resolve(cwd, '../..');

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
    { encoding: 'utf8' },
  ).stdout.trim();

test('resolveGitContext detects non-git directories gracefully', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-nongit-'));
  try {
    const file = path.join(dir, 'plain.txt');
    writeFileSync(file, 'hello\n');
    const res = await resolveGitContext(file);
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.kind, 'not_git_repo');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runFileBlame returns not_installed when configured binary does not exist', async () => {
  const res = await runFileBlame(
    { repoRoot: '/tmp', head: 'deadbeef', relPath: 'a.ts', mtimeMs: 1 },
    { binaryPath: '/nonexistent/creditia-binary-12345' },
  );
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.kind, 'not_installed');
  }
});

test('runFileBlame returns cancelled when AbortSignal is aborted', async () => {
  const abort = new AbortController();
  abort.abort();
  const res = await runFileBlame(
    { repoRoot: '/tmp', head: 'deadbeef', relPath: 'a.ts', mtimeMs: 1 },
    { binaryPath: 'creditia-core' },
    abort.signal,
  );
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.kind, 'cancelled');
  }
});

test('runFileBlame executes real creditia-core whole-file blame and handles untracked files', async (t) => {
  const coreBin = findCoreBinary();
  if (!coreBin) {
    t.skip('creditia-core binary not built');
    return;
  }

  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-vscode-cli-'));
  const home = mkdtempSync(path.join(tmpdir(), 'creditia-vscode-home-'));
  try {
    git(dir, 'init', '-q', '-b', 'main');
    const tracked = path.join(dir, 'index.ts');
    writeFileSync(tracked, 'export const x = 1;\nexport const y = 2;\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'init\n\nCreditia-Harness: codex\nCreditia-Model: gpt-5.4');

    const gitCtx = await resolveGitContext(tracked);
    assert.equal(gitCtx.ok, true);
    if (!gitCtx.ok) return;

    const env = { ...process.env, HOME: home, CREDITIA_HOME: path.join(home, 'lib') };
    const blame = await runFileBlame(gitCtx.ctx, { binaryPath: coreBin, env });
    assert.equal(blame.ok, true);
    if (blame.ok) {
      assert.equal(blame.data.file, 'index.ts');
      assert.equal(blame.data.head, gitCtx.ctx.head);
      assert.equal(blame.data.lines.length, 2);
      assert.equal(blame.data.lines[0].harness, 'codex');
      assert.equal(blame.data.lines[0].model, 'gpt-5.4');
    }

    const untracked = path.join(dir, 'untracked.ts');
    writeFileSync(untracked, 'const z = 3;\n');
    const untrackedCtx = await resolveGitContext(untracked);
    assert.equal(untrackedCtx.ok, true);
    if (!untrackedCtx.ok) return;
    const untrackedRes = await runFileBlame(untrackedCtx.ctx, { binaryPath: coreBin, env });
    assert.equal(untrackedRes.ok, false);
    if (!untrackedRes.ok) {
      assert.equal(untrackedRes.kind, 'not_tracked');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});

test('only trusted workspaces may activate and the binary is a machine setting', () => {
  const manifest = JSON.parse(readFileSync(path.join(repoRoot, 'packages/vscode/package.json'), 'utf8'));
  assert.equal(manifest.capabilities.untrustedWorkspaces.supported, false);
  assert.equal(manifest.contributes.configuration.properties['creditia.binaryPath'].scope, 'machine');
});
