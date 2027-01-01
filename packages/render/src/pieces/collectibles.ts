import { fmt, pct, type Model } from '../data.ts';
import { Scene, circle, el, fitSize, line, measure, path, rect, wrap } from '../svg.ts';
import { logo, type Style } from '../style.ts';
import { drawGroup, move } from '../motion.ts';
import { materialProgress, motionProfile } from '../motion-profiles.ts';
import { T, type PieceOpts } from './common.ts';
import { collectibleFacts } from './collectible-facts.ts';
import { barcode, body, bold, box, display, dots, foil, gradient, imageOf, ink, label, lemon, mono, pink, star } from './collectible-design.ts';

export { resolvePersona } from './collectible-facts.ts';
export { stickers, individualStickers } from './collectible-stickers.ts';

export function persona(m: Model, st: Style, o: PieceOpts = {}) {
  const s = new Scene(760, 960), f = collectibleFacts(m);
  const plate = st.dark ? st.c.paper : '#FFFFFF', text = st.dark ? st.c.ink : ink, soft = st.dark ? st.c.soft : '#575763';
  s.bg = st.dark ? st.c.bg : '#FAFAFA';
  s.add(rect(0, 0, s.w, s.h, { fill: s.bg }), rect(0, 0, s.w, s.h, { fill: dots(s, st.dark ? '#414156' : '#E4E4EE') }));
  const k = materialProgress(motionProfile(st.id), o.t ?? 1);
  move(s, k, 0, 62, () => {
    s.add(box(34, 34, 704, 904, 28, text), box(28, 28, 704, 904, 28, plate, text, 2.5));
    const header = T(m, '写法画像 · ' + m.project, 'BUILDER PERSONA · ' + m.project);
    const width = Math.min(600, measure(header, mono, 16, .035) + 64);
    s.add(box(380 - width / 2, 57, width, 40, 20, plate, text, 1.5), star(393 - width / 2, 66, 23));
    label(s, header, 380 + 13, 83, 16, width - 60, text, mono, 'middle', .035);
    const aura = s.url('aura', id => el('radialGradient', { id }, el('stop', { offset: 0, stopColor: pink }),
      el('stop', { offset: .72, stopColor: '#B05AFF', stopOpacity: .7 }), el('stop', { offset: 1, stopColor: '#B05AFF', stopOpacity: 0 })));
    s.add(circle(380, 256, 128, { fill: aura, opacity: .14 }), imageOf(f.persona.toy, 250, 126, 260));
    label(s, T(m, '按提交与会话记录生成', 'FROM COMMITS & SESSIONS'), 380, 432, 22, 600, soft, bold, 'middle', .025);
    const name = f.persona.title, font = display(name), size = 46, rows = wrap(name, font, size, 574);
    drawGroup(s, { transform: 'rotate(-1.5 380 533)' }, () => rows.forEach((row, i) => {
      const y = rows.length === 1 ? 546 : 518 + i * 59;
      const w = Math.min(574, measure(row, font, size)) + 24;
      s.add(rect(380 - w / 2, y - 43, w, 56, { fill: lemon }));
      label(s, row, 380, y, size, 574, '#111111', font, 'middle');
    }));
    label(s, f.proof, 380, 626, 20, 616, text, body, 'middle');
    const capsules = [
      { title: T(m, '主力工具', 'MAIN TOOL'), value: f.top ? pct(f.top.pct) : '—', desc: f.top?.name || T(m, '暂无记录', 'Unrecorded'), fill: '#FFD3E6' },
      { title: T(m, '新增代码', 'LINES ADDED'), value: fmt(m.linesAdded), desc: T(m, '行 / ' + fmt(m.commits) + ' 次提交', 'lines / ' + fmt(m.commits) + ' commits'), fill: '#E3DDFF' },
      { title: T(m, f.peak === null ? '活跃天数' : '高峰时段', f.peak === null ? 'ACTIVE DAYS' : 'PEAK HOUR'), value: f.peak === null ? fmt(f.days) : f.hour, desc: f.peak === null ? T(m, '天有提交', 'active days') : T(m, '提交最多', 'most commits'), fill: '#D4F7EC' },
    ];
    capsules.forEach((c, i) => {
      const x = 64 + i * 212;
      s.add(box(x + 3, 680, 200, 124, 18, text), box(x, 676, 200, 124, 18, c.fill, ink, 1.6));
      label(s, c.title, x + 100, 704, 14, 177, '#464050', mono, 'middle', .045);
      label(s, c.value, x + 100, 752, 37, 178, ink, display(c.value), 'middle');
      const mark = !i && f.top;
      if (mark) s.add(logo(mark.tool, x + 95 - Math.min(145, measure(c.desc, bold, 16)) / 2, 775, 17, ink));
      label(s, c.desc, x + (mark ? 108 : 100), 781, 16, mark ? 145 : 178, ink, bold, 'middle');
    });
    s.add(line(64, 832, 696, 832, { stroke: soft, strokeDasharray: '5 6' }));
    const leftTitle = f.director ? T(m, '作者', 'AUTHOR') : T(m, '代码留存', 'RETAINED');
    const leftValue = f.director || (f.retained === '—' ? T(m, fmt(f.days) + ' 天', fmt(f.days) + ' days') : f.retained);
    label(s, leftTitle, 64, 862, 13, 270, soft, mono, 'start', .1);
    label(s, leftValue, 64, 894, 23, 291, text);
    label(s, T(m, '起止日期', 'DATE SPAN'), 696, 862, 13, 300, soft, mono, 'end', .1);
    label(s, f.dates, 696, 893, 17, 310, text, mono, 'end');
    s.hit(64, 676, 200, 124, { t: capsules[0].title, d: [f.proof] });
    s.hit(64, 844, 294, 60, { t: leftTitle, d: [leftValue] });
  });
  return s;
}

export function tcg(m: Model, st: Style, o: PieceOpts = {}) {
  const s = new Scene(740, 1040), f = collectibleFacts(m), silver = '#C9D1E4';
  const metal = foil(s), dark = '#0D111E', gold = '#FACC15';
  s.bg = st.dark ? st.c.bg : '#F2F2F7';
  s.add(rect(0, 0, s.w, s.h, { fill: s.bg }));
  move(s, materialProgress(motionProfile(st.id), o.t ?? 1), 0, 74, () => {
    s.add(box(16, 16, 708, 1008, 36, metal), box(23, 23, 694, 994, 30, 'none', '#FFFFFF', 1.25),
      box(36, 36, 668, 968, 24, dark),
      box(36, 36, 668, 968, 24, gradient(s, 'sheen', ['#131827', '#0D111E', '#1B1D34', '#0D111E', '#171D2A'])),
      box(60, 64, 116, 30, 15, silver));
    label(s, T(m, '纪念卡 · SSR', 'STAGE · SSR'), 118, 84, 14, 98, ink, mono, 'middle');
    const hp = fmt(m.linesAdded), hpWidth = Math.min(106, measure(hp, bold, 27));
    label(s, hp, 640, 88, 27, 106, gold, bold, 'end');
    label(s, T(m, '行', 'LINES'), 632 - hpWidth, 86, 12, 44, silver, mono, 'end');
    label(s, m.project, 190, 88, 32, Math.min(310, 628 - hpWidth - 53 - 190), '#FFFFFF', bold);
    s.add(circle(666, 78, 18, { fill: '#E4F6FF', stroke: '#8FD3FF', strokeWidth: 2 }));
    if (f.top) s.add(logo(f.top.tool, 666, 78, 24, ink));
    s.add(box(57, 119, 626, 366, 17, '#C084FC'), box(60, 122, 620, 360, 14, gold));
    const artWindow = s.url('art-window', id => el('clipPath', { id }, rect(63, 125, 614, 354, { rx: 11 })));
    drawGroup(s, { clipPath: artWindow }, () => {
      const halo = s.url('toy-shadow', id => el('radialGradient', { id },
        el('stop', { offset: .42, stopColor: '#100B26', stopOpacity: .78 }),
        el('stop', { offset: 1, stopColor: '#100B26', stopOpacity: 0 })));
      s.add(imageOf('holo_core_art', 63, 125, 614, 354, true), circle(370, 303, 136, { fill: halo }), imageOf(f.persona.toy, 275, 207, 190));
      const models = f.modelNames.length ? f.modelNames : f.tools.map(a => a.name);
      [models[0], models[1]].forEach((name, i) => {
        if (!name) return;
        const w = Math.min(252, measure(name, mono, 14) + 32), x = i ? 661 - w : 79;
        s.add(rect(x, 139, w, 29, { rx: 14.5, fill: '#101427', fillOpacity: .84, stroke: '#CED6F5', strokeWidth: .8 }));
        label(s, name, x + w / 2, 159, 14, w - 20, '#FFFFFF', mono, 'middle');
      });
    });
    s.add(box(80, 494, 580, 28, 6, '#1A2138'));
    label(s, T(m, '提交 ' + fmt(m.commits) + '  ·  历时 ' + f.span + ' 天  ·  留存 ' + f.retained, 'COMMITS ' + fmt(m.commits) + '  ·  SPAN ' + f.span + 'D  ·  KEPT ' + f.retained), 370, 513, 13, 555, '#DFE6FC', mono, 'middle', .04);
    const attack = (x: number, y: number, colors: string[], name: string, damage: string, desc: string, accent: string) => {
      colors.forEach((c, i) => s.add(circle(82 + 32 * i, y - 8, 13, { fill: c, stroke: '#FFFFFF', strokeWidth: 1.2 }),
        star(75 + 32 * i, y - 15, 14, '#182038')));
      const damageW = Math.min(147, measure(damage, display(damage), 34));
      label(s, name, x, y, 26, 672 - damageW - 18 - x, '#FFFFFF', bold);
      label(s, damage, 672, y + 2, 34, 147, accent, display(damage), 'end');
      const width = 672 - x;
      wrap(desc, body, 16, width - 8).forEach((row, i) => label(s, row, x, y + 36 + i * 23, 16, width, '#CBD5F3', body));
    };
    const opening = f.top ? T(m, '主力工具 · ', 'Lead Tool · ') + f.top.name : T(m, '提交记录', 'Commit Record');
    const leadDesc = f.top ? T(m, f.top.name + ' 参与 ' + fmt(f.top.sessions) + ' 次会话，写了 ' + fmt(f.top.lines) + ' 行新增代码。',
      fmt(f.top.lines) + ' lines from ' + f.top.name + ' across ' + fmt(f.top.sessions) + ' recorded sessions.')
      : T(m, '一共记录 ' + fmt(m.commits) + ' 次提交。', fmt(m.commits) + ' commits on record.');
    attack(142, 586, ['#68DEFF', '#BAABFF'], opening, f.top ? pct(f.top.pct) : '—', leadDesc, '#38BDF8');
    s.add(rect(64, 690, 612, 1.5, { fill: metal }));
    const multi = f.models.size > 1 || f.ids.size > 1;
    const second = multi ? T(m, '多模型轮班', 'Model Lineup') : T(m, '集中开发', 'Focused Run');
    const secondDesc = multi ? T(m, '一共用了 ' + f.ids.size + ' 个工具、' + f.models.size + ' 个模型。', f.models.size + ' models across ' + f.ids.size + ' tools in this repo.')
      : T(m, '活跃 ' + f.days + ' 天，累计跑了 ' + fmt(f.tokens) + ' 个 Token。', fmt(f.tokens) + ' tokens across ' + f.days + ' active days.');
    attack(174, 748, ['#F8A8D3', '#FFD66F', '#79E8C5'], second, multi ? '×' + (f.models.size || f.ids.size) : f.hour, secondDesc, '#F472B6');
    s.add(box(60, 862, 620, 64, 12, '#151B2E', '#343C57'));
    const third: [string, string] = f.director ? [T(m, '作者', 'AUTHOR'), f.director] : [T(m, '活跃天数', 'ACTIVE DAYS'), T(m, fmt(f.days) + ' 天', fmt(f.days) + 'd')];
    [[T(m, '高峰时段', 'PEAK HOUR'), f.hour], [T(m, '会话', 'SESSIONS'), fmt(f.sessions)], third].forEach(([name, val], i) => {
      const x = 82 + i * 202;
      if (i) s.add(line(x - 16, 877, x - 16, 911, { stroke: '#434B68' }));
      label(s, name, x, 886, 12, 167, '#ADB8D5', mono, 'start', .04);
      label(s, val, x, 912, 19, 168, '#FFFFFF', bold);
    });
    s.add(path('M70 952Q71 957 76 958Q71 959 70 964Q69 959 64 958Q69 957 70 952Z', { fill: silver }));
    label(s, 'CREDITIA', 81, 963, 12, 185, silver, mono);
    label(s, T(m, 'SSR · 纪念闪卡', 'SSR · COLLECTOR FOIL'), 370, 963, 14, 180, gold, mono, 'middle');
    label(s, f.dates, 676, 963, 12, 195, silver, mono, 'end');
    s.hit(64, 555, 612, 112, { t: opening, d: [leadDesc] });
    s.hit(64, 713, 612, 119, { t: second, d: [secondDesc] });
  });
  return s;
}

export function vinyl(m: Model, st: Style, o: PieceOpts = {}) {
  const s = new Scene(1080, 740), f = collectibleFacts(m), jacket = '#12131A';
  s.bg = st.dark ? st.c.bg : '#EDE9EA';
  s.add(rect(0, 0, s.w, s.h, { fill: gradient(s, 'studio', st.dark ? [st.c.bg, '#272631', st.c.bg] : ['#F9F6F7', '#E7E2E5', '#D9D3D9']) }));
  const k = materialProgress(motionProfile(st.id), o.t ?? 1);
  drawGroup(s, { transform: 'translate(' + Math.round(-334 * (1 - k)) + ' 0)' }, () => {
    s.add(imageOf('vinyl_disc', 424, 74, 592));
    for (let i = 0; i < 35; i++) s.add(circle(720, 370, 110 + 5.15 * i, { fill: 'none', stroke: i % 3 ? '#651638' : '#FFF8F2', strokeOpacity: i % 3 ? .24 : .22, strokeWidth: .85 }));
    s.add(circle(720, 370, 96, { fill: '#FFFDF7', stroke: pink, strokeWidth: 4 }), star(704, 286, 32));
    label(s, m.project, 720, 343, 21, 99, ink, display(m.project), 'middle');
    s.add(circle(720, 370, 11, { fill: s.bg, stroke: '#A496A3', strokeWidth: 2 }));
    label(s, '33⅓ RPM', 720, 413, 14, 98, ink, mono, 'middle');
    label(s, T(m, fmt(m.commits) + ' 次提交', fmt(m.commits) + ' COMMITS'), 720, 435, 12, 92, ink, mono, 'middle');
  });
  const shadow = s.url('sleeve-shadow', id => el('filter', { id, x: '-10%', y: '-12%', width: '130%', height: '130%' },
    el('feGaussianBlur', { stdDeviation: 14 })));
  s.add(rect(66, 70, 616, 616, { rx: 8, fill: '#000000', opacity: .38, filter: shadow }),
    box(52, 62, 616, 616, 8, jacket, '#363744'), rect(76, 62, 68, 616, { fill: pink }),
    star(87, 82, 45, jacket), line(83, 142, 137, 142, { stroke: jacket }));
  if (m.lang === 'zh') {
    ['限', '量', '压', '片'].forEach((ch, i) => label(s, ch, 110, 290 + i * 78, 34, 52, jacket, display(ch), 'middle'));
  } else {
    drawGroup(s, { transform: 'translate(95 642) rotate(-90)' }, () => label(s, 'LIMITED PRESSING', 0, 22, 33, 466, jacket, display('LIMITED PRESSING'), 'start', .035));
  }
  label(s, T(m, 'CREDITIA 唱片 · 项目档案', 'CREDITIA RECORDS · ARCHIVE LP'), 172, 118, 15, 405, '#DBDAE7', mono, 'start', .04);
  s.add(circle(604, 110, 8, { fill: 'none', stroke: '#EFF0F8', strokeWidth: 1.5 }), circle(617, 110, 8, { fill: 'none', stroke: '#EFF0F8', strokeWidth: 1.5 }));
  label(s, m.project, 169, 192, 54, 459, '#FFFFFF', display(m.project));
  const sleeveSub = f.director || T(m, fmt(m.commits) + ' 次提交 · 活跃 ' + fmt(f.days) + ' 天', fmt(m.commits) + ' COMMITS · ' + fmt(f.days) + ' ACTIVE DAYS');
  label(s, sleeveSub, 172, 238, 18, 455, lemon, bold);
  s.add(line(172, 266, 636, 266, { stroke: '#747581' }));
  const side = (letter: string, title: string, y: number) => {
    s.add(box(172, y - 19, 63, 25, 12.5, lemon));
    label(s, T(m, letter + ' 面', 'SIDE ' + letter), 203.5, y, 14, 53, ink, mono, 'middle');
    label(s, title, 246, y, 17, 382, '#FFFFFF', bold, 'start', .03);
  };
  const track = (index: string, name: string, val: string, y: number, tool?: string) => {
    label(s, index, 172, y, 13, 29, '#B7B7C6', mono);
    if (tool) s.add(logo(tool, 213, y - 6, 18, '#F3F1FC'));
    const x = tool ? 231 : 204, right = 635;
    const valueW = Math.min(index === 'B4' ? 218 : 98, measure(val, mono, 14));
    const slot = right - x - valueW - 26;
    const size = fitSize(name, mono, 14, slot, 0, 0);
    const used = label(s, name, x, y, size, slot, '#EBEAF2', mono);
    if (x + used + 10 < right - valueW - 7) s.add(line(x + used + 7, y - 3, right - valueW - 6, y - 3, { stroke: '#7B7C91', strokeWidth: 1.4, strokeDasharray: '1.5 4' }));
    label(s, val, right, y, 14, Math.max(1, valueW), '#FFFFFF', mono, 'end');
  };
  side('A', T(m, '工具与模型', 'TOOLS & MODELS'), 301);
  f.tools.slice(0, 4).forEach((a, i) => {
    const model = a.models[0]?.name;
    track('A' + (i + 1), a.name + (model ? ' (' + model + ')' : ''), pct(a.pct), 337 + i * 34, a.tool);
  });
  if (!f.tools.length) label(s, T(m, '未记录 AI 工具', 'No AI tools recorded'), 172, 337, 16, 450, '#C2C1CE', body);
  s.add(line(172, 461, 636, 461, { stroke: '#575864' }));
  side('B', T(m, '项目记录', 'ARCHIVE TOTALS'), 493);
  [[T(m, '新增代码', 'LINES ADDED'), fmt(m.linesAdded)], [T(m, '留存代码', 'LINES KEPT'), fmt(m.linesSurviving)], [T(m, '工作会话', 'SESSIONS'), fmt(f.sessions)], [T(m, '起止日期', 'DATE SPAN'), f.dates]]
    .forEach(([name, val], i) => track('B' + (i + 1), name, val, 525 + i * 27));
  s.add(line(172, 625, 636, 625, { stroke: '#575864' }));
  barcode(s, 172, 637, 17, String(m.commits).slice(-5), '#F1F1F6');
  label(s, 'CR–' + String(m.commits).padStart(4, '0') + ' / 33⅓ STEREO', 635, 651, 13, 248, '#D1D0E1', mono, 'end');
  s.hit(172, 215, 460, 35, { t: 'Producer / Director', d: [f.director] });
  f.tools.slice(0, 4).forEach((a, i) => s.hit(172, 315 + i * 34, 464, 31, { k: a.key, t: a.name, d: a.models.map(v => v.name + ' · ' + fmt(v.lines)) }));
  return s;
}

export interface VinylTrack { index: string; name: string; value: string }
export interface VinylInteractive {
  discSvg: string;
  w: number;
  h: number;
  project: string;
  subtitle: string;
  serial: string;
  sideA: { title: string; tracks: VinylTrack[] };
  sideB: { title: string; tracks: VinylTrack[]; notes: string[] };
}

/** Lightweight standalone transparent disc SVG + structured Side A/B labels for interactive turntable. */
export function vinylInteractive(m: Model): VinylInteractive {
  const f = collectibleFacts(m);
  const s = new Scene(600, 600);
  s.add(imageOf('vinyl_disc', 4, 4, 592));
  for (let i = 0; i < 35; i++) {
    s.add(circle(300, 300, 110 + 5.15 * i, { fill: 'none', stroke: i % 3 ? '#651638' : '#FFF8F2', strokeOpacity: i % 3 ? .24 : .22, strokeWidth: .85 }));
  }
  s.add(circle(300, 300, 96, { fill: '#FFFDF7', stroke: pink, strokeWidth: 4 }), star(284, 216, 32));
  label(s, m.project, 300, 273, 21, 99, ink, display(m.project), 'middle');
  s.add(circle(300, 300, 11, { fill: '#12131A', stroke: '#A496A3', strokeWidth: 2 }));
  label(s, '33⅓ RPM', 300, 343, 14, 98, ink, mono, 'middle');
  label(s, T(m, fmt(m.commits) + ' 次提交', fmt(m.commits) + ' COMMITS'), 300, 365, 12, 92, ink, mono, 'middle');

  const sideATracks: VinylTrack[] = f.tools.slice(0, 4).map((a, i) => {
    const model = a.models[0]?.name;
    return { index: 'A' + (i + 1), name: a.name + (model ? ' (' + model + ')' : ''), value: pct(a.pct) };
  });
  if (!sideATracks.length) {
    sideATracks.push({ index: 'A1', name: T(m, '未记录 AI 工具', 'No AI tools recorded'), value: '—' });
  }
  const sideBTracks: VinylTrack[] = [
    { index: 'B1', name: T(m, '新增代码', 'LINES ADDED'), value: fmt(m.linesAdded) },
    { index: 'B2', name: T(m, '留存代码', 'LINES KEPT'), value: fmt(m.linesSurviving) },
    { index: 'B3', name: T(m, '工作会话', 'SESSIONS'), value: fmt(f.sessions) },
    { index: 'B4', name: T(m, '起止日期', 'DATE SPAN'), value: f.dates },
    { index: 'B5', name: T(m, '活跃天数', 'ACTIVE DAYS'), value: T(m, fmt(f.days) + ' 天', fmt(f.days) + ' DAYS') },
    { index: 'B6', name: T(m, '高峰时段', 'PEAK HOUR'), value: f.hour },
  ];
  const notes = [
    T(m, '写法画像：', 'PERSONA: ') + f.persona.title,
    T(m, '代码留存率：', 'RETENTION: ') + f.retained,
    f.proof,
  ];
  const subtitle = f.director || T(m, fmt(m.commits) + ' 次提交 · 活跃 ' + fmt(f.days) + ' 天', fmt(m.commits) + ' COMMITS · ' + fmt(f.days) + ' ACTIVE DAYS');
  return {
    discSvg: s.toString(),
    w: s.w,
    h: s.h,
    project: m.project,
    subtitle,
    serial: 'CR–' + String(m.commits).padStart(4, '0') + ' / 33⅓ STEREO',
    sideA: { title: T(m, '工具与模型', 'TOOLS & MODELS'), tracks: sideATracks },
    sideB: { title: T(m, '项目记录与里程碑', 'ARCHIVE TOTALS & MILESTONES'), tracks: sideBTracks, notes },
  };
}
