// Release filenames are shared by the packager and website.
import { readFileSync, writeFileSync,  } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
export function checkReleaseSync({ root = ROOT, tag } = {}) {
  const cliPkgPath = path.join(root, 'packages/cli/package.json');
  const cliPkg = JSON.parse(readFileSync(cliPkgPath, 'utf8'));
  const ver = cliPkg.version;
  if (typeof ver !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(ver)) {
    throw Error(`Invalid version in packages/cli/package.json: ${ver}`);
  }
  if (cliPkg.name !== 'creditia') throw Error(`Unexpected npm package name in packages/cli/package.json: ${cliPkg.name}`);
  if (!cliPkg.bin?.creditia) throw Error('Missing bin.creditia in packages/cli/package.json');
  const files = Array.isArray(cliPkg.files) ? cliPkg.files : [];
  for (const required of ['bin', 'dist']) {
    if (!files.includes(required)) throw Error(`Missing "${required}" in packages/cli/package.json files`);
  }

  const cliLockPath = path.join(root, 'packages/cli/package-lock.json');
  try {
    const cliLock = JSON.parse(readFileSync(cliLockPath, 'utf8'));
    if (cliLock.version !== ver || cliLock.packages?.['']?.version !== ver) {
      throw Error('Version mismatch: packages/cli/package-lock.json');
    }
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
  }

  const renderer = 'packages/render/package.json';
  if (JSON.parse(readFileSync(path.join(root, renderer), 'utf8')).version !== ver) {
    throw Error(`Version mismatch: ${renderer}`);
  }
  for (const file of ['Cargo.toml', 'apps/gpui/Cargo.toml']) {
    if (/^version = "([^"]+)"/m.exec(readFileSync(path.join(root, file), 'utf8'))?.[1] !== ver) {
      throw Error(`Version mismatch: ${file}`);
    }
  }
  const coreCrate = 'crates/cli/Cargo.toml';
  const coreCrateToml = readFileSync(path.join(root, coreCrate), 'utf8');
  const inheritsWorkspace = /^version\.workspace\s*=\s*true/m.test(coreCrateToml);
  const explicitCrateVer = /^version = "([^"]+)"/m.exec(coreCrateToml)?.[1];
  if (!inheritsWorkspace && explicitCrateVer !== ver) {
    throw Error(`Version mismatch: ${coreCrate}`);
  }
  if (tag !== undefined) {
    if (!/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(tag)) throw Error(`Invalid release tag format: ${tag}`);
    if (tag !== `v${ver}`) throw Error(`Tag ${tag} does not match v${ver}`);
  }
  return ver;
}
export function checkVersion(tag) {
  return checkReleaseSync({ root: ROOT, tag });
}
export function assemble(dir) {
  const files = [...cores.map(coreFile), ...apps.map(a => a.file)];
  const hashes = new Map(files.map(file => [file, createHash('sha256').update(readFileSync(path.join(dir, file))).digest('hex')]));
  for (const [file, hash] of hashes) writeFileSync(path.join(dir, `${file}.sha256`), `${hash}  ${file}\n`);
  writeFileSync(path.join(dir, 'SHA256SUMS'), [...hashes].map(([file, hash]) => `${hash}  ${file}\n`).join(''));
  const template = readFileSync(path.join(ROOT, 'packaging/homebrew/Casks/creditia.rb.in'), 'utf8');
  writeFileSync(path.join(dir, 'creditia.rb'), template.replaceAll('@VERSION@', version)
    .replace('@ARM_SHA256@', hashes.get(apps[0].file)).replace('@INTEL_SHA256@', hashes.get(apps[1].file)));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  let tag = process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME : undefined;
  const tagFlagIdx = rest.indexOf('--tag');
  if (tagFlagIdx >= 0) {
    tag = rest[tagFlagIdx + 1];
    if (!tag) throw Error('Usage: release.mjs check [--tag vX.Y.Z] | assemble <dir>');
  }
  checkVersion(tag);
  if (command === 'assemble') assemble(rest[0]);
  else if (command !== 'check') throw Error('Usage: release.mjs check [--tag vX.Y.Z] | assemble <dir>');
}
