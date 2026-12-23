// Shared browser helpers for copying PNG images via ClipboardItem and sharing PNG files via Web Share API.

export interface ShareEnv {
  clipboard?: { write?: (items: unknown[]) => Promise<void> };
  ClipboardItem?: new (items: Record<string, Blob | Promise<Blob>>) => unknown;
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data?: ShareData) => boolean;
  File?: typeof File;
}

export type CopyImageResult =
  | { status: 'copied' }
  | { status: 'downloaded'; reason: 'unsupported' | 'failed'; error?: unknown };

export type ShareImageResult =
  | { status: 'shared' }
  | { status: 'cancelled' }
  | { status: 'unsupported' }
  | { status: 'failed'; error: unknown };

function defaultEnv(): ShareEnv {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  return {
    clipboard: nav?.clipboard,
    ClipboardItem: typeof ClipboardItem !== 'undefined' ? (ClipboardItem as ShareEnv['ClipboardItem']) : undefined,
    share: typeof nav?.share === 'function' ? nav.share.bind(nav) : undefined,
    canShare: typeof nav?.canShare === 'function' ? nav.canShare.bind(nav) : undefined,
    File: typeof File !== 'undefined' ? File : undefined,
  };
}

export function canCopyImage(env: ShareEnv = defaultEnv()): boolean {
  return typeof env.clipboard?.write === 'function' && typeof env.ClipboardItem === 'function';
}

export function canShareImage(env: ShareEnv = defaultEnv(), filename = 'creditia.png'): boolean {
  if (typeof env.share !== 'function' || typeof env.canShare !== 'function' || typeof env.File !== 'function') {
    return false;
  }
  try {
    const probe = new env.File([new Uint8Array(1)], filename, { type: 'image/png' });
    return Boolean(env.canShare({ files: [probe] }));
  } catch {
    return false;
  }
}

function isPromiseLike<T>(value: T | Promise<T>): value is Promise<T> {
  return typeof value === 'object' && value !== null && typeof (value as Promise<T>).then === 'function';
}

/**
 * Copies a PNG Blob (or Promise<Blob>) to the system clipboard.
 * Invokes navigator.clipboard.write immediately to preserve the user click gesture.
 * Falls back to the provided download callback when clipboard copy is unavailable or fails.
 */
export async function copyPng(
  blobOrPromise: Blob | Promise<Blob>,
  fallbackDownload?: () => void | Promise<void>,
  env: ShareEnv = defaultEnv(),
): Promise<CopyImageResult> {
  if (!canCopyImage(env)) {
    if (fallbackDownload) await fallbackDownload();
    return { status: 'downloaded', reason: 'unsupported' };
  }
  try {
    await env.clipboard!.write!([new env.ClipboardItem!({ 'image/png': blobOrPromise })]);
    return { status: 'copied' };
  } catch (firstError) {
    // Older browsers may reject Promise-valued ClipboardItem payloads; retry once with the resolved Blob.
    if (isPromiseLike(blobOrPromise)) {
      const resolved = await blobOrPromise;
      try {
        await env.clipboard!.write!([new env.ClipboardItem!({ 'image/png': resolved })]);
        return { status: 'copied' };
      } catch (secondError) {
        if (fallbackDownload) await fallbackDownload();
        return { status: 'downloaded', reason: 'failed', error: secondError };
      }
    }
    if (fallbackDownload) await fallbackDownload();
    return { status: 'downloaded', reason: 'failed', error: firstError };
  }
}

/**
 * Shares a PNG Blob (or Promise<Blob>) via the Web Share API when file sharing is supported.
 */
export async function sharePng(
  blobOrPromise: Blob | Promise<Blob>,
  filename: string,
  meta: { title?: string; text?: string } = {},
  env: ShareEnv = defaultEnv(),
): Promise<ShareImageResult> {
  if (!canShareImage(env, filename)) {
    return { status: 'unsupported' };
  }
  const blob = await blobOrPromise;
  const file = new env.File!([blob], filename, { type: 'image/png' });
  const data: ShareData = {
    files: [file],
    ...(meta.title ? { title: meta.title } : {}),
    ...(meta.text ? { text: meta.text } : {}),
  };
  try {
    if (!env.canShare!({ files: [file] })) return { status: 'unsupported' };
    await env.share!(data);
    return { status: 'shared' };
  } catch (error: any) {
    if (error?.name === 'AbortError') return { status: 'cancelled' };
    return { status: 'failed', error };
  }
}
