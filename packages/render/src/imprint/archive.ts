// CLI and desktop file export. The web project menu uses the same composition with its WASM renderer.
import { zipSync, strToU8 } from 'fflate';
import type { Raster } from '../export.ts';
import { encoded } from '../export-job.ts';
import { art } from '../registry.ts';
import { imprint } from '../styles/imprint.ts';
import type { Model } from '../data.ts';
import { composeEdition, editionPage, type EditionImage } from './edition.ts';

export async function imprintFile(model: Model, format: 'zip' | 'html', raster: Raster) {
  const edition = await composeEdition(model, (id) => art(id, model, imprint)),
    images: EditionImage[] = [];
  if (!edition.prints.length)
    throw new Error(model.lang === 'zh' ? '档案里还没有可制成作品的记录。' : 'This archive has no printable records.');
  const files: Record<string, Uint8Array> = {};
  for (const { id, name, art: print } of edition.prints) {
    const svg = raster.flat(print.svg),
      member = id + '.svg';
    if (format === 'zip') {
      files[member] = strToU8(svg);
      files[id + '.png'] = raster.png(print.svg, 2 * print.w);
    }
    images.push({
      id,
      name,
      width: print.w,
      height: print.h,
      svg: format === 'zip' ? member : 'data:image/svg+xml;base64,' + encoded(strToU8(svg)),
      ...(format === 'zip' ? { png: id + '.png' } : {}),
    });
  }
  const html = strToU8(editionPage(edition, images));
  if (format === 'html') return { bytes: html, count: images.length, skipped: edition.skipped };
  files['index.html'] = html;
  return { bytes: zipSync(files, { level: 4 }), count: images.length, skipped: edition.skipped };
}
