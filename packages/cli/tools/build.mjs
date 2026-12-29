import fs from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
import { copyRuntimeFonts } from '../../render/tools/font-assets.mjs';
import { buildReplayShell, esbuildPlayer } from '../../../site/app/tools/replay.mjs';
import manifest from '../package.json' with { type: 'json' };

const cli = path.resolve(import.meta.dirname, '..');
const render = path.resolve(cli, '../render');
const dist = path.join(cli, 'dist');
const checksumsTarget = path.join(cli, 'core-checksums.json');
const requiredTargets = [
  'aarch64-apple-darwin',
  'x86_64-apple-darwin',
  'x86_64-unknown-linux-gnu',
  'aarch64-unknown-linux-gnu',
  'x86_64-pc-windows-msvc',
];
const envChecksums = process.env.CREDITIA_CORE_CHECKSUMS?.trim();
const requireComplete = Boolean(envChecksums) || process.env.CREDITIA_REQUIRE_CORE_CHECKSUMS === '1';
const checksumsSource = envChecksums ? path.resolve(envChecksums) : checksumsTarget;

function validateChecksums(raw, expectedVersion, sourcePath, strict) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Invalid core checksums manifest (${sourcePath}): expected JSON object`);
  }
  if (raw.version !== expectedVersion) {
    throw new Error(
      `Core checksums version mismatch (${sourcePath}): expected ${expectedVersion}, got ${String(raw.version)}`,
    );
  }
  if (!raw.targets || typeof raw.targets !== 'object' || Array.isArray(raw.targets)) {
    throw new Error(`Invalid core checksums manifest (${sourcePath}): expected targets object`);
  }
  const normalized = {};
  for (const [target, digest] of Object.entries(raw.targets)) {
    if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/i.test(digest)) {
      throw new Error(`Invalid SHA-256 checksum for target "${target}" in ${sourcePath}`);
    }
    normalized[target] = digest.toLowerCase();
  }
  if (strict) {
    const missing = requiredTargets.filter((target) => !normalized[target]);
    if (missing.length > 0) {
      throw new Error(`Incomplete core checksums manifest (${sourcePath}): missing targets: ${missing.join(', ')}`);
    }
  }
  return { version: raw.version, targets: normalized };
}

const checksumsData = validateChecksums(
  JSON.parse(await fs.readFile(checksumsSource, 'utf8')),
  manifest.version,
  checksumsSource,
  requireComplete,
);
if (checksumsSource !== checksumsTarget) {
  await fs.writeFile(checksumsTarget, JSON.stringify(checksumsData, null, 2) + '\n');
}
const staging = await fs.mkdtemp(path.join(cli, '.dist-'));
try {
  // Bundle the used weights of the largest font families from the renderer's
  // pinned npm install. Remaining families resolve as regular dependencies.
  await copyRuntimeFonts(
    render,
    path.join(staging, 'fonts'),
    (pkg) => !manifest.dependencies[`@expo-google-fonts/${pkg}`],
  );
  await fs.writeFile(path.join(staging, 'vibe.html'), await buildReplayShell((entry) => esbuildPlayer(build, entry)));
  const pack = path.join(staging, 'pack');
  await fs.mkdir(pack);
  for (const name of ['studio.html', 'studio.css', 'studio.js']) {
    await fs.copyFile(path.resolve(cli, '../../site/app/src/pack', name), path.join(pack, name));
  }
  await build({
    absWorkingDir: cli,
    entryPoints: ['src/cli.ts'],
    bundle: true,
    splitting: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    outdir: staging,
    outExtension: { '.js': '.mjs' },
    packages: 'external',
    define: { CREDITIA_BUNDLED_FONTS: JSON.stringify('fonts'), CREDITIA_BUNDLED_PACK: JSON.stringify('pack') },
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  });
  await fs.rm(dist, { recursive: true, force: true });
  await fs.rename(staging, dist);
} finally {
  await fs.rm(staging, { recursive: true, force: true });
}
