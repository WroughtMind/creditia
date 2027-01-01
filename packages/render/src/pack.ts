// Only print-ready art and its public labels travel with a pack, never the source archive.
import type { Model } from './data.ts';
import type { Style } from './style.ts';
import { art, PIECES } from './registry.ts';
import { vinylInteractive, type VinylInteractive } from './pieces/collectibles.ts';
import { individualStickers } from './pieces/collectible-stickers.ts';
import { collectibleMedia } from './pieces/collectible-media.ts';
import { passportPages, type PassportPage } from './pieces/passport.ts';
import { markSvg } from './mark.ts';
import { esc } from './svg.ts';

export const PACK_PIECES = ['tcg', 'persona', 'stickers', 'vinyl'] as const;
export interface PackPrint { id: string; name: string; svg: string; w: number; h: number }
export interface PackPassport { pages: PassportPage[] }
export function collectorPack(m: Model, style: Style) {
  const cards: PackPrint[] = PACK_PIECES.map(id => {
    const { w, h, svg } = art(id, m, style)!;
    return { id, name: m.lang === 'en' ? PIECES[id].en : PIECES[id].name, w, h, svg };
  });
  const pages = passportPages(m, style);
  const passport: PackPassport | undefined = pages ? { pages } : undefined;
  if (pages) {
    cards.push({
      id: 'passport',
      name: m.lang === 'en' ? 'Annual Passport' : '年度护照年鉴',
      w: pages[0]!.w,
      h: pages[0]!.h,
      svg: pages[0]!.svg,
    });
  }
  const vinyl: VinylInteractive = vinylInteractive(m);
  return {
    project: m.project,
    lang: m.lang,
    foil: collectibleMedia.holo_core_art,
    cards,
    stickers: individualStickers(m),
    vinyl,
    ...(passport ? { passport } : {}),
  };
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
