import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

export const TARGETS: Record<string, string> = {
  'darwin-arm64': 'aarch64-apple-darwin',
  'darwin-x64': 'x86_64-apple-darwin',
  'linux-x64': 'x86_64-unknown-linux-gnu',
  'linux-arm64': 'aarch64-unknown-linux-gnu',
  'win32-x64': 'x86_64-pc-windows-msvc',
};

export function coreExeName(platform: string = process.platform): string {
  return platform === 'win32' ? 'creditia-core.exe' : 'creditia-core';
}

export function coreAssetName(target: string, platform: string = process.platform): string {
  return `creditia-core-${target}${platform === 'win32' ? '.exe' : ''}`;
}

export function cachedCorePath(version: string, env: NodeJS.ProcessEnv = process.env, platform: string = process.platform): string {
  const home = env.CREDITIA_HOME ?? path.join(env.HOME ?? env.USERPROFILE ?? '.', '.creditia');
  return path.join(home, 'bin', version, coreExeName(platform));
}

export interface ResolveCoreOptions {
  version: string;
  pkgRoot: string;
  repoRoot?: string;
  env?: NodeJS.ProcessEnv;
  platform?: string;
  arch?: string;
}

/**
 * Resolve creditia-core in order:
 * 1. CREDITIA_CORE env var
 * 2. Local repo build (target/release, target/debug)
 * 3. Bundled package binary (bin/<platform>-<arch>/)
 * 4. Cached downloaded binary (~/.creditia/bin/<version>/)
 * 5. PATH lookup (which / where)
 */
export function resolveCorePath(opts: ResolveCoreOptions): string | null {
  const env = opts.env ?? process.env;
  const platform = opts.platform ?? process.platform;
  const arch = opts.arch ?? process.arch;
  const exe = coreExeName(platform);

  if (env.CREDITIA_CORE) return env.CREDITIA_CORE;

  const candidates: string[] = [];
  if (opts.repoRoot) {
    candidates.push(
      path.join(opts.repoRoot, 'target/release', exe),
      path.join(opts.repoRoot, 'target/debug', exe),
    );
  }
  candidates.push(
    path.join(opts.pkgRoot, 'bin', `${platform}-${arch}`, exe),
    cachedCorePath(opts.version, env, platform),
  );

  for (const p of candidates) {
    if (existsSync(p)) return p;
  }

  const which = spawnSync(platform === 'win32' ? 'where' : 'which', [exe], { encoding: 'utf8', env });
  const hit = which.status === 0 ? which.stdout.split(/\r?\n/)[0]?.trim() : '';
  return hit || null;
}

/**
 * Parse a standard SHA256SUMS file into a Map<filename, lowercase-sha256-hex>.
 */
export function parseSha256Sums(content: string): Map<string, string> {
  const sums = new Map<string, string>();
  for (const rawLine of content.replace(/\r/g, '').split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = /^([a-fA-F0-9]{64})\s+\*?(.+)$/.exec(line);
    if (!match) continue;
    sums.set(match[2].trim(), match[1].toLowerCase());
  }
  return sums;
}

export interface EnsureCoreOptions extends ResolveCoreOptions {
  lang: 'zh' | 'en';
  json?: boolean;
  log?: (msg: string) => void;
  fetchImpl?: typeof fetch;
}

const fallbackHint = (lang: 'zh' | 'en') =>
  lang === 'en'
    ? 'Offline or custom setup: build from source with `cargo build --release -p creditia-cli` (or install via `packaging/install-core.sh`) and set `CREDITIA_CORE=/path/to/creditia-core`.'
    : '离线或自定义环境：可从源码执行 `cargo build --release -p creditia-cli`（或使用 `packaging/install-core.sh`），再设置 `CREDITIA_CORE=/path/to/creditia-core`。';

/**
 * Resolve an existing creditia-core binary or download, SHA-256 verify, and cache it.
 * Fails closed on any HTTP, network, missing-checksum, or digest-mismatch error.
 */
export async function ensureCoreBinary(opts: EnsureCoreOptions): Promise<string> {
  const found = resolveCorePath(opts);
  if (found) return found;

  const env = opts.env ?? process.env;
  const platform = opts.platform ?? process.platform;
  const arch = opts.arch ?? process.arch;
  const lang = opts.lang;
  const L = (zh: string, en: string) => (lang === 'en' ? en : zh);
  const fetchFn = opts.fetchImpl ?? fetch;

  const target = TARGETS[`${platform}-${arch}`];
  if (!target) {
    throw new Error(
      `${L(`这个平台（${platform}-${arch}）没有预编译的分析核心`, `no prebuilt analysis core for this platform (${platform}-${arch})`)}\n${fallbackHint(lang)}`,
    );
  }

  const baseUrl = (env.CREDITIA_RELEASE_BASE_URL ?? `https://github.com/WroughtMind/creditia/releases/download/v${opts.version}`).replace(/\/+$/, '');
  const asset = coreAssetName(target, platform);
  const binUrl = `${baseUrl}/${asset}`;
  const sumsUrl = `${baseUrl}/SHA256SUMS`;

  if (!opts.json) {
    (opts.log ?? console.error)(L(`第一次运行，下载并校验分析核心：${binUrl}`, `First run: downloading and verifying analysis core: ${binUrl}`));
  }

  let sumsRes: Response;
  try {
    sumsRes = await fetchFn(sumsUrl);
  } catch (err: any) {
    throw new Error(
      `${L(`下载校验文件失败（${err?.message ?? err}）：${sumsUrl}`, `failed to download checksums (${err?.message ?? err}): ${sumsUrl}`)}\n${fallbackHint(lang)}`,
    );
  }
  if (!sumsRes.ok) {
    throw new Error(
      `${L(`下载校验文件失败（HTTP ${sumsRes.status}）：${sumsUrl}`, `failed to download checksums (HTTP ${sumsRes.status}): ${sumsUrl}`)}\n${fallbackHint(lang)}`,
    );
  }

  const sums = parseSha256Sums(await sumsRes.text());
  const expected = sums.get(asset);
  if (!expected) {
    throw new Error(
      `${L(`校验文件 SHA256SUMS 中缺少 ${asset} 的摘要，已中止安装`, `SHA256SUMS is missing an entry for ${asset}; refusing to install unverified binary`)}\n${fallbackHint(lang)}`,
    );
  }

  let binRes: Response;
  try {
    binRes = await fetchFn(binUrl);
  } catch (err: any) {
    throw new Error(
      `${L(`下载分析核心失败（${err?.message ?? err}）：${binUrl}`, `failed to download analysis core (${err?.message ?? err}): ${binUrl}`)}\n${fallbackHint(lang)}`,
    );
  }
  if (!binRes.ok) {
    throw new Error(
      `${L(`下载分析核心失败（HTTP ${binRes.status}）：${binUrl}`, `failed to download analysis core (HTTP ${binRes.status}): ${binUrl}`)}\n${fallbackHint(lang)}`,
    );
  }

  const bytes = new Uint8Array(await binRes.arrayBuffer());
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== expected) {
    throw new Error(
      `${L(
        `分析核心 SHA-256 校验失败（期望 ${expected}，实际 ${actual}），已拒绝缓存`,
        `SHA-256 checksum mismatch for ${asset} (expected ${expected}, got ${actual}); refusing to cache unverified binary`,
      )}\n${fallbackHint(lang)}`,
    );
  }

  const out = cachedCorePath(opts.version, env, platform);
  mkdirSync(path.dirname(out), { recursive: true });
  const tmp = `${out}.tmp-${process.pid}-${Date.now()}`;
  try {
    writeFileSync(tmp, bytes, { mode: 0o755 });
    renameSync(tmp, out);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
  return out;
}
