import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { apps, cores, coreFile, assemble, checkVersion, checkReleaseSync, version } from './release.mjs';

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
    const cask = readFileSync(path.join(dir, 'creditia.rb'), 'utf8');
    assert.ok(cask.includes(`version "${version}"`));
    for (const a of apps.filter(a => a.os === 'mac' && a.bundle === 'dmg')) assert.ok(cask.includes(createHash('sha256').update(a.file).digest('hex')));
    assert.ok(!cask.includes('@VERSION@') && !cask.includes('xattr') && !cask.includes('postflight'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('a different release tag cannot package this version', () => {
  checkVersion(`v${version}`);
  assert.throws(() => checkVersion('v999.0.0'), /does not match/);
  assert.throws(() => checkVersion('gpui-v0.1.0-rc.1'), /Invalid release tag format/);
});

function writeReleaseFixture(root, overrides = {}) {
  const ver = overrides.cliVersion ?? '1.2.3';
  const files = {
    'packages/cli/package.json': JSON.stringify({
      name: overrides.cliName ?? 'creditia',
      version: ver,
      bin: { creditia: './bin/creditia.mjs' },
      files: overrides.cliFiles ?? ['bin', 'dist', 'README.md'],
    }),
    'packages/cli/package-lock.json': JSON.stringify({
      name: 'creditia',
      version: overrides.lockVersion ?? ver,
      packages: { '': { name: 'creditia', version: overrides.lockRootVersion ?? ver } },
    }),
    'packages/render/package.json': JSON.stringify({ name: '@creditia/render', version: overrides.renderVersion ?? ver }),
    'Cargo.toml': `[workspace.package]\nversion = "${overrides.cargoVersion ?? ver}"\n`,
    'crates/cli/Cargo.toml': overrides.coreCrateToml ?? '[package]\nname = "creditia-cli"\nversion.workspace = true\n',
    'apps/gpui/Cargo.toml': `[package]\nname = "creditia-gpui"\nversion = "${overrides.gpuiVersion ?? ver}"\n`,
  };
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
}

test('checkReleaseSync verifies npm, Cargo, and release tag synchronization', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-sync-'));
  try {
    writeReleaseFixture(dir);
    assert.equal(checkReleaseSync({ root: dir, tag: 'v1.2.3' }), '1.2.3');

    writeReleaseFixture(dir, { cargoVersion: '1.2.4' });
    assert.throws(() => checkReleaseSync({ root: dir, tag: 'v1.2.3' }), /Version mismatch: Cargo\.toml/);

    writeReleaseFixture(dir, { coreCrateToml: '[package]\nname = "creditia-cli"\nversion = "9.9.9"\n' });
    assert.throws(() => checkReleaseSync({ root: dir, tag: 'v1.2.3' }), /Version mismatch: crates\/cli\/Cargo\.toml/);

    writeReleaseFixture(dir, { lockVersion: '1.2.0' });
    assert.throws(() => checkReleaseSync({ root: dir, tag: 'v1.2.3' }), /Version mismatch: packages\/cli\/package-lock\.json/);

    writeReleaseFixture(dir, { cliFiles: ['dist'] });
    assert.throws(() => checkReleaseSync({ root: dir }), /Missing "bin"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('release.mjs check CLI supports --tag validation', () => {
  const script = fileURLToPath(new URL('./release.mjs', import.meta.url));
  const ok = spawnSync(process.execPath, [script, 'check', '--tag', `v${version}`], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  const bad = spawnSync(process.execPath, [script, 'check', '--tag', 'v9.9.9'], { encoding: 'utf8' });
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /does not match/);
});
