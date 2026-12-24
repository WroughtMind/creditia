// Node adapter only: the protocol itself does not read the filesystem.
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { raster as svgRaster } from './index.ts';
import { art, frames, raster as classicRaster } from './classic/index.ts';
import { dispatchRender, type RenderBackend } from './protocol.ts';
import type { PackTemplate } from './pack.ts';

import { embeddedFonts } from './embed-fonts.ts';

const require = createRequire(import.meta.url);
let vibeShellCache: Promise<string> | undefined;
let packTemplateCache: Promise<PackTemplate> | undefined;

const FALLBACK_VIBE_PLAYER = `(() => {
  const el = document.getElementById('vibe-data');
  const data = el ? JSON.parse(el.textContent || 'null') : null;
  const screen = document.getElementById('screen');
  const label = document.querySelector('.project-label');
  if (!data || !data.replay || !screen) return;
  const r = data.replay, en = data.lang === 'en';
  document.documentElement.lang = en ? 'en' : 'zh-CN';
  if (label) label.textContent = r.project || '';
  const total = r.totals?.linesAdded ?? 0;
  const commits = r.totals?.commits ?? 0;
  const top = (r.roll || []).slice(0, 5).map(x => '<li><strong>' + (x.model || x.tool) + '</strong><span>' + (x.lines ?? 0) + '</span></li>').join('');
  screen.innerHTML = '<section style="max-width:640px;margin:48px auto;padding:32px;font-family:Inter,sans-serif">'
    + '<h1 style="font-size:32px;margin:0 0 12px">' + (r.project || 'Creditia') + '</h1>'
    + '<p style="opacity:.7;margin:0 0 24px">' + (en ? 'Vibe Replay · ' + total + ' lines · ' + commits + ' commits' : 'Vibe Replay · ' + total + ' 行 · ' + commits + ' 次提交') + '</p>'
    + '<ul style="list-style:none;padding:0;display:grid;gap:8px">' + top + '</ul></section>';
})();`;

async function loadVibeShell(): Promise<string> {
  const prebuilt = [
    new URL('../assets/vibe.html', import.meta.url),
    new URL('../../cli/dist/vibe.html', import.meta.url),
    new URL('../../../site/app/dist/vibe.html', import.meta.url),
  ];
  for (const candidate of prebuilt) {
    if (existsSync(candidate)) return readFile(candidate, 'utf8');
  }
  const replayTool = new URL('../../../site/app/tools/replay.mjs', import.meta.url);
  if (existsSync(replayTool)) {
    try {
      const esbuildUrl = [
        new URL('../../cli/node_modules/esbuild/lib/main.js', import.meta.url),
        new URL('../../../site/app/node_modules/esbuild/lib/main.js', import.meta.url),
      ].find(candidate => existsSync(candidate));
      if (esbuildUrl) {
        const [{ buildReplayShell, esbuildPlayer }, { build }] = await Promise.all([
          import(replayTool.href),
          import(esbuildUrl.href),
        ]);
        return await buildReplayShell((entry: string) => esbuildPlayer(build, entry));
      }
    } catch {
      // Fall through to lightweight shell assembly when esbuild is not installed.
    }
    const siteRoot = new URL('../../../site/app/', import.meta.url);
    const assetDir = new URL('./vibe/assets/', import.meta.url);
    const fontUrl = new URL('../node_modules/@expo-google-fonts/archivo-black/400Regular/ArchivoBlack_400Regular.ttf', import.meta.url);
    const [shell, css, names] = await Promise.all([
      readFile(new URL('vibe.html', siteRoot), 'utf8'),
      readFile(new URL('src/vibe/style.css', siteRoot), 'utf8'),
      existsSync(assetDir) ? readdir(assetDir) : Promise.resolve([]),
    ]);
    const artEntries = await Promise.all(
      names.filter(n => n.endsWith('.png')).map(async name => [
        name.slice(0, -4),
        'data:image/png;base64,' + (await readFile(new URL(name, assetDir))).toString('base64'),
      ]),
    );
    const fontData = existsSync(fontUrl) ? 'data:font/ttf;base64,' + (await readFile(fontUrl)).toString('base64') : '';
    return shell
      .replace('__VIBE_STYLE__', () => css.replace('__REPLAY_FONT__', fontData))
      .replace('type="application/json">{}', () => 'type="application/json">' + JSON.stringify(Object.fromEntries(artEntries)))
      .replace('__VIBE_PLAYER__', () => FALLBACK_VIBE_PLAYER);
  }
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Vibe Replay · Creditia</title></head><body><div id="replay"><header><span class="project-label"></span></header><main id="screen"></main></div><script id="vibe-art" type="application/json">{}</script><script id="vibe-data" type="application/json">null</script><script id="vibe-player">${FALLBACK_VIBE_PLAYER}</script></body></html>`;
}

async function loadPackTemplate(): Promise<PackTemplate> {
  const roots = [
    new URL('../assets/pack/', import.meta.url),
    new URL('../../cli/dist/pack/', import.meta.url),
    new URL('../../../site/app/src/pack/', import.meta.url),
  ];
  const root = roots.find(candidate => existsSync(new URL('studio.html', candidate)));
  if (!root) throw new Error('Booster Pack studio templates are missing');
  const read = (name: string) => readFile(new URL(name, root), 'utf8');
  const lib = path.resolve(path.dirname(require.resolve('fflate')), '..');
  const [html, css, script, license, umd] = await Promise.all([
    read('studio.html'),
    read('studio.css'),
    read('studio.js'),
    readFile(path.join(lib, 'LICENSE'), 'utf8'),
    readFile(path.join(lib, 'umd/index.js'), 'utf8'),
  ]);
  return { html, css, script, zip: '/*' + license + '*/\n' + umd };
}

// Preserve the CLI's raster options for already outlined classic artwork while
// loading fonts for SVG pieces (including those borrowed by classic themes).
const rasterFor = (svg: string) => svg.includes('<text') ? svgRaster : classicRaster;
export const nativeBackend: RenderBackend = {
  raster: {
    png: (svg, width) => rasterFor(svg).png(svg, width),
    rgba: (svg, width) => rasterFor(svg).rgba(svg, width),
    flat: svg => rasterFor(svg).flat(svg),
    embed: embeddedFonts,
  },
  deflate: bytes => new Uint8Array(deflateSync(bytes)),
  classicArt: art,
  classicFrames: frames,
  vibeShell: () => (vibeShellCache ??= loadVibeShell()),
  packTemplate: () => (packTemplateCache ??= loadPackTemplate()),
};

export const renderRequest = (request: unknown) => dispatchRender(request, nativeBackend);
