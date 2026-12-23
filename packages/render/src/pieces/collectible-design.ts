import { type FontSpec, type TextOpts, Scene, circle, el, fitSize, g, isCjk, lum, mix, rect } from '../svg.ts';
import type { Style } from '../style.ts';
import { markPaths } from '../mark.ts';
import { collectibleMedia } from './collectible-media.ts';

export const ink = '#15151F', pink = '#FF2A85', lemon = '#F4FF00';
export const body = { family: 'Inter, Noto Sans SC', weight: 500 };
export const bold = { family: 'Inter, Noto Sans SC', weight: 700 };
export const mono = { family: 'JetBrains Mono, Noto Sans SC', weight: 700 };
export const display = (value: string): FontSpec => [...value].some(isCjk)
  ? { family: 'Noto Sans SC', weight: 900 } : { family: 'Archivo Black, Noto Sans SC', weight: 400 };

/** Derive collectible surfaces, accents, foil stops, contrast-safe ink, and typography from the active Style. */
export function collectibleTheme(st: Style) {
  const series = (i: number) => st.series[i % st.series.length] ?? st.c.accent;
  const accent = st.c.accent;
  const accent2 = st.c.accent2 !== accent ? st.c.accent2 : series(1);
  const accent3 = series(2);
  const accent4 = series(3);
  const accent5 = series(4);

  const on = (surface: string) => {
    const pick = st.on(surface);
    if (Math.abs(lum(pick) - lum(surface)) >= 0.32) return pick;
    if (Math.abs(lum(st.c.ink) - lum(surface)) >= 0.32) return st.c.ink;
    return lum(surface) > 0.5 ? '#111111' : '#FFFFFF';
  };
  const contrastOn = (color: string, surface: string, minDelta = 0.32) =>
    Math.abs(lum(color) - lum(surface)) >= minDelta ? color : mix(color, on(surface), 0.62);

  const bg = st.c.bg;
  const paper = st.c.paper;
  const text = st.c.ink;
  const soft = st.c.soft;
  const faint = st.c.faint;
  const border = mix(text, paper, st.dark ? 0.45 : 0.2);
  const dot = mix(text, bg, st.dark ? 0.72 : 0.84);

  const highlight = st.id === 'capsule'
    ? lemon
    : mix(accent, st.dark ? '#FFFFFF' : '#FFFDF5', st.dark ? 0.18 : 0.12);
  const onHighlight = on(highlight);

  const tint = (c: string) => mix(c, paper, st.dark ? 0.76 : 0.8);
  const capsules = [tint(accent), tint(accent2), tint(accent3)] as const;

  const card = st.dark ? paper : mix(text, bg, 0.12);
  const cardMid = mix(card, accent, 0.14);
  const cardAlt = mix(card, accent2, 0.16);
  const cardPanel = mix(card, '#FFFFFF', 0.08);
  const cardBorder = mix(card, '#FFFFFF', 0.26);
  const cardText = on(card);
  const cardSoft = mix(cardText, card, 0.24);
  const cardMuted = mix(cardText, card, 0.38);
  const foilStops = [accent, accent2, accent3, accent4, accent5].map(c => mix(c, '#FFFFFF', st.dark ? 0.12 : 0.18));
  const badge = mix(cardText, accent2, 0.2);
  const onBadge = on(badge);
  const rarityAccent = contrastOn(accent, card);
  const artFrame = contrastOn(accent2, card);
  const artInner = rarityAccent;
  const attack1 = contrastOn(accent, card);
  const attack2 = contrastOn(accent2, card);

  const sleeve = st.dark ? mix(paper, '#000000', 0.16) : mix(text, bg, 0.1);
  const sleeveEdge = mix(sleeve, '#FFFFFF', 0.22);
  const sleeveText = on(sleeve);
  const sleeveSoft = mix(sleeveText, sleeve, 0.24);
  const sleeveLine = mix(sleeveText, sleeve, 0.62);
  const obi = accent;
  const onObi = on(obi);
  const discLabel = paper;
  const onDiscLabel = on(discLabel);
  const grooveA = mix(accent, '#000000', 0.45);
  const grooveB = mix(paper, '#FFFFFF', 0.5);

  const sheet = st.dark ? mix(paper, bg, 0.35) : mix(paper, bg, 0.45);
  const sheetShadow = mix(text, bg, st.dark ? 0.72 : 0.74);
  const sheetText = on(sheet);
  const sheetDots = mix(text, sheet, st.dark ? 0.76 : 0.82);
  const stickerRim = st.dark ? mix(paper, '#FFFFFF', 0.85) : '#FFFFFF';
  const stickerCut = mix(text, paper, 0.78);
  const stickerShadow = mix(text, '#000000', 0.55);

  const coPilotStops = [mix(accent, '#FFFFFF', 0.88), mix(accent, '#FFFFFF', 0.68), mix(accent, '#FFFFFF', 0.46)];
  const coPilotBase = coPilotStops[1];
  const personaSkin = st.dark ? mix(paper, '#FFFFFF', 0.08) : mix(paper, accent2, 0.06);
  const peakSkin = st.dark ? mix(bg, accent2, 0.14) : mix(text, accent2, 0.16);
  const furnaceSkin = st.dark ? mix(paper, accent, 0.1) : mix(paper, accent, 0.07);
  const survivalSkin = accent3 === text ? accent : accent3;
  const ensembleSkin = st.dark ? mix(paper, '#000000', 0.22) : mix(text, bg, 0.08);
  const sealStops = foilStops.map(c => mix(c, '#FFFFFF', 0.52));
  const sealBase = sealStops[2];

  const fBody = st.f.body;
  const fBold: FontSpec = { ...st.f.body, weight: Math.max(st.f.body.weight ?? 400, 700) };
  const fMono = st.f.mono;
  const fLabel = st.f.label;
  const fNum = st.f.num;
  const fDisplay = (_value?: string): FontSpec => st.f.display;

  return {
    dark: st.dark,
    bg, paper, ink: text, soft, faint, border, dot,
    accent, accent2, accent3, highlight, onHighlight, capsules,
    card, cardMid, cardAlt, cardPanel, cardBorder, cardText, cardSoft, cardMuted,
    foilStops, badge, onBadge, rarityAccent, artFrame, artInner, attack1, attack2,
    sleeve, sleeveEdge, sleeveText, sleeveSoft, sleeveLine, obi, onObi, discLabel, onDiscLabel, grooveA, grooveB,
    sheet, sheetShadow, sheetText, sheetDots, stickerRim, stickerCut, stickerShadow,
    coPilotStops, coPilotBase, personaSkin, peakSkin, furnaceSkin, survivalSkin, ensembleSkin, sealStops, sealBase,
    on, contrastOn, series,
    f: { body: fBody, bold: fBold, mono: fMono, label: fLabel, num: fNum, display: fDisplay },
  };
}
export type CollectibleTheme = ReturnType<typeof collectibleTheme>;

/** Reserve the exact slot, including tracking, even for long unbroken project and model names. */
export function label(s: Scene, value: string, x: number, y: number, size: number, maxW: number, fill = ink,
  font: FontSpec = bold, anchor: TextOpts['anchor'] = 'start', track = 0) {
  return s.text(value, x, y, { font, anchor, fill, track, size: fitSize(value, font, size, maxW, track, 0) });
}
export const imageOf = (key: keyof typeof collectibleMedia, x: number, y: number, w: number, h = w, crop = false) =>
  el('image', { x, y, width: w, height: h, href: collectibleMedia[key], preserveAspectRatio: crop ? 'xMidYMid slice' : 'xMidYMid meet' });
export const star = (x: number, y: number, size: number, color?: string) =>
  g({ transform: 'translate(' + x + ' ' + y + ') scale(' + size / 24 + ')' }, markPaths({ ink: color }));
export const gradient = (s: Scene, name: string, colors: string[], x2 = '100%', y2 = '85%') =>
  s.url(name, id => el('linearGradient', { id, x1: '0%', y1: '0%', x2, y2 },
    ...colors.map((stopColor, i) => el('stop', { offset: i / (colors.length - 1), stopColor }))));
export const foil = (s: Scene, colors: string[] = ['#38BDF8', '#C084FC', pink, '#FACC15', '#34D399']) =>
  gradient(s, 'foil', colors);
export const dots = (s: Scene, color: string) => s.url('dots', id => el('pattern',
  { id, width: 16, height: 16, patternUnits: 'userSpaceOnUse' }, circle(8, 8, 1.35, { fill: color })));
export const box = (x: number, y: number, w: number, h: number, rx: number, fill: string, stroke?: string, strokeWidth = 1) =>
  rect(x, y, w, h, { rx, fill, stroke, strokeWidth });
export function barcode(s: Scene, x: number, y: number, h: number, serial: string, fill: string) {
  let offset = 0;
  for (const digit of ('9' + serial.replace(/\D/g, '') + '07')) {
    for (const bit of (Number(digit) + 16).toString(2).slice(1)) {
      const width = bit === '1' ? 3 : 1;
      s.add(rect(x + offset, y, width, h, { fill }));
      offset += width + 2;
    }
  }
}
