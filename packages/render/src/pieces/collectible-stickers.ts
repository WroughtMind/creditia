import { compact, fmt, pct, type Model } from '../data.ts';
import { type Style, logo } from '../style.ts';
import { Scene, circle, el, g, line, measure, path, r, rect, wrap } from '../svg.ts';
import { drawGroup } from '../motion.ts';
import { materialProgress, motionProfile } from '../motion-profiles.ts';
import { T, type PieceOpts } from './common.ts';
import { collectibleFacts, type CollectorFacts } from './collectible-facts.ts';
import { barcode, bold, box, display, dots, gradient, imageOf, ink, label, lemon, mono, pink, star } from './collectible-design.ts';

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

function drawSticker(s: Scene, d: Edition, m: Model, f: CollectorFacts) {
  const face = silhouette(d);
  const shadow = s.url('kiss-shadow', id => el('filter', { id, x: '-16%', y: '-20%', width: '132%', height: '150%' },
    el('feGaussianBlur', { stdDeviation: 3 })));
  const skin = {
    'co-pilot': gradient(s, 'candy', ['#FFF7FC', '#FFD6EB', '#FFB5D8']),
    persona: '#F9F6FF', 'peak-hour': '#19132B', furnace: '#F7F4FF', survival: '#FF5518',
    ensemble: '#171520', seal: gradient(s, 'seal', ['#BFFAFF', '#B7A7FF', '#FFD1E9', '#FFE89C', '#87EBDD']),
  }[d.id];
  s.add(g({ transform: 'translate(0 5)', fill: '#34334F', stroke: '#34334F', strokeWidth: 15, opacity: .24, filter: shadow }, face),
    g({ stroke: '#CBD0DC', strokeWidth: 17, strokeLinejoin: 'round' }, face),
    g({ fill: skin, stroke: '#FFFFFF', strokeWidth: 14, strokeLinejoin: 'round' }, face),
    g({ fill: skin }, face));

  const center = (text: string, y: number, size: number, width: number, fill = ink, font = mono, track = 0) =>
    label(s, text, 0, y, size, width, fill, font, 'middle', track);
  switch (d.id) {
    case 'co-pilot': {
      const name = f.top?.name ?? T(m, '暂无记录', 'Unrecorded'), value = f.top ? pct(f.top.pct) : '—';
      const half = Math.min(107, measure(name, bold, 24) / 2);
      if (f.top) s.add(logo(f.top.tool, -half - 13, -63, 29, ink));
      label(s, name, f.top ? 9 : 0, -55, 24, 202, ink, bold, 'middle');
      center(value, 40, 78, 295, '#77123E', display(value));
      center(value, 35, 78, 295, pink, display(value));
      center(T(m, '主力工具', 'MAIN TOOL'), 76, 18, 246, ink, mono, .1);
      break;
    }
    case 'persona': {
      s.add(imageOf(f.persona.toy, -175, -58, 110));
      label(s, T(m, '写法画像', 'PERSONA'), -50, -56, 13, 213, '#645777', mono, 'start', .09);
      const title = f.persona.title, font = display(title), size = m.lang === 'zh' ? 28 : 28;
      const rows = m.lang === 'zh' && !title.includes(' ') && title.length >= 8
        ? [title.slice(0, Math.ceil(title.length / 2)), title.slice(Math.ceil(title.length / 2))]
        : wrap(title, font, size, 212);
      drawGroup(s, { transform: 'rotate(-2 51 5)' }, () => rows.forEach((row, i) => {
        const y = 12 + (i - (rows.length - 1) / 2) * 38, width = Math.min(210, measure(row, font, size));
        s.add(rect(-55, y - size + 1, width + 12, size + 7, { fill: lemon }));
        label(s, row, -50, y, size, 210, '#111111', font);
      }));
      break;
    }
    case 'peak-hour':
      s.add(circle(0, 0, 111, { stroke: '#726497', fill: 'none' }));
      for (let i = 0; i < 60; i++) s.add(line(0, -106, 0, i % 5 ? -102 : -96,
        { stroke: i % 5 ? '#706984' : '#D9D0E9', strokeWidth: i % 5 ? 1 : 3, transform: 'rotate(' + i * 6 + ')' }));
      s.add(star(-11, -76, 22, lemon));
      center(f.hour, 15, 53, 193, lemon, display(f.hour));
      center(T(m, '提交高峰', 'PEAK HOUR'), 54, 16, 162, '#F4F1FF', mono, .10);
      break;
    case 'furnace': {
      s.add(imageOf('token_furnace', -57.5, -101, 115));
      const amount = compact(f.tokens || m.linesAdded);
      center(amount, 58, 38, 201, '#3C1B58', display(amount));
      center(f.tokens ? T(m, '累计 Token', 'TOTAL TOKENS') : T(m, '新增代码行', 'LINES ADDED'), 87, 13, 195, '#4D365E');
      break;
    }
    case 'survival':
      center(T(m, '活跃天数', 'ACTIVE DAYS'), -71, 15, 181, ink, mono, .10);
      center(fmt(f.days), -6, 63, 185, ink, display(fmt(f.days)));
      center(T(m, '天', 'DAYS'), 22, 18, 159, ink, mono, .14);
      s.add(line(-94, 44, 94, 44, { stroke: ink, strokeDasharray: '4 5' }));
      center(T(m, '留存 ' + f.retained, f.retained + ' KEPT'), 82, 23, 178, ink, bold);
      break;
    case 'ensemble': {
      center(T(m, '参与工具', 'BUILT WITH'), -43, 18, 336, '#F6EBFF', mono, .12);
      const step = Math.min(58, 335 / Math.max(1, f.tools.length));
      f.tools.forEach((a, i) => {
        const x = (i - (f.tools.length - 1) / 2) * step;
        s.add(circle(x, 0, step * .37, { fill: '#F6F4FF' }), logo(a.tool, x, 0, step * .52, ink));
      });
      const sub = f.models.size ? T(m, f.ids.size + ' 个工具 · ' + f.models.size + ' 个模型', f.ids.size + ' TOOLS · ' + f.models.size + ' MODELS') : m.project;
      center(sub, 60, 15, 334, '#BDF5F4', mono, .06);
      break;
    }
    case 'seal':
      s.add(el('ellipse', { cx: 0, cy: 0, rx: 128, ry: 75, fill: 'none', stroke: '#56576E', strokeWidth: 1.2 }),
        star(-23, -65, 46));
      center(fmt(m.commits), 12, 30, 192, '#282740', display(fmt(m.commits)));
      center(T(m, '次提交已核对', 'COMMITS ON RECORD'), 36, 12, 186, '#282740', mono, .06);
      center(m.project, 58, 14, 166, '#32324A', bold);
  }
}

export function stickers(m: Model, st: Style, o: PieceOpts = {}) {
  const s = new Scene(960, 1100), f = collectibleFacts(m), dark = st.dark;
  s.bg = dark ? st.c.bg : '#FFFFFF';
  const plate = dark ? '#131622' : '#F1F2F6', type = dark ? '#F3F3FD' : ink;
  s.add(rect(0, 0, s.w, s.h, { fill: s.bg }),
    box(24, 24, 912, 1060, 32, dark ? '#35374B' : '#C9CAD6'), box(24, 20, 912, 1060, 32, plate),
    box(24, 20, 912, 1060, 32, dots(s, dark ? '#2F3348' : '#D2D4E1')),
    box(420, 44, 120, 24, 12, s.bg, dark ? '#56536B' : '#CACDDA'),
    star(66, 46, 24));
  label(s, T(m, '模切贴纸 · 7 枚', 'KISS-CUT STICKERS · 7 PCS'), 100, 63, 14, 300, type, mono, 'start', .05);
  label(s, 'CREDITIA', 889, 64, 19, 202, type, display('CREDITIA'), 'end');
  const profile = motionProfile(st.id);
  editions.forEach((d, i) => {
    const k = materialProgress(profile, o.t ?? 1, i, editions.length);
    if (k <= 0) return;
    const scale = k >= 1 ? 1 : .75 + .25 * k + .075 * Math.sin(k * Math.PI);
    const y = d.cy + 30 * (1 - k);
    drawGroup(s, { transform: 'translate(' + d.cx + ' ' + r(y) + ') rotate(' + d.rot + ') scale(' + r(scale) + ')', opacity: r(k) },
      () => drawSticker(s, d, m, f));
    const angle = Math.abs(d.rot) * Math.PI / 180;
    const w = (d.w * Math.cos(angle) + d.h * Math.sin(angle) + 14) * scale;
    const h = (d.h * Math.cos(angle) + d.w * Math.sin(angle) + 14) * scale;
    s.hit(d.cx - w / 2, y - h / 2, w, h, { k: d.id, t: d[m.lang], d: [stickerFact(d.id, m, f)] });
  });
  s.add(line(64, 992, 896, 992, { stroke: dark ? '#676D83' : '#83869A', strokeDasharray: '5 6' }));
  label(s, T(m, m.project + ' · 可单独揭下导出透明 PNG', m.project + ' · PEELABLE TRANSPARENT PNGS'), 66, 1042, 17, 642, type, mono, 'start', .04);
  barcode(s, 748, 1023, 22, String(m.commits).slice(-5), type);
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

function stickerDescription(d: Edition, m: Model, f: CollectorFacts): { altText: string; longDesc: string } {
  const isZh = m.lang === 'zh';
  const proj = m.project || (isZh ? '未命名项目' : 'Untitled project');
  const label = d[m.lang];
  const fact = stickerFact(d.id, m, f);
  const rawAlt = isZh ? `${proj} 贴纸「${label}」：${fact}。` : `${proj} ${label} sticker: ${fact}.`;
  const altText = rawAlt.length > 200 ? `${rawAlt.slice(0, 199)}…` : rawAlt;
  let detail = '';
  switch (d.id) {
    case 'co-pilot':
      detail = f.top
        ? (isZh ? `主力工具为 ${f.top.name}，占比 ${pct(f.top.pct)}，新增 ${fmt(f.top.lines)} 行代码。` : `Main tool is ${f.top.name} with ${pct(f.top.pct)} share and +${fmt(f.top.lines)} lines added.`)
        : (isZh ? `证据情况：${f.proof}。` : `Evidence status: ${f.proof}.`);
      break;
    case 'persona':
      detail = isZh ? `写法画像：${f.persona.title}。${f.persona.reason}` : `Builder persona: ${f.persona.title}. ${f.persona.reason}`;
      break;
    case 'peak-hour':
      detail = isZh ? `提交最活跃的时段为 ${f.hour}。` : `Peak commit hour is ${f.hour}.`;
      break;
    case 'furnace':
      detail = f.tokens
        ? (isZh ? `累计消耗 ${fmt(f.tokens)} 个 Token。` : `Total recorded usage: ${fmt(f.tokens)} tokens.`)
        : (isZh ? `累计新增 ${fmt(m.linesAdded)} 行代码。` : `Total lines added: ${fmt(m.linesAdded)} lines.`);
      break;
    case 'survival':
      detail = isZh ? `共有 ${fmt(f.days)} 个活跃天，代码留存率 ${f.retained}。` : `${fmt(f.days)} active days with ${f.retained} code retention.`;
      break;
    case 'ensemble':
      detail = isZh
        ? `参与工具：${f.tools.map(a => a.name).join('、') || proj}（共 ${f.ids.size} 个工具${f.models.size ? `、${f.models.size} 个模型` : ''}）。`
        : `Built with: ${f.tools.map(a => a.name).join(', ') || proj} (${f.ids.size} tools${f.models.size ? `, ${f.models.size} models` : ''}).`;
      break;
    case 'seal':
      detail = isZh ? `${proj} 共核对 ${fmt(m.commits)} 次提交，新增 ${fmt(m.linesAdded)} 行代码。` : `${proj} has ${fmt(m.commits)} commits on record and +${fmt(m.linesAdded)} lines added.`;
      break;
  }
  const longDesc = isZh ? `${proj} 模切贴纸「${label}」：${detail}` : `${proj} kiss-cut sticker ${label}: ${detail}`;
  return { altText, longDesc };
}

/** Print each die on a transparent canvas. The sheet and download use the same artwork. */
export function individualStickers(m: Model) {
  const f = collectibleFacts(m);
  return editions.map(d => {
    const s = new Scene(d.w + 32, d.h + 36);
    drawGroup(s, { transform: 'translate(' + s.w / 2 + ' ' + (d.h / 2 + 16) + ')' }, () => drawSticker(s, d, m, f));
    const { altText, longDesc } = stickerDescription(d, m, f);
    return { id: d.id, name: d[m.lang], w: s.w, h: s.h, svg: s.toString(), altText, longDesc };
  });
}
