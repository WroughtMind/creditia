import { existsSync } from 'node:fs';
import { readFile, mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildReplay, type Lang } from '../../render/src/vibe/archive.ts';
import { fillReplay } from '../../render/src/vibe/document.ts';
import { posterIds, posterSvg, type PosterId } from '../../render/src/vibe/posters.ts';
import type { ToyArt } from '../../render/src/vibe/story.ts';
import { FONTS } from '../../render/src/fonts.ts';
import { fontPath } from '../../render/src/font-files.ts';
import { resvg } from '../../render/src/resvg.ts';

async function shell(): Promise<string> {
  const packaged = new URL('./vibe.html', import.meta.url);
  if (existsSync(packaged)) return readFile(packaged, 'utf8');
  // A source checkout can run the CLI directly, before its first package build.
  const { buildReplayShell, esbuildPlayer } = await import(
    new URL('../../../site/app/tools/replay.mjs', import.meta.url).href
  );
  const { build } = await import('esbuild');
  return buildReplayShell((entry: string) => esbuildPlayer(build, entry));
}
export async function exportVibe(raw: unknown, destination: string, lang: Lang, named: boolean) {
  const replay = buildReplay(raw, named),
    html = await shell(),
    out = path.resolve(destination);
  const isDirectory = (
    await stat(out).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return null;
      throw e;
    })
  )?.isDirectory();
  const ext = isDirectory ? '' : path.extname(out).toLowerCase();
  if (ext === '.html') {
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, fillReplay(html, { replay, lang, named }));
    return [out];
  }
  if (ext && ext !== '.png' && ext !== '.svg')
    throw new Error(
      lang === 'zh' ? '输出应为 HTML、PNG、SVG 或目录' : 'Expected an HTML, PNG, SVG or directory destination',
    );
  const art = JSON.parse(html.match(/<script id="vibe-art" type="application\/json">([^<]+)<\/script>/)![1]) as ToyArt;
  const fontFiles = FONTS.filter(
    (f) => ['Inter', 'Noto Sans SC', 'Archivo Black'].includes(f.family) && [400, 700, 900].includes(f.weight),
  ).map(fontPath);
  const ids: readonly PosterId[] = ext ? ['persona'] : posterIds;
  const files: [string, string | Uint8Array][] = [];
  for (const id of ids) {
    const image = resvg(posterSvg(replay, lang, id, art), {
      font: { loadSystemFonts: false, fontFiles, defaultFontFamily: 'Inter' },
      fitTo: { mode: 'width', value: 1080 },
    });
    if (ext !== '.svg') files.push([ext ? out : path.join(out, id + '.png'), image.render().asPng()]);
    if (ext !== '.png') files.push([ext ? out : path.join(out, id + '.svg'), image.toString()]);
  }
  await mkdir(ext ? path.dirname(out) : out, { recursive: true });
  for (const [file, body] of files) await writeFile(file, body);
  return files.map(([file]) => file);
}
