// Shared style catalog, default options, and style resolver for CLI, web embed, and protocol.
import { DEFAULTS } from './data.ts';
import { ORDERED_THEMES } from './classic/catalog.ts';
import { themeById, type Theme } from './classic/themes.ts';
import { STYLES, styleById } from './styles/index.ts';
import type { Style } from './style.ts';

export type RendererEngine = 'classic' | 'svg';

export const DEFAULT_STYLE = 'minimal-light';

export const DEFAULT_RENDER_OPTIONS = {
  style: DEFAULT_STYLE,
  piece: 'tier',
  lang: DEFAULTS.lang,
  group: DEFAULTS.group,
  named: DEFAULTS.named,
  sign: DEFAULTS.sign,
  transparent: false,
} as const;

export const SKIP_STYLES = new Set(['minimal', 'noir', 'cinema', 'terminal']);

export const catalogSvgId = (id: string) => (id === 'glass' ? 'liquid-glass' : id);
export const internalSvgId = (id: string) => (id === 'liquid-glass' ? 'glass' : id);

export const VISIBLE_SVG_STYLES: Style[] = STYLES.filter((s) => !SKIP_STYLES.has(s.id));

export type ResolvedStyle =
  | { id: string; renderer: 'classic'; theme: Theme }
  | { id: string; renderer: 'svg'; style: Style };

export const CATALOG_STYLES: ResolvedStyle[] = [
  ...ORDERED_THEMES.map((theme) => ({ id: theme.id, renderer: 'classic' as const, theme })),
  ...VISIBLE_SVG_STYLES.map((style) => ({ id: catalogSvgId(style.id), renderer: 'svg' as const, style })),
];

/**
 * Resolve a style ID (including aliases such as `minimal` -> `minimal-light`) to its
 * canonical catalog entry and internal rendering engine.
 *
 * Passing an explicit `renderer` preserves backward compatibility for callers targeting
 * hidden shared SVG styles (such as `renderer: 'svg', style: 'minimal'`).
 */
export function resolveStyle(id?: string, renderer?: RendererEngine): ResolvedStyle | undefined {
  if (renderer === 'svg') {
    const requested = id ?? 'minimal';
    const style = styleById(internalSvgId(requested));
    return style ? { id: style.id, renderer: 'svg', style } : undefined;
  }
  const requested = id ?? DEFAULT_STYLE;
  const theme = themeById(requested);
  if (theme) return { id: theme.id, renderer: 'classic', theme };
  if (renderer === 'classic') return undefined;
  const style = VISIBLE_SVG_STYLES.find((s) => catalogSvgId(s.id) === requested);
  return style ? { id: catalogSvgId(style.id), renderer: 'svg', style } : undefined;
}
