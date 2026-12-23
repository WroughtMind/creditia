import { type FontSpec, type TextOpts, Scene, circle, el, fitSize, g, isCjk, rect } from '../svg.ts';
import { markPaths } from '../mark.ts';
import { collectibleMedia } from './collectible-media.ts';

export const ink = '#15151F',
  pink = '#FF2A85',
  lemon = '#F4FF00';
export const body = { family: 'Inter, Noto Sans SC', weight: 500 };
export const bold = { family: 'Inter, Noto Sans SC', weight: 700 };
export const mono = { family: 'JetBrains Mono, Noto Sans SC', weight: 700 };
export const display = (value: string): FontSpec =>
  [...value].some(isCjk)
    ? { family: 'Noto Sans SC', weight: 900 }
    : { family: 'Archivo Black, Noto Sans SC', weight: 400 };

/** Reserve the exact slot, including tracking, even for long unbroken project and model names. */
export function label(
  s: Scene,
  value: string,
  x: number,
  y: number,
  size: number,
  maxW: number,
  fill = ink,
  font: FontSpec = bold,
  anchor: TextOpts['anchor'] = 'start',
  track = 0,
) {
  return s.text(value, x, y, { font, anchor, fill, track, size: fitSize(value, font, size, maxW, track, 0) });
}
export const imageOf = (key: keyof typeof collectibleMedia, x: number, y: number, w: number, h = w, crop = false) =>
  el('image', {
    x,
    y,
    width: w,
    height: h,
    href: collectibleMedia[key],
    preserveAspectRatio: crop ? 'xMidYMid slice' : 'xMidYMid meet',
  });
export const star = (x: number, y: number, size: number, color?: string) =>
  g({ transform: 'translate(' + x + ' ' + y + ') scale(' + size / 24 + ')' }, markPaths({ ink: color }));
export const gradient = (s: Scene, name: string, colors: string[], x2 = '100%', y2 = '85%') =>
  s.url(name, (id) =>
    el(
      'linearGradient',
      { id, x1: '0%', y1: '0%', x2, y2 },
      ...colors.map((stopColor, i) => el('stop', { offset: i / (colors.length - 1), stopColor })),
    ),
  );
export const foil = (s: Scene) => gradient(s, 'foil', ['#38BDF8', '#C084FC', pink, '#FACC15', '#34D399']);
export const dots = (s: Scene, color: string) =>
  s.url('dots', (id) =>
    el('pattern', { id, width: 16, height: 16, patternUnits: 'userSpaceOnUse' }, circle(8, 8, 1.35, { fill: color })),
  );
export const box = (
  x: number,
  y: number,
  w: number,
  h: number,
  rx: number,
  fill: string,
  stroke?: string,
  strokeWidth = 1,
) => rect(x, y, w, h, { rx, fill, stroke, strokeWidth });
export function barcode(s: Scene, x: number, y: number, h: number, serial: string, fill: string) {
  let offset = 0;
  for (const digit of '9' + serial.replace(/\D/g, '') + '07') {
    for (const bit of (Number(digit) + 16).toString(2).slice(1)) {
      const width = bit === '1' ? 3 : 1;
      s.add(rect(x + offset, y, width, h, { fill }));
      offset += width + 2;
    }
  }
}
