import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ciPath = path.resolve(import.meta.dirname, '../.github/workflows/ci.yml');

function extractDetectScript() {
  const ci = readFileSync(ciPath, 'utf8');
  const match = ci.match(
    /- name: Detect GPUI\/macOS path changes[\s\S]*?\n {8}run: \|\n((?: {10}.*\n)+)/,
  );
  assert.ok(match, 'expected Detect GPUI/macOS path changes run block in .github/workflows/ci.yml');
  return match[1].replace(/^ {10}/gm, '');
}

const detectScript = extractDetectScript();

function git(cwd, ...args) {
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  });
  assert.ifError(res.error);
  assert.equal(res.status, 0, `git ${args.join(' ')} failed: ${res.stderr}`);
  return res.stdout.trim();
}

function writeRepoFile(repoDir, relPath, content) {
  const fullPath = path.join(repoDir, relPath);
  mkdirSync(path.dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, content);
}

function runDetect(repoDir, env) {
  const outFile = path.join(repoDir, '.github-output');
  writeFileSync(outFile, '');
  const res = spawnSync('bash', ['-c', detectScript], {
    cwd: repoDir,
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHUB_OUTPUT: outFile,
      ...env,
    },
  });
  assert.ifError(res.error);
  assert.equal(res.status, 0, `detect script failed: ${res.stderr}\n${res.stdout}`);
  const output = readFileSync(outFile, 'utf8').trim();
  const line = output.split('\n').find((l) => l.startsWith('run_macos='));
  assert.ok(line, `expected run_macos output, got: ${output}`);
  return line.slice('run_macos='.length);
}

function withTempRepo(fn) {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-ci-gate-'));
  try {
    git(dir, 'init', '-b', 'main');
    writeRepoFile(dir, 'README.md', '# init\n');
    git(dir, 'add', '.');
    git(dir, 'commit', '-m', 'init');
    const baseSha = git(dir, 'rev-parse', 'HEAD');
    fn(dir, baseSha);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('core-only source change triggers desktop-macos even without Cargo.lock changes', () => {
  withTempRepo((dir, baseSha) => {
    git(dir, 'checkout', '-b', 'pr-core-only');
    writeRepoFile(dir, 'crates/core/src/lib.rs', 'pub fn changed() {}\n');
    git(dir, 'add', '.');
    git(dir, 'commit', '-m', 'update core source only');
    const headSha = git(dir, 'rev-parse', 'HEAD');

    assert.equal(
      runDetect(dir, { EVENT_NAME: 'pull_request', BASE_SHA: baseSha, HEAD_SHA: headSha }),
      'true',
    );
  });
});

test('all GPUI/macOS transitive dependency paths trigger desktop-macos', () => {
  const triggerPaths = [
    'apps/gpui/src/main.rs',
    'crates/desktop-service/src/lib.rs',
    'crates/store/src/lib.rs',
    'crates/core/src/lib.rs',
    'packages/render/index.js',
    'packaging/icons/icon.png',
    'packaging/icons/dock/star-mono.png',
    'packages/schema/agents.json',
    'Cargo.toml',
    'Cargo.lock',
    '.github/workflows/ci.yml',
  ];

  for (const relPath of triggerPaths) {
    withTempRepo((dir, baseSha) => {
      git(dir, 'checkout', '-b', 'pr-trigger');
      writeRepoFile(dir, relPath, 'changed\n');
      git(dir, 'add', '.');
      git(dir, 'commit', '-m', `touch ${relPath}`);
      const headSha = git(dir, 'rev-parse', 'HEAD');

      assert.equal(
        runDetect(dir, { EVENT_NAME: 'pull_request', BASE_SHA: baseSha, HEAD_SHA: headSha }),
        'true',
        `expected ${relPath} to trigger desktop-macos`,
      );
    });
  }
});

test('unrelated paths and prefix collisions skip desktop-macos', () => {
  const skipPaths = [
    'README.md',
    'site/app/src/main.ts',
    'crates/core-extra/src/lib.rs',
    'crates/adapters/src/lib.rs',
  ];

  for (const relPath of skipPaths) {
    withTempRepo((dir, baseSha) => {
      git(dir, 'checkout', '-b', 'pr-skip');
      writeRepoFile(dir, relPath, 'changed\n');
      git(dir, 'add', '.');
      git(dir, 'commit', '-m', `touch ${relPath}`);
      const headSha = git(dir, 'rev-parse', 'HEAD');

      assert.equal(
        runDetect(dir, { EVENT_NAME: 'pull_request', BASE_SHA: baseSha, HEAD_SHA: headSha }),
        'false',
        `expected ${relPath} to skip desktop-macos`,
      );
    });
  }
});

test('three-dot diff ignores upstream main changes to crates/core when PR only touches docs', () => {
  withTempRepo((dir) => {
    git(dir, 'checkout', '-b', 'pr-docs');
    writeRepoFile(dir, 'README.md', '# docs update\n');
    git(dir, 'add', '.');
    git(dir, 'commit', '-m', 'docs update');
    const headSha = git(dir, 'rev-parse', 'HEAD');

    git(dir, 'checkout', 'main');
    writeRepoFile(dir, 'crates/core/src/lib.rs', 'pub fn upstream() {}\n');
    git(dir, 'add', '.');
    git(dir, 'commit', '-m', 'upstream core change');
    const newBaseSha = git(dir, 'rev-parse', 'HEAD');

    assert.equal(
      runDetect(dir, { EVENT_NAME: 'pull_request', BASE_SHA: newBaseSha, HEAD_SHA: headSha }),
      'false',
    );
  });
});

test('non-PR events and unresolvable SHAs default to running desktop-macos', () => {
  withTempRepo((dir, baseSha) => {
    assert.equal(
      runDetect(dir, { EVENT_NAME: 'push', BASE_SHA: '', HEAD_SHA: '' }),
      'true',
    );
    assert.equal(
      runDetect(dir, { EVENT_NAME: 'workflow_dispatch', BASE_SHA: '', HEAD_SHA: '' }),
      'true',
    );
    assert.equal(
      runDetect(dir, { EVENT_NAME: 'pull_request', BASE_SHA: baseSha, HEAD_SHA: 'deadbeef' }),
      'true',
    );
  });
});
