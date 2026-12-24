// Curated style genres shared by the render protocol, Web gallery, and GPUI desktop app.
export interface StyleGroup {
  id: 'classic' | 'east' | 'west' | 'story' | 'pop' | 'collectible';
  name: string;
  en: string;
}

export const STYLE_GROUPS: readonly StyleGroup[] = [
  { id: 'classic', name: '经典与纸媒', en: 'Classic & Print' },
  { id: 'east', name: '东方美学', en: 'Eastern Aesthetics' },
  { id: 'west', name: '西方古典', en: 'Western Classic' },
  { id: 'story', name: '叙事与插画', en: 'Story & Illustration' },
  { id: 'pop', name: '赛博与流行', en: 'Cyber & Pop' },
  { id: 'collectible', name: '收藏品', en: 'Collectibles' },
];

const GROUP_BY_ID = new Map<StyleGroup['id'], StyleGroup>(STYLE_GROUPS.map((g) => [g.id, g]));

const SVG_GROUP: Record<string, StyleGroup['id']> = {
  ink: 'east',
  ukiyoe: 'east',
  woodblock: 'east',
  baroque: 'west',
  grimoire: 'west',
  manuscript: 'west',
  pastel: 'west',
  cutout: 'story',
  meadow: 'story',
  manga: 'story',
  cyber: 'pop',
  capsule: 'pop',
  glass: 'pop',
  'liquid-glass': 'pop',
  holo: 'collectible',
  keycap: 'collectible',
};

export function styleGroupOf(id: string, renderer: 'classic' | 'svg'): StyleGroup {
  const groupId = renderer === 'classic' ? 'classic' : (SVG_GROUP[id] ?? 'classic');
  return GROUP_BY_ID.get(groupId)!;
}
