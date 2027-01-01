import { BRAND, defineStyle, linear, radial, logo, type Box, type Style } from '../style.ts';
import { circle, el, fitSize, g, line, measure, mix, path, r, rect, type FontSpec, type Scene } from '../svg.ts';
import stickers from './capsule-stickers.json' with { type: 'json' };

const ink = '#191124',
  edge = '#2A0B21',
  cherry = '#3B0722';
export const pink = '#FF2A85',
  violet = '#7C3AED',
  yellow = '#F4FF00';
const white = '#FFFFFF';
const display = { family: 'Archivo Black, Noto Sans SC, Dela Gothic One', weight: 900 };
// Pin the Han face for all-Chinese text as resvg may otherwise pick a regular system fallback.
export const capsuleFont = (value: string, base: FontSpec) =>
  /\p{Script=Han}/u.test(value) && !/[A-Za-z]/.test(value) ? { ...base, family: 'Noto Sans SC' } : base;
const body = { family: 'Inter, Noto Sans SC', weight: 600 };
const mono = { family: 'JetBrains Mono, Noto Sans SC', weight: 700 };

export function sticker(s: Scene, key: keyof typeof stickers, b: Box) {
  s.add(
    el('image', { href: stickers[key], x: b.x, y: b.y, width: b.w, height: b.h, preserveAspectRatio: 'xMidYMid meet' }),
  );
}

function dots(s: Scene) {
  return s.url('capsule-dots', (id) =>
    el(
      'pattern',
      { id, x: s.w / 2, y: s.h / 2, width: 10, height: 10, patternUnits: 'userSpaceOnUse' },
      circle(5, 5, 1.25, { fill: '#E4E4EE' }),
    ),
  );
}

function ground(s: Scene, b: Box) {
  s.bg = '#FAFAFA';
  s.add(
    rect(b.x, b.y, b.w, b.h, { fill: s.bg }),
    rect(b.x, b.y, b.w, b.h, {
      fill: radial(s, 'candy-aura', [
        [0, '#E6D6FF', 0.74],
        [0.64, '#FAE4F3', 0.36],
        [1, white, 0.1],
      ]),
    }),
    rect(b.x, b.y, b.w, b.h, { fill: dots(s) }),
  );
}

// The inked sidewall and the face share one silhouette, including on small badges.
export function vinyl(s: Scene, b: Box, fill = white, radius = 22, dx = 5, dy = 7) {
  const rx = Math.min(radius, b.h / 2, b.w / 2);
  s.add(
    rect(b.x + dx, b.y + dy, b.w, b.h, { rx, fill: edge, stroke: edge, strokeWidth: 2.5 }),
    rect(b.x, b.y, b.w, b.h, { rx, fill, stroke: ink, strokeWidth: 2.5 }),
  );
}

export function glint(s: Scene, cx: number, cy: number, size: number, fill = yellow) {
  s.add(
    path('M0 -1Q.09 -.15 .96 0Q.10 .12 0 1Q-.12 .12 -.96 0Q-.12 -.15 0 -1Z', {
      transform: `translate(${r(cx)} ${r(cy)}) scale(${r(size)})`,
      fill,
      stroke: ink,
      strokeWidth: 1.5 / size,
      strokeLinejoin: 'round',
    }),
  );
}

export function candyFill(s: Scene, color: string) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return color;
  return linear(s, 'resin-' + color.slice(1), [
    [0, mix(color, white, 0.68)],
    [0.17, mix(color, white, 0.33)],
    [0.34, color],
    [0.75, color],
    [1, mix(color, cherry, 0.22)],
  ]);
}

export function candyType(
  s: Scene,
  text: string,
  x: number,
  y: number,
  size: number,
  anchor: 'start' | 'end' | 'middle' = 'start',
  color = pink,
  maxW?: number,
  tabularNums = false,
) {
  const font = capsuleFont(text, display);
  if (maxW) size = fitSize(text, font, size, maxW, 0, 0);
  const opts = { font, size, anchor, tabularNums };
  // Small chart values need open counters. Full stroke, bevel and gloss are reserved for display sizes.
  if (size < 26) return s.text(text, x, y, { ...opts, fill: color === pink ? '#9D0751' : color });
  const depth = size * 0.047,
    stroke = size * 0.042;
  s.text(text, x + depth, y + depth * 1.45, {
    ...opts,
    fill: cherry,
    stroke: cherry,
    strokeW: stroke * 2.4,
    extra: { 'aria-hidden': 'true' },
  });
  s.text(text, x, y, { ...opts, fill: white, stroke: cherry, strokeW: stroke * 2, extra: { 'aria-hidden': 'true' } });
  const gloss = s.url(`type-${color.slice(1)}-${r(y)}-${r(size)}`, (id) =>
    el(
      'linearGradient',
      {
        id,
        gradientUnits: 'userSpaceOnUse',
        x1: 0,
        x2: 0,
        y1: y - size * 0.72,
        y2: y,
      },
      ...[
        [0, mix(color, white, 0.68)],
        [0.22, mix(color, white, 0.26)],
        [0.38, color],
        [1, mix(color, cherry, 0.16)],
      ].map(([offset, stopColor]) => el('stop', { offset, stopColor })),
    ),
  );
  return s.text(text, x, y + size * 0.007, {
    ...opts,
    fill: gloss,
    stroke: mix(color, white, 0.64),
    strokeW: stroke * 0.6,
  });
}

function keycap(s: Scene, x: number, y: number, w: number, h: number, col: string, pill: boolean) {
  if (w <= 0 || h <= 0) return;
  const small = Math.min(w, h);
  // Paint inside the datum's bounds, including tiny residual segments in stacked charts.
  if (small < 2.5) {
    s.add(rect(x, y, w, h, { fill: col }));
    return;
  }
  const stroke = Math.min(2, small * 0.12),
    lip = Math.min(pill ? 2.5 : 4, small * 0.13);
  const rx = Math.min(pill ? small / 2 : 5, small / 2);
  const inset = stroke / 2,
    fw = w - stroke,
    fh = h - lip - stroke;
  s.add(
    rect(x + inset, y + lip + inset, fw, fh, { rx, fill: edge, stroke: ink, strokeWidth: stroke }),
    rect(x + inset, y + inset, fw, fh, { rx, fill: candyFill(s, col), stroke: ink, strokeWidth: stroke }),
  );
  const left = x + rx + stroke,
    right = x + w - rx - stroke;
  if (right > left + 2 && fh > 5)
    s.add(
      line(left, y + inset + Math.min(4, fh * 0.2), left + (right - left) * 0.66, y + inset + Math.min(4, fh * 0.2), {
        stroke: white,
        strokeWidth: Math.min(2.6, fh * 0.13),
        strokeOpacity: 0.9,
        strokeLinecap: 'round',
      }),
    );
}

export const capsule: Style = defineStyle({
  id: 'capsule',
  name: '胶囊波普',
  en: 'Pop Capsule',
  note: '白底模切贴纸、荧光黄马克笔和糖果色立体字',
  noteEn: 'Die-cut vinyl stickers, highlighter yellow and glossy 3D lettering',
  dark: false,
  c: {
    bg: '#FAFAFA',
    paper: white,
    ink,
    soft: '#473952',
    faint: '#63576B',
    line: '#D9D2E3',
    accent: pink,
    accent2: violet,
  },
  series: [pink, violet, '#008DD4', '#FF823A', '#0ABCA5', '#B58AFB', '#BC4184'],
  f: { display, body, num: display, label: mono, mono },
  labelTrack: 0.035,
  radius: 8,
  labelUpper: false,
  prefer: { tier: 'grouped', receipt: 'slip', roll: 'card', badge: 'emblem', byline: 'models' },
  dot: () =>
    circle(12, 12, 11, { fill: white, stroke: ink, strokeWidth: 1.3 }) +
    g(
      { transform: 'rotate(-32 12 12)' },
      rect(3, 8, 18, 10, { rx: 5, fill: edge }),
      rect(3, 6, 18, 10, { rx: 5, fill: pink, stroke: ink }),
      line(7, 8, 13, 8, { stroke: white, strokeWidth: 1.8, strokeLinecap: 'round' }),
    ),
  ground,
  plate(s, b) {
    vinyl(s, b);
    // A pair of enamel registration tabs sits on the cut edge, outside the text area.
    for (const [i, color] of [pink, violet].entries()) {
      const x = b.x + b.w - 94 + i * 23;
      s.add(
        rect(x, b.y - 4, 16, 8, {
          rx: 4,
          fill: color,
          stroke: ink,
          strokeWidth: 1.6,
          transform: `rotate(-12 ${x + 8} ${b.y})`,
        }),
      );
    }
    return b;
  },
  strip(s, b) {
    ground(s, b);
    vinyl(s, { x: b.x + 9, y: b.y + 10, w: b.w - 23, h: b.h - 25 }, white, 28);
  },
  title(s, text, x, y, size, anchor = 'start', o = {}) {
    const font = capsuleFont(text, display);
    if (o.maxW) size = fitSize(text, font, size, o.maxW - 8, 0, 0);
    const w = measure(text, font, size),
      left = x - (anchor === 'middle' ? w / 2 : anchor === 'end' ? w : 0);
    if (w) {
      const marker = Math.min(w + 6, size * 4.1),
        h = size * 0.5;
      s.add(
        path(
          `M${r(left - 3)} ${r(y - h + 4)}l${r(marker)} ${r(-size * 0.048)}l${r(-size * 0.11)} ${r(h)}l${r(-marker)} ${r(size * 0.048)}Z`,
          { fill: yellow },
        ),
      );
    }
    return s.text(text, x, y, { font, anchor, size, fill: o.fill ?? ink });
  },
  num(s, text, x, y, size, anchor = 'end', o = {}) {
    return candyType(s, text, x, y, size, anchor, o.fill ?? pink, undefined, true);
  },
  track(s, x, y, w, h) {
    const sw = Math.min(1.5, w / 4, h / 4);
    if (sw <= 0) return;
    s.add(
      rect(x + sw / 2, y + sw / 2, w - sw, h - sw, { rx: h / 2, fill: '#F0EEF6', stroke: '#C9BFD1', strokeWidth: sw }),
    );
  },
  bar(s, x, y, w, h, color) {
    keycap(s, x, y, w, h, color, true);
  },
  block(s, x, y, w, h, color) {
    keycap(s, x, y, w, h, color, false);
  },
  mark(s, key, cx, cy, size, color) {
    const rad = size / 2,
      sw = Math.min(2, size * 0.07);
    s.add(
      circle(cx + sw, cy + sw, rad, { fill: edge }),
      circle(cx, cy, rad, { fill: white, stroke: ink, strokeWidth: sw }),
    );
    if (key === 'unattributed' || key === 'other' || key === 'people') {
      s.add(
        circle(cx, cy, size * 0.2, {
          fill: key === 'unattributed' ? capsule.hatch(s) : '#E2CEF9',
          stroke: ink,
          strokeWidth: sw * 0.65,
        }),
      );
    } else s.add(logo(key, cx, cy, size * 0.7, BRAND[key.split('/')[0]] ?? color ?? ink, body));
  },
  rule(s, x, y, w) {
    s.add(
      line(x, y, x + w, y, { stroke: '#AD9EB5', strokeDasharray: '3 5', strokeLinecap: 'round', strokeWidth: 1.5 }),
    );
  },
});
