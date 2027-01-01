// Only print-ready art and its public labels travel with a pack, never the source archive.
import type { Model } from './data.ts';
import type { Style } from './style.ts';
import { art, PIECES } from './registry.ts';
import { individualStickers } from './pieces/collectible-stickers.ts';
import { collectibleMedia } from './pieces/collectible-media.ts';
import { markSvg } from './mark.ts';
import { esc } from './svg.ts';
import { defaultOgImage, injectSocialMeta, socialMeta, type SocialMetaOptions } from './social-meta.ts';

export const PACK_PIECES = ['tcg', 'persona', 'stickers', 'vinyl'] as const;
export interface PackPrint { id: string; name: string; svg: string; w: number; h: number }
export function collectorPack(m: Model, style: Style) {
  const cards: PackPrint[] = PACK_PIECES.map(id => {
    const { w, h, svg } = art(id, m, style)!;
    return { id, name: m.lang === 'en' ? PIECES[id].en : PIECES[id].name, w, h, svg };
  });
  return { project: m.project, lang: m.lang, foil: collectibleMedia.holo_core_art, cards, stickers: individualStickers(m) };
}
export type CollectorPack = ReturnType<typeof collectorPack>;

export interface PackTemplate { html: string; css: string; script: string; zip: string }
export type PackMeta = Partial<SocialMetaOptions>;
export function packDocument(pack: CollectorPack, template: PackTemplate, meta: PackMeta = {}) {
  const titleText = meta.title ?? (pack.project + (pack.lang === 'zh' ? ' · 纪念卡包' : ' · Card Pack'));
  const description = meta.description ?? (pack.lang === 'zh'
    ? `${pack.project} 的项目纪念卡包：四张归属纪念卡与七枚透明贴纸。`
    : `${pack.project} collector card pack: four attribution cards and seven peelable stickers.`);
  const metaOptions: SocialMetaOptions = {
    ...meta,
    title: titleText,
    description,
    image: meta.image ?? defaultOgImage(pack.lang, meta.baseUrl),
  };
  const parts: Record<string, string> = {
    LANG: pack.lang, TITLE: esc(titleText), META: socialMeta(metaOptions),
    MARK: markSvg(), CSS: template.css, ZIP: template.zip, SCRIPT: template.script,
    DATA: JSON.stringify(pack).replace(/</g, '\\u003c'),
  };
  const rendered = template.html.replace(/@@(LANG|TITLE|META|MARK|CSS|ZIP|SCRIPT|DATA)@@/g, (_, key: string) => parts[key]);
  return template.html.includes('@@META@@') ? rendered : injectSocialMeta(rendered, metaOptions);
}
