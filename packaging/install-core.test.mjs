import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./install-core.sh', import.meta.url));

function runAsync(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

async function withServer(handler, fn) {
  const requests = [];
  const server = createServer((req, res) => {
    const reqPath = req.url ?? '/';
    requests.push(reqPath);
    const { status, body } = handler(reqPath);
    res.writeHead(status);
    res.end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  try {
    await fn(`http://127.0.0.1:${addr.port}`, requests);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('install-core.sh downloads, verifies SHA-256, and installs an executable creditia-core', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-install-ok-'));
  const installDir = path.join(dir, 'bin');
  const payload = Buffer.from('#!/bin/sh\necho "creditia-core-ok:$*"\n');
  const digest = createHash('sha256').update(payload).digest('hex');
  const asset = 'creditia-core-x86_64-unknown-linux-gnu';

  try {
    await withServer(
      (reqPath) => {
        if (reqPath === '/SHA256SUMS') return { status: 200, body: `${digest}  ${asset}\n` };
        if (reqPath === `/${asset}`) return { status: 200, body: payload };
        return { status: 404, body: 'not found' };
      },
      async (baseUrl, requests) => {
        const res = await runAsync('sh', [script], {
          env: {
            ...process.env,
            CREDITIA_INSTALL_DIR: installDir,
            CREDITIA_RELEASE_BASE_URL: baseUrl,
            CREDITIA_OS: 'Linux',
            CREDITIA_ARCH: 'x86_64',
          },
        });
        assert.equal(res.status, 0, res.stderr);
        assert.deepEqual(requests, ['/SHA256SUMS', `/${asset}`]);
        const installed = path.join(installDir, 'creditia-core');
        assert.equal(existsSync(installed), true);
        assert.equal((statSync(installed).mode & 0o111) !== 0, true);
        const execRes = spawnSync(installed, ['hook', 'status'], { encoding: 'utf8' });
        assert.equal(execRes.status, 0, execRes.stderr);
        assert.equal(execRes.stdout.trim(), 'creditia-core-ok:hook status');
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('install-core.sh maps all supported Linux and macOS architectures', async () => {
  const cases = [
    ['Linux', 'x86_64', 'creditia-core-x86_64-unknown-linux-gnu'],
    ['Linux', 'aarch64', 'creditia-core-aarch64-unknown-linux-gnu'],
    ['Darwin', 'arm64', 'creditia-core-aarch64-apple-darwin'],
    ['Darwin', 'x86_64', 'creditia-core-x86_64-apple-darwin'],
  ];

  for (const [osName, arch, asset] of cases) {
    const dir = mkdtempSync(path.join(tmpdir(), 'creditia-install-arch-'));
    const payload = Buffer.from(`#!/bin/sh\necho ${asset}\n`);
    const digest = createHash('sha256').update(payload).digest('hex');
    try {
      await withServer(
        (reqPath) => {
          if (reqPath === '/SHA256SUMS') return { status: 200, body: `${digest}  ${asset}\n` };
          if (reqPath === `/${asset}`) return { status: 200, body: payload };
          return { status: 404, body: 'not found' };
        },
        async (baseUrl, requests) => {
          const res = await runAsync('sh', [script], {
            env: {
              ...process.env,
              CREDITIA_INSTALL_DIR: path.join(dir, 'bin'),
              CREDITIA_RELEASE_BASE_URL: baseUrl,
              CREDITIA_OS: osName,
              CREDITIA_ARCH: arch,
            },
          });
          assert.equal(res.status, 0, `${osName}/${arch}: ${res.stderr}`);
          assert.deepEqual(requests, ['/SHA256SUMS', `/${asset}`]);
        },
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('install-core.sh fails closed on SHA-256 mismatch, missing checksum, HTTP 404, and unsupported platform', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-install-fail-'));
  const asset = 'creditia-core-x86_64-unknown-linux-gnu';

  try {
    // 1. Tampered binary
    await withServer(
      (reqPath) => {
        if (reqPath === '/SHA256SUMS') return { status: 200, body: `${'0'.repeat(64)}  ${asset}\n` };
        if (reqPath === `/${asset}`) return { status: 200, body: 'tampered' };
        return { status: 404, body: '' };
      },
      async (baseUrl) => {
        const installDir = path.join(dir, 'mismatch');
        const res = await runAsync('sh', [script], {
          env: {
            ...process.env,
            CREDITIA_INSTALL_DIR: installDir,
            CREDITIA_RELEASE_BASE_URL: baseUrl,
            CREDITIA_OS: 'Linux',
            CREDITIA_ARCH: 'x86_64',
          },
        });
        assert.equal(res.status, 1);
        assert.match(res.stderr, /SHA-256 mismatch/);
        assert.equal(existsSync(path.join(installDir, 'creditia-core')), false);
      },
    );

    // 2. Missing checksum entry
    await withServer(
      (reqPath) => (reqPath === '/SHA256SUMS' ? { status: 200, body: `${'a'.repeat(64)}  other-binary\n` } : { status: 404, body: '' }),
      async (baseUrl) => {
        const installDir = path.join(dir, 'missing');
        const res = await runAsync('sh', [script], {
          env: {
            ...process.env,
            CREDITIA_INSTALL_DIR: installDir,
            CREDITIA_RELEASE_BASE_URL: baseUrl,
            CREDITIA_OS: 'Linux',
            CREDITIA_ARCH: 'x86_64',
          },
        });
        assert.equal(res.status, 1);
        assert.match(res.stderr, /does not contain a valid SHA-256 entry/);
        assert.equal(existsSync(path.join(installDir, 'creditia-core')), false);
      },
    );

    // 3. HTTP 404
    await withServer(
      () => ({ status: 404, body: 'not found' }),
      async (baseUrl) => {
        const installDir = path.join(dir, 'notfound');
        const res = await runAsync('sh', [script], {
          env: {
            ...process.env,
            CREDITIA_INSTALL_DIR: installDir,
            CREDITIA_RELEASE_BASE_URL: baseUrl,
            CREDITIA_OS: 'Linux',
            CREDITIA_ARCH: 'x86_64',
          },
        });
        assert.equal(res.status, 1);
        assert.match(res.stderr, /failed to download/);
        assert.equal(existsSync(path.join(installDir, 'creditia-core')), false);
      },
    );

    // 4. Unsupported platform
    const res = await runAsync('sh', [script], {
      env: {
        ...process.env,
        CREDITIA_INSTALL_DIR: path.join(dir, 'unsupported'),
        CREDITIA_OS: 'FreeBSD',
        CREDITIA_ARCH: 'riscv64',
      },
    });
    assert.equal(res.status, 1);
    assert.match(res.stderr, /unsupported operating system/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
