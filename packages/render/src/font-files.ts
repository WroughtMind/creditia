// Node-only face resolution and bounded font buffer cache. The shared manifest also runs in browsers.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { FontFace } from './fonts.ts';

// The CLI build supplies the location of its bundled font packages.
declare const CREDITIA_BUNDLED_FONTS: string;
const require = createRequire(import.meta.url);
const paths = new Map<string, string>();

export const FONT_BUFFER_CACHE_LIMIT = 24 * 1024 * 1024;
const buffers = new Map<string, Buffer>();
let bufferBytes = 0;
let diskReads = 0;

export function fontBufferCacheStats(): { entries: number; bytes: number; reads: number } {
  return { entries: buffers.size, bytes: bufferBytes, reads: diskReads };
}

export function fontPath(face: FontFace): string {
  const key = `${face.pkg}/${face.dir}`;
  const cached = paths.get(key);
  if (cached) return cached;
  const bundled =
    typeof CREDITIA_BUNDLED_FONTS === 'string'
      ? path.join(import.meta.dirname, CREDITIA_BUNDLED_FONTS, face.pkg)
      : undefined;
  const root =
    bundled && existsSync(bundled)
      ? bundled
      : path.dirname(require.resolve(`@expo-google-fonts/${face.pkg}/package.json`));
  const dir = path.join(root, face.dir);
  // Match the installed filename (case-sensitive filesystems included).
  const names = readdirSync(dir);
  const name = names.find((name) => name.endsWith('.ttf')) ?? names.find((name) => name.endsWith('.otf'));
  if (!name) throw new Error(`Missing font: ${face.family} ${face.weight} (${key})`);
  const file = path.join(dir, name);
  paths.set(key, file);
  return file;
}

export function fontData(file: string): Buffer {
  const cached = buffers.get(file);
  if (cached) {
    buffers.delete(file);
    buffers.set(file, cached);
    return cached;
  }
  const bytes = readFileSync(file);
  diskReads++;
  while (bufferBytes + bytes.length > FONT_BUFFER_CACHE_LIMIT && buffers.size) {
    const first = buffers.keys().next().value!;
    bufferBytes -= buffers.get(first)!.length;
    buffers.delete(first);
  }
  if (bytes.length <= FONT_BUFFER_CACHE_LIMIT) {
    buffers.set(file, bytes);
    bufferBytes += bytes.length;
  }
  return bytes;
}

export function fontBuffer(face: FontFace): Buffer {
  return fontData(fontPath(face));
}
