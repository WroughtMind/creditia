// Only print-ready art and its public labels travel with a pack, never the source archive.
import type { Model } from './data.ts';
import type { Style } from './style.ts';
import { art, PIECES } from './registry.ts';
import { individualStickers } from './pieces/collectible-stickers.ts';
import { collectibleMedia } from './pieces/collectible-media.ts';
import { markSvg } from './mark.ts';
import { esc } from './svg.ts';

export const PACK_PIECES = ['tcg', 'persona', 'stickers', 'vinyl'] as const;
export interface PackPrint { id: string; name: string; svg: string; w: number; h: number; altText: string; longDesc: string }
export function collectorPack(m: Model, style: Style) {
  const cards: PackPrint[] = PACK_PIECES.map(id => {
    const rendered = art(id, m, style)!;
    const name = m.lang === 'en' ? PIECES[id].en : PIECES[id].name;
    return {
      id, name, w: rendered.w, h: rendered.h, svg: rendered.svg,
      altText: rendered.altText || rendered.title,
      longDesc: rendered.longDesc || rendered.altText || rendered.title,
    };
  });
  return { project: m.project, lang: m.lang, foil: collectibleMedia.holo_core_art, cards, stickers: individualStickers(m) };
}
export type CollectorPack = ReturnType<typeof collectorPack>;

export interface PackTemplate { html: string; css: string; script: string; zip: string }
export function packDocument(pack: CollectorPack, template: PackTemplate) {
  const parts: Record<string, string> = {
    LANG: pack.lang, TITLE: esc(pack.project + (pack.lang === 'zh' ? ' · 纪念卡包' : ' · Card Pack')),
    MARK: markSvg(), CSS: template.css, ZIP: template.zip, SCRIPT: template.script,
    DATA: JSON.stringify(pack).replace(/</g, '\\u003c'),
  };
  return template.html.replace(/@@(LANG|TITLE|MARK|CSS|ZIP|SCRIPT|DATA)@@/g, (_, key: string) => parts[key]);
}
