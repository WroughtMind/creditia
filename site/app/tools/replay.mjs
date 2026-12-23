import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const here = new URL('../', import.meta.url);
const render = new URL('../../packages/render/', here);
export const replayEntry = fileURLToPath(new URL('src/vibe/player.ts', here));

// Both production builds deliver the same single-document player. It can reopen and export under file://.
export async function buildReplayShell(bundlePlayer) {
  const assetDir = new URL('src/vibe/assets/', render);
  const [shell, css, js, names, font, license] = await Promise.all([
    readFile(new URL('vibe.html', here), 'utf8'),
    readFile(new URL('src/vibe/style.css', here), 'utf8'),
    bundlePlayer(replayEntry),
    readdir(assetDir),
    readFile(new URL('node_modules/@expo-google-fonts/archivo-black/400Regular/ArchivoBlack_400Regular.ttf', render)),
    readFile(new URL('node_modules/@expo-google-fonts/archivo-black/LICENSE_FONT', render), 'utf8'),
  ]);
  const art = await Promise.all(
    names
      .filter((n) => n.endsWith('.png'))
      .map(async (name) => [
        name.slice(0, -4),
        'data:image/png;base64,' + (await readFile(new URL(name, assetDir))).toString('base64'),
      ]),
  );
  return shell
    .replace('</head>', () => '<script id="font-license" type="text/plain">' + license + '</script>\n</head>')
    .replace('__VIBE_STYLE__', () => css.replace('__REPLAY_FONT__', 'data:font/ttf;base64,' + font.toString('base64')))
    .replace('type="application/json">{}', () => 'type="application/json">' + JSON.stringify(Object.fromEntries(art)))
    .replace('__VIBE_PLAYER__', () => js.replace(/<\/script/gi, '<\\/script'));
}

export async function esbuildPlayer(build, entry) {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'safari15',
    minify: true,
    write: false,
    legalComments: 'none',
  });
  return result.outputFiles[0].text;
}
