// Photographic stock is defined once per scene. All lettering, data marks and tooling stay vector.
import materials from '../../assets/collectibles/materials.json' with { type: 'json' };
import { chamfer, defineStyle, linear, logo, radial, type Box, type Style } from '../style.ts';
import { Scene, circle, el, g, line, mix, path, r, rect } from '../svg.ts';

const obsidian = '#070911',
  titanium = '#0D111D',
  ice = '#F4F7FF';
const putty = '#E6E4DD',
  porcelain = '#F7F5EF',
  graphite = '#222428',
  orange = '#FF4D00',
  cobalt = '#0057FF';
const mono = { family: 'JetBrains Mono, Noto Sans SC', weight: 400 };
const foilColors = ['#38BDF8', '#E879F9', '#FACC15', '#34D399', '#FB7185', '#A78BFA'];
const keyColors = [orange, cobalt, '#00875A', '#E59500', '#6E3CBC', '#4A505C'];
const cut = (b: Box, inset: number, bevel: number) =>
  chamfer(b.x + inset, b.y + inset, b.w - inset * 2, b.h - inset * 2, bevel, [true, true, true, true]);

// Reverse-print small legends in whichever ink has the higher contrast on this stock.
function overprint(color: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return graphite;
  const [red, green, blue] = [1, 3, 5].map((i) => {
    const channel = parseInt(color.slice(i, i + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? '#000000' : '#FFFFFF';
}

function photo(s: Scene, stock: keyof typeof materials, x: number, y: number, w: number, h: number, opacity = 1) {
  const id = s.def(stock, (id) =>
    el('image', { id, width: 1, height: 1, preserveAspectRatio: 'none', href: materials[stock] }),
  );
  return el('use', { href: '#' + id, transform: `translate(${r(x)} ${r(y)}) scale(${r(w)} ${r(h)})`, opacity });
}

const spectrum = (s: Scene) =>
  linear(
    s,
    'spectrum',
    [
      [0, '#67E8F9'],
      [0.24, '#C084FC'],
      [0.49, '#F472B6'],
      [0.72, '#FDE047'],
      [1, '#34D399'],
    ],
    [0, 0, 1, 0.28],
  );

function stockPattern(s: Scene, stock: 'foil' | 'metal', side: number) {
  // Reflect adjoining swatches so their photographed light and grain meet at every edge.
  return s.url(stock + '-stock', (id) => {
    const tile = photo(s, stock, 0, 0, side, side),
      span = side * 2;
    return el(
      'pattern',
      { id, width: span, height: span, patternUnits: 'userSpaceOnUse' },
      tile,
      g({ transform: `translate(${span} 0) scale(-1 1)` }, tile),
      g({ transform: `translate(0 ${span}) scale(1 -1)` }, tile),
      g({ transform: `translate(${span} ${span}) scale(-1 -1)` }, tile),
    );
  });
}

function foilGround(s: Scene, b: Box) {
  s.bg = obsidian;
  s.add(
    rect(b.x, b.y, b.w, b.h, { fill: obsidian }),
    rect(b.x, b.y, b.w, b.h, { fill: stockPattern(s, 'foil', 470), opacity: 0.48 }),
  );
  s.add(
    path(cut(b, 5, 18), { fill: 'none', stroke: spectrum(s), strokeWidth: 5 }),
    path(cut(b, 9, 16), { fill: 'none', stroke: ice, strokeWidth: 1.1, strokeOpacity: 0.85 }),
    path(cut(b, 13, 14), { fill: 'none', stroke: spectrum(s), strokeWidth: 1.8 }),
  );
}

// Bevels inherit the real series paint from <use>, including the hatch for unresolved lines.
function foilTile(s: Scene, x: number, y: number, w: number, h: number, fill: string, opacity?: number) {
  if (w <= 0 || h <= 0) return;
  const id = s.def(`facet-${r(w)}-${r(h)}`, (id) => {
    const corner = Math.min(5, w * 0.17, h * 0.17),
      shape = cut({ x: 0, y: 0, w, h }, 0, corner);
    const polish = linear(
      s,
      'facet-polish',
      [
        [0, '#FFFFFF', 0.48],
        [0.36, '#FFFFFF', 0.08],
        [0.37, '#0D123B', 0.23],
        [1, '#141437', 0.48],
      ],
      [0, 0, 1, 1],
    );
    return g(
      { id },
      path(shape),
      path(shape, { fill: polish }),
      path(`M0 ${r(corner)}L${r(corner)} 0H${r(w - corner)}L${r(w * 0.37)} ${r(h * 0.38)}Z`, {
        fill: ice,
        opacity: 0.3,
      }),
      path(`M${r(w)} ${r(h - corner)}L${r(w - corner)} ${r(h)}H${r(corner)}L${r(w * 0.6)} ${r(h * 0.67)}Z`, {
        fill: '#0F1741',
        opacity: 0.25,
      }),
    );
  });
  s.add(el('use', { href: '#' + id, x, y, fill, opacity }));
}

export const holo: Style = defineStyle({
  id: 'holo',
  name: '全息闪卡',
  en: 'Prismatic Foil',
  note: '深色金属卡面、彩虹折光边条和棱镜切面色块',
  noteEn: 'Dark titanium card stock with rainbow foil borders and faceted blocks',
  dark: true,
  c: {
    bg: obsidian,
    paper: titanium,
    ink: ice,
    soft: '#C7D4E8',
    faint: '#A9B9D0',
    line: '#35445A',
    accent: '#85EAFF',
    accent2: '#E7BCFF',
  },
  series: foilColors,
  separateAuthors: true,
  on: overprint,
  f: {
    display: { family: 'Chakra Petch, Noto Sans SC', weight: 700 },
    body: { family: 'Inter, Noto Sans SC', weight: 500 },
    num: { family: 'Rajdhani, Noto Sans SC', weight: 700 },
    label: mono,
    mono,
  },
  radius: 4,
  labelTrack: 0.1,
  prefer: { tier: 'hud', roll: 'card', badge: 'emblem', receipt: 'ticket' },
  dot: () =>
    '<circle cx="12" cy="12" r="11" fill="#101527" stroke="#9CEBFF"/><path d="M12 2l2.2 7.6L21 12l-6.8 2.1L12 22l-2.3-7.9L3 12l6.7-2.4z" fill="#B5FAFF"/><path d="M12 2v10l9 0-6.8 2.1L12 22V12L3 12l6.7-2.4z" fill="#D194EF"/>',
  ground: foilGround,
  strip(s, b) {
    foilGround(s, b);
    s.add(path(cut(b, 14, 10), { fill: titanium, fillOpacity: 0.95 }));
  },
  plate(s, b) {
    const { x, y, w, h } = b,
      lip = 62;
    s.add(path(cut(b, 0, 15), { fill: titanium, fillOpacity: 0.92, stroke: spectrum(s), strokeWidth: 1.6 }));
    // The manufacturer's foil band occupies its own space above the composition.
    const band = { x: x + 2, y: y + 2, w: w - 4, h: lip };
    const clip = s.url('foil-band', (id) => el('clipPath', { id }, path(cut(band, 0, 12))));
    s.add(
      g(
        { clipPath: clip },
        photo(s, 'foil', x, y - w * 0.24, w, w * 0.6, 0.88),
        path(`M${x} ${y}h${r(w * 0.42)}l-${lip} ${lip}H${x}Z`, { fill: '#0A1021', opacity: 0.96 }),
        path(`M${r(x + w * 0.45)} ${y}l-${lip} ${lip}m13 0l${lip} -${lip}`, {
          fill: 'none',
          stroke: ice,
          strokeOpacity: 0.48,
          strokeWidth: 1.4,
        }),
      ),
    );
    s.add(
      line(x + 18, y + lip + 3, x + w - 18, y + lip + 3, { stroke: spectrum(s), strokeWidth: 1 }),
      line(x + 17, y + 2, x + w - 17, y + 2, { stroke: ice, strokeOpacity: 0.75 }),
    );
    const sx = x + 27,
      sy = y + lip / 2 + 2;
    s.add(path(`M${sx} ${sy - 9}l2.4 6.5 6.6 2.5-6.6 2.4-2.4 6.6-2.4-6.6-6.6-2.4 6.6-2.5Z`, { fill: '#B7F3FF' }));
    s.text('EDITION // CREDITIA', sx + 20, sy + 5, { font: mono, size: 15, track: 0.14, fill: ice });
    const cx = x + w - 58;
    s.add(
      path(chamfer(cx - 39, y + 3, 78, lip - 2, 12, [true, true, true, true]), {
        fill: '#101527',
        fillOpacity: 0.94,
        stroke: spectrum(s),
      }),
      photo(s, 'crystal', cx - 34, y - 1, 68, 68),
    );
    for (const [px, dir] of [
      [x + 12, 1],
      [x + w - 12, -1],
    ]) {
      s.add(
        path(`M${r(px)} ${r(y + h - 29)}v12l${dir * 6} 6h${dir * 22}`, {
          fill: 'none',
          stroke: spectrum(s),
          strokeWidth: 2,
        }),
      );
    }
    return { x, y: y + lip, w, h: h - lip };
  },
  bar(s, x, y, w, h, color) {
    if (w <= 0 || h <= 0) return;
    const bevel = Math.min(4, w / 4, h / 4),
      outline = cut({ x, y, w, h }, 0, bevel);
    const shine = linear(
      s,
      'bar-luster',
      [
        [0, '#12234F', 0.35],
        [0.28, ice, 0.2],
        [0.53, ice, 0],
        [0.61, '#96EEFF', 0.66],
        [0.64, ice, 0.88],
        [0.65, '#A385D9', 0.16],
        [1, '#050A23', 0.32],
      ],
      [0, 1, 1, 0],
    );
    s.add(
      path(outline, { fill: color }),
      path(outline, { fill: shine }),
      path(cut({ x, y, w, h }, Math.min(0.55, bevel / 2), bevel / 1.5), {
        fill: 'none',
        stroke: ice,
        strokeOpacity: 0.7,
        strokeWidth: Math.min(1, bevel),
      }),
    );
  },
  block: foilTile,
  tile: foilTile,
  emblem(s, size) {
    const c = size / 2;
    s.add(
      circle(c, c, c - 3, { fill: stockPattern(s, 'foil', 185), stroke: spectrum(s), strokeWidth: 4 }),
      circle(c, c, c - 9, { fill: 'none', stroke: ice, strokeOpacity: 0.8, strokeWidth: 3, strokeDasharray: '1 5' }),
      circle(c, c, c - 17, { fill: titanium, fillOpacity: 0.94, stroke: spectrum(s), strokeWidth: 1.6 }),
      photo(s, 'crystal', c - 16, size - 55, 32, 32),
    );
  },
  mark(s, key, cx, cy, size, color = ice) {
    const u = size / 2,
      hex = `M${r(cx - u)} ${cy}l${r(u * 0.5)} ${r(-u * 0.88)}h${r(u)}l${r(u * 0.5)} ${r(u * 0.88)}-${r(u * 0.5)} ${r(u * 0.88)}h-${r(u)}Z`;
    s.add(
      path(hex, { fill: '#191E31', stroke: spectrum(s), strokeWidth: Math.max(0.8, size * 0.05) }),
      key === 'unattributed'
        ? circle(cx, cy, u * 0.42, { fill: 'none', stroke: color, strokeDasharray: '2 2' })
        : key === 'noai'
          ? line(cx - u * 0.42, cy, cx + u * 0.42, cy, { stroke: color, strokeWidth: size * 0.08 })
          : logo(key, cx, cy, size * 0.62, color, holo.f.display),
    );
  },
});

// The face is inset more at the foot than at the head, giving the cap a visible front skirt.
function pbtKey(s: Scene, x: number, y: number, w: number, h: number, fill: string, opacity?: number) {
  if (w <= 0 || h <= 0) return;
  const id = s.def(`pbt-${r(w)}-${r(h)}`, (id) => {
    const edge = Math.min(3.2, w * 0.12, h * 0.12),
      foot = Math.min(8, h * 0.21);
    const rx = Math.min(6, w / 5, h / 5),
      inner = Math.min(4, rx * 0.72);
    const skirt = linear(
      s,
      'pbt-skirt',
      [
        [0, '#0F1115', 0.32],
        [0.55, '#0F1115', 0.5],
        [1, '#0F1115', 0.72],
      ],
      [0, 0, 0.5, 1],
    );
    const dish = radial(
      s,
      'pbt-dish',
      [
        [0, '#162033', 0.12],
        [0.68, '#FFFFFF', 0.04],
        [1, '#FFFFFF', 0.43],
      ],
      { cx: 0.58, cy: 0.6, r: 0.72 },
    );
    const face = { x: edge, y: edge * 0.58, w: w - 2 * edge, h: h - foot - edge };
    return g(
      { id },
      rect(0, 0, w, h, { rx }),
      rect(0, 0, w, h, { rx, fill: skirt }),
      rect(face.x, face.y, face.w, face.h, { rx: inner }),
      rect(face.x, face.y, face.w, face.h, { fill: dish, rx: inner }),
      path(
        `M${r(edge * 1.4)} ${r(face.y + face.h * 0.62)}V${r(face.y + inner)}Q${r(edge * 1.4)} ${r(face.y + 0.7)} ${r(edge + inner)} ${r(face.y + 0.7)}H${r(w * 0.72)}`,
        { fill: 'none', stroke: '#FFFFFF', strokeOpacity: 0.64, strokeWidth: Math.min(1.15, edge * 0.4) },
      ),
    );
  });
  s.add(el('use', { href: '#' + id, x, y, fill, opacity }));
}

function fastener(s: Scene, cx: number, cy: number) {
  const id = s.def('hex-screw', (id) =>
    g(
      { id },
      circle(0, 1, 6, { fill: '#FAF9F2' }),
      circle(0, 0, 6.1, { fill: '#666864' }),
      circle(0, 0, 4.8, { fill: '#BABAB2' }),
      path('M-2.7 0l1.35-2.35h2.7L2.7 0 1.35 2.35h-2.7Z', { fill: '#373936' }),
    ),
  );
  s.add(el('use', { href: '#' + id, x: cx, y: cy }));
}

function chassis(s: Scene, b: Box) {
  s.bg = putty;
  s.add(
    rect(b.x, b.y, b.w, b.h, { fill: putty }),
    rect(b.x, b.y, b.w, b.h, { fill: stockPattern(s, 'metal', 145), opacity: 0.53 }),
    rect(b.x + 5, b.y + 6, b.w - 10, b.h - 12, { rx: 14, stroke: '#979992', fill: 'none', strokeWidth: 1.5 }),
    rect(b.x + 7, b.y + 8, b.w - 14, b.h - 16, { rx: 12, stroke: '#FFFEF9', fill: 'none', strokeOpacity: 0.84 }),
  );
  for (const x of [b.x + 18, b.x + b.w - 18]) for (const y of [b.y + 18, b.y + b.h - 18]) fastener(s, x, y);
}

export const keycap: Style = defineStyle({
  id: 'keycap',
  name: '客制键帽',
  en: 'Tactile Keycap',
  note: '喷砂灰铝外壳、内凹球面键帽和橙蓝双色字符',
  noteEn: 'Bead-blasted aluminum case, dished PBT keycaps and orange-blue legends',
  dark: false,
  c: {
    bg: putty,
    paper: porcelain,
    ink: '#181A1E',
    soft: '#34383E',
    faint: '#52575C',
    line: '#B6B7AF',
    accent: '#A73100',
    accent2: '#003FAF',
  },
  series: keyColors,
  separateAuthors: true,
  on: overprint,
  radius: 5,
  labelTrack: 0.065,
  f: {
    display: { family: 'Jost, Noto Sans SC', weight: 900 },
    body: { family: 'Inter, Noto Sans SC', weight: 500 },
    num: { family: mono.family, weight: 700 },
    label: mono,
    mono,
  },
  prefer: { tier: 'rows', roll: 'classic', badge: 'emblem', receipt: 'slip' },
  dot: () =>
    '<circle cx="12" cy="12" r="11" fill="#E6E4DD" stroke="#666960"/><rect x="5" y="5" width="14" height="15" rx="3" fill="#164397"/><rect x="6.5" y="5.5" width="11" height="10" rx="2.5" fill="#FF611B"/><path d="M9 9h6" stroke="#FFF8EB" stroke-width="1.6"/>',
  ground: chassis,
  num(s, text, x, y, size, anchor = 'end', { fill = keycap.c.ink } = {}) {
    // Orange and mustard belong on the keys. Their printed figures use a darker ink.
    return s.text(text, x, y, {
      font: keycap.f.num,
      size,
      anchor,
      fill: keyColors.includes(fill) ? mix(fill, graphite, 0.55) : fill,
      tabularNums: true,
    });
  },
  plate(s, b) {
    const { x, y, w, h } = b,
      lip = 66;
    s.add(
      rect(x - 3, y - 3, w + 6, h + 8, { rx: 11, fill: '#A1A29B', stroke: '#FDFBF5', strokeWidth: 1.5 }),
      rect(x, y, w, h, { rx: 9, fill: porcelain, stroke: graphite, strokeWidth: 1.5 }),
      rect(x + 2, y + 2, w - 4, lip - 2, { rx: 7, fill: '#D6D5CB' }),
      rect(x + 2, y + lip - 9, w - 4, 9, { fill: '#D6D5CB' }),
      line(x, y + lip, x + w, y + lip, { stroke: graphite, strokeWidth: 1.5 }),
      line(x + 3, y + lip + 2, x + w - 3, y + lip + 2, { stroke: '#FFFFFF' }),
    );
    s.add(rect(x + 17, y + 18, 5, 30, { rx: 2, fill: graphite }), rect(x + 18, y + 19, 3, 19, { rx: 1, fill: orange }));
    s.text('PCB-REV.2', x + 34, y + 31, { font: { ...mono, weight: 700 }, size: 16, fill: graphite, track: 0.04 });
    s.text('// TACTILE ARCHIVE', x + 34, y + 48, { font: mono, size: 10.5, fill: '#383B3B', track: 0.1 });
    const mid = x + w * 0.55;
    for (let i = 0; i < 9; i++) s.add(rect(mid + i * 6, y + 28, 2.2, i % 4 === 0 ? 15 : 7, { rx: 1, fill: '#656964' }));
    const socket = x + w - 97;
    s.add(
      rect(socket, y + 7, 79, lip - 14, { rx: 7, fill: '#23272C', stroke: '#8C8F86', strokeWidth: 2 }),
      photo(s, 'resin', socket + 7, y + 2, 65, 62),
    );
    return { x, y: y + lip, w, h: h - lip };
  },
  block: pbtKey,
  tile: pbtKey,
  emblem(s, size) {
    const c = size / 2;
    pbtKey(s, 3, 3, size - 6, size - 7, '#E5E3D8');
    s.add(
      circle(c, c - 2, c - 20, { fill: porcelain, fillOpacity: 0.64, stroke: '#898C84' }),
      rect(c - 29, size - 38, 36, 5, { rx: 1, fill: orange }),
      rect(c + 9, size - 38, 19, 5, { rx: 1, fill: cobalt }),
    );
  },
  track(s, x, y, w, h) {
    s.add(
      rect(x, y, w, h, { rx: Math.min(3, h / 3), fill: '#CFD1C9' }),
      line(x + 2, y + 0.75, x + w - 2, y + 0.75, { stroke: '#8B8F88', strokeOpacity: 0.8 }),
    );
  },
  bar(s, x, y, w, h, color) {
    if (w <= 0 || h <= 0) return;
    const vertical = h > w,
      short = Math.min(w, h),
      long = Math.max(w, h);
    const pitch = Math.max(6, Math.min(17, short * 1.3));
    const slots = s.url(`meter-${vertical ? 'v' : 'h'}-${r(pitch)}`, (id) =>
      el(
        'pattern',
        { id, patternUnits: 'userSpaceOnUse', width: pitch, height: pitch },
        rect(0, 0, vertical ? pitch : 1.6, vertical ? 1.6 : pitch, { fill: graphite, opacity: 0.64 }),
      ),
    );
    const rx = Math.min(3, short / 4);
    s.add(rect(x, y, w, h, { fill: color, rx }), rect(x, y, w, h, { fill: slots, rx }));
    if (long > 2 * short && short >= 5) {
      const cap = Math.min(short * 0.52, 8);
      s.add(
        rect(vertical ? x : x + w - cap, y, vertical ? w : cap, vertical ? cap : h, {
          fill: graphite,
          rx: Math.min(1.5, cap / 3),
        }),
        rect(
          vertical ? x + w * 0.18 : x + w - cap * 0.58,
          vertical ? y + cap * 0.42 : y + h * 0.18,
          vertical ? w * 0.64 : cap * 0.22,
          vertical ? cap * 0.22 : h * 0.64,
          { fill: '#FFFFFF' },
        ),
      );
    }
  },
  mark(s, key, cx, cy, size, color) {
    pbtKey(
      s,
      cx - size / 2,
      cy - size / 2,
      size,
      size,
      color && color !== keycap.c.ink ? mix(color, porcelain, 0.77) : '#DFDFD6',
    );
    s.add(
      key === 'unattributed'
        ? circle(cx, cy - size * 0.07, size * 0.19, { fill: 'none', stroke: graphite, strokeDasharray: '2 2' })
        : key === 'noai'
          ? line(cx - size * 0.19, cy - size * 0.07, cx + size * 0.19, cy - size * 0.07, {
              stroke: graphite,
              strokeWidth: size * 0.08,
            })
          : logo(key, cx, cy - size * 0.07, size * 0.55, graphite, keycap.f.display),
    );
  },
});
