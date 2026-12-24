import { fmt, type Model } from '../data.ts';
import { Scene, circle, el, fitSize, line, measure, path, rect, wrap } from '../svg.ts';
import type { Style } from '../style.ts';
import { drawGroup, move } from '../motion.ts';
import { materialProgress, motionProfile } from '../motion-profiles.ts';
import { T, type PieceOpts } from './common.ts';
import { collectibleFacts } from './collectible-facts.ts';
import { barcode, body, bold, box, display, dots, foil, ink, label, lemon, mono, pink, star } from './collectible-design.ts';

export interface PassportProject {
  name: string;
  range: { from?: string; to?: string };
  linesAdded: number;
  commits: number;
}

export interface PassportPage {
  id: string;
  name: string;
  w: number;
  h: number;
  svg: string;
}

const W = 760, H = 980;
const STAMPS_PER_PAGE = 4;

function readProjects(m: Model): PassportProject[] {
  const rawList = Array.isArray(m.raw?.projects) ? m.raw.projects : [];
  if (rawList.length) {
    return rawList.map((p: any) => ({
      name: String(p?.name || m.project || 'Project'),
      range: { from: p?.range?.from ? String(p.range.from) : '', to: p?.range?.to ? String(p.range.to) : '' },
      linesAdded: typeof p?.linesAdded === 'number' && Number.isFinite(p.linesAdded) ? p.linesAdded : 0,
      commits: typeof p?.commits === 'number' && Number.isFinite(p.commits) ? p.commits : 0,
    }));
  }
  return [{
    name: m.project,
    range: { from: m.range.from || '', to: m.range.to || '' },
    linesAdded: m.linesAdded,
    commits: m.commits,
  }];
}

function formatRange(range: { from?: string; to?: string }): string {
  const parts = [range.from, range.to].filter(Boolean);
  if (!parts.length) return '—';
  if (parts.length === 2 && parts[0] === parts[1]) return parts[0]!;
  return parts.join(' — ');
}

function clampRows(text: string, font: { family: string; weight: number }, size: number, maxW: number, maxRows: number): string[] {
  const rows = wrap(text, font, size, maxW);
  if (rows.length <= maxRows) return rows;
  const kept = rows.slice(0, maxRows);
  let last = kept[maxRows - 1]!;
  while (last.length > 1 && measure(last + '…', font, size) > maxW) last = last.slice(0, -1);
  kept[maxRows - 1] = last + '…';
  return kept;
}

function mrzLine(text: string, width = 38): string {
  const clean = text.toUpperCase().replace(/[^A-Z0-9]+/g, '<').replace(/^<+|<+$/g, '') || 'CREDITIA';
  return (clean + '<'.repeat(width)).slice(0, width);
}

/** Annual Passport cover page (also registered in PIECES as `passport`). */
export function passport(m: Model, st: Style, o: PieceOpts = {}) {
  const s = new Scene(W, H), f = collectibleFacts(m);
  const projects = readProjects(m);
  const dark = st.dark;
  const cover = dark ? '#111528' : '#18223D';
  const trim = '#F4D37A';
  const sub = '#B8C4E0';
  s.bg = dark ? st.c.bg : '#ECEAE4';
  s.add(rect(0, 0, W, H, { fill: s.bg }), rect(0, 0, W, H, { fill: dots(s, dark ? '#34364B' : '#D4D0C7') }));
  const k = materialProgress(motionProfile(st.id), o.t ?? 1);
  move(s, k, 0, 56, () => {
    // Spine shadow + passport booklet cover
    s.add(
      box(42, 36, 684, 916, 26, '#090B14'),
      box(34, 28, 684, 916, 26, cover, trim, 2.2),
      rect(34, 28, 30, 916, { rx: 12, fill: '#0F162B' }),
      line(64, 28, 64, 944, { stroke: '#2F3D64', strokeWidth: 1.5 }),
      box(78, 52, 616, 868, 18, 'none', trim, 1.1),
      box(88, 62, 596, 848, 14, 'none', '#4C5D88', .85),
    );
    // Top header & foil ribbon
    label(s, T(m, 'CREDITIA · 开发者年度护照', 'CREDITIA · BUILDER PASSPORT'), 386, 114, 15, 520, trim, mono, 'middle', .12);
    s.add(line(124, 134, 648, 134, { stroke: '#3B4A73' }));
    // Center crest
    const metal = foil(s);
    s.add(
      circle(386, 276, 88, { fill: '#0E1426', stroke: trim, strokeWidth: 2 }),
      circle(386, 276, 74, { fill: 'none', stroke: metal, strokeWidth: 1.5, strokeDasharray: '4 4' }),
      star(350, 240, 72, trim),
    );
    // Main title
    const title = T(m, '年度护照年鉴', 'ANNUAL PASSPORT');
    label(s, title, 386, 434, 50, 540, '#FFFFFF', display(title), 'middle');
    const editionSub = T(m,
      projects.length + ' 个项目足迹 · ' + f.dates,
      projects.length + ' PROJECTS RECORDED · ' + f.dates,
    );
    label(s, editionSub, 386, 476, 17, 530, lemon, mono, 'middle', .04);
    // Summary stat capsules
    const totalLines = projects.reduce((sum, p) => sum + p.linesAdded, 0) || m.linesAdded;
    const totalCommits = projects.reduce((sum, p) => sum + p.commits, 0) || m.commits;
    const stats = [
      { k: T(m, '收录项目', 'PROJECTS'), v: fmt(projects.length) },
      { k: T(m, '新增代码', 'LINES ADDED'), v: fmt(totalLines) },
      { k: T(m, '累计提交', 'COMMITS'), v: fmt(totalCommits) },
    ];
    stats.forEach((stItem, i) => {
      const x = 114 + i * 184;
      s.add(box(x, 518, 172, 102, 14, '#111932', '#3B4B76', 1.2));
      label(s, stItem.k, x + 86, 548, 12, 150, sub, mono, 'middle', .08);
      label(s, stItem.v, x + 86, 594, 30, 152, '#FFFFFF', display(stItem.v), 'middle');
    });
    // Visa index preview pills
    s.add(line(114, 654, 658, 654, { stroke: '#334269' }));
    label(s, T(m, '签证项目索引', 'STAMPED PROJECTS'), 114, 684, 13, 300, trim, mono, 'start', .08);
    label(s, T(m, '共 ' + Math.max(1, Math.ceil(projects.length / STAMPS_PER_PAGE)) + ' 页签证', Math.max(1, Math.ceil(projects.length / STAMPS_PER_PAGE)) + ' VISA PAGES'), 658, 684, 13, 240, sub, mono, 'end', .06);
    const preview = projects.slice(0, 6);
    preview.forEach((p, i) => {
      const col = i % 2, row = Math.floor(i / 2);
      const x = 114 + col * 278, y = 702 + row * 40;
      s.add(box(x, y, 266, 32, 8, '#10182E', '#2D3C63', 1));
      label(s, String(i + 1).padStart(2, '0'), x + 14, y + 21, 12, 26, pink, mono);
      label(s, p.name, x + 42, y + 21, 14, 142, '#F4F6FF', bold);
      label(s, '+' + fmt(p.linesAdded), x + 254, y + 21, 12, 74, lemon, mono, 'end');
    });
    if (projects.length > 6) {
      label(s, T(m, '… 以及另外 ' + (projects.length - 6) + ' 个项目', '… and ' + (projects.length - 6) + ' more projects'), 386, 836, 13, 520, sub, mono, 'middle');
    }
    // Machine Readable Zone (MRZ) footer
    s.add(box(114, 848, 544, 48, 8, '#0C1224', '#2F3D64', 1));
    const holder = f.director ? mrzLine(f.director, 16) : 'BUILDER<<<<<<<<<';
    const year = (m.range.to || m.range.from || '2026').slice(0, 4);
    const mrz1 = mrzLine('P<CRD<' + holder + '<<' + m.project, 40);
    const mrz2 = mrzLine('CR' + String(totalCommits).padStart(6, '0') + '<' + year + '<P' + String(projects.length).padStart(2, '0') + '<CREDITIA', 40);
    label(s, mrz1, 128, 868, 12, 516, '#8FA2CE', mono);
    label(s, mrz2, 128, 886, 12, 516, '#8FA2CE', mono);

    s.hit(114, 518, 540, 102, {
      t: T(m, '年度护照总览', 'Annual Passport Summary'),
      d: [T(m, projects.length + ' 个项目 · ' + fmt(totalLines) + ' 行 · ' + fmt(totalCommits) + ' 次提交',
        projects.length + ' projects · ' + fmt(totalLines) + ' lines · ' + fmt(totalCommits) + ' commits')],
    });
    preview.forEach((p, i) => {
      const col = i % 2, row = Math.floor(i / 2);
      s.hit(114 + col * 278, 702 + row * 40, 266, 32, {
        t: p.name,
        d: [formatRange(p.range) + ' · +' + fmt(p.linesAdded) + ' · ' + fmt(p.commits) + T(m, ' 次提交', ' commits')],
      });
    });
  });
  return s;
}

const STAMP_ACCENTS = ['#D6236A', '#1E40AF', '#0F766E', '#7E22CE'] as const;
const STAMP_ROTATIONS = [-2.2, 1.8, 1.5, -1.9] as const;

function drawVisaStamp(s: Scene, p: PassportProject, index: number, cx: number, cy: number, m: Model, dark: boolean) {
  const accent = STAMP_ACCENTS[index % STAMP_ACCENTS.length]!;
  const rot = STAMP_ROTATIONS[index % STAMP_ROTATIONS.length]!;
  const w = 286, h = 340, hw = w / 2, hh = h / 2;
  const fill = dark ? '#161B2E' : '#FFFDF7';
  const text = dark ? '#F4F5FF' : ink;
  const muted = dark ? '#A4AECB' : '#53586A';

  drawGroup(s, { transform: `translate(${cx} ${cy}) rotate(${rot})` }, () => {
    // Outer stamp frame varies by slot index for passport authenticity
    if (index % 4 === 1) {
      const cut = 22;
      s.add(path(`M${-hw + cut} ${-hh}H${hw - cut}L${hw} ${-hh + cut}V${hh - cut}L${hw - cut} ${hh}H${-hw + cut}L${-hw} ${hh - cut}V${-hh + cut}Z`,
        { fill, stroke: accent, strokeWidth: 3 }));
      s.add(path(`M${-hw + cut + 6} ${-hh + 8}H${hw - cut - 6}L${hw - 8} ${-hh + cut + 6}V${hh - cut - 6}L${hw - cut - 6} ${hh - 8}H${-hw + cut + 6}L${-hw + 8} ${hh - cut - 6}V${-hh + cut + 6}Z`,
        { fill: 'none', stroke: accent, strokeWidth: 1, strokeDasharray: '4 3', opacity: .75 }));
    } else if (index % 4 === 2) {
      s.add(
        box(-hw, -hh, w, h, 36, fill, accent, 3),
        box(-hw + 9, -hh + 9, w - 18, h - 18, 28, 'none', accent, 1.2),
      );
    } else {
      s.add(
        box(-hw, -hh, w, h, 18, fill, accent, 3),
        box(-hw + 8, -hh + 8, w - 16, h - 16, 12, 'none', accent, 1, ),
      );
    }
    // Top stamp header bar
    s.add(box(-hw + 18, -hh + 18, w - 36, 30, 15, accent));
    label(s, T(m, '项目签证 · NO.' + String(index + 1).padStart(2, '0'), 'VISA STAMP · NO.' + String(index + 1).padStart(2, '0')),
      0, -hh + 38, 12, w - 56, '#FFFFFF', mono, 'middle', .08);

    // Project name (adaptive wrapping + truncation up to 2 lines)
    const nameFont = display(p.name);
    const nameRows = clampRows(p.name, nameFont, 24, w - 44, 2);
    const nameStart = nameRows.length === 1 ? -hh + 98 : -hh + 86;
    nameRows.forEach((row, rIdx) => {
      label(s, row, 0, nameStart + rIdx * 30, 24, w - 44, text, nameFont, 'middle');
    });

    // Date span pill
    const dateStr = formatRange(p.range);
    s.add(box(-hw + 22, -hh + 132, w - 44, 30, 8, dark ? '#1E2540' : '#F3EFE4', accent, .9));
    label(s, dateStr, 0, -hh + 152, 12, w - 60, muted, mono, 'middle');

    // Divider
    s.add(line(-hw + 22, -hh + 178, hw - 22, -hh + 178, { stroke: accent, strokeDasharray: '4 4', opacity: .65 }));

    // Metrics: Lines added & Commits
    label(s, T(m, '新增代码行数', 'LINES ADDED'), -hw + 24, -hh + 206, 11, w - 48, muted, mono, 'start', .07);
    const linesVal = '+' + fmt(p.linesAdded);
    label(s, linesVal, -hw + 24, -hh + 242, 30, w - 48, accent, display(linesVal), 'start');

    label(s, T(m, '累计提交次数', 'COMMITS'), -hw + 24, -hh + 274, 11, w - 48, muted, mono, 'start', .07);
    const commitsVal = fmt(p.commits) + T(m, ' 次', '');
    label(s, commitsVal, -hw + 24, -hh + 306, 24, w - 110, text, bold, 'start');

    // Mini verified seal at bottom-right
    s.add(
      circle(hw - 46, hh - 46, 26, { fill: 'none', stroke: accent, strokeWidth: 1.8 }),
      circle(hw - 46, hh - 46, 20, { fill: 'none', stroke: accent, strokeWidth: .9, strokeDasharray: '2 2' }),
      star(hw - 58, hh - 58, 24, accent),
    );
  });

  s.hit(cx - hw, cy - hh, w, h, {
    t: p.name,
    d: [dateStrSafe(p.range), T(m, '新增 ' + fmt(p.linesAdded) + ' 行 · ' + fmt(p.commits) + ' 次提交', '+' + fmt(p.linesAdded) + ' lines · ' + fmt(p.commits) + ' commits')],
  });
}

function dateStrSafe(range: { from?: string; to?: string }): string {
  return formatRange(range);
}

function renderVisaPage(m: Model, st: Style, chunk: PassportProject[], startIndex: number, pageNum: number, totalPages: number): Scene {
  const s = new Scene(W, H), dark = st.dark;
  const paper = dark ? '#131726' : '#FAF6EB';
  const border = dark ? '#384366' : '#C9BEA4';
  const text = dark ? '#F4F5FF' : ink;
  const soft = dark ? '#A4AECB' : '#655E52';

  s.bg = dark ? st.c.bg : '#ECEAE4';
  s.add(
    rect(0, 0, W, H, { fill: s.bg }),
    box(38, 32, 692, 924, 22, dark ? '#080A12' : '#CFC8B8'),
    box(32, 26, 692, 924, 22, paper, border, 2),
    box(32, 26, 692, 924, 22, dots(s, dark ? '#262E4A' : '#DFD7C4')),
    box(52, 46, 652, 884, 14, 'none', border, 1),
  );

  // Page header
  label(s, T(m, '年度护照 · 项目签证页', 'ANNUAL PASSPORT · PROJECT VISAS'), 74, 84, 14, 420, soft, mono, 'start', .08);
  label(s, 'P.' + String(pageNum).padStart(2, '0') + ' / ' + String(totalPages).padStart(2, '0'), 682, 84, 14, 140, text, mono, 'end', .06);
  s.add(line(74, 102, 682, 102, { stroke: border, strokeWidth: 1.2 }));

  // 2x2 visa stamp slots
  const slots: [number, number][] = [
    [224, 294],
    [532, 294],
    [224, 666],
    [532, 666],
  ];
  chunk.forEach((proj, i) => {
    const [cx, cy] = slots[i]!;
    drawVisaStamp(s, proj, startIndex + i, cx, cy, m, dark);
  });

  // Footer
  s.add(line(74, 864, 682, 864, { stroke: border, strokeDasharray: '4 5' }));
  barcode(s, 74, 882, 22, String(pageNum * 100 + chunk.length), text);
  label(s, T(m, m.project + ' · 签证第 ' + pageNum + ' 页', m.project + ' · VISA PAGE ' + pageNum),
    682, 900, 13, 400, soft, mono, 'end', .04);

  return s;
}

/**
 * Generates multi-page Annual Passport Zine (cover + paginated visa pages, up to 4 projects/page).
 * Returns null for single-project archives so single-project packs remain unchanged.
 */
export function passportPages(m: Model, st: Style): PassportPage[] | null {
  const rawProjects = Array.isArray(m.raw?.projects) ? m.raw.projects : [];
  if (rawProjects.length < 2) return null;
  const projects = readProjects(m);
  const coverScene = passport(m, st);
  const visaPageCount = Math.ceil(projects.length / STAMPS_PER_PAGE);
  const pages: PassportPage[] = [{
    id: 'passport-cover',
    name: T(m, '年度护照 · 封面', 'Annual Passport · Cover'),
    w: coverScene.w,
    h: coverScene.h,
    svg: coverScene.toString(),
  }];
  for (let i = 0; i < visaPageCount; i++) {
    const chunk = projects.slice(i * STAMPS_PER_PAGE, (i + 1) * STAMPS_PER_PAGE);
    const scene = renderVisaPage(m, st, chunk, i * STAMPS_PER_PAGE, i + 1, visaPageCount);
    pages.push({
      id: 'passport-page-' + (i + 1),
      name: T(m, '年度护照 · 签证页 ' + (i + 1), 'Annual Passport · Visa Page ' + (i + 1)),
      w: scene.w,
      h: scene.h,
      svg: scene.toString(),
    });
  }
  return pages;
}
