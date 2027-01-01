// Inline the print PNGs for the browser worker, native IPC and offline SVG exports.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('../assets/collectibles/', import.meta.url);
const entries = readdirSync(dir)
  .filter((name) => name.endsWith('.png'))
  .sort()
  .map((name) => {
    const data = readFileSync(new URL(name, dir)).toString('base64');
    return '  ' + name.slice(0, -4) + ": 'data:image/png;base64," + data + "',";
  });
writeFileSync(
  new URL('../src/pieces/collectible-media.ts', import.meta.url),
  '// Generated from assets/collectibles by node tools/collectible-media.mjs.\nexport const collectibleMedia = {\n' +
    entries.join('\n') +
    '\n} as const;\n',
);
