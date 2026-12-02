import { objects, words, stems, type Plate } from './plates.ts';
import type { ModelCount } from './facts.ts';
import type { Model } from '../data.ts';
import { localId, type Brand } from './model-families.ts';
import { Scene, el, fitSize, line, measure, rect, r } from '../svg.ts';
import type { Style } from '../style.ts';
import { imprint as st, printFont } from '../styles/imprint.ts';
import { drawGroup } from '../motion.ts';
import { markPaths } from '../mark.ts';

export const paper = st.c.bg,
  ink = st.c.ink,
  violet = st.c.accent,
  lime = '#EAFF38',
  dim = st.c.soft;
export function sheet(m: Model, style: Style, w: number, h: number, bg = paper) {
  const s = new Scene(w, h);
  s.bg = bg;
  style.ground(s, { x: 0, y: 0, w, h }, m);
  return s;
}
type Face = 'display' | 'mono' | 'label' | 'body';
export function type(
  s: Scene,
  value: string,
  x: number,
  y: number,
  size: number,
  maxW: number,
  face: Face = 'display',
  fill = ink,
  anchor: 'start' | 'end' | 'middle' = 'start',
) {
  const font = printFont(value, st.f[face]);
  return s.text(value, x, y, { font, size: fitSize(value, font, size, maxW, 0, 0), fill, anchor });
}
export function mast(s: Scene, label: string, margin = 44) {
  s.add(el('g', { transform: 'translate(' + margin + ' 26) scale(1.23)' }, markPaths({})));
  type(s, 'creditia', margin + 35, 51, 27, 130);
  type(s, label, s.w - margin, 49, 17, s.w * 0.52, 'label', dim, 'end');
  s.add(line(margin, 71, s.w - margin, 71, { stroke: st.c.line, strokeWidth: 1.5 }));
}
export function strip(s: Scene, text: string, x: number, baseline: number, size: number, available: number) {
  const font = printFont(text, st.f.display);
  const fitted = fitSize(text, font, size, available, 0, 0);
  const width = measure(text, font, fitted);
  s.add(rect(x - 4, baseline - fitted * .87, width + 11, fitted * 1.08, {
    fill: lime, transform: 'rotate(-1 ' + x + ' ' + baseline + ')',
  }));
  type(s, text, x, baseline, size, available);
}
export function image(s: Scene, p: Plate, x: number, y: number, w: number, h: number, label: string) {
  // The local XLink declaration also survives sizing, transparency, and native SVG flattening.
  s.add(
    el('image', {
      x,
      y,
      width: w,
      height: h,
      'xmlns:xlink': 'http://www.w3.org/1999/xlink',
      'xlink:href': 'data:image/png;base64,' + p.png,
      'aria-label': label,
    }),
  );
}
export function numberArt(
  s: Scene,
  number: number | string,
  material: 'paper' | 'resin',
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const digits = [...String(number)].map((d) => objects[material + '-' + d]);
  const ratios = digits.map((d) => d.w / d.h),
    gap = 0.045;
  const height = Math.min(h, w / (ratios.reduce((n, v) => n + v, 0) + (digits.length - 1) * gap));
  const width = height * (ratios.reduce((n, v) => n + v, 0) + (digits.length - 1) * gap);
  let left = x + (w - width) / 2;
  digits.forEach((digit, i) => {
    image(s, digit, left, y + (h - height) / 2, ratios[i] * height, height, String(number)[i]);
    left += (ratios[i] + gap) * height;
  });
}
export function settle(s: Scene, t: number, x: number, y: number, draw: () => void, angle = -6) {
  if (t >= 1) {
    draw();
    return;
  }
  const rest = Math.pow(1 - t, 2),
    bounce = Math.sin(Math.PI * t * 2) * rest;
  drawGroup(
    s,
    {
      opacity: r(Math.min(1, t * 5)),
      transform: 'translate(0 ' + r(-20 * rest + 8 * bounce) + ') rotate(' + r(angle * rest) + ' ' + x + ' ' + y + ')',
    },
    draw,
  );
}
// Brand motion is applied to the whole lockup, keeping the suffix registered to its lettering.
const poses: Record<Brand, [number, number, number]> = {
  anthropic: [0, -19, -4],
  openai: [-26, 0, 0],
  google: [-12, -6, 7],
  alibaba: [18, -17, -9],
  moonshot: [6, 18, 5],
  mistral: [0, 15, 0],
  deepseek: [-16, 14, -3],
  xai: [28, -5, -3],
  cursor: [19, -16, 4],
  zhipu: [-15, 3, 0],
  minimax: [0, 16, 7],
  bytedance: [12, -18, -5],
  meta: [-12, 5, 4],
  amazon: [0, -8, 2],
  cohere: [-8, -14, -4],
  unknown: [0, 3, 0],
};
const stemByBrand: Partial<Record<Brand, string[]>> = {
  anthropic: ['opus', 'sonnet', 'fable'],
  openai: ['gpt'],
  google: ['gemini', 'gemma'],
  alibaba: ['qwen'],
  moonshot: ['kimi'],
  mistral: ['ministral', 'mistral'],
  deepseek: ['deepseek'],
  xai: ['grok'],
  cursor: ['composer'],
  zhipu: ['glm'],
  minimax: ['minimax'],
  bytedance: ['doubao'],
  meta: ['llama', 'muse'],
  amazon: ['nova'],
  cohere: ['command'],
};
const stemInk: Partial<Record<Brand, string>> = {
  openai: '#284C3E',
  google: '#345995',
  alibaba: '#553379',
  deepseek: '#104B88',
  moonshot: '#313858',
  mistral: '#8D421D',
  anthropic: '#70388A',
  meta: '#254797',
  amazon: '#7E501F',
  cohere: '#315647',
  zhipu: '#2C6885',
  bytedance: '#594582',
  minimax: '#91365F',
  xai: '#29272E',
  cursor: '#444640',
};

function modelLines(name: string, size: number, width: number) {
  const lines: string[] = [];
  let current = '';
  const fits = (text: string) => measure(text, st.f.mono, size) <= width;
  const flush = () => {
    if (current.trimEnd()) lines.push(current.trimEnd());
    current = '';
  };
  for (const token of name.match(/[^\s_:/-]+[-_:/]*|[-_:/]+|\s+/gu) ?? []) {
    if (!token.trim()) {
      if (current) current += token;
    } else {
      if (current.trim() && !fits(current + token)) flush();
      for (const char of token) {
        if (current && !fits(current + char)) flush();
        current += char;
      }
    }
  }
  flush();
  return lines;
}

function setLiveName(s: Scene, model: ModelCount, x: number, y: number, w: number, h: number) {
  const name = model.full,
    leaf = localId(name).toLowerCase();
  const stem = (stemByBrand[model.brand] ?? []).find(
    (key) => leaf.startsWith(key) || (model.brand === 'anthropic' && leaf.startsWith('claude-' + key)),
  );
  const plate = stem ? stems[stem] : undefined;
  if (plate) {
    const scale = Math.min(w / plate.w, (h * 0.53) / plate.h);
    image(s, plate, x, y, plate.w * scale, plate.h * scale, stem!);
  }
  // Keep opaque provider IDs, punctuation and every parameter visible even when the name is newly released.
  const top = plate ? y + h * 0.58 : y;
  const available = y + h - top,
    size = Math.min(plate ? 25 : 48, available * 0.8);
  const rows = modelLines(name, size, w),
    leading = Math.min(size * 1.18, available / Math.max(1, rows.length));
  rows.forEach((row, i) =>
    type(s, row, x, top + (i + 0.83) * leading, leading * 0.9, w, 'mono', stemInk[model.brand] ?? ink),
  );
}
export function inscription(s: Scene, model: ModelCount, x: number, y: number, w: number, h: number, t: number) {
  const draw = () => {
    const plate = Object.hasOwn(words, model.full) ? words[model.full] : undefined;
    if (!plate) {
      setLiveName(s, model, x, y, w, h);
      return;
    }
    const scale = Math.min(w / plate.w, h / plate.h);
    image(s, plate, x, y + (h - plate.h * scale) / 2, plate.w * scale, plate.h * scale, model.full);
  };
  if (t >= 1) {
    draw();
    return;
  }
  const [dx, dy, angle] = poses[model.brand],
    rest = (1 - t) ** 2;
  drawGroup(
    s,
    {
      opacity: r(Math.min(1, t * 4)),
      transform:
        'translate(' + r(dx * rest) + ' ' + r(dy * rest) + ') rotate(' + r(angle * rest) + ' ' + x + ' ' + (y + h) + ')',
    },
    draw,
  );
}
