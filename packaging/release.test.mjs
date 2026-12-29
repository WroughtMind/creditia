import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { apps, cores, coreFile, coreChecksumsFile, assemble, checkVersion, injectCoreChecksums, verifyPublishedCores, version } from './release.mjs';

test('incomplete candidates cannot be assembled', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-release-'));
  try { assert.throws(() => assemble(dir), /ENOENT/); }
  finally { rmSync(dir, { recursive: true, force: true }); }
});
test('checksums and Homebrew cask refer to the final architecture-specific bytes', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-release-'));
  try {
    for (const f of [...cores.map(coreFile), ...apps.map(a => a.file)]) writeFileSync(path.join(dir, f), f);
    assemble(dir);
    for (const a of apps) assert.equal(readFileSync(path.join(dir, a.file + '.sha256'), 'utf8'), `${createHash('sha256').update(a.file).digest('hex')}  ${a.file}\n`);
    const coreManifest = JSON.parse(readFileSync(path.join(dir, coreChecksumsFile), 'utf8'));
    assert.equal(coreManifest.version, version);
    assert.deepEqual(Object.keys(coreManifest.targets), cores);
    for (const target of cores) {
      const f = coreFile(target);
      assert.equal(coreManifest.targets[target], createHash('sha256').update(f).digest('hex'));
    }
    const cask = readFileSync(path.join(dir, 'creditia.rb'), 'utf8');
    assert.ok(cask.includes(`version "${version}"`));
    for (const a of apps.filter(a => a.os === 'mac' && a.bundle === 'dmg')) assert.ok(cask.includes(createHash('sha256').update(a.file).digest('hex')));
    assert.ok(!cask.includes('@VERSION@') && !cask.includes('xattr') && !cask.includes('postflight'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('a different release tag cannot package this version', () => {
  checkVersion(`v${version}`);
  assert.throws(() => checkVersion('v999.0.0'), /does not match/);
});
test('injectCoreChecksums writes valid manifest and fails closed when missing, empty, or incomplete', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-inject-'));
  try {
    const dest = path.join(dir, 'out-core-checksums.json');
    assert.throws(() => injectCoreChecksums({ sourcePath: '', targetPath: dest }), /CREDITIA_CORE_CHECKSUMS is required/);

    const emptyPath = path.join(dir, 'empty.json');
    writeFileSync(emptyPath, JSON.stringify({ version, targets: {} }));
    assert.throws(() => injectCoreChecksums({ sourcePath: emptyPath, targetPath: dest }), /Incomplete core checksums manifest/);

    const partialPath = path.join(dir, 'partial.json');
    writeFileSync(partialPath, JSON.stringify({
      version,
      targets: { [cores[0]]: 'a'.repeat(64) },
    }));
    assert.throws(() => injectCoreChecksums({ sourcePath: partialPath, targetPath: dest }), /Incomplete core checksums manifest/);

    const validPath = path.join(dir, 'valid.json');
    const targets = Object.fromEntries(cores.map((t, i) => [t, String(i).repeat(64)]));
    writeFileSync(validPath, JSON.stringify({ version, targets }));
    const injected = injectCoreChecksums({ sourcePath: validPath, targetPath: dest });
    assert.equal(injected.version, version);
    assert.deepEqual(injected.targets, targets);
    assert.deepEqual(JSON.parse(readFileSync(dest, 'utf8')), injected);

    const script = fileURLToPath(new URL('./release.mjs', import.meta.url));
    const envWithoutChecksums = { ...process.env };
    delete envWithoutChecksums.CREDITIA_CORE_CHECKSUMS;
    const missingCli = spawnSync(process.execPath, [script, 'inject-checksums'], {
      encoding: 'utf8',
      env: envWithoutChecksums,
    });
    assert.notEqual(missingCli.status, 0);
    assert.match(missingCli.stderr, /CREDITIA_CORE_CHECKSUMS is required/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('npm gate requires an exact public stable release with all five verified assets', () => {
  const targets = Object.fromEntries(cores.map(t => [t, createHash('sha256').update(t).digest('hex')]));
  const published = {
    tag_name: 'v' + version, draft: false, prerelease: false, published_at: '2026-01-01T00:00:00Z',
    assets: cores.map(t => ({ name: coreFile(t), state: 'uploaded', digest: 'sha256:' + targets[t] })),
  };
  const check = patch => verifyPublishedCores({ ...published, ...patch }, { version, targets });
  assert.doesNotThrow(() => check({}));
  for (const patch of [{ draft: true }, { prerelease: true }, { published_at: null }, { tag_name: 'v0.0.0-bad' },
    { assets: published.assets.slice(1) }, { assets: [...published.assets, published.assets[0]] },
    { assets: published.assets.map(a => ({ ...a, digest: 'sha256:' + '0'.repeat(64) })) }]) {
    assert.throws(() => check(patch), /stable release|public core asset/);
  }
});
