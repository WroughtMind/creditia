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

/** resvg 2.6 serializes object-bounding-box gradients on outlined text with an
 * empty resource id. Resolve each affected text's own paint in isolation before
 * flattening the whole scene; never guess which anonymous gradient belongs to
 * which word. This only performs layout, with no RGBA rasterization. */
export function flattenSvg(svg: string, flatten: (svg: string) => string): string {
  const first = flatten(svg);
  if (!first.includes('url(#)')) return portableImages(first);
  const defs = [...svg.matchAll(/<defs\b[^>]*>([\s\S]*?)<\/defs>/g)].map((m) => m[1]).join('');
  const gradients = new Map(
    [...defs.matchAll(/<(linearGradient|radialGradient)\b[^>]*\bid="([^"]+)"[^>]*>[\s\S]*?<\/\1>/g)].map((m) => [
      m[2],
      m[0],
    ]),
  );
  let serial = 0;
  const additions: string[] = [];
  const updated = svg.replace(/<text\b[^>]*>[\s\S]*?<\/text>/g, (text, offset: number) => {
    let result = text;
    for (const match of [...text.matchAll(/\b(fill|stroke)="url\(#([^)]*)\)"/g)]) {
      const [attribute, paint, id] = match,
        original = gradients.get(id);
      if (!original || /gradientUnits="userSpaceOnUse"/.test(original)) continue;
      // Only this paint is present, so the resolved anonymous resource has one
      // unambiguous owner even when the scene has many gradient-filled titles.
      const isolatedText = text.replace(/\b(fill|stroke)="[^"]*"/g, (a, key) =>
        key === paint ? attribute : `${key}="none"`,
      );
      // Keep the real viewport and ancestor styles/transforms: inherited fonts
      // and percentage positions also determine the text's gradient coordinates.
      const isolated = flatten(
        svg.replace(/<text\b[^>]*>[\s\S]*?<\/text>/g, (_other, otherOffset: number) =>
          otherOffset === offset ? isolatedText : '',
        ),
      );
      const resolved = [...isolated.matchAll(/<(linearGradient|radialGradient)\b[^>]*\bid=""[^>]*>[\s\S]*?<\/\1>/g)];
      if (resolved.length !== 1) continue;
      let name: string;
      do {
        name = `outlined-text-paint-${serial++}`;
      } while (svg.includes(`id="${name}"`));
      additions.push(resolved[0][0].replace('id=""', `id="${name}"`));
      result = result.replace(attribute, `${paint}="url(#${name})"`);
    }
    return result;
  });
  return portableImages(
    additions.length ? flatten(updated.replace(/(<svg\b[^>]*>)/, `$1<defs>${additions.join('')}</defs>`)) : first,
  );
}
