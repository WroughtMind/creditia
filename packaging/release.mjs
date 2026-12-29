// Release filenames are shared by the packager and website.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
export const ROOT = path.resolve(import.meta.dirname, '..');
export const version = JSON.parse(readFileSync(path.join(ROOT, 'packages/cli/package.json'))).version;
const mac = (arch, target, bundle) => ({ os: 'mac', arch, target, bundle, file: `creditia-gpui-${target}.${bundle}` });
const windows = 'x86_64-pc-windows-msvc', linux = 'x86_64-unknown-linux-gnu';
export const apps = [
  mac('aarch64','aarch64-apple-darwin','dmg'), mac('x64','x86_64-apple-darwin','dmg'),
  {os:'win',arch:'x64',target:windows,bundle:'nsis',file:`creditia-gpui-${windows}-setup.exe`},
  {os:'linux',arch:'x64',target:linux,bundle:'deb',file:`creditia-gpui-${linux}.deb`},
  {os:'linux',arch:'x64',target:linux,bundle:'tar.gz',file:`creditia-gpui-${linux}.tar.gz`},
  {os:'win',arch:'x64',target:windows,bundle:'zip',file:`creditia-gpui-${windows}.zip`},
  mac('aarch64','aarch64-apple-darwin','zip'), mac('x64','x86_64-apple-darwin','zip'),
];
export const cores = ['aarch64-apple-darwin', 'x86_64-apple-darwin', 'x86_64-unknown-linux-gnu', 'aarch64-unknown-linux-gnu', 'x86_64-pc-windows-msvc'];
export const coreFile = target => `creditia-core-${target}${target.includes('windows') ? '.exe' : ''}`;
export const coreChecksumsFile = 'core-checksums.json';
export const coreChecksums = hashes => ({
  version,
  targets: Object.fromEntries(cores.map(target => [target, hashes.get(coreFile(target))])),
});
const SHA256_RE = /^[a-f0-9]{64}$/i;
export function validateCoreChecksums(raw, expectedVersion = version, sourcePath = coreChecksumsFile) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw Error(`Invalid core checksums manifest (${sourcePath}): expected JSON object`);
  }
  if (raw.version !== expectedVersion) {
    throw Error(`Core checksums version mismatch (${sourcePath}): expected ${expectedVersion}, got ${String(raw.version)}`);
  }
  if (!raw.targets || typeof raw.targets !== 'object' || Array.isArray(raw.targets)) {
    throw Error(`Invalid core checksums manifest (${sourcePath}): expected targets object`);
  }
  const normalized = {};
  for (const [target, digest] of Object.entries(raw.targets)) {
    if (typeof digest !== 'string' || !SHA256_RE.test(digest)) {
      throw Error(`Invalid SHA-256 checksum for target "${target}" in ${sourcePath}`);
    }
    normalized[target] = digest.toLowerCase();
  }
  const missing = cores.filter(target => !normalized[target]);
  if (missing.length > 0) {
    throw Error(`Incomplete core checksums manifest (${sourcePath}): missing targets: ${missing.join(', ')}`);
  }
  return { version: expectedVersion, targets: Object.fromEntries(cores.map(target => [target, normalized[target]])) };
}
export function injectCoreChecksums({
  sourcePath = process.env.CREDITIA_CORE_CHECKSUMS,
  targetPath = path.join(ROOT, 'packages/cli/core-checksums.json'),
  expectedVersion = version,
} = {}) {
  const resolvedSource = typeof sourcePath === 'string' ? sourcePath.trim() : '';
  if (!resolvedSource) {
    throw Error('CREDITIA_CORE_CHECKSUMS is required and must point to a non-empty core-checksums.json');
  }
  const absSource = path.resolve(resolvedSource);
  const raw = JSON.parse(readFileSync(absSource, 'utf8'));
  const validated = validateCoreChecksums(raw, expectedVersion, absSource);
  writeFileSync(targetPath, JSON.stringify(validated, null, 2) + '\n');
  return validated;
}
// A protected environment approval alone does not make draft binaries downloadable.
export function verifyPublishedCores(release, checksums) {
  const { targets } = validateCoreChecksums(checksums);
  if (release?.tag_name !== 'v' + version || release.draft !== false || release.prerelease !== false || !release.published_at) {
    throw Error('Expected a published stable release for v' + version);
  }
  for (const target of cores) {
    const assets = release.assets.filter(a => a.name === coreFile(target));
    if (assets.length !== 1 || assets[0].state !== 'uploaded' || assets[0].digest !== 'sha256:' + targets[target]) {
      throw Error('Missing or mismatched public core asset for ' + target);
    }
  }
}

export function checkVersion(tag) {
  const cliPkg = JSON.parse(readFileSync(path.join(ROOT, 'packages/cli/package.json'), 'utf8'));
  if (!Array.isArray(cliPkg.files) || !cliPkg.files.includes(coreChecksumsFile)) {
    throw Error(`Missing "${coreChecksumsFile}" in packages/cli/package.json files`);
  }
  const renderer = 'packages/render/package.json';
  if (JSON.parse(readFileSync(path.join(ROOT, renderer))).version !== version) throw Error(`Version mismatch: ${renderer}`);
  const checksums = 'packages/cli/core-checksums.json';
  if (JSON.parse(readFileSync(path.join(ROOT, checksums))).version !== version) throw Error(`Version mismatch: ${checksums}`);
  for (const file of ['Cargo.toml', 'apps/gpui/Cargo.toml']) {
    if (/^version = "([^"]+)"/m.exec(readFileSync(path.join(ROOT, file), 'utf8'))?.[1] !== version) throw Error(`Version mismatch: ${file}`);
  }
  if (tag && tag !== `v${version}`) throw Error(`Tag ${tag} does not match v${version}`);
}
export function assemble(dir) {
  const files = [...cores.map(coreFile), ...apps.map(a => a.file)];
  const hashes = new Map(files.map(file => [file, createHash('sha256').update(readFileSync(path.join(dir, file))).digest('hex')]));
  for (const [file, hash] of hashes) writeFileSync(path.join(dir, `${file}.sha256`), `${hash}  ${file}\n`);
  writeFileSync(path.join(dir, 'SHA256SUMS'), [...hashes].map(([file, hash]) => `${hash}  ${file}\n`).join(''));
  writeFileSync(path.join(dir, coreChecksumsFile), JSON.stringify(coreChecksums(hashes), null, 2) + '\n');
  const template = readFileSync(path.join(ROOT, 'packaging/homebrew/Casks/creditia.rb.in'), 'utf8');
  writeFileSync(path.join(dir, 'creditia.rb'), template.replaceAll('@VERSION@', version)
    .replace('@ARM_SHA256@', hashes.get(apps[0].file)).replace('@INTEL_SHA256@', hashes.get(apps[1].file)));
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const [command, arg] = process.argv.slice(2);
  checkVersion(process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME : undefined);
  if (command === 'assemble') assemble(arg);
  else if (command === 'inject-checksums') injectCoreChecksums({ sourcePath: arg ?? process.env.CREDITIA_CORE_CHECKSUMS });
  else if (command !== 'check') throw Error('Usage: release.mjs check | assemble <dir> | inject-checksums [path]');
}
