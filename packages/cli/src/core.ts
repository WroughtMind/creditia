// 核心二进制的固定 SHA-256 校验、HTTPS 协议校验与原子安装（仅使用 Node.js 内置模块）。
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export interface CoreChecksumsManifest {
  version: string;
  targets: Record<string, string>;
}

export type CoreErrorCode =
  | 'manifest-invalid'
  | 'checksum-missing'
  | 'invalid-url'
  | 'download-failed'
  | 'checksum-mismatch'
  | 'install-failed';

export class CoreDownloadError extends Error {
  readonly code: CoreErrorCode;
  readonly details: Record<string, string | number | undefined>;

  constructor(code: CoreErrorCode, message: string, details: Record<string, string | number | undefined> = {}) {
    super(message);
    this.name = 'CoreDownloadError';
    this.code = code;
    this.details = details;
  }
}

const SHA256_RE = /^[a-f0-9]{64}$/i;
const LOCALHOST_HOSTS = new Set(['localhost', '127.0.0.1']);

export function validateDownloadUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new CoreDownloadError('invalid-url', `invalid release URL: ${rawUrl}`, { url: rawUrl });
  }
  const isHttps = parsed.protocol === 'https:';
  const isLocalHttp = parsed.protocol === 'http:' && LOCALHOST_HOSTS.has(parsed.hostname);
  if (!isHttps && !isLocalHttp) {
    throw new CoreDownloadError(
      'invalid-url',
      `insecure release URL protocol (${parsed.protocol}) for ${rawUrl}; only https:// is allowed (http:// is permitted only for localhost or 127.0.0.1)`,
      { url: rawUrl, protocol: parsed.protocol, hostname: parsed.hostname },
    );
  }
  return rawUrl;
}

export function resolveReleaseBaseUrl(version: string, env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.CREDITIA_RELEASE_BASE_URL?.trim();
  const baseUrl = raw && raw.length > 0
    ? raw
    : `https://github.com/WroughtMind/creditia/releases/download/v${version}`;
  return validateDownloadUrl(baseUrl).replace(/\/+$/, '');
}

export function loadCoreChecksums(manifestPath: string, expectedVersion: string): CoreChecksumsManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (err: any) {
    throw new CoreDownloadError(
      'manifest-invalid',
      `failed to load pinned core checksums manifest (${manifestPath}): ${err?.message ?? String(err)}`,
      { manifestPath },
    );
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new CoreDownloadError(
      'manifest-invalid',
      `invalid pinned core checksums manifest (${manifestPath})`,
      { manifestPath },
    );
  }
  const obj = parsed as { version?: unknown; targets?: unknown };
  if (obj.version !== expectedVersion) {
    throw new CoreDownloadError(
      'manifest-invalid',
      `pinned core checksums version mismatch: expected ${expectedVersion}, got ${String(obj.version)}`,
      { expectedVersion, manifestVersion: String(obj.version) },
    );
  }
  if (!obj.targets || typeof obj.targets !== 'object' || Array.isArray(obj.targets)) {
    throw new CoreDownloadError(
      'manifest-invalid',
      `invalid targets in pinned core checksums manifest (${manifestPath})`,
      { manifestPath },
    );
  }
  const targets: Record<string, string> = {};
  for (const [target, digest] of Object.entries(obj.targets as Record<string, unknown>)) {
    if (typeof digest !== 'string' || !SHA256_RE.test(digest)) {
      throw new CoreDownloadError(
        'manifest-invalid',
        `invalid SHA-256 digest for target ${target} in ${manifestPath}`,
        { target, manifestPath },
      );
    }
    targets[target] = digest.toLowerCase();
  }
  return { version: expectedVersion, targets };
}

export function getPinnedChecksum(manifest: CoreChecksumsManifest, target: string): string | null {
  const digest = manifest.targets[target];
  return typeof digest === 'string' && SHA256_RE.test(digest) ? digest.toLowerCase() : null;
}

export function verifySha256(bytes: Uint8Array, expectedHex: string): { ok: boolean; actualHex: string } {
  const actualBuf = createHash('sha256').update(bytes).digest();
  const actualHex = actualBuf.toString('hex');
  if (!SHA256_RE.test(expectedHex)) return { ok: false, actualHex };
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const ok = actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf);
  return { ok, actualHex };
}

export interface AtomicWriteFs {
  mkdirSync?: typeof mkdirSync;
  writeFileSync?: typeof writeFileSync;
  chmodSync?: typeof chmodSync;
  renameSync?: typeof renameSync;
  rmSync?: typeof rmSync;
  randomHex?: () => string;
}

export function writeExecutableAtomically(destPath: string, bytes: Uint8Array, fsOps: AtomicWriteFs = {}): void {
  const mkdir = fsOps.mkdirSync ?? mkdirSync;
  const write = fsOps.writeFileSync ?? writeFileSync;
  const chmod = fsOps.chmodSync ?? chmodSync;
  const rename = fsOps.renameSync ?? renameSync;
  const rm = fsOps.rmSync ?? rmSync;
  const randomHex = fsOps.randomHex ?? (() => randomBytes(6).toString('hex'));

  const dir = path.dirname(destPath);
  mkdir(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${path.basename(destPath)}.${process.pid}.${randomHex()}.tmp`);
  let created = false;
  try {
    write(tmpPath, bytes, { mode: 0o600, flag: 'wx' });
    created = true;
    chmod(tmpPath, 0o755);
    rename(tmpPath, destPath);
  } catch (err: any) {
    if (created) {
      try {
        rm(tmpPath, { force: true });
      } catch {
        // ignore cleanup error so the original failure is surfaced
      }
    }
    throw new CoreDownloadError(
      'install-failed',
      `failed to install verified creditia-core to ${destPath}: ${err?.message ?? String(err)}`,
      { destPath, code: err?.code },
    );
  }
}

export interface DownloadVerifiedCoreOptions {
  version: string;
  target: string;
  url: string;
  destPath: string;
  manifestPath?: string;
  manifest?: CoreChecksumsManifest;
  fetchImpl?: typeof fetch;
  fsOps?: AtomicWriteFs;
  onDownloadStart?: (url: string) => void;
}

// Existing cache entries may predate checksum pinning. Validate them before every reuse.
export function verifiedCachedCore(file: string, manifestPath: string, version: string, target: string): boolean {
  try {
    if (!lstatSync(file).isFile()) return false;
    const expected = getPinnedChecksum(loadCoreChecksums(manifestPath, version), target);
    return !!expected && verifySha256(readFileSync(file), expected).ok;
  } catch {
    return false;
  }
}

export async function downloadVerifiedCore(options: DownloadVerifiedCoreOptions): Promise<string> {
  const { version, target, url, destPath } = options;
  validateDownloadUrl(url);
  const manifest = options.manifest ?? loadCoreChecksums(options.manifestPath!, version);
  if (manifest.version !== version) {
    throw new CoreDownloadError(
      'manifest-invalid',
      `pinned core checksums version mismatch: expected ${version}, got ${manifest.version}`,
      { expectedVersion: version, manifestVersion: manifest.version },
    );
  }
  const expected = getPinnedChecksum(manifest, target);
  if (!expected) {
    throw new CoreDownloadError(
      'checksum-missing',
      `no pinned SHA-256 checksum for creditia-core v${version} (${target})`,
      { version, target },
    );
  }

  options.onDownloadStart?.(url);
  const fetchFn = options.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchFn(url);
  } catch (err: any) {
    throw new CoreDownloadError(
      'download-failed',
      `download failed: ${url} (${err?.message ?? String(err)})`,
      { url },
    );
  }
  if (res.url) validateDownloadUrl(res.url);
  if (!res.ok) {
    throw new CoreDownloadError(
      'download-failed',
      `download failed (${res.status}): ${url}`,
      { url, status: res.status },
    );
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch (err: any) {
    throw new CoreDownloadError(
      'download-failed',
      `download interrupted: ${url} (${err?.message ?? String(err)})`,
      { url },
    );
  }

  const { ok, actualHex } = verifySha256(bytes, expected);
  if (!ok) {
    throw new CoreDownloadError(
      'checksum-mismatch',
      `SHA-256 checksum mismatch for ${url}: expected ${expected}, got ${actualHex}`,
      { url, target, expected, actual: actualHex },
    );
  }

  writeExecutableAtomically(destPath, bytes, options.fsOps);
  return destPath;
}
