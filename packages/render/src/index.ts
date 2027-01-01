// Node 端入口：CLI、样张、测试都走这里。字体从 node_modules 读，resvg-js 出 PNG / 扁平 SVG。
import { FONTS, familiesIn, matchingFace, nativeFonts, type FontFace } from './fonts.ts';
import { fontBuffer, fontPath } from './font-files.ts';
import { fontHasGlyph } from './portable-text.ts';
import { makeExporter, type Raster } from './export.ts';
import { flattenSvg } from './flatten.ts';
import { straightRgba } from './pixels.ts';
import { rasterViewport, viewportPixels, viewportPngSvg, retainRasterExtent } from './raster-viewport.ts';
import { resvg } from './resvg.ts';

/** 全部字体文件路径。包按名字找，目录里找 .ttf，不依赖文件名大小写 */
export function fontFiles(): string[] {
  return FONTS.map(fontPath);
}

const decodeEntities = (s: string) =>
  s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity: string) => {
    if (entity.startsWith('#'))
      return String.fromCodePoint(
        parseInt(entity.slice(entity[1].toLowerCase() === 'x' ? 2 : 1), entity[1].toLowerCase() === 'x' ? 16 : 10),
      );
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[entity.toLowerCase()];
  });

interface TextAttrs {
  family: string;
  weight: number;
  italic: boolean;
}

function parseTagAttrs(tag: string): Map<string, string> | undefined {
  const body = tag.replace(/^<[\w:-]+/, '').replace(/\/?>$/, '');
  const attrs = new Map<string, string>();
  let pos = 0;
  for (const match of body.matchAll(/\s+([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    if (match.index !== pos) return undefined;
    attrs.set(match[1], match[2] ?? match[3]);
    pos = match.index + match[0].length;
  }
  return body.slice(pos).trim().length === 0 ? attrs : undefined;
}

function parseTextAttrs(attrs: Map<string, string>, parent: TextAttrs): TextAttrs | undefined {
  const inlineStyle = attrs.get('style');
  if (attrs.has('font') || (inlineStyle && /\bfont(?:-|\s*:)/i.test(inlineStyle))) return undefined;

  let family = parent.family;
  const rawFamily = attrs.get('font-family');
  if (rawFamily !== undefined) {
    const decoded = decodeEntities(rawFamily).trim();
    if (!decoded) return undefined;
    if (decoded.toLowerCase() !== 'inherit') family = decoded;
  }

  let weight = parent.weight;
  const rawWeight = attrs.get('font-weight');
  if (rawWeight !== undefined) {
    const w = decodeEntities(rawWeight).trim().toLowerCase();
    if (w === 'normal') weight = 400;
    else if (w === 'bold') weight = 700;
    else if (/^\d+(?:\.\d+)?$/.test(w)) weight = Number(w);
    else if (w !== 'inherit') return undefined;
  }

  let italic = parent.italic;
  const rawStyle = attrs.get('font-style');
  if (rawStyle !== undefined) {
    const s = decodeEntities(rawStyle).trim().toLowerCase();
    if (s === 'normal') italic = false;
    else if (s === 'italic' || s === 'oblique') italic = true;
    else if (s !== 'inherit') return undefined;
  }

  return { family, weight, italic };
}

// @resvg/resvg-js 2.6 only accepts fontFiles (not fontBuffers) via JSON options.
// Use the bounded in-memory font buffer cache + cmap checks to pass only the
// faces actually needed by this SVG's text runs, preserving manifest order.
function rasterFontFiles(svg: string): string[] {
  const available = nativeFonts(svg);
  if (!available.length) return [];
  const allAvailable = () => available.map(fontPath);
  if (/<style\b|<textPath\b/i.test(svg)) return allAvailable();

  const hasGlyph = (face: FontFace, code: number): boolean => fontHasGlyph(fontBuffer(face))(code);
  const needed = new Set<FontFace>();
  const stack: { name: string; attrs: TextAttrs; inText: boolean }[] = [];
  let lastIndex = 0;

  const resolveRun = (raw: string, attrs: TextAttrs, decode = true): boolean => {
    const decoded = decode ? decodeEntities(raw) : raw;
    if (!decoded) return true;
    const codes: number[] = [];
    for (const ch of decoded) {
      const code = ch.codePointAt(0)!;
      if (code === 0x09 || code === 0x0a || code === 0x0d) codes.push(0x20);
      else if (code >= 0x20) codes.push(code);
    }
    if (!codes.length) return true;
    const base =
      familiesIn(attrs.family)
        .map((name) => matchingFace(name, attrs.weight, attrs.italic))
        .find(Boolean) ?? matchingFace('Noto Sans SC', attrs.weight, attrs.italic)!;
    const primary = available.find((face) => face.pkg === base.pkg && face.dir === base.dir);
    if (!primary) return false;
    needed.add(primary);

    const selected = codes.map(() => primary);
    const used = new Set<FontFace>([primary]);
    while (true) {
      const missing = codes.findIndex((code, i) => !hasGlyph(selected[i], code));
      if (missing < 0) break;
      const fallback = available.find((face) => !used.has(face) && hasGlyph(face, codes[missing]));
      if (!fallback) break;
      needed.add(fallback);
      if (codes.every((code) => hasGlyph(fallback, code))) return true;
      for (let i = 0; i < codes.length; i++) {
        if (!hasGlyph(selected[i], codes[i]) && hasGlyph(fallback, codes[i])) selected[i] = fallback;
      }
      used.add(fallback);
    }
    return true;
  };

  for (const match of svg.matchAll(
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/?([\w:-]+)(?:\s+(?:[^>"']|"[^"]*"|'[^']*')*)?\s*\/?>/g,
  )) {
    const tag = match[0],
      index = match.index!;
    const top = stack.at(-1);
    if (top?.inText && index > lastIndex && !resolveRun(svg.slice(lastIndex, index), top.attrs)) return allAvailable();
    lastIndex = index + tag.length;
    if (tag.startsWith('<!--') || tag.startsWith('<?')) continue;
    if (tag.startsWith('<![CDATA[')) {
      if (top?.inText && !resolveRun(tag.slice(9, -3), top.attrs, false)) return allAvailable();
      continue;
    }
    if (tag.startsWith('</')) {
      if (!stack.length || stack.at(-1)!.name !== match[1]) return allAvailable();
      stack.pop();
      continue;
    }
    const parsedAttrs = parseTagAttrs(tag);
    if (!parsedAttrs) return allAvailable();
    const attrs = parseTextAttrs(parsedAttrs, top?.attrs ?? { family: 'Noto Sans SC', weight: 400, italic: false });
    if (!attrs) return allAvailable();
    if (tag.endsWith('/>')) continue;
    const name = match[1];
    stack.push({ name, attrs, inText: (top?.inText ?? false) || name === 'text' || name === 'tspan' });
  }

  if (stack.length || !needed.size) return allAvailable();
  return available.filter((face) => needed.has(face)).map(fontPath);
}

// Preserve the manifest order; fallback can replace an entire text run.
const opts = (svg: string, width?: number) => ({
  font: { fontFiles: rasterFontFiles(svg), loadSystemFonts: false, defaultFontFamily: 'Noto Sans SC' },
  fitTo: width ? { mode: 'width' as const, value: Math.round(width) } : undefined,
  shapeRendering: 2 as const,
  textRendering: 1 as const,
  imageRendering: 0 as const,
});

export const raster: Raster = {
  png(svg, width) {
    const v = rasterViewport(svg, width),
      source = v?.svg ?? svg;
    const png = resvg(source, opts(source, width)).render().asPng();
    return new Uint8Array(
      v
        ? resvg(viewportPngSvg(png, v), { font: { loadSystemFonts: false } })
            .render()
            .asPng()
        : png,
    );
  },
  rgba(svg, width) {
    const v = rasterViewport(svg, width),
      source = v?.svg ?? svg;
    let img = resvg(source, opts(source, width)).render();
    if (v?.window) {
      img = resvg(viewportPngSvg(img.asPng(), v), { font: { loadSystemFonts: false } }).render();
      return { w: img.width, h: img.height, data: straightRgba(img.pixels) };
    }
    return { w: img.width, h: v?.height ?? img.height, data: straightRgba(viewportPixels(img.pixels, v)) };
  },
  flat(svg) {
    return retainRasterExtent(
      svg,
      flattenSvg(svg, (source) => resvg(source, opts(source)).toString()),
    );
  },
};

export const exporter = makeExporter(raster);
export * from './registry.ts';
export * from './a11y.ts';
export { buildModel, DEFAULTS, type Model, type Options } from './data.ts';
export { STYLES, styleById } from './styles/index.ts';
export {
  CATALOG_STYLES,
  DEFAULT_RENDER_OPTIONS,
  DEFAULT_STYLE,
  SKIP_STYLES,
  VISIBLE_SVG_STYLES,
  resolveStyle,
  type RendererEngine,
  type ResolvedStyle,
} from './style-resolver.ts';
