import { fmt, pct, recordedPersonName, type Model } from '../data.ts';
import { circle, el, line, measure, path, rect, wrap } from '../svg.ts';
import { colorOf, markOf, T, tip, type Piece } from '../pieces/common.ts';
import { people as sharedPeople } from '../pieces/people.ts';
import { creditsOf } from '../pieces/roll.ts';
import { imprint as st } from '../styles/imprint.ts';
import { quietDayCaption, factsOf, type Facts } from './facts.ts';
import { dim, ink, inscription, lime, mast, numberArt, paper, settle, sheet, strip, type, violet } from './press.ts';

const shortDate = (date: string) => date.slice(5).replace('-', '.');
const dateLine = (m: Model, f: Facts) => [m.project, f.range].filter(Boolean).join('  /  ');
const rule = (x: number, y: number, x2: number, color = st.c.line) => line(x, y, x2, y, { stroke: color, strokeWidth: 1.5 });

function activityStat(m: Model, f: Facts) {
  if (f.commits) return T(m, fmt(f.commits) + ' 次提交', fmt(f.commits) + ' commits');
  if (f.activeDays) return T(m, '活跃 ' + fmt(f.activeDays) + ' 天', fmt(f.activeDays) + ' active days');
  return T(m, fmt(f.total) + ' 行新增', fmt(f.total) + ' lines added');
}

const share: Piece = (m, style, o) => {
  const f = factsOf(m);
  let n: number, label: string, title: string, punch: string;
  if (f.activeDays >= 2 && f.total > 0) {
    n = f.activeDays;
    label = T(m, '活跃开发的天数', 'Active coding days');
    title = T(m, '写下 ' + fmt(f.total) + ' 行', fmt(f.total) + ' lines added');
    const retained = Math.round(m.linesSurviving / m.linesAdded * 100);
    punch = m.linesSurviving > 0 && m.linesAdded > 0
      ? T(m, '留存至今 ' + retained + '%', retained + '% still live')
      : f.commits ? T(m, '累计 ' + fmt(f.commits) + ' 次提交', fmt(f.commits) + ' commits')
      : T(m, '持续推进中', 'Built day by day');
  } else if (f.commits) {
    n = f.commits;
    label = T(m, '累计提交次数', 'Total commits');
    title = f.total > 0 ? T(m, '新增 ' + fmt(f.total) + ' 行', fmt(f.total) + ' lines added') : T(m, '一步一步推进', 'Commit by commit');
    punch = f.opening.length > 1 ? T(m, '最长连更 ' + f.opening.length + ' 天', f.opening.length + '-day streak') : m.project;
  } else if (f.total > 0) {
    n = f.total;
    label = T(m, '新增代码行数', 'Lines added');
    title = m.project;
    punch = T(m, '写进了仓库', 'In the repo');
  } else return null;

  const s = sheet(m, style, 1200, 630, '#F4F0FC');
  const light = s.url('studio-light', id => el('radialGradient', { id },
    el('stop', { offset: 0, stopColor: '#FFFFFF' }),
    el('stop', { offset: 1, stopColor: '#FFFFFF', stopOpacity: 0 })));
  s.add(el('ellipse', { cx: 325, cy: 314, rx: 313, ry: 238, fill: light }));
  mast(s, m.project, 58);
  settle(s, o.t ?? 1, 325, 480, () => numberArt(s, n, 'resin', 53, 109, 531, 395));
  type(s, label, 625, 224, 27, 508, 'label', dim);
  type(s, title, 623, 322, 67, 514);
  strip(s, punch, 624, 410, 53, 496);
  s.add(rule(58, 535, 1142));
  type(s, f.range, 58, 591, 24, 638, 'mono');
  const { tools, models } = f.partners;
  const summary = tools && models
    ? T(m, tools + ' 个工具 · ' + models + ' 个模型',
      tools + (tools === 1 ? ' tool · ' : ' tools · ') + models + (models === 1 ? ' model' : ' models'))
    : activityStat(m, f);
  const pillWidth = Math.min(411, measure(summary, st.f.label, 20) + 50);
  s.add(rect(1142 - pillWidth, 556, pillWidth, 46, { rx: 23, fill: '#E7DDF9' }));
  type(s, summary, 1142 - pillWidth / 2, 586, 20, pillWidth - 32, 'label', violet, 'middle');
  s.hit(53, 109, 531, 395, { t: fmt(n), d: [label, title, punch] });
  return s;
};

const calendar: Piece = (m, _st, o) => {
  const f = factsOf(m),
    days = f.opening,
    low = f.quiet;
  if (!days.length || !low) return null;
  const s = sheet(m, _st, 680, 800, '#E8E1F4'),
    t = o.t ?? 1;
  // Offset leaves and a perforated hinge form the desk calendar, including its outer silhouette.
  s.add(
    rect(43, 62, 607, 702, { fill: '#BBACC8', rx: 5 }),
    rect(37, 55, 607, 704, { fill: '#F4EFE8', rx: 5, stroke: '#A99F9A' }),
    rect(31, 49, 607, 703, { fill: '#FFFDF5', rx: 5, stroke: '#BBAE9B' }),
  );
  const metal = s.url('binding', (id) =>
    el(
      'linearGradient',
      { id, x1: 0, y1: 0, x2: 1, y2: 0 },
      ...['#493951', '#D2C1D4', '#FAF0DE', '#756578'].map((c, i) => el('stop', { offset: i / 3, stopColor: c })),
    ),
  );
  for (const x of [92, 181, 269, 398, 487, 575]) {
    s.add(circle(x, 74, 9, { fill: '#5E5365' }),
      path('M' + (x - 11) + ' 50v-7c0-22 22-22 22 0v21q0 10-11 10', { fill: 'none', stroke: metal, strokeWidth: 7, strokeLinecap: 'round' }));
  }
  type(s, days[0].date + '  —  ' + days.at(-1)!.date, 65, 130, 20, 548, 'mono', dim);
  s.add(rule(65, 150, 602));
  type(
    s,
    T(m, '最长连更', 'Longest streak'),
    66,
    210,
    40,
    536,
  );
  settle(s, t, 340, 439, () => numberArt(s, days.length, 'paper', 74, 237, 515, 247), 5);
  type(s, T(m, '天有提交', days.length === 1 ? 'day with commits' : 'days with commits'), 594, 542, 49, 495, 'display', ink, 'end');
  // Show the actual date of each leaf for a week. Longer runs use their endpoints.
  const dates = days.length <= 7 ? days : [days[0], ...(low !== days[0] && low !== days.at(-1) ? [low] : []), days.at(-1)!];
  const slot = 536 / dates.length;
  dates.forEach((day, i) => {
    if (i >= Math.ceil(t * dates.length)) return;
    const x = 66 + i * slot,
      selected = day.date === low.date;
    s.add(rect(x, 560, slot - 3, 37, { fill: selected ? '#944525' : '#F5DBC1', 'data-date': day.date }));
    type(
      s,
      days.length <= 7 ? day.date.slice(-2) : shortDate(day.date),
      x + (slot - 3) / 2,
      586,
      18,
      slot - 9,
      'mono',
      selected ? '#FFFDF2' : ink,
      'middle',
    );
    s.hit(x, 560, slot - 3, 37, { t: day.date, d: ['+' + fmt(day.lines)] });
  });
  strip(s, quietDayCaption(low, days.length, m.lang), 68, 642, 34, 520);
  s.add(rule(65, 680, 602));
  type(s, m.project, 66, 720, 20, 230, 'label');
  type(s, T(m, '连续提交日历', 'Commit streak'), 601, 720, 18, 255, 'mono', dim, 'end');
  s.hit(65, 232, 540, 262, { t: T(m, days.length + ' 天', days.length + ' days'), d: [days[0].date, days.at(-1)!.date] });
  s.hit(65, 595, 540, 65, { t: low.date, d: ['+' + fmt(low.lines)] });
  return s;
};

const receipt: Piece = (m, _st, o) => {
  const f = factsOf(m),
    totals = m.raw.totals ?? {};
  const rows: [string, number][] = [];
  const add = (label: string, n: unknown) => {
    if (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0) rows.push([label, n]);
  };
  add(T(m, '有提交的天数', 'Active days'), f.activeDays);
  add(T(m, '提交', 'Commits'), f.commits);
  add(
    T(m, '工作会话', 'Work sessions'),
    totals.sessions ?? (Array.isArray(m.raw.sessions) ? f.partners.sessions : undefined),
  );
  add(T(m, 'Token', 'Tokens'), totals.tokens);
  add(T(m, '新增行数', 'Lines added'), totals.linesAdded ?? (f.total || undefined));
  add(T(m, '至今留存的行', 'Lines retained'), totals.linesSurviving);
  if (!rows.some(([, n]) => n > 0)) return null;
  const w = 464,
    h = 314 + rows.length * 61,
    s = sheet(m, _st, w, h, '#DFD4F2'),
    t = o.t ?? 1;
  const bottom = h - 38;
  const edge = 'l-8 -6 -8 6'.repeat(25);
  const slip = 'M32 24H432V' + bottom + edge + 'Z';
  const shadow = s.url('slip-shadow', id => el('filter', { id, x: '-10%', y: '-5%', width: '120%', height: '114%' },
    el('feGaussianBlur', { stdDeviation: 4 })));
  s.add(path(slip, { fill: '#625272', opacity: .22, transform: 'translate(1 6)', filter: shadow }),
    path(slip, { fill: '#FFFDF5' }));
  type(s, T(m, '投入小票', 'Work receipt'), 59, 99, 47, 344);
  type(s, m.project, 61, 140, 24, 343, 'mono', dim);
  type(s, f.range, 61, 173, 16, 343, 'mono', dim);
  s.add(line(60, 195, 404, 195, { stroke: ink, strokeDasharray: '5 5' }));
  rows.forEach(([label, n], i) => {
    const y = 241 + i * 61;
    settle(
      s,
      Math.max(0, Math.min(1, t * 1.45 - i * 0.065)),
      225,
      y,
      () => {
        type(s, label, 61, y, 20, 172, 'label');
        type(s, fmt(n), 403, y, 25, 177, 'mono', ink, 'end');
        s.add(rule(61, y + 15, 403, '#DFD7CA'));
      },
      0,
    );
    s.hit(57, y - 28, 351, 45, { t: label, d: [fmt(n)] });
  });
  s.add(markOf(m, st, 62, h - 93, 22));
  type(s, 'creditia', 90, h - 74, 20, 140);
  const retention = totals.linesSurviving != null && m.linesAdded > 0
    ? T(m, '留存 ' + Math.round(m.linesSurviving / m.linesAdded * 100) + '%', Math.round(m.linesSurviving / m.linesAdded * 100) + '% retained') : f.range;
  type(s, retention, 403, h - 74, 14, 213, 'mono', dim, 'end');
  return s;
};

const tier: Piece = (m, _st, o) => {
  const f = factsOf(m),
    lead = f.partners.writer,
    t = o.t ?? 1,
    y0 = lead ? 348 : 170;
  const available = m.rows.filter((row) => row.lines > 0);
  const tools = available.filter((row) => ['agent', 'bot', 'other'].includes(row.kind));
  const people = m.people.filter(p => p.key.startsWith('h:') && recordedPersonName(p.name));
  const sign = recordedPersonName(m.sign);
  const creditY = y0 + tools.length * 58 + 12;
  const stats = people.map(p => [p.name, T(m, fmt(p.lines) + ' 行新增', fmt(p.lines) + ' lines added')]);
  if (sign && !people.some(p => p.name === sign)) stats.push([sign, '']);
  if (!stats.length && (f.activeDays || f.commits || m.people.length)) stats.push([activityStat(m, f), '']);
  if (m.unknown?.lines) stats.push([T(m, '归属未确认', 'Unattributed'), T(m, fmt(m.unknown.lines) + ' 行', fmt(m.unknown.lines) + ' lines')]);
  if (!lead && !tools.length && !stats.length) return null;
  const s = sheet(m, _st, 820, creditY + stats.length * 39 + 54, '#FFFFFF');
  mast(s, T(m, '代码贡献', 'Code Credits'));
  if (lead) {
    type(s, T(m, '写得最多的模型', 'Top model by lines added'), 45, 122, 24, 730, 'label', dim);
    inscription(s, lead, 43, 141, 727, 100, t);
    strip(s, T(m, fmt(lead.count) + ' 行新增', fmt(lead.count) + ' lines added'), 47, 298, 31, 700);
    s.hit(43, 136, 727, 166, { t: lead.full, d: [fmt(lead.count)] });
  } else {
    type(s, T(m, '谁写进了这些行？', 'Who added these lines?'), 45, 130, 40, 725);
  }
  if (tools.length) {
    type(
      s,
      T(m, m.group === 'model' ? '按模型' : '按工具', m.group === 'model' ? 'By model' : 'By tool'),
      45,
      y0 - 4,
      15,
      310,
      'label',
      dim,
    );
    type(s, T(m, '占全部新增行', 'Share of all lines added'), 775, y0 - 4, 15, 305, 'label', dim, 'end');
  }
  tools.forEach((row, i) => {
    const y = y0 + 12 + i * 58;
    s.add(rule(45, y, 775));
    st.mark(s, row.key, 63, y + 27, 23, colorOf(st, row));
    type(s, row.name, 88, y + 35, 22, 343, 'label');
    const width = (209 * Math.min(100, Math.max(0, row.pct))) / 100;
    s.add(rect(446, y + 19, 209, 12, { fill: '#ECE7F2' }));
    if (width > 0) st.bar(s, 446, y + 19, width, 12, colorOf(st, row), i);
    type(s, pct(row.pct), 775, y + 36, 25, 108, 'mono', ink, 'end');
    s.hit(45, y, 730, 52, tip(m, row));
  });
  if (stats.length) s.add(rule(45, creditY, 775));
  stats.forEach(([name, value], i) => {
    const y = creditY + i * 39;
    type(s, name, 45, y + 28, 19, 448, 'label', dim);
    type(s, value, 775, y + 28, 19, 255, 'mono', dim, 'end');
    s.hit(45, y, 730, 37, { t: name, d: value ? [value] : [] });
  });
  type(s, dateLine(m, f), 45, s.h - 22, 16, 730, 'mono', dim);
  return s;
};

const clock: Piece = (m, _st, o) => {
  const clock = factsOf(m).clock;
  if (!clock) return null;
  const { hours, peak: max, dial, total } = clock;
  const s = sheet(m, _st, 1000, 510, '#1D1829'),
    t = o.t ?? 1,
    white = '#FAF7FF',
    amber = '#FFB75F';
  type(s, m.project, 45, 59, 25, 450, 'label', white);
  type(s, T(m, '提交时刻表', 'Commit timetable'), 955, 58, 20, 425, 'label', '#E5CBDD', 'end');
  s.add(rule(45, 82, 955, '#726678'));
  const face = s.url('flap-face', id => el('linearGradient', { id, x1: '0%', y1: '0%', x2: '0%', y2: '100%' },
    ...['#51495E', '#363040', '#2B2635', '#40384B'].map((color, i) => el('stop', { offset: [0, .495, .505, 1][i], stopColor: color }))));
  const digits = dial ? dial + '00' : '----';
  settle(s, t, 291, 232, () => {
    [...digits].forEach((digit, i) => {
      const x = 46 + 117 * i + (i > 1 ? 27 : 0);
      s.add(rect(x, 115, 107, 143, { rx: 12, fill: '#100E16' }),
        rect(x + 2, 115, 103, 138, { rx: 11, fill: face, stroke: '#5C5369' }));
      type(s, digit, x + 54, 223, 109, 95, 'label', amber, 'middle');
      s.add(rule(x + 2, 183, x + 105, '#17131F'), rule(x + 2, 185, x + 105, '#55505E'),
        rect(x, 178, 5, 13, { rx: 2, fill: '#19151F' }), rect(x + 102, 178, 5, 13, { rx: 2, fill: '#19151F' }));
    });
    for (const cy of [166, 204]) s.add(circle(288, cy, 4.5, { fill: amber }));
  }, 0);
  type(
    s,
    T(m, dial ? '提交最多的时段' : '多个时段并列最多', dial ? 'The busiest hour.' : 'A tie for busiest hour.'),
    586,
    177,
    32,
    367,
    'label',
    white,
  );
  type(s, T(m, fmt(max) + ' 次提交', fmt(max) + ' commits'), 588, 229, 37, 367, 'mono', amber);
  hours.forEach((n, i) => {
    const x = 47 + i * 38,
      h = (n / max) * 102;
    s.add(rect(x, 398 - 103, 24, 103, { fill: '#3B3041', rx: 3 }));
    const shown = i < Math.ceil(t * hours.length);
    if (shown && n) s.add(rect(x, 398 - h, 24, h, { fill: n === max ? amber : '#AA91BF', rx: 2, 'data-hour': i }));
    if (i % 4 === 0 || i === 23) type(s, String(i).padStart(2, '0'), x + 12, 424, 15, 36, 'mono', white, 'middle');
    if (shown) s.hit(x, 285, 34, 120, { t: String(i).padStart(2, '0') + ':00', d: [fmt(n)] });
  });
  type(s, T(m, '24 小时提交分布', '24-hour commit rhythm'), 47, 474, 17, 450, 'label', '#E5CBDD');
  type(s, T(m, '合计 ' + fmt(total) + ' 次提交', fmt(total) + ' total commits'), 955, 474, 20, 435, 'mono', white, 'end');
  return s;
};

const badge: Piece = (m, _st, o) => {
  const f = factsOf(m),
    commits = f.commits;
  if (!(commits || f.total)) return null;
  const s = sheet(m, _st, 480, 124),
    t = o.t ?? 1;
  s.add(
    path('M18 28 41 9H466V115H41L18 96Z', { fill: '#6741A0' }),
    circle(40, 62, 6, { fill: paper }),
    line(292, 15, 292, 110, { stroke: '#CEB2E5', strokeDasharray: '3 5' }),
  );
  type(s, m.project, 60, 60, 30, 216, 'display', '#FFF8EB');
  type(s, T(m, '项目票签', 'Project tag'), 62, 90, 16, 211, 'label', '#EDDBFB');
  settle(s, t, 376, 64, () => type(s, fmt(commits || f.total), 452, 66, 43, 144, 'display', lime, 'end'), -4);
  type(
    s,
    T(m, commits ? '次提交' : '行新增', commits ? 'commits' : 'lines added'),
    451,
    94,
    18,
    145,
    'label',
    '#FFF8EB',
    'end',
  );
  s.hit(18, 9, 448, 106, { t: m.project, d: [f.range, fmt(commits || f.total)] });
  return s;
};

const byline: Piece = (m, _st, o) => {
  const f = factsOf(m),
    lead = f.partners.writer,
    row = m.rows[0];
  if (!row && !f.total) return null;
  const s = sheet(m, _st, 1100, 146, '#FFFFFF');
  s.add(rect(0, 0, 14, 146, { fill: violet }),
    circle(66, 76, 38, { fill: '#D8CBEA' }), circle(65, 72, 38, { fill: '#EFE9F8', stroke: '#D3C5E5' }),
    markOf(m, st, 43, 50, 44));
  type(s, m.project, 119, 68, 28, 200);
  type(s, recordedPersonName(m.sign) || f.range || activityStat(m, f), 119, 104, 17, 202, 'label', dim);
  s.add(line(340, 23, 340, 122, { stroke: st.c.line }));
  if (lead) {
    type(s, T(m, '写得最多的模型', 'Top model by lines added'), 366, 37, 15, 414, 'label', dim);
    inscription(s, lead, 366, 49, 418, 72, o.t ?? 1);
  } else settle(s, o.t ?? 1, 535, 80, () => type(s, row?.name ?? m.project, 366, 89, 36, 414, 'label'));
  type(s, fmt(lead?.count ?? row?.lines ?? f.total), 1058, 75, 38, 240, 'mono', ink, 'end');
  type(s, T(m, '行新增', 'lines added'), 1058, 107, 18, 240, 'label', dim, 'end');
  s.hit(360, 17, 706, 112, { t: lead?.full ?? row?.name ?? m.project, d: [fmt(lead?.count ?? row?.lines ?? f.total)] });
  return s;
};

// Keep the same person identities in every roll layout, including its department rows.
export function printRollModel(m: Model): Model {
  const people = m.people.filter(p => p.key.startsWith('h:') && recordedPersonName(p.name));
  const namedKeys = new Set(people.map(p => p.key));
  const visible = (key: string) => !['human', 'people', 'noai'].includes(key) && (!key.startsWith('h:') || namedKeys.has(key));
  const areas = Object.fromEntries(Object.entries(m.areas).map(([area, by]) =>
    [area, Object.fromEntries(Object.entries(by).filter(([key]) => visible(key)))]));
  return { ...m, people, areas, all: m.all.filter(a => visible(a.key)), rows: m.rows.filter(a => visible(a.key)),
    tools: m.tools.filter(a => visible(a.key)), authors: m.authors.filter(a => recordedPersonName(a.name)) };
}

const roll: Piece = (m, style, o) => {
  const f = factsOf(m);
  const { codeRows, chatRows } = f.partners;
  const sessions = new Map(chatRows.map((row) => [row.key, row.count]));
  const lines = new Map(codeRows.map((row) => [row.key, row.count]));
  const models = [...codeRows, ...chatRows.filter((row) => !lines.has(row.key))];
  const roles = creditsOf(m)
    .filter((section) => !models.length || section.head !== T(m, '模型', 'Models'))
    .map(section => ({
      head: section.head === 'Review' ? T(m, '审阅', 'Review') : section.head,
      names: section.credits.filter(c => c.key !== 'people' && c.key !== 'human' && c.key !== 'noai')
        .map(c => recordedPersonName(c.name)).filter(Boolean),
    }))
    .filter(section => section.names.length)
    .map(({ head, names }) => ({ head, rows: wrap(names.join('  ·  '), st.f.label, 22, 490) }));
  if (!models.length && !roles.length) return null;
  const roleStart = 205 + (models.length ? 53 + models.length * 98 : 0);
  const roleHeight = roles.reduce((sum, role) => sum + 22 + 32 * role.rows.length, 0);
  const s = sheet(m, style, 890, roleStart + roleHeight + 95, '#FFFFFF');
  s.add(rect(0, 0, 890, 185, { fill: '#362542' }));
  type(s, 'creditia', 44, 45, 26, 210, 'display', paper);
  type(s, f.range, 846, 44, 18, 350, 'mono', '#DED1E7', 'end');
  type(s, T(m, '片尾字幕', 'End Credits'), 41, 138, 75, 530, 'display', paper);
  type(s, m.project, 846, 142, 27, 265, 'label', lime, 'end');
  if (models.length) {
    type(s, T(m, '参与模型', 'Models'), 46, 235, 19, 458, 'label', dim);
    type(s, T(m, '新增行数', 'Lines added'), 675, 235, 18, 143, 'label', dim, 'end');
    type(s, T(m, '工作会话', 'Sessions'), 845, 235, 18, 150, 'label', dim, 'end');
  }
  models.forEach((model, i) => {
    const y = 251 + 98 * i;
    s.add(rule(44, y, 846));
    inscription(s, model, 45, y + 10, 456, 75, o.t ?? 1);
    type(s, lines.has(model.key) ? fmt(lines.get(model.key)!) : '—', 675, y + 55, 28, 147, 'mono', ink, 'end');
    type(s, sessions.has(model.key) ? fmt(sessions.get(model.key)!) : '—', 845, y + 55, 28, 151, 'mono', dim, 'end');
    const detail = [...model.ids];
    if (lines.has(model.key))
      detail.push(T(m, fmt(lines.get(model.key)!) + ' 行新增', fmt(lines.get(model.key)!) + ' lines added'));
    if (sessions.has(model.key))
      detail.push(T(m, fmt(sessions.get(model.key)!) + ' 次工作会话', fmt(sessions.get(model.key)!) + ' sessions'));
    s.hit(44, y, 802, 96, { t: model.full, d: detail });
  });
  let y = roleStart + 8;
  for (const section of roles) {
    s.add(rule(44, y, 846, '#BCAFC4'));
    type(s, section.head, 45, y + 31, 19, 255, 'label', violet);
    section.rows.forEach((row, i) => type(s, row, 334, y + 32 + i * 32, 22, 511, 'label'));
    y += 22 + section.rows.length * 32;
  }
  type(s, recordedPersonName(m.sign) || m.project, 45, s.h - 32, 21, 480, 'label');
  type(s, T(m, '完', 'End'), 846, s.h - 29, 30, 240, 'display', violet, 'end');
  return s;
};

// Older archives can count work without recording a single person's name.
export const printPeople: Piece = (m, style, o) => {
  const authors = m.authors.map(a => ({ ...a, name: recordedPersonName(a.me && m.sign || a.name) })).filter(a => a.name);
  const people = m.people.filter(p => p.key.startsWith('h:') && recordedPersonName(p.name));
  if (authors.length || people.length) return sharedPeople({ ...m, authors, people }, style, o);
  const lines = m.people.reduce((n, p) => n + p.lines, 0);
  if (!lines && !m.authors.length) return null;
  const f = factsOf(m), s = sheet(m, style, 820, 360, '#FFFFFF');
  mast(s, m.project);
  const name = recordedPersonName(m.sign);
  type(s, name || T(m, '贡献者的提交', 'Contributor commits'), 44, 128, 25, 725, 'label', dim);
  const fact = lines ? T(m, fmt(lines) + ' 行', fmt(lines) + ' lines') : activityStat(m, f);
  settle(s, o.t ?? 1, 280, 235, () => type(s, fact, 42, 223, 67, 729));
  if (lines) type(s, T(m, '这些新增行没有 AI 工具记录', 'Added lines with no AI tool record'), 45, 269, 21, 720, 'body', dim);
  s.add(rule(44, 295, 776));
  type(s, f.range, 44, 333, 18, 465, 'mono', dim);
  type(s, activityStat(m, f), 776, 333, 18, 276, 'label', violet, 'end');
  s.hit(44, 145, 730, 100, { t: fact, d: [m.project] });
  return s;
};

export const printPieces: Record<string, Piece> = { share, calendar, receipt, tier, clock, badge, byline, roll };
