import { esc, measure, wrap, clip } from '../svg.ts';
import { markPaths } from '../mark.ts';
import type { Lang, Replay } from './archive.ts';
import { entryName } from './archive.ts';
import { burn, dollarsText, headline, highlights, niceDate, number, personas, pick, shortNumber, span, time, type ToyArt, type Toy } from './story.ts';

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
export function posterSvg(r: Replay, lang: Lang, id: PosterId, art: ToyArt) {
  const t = pick(lang), h = headline(r, lang), p = r.name || t('未命名项目', 'Untitled project');
  const title = posterName(id, lang);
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
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" role="img" aria-label="${esc(p+' / '+title)}" width="540" height="720" viewBox="0 0 540 720">${defs}<rect width="540" height="720" fill="#fff"/><rect width="540" height="720" fill="url(#dots)" mask="url(#dot-mask)" opacity=".7"/><g transform="translate(30 31) scale(1.05)">${markPaths()}</g>${text('Creditia',64,52,19,800,'#141418','start')}${text(t('项目回顾', 'PROJECT REPLAY'),506,49,12,700,'#53525e','end')}${body}${text(clip(p,type,17,310),34,656,17,800,'#18171b','start')}${text(clip(byline,type,13,370),34,681,13,500,'#575561','start')}${text(String(posterIds.indexOf(id)+1).padStart(2,'0')+' / 03',506,680,12,700,'#54515d','end')}</svg>`;
}

const snapshotThemes: { bg0: string; bg1: string; dot: string; ink: string; muted: string; mark: string; markInk: string }[] = [
  { bg0: '#ffffff', bg1: '#f5f7ff', dot: '#d8d9e8', ink: '#151419', muted: '#575561', mark: '#f4ff00', markInk: '#151419' },
  { bg0: '#fbfaff', bg1: '#f1ecff', dot: '#d6cef0', ink: '#171522', muted: '#5b5670', mark: '#f4ff00', markInk: '#171522' },
  { bg0: '#f8fbff', bg1: '#ebf4ff', dot: '#c8daf2', ink: '#131926', muted: '#526078', mark: '#f4ff00', markInk: '#131926' },
  { bg0: '#fffaf0', bg1: '#ffebd0', dot: '#e5c596', ink: '#241911', muted: '#6e5640', mark: '#ffd95e', markInk: '#241911' },
  { bg0: '#f6fdf9', bg1: '#e8f7ee', dot: '#bfe0cd', ink: '#122119', muted: '#4c695a', mark: '#f4ff00', markInk: '#122119' },
  { bg0: '#0d1226', bg1: '#1c2247', dot: '#6e83c7', ink: '#f4f6ff', muted: '#b3bedf', mark: '#f6ff66', markInk: '#121528' },
  { bg0: '#fff8fc', bg1: '#f6ecfa', dot: '#e1cbe8', ink: '#1e1424', muted: '#645270', mark: '#f4ff00', markInk: '#1e1424' },
  { bg0: '#fdfdff', bg1: '#f2f4fb', dot: '#d6d7e6', ink: '#151419', muted: '#575561', mark: '#f4ff00', markInk: '#151419' },
];

export function sceneSnapshotSvg(r: Replay, lang: Lang, sceneIndex: number, art: ToyArt, traitIndex = 0) {
  const idx = Math.max(0, Math.min(7, Math.floor(sceneIndex)));
  const t = pick(lang), p = r.name || t('未命名项目', 'Untitled project');
  const th = snapshotThemes[idx];
  const labels = lang === 'zh'
    ? ['开场', '模型出场', '主力工具', 'Token 账单', '连续提交', '最晚收工', '写法画像', '高光贴纸']
    : ['Opening', 'Models', 'Main tool', 'Tokens', 'Streak', 'Late hours', 'Persona', 'Stickers'];
  const hi = (s: string, y: number, size: number, maxW: number) => wrap(s, type, size, maxW).slice(0, 3).map((line, i) => {
    const w = Math.min(maxW, measure(line, type, size)) + 14, baseline = y + i * (size + 6);
    return `<rect x="${270 - w / 2}" y="${baseline - size * .84}" width="${w}" height="${size * 1.04}" rx="3" fill="${th.mark}"/>${text(line, 270, baseline, size, 800, th.markInk)}`;
  }).join('');
  const defs = `<defs>${Object.entries(enamelColors).map(([k, v]) => gradient('ink-' + k, v)).join('')}<linearGradient id="snap-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${th.bg0}"/><stop offset="1" stop-color="${th.bg1}"/></linearGradient><pattern id="dots" width="14" height="14" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.15" fill="${th.dot}"/></pattern><radialGradient id="fade"><stop offset="0" stop-color="white"/><stop offset=".56" stop-color="white"/><stop offset="1"/></radialGradient><mask id="dot-mask"><rect width="540" height="720" fill="url(#fade)"/></mask></defs>`;
  let body = '';
  if (idx === 0) {
    const meta = [r.commits !== null ? t(`${number(r.commits)} 次提交`, `${number(r.commits)} commits`) : '', r.activeDays !== null ? t(`${number(r.activeDays)} 天有提交`, `${number(r.activeDays)} active days`) : ''].filter(Boolean).join('  /  ');
    body = text(t('翻翻看', 'See how'), 270, 178, 32, 800, th.ink)
      + `<g transform="rotate(-2 270 258)">${lettering(clip(p, black, 76, 440), 'ink-pink', 'pink', 270, 276, sized(p, 76, 430))}</g>`
      + text(t('是怎么写出来的', 'came together'), 270, 344, 32, 800, th.ink)
      + (meta ? hi(meta, 408, 22, 420) : '')
      + toy(art, 'pencils', 120, 466, 112, 112, -12) + toy(art, 'laptop', 302, 456, 126, 126, 10);
  } else if (idx === 1) {
    const names = r.roll.entries.slice(0, 4).map(e => entryName(e));
    body = text(t('按时间看，谁先后上过场', 'Models, in order of appearance'), 270, 152, 26, 800, th.ink)
      + `<g transform="rotate(-2 270 232)">${lettering(String(r.modelCount || r.roll.entries.length), 'ink-violet', 'violet', 270, 248, 86)}</g>`
      + text(t('个模型先后登场', 'models in the lineup'), 270, 302, 24, 700, th.muted)
      + (names.length ? hi(names.join(' · '), 372, 23, 430) : hi(t('还没有模型记录', 'No models recorded yet'), 372, 24, 420))
      + toy(art, 'visor', 200, 464, 140, 134, -6);
  } else if (idx === 2) {
    const lead = r.agents[0];
    if (!lead) {
      body = text(t('还没有工具归因记录', 'No tool breakdown yet'), 270, 240, 30, 800, th.ink) + toy(art, 'gamepad', 200, 340, 140, 134, -5);
    } else {
      const pct = lead.pct.toFixed(1) + '%';
      body = `<g transform="rotate(-2 270 198)">${lettering(lead.name, 'ink-orange', 'orange', 270, 214, sized(lead.name, 66, 430))}</g>`
        + text(t('写了全部新增代码的', 'wrote of all new lines'), 270, 272, 24, 700, th.muted)
        + `<g transform="rotate(2 270 356)">${lettering(pct, 'ink-pink', 'pink', 270, 374, sized(pct, 88, 410))}</g>`
        + hi(t(`共 ${number(lead.lines)} 行新增代码`, `${number(lead.lines)} added lines`), 436, 23, 420)
        + toy(art, 'gamepad', 205, 480, 130, 124, -6);
    }
  } else if (idx === 3) {
    const b = burn(r);
    if (b.dollars === null) {
      body = text(t('没有 Token 记录', 'No token total'), 270, 246, 32, 800, th.ink) + toy(art, 'laptop', 200, 340, 140, 134, -5);
    } else {
      const vol = shortNumber(b.estimatedTokens ? r.lines : r.tokens, lang);
      const usd = dollarsText(b.dollars);
      const roast = b.coffees ? t(`四舍五入够买 ${number(b.coffees)} 杯冰美式`, `Roughly ${number(b.coffees)} iced americanos`) : t('还不到一杯冰美式的钱', 'Less than one iced americano');
      body = text(t(b.estimatedTokens ? '按代码行数粗算' : '累计消耗', b.estimatedTokens ? 'Estimated from lines' : 'Total volume'), 270, 152, 24, 700, th.muted)
        + `<g transform="rotate(-2 270 218)">${lettering(vol, 'ink-orange', 'orange', 270, 236, sized(vol, 68, 420))}</g>`
        + text(t(b.estimatedTokens ? '行代码 · 折合约' : 'Token · 折合约', b.estimatedTokens ? 'lines · roughly' : 'tokens · roughly'), 270, 286, 22, 700, th.muted)
        + `<g transform="rotate(2 270 364)">${lettering(usd, 'ink-pink', 'pink', 270, 384, sized(usd, 92, 420))}</g>`
        + hi(roast, 444, 24, 430) + toy(art, 'laptop', 205, 486, 130, 122, -5);
    }
  } else if (idx === 4) {
    if (!r.streak.length) {
      body = text(t('没有按天记录', 'No daily timeline'), 270, 246, 32, 800, th.ink) + toy(art, 'trophy', 200, 340, 140, 134, -5);
    } else {
      const q = r.quiet;
      const sub = q ? t(`最静的一天 ${niceDate(q.date, lang, true)}：+${number(q.lines)} 行`, `Quietest day ${niceDate(q.date, lang, true)}: +${number(q.lines)} lines`) : `${r.streak[0].date} → ${r.streak.at(-1)!.date}`;
      body = text(t('最长连续', 'Longest streak'), 270, 174, 30, 800, th.ink)
        + `<g transform="rotate(-2 270 278)">${lettering(String(r.streak.length), 'ink-orange', 'orange', 270, 298, 108)}</g>`
        + text(t('天有提交', r.streak.length === 1 ? 'active day' : 'days in a row'), 270, 356, 30, 800, th.ink)
        + hi(sub, 420, 22, 430) + toy(art, 'trophy', 202, 476, 136, 130, -6);
    }
  } else if (idx === 5) {
    if (r.peak === null) {
      body = text(t('没有时段记录', 'No hourly breakdown'), 270, 246, 32, 800, th.ink) + toy(art, 'lamp', 200, 340, 140, 134, -5);
    } else {
      const h = r.peak, night = h < 6, late = h >= 21;
      const caption = t(night ? '外头都睡了，你还在催 AI 改代码。' : late ? '白天聊完，晚上才开始真写。' : '作息很稳，到点就交活。', night ? 'Everyone else was asleep; you were still prompting.' : late ? 'Quiet nights got the most code done.' : 'Steady daytime hours.');
      body = text(t(night ? '凌晨最密时段' : late ? '夜里最密时段' : '白天最密时段', night ? 'Midnight peak' : late ? 'Late-night peak' : 'Busiest hour'), 270, 166, 26, 700, th.muted)
        + `<g transform="rotate(-2 270 264)">${lettering(time(h * 60), 'ink-violet', 'violet', 270, 282, 94)}</g>`
        + text(t(`一共交了 ${number(r.hours[h])} 次提交`, `${number(r.hours[h])} commits in this hour`), 270, 342, 26, 800, th.ink)
        + hi(caption, 404, 24, 430) + toy(art, 'lamp', 205, 478, 130, 126, -6);
    }
  } else if (idx === 6) {
    const traits = personas(r, lang), h = traits[traitIndex] ?? headline(r, lang);
    body = text(t('这个项目的写法画像', 'Your builder persona'), 270, 162, 28, 800, th.muted)
      + hi(h.title, 242, 40, 436)
      + toy(art, h.toy, 192, 316, 156, 152, -7)
      + wrap(h.reason, type, 18, 420).slice(0, 3).map((line, i) => text(line, 270, 514 + i * 26, 18, 600, th.muted)).join('');
  } else {
    body = text(t('关键数字', 'Key numbers,'), 270, 134, 28, 800, th.ink) + hi(t('一页贴齐', 'on stickers'), 184, 38, 405);
    const metrics = highlights(r, lang);
    for (let i = 0; i < 6; i++) {
      const b = metrics[i], x = 135 + (i % 2) * 270, y = 286 + Math.floor(i / 2) * 116;
      body += `<rect x="${x - 112}" y="${y - 44}" width="224" height="88" rx="18" fill="#fff" stroke="#e6e4ee"/>${text(b.label, x, y - 16, 13, 700, '#575561')}${lettering(b.value, 'ink-' + b.color, b.color, x, y + 18, sized(b.value, 30, 190))}${text(b.unit, x, y + 36, 11, 600, '#676670')}`;
    }
  }
  const byline = [r.directors.join(', '), span(r)].filter(Boolean).join('  ·  ');
  const markFill = idx === 5 ? '#f4f6ff' : '#141418';
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" role="img" aria-label="${esc(p + ' / ' + labels[idx])}" width="540" height="720" viewBox="0 0 540 720">${defs}<rect width="540" height="720" fill="url(#snap-bg)"/><rect width="540" height="720" fill="url(#dots)" mask="url(#dot-mask)" opacity="${idx === 5 ? '.34' : '.7'}"/><g transform="translate(30 31) scale(1.05)" fill="${markFill}">${markPaths()}</g>${text('Creditia', 64, 52, 19, 800, th.ink, 'start')}${text(labels[idx], 506, 49, 13, 700, th.muted, 'end')}${body}${text(clip(p, type, 17, 310), 34, 656, 17, 800, th.ink, 'start')}${text(clip(byline, type, 13, 370), 34, 681, 13, 500, th.muted, 'start')}${text(String(idx + 1).padStart(2, '0') + ' / 08', 506, 680, 12, 700, th.muted, 'end')}</svg>`;
}
