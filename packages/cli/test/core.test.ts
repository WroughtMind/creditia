// 核心二进制固定 SHA-256 校验和、HTTPS 协议校验与 wx 原子安装测试
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  CoreDownloadError,
  downloadVerifiedCore,
  loadCoreChecksums,
  resolveReleaseBaseUrl,
  validateDownloadUrl,
  verifySha256,
  verifiedCachedCore,
  writeExecutableAtomically,
} from '../src/core.ts';

const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');

test('checksum match downloads, verifies, installs atomically with 0o755, and executes', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-core-ok-'));
  try {
    const payload = Buffer.from('#!/bin/sh\necho "CORE_OK"\nexit 0\n', 'utf8');
    const digest = sha256(payload);
    const manifestPath = path.join(dir, 'core-checksums.json');
    writeFileSync(manifestPath, JSON.stringify({ version: '0.1.0', targets: { 'x86_64-unknown-linux-gnu': digest } }));
    const dest = path.join(dir, 'cache', 'bin', '0.1.0', 'creditia-core');

    const installed = await downloadVerifiedCore({
      version: '0.1.0',
      target: 'x86_64-unknown-linux-gnu',
      url: 'https://example.test/creditia-core-x86_64-unknown-linux-gnu',
      destPath: dest,
      manifestPath,
      fetchImpl: async () => new Response(payload, { status: 200 }),
    });

    assert.equal(installed, dest);
    assert.equal(existsSync(dest), true);
    assert.deepEqual(readFileSync(dest), payload);
    if (process.platform !== 'win32') {
      assert.equal(statSync(dest).mode & 0o777, 0o755);
      const run = spawnSync(dest, [], { encoding: 'utf8' });
      assert.equal(run.status, 0);
      assert.equal(run.stdout.trim(), 'CORE_OK');
    }
    assert.deepEqual(readdirSync(path.dirname(dest)), ['creditia-core']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('checksum mismatch fails closed without creating cachedCore or leaving temp files', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-core-mismatch-'));
  try {
    const expectedPayload = Buffer.from('legit-core-binary', 'utf8');
    const tamperedPayload = Buffer.from('#!/bin/sh\necho "TAMPERED"\n', 'utf8');
    const manifestPath = path.join(dir, 'core-checksums.json');
    writeFileSync(
      manifestPath,
      JSON.stringify({
        version: '0.1.0',
        targets: { 'x86_64-unknown-linux-gnu': sha256(expectedPayload) },
      }),
    );
    const dest = path.join(dir, 'cache', 'bin', '0.1.0', 'creditia-core');

    await assert.rejects(
      () =>
        downloadVerifiedCore({
          version: '0.1.0',
          target: 'x86_64-unknown-linux-gnu',
          url: 'https://example.test/creditia-core-x86_64-unknown-linux-gnu',
          destPath: dest,
          manifestPath,
          fetchImpl: async () => new Response(tamperedPayload, { status: 200 }),
        }),
      (err: unknown) => err instanceof CoreDownloadError && err.code === 'checksum-mismatch',
    );

    assert.equal(existsSync(dest), false);
    assert.equal(existsSync(path.dirname(dest)), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('missing target entry fails closed without fetching or writing cachedCore', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-core-missing-'));
  try {
    const manifestPath = path.join(dir, 'core-checksums.json');
    writeFileSync(manifestPath, JSON.stringify({ version: '0.1.0', targets: {} }));
    const dest = path.join(dir, 'cache', 'bin', '0.1.0', 'creditia-core');
    let fetched = false;

    await assert.rejects(
      () =>
        downloadVerifiedCore({
          version: '0.1.0',
          target: 'x86_64-unknown-linux-gnu',
          url: 'https://example.test/creditia-core-x86_64-unknown-linux-gnu',
          destPath: dest,
          manifestPath,
          fetchImpl: async () => {
            fetched = true;
            return new Response('should-not-download', { status: 200 });
          },
        }),
      (err: unknown) => err instanceof CoreDownloadError && err.code === 'checksum-missing',
    );

    assert.equal(fetched, false);
    assert.equal(existsSync(dest), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('non-localhost http:// URLs are rejected while https:// and localhost/127.0.0.1 are permitted', async () => {
  assert.equal(
    validateDownloadUrl('https://github.com/WroughtMind/creditia/releases/download/v0.1.0/creditia-core'),
    'https://github.com/WroughtMind/creditia/releases/download/v0.1.0/creditia-core',
  );
  assert.equal(resolveReleaseBaseUrl('0.1.0', {}), 'https://github.com/WroughtMind/creditia/releases/download/v0.1.0');
  assert.equal(
    resolveReleaseBaseUrl('0.1.0', { CREDITIA_RELEASE_BASE_URL: 'http://localhost:8080/' }),
    'http://localhost:8080',
  );
  assert.equal(
    resolveReleaseBaseUrl('0.1.0', { CREDITIA_RELEASE_BASE_URL: 'http://127.0.0.1:9000/rel/' }),
    'http://127.0.0.1:9000/rel',
  );

  for (const badUrl of [
    'http://example.com/releases',
    'http://192.168.1.10/releases',
    'http://localhost.evil.com/releases',
    'http://localhost:8080@evil.com/releases',
    'file:///tmp/creditia-core',
    'ftp://example.com/creditia-core',
    'not-a-url',
  ]) {
    assert.throws(
      () => resolveReleaseBaseUrl('0.1.0', { CREDITIA_RELEASE_BASE_URL: badUrl }),
      (err: unknown) => err instanceof CoreDownloadError && err.code === 'invalid-url',
      `expected rejection for ${badUrl}`,
    );
  }

  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-core-http-'));
  try {
    const payload = Buffer.from('binary', 'utf8');
    const manifestPath = path.join(dir, 'core-checksums.json');
    writeFileSync(
      manifestPath,
      JSON.stringify({
        version: '0.1.0',
        targets: { 'x86_64-unknown-linux-gnu': sha256(payload) },
      }),
    );
    let fetched = false;
    await assert.rejects(
      () =>
        downloadVerifiedCore({
          version: '0.1.0',
          target: 'x86_64-unknown-linux-gnu',
          url: 'http://example.com/creditia-core-x86_64-unknown-linux-gnu',
          destPath: path.join(dir, 'creditia-core'),
          manifestPath,
          fetchImpl: async () => {
            fetched = true;
            return new Response(payload, { status: 200 });
          },
        }),
      (err: unknown) => err instanceof CoreDownloadError && err.code === 'invalid-url',
    );
    assert.equal(fetched, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('manifest version mismatch and malformed digests fail closed', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-core-manifest-'));
  try {
    const wrongVersion = path.join(dir, 'wrong-version.json');
    writeFileSync(wrongVersion, JSON.stringify({ version: '9.9.9', targets: {} }));
    assert.throws(
      () => loadCoreChecksums(wrongVersion, '0.1.0'),
      (err: unknown) => err instanceof CoreDownloadError && err.code === 'manifest-invalid',
    );

    const badDigest = path.join(dir, 'bad-digest.json');
    writeFileSync(
      badDigest,
      JSON.stringify({ version: '0.1.0', targets: { 'x86_64-unknown-linux-gnu': 'not-a-sha256' } }),
    );
    assert.throws(
      () => loadCoreChecksums(badDigest, '0.1.0'),
      (err: unknown) => err instanceof CoreDownloadError && err.code === 'manifest-invalid',
    );

    assert.equal(verifySha256(Buffer.from('abc'), 'invalid').ok, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('interrupted download leaves no partial file at cachedCore', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-core-interrupted-'));
  try {
    const payload = Buffer.from('complete-binary', 'utf8');
    const manifestPath = path.join(dir, 'core-checksums.json');
    writeFileSync(
      manifestPath,
      JSON.stringify({
        version: '0.1.0',
        targets: { 'x86_64-unknown-linux-gnu': sha256(payload) },
      }),
    );
    const dest = path.join(dir, 'cache', 'bin', '0.1.0', 'creditia-core');

    const failingRes = {
      ok: true,
      status: 200,
      arrayBuffer: async () => {
        throw new Error('ECONNRESET');
      },
    } as unknown as Response;

    await assert.rejects(
      () =>
        downloadVerifiedCore({
          version: '0.1.0',
          target: 'x86_64-unknown-linux-gnu',
          url: 'https://example.test/creditia-core-x86_64-unknown-linux-gnu',
          destPath: dest,
          manifestPath,
          fetchImpl: async () => failingRes,
        }),
      (err: unknown) => err instanceof CoreDownloadError && err.code === 'download-failed',
    );

    assert.equal(existsSync(dest), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('symlink squatting at temp path fails closed with EEXIST without modifying target', () => {
  if (process.platform === 'win32') return;
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-core-symlink-'));
  try {
    const binDir = path.join(dir, 'bin');
    mkdirSync(binDir, { recursive: true });
    const victim = path.join(dir, 'victim.txt');
    writeFileSync(victim, 'DO_NOT_OVERWRITE', 'utf8');

    const fixedHex = 'deadbeef1234';
    const dest = path.join(binDir, 'creditia-core');
    const squattedTmp = path.join(binDir, `.creditia-core.${process.pid}.${fixedHex}.tmp`);
    symlinkSync(victim, squattedTmp);

    assert.throws(
      () =>
        writeExecutableAtomically(dest, Buffer.from('attacker-bytes', 'utf8'), {
          randomHex: () => fixedHex,
        }),
      (err: unknown) =>
        err instanceof CoreDownloadError && err.code === 'install-failed' && err.details.code === 'EEXIST',
    );

    assert.equal(readFileSync(victim, 'utf8'), 'DO_NOT_OVERWRITE');
    assert.equal(existsSync(dest), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('temp file is cleaned up when chmod or rename fails during atomic install', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-core-cleanup-'));
  try {
    const dest = path.join(dir, 'bin', 'creditia-core');
    const bytes = Buffer.from('verified-bytes', 'utf8');

    assert.throws(
      () =>
        writeExecutableAtomically(dest, bytes, {
          chmodSync: () => {
            throw new Error('EPERM chmod');
          },
        }),
      (err: unknown) => err instanceof CoreDownloadError && err.code === 'install-failed',
    );
    assert.equal(existsSync(dest), false);
    assert.deepEqual(readdirSync(path.dirname(dest)), []);

    assert.throws(
      () =>
        writeExecutableAtomically(dest, bytes, {
          renameSync: () => {
            throw new Error('EXDEV rename');
          },
        }),
      (err: unknown) => err instanceof CoreDownloadError && err.code === 'install-failed',
    );
    assert.equal(existsSync(dest), false);
    assert.deepEqual(readdirSync(path.dirname(dest)), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CREDITIA_CORE override bypasses remote download and checksum verification', () => {
  if (process.platform === 'win32') return;
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-core-override-'));
  try {
    const fakeCore = path.join(dir, 'fake-core');
    writeFileSync(fakeCore, '#!/bin/sh\necho "LOCAL_OVERRIDE_OK"\n');
    chmodSync(fakeCore, 0o755);
    const cliEntry = path.join(import.meta.dirname, '../src/cli.ts');
    const res = spawnSync(process.execPath, [cliEntry, 'whoami'], {
      encoding: 'utf8',
      env: { ...process.env, CREDITIA_CORE: fakeCore, CREDITIA_HOME: path.join(dir, 'home') },
    });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stdout.trim(), 'LOCAL_OVERRIDE_OK');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a cached executable is reused only if it matches this version and target', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-verified-cache-'));
  try {
    const file = path.join(dir, 'core');
    const manifest = path.join(dir, 'checksums.json');
    writeFileSync(manifest, JSON.stringify({ version: '1', targets: { test: sha256('original') } }));
    assert.equal(verifiedCachedCore(file, manifest, '1', 'test'), false);
    writeFileSync(file, 'original');
    assert.equal(verifiedCachedCore(file, manifest, '1', 'test'), true);
    assert.equal(verifiedCachedCore(file, manifest, '2', 'test'), false);
    assert.equal(verifiedCachedCore(file, manifest, '1', 'other'), false);
    writeFileSync(file, 'changed');
    assert.equal(verifiedCachedCore(file, manifest, '1', 'test'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
