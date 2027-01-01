function stockHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// resvg expands <use> and can omit xmlns:xlink when all bitmaps live inside a pattern.
// Keep outlined artwork standalone and store identical photographic stock only once.
function portableImages(svg: string): string {
  if (!svg.includes('<image') || !svg.includes('data:image/png;base64,')) return svg;
  if (svg.includes('xlink:href=') && !svg.slice(0, svg.indexOf('>')).includes('xmlns:xlink=')) {
    svg = svg.replace('<svg ', '<svg xmlns:xlink="http://www.w3.org/1999/xlink" ');
  }
  const copies = new Map<string, number>();
  for (const [image] of svg.matchAll(/<image\b[^>]*\/>/g)) {
    if (image.includes('data:image/png;base64,') && !image.includes(' id="'))
      copies.set(image, (copies.get(image) ?? 0) + 1);
  }
  const defs: string[] = [];
  for (const [image, count] of copies) {
    if (count < 2) continue;
    let id = 'creditia-stock-' + stockHash(image).toString(36);
    while (svg.includes('"' + id + '"') || svg.includes('"#' + id + '"')) id += '-';
    defs.push(image.replace('<image ', `<image id="${id}" `));
    svg = svg.replaceAll(image, `<use href="#${id}"/>`);
  }
  return defs.length ? svg.replace(/(<svg\b[^>]*>)/, '$1<defs>' + defs.join('') + '</defs>') : svg;
}

function collectGradientDefs(id: string, gradients: Map<string, string>): string {
  const seen = new Set<string>();
  const chain: string[] = [];
  let current: string | undefined = id;
  while (current && !seen.has(current)) {
    seen.add(current);
    const def = gradients.get(current);
    if (!def) break;
    chain.push(def);
    current = /\b(?:xlink:)?href="#([^"]+)"/.exec(def)?.[1];
  }
  return chain.reverse().join('');
}

function sanitizeAncestorTag(tag: string): string {
  return tag
    .replace(/\s+(?:filter|clip-path|mask)="[^"]*"/g, '')
    .replace(/\b(fill|stroke)="url\(#[^)]*\)"/g, '$1="none"');
}

function collectTextAncestors(svg: string): {
  rootOpen: string;
  styles: string;
  ancestorsByOffset: Map<number, { name: string; open: string }[]>;
} {
  let rootOpen = '<svg xmlns="http://www.w3.org/2000/svg">';
  const styles = [...svg.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/g)].map((m) => m[0]).join('');
  const ancestors: { name: string; open: string }[] = [];
  const ancestorsByOffset = new Map<number, { name: string; open: string }[]>();
  let seenRoot = false;

  for (const match of svg.matchAll(/<!--[\s\S]*?-->|<![CDATA\[[\s\S]*?\]\]>|<\/?([\w:-]+)\b[^>]*>/g)) {
    const tag = match[0];
    if (tag.startsWith('<!--') || tag.startsWith('<![CDATA[')) continue;
    if (tag.startsWith('</')) {
      if (ancestors.length) ancestors.pop();
      continue;
    }
    const name = match[1];
    if (!seenRoot && name === 'svg') {
      seenRoot = true;
      rootOpen = tag;
      continue;
    }
    if (name === 'text') {
      ancestorsByOffset.set(match.index!, [...ancestors]);
    }
    if (!tag.endsWith('/>')) {
      ancestors.push({ name, open: sanitizeAncestorTag(tag) });
    }
  }
  return { rootOpen, styles, ancestorsByOffset };
}

/** resvg 2.6 serializes object-bounding-box gradients on outlined text with an
 * empty resource id. Resolve each affected text's own paint in isolation before
 * flattening the whole scene; never guess which anonymous gradient belongs to
 * which word. This only performs layout, with no RGBA rasterization. */
export function flattenSvg(svg: string, flatten: (svg: string) => string): string {
  if (!svg.includes('<text') || !svg.includes('url(#')) {
    return portableImages(flatten(svg));
  }
  const defs = [...svg.matchAll(/<defs\b[^>]*>([\s\S]*?)<\/defs>/g)].map((m) => m[1]).join('');
  const gradients = new Map(
    [...defs.matchAll(/<(linearGradient|radialGradient)\b[^>]*\bid="([^"]+)"[^>]*>[\s\S]*?<\/\1>/g)].map((m) => [
      m[2],
      m[0],
    ]),
  );
  if (!gradients.size) {
    return portableImages(flatten(svg));
  }

  let hasObjectBoundingBoxTextGradient = false;
  for (const [text] of svg.matchAll(/<text\b[^>]*>[\s\S]*?<\/text>/g)) {
    for (const match of text.matchAll(/\b(?:fill|stroke)="url\(#([^)]*)\)"/g)) {
      const original = gradients.get(match[1]);
      if (original && !/gradientUnits="userSpaceOnUse"/.test(original)) {
        hasObjectBoundingBoxTextGradient = true;
        break;
      }
    }
    if (hasObjectBoundingBoxTextGradient) break;
  }
  if (!hasObjectBoundingBoxTextGradient) {
    return portableImages(flatten(svg));
  }

  const { rootOpen, styles, ancestorsByOffset } = collectTextAncestors(svg);
  let serial = 0;
  const additions: string[] = [];
  const resolvedCache = new Map<string, string | null>();
  const updated = svg.replace(/<text\b[^>]*>[\s\S]*?<\/text>/g, (text, offset: number) => {
    let result = text;
    const ancestors = ancestorsByOffset.get(offset) ?? [];
    const ancestorOpen = ancestors.map((a) => a.open).join('');
    const ancestorClose = [...ancestors]
      .reverse()
      .map((a) => `</${a.name}>`)
      .join('');

    for (const match of [...text.matchAll(/\b(fill|stroke)="url\(#([^)]*)\)"/g)]) {
      const [attribute, paint, id] = match,
        original = gradients.get(id);
      if (!original || /gradientUnits="userSpaceOnUse"/.test(original)) continue;
      // Only this paint is present, so the resolved anonymous resource has one
      // unambiguous owner even when the scene has many gradient-filled titles.
      const isolatedText = text
        .replace(/\b(fill|stroke)="[^"]*"/g, (_a, key) => (key === paint ? attribute : `${key}="none"`))
        .replace(/\s+(?:filter|clip-path|mask)="[^"]*"/g, '');
      // Keep only the real viewport, referenced gradient defs, and ancestor
      // styles/transforms, stripping unrelated images and sibling elements.
      const gradDefs = collectGradientDefs(id, gradients);
      const isolatedSvg = `${rootOpen}<defs>${gradDefs}</defs>${styles}${ancestorOpen}${isolatedText}${ancestorClose}</svg>`;

      let name = resolvedCache.get(isolatedSvg);
      if (name === undefined) {
        const isolated = flatten(isolatedSvg);
        const resolved = [...isolated.matchAll(/<(linearGradient|radialGradient)\b[^>]*\bid=""[^>]*>[\s\S]*?<\/\1>/g)];
        if (resolved.length !== 1) {
          resolvedCache.set(isolatedSvg, null);
          continue;
        }
        let allocated: string;
        do {
          allocated = `outlined-text-paint-${serial++}`;
        } while (svg.includes(`id="${allocated}"`));
        additions.push(resolved[0][0].replace('id=""', `id="${allocated}"`));
        resolvedCache.set(isolatedSvg, allocated);
        name = allocated;
      }
      if (!name) continue;
      result = result.replace(attribute, `${paint}="url(#${name})"`);
    }
    return result;
  });
  return portableImages(
    additions.length
      ? flatten(updated.replace(/(<svg\b[^>]*>)/, `$1<defs>${additions.join('')}</defs>`))
      : flatten(svg),
  );
}
