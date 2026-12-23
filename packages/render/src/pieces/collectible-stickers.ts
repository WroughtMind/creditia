import { compact, fmt, pct, type Model } from '../data.ts';
import { type Style, logo } from '../style.ts';
import { Scene, circle, el, g, line, measure, mix, path, r, rect, wrap } from '../svg.ts';
import { drawGroup } from '../motion.ts';
import { materialProgress, motionProfile } from '../motion-profiles.ts';
import { capsule } from '../styles/capsule.ts';
import { T, type PieceOpts } from './common.ts';
import { collectibleFacts, type CollectorFacts } from './collectible-facts.ts';
import { barcode, box, collectibleTheme, dots, gradient, imageOf, label, star } from './collectible-design.ts';

const editions = [
  { id: 'co-pilot', zh: '主力工具', en: 'Main tool', cx: 260, cy: 235, w: 370, h: 210, rot: -2.5 },
  { id: 'persona', zh: '写法画像', en: 'Builder persona', cx: 695, cy: 235, w: 380, h: 215, rot: 2.5 },
  { id: 'peak-hour', zh: '高峰时段', en: 'Peak hour', cx: 195, cy: 525, w: 244, h: 244, rot: 3 },
  { id: 'furnace', zh: 'Token 用量', en: 'Token volume', cx: 485, cy: 525, w: 250, h: 235, rot: -2 },
  { id: 'survival', zh: '活跃与留存', en: 'Days & retention', cx: 770, cy: 525, w: 240, h: 230, rot: 3.5 },
  { id: 'ensemble', zh: '参与工具', en: 'Built with', cx: 315, cy: 835, w: 450, h: 175, rot: -1.5 },
  { id: 'seal', zh: '提交核验章', en: 'Commits seal', cx: 735, cy: 835, w: 290, h: 185, rot: 2 },
] as const;
type Edition = typeof editions[number];

function silhouette(d: Edition) {
  const w = d.w / 2, h = d.h / 2;
  if (d.id === 'peak-hour') return circle(0, 0, w);
  if (d.id === 'survival') return path('M-108 -115H108Q120 -115 120 -103V-51Q98 -40 120 -29V27Q98 38 120 49V103Q120 115 108 115H-108Q-120 115 -120 103V49Q-98 38 -120 27V-29Q-98 -40 -120 -51V-103Q-120 -115 -108 -115Z');
  if (d.id === 'seal') {
    const pts = Array.from({ length: 168 }, (_, i) => {
      const a = i * 2 * Math.PI / 168, rad = .972 + .028 * Math.cos(28 * a);
      return r(Math.cos(a) * w * rad) + ' ' + r(Math.sin(a) * h * rad);
    });
    return path('M' + pts.join('L') + 'Z');
  }
  const rad = d.id === 'co-pilot' || d.id === 'ensemble' ? h : d.id === 'furnace' ? 65 : 42;
  return rect(-w, -h, d.w, d.h, { rx: rad });
}

function drawSticker(s: Scene, d: Edition, m: Model, f: CollectorFacts, st: Style) {
  const th = collectibleTheme(st);
  const face = silhouette(d);
  const shadow = s.url('kiss-shadow', id => el('filter', { id, x: '-16%', y: '-20%', width: '132%', height: '150%' },
    el('feGaussianBlur', { stdDeviation: 3 })));
  const skin = {
    'co-pilot': gradient(s, 'candy', th.coPilotStops),
    persona: th.personaSkin, 'peak-hour': th.peakSkin, furnace: th.furnaceSkin, survival: th.survivalSkin,
    ensemble: th.ensembleSkin, seal: gradient(s, 'seal', th.sealStops),
  }[d.id];
  s.add(g({ transform: 'translate(0 5)', fill: th.stickerShadow, stroke: th.stickerShadow, strokeWidth: 15, opacity: .24, filter: shadow }, face),
    g({ stroke: th.stickerCut, strokeWidth: 17, strokeLinejoin: 'round' }, face),
    g({ fill: skin, stroke: th.stickerRim, strokeWidth: 14, strokeLinejoin: 'round' }, face),
    g({ fill: skin }, face));

  const center = (text: string, y: number, size: number, width: number, fill = th.ink, font = th.f.mono, track = 0) =>
    label(s, text, 0, y, size, width, fill, font, 'middle', track);
  switch (d.id) {
    case 'co-pilot': {
      const fg = th.on(th.coPilotBase), valColor = th.contrastOn(th.accent, th.coPilotBase, .26);
      const valShadow = mix(valColor, '#000000', .45);
      const name = f.top?.name ?? T(m, '暂无记录', 'Unrecorded'), value = f.top ? pct(f.top.pct) : '—';
      const half = Math.min(107, measure(name, th.f.bold, 24) / 2);
      if (f.top) s.add(logo(f.top.tool, -half - 13, -63, 29, fg, th.f.bold));
      label(s, name, f.top ? 9 : 0, -55, 24, 202, fg, th.f.bold, 'middle');
      center(value, 40, 78, 295, valShadow, th.f.display(value));
      center(value, 35, 78, 295, valColor, th.f.display(value));
      center(T(m, '主力工具', 'MAIN TOOL'), 76, 18, 246, fg, th.f.mono, .1);
      break;
    }
    case 'persona': {
      const fg = th.on(th.personaSkin), sub = mix(fg, th.personaSkin, .32);
      s.add(imageOf(f.persona.toy, -175, -58, 110));
      label(s, T(m, '写法画像', 'PERSONA'), -50, -56, 13, 213, sub, th.f.mono, 'start', .09);
      const title = f.persona.title, font = th.f.display(title), size = 28;
      const rows = m.lang === 'zh' && !title.includes(' ') && title.length >= 8
        ? [title.slice(0, Math.ceil(title.length / 2)), title.slice(Math.ceil(title.length / 2))]
        : wrap(title, font, size, 212);
      drawGroup(s, { transform: 'rotate(-2 51 5)' }, () => rows.forEach((row, i) => {
        const y = 12 + (i - (rows.length - 1) / 2) * 38, width = Math.min(210, measure(row, font, size));
        s.add(rect(-55, y - size + 1, width + 12, size + 7, { fill: th.highlight }));
        label(s, row, -50, y, size, 210, th.onHighlight, font);
      }));
      break;
    }
    case 'peak-hour': {
      const fg = th.on(th.peakSkin), tick = mix(fg, th.peakSkin, .52), major = mix(fg, th.peakSkin, .22);
      const hi = th.contrastOn(th.highlight, th.peakSkin);
      s.add(circle(0, 0, 111, { stroke: tick, fill: 'none' }));
      for (let i = 0; i < 60; i++) s.add(line(0, -106, 0, i % 5 ? -102 : -96,
        { stroke: i % 5 ? tick : major, strokeWidth: i % 5 ? 1 : 3, transform: 'rotate(' + i * 6 + ')' }));
      s.add(star(-11, -76, 22, hi));
      center(f.hour, 15, 53, 193, hi, th.f.display(f.hour));
      center(T(m, '提交高峰', 'PEAK HOUR'), 54, 16, 162, fg, th.f.mono, .10);
      break;
    }
    case 'furnace': {
      const fg = th.on(th.furnaceSkin), numColor = th.contrastOn(th.accent2, th.furnaceSkin);
      s.add(imageOf('token_furnace', -57.5, -101, 115));
      const amount = compact(f.tokens || m.linesAdded);
      center(amount, 58, 38, 201, numColor, th.f.display(amount));
      center(f.tokens ? T(m, '累计 Token', 'TOTAL TOKENS') : T(m, '新增代码行', 'LINES ADDED'), 87, 13, 195, fg, th.f.mono);
      break;
    }
    case 'survival': {
      const fg = th.on(th.survivalSkin);
      center(T(m, '活跃天数', 'ACTIVE DAYS'), -71, 15, 181, fg, th.f.mono, .10);
      center(fmt(f.days), -6, 63, 185, fg, th.f.display(fmt(f.days)));
      center(T(m, '天', 'DAYS'), 22, 18, 159, fg, th.f.mono, .14);
      s.add(line(-94, 44, 94, 44, { stroke: fg, strokeDasharray: '4 5' }));
      center(T(m, '留存 ' + f.retained, f.retained + ' KEPT'), 82, 23, 178, fg, th.f.bold);
      break;
    }
    case 'ensemble': {
      const fg = th.on(th.ensembleSkin), subColor = th.contrastOn(th.accent2, th.ensembleSkin);
      const chipBg = th.paper, chipFg = th.on(chipBg);
      center(T(m, '参与工具', 'BUILT WITH'), -43, 18, 336, fg, th.f.mono, .12);
      const step = Math.min(58, 335 / Math.max(1, f.tools.length));
      f.tools.forEach((a, i) => {
        const x = (i - (f.tools.length - 1) / 2) * step;
        s.add(circle(x, 0, step * .37, { fill: chipBg }), logo(a.tool, x, 0, step * .52, chipFg, th.f.bold));
      });
      const sub = f.models.size ? T(m, f.ids.size + ' 个工具 · ' + f.models.size + ' 个模型', f.ids.size + ' TOOLS · ' + f.models.size + ' MODELS') : m.project;
      center(sub, 60, 15, 334, subColor, th.f.mono, .06);
      break;
    }
    case 'seal': {
      const fg = th.on(th.sealBase), ring = mix(fg, th.sealBase, .28);
      s.add(el('ellipse', { cx: 0, cy: 0, rx: 128, ry: 75, fill: 'none', stroke: ring, strokeWidth: 1.2 }),
        star(-23, -65, 46, fg));
      center(fmt(m.commits), 12, 30, 192, fg, th.f.display(fmt(m.commits)));
      center(T(m, '次提交已核对', 'COMMITS ON RECORD'), 36, 12, 186, fg, th.f.mono, .06);
      center(m.project, 58, 14, 166, fg, th.f.bold);
    }
  }
}

export function stickers(m: Model, st: Style, o: PieceOpts = {}) {
  const s = new Scene(960, 1100), f = collectibleFacts(m), th = collectibleTheme(st);
  st.ground(s, { x: 0, y: 0, w: s.w, h: s.h }, m);
  s.add(box(24, 24, 912, 1060, 32, th.sheetShadow), box(24, 20, 912, 1060, 32, th.sheet),
    box(24, 20, 912, 1060, 32, dots(s, th.sheetDots)),
    box(420, 44, 120, 24, 12, s.bg, th.border),
    star(66, 46, 24, th.accent));
  label(s, T(m, '模切贴纸 · 7 枚', 'KISS-CUT STICKERS · 7 PCS'), 100, 63, 14, 300, th.sheetText, th.f.mono, 'start', .05);
  label(s, 'CREDITIA', 889, 64, 19, 202, th.sheetText, th.f.display('CREDITIA'), 'end');
  const profile = motionProfile(st.id);
  editions.forEach((d, i) => {
    const k = materialProgress(profile, o.t ?? 1, i, editions.length);
    if (k <= 0) return;
    const scale = k >= 1 ? 1 : .75 + .25 * k + .075 * Math.sin(k * Math.PI);
    const y = d.cy + 30 * (1 - k);
    drawGroup(s, { transform: 'translate(' + d.cx + ' ' + r(y) + ') rotate(' + d.rot + ') scale(' + r(scale) + ')', opacity: r(k) },
      () => drawSticker(s, d, m, f, st));
    const angle = Math.abs(d.rot) * Math.PI / 180;
    const w = (d.w * Math.cos(angle) + d.h * Math.sin(angle) + 14) * scale;
    const h = (d.h * Math.cos(angle) + d.w * Math.sin(angle) + 14) * scale;
    s.hit(d.cx - w / 2, y - h / 2, w, h, { k: d.id, t: d[m.lang], d: [stickerFact(d.id, m, f)] });
  });
  s.add(line(64, 992, 896, 992, { stroke: th.soft, strokeDasharray: '5 6' }));
  label(s, T(m, m.project + ' · 可单独揭下导出透明 PNG', m.project + ' · PEELABLE TRANSPARENT PNGS'), 66, 1042, 17, 642, th.sheetText, th.f.mono, 'start', .04);
  barcode(s, 748, 1023, 22, String(m.commits).slice(-5), th.sheetText);
  return s;
}

function stickerFact(id: Edition['id'], m: Model, f: CollectorFacts) {
  switch (id) {
    case 'co-pilot': return f.top ? f.top.name + ' · ' + pct(f.top.pct) : f.proof;
    case 'persona': return f.persona.title;
    case 'peak-hour': return f.hour;
    case 'furnace': return fmt(f.tokens || m.linesAdded) + (f.tokens ? ' tokens' : T(m, ' 行', ' lines'));
    case 'survival': return f.days + T(m, ' 天 · 留存 ', ' days · retained ') + f.retained;
    case 'ensemble': return f.tools.map(a => a.name).join(' / ') || m.project;
    case 'seal': return m.project + ' · ' + fmt(m.commits) + T(m, ' 次提交', ' commits');
  }
}

/** Print each die on a transparent canvas. The sheet and download use the same artwork. */
export function individualStickers(m: Model, st: Style = capsule) {
  const f = collectibleFacts(m);
  return editions.map(d => {
    const s = new Scene(d.w + 32, d.h + 36);
    drawGroup(s, { transform: 'translate(' + s.w / 2 + ' ' + (d.h / 2 + 16) + ')' }, () => drawSticker(s, d, m, f, st));
    return { id: d.id, name: d[m.lang], w: s.w, h: s.h, svg: s.toString() };
  });
}
