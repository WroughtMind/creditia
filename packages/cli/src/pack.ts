import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { bridgeStyle } from '../../render/src/classic/bridge.ts';
import { collectorPack, packDocument } from '../../render/src/pack.ts';
import { raster } from '../../render/src/index.ts';
import type { Model } from '../../render/src/data.ts';
import type { Look } from './graphics.ts';

declare const CREDITIA_BUNDLED_PACK: string;
function template() {
  const root = typeof CREDITIA_BUNDLED_PACK === 'string' ? path.join(import.meta.dirname, CREDITIA_BUNDLED_PACK)
    : path.resolve(import.meta.dirname, '../../../site/app/src/pack');
  const read = (name: string) => readFileSync(path.join(root, name), 'utf8');
  const lib = path.resolve(path.dirname(createRequire(import.meta.url).resolve('fflate')), '..');
  const zip = '/*' + readFileSync(path.join(lib, 'LICENSE'), 'utf8') + '*/\n' + readFileSync(path.join(lib, 'umd/index.js'), 'utf8');
  return { html: read('studio.html'), css: read('studio.css'), script: read('studio.js'), zip };
}

export function writePack(m: Model, look: Look, destination: string) {
  const dir = path.resolve(destination), pack = collectorPack(m, look.kind === 'v2' ? look.s : bridgeStyle(look.t));
  if (/\.html$/i.test(dir)) {
    for (const item of [...pack.cards, ...pack.stickers]) {
      if (item.id === 'passport' && pack.passport?.pages.length) continue;
      item.svg = raster.flat(item.svg);
    }
    if (pack.vinyl) pack.vinyl.discSvg = raster.flat(pack.vinyl.discSvg);
    if (pack.passport?.pages.length) {
      for (const page of pack.passport.pages) page.svg = raster.flat(page.svg);
      const coverCard = pack.cards.find(c => c.id === 'passport');
      if (coverCard) coverCard.svg = pack.passport.pages[0]!.svg;
    }
    const html = packDocument(pack, template());
    mkdirSync(path.dirname(dir), { recursive: true });
    writeFileSync(dir, html);
    return { path: dir, files: 1 };
  }
  const files = new Map<string, string | Uint8Array>();
  for (const item of pack.cards) {
    files.set(item.id + '.svg', raster.flat(item.svg));
    files.set(item.id + '.png', raster.png(item.svg, item.w * 2));
  }
  for (const item of pack.stickers) files.set(path.join('stickers', item.id + '.png'), raster.png(item.svg, item.w * 2));
  if (pack.passport?.pages.length) {
    mkdirSync(path.join(dir, 'passport'), { recursive: true });
    for (const page of pack.passport.pages) {
      files.set(path.join('passport', page.id + '.svg'), raster.flat(page.svg));
      files.set(path.join('passport', page.id + '.png'), raster.png(page.svg, page.w * 2));
    }
  }
  mkdirSync(path.join(dir, 'stickers'), { recursive: true });
  for (const [name, bytes] of files) writeFileSync(path.join(dir, name), bytes);
  return { path: dir, files: files.size };
}
