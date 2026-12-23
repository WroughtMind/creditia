import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  TARGETS,
  cachedCorePath,
  coreAssetName,
  coreExeName,
  ensureCoreBinary,
  parseSha256Sums,
  resolveCorePath,
} from '../src/core.ts';

const cliEntry = path.join(import.meta.dirname, '../src/cli.ts');
const cliVersion: string = JSON.parse(readFileSync(path.join(import.meta.dirname, '../package.json'), 'utf8')).version;

function runAsync(cmd: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) {
  return new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

async function withHttpServer(
  handler: (reqPath: string) => { status: number; body: string | Buffer },
  fn: (baseUrl: string, requests: string[]) => Promise<void>,
) {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    const reqPath = req.url ?? '/';
    requests.push(reqPath);
    const { status, body } = handler(reqPath);
    res.writeHead(status);
    res.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert(addr && typeof addr !== 'string');
  try {
    await fn(`http://127.0.0.1:${addr.port}`, requests);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('parseSha256Sums handles standard and binary-mode checksum lines', () => {
  const hashA = 'a'.repeat(64);
  const hashB = 'B'.repeat(64);
  const parsed = parseSha256Sums(`${hashA}  creditia-core-x86_64-unknown-linux-gnu\r\n${hashB} *creditia-core-aarch64-apple-darwin\n`);
  assert.equal(parsed.get('creditia-core-x86_64-unknown-linux-gnu'), hashA);
  assert.equal(parsed.get('creditia-core-aarch64-apple-darwin'), 'b'.repeat(64));
});

test('resolveCorePath finds pre-bundled bin/<platform>-<arch>/ binary before cache or PATH', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-bundled-'));
  try {
    const pkgRoot = path.join(dir, 'pkg');
    const bundled = path.join(pkgRoot, 'bin', 'linux-x64', 'creditia-core');
    mkdirSync(path.dirname(bundled), { recursive: true });
    writeFileSync(bundled, '#!/bin/sh\necho bundled\n', { mode: 0o755 });
    const found = resolveCorePath({
      version: '0.1.0',
      pkgRoot,
      env: { HOME: dir, PATH: '' },
      platform: 'linux',
      arch: 'x64',
    });
    assert.equal(found, bundled);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ensureCoreBinary downloads, verifies SHA-256, caches, and reuses cached binary', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-ensure-ok-'));
  const target = TARGETS[`${process.platform}-${process.arch}`];
  assert(target, `expected supported test platform: ${process.platform}-${process.arch}`);
  const asset = coreAssetName(target, process.platform);
  const payload = Buffer.from('#!/bin/sh\necho verified-core\n');
  const digest = createHash('sha256').update(payload).digest('hex');

  try {
    await withHttpServer(
      (reqPath) => {
        if (reqPath === '/SHA256SUMS') return { status: 200, body: `${digest}  ${asset}\n` };
        if (reqPath === `/${asset}`) return { status: 200, body: payload };
        return { status: 404, body: 'not found' };
      },
      async (baseUrl, requests) => {
        const env: NodeJS.ProcessEnv = {
          CREDITIA_HOME: path.join(dir, 'home'),
          CREDITIA_RELEASE_BASE_URL: baseUrl,
          PATH: '',
        };
        const first = await ensureCoreBinary({
          version: '0.1.0',
          pkgRoot: path.join(dir, 'pkg'),
          env,
          lang: 'en',
          json: true,
        });
        assert.equal(first, cachedCorePath('0.1.0', env, process.platform));
        assert.equal(readFileSync(first).equals(payload), true);
        assert.deepEqual(requests, ['/SHA256SUMS', `/${asset}`]);

        // Second call hits cache with zero network requests
        const second = await ensureCoreBinary({
          version: '0.1.0',
          pkgRoot: path.join(dir, 'pkg'),
          env,
          lang: 'en',
          json: true,
        });
        assert.equal(second, first);
        assert.equal(requests.length, 2);
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ensureCoreBinary fails closed on SHA-256 mismatch, missing checksum, HTTP error, and unsupported platform', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-ensure-fail-'));
  const target = TARGETS[`${process.platform}-${process.arch}`];
  const asset = coreAssetName(target, process.platform);

  try {
    // 1. Checksum mismatch
    await withHttpServer(
      (reqPath) => {
        if (reqPath === '/SHA256SUMS') return { status: 200, body: `${'0'.repeat(64)}  ${asset}\n` };
        if (reqPath === `/${asset}`) return { status: 200, body: 'tampered-bytes' };
        return { status: 404, body: 'not found' };
      },
      async (baseUrl) => {
        const env: NodeJS.ProcessEnv = { CREDITIA_HOME: path.join(dir, 'home-mismatch'), CREDITIA_RELEASE_BASE_URL: baseUrl, PATH: '' };
        await assert.rejects(
          () => ensureCoreBinary({ version: '0.1.0', pkgRoot: path.join(dir, 'pkg'), env, lang: 'en', json: true }),
          /SHA-256 checksum mismatch/,
        );
        assert.equal(existsSync(cachedCorePath('0.1.0', env, process.platform)), false);
      },
    );

    // 2. Missing entry in SHA256SUMS
    await withHttpServer(
      (reqPath) => (reqPath === '/SHA256SUMS' ? { status: 200, body: `${'a'.repeat(64)}  other-file\n` } : { status: 404, body: '' }),
      async (baseUrl, requests) => {
        const env: NodeJS.ProcessEnv = { CREDITIA_HOME: path.join(dir, 'home-missing'), CREDITIA_RELEASE_BASE_URL: baseUrl, PATH: '' };
        await assert.rejects(
          () => ensureCoreBinary({ version: '0.1.0', pkgRoot: path.join(dir, 'pkg'), env, lang: 'en', json: true }),
          /missing an entry/,
        );
        assert.deepEqual(requests, ['/SHA256SUMS']);
      },
    );

    // 3. HTTP 404
    await withHttpServer(
      () => ({ status: 404, body: 'not found' }),
      async (baseUrl) => {
        const env: NodeJS.ProcessEnv = { CREDITIA_HOME: path.join(dir, 'home-404'), CREDITIA_RELEASE_BASE_URL: baseUrl, PATH: '' };
        await assert.rejects(
          () => ensureCoreBinary({ version: '0.1.0', pkgRoot: path.join(dir, 'pkg'), env, lang: 'en', json: true }),
          /HTTP 404/,
        );
      },
    );

    // 4. Unsupported platform
    const env: NodeJS.ProcessEnv = { CREDITIA_HOME: path.join(dir, 'home-unsupported'), PATH: '' };
    await assert.rejects(
      () => ensureCoreBinary({ version: '0.1.0', pkgRoot: path.join(dir, 'pkg'), env, platform: 'freebsd', arch: 'riscv64', lang: 'en', json: true }),
      /no prebuilt analysis core for this platform/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI preflight rejects unknown command and out-of-repo analyze/fetch with exit 1 and zero network requests', async () => {
  const nonRepoDir = mkdtempSync(path.join(tmpdir(), 'creditia-nonrepo-'));
  try {
    await withHttpServer(
      () => ({ status: 500, body: 'must not be called' }),
      async (baseUrl, requests) => {
        const baseEnv: NodeJS.ProcessEnv = {
          ...process.env,
          CREDITIA_HOME: path.join(nonRepoDir, 'home'),
          CREDITIA_RELEASE_BASE_URL: baseUrl,
        };
        delete baseEnv.CREDITIA_CORE;

        const unknown = await runAsync(process.execPath, [cliEntry, 'unknown-cmd', '--lang', 'en'], {
          cwd: nonRepoDir,
          env: baseEnv,
        });
        assert.equal(unknown.status, 1);
        assert.match(unknown.stderr, /unknown command: unknown-cmd/);
        assert.equal(requests.length, 0);

        const analyze = await runAsync(process.execPath, [cliEntry, 'analyze', '--lang', 'en'], {
          cwd: nonRepoDir,
          env: baseEnv,
        });
        assert.equal(analyze.status, 1);
        assert.match(analyze.stderr, /not a git repository/);
        assert.equal(requests.length, 0);

        const fetchCmd = await runAsync(process.execPath, [cliEntry, 'fetch', '--lang', 'en'], {
          cwd: nonRepoDir,
          env: baseEnv,
        });
        assert.equal(fetchCmd.status, 1);
        assert.match(fetchCmd.stderr, /not a git repository/);
        assert.equal(requests.length, 0);
      },
    );
  } finally {
    rmSync(nonRepoDir, { recursive: true, force: true });
  }
});

test('CLI end-to-end downloads and verifies creditia-core in a valid git repo when missing locally', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-cli-e2e-'));
  const target = TARGETS[`${process.platform}-${process.arch}`];
  assert(target);
  const asset = coreAssetName(target, process.platform);
  const fakeCore = Buffer.from('#!/bin/sh\necho "fake-core:$*"\n');
  const digest = createHash('sha256').update(fakeCore).digest('hex');

  try {
    const repo = path.join(dir, 'repo');
    mkdirSync(repo, { recursive: true });
    const gitInit = spawnSync('git', ['-C', repo, 'init', '-q', '-b', 'main'], { encoding: 'utf8' });
    assert.equal(gitInit.status, 0, gitInit.stderr);

    await withHttpServer(
      (reqPath) => {
        if (reqPath === '/SHA256SUMS') return { status: 200, body: `${digest}  ${asset}\n` };
        if (reqPath === `/${asset}`) return { status: 200, body: fakeCore };
        return { status: 404, body: 'not found' };
      },
      async (baseUrl, requests) => {
        // Ensure no local target/release binary interferes by checking if it exists in the repo checkout
        const repoRoot = path.resolve(import.meta.dirname, '../../..');
        const hasLocalBuild =
          existsSync(path.join(repoRoot, 'target/release', coreExeName())) ||
          existsSync(path.join(repoRoot, 'target/debug', coreExeName()));
        if (hasLocalBuild) return;

        const env: NodeJS.ProcessEnv = {
          ...process.env,
          CREDITIA_HOME: path.join(dir, 'home'),
          CREDITIA_RELEASE_BASE_URL: baseUrl,
        };
        delete env.CREDITIA_CORE;

        const run = await runAsync(process.execPath, [cliEntry, 'analyze', '--repo', repo, '--lang', 'en'], {
          cwd: repo,
          env,
        });
        assert.equal(run.status, 0, run.stderr);
        assert.match(run.stdout, /fake-core:analyze --repo/);
        assert.deepEqual(requests, ['/SHA256SUMS', `/${asset}`]);
        assert.equal(existsSync(cachedCorePath(cliVersion, env, process.platform)), true);
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
