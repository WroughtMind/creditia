import { esc, measure, wrap, clip } from '../svg.ts';
import { markPaths } from '../mark.ts';
import type { Lang, Replay } from './archive.ts';
import { headline, highlights, number, pick, span, type ToyArt, type Toy } from './story.ts';

export const posterIds = ['persona', 'highlights', 'quote'] as const;
export type PosterId = typeof posterIds[number];
export const posterName = (id: PosterId, lang: Lang) => ({ persona: pick(lang)('写法画像卡', 'Builder persona'), highlights: pick(lang)('高光贴纸卡', 'Highlight stickers'), quote: pick(lang)('代表提交卡', 'Biggest change') })[id];
const type = { family: 'Inter, PingFang SC, Noto Sans SC, sans-serif', weight: 700 };
const black = { family: 'Archivo Black, Arial Black, PingFang SC, Noto Sans SC, sans-serif', weight: 400 };
export const enamelColors: Record<string, [string, string, string]> = {
  pink: ['#ffb6df', '#ff2a85', '#6b0938'], orange: ['#ffd58c', '#ff5518', '#842c13'],
  violet: ['#e1caff', '#9957ff', '#432079'], blue: ['#b6edff', '#347aff', '#173c86'],
  green: ['#adffe0', '#15bf8b', '#0c554c'],
};
function gradient(id: string, [shine, face, shade]: string[]) {
  return `<linearGradient id="${id}" x2="0" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="${shine}"/><stop offset=".22" stop-color="${face}"/><stop offset=".46" stop-color="${shine}"/><stop offset=".49" stop-color="${face}"/><stop offset=".84" stop-color="${face}"/><stop offset="1" stop-color="${shade}"/></linearGradient>`;
}
// Draw the side wall, bevel and enamel face separately so the silhouette survives flattening to PNG.
function lettering(word: string, id: string, color: string, x: number, y: number, size: number) {
  const [, , shade] = enamelColors[color], depth = size * .052;
  const run = (dy: number, dx: number, fill: string, stroke: string, width: number) =>
    `<text x="${x + dx}" y="${y + dy}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round">${esc(word)}</text>`;
  return `<g font-family="${black.family}" font-weight="400" font-size="${size}" letter-spacing="${-size * .055}" text-anchor="middle">${run(depth, depth * .45, shade, '#290e23', size * .10)}${run(depth * .62, depth * .28, shade, shade, size * .087)}${run(0, 0, shade, shade, size * .062)}${run(-size * .014, 0, '#fff4fa', '#fff1fa', size * .020)}${run(0, 0, 'url(#' + id + ')', 'none', 0)}</g>`;
}
export function candyWord(word: string, color: string, id: string) {
  const width = Math.ceil(measure(word, black, 100, -.055) + 20);
  return `<svg class="enamel" role="img" aria-label="${esc(word)}" viewBox="0 0 ${width} 118" width="${width / 100}em" height="1.18em"><defs>${gradient(id, enamelColors[color])}</defs>${lettering(word, id, color, width / 2 - 2, 87, 100)}</svg>`;
}
function text(s: string, x: number, y: number, size: number, weight = 700, color = '#151419', anchor = 'middle') {
  return `<text x="${x}" y="${y}" font-family="${type.family}" font-weight="${weight}" font-size="${size}" fill="${color}" text-anchor="${anchor}">${esc(s)}</text>`;
}
function toy(art: ToyArt, id: Toy, x: number, y: number, w: number, h: number, angle = 0) {
  return `<image x="${x}" y="${y}" width="${w}" height="${h}" transform="rotate(${angle} ${x+w/2} ${y+h/2})" xlink:href="${art[id]}"/>`;
}
function highlighted(s: string, y: number, size: number, maxW: number) {
  const lines = wrap(s, type, size, maxW);
  return lines.map((line, i) => {
    const w = Math.min(maxW, measure(line, type, size)) + 12, baseline = y + i * (size + 5);
    return `<rect x="${270 - w / 2}" y="${baseline - size * .84}" width="${w}" height="${size * 1.02}" fill="#f4ff00"/>${text(line, 270, baseline, size, 800)}`;
  }).join('');
}
function sized(s: string, max: number, width: number) { return Math.min(max, max * width / Math.max(1, measure(s, black, max, -.055))); }
function fitType(s: string, max: number, width: number) { return Math.min(max, max * width / Math.max(1, measure(s, type, max))); }
let posterSeq = 0;

export function posterSummary(r: Replay, lang: Lang, id: PosterId): { altText: string; longDesc: string } {
  const t = pick(lang), h = headline(r, lang), p = r.name || t('未命名项目', 'Untitled project');
  const title = posterName(id, lang);
  const byline = [r.directors.join(', '), span(r)].filter(Boolean).join(' · ');
  const cap = (s: string) => (s.length > 200 ? `${s.slice(0, 199)}…` : s);

  if (id === 'persona') {
    const altText = cap(lang === 'zh' ? `${p} ${title}：${h.title}。` : `${p} ${title}: ${h.title}.`);
    const parts = [
      lang === 'zh' ? `${p}「${title}」：${h.title}。` : `${p} ${title}: ${h.title}.`,
      h.reason,
      byline ? (lang === 'zh' ? `署名与时间范围：${byline}。` : `Byline and span: ${byline}.`) : '',
    ].filter(Boolean);
    return { altText, longDesc: parts.join(' ') };
  }

  if (id === 'highlights') {
    const metrics = highlights(r, lang);
    const brief = metrics.slice(0, 3).map((b) => `${b.label} ${b.value}`).join(lang === 'zh' ? '、' : ', ');
    const altText = cap(lang === 'zh' ? `${p} ${title}：${brief} 等 8 项指标。` : `${p} ${title}: ${brief}, and 5 more metrics.`);
    const allMetrics = metrics.map((b) =>
      lang === 'zh' ? `${b.label}：${b.value}（${b.unit}，${b.detail}）` : `${b.label}: ${b.value} (${b.unit}; ${b.detail})`,
    ).join(lang === 'zh' ? '；' : '; ');
    const longDesc = lang === 'zh'
      ? `${p}「${title}」8 项关键指标：${allMetrics}。${byline ? ` ${byline}。` : ''}`
      : `${p} ${title} — 8 highlight metrics: ${allMetrics}.${byline ? ` ${byline}.` : ''}`;
    return { altText, longDesc };
  }

  const quote = r.work?.title || t('从第一次提交开始记录', 'Recorded from the first commit');
  const added = r.work ? r.work.lines : r.lines;
  const addedLabel = t(r.work ? '行代码一次合入' : '行新增代码', r.work ? 'lines in one change' : 'lines added');
  const altText = cap(lang === 'zh'
    ? `${p} ${title}：${quote}${added !== null ? `（+${number(added)} 行）` : ''}。`
    : `${p} ${title}: ${quote}${added !== null ? ` (+${number(added)} lines)` : ''}.`);
  const longDesc = lang === 'zh'
    ? `${p}「${title}」：单次最大改动「${quote}」${added !== null ? `，共 ${number(added)} ${addedLabel}` : ''}。${byline ? ` ${byline}。` : ''}`
    : `${p} ${title}: Biggest single change "${quote}"${added !== null ? `, ${number(added)} ${addedLabel}` : ''}.${byline ? ` ${byline}.` : ''}`;
  return { altText, longDesc };
}

export function posterSvg(r: Replay, lang: Lang, id: PosterId, art: ToyArt) {
  const t = pick(lang), h = headline(r, lang), p = r.name || t('未命名项目', 'Untitled project');
  const { altText, longDesc } = posterSummary(r, lang, id);
  const uid = `${id}-${++posterSeq}`;
  const titleId = `creditia-poster-title-${uid}`;
  const descId = `creditia-poster-desc-${uid}`;
  const defs = `<defs>${Object.entries(enamelColors).map(([k,v]) => gradient('ink-'+k, v)).join('')}<pattern id="dots" width="14" height="14" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.1" fill="#d4d4e1"/></pattern><radialGradient id="fade"><stop offset="0" stop-color="white"/><stop offset=".56" stop-color="white"/><stop offset="1"/></radialGradient><mask id="dot-mask"><rect width="540" height="720" fill="url(#fade)"/></mask></defs>`;
  let body = '';
  if (id === 'persona') {
    body = text(t('这个项目的', 'Your'), 270, 153, 30, 800)
      + `<g transform="rotate(-2 270 217)">${lettering('Builder', 'ink-pink', 'pink', 270, 245, 89)}</g>`
      + text(t('写法画像', 'persona'), 270, 303, 36, 800)
      + highlighted(h.title, 374, 39, 436) + toy(art, h.toy, 196, 453, 148, 149, -7);
  } else if (id === 'highlights') {
    body = text(t('关键数字', 'Project numbers,'), 270, 129, 28, 800) + highlighted(t('一页贴齐', 'all on one sheet'), 179, 41, 405);
    const metrics = highlights(r, lang);
    for (let i = 0; i < 9; i++) {
      const x = 125 + (i % 3) * 145, y = 271 + Math.floor(i / 3) * 128;
      if (i === 4) { body += toy(art, h.toy, x-51, y-54, 102, 108, -8); continue; }
      const b = metrics[i < 4 ? i : i-1], v = b.value;
      const parts = v.includes(' ') && v.length >= 10 ? (() => { const sp = v.indexOf(' '); return [v.slice(0, sp), v.slice(sp + 1)]; })() : null;
      const centerArt = parts
        ? (() => { const sz = Math.min(sized(parts[0], 24, 106), sized(parts[1], 24, 106)); return lettering(parts[0], 'ink-'+b.color, b.color, x, y - 1, sz) + lettering(parts[1], 'ink-'+b.color, b.color, x, y + sz * 0.98, sz); })()
        : lettering(v,'ink-'+b.color,b.color,x,y + (b.note ? 7 : 10),sized(v,33,109));
      const footer = b.note
        ? text(b.unit, x, y + 33, fitType(b.unit, 11.5, 98), 700) + text(b.note, x, y + 47, fitType(b.note, 9.5, 78), 600, '#575561')
        : text(b.unit, x, y + 37, fitType(b.unit, 12, 96), 600);
      body += `<g transform="rotate(${[-7,3,-4,4,0,-3,-5,6,-4][i]} ${x} ${y})"><circle cx="${x+1}" cy="${y+3}" r="64" fill="#e4e2e9"/><circle cx="${x}" cy="${y}" r="64" fill="#fff" stroke="#f0eef2"/>${text(b.label,x,y-27,13)}${centerArt}${footer}</g>`;
    }
  } else {
    const quote = r.work?.title || t('从第一次提交开始记录', 'Recorded from the first commit');
    body = toy(art,'pencils', 210,103,120,126,8) + text(t('单次最大改动', 'Biggest single change'),270,269,22);
    const lines = wrap(quote,type,34,411).slice(0,4);
    if (wrap(quote,type,34,411).length > lines.length) lines[3] = clip(lines[3]+'…',type,34,400);
    body += lines.map((s,i)=>text(clip(s,type,34,420),270,327+i*43,34,800)).join('');
    const added = r.work ? r.work.lines : r.lines;
    if (added !== null) {
      const s = number(added);
      body += `<g transform="rotate(-2 270 538)">${lettering(s, 'ink-blue','blue',270,554,sized(s,77,415))}</g>` + highlighted(t(r.work ? '行代码一次合入' : '行新增代码', r.work ? 'lines in one change' : 'lines added'),603,25,410);
    }
  }
  const byline = [r.directors.join(', '), span(r)].filter(Boolean).join('  ·  ');
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" role="img" aria-label="${esc(altText)}" aria-labelledby="${titleId}" aria-describedby="${descId}" width="540" height="720" viewBox="0 0 540 720"><title id="${titleId}">${esc(altText)}</title><desc id="${descId}">${esc(longDesc)}</desc>${defs}<rect width="540" height="720" fill="#fff"/><rect width="540" height="720" fill="url(#dots)" mask="url(#dot-mask)" opacity=".7"/><g transform="translate(30 31) scale(1.05)">${markPaths()}</g>${text('Creditia',64,52,19,800,'#141418','start')}${text(t('项目回顾', 'PROJECT REPLAY'),506,49,12,700,'#53525e','end')}${body}${text(clip(p,type,17,310),34,656,17,800,'#18171b','start')}${text(clip(byline,type,13,370),34,681,13,500,'#575561','start')}${text(String(posterIds.indexOf(id)+1).padStart(2,'0')+' / 03',506,680,12,700,'#54515d','end')}</svg>`;
}
