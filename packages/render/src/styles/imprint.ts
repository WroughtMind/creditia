import { brandOf, defineStyle, type FontSpec, type Style } from '../style.ts';
import { circle, line, mix, path, rect } from '../svg.ts';

const ink = '#21192A',
  paper = '#F7F5FB',
  violet = '#6541AB',
  lemon = '#EAFF38';
const sans = 'Inter, Noto Sans SC';
const series = ['#744DB3', '#F38754', '#378B85', '#DC6387', '#5174BA', '#927138'];
// Native SVG renderers need the CJK face explicitly for all-Chinese headlines.
export function printFont(value: string, face: FontSpec): FontSpec {
  return /[\p{Script=Han}]/u.test(value) && !/[A-Za-z0-9]/.test(value) ? { ...face, family: 'Noto Sans SC' } : face;
}

export const imprint: Style = defineStyle({
  id: 'imprint',
  name: '立体手记',
  en: 'Imprint',
  dark: false,
  note: '用树脂数字、折纸日历和模型字样给项目留一份手记。',
  noteEn: 'A project in resin numerals, folded paper and sculpted model names.',
  c: {
    bg: paper,
    paper: '#FFFFFF',
    ink,
    soft: '#51495A',
    faint: '#776E77',
    line: '#E2DCEB',
    accent: violet,
    accent2: '#147971',
  },
  series,
  f: {
    display: { family: 'Archivo Black, Noto Sans SC', weight: 900 },
    body: { family: sans, weight: 500 },
    label: { family: sans, weight: 700 },
    num: { family: 'Archivo Black, Noto Sans SC', weight: 900 },
    mono: { family: 'JetBrains Mono, Noto Sans SC', weight: 500 },
  },
  labelUpper: false,
  labelTrack: 0,
  radius: 10,
  separateAuthors: true,
  prefer: {
    share: 'imprint',
    clock: 'imprint',
    calendar: 'imprint',
    tier: 'imprint',
    receipt: 'imprint',
    badge: 'imprint',
    byline: 'imprint',
    roll: 'imprint',
  },
  dot: () =>
    circle(12, 12, 11.5, { fill: paper }) +
    path('M3 14 16 8 21 11 7 18Z', { fill: lemon }) +
    path('M6 7 12 4 18 7 18 14 12 18 6 15Z', { fill: '#7443B7' }) +
    path('M6 7 12 4 18 7 12 10Z', { fill: '#C4A3F2' }) +
    path('M12 10 18 7 18 14 12 18Z', { fill: '#46277A' }),
  ground(s, b) {
    if (s.bg === '#ffffff') s.bg = paper;
    s.add(rect(b.x, b.y, b.w, b.h, { fill: s.bg }));
  },
  plate(s, b) {
    s.add(
      rect(b.x + 3, b.y + 5, b.w, b.h, { fill: '#E5DFF0', rx: 10 }),
      rect(b.x, b.y, b.w, b.h, { fill: '#FFFFFF', rx: 10, stroke: '#E2DCEB', strokeWidth: 1 }),
    );
    return b;
  },
  title(s, value, x, y, size, anchor = 'start', opts = {}) {
    const width = s.text(value, x, y, { font: printFont(value, imprint.f.display), size, anchor, fill: opts.fill ?? ink, maxW: opts.maxW });
    if (size >= 32) {
      const left = x - (anchor === 'end' ? width : anchor === 'middle' ? width / 2 : 0);
      s.add(
        path(
          'M' + left + ' ' + (y + 6) + 'l' + Math.min(width, size * 2.3) + ' -2v5l-' + Math.min(width, size * 2.3) + ' 2Z',
          { fill: lemon },
        ),
      );
    }
    return width;
  },
  bar(s, x, y, w, h, color) {
    s.add(rect(x, y, w, h, { fill: color, rx: Math.min(3, w / 2, h / 2) }));
    if (w > 5 && h > 5)
      s.add(
        line(x + 2, y + 2, x + w - 2, y + 2, { stroke: '#FFFFFF', strokeOpacity: 0.52 }),
        line(x + 2, y + h - 1, x + w - 2, y + h - 1, { stroke: ink, strokeOpacity: 0.3 }),
      );
  },
  block(s, x, y, w, h, color) {
    s.add(rect(x, y, w, h, { fill: color }));
    const edge = Math.min(4, w / 5, h / 5);
    if (edge < 1) return;
    s.add(
      path(`M${x} ${y}h${w}l${-edge} ${edge}H${x + edge}Z`, { fill: '#FFFFFF', fillOpacity: 0.4 }),
      path(`M${x + w} ${y}v${h}H${x}l${edge} ${-edge}H${x + w - edge}V${y + edge}Z`, { fill: ink, fillOpacity: 0.19 }),
    );
  },
  color(key, rank) {
    if (key === 'unattributed') return '#827987';
    if (key === 'human') return '#147971';
    const brand = brandOf(key);
    return brand ? mix(brand, ink, 0.12) : (series[Math.min(rank, series.length - 1)] ?? violet);
  },
});
