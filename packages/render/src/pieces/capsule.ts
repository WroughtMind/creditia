import { type Agent, type Model, fmt, pct } from '../data.ts';
import { el, circle, path, rect, line, measure, fitSize, rng, hash, Scene, type FontSpec } from '../svg.ts';
import type { Box } from '../style.ts';
import {
  capsule as st,
  capsuleFont,
  candyType,
  glint,
  pink,
  sticker,
  vinyl,
  violet,
  yellow,
} from '../styles/capsule.ts';
import { materialEnter } from '../material-motion.ts';
import { phase } from '../motion.ts';
import { T, canvas, colorOf, range, tip } from './common.ts';

const { ink, soft, paper } = st.c;
const left = 78;
function text(
  s: Scene,
  value: string,
  x: number,
  y: number,
  size: number,
  width: number,
  font: FontSpec = st.f.body,
  fill = ink,
  anchor: 'start' | 'end' | 'middle' = 'start',
) {
  font = capsuleFont(value, font);
  return s.text(value, x, y, { font, fill, anchor, size: fitSize(value, font, size, width, 0, 0) });
}
function pop(s: Scene, t: number, start: number, b: Box, draw: () => void) {
  materialEnter(s, st, phase(t, start, start + 0.48), b, draw);
}
function tag(s: Scene, value: string, x: number, y: number, fill = ink) {
  const size = 15,
    width = measure(value, st.f.label, size, 0.035) + 28;
  s.add(rect(x, y, width, 30, { rx: 15, fill }));
  st.label(s, value, x + width / 2, y + 20, { anchor: 'middle', size, fill: fill === ink ? paper : ink });
  return width;
}

// The author table counts all lines in a person's commits. Older archives only identify
// lines credited directly to humans. These measures must never be combined or relabelled.
function authorCredits(m: Model) {
  const authors = m.authors.map((a) => ({
    key: a.key,
    name: a.me && m.sign ? m.sign : a.name,
    lead: a.me,
    lines: a.lines,
    parts: a.parts,
    commits: true,
  }));
  for (const p of m.people) {
    if (m.authors.some((a) => a.key === p.key || a.name === p.name)) continue;
    authors.push({
      key: p.key,
      name: p.key === 'people' ? T(m, '其他贡献者', 'Other contributors') : p.name,
      lead: false,
      lines: p.lines,
      parts: [],
      commits: false,
    });
  }
  if (m.sign && !authors.some((a) => a.lead || a.name === m.sign))
    authors.unshift({ key: 'human', name: m.sign, lead: true, lines: 0, parts: [], commits: false });
  return authors;
}
export const authorNames = (m: Model) =>
  authorCredits(m)
    .filter((a) => a.key !== 'people')
    .map((a) => a.name)
    .join(' / ');
const agents = (m: Model) => m.tools.flatMap((a) => a.members ?? [a]).filter((a) => a.kind === 'agent');
export const isHumanRow = (a: Agent) => a.kind === 'person' || a.kind === 'people';
export const isHumanKey = (k: string) => k === 'human' || k === 'people' || k.startsWith('h:');

// The full strip appears as one sticker. Each hit region follows the same final data boundaries.
function shareStrip(
  s: Scene,
  m: Model,
  rows: Agent[],
  x: number,
  y: number,
  width: number,
  h: number,
  hitHeight: number,
  t: number,
) {
  materialEnter(
    s,
    st,
    phase(t, 0.13, 0.68),
    { x, y, w: width, h },
    () => {
      let left = x;
      rows.forEach((a, i) => {
        const w = (width * a.pct) / 100;
        st.bar(s, left, y, Math.max(0, w - Math.min(2, w * 0.08)), h, colorOf(st, a), i);
        left += w;
      });
    },
    'data',
  );
  let left = x;
  for (const a of rows) {
    const w = (width * a.pct) / 100;
    s.hit(left, y - (hitHeight - h) / 2, w, hitHeight, tip(m, a));
    left += w;
  }
}

export function capsuleShare(m: Model, t: number) {
  const { s } = canvas(m, st, 1200, 550, 40, true);
  const tools = agents(m),
    authors = authorNames(m),
    right = 1120;
  const count = new Set(tools.flatMap((a) => a.models.map((q) => q.id))).size;
  tag(s, T(m, '项目概览', 'OVERVIEW'), left, 76);
  text(s, range(m), right, 96, 16, 430, st.f.mono, soft, 'end');
  pop(s, t, 0, { x: left, y: 119, w: 640, h: 231 }, () => {
    st.title(s, m.project || 'Untitled', left, 197, 86, 'start', { maxW: 630 });
    candyType(s, fmt(m.linesAdded), left, 329, 149, 'start', pink, 660);
    text(s, T(m, '行新增代码', 'lines of code added'), left + 4, 397, 30, 600, st.f.display);
  });
  pop(s, t, 0.12, { x: 770, y: 120, w: 336, h: 298 }, () => {
    const cx = 939,
      cy = 267;
    s.add(
      circle(cx, cy, 144, { fill: '#F2ECFF' }),
      circle(cx, cy, 132, { fill: 'none', stroke: '#BB9DE6', strokeWidth: 1, strokeDasharray: '2 7' }),
      el('ellipse', {
        cx,
        cy,
        rx: 177,
        ry: 63,
        transform: 'rotate(-24 939 267)',
        fill: 'none',
        stroke: violet,
        strokeWidth: 2.2,
      }),
    );
    sticker(s, 'asterisk', { x: 798, y: 130, w: 282, h: 276 });
    glint(s, 1092, 170, 24);
    glint(s, 778, 349, 16, '#D6C5FF');
  });
  const composition = agentComposition(m);
  if (composition.rows.length) {
    st.label(s, T(m, '工具占比', 'AI SHARE'), left, 446, { size: 15 });
    shareStrip(s, composition, composition.rows, left + 162, 427, right - left - 162, 25, 42, t);
  }
  const stats = [
    [T(m, '次提交', 'Commits'), fmt(m.commits)],
    [T(m, '个 AI 工具', 'AI tools'), fmt(tools.length)],
    [T(m, '个模型', 'Models'), fmt(count)],
  ];
  stats.forEach(([k, v], i) => {
    const x = left + i * 175;
    pop(s, t, 0.29 + i * 0.05, { x, y: 466, w: 153, h: 85 }, () => {
      candyType(s, v, x, 514, 47, 'start', violet, 145);
      text(s, k, x + 1, 550, 20, 155, st.f.body, soft);
      if (i === 1 || i === 2)
        s.hit(x, 467, 151, 90, {
          t: k,
          d: i === 1 ? tools.map((a) => a.name) : [...new Set(tools.flatMap((a) => a.models.map((q) => q.name)))],
        });
    });
  });
  pop(s, t, 0.5, { x: 665, y: 469, w: 456, h: 89 }, () => {
    if (authors) {
      st.label(s, T(m, '贡献者', 'CONTRIBUTORS'), right, 493, { anchor: 'end', size: 15 });
      text(s, authors, right, 542, 34, 433, st.f.display, ink, 'end');
    } else if (tools[0]) {
      st.label(s, T(m, '主要工具', 'LEADING TOOL'), right, 493, { anchor: 'end', size: 15 });
      text(s, tools[0].name, right, 542, 34, 433, st.f.display, ink, 'end');
    }
  });
  return s;
}

export function capsuleTier(m: Model, t: number) {
  const tools = agents(m),
    lead = tools[0];
  if (!lead) return null;
  const names = authorNames(m),
    right = 888;
  const toolHeight = (a: Agent) => 90 + a.models.length * 34;
  const footer = (names ? 54 : 0) + (m.unknown?.lines ? 34 : 0) + 66;
  const H = 353 + tools.reduce((h, a) => h + toolHeight(a), 0) + footer;
  const { s } = canvas(m, st, 964, H - 68);
  tag(s, T(m, '工具与模型', 'TOOLS & MODELS'), left, 64);
  text(s, m.project, right, 88, 21, 450, st.f.display, ink, 'end');
  const featured = { x: left, y: 120, w: right - left, h: 186 };
  vinyl(s, featured, '#F2EAFF', 30);
  pop(s, t, 0.05, featured, () => {
    sticker(s, 'one', { x: 108, y: 140, w: 108, h: 140 });
    st.mark(s, lead.key, 261, 170, 42);
    text(s, lead.name, 295, 183, 35, 495, st.f.display);
    candyType(s, pct(lead.pct), 238, 267, 83, 'start', violet, 403);
    text(s, T(m, '占全部新增行', 'of all added lines'), right - 28, 259, 18, 184, st.f.body, soft, 'end');
    s.hit(featured.x, featured.y, featured.w, featured.h, tip(m, lead));
  });
  let y = 344;
  tools.forEach((a, i) => {
    const y0 = y,
      h = toolHeight(a),
      col = colorOf(st, a);
    pop(s, t, 0.18 + (0.29 * i) / Math.max(1, tools.length - 1), { x: left, y: y0, w: right - left, h }, () => {
      st.mark(s, a.key, left + 18, y0 + 16, 33);
      text(s, a.name, left + 53, y0 + 25, 25, 480, st.f.display);
      text(s, T(m, `${fmt(a.lines)} 行`, `${fmt(a.lines)} lines`), right, y0 + 24, 20, 240, st.f.mono, soft, 'end');
      st.track(s, left + 52, y0 + 41, right - left - 52, 15);
      st.bar(s, left + 52, y0 + 41, ((right - left - 52) * a.pct) / 100, 15, col, i);
      s.hit(left, y0 - 6, right - left, 66, tip(m, a));
      a.models.forEach((q, j) => {
        const base = y0 + 85 + j * 34;
        s.add(circle(left + 59, base - 6, 4, { fill: col }));
        text(s, q.name, left + 77, base, 19, 498);
        text(s, pct(a.lines ? (q.lines / a.lines) * a.pct : 0), right, base, 18, 180, st.f.mono, soft, 'end');
        s.hit(left + 50, base - 22, right - left - 50, 32, {
          k: a.key + '/' + q.id,
          t: q.name,
          d: [a.name, T(m, `${fmt(q.lines)} 行`, `${fmt(q.lines)} lines`)],
        });
      });
    });
    y += h;
  });
  st.rule(s, left, y - 4, right - left);
  if (names) {
    st.label(s, T(m, '贡献者', 'CONTRIBUTORS'), left, y + 33, { size: 15 });
    text(s, names, right, y + 34, 21, 555, st.f.body, ink, 'end');
    y += 54;
  }
  if (m.unknown?.lines)
    text(
      s,
      T(m, `归属未确认的新增行　${fmt(m.unknown.lines)}`, `Unattributed additions   ${fmt(m.unknown.lines)} lines`),
      left,
      y + 23,
      16,
      right - left,
      st.f.body,
      soft,
    );
  return s;
}

// The violet stub and its project-seeded barcode follow the receipt's actual perforations.
export function capsuleReceipt(m: Model, t: number, items: { k: string; v: string }[]) {
  const W = 716,
    x = 56,
    right = W - x,
    w = right - x,
    inset = x + 37;
  const stubY = 353 + items.length * 46,
    H = stubY + 193;
  const s = new Scene(W, H);
  st.ground(s, { x: 0, y: 0, w: W, h: H }, m);
  const bottom = H - 48;
  let cut = `M${x} 70Q${x} 50 ${x + 20} 50H${right - 20}Q${right} 50 ${right} 70V${stubY - 12}a12 12 0 0 0 0 24V${bottom}`;
  for (let i = 1; i <= 30; i++) cut += `l${-w / 30} ${i % 2 ? -11 : 11}`;
  cut += `V${stubY + 12}a12 12 0 0 0 0 -24Z`;
  s.add(
    path(cut, { transform: 'translate(5 7)', fill: '#2A0B21', stroke: ink, strokeWidth: 2.5 }),
    path(cut, { fill: paper, stroke: ink, strokeWidth: 2.5 }),
  );
  const clipPath = s.url('ticket-cut', (id) => el('clipPath', { id }, path(cut)));
  s.add(rect(x + 1.5, stubY, w - 3, bottom - stubY, { fill: '#ECE2FF', clipPath }));
  tag(s, T(m, '投入小票', 'PROJECT RECEIPT'), inset, 80);
  text(s, m.project || 'Untitled', inset, 166, 54, w - 200, st.f.display);
  sticker(s, 'asterisk', { x: right - 118, y: 85, w: 76, h: 76 });
  pop(s, t, 0, { x: inset, y: 183, w: w - 75, h: 110 }, () => {
    const label = T(m, '次提交', 'commits'),
      lw = measure(label, st.f.display, 30);
    const nw = candyType(s, fmt(m.commits), inset, 266, 100, 'start', pink, w - 115 - lw);
    text(s, label, inset + nw + 20, 262, 30, lw + 2, st.f.display);
    text(s, range(m), inset + 2, 304, 18, w - 77, st.f.mono, soft);
  });
  st.rule(s, inset, 325, right - inset - 36);
  items.forEach((it, i) => {
    const y = 365 + i * 46;
    pop(s, t, 0.13 + (0.34 * i) / Math.max(1, items.length - 1), { x: inset, y: y - 30, w: w - 74, h: 40 }, () => {
      text(s, it.k, inset, y, 21, 211, st.f.body, soft);
      text(s, it.v, right - 37, y, 24, w - 295, st.f.mono, ink, 'end');
      s.hit(inset, y - 30, w - 74, 40, { t: it.k, d: [it.v] });
    });
  });
  s.add(line(x + 20, stubY, right - 20, stubY, { stroke: ink, strokeDasharray: '6 7', strokeWidth: 2 }));
  pop(s, t, 0.49, { x: inset, y: stubY + 12, w: w - 74, h: 106 }, () => {
    const random = rng(hash(m.project + m.commits + m.linesAdded));
    let bx = inset;
    while (bx < inset + 200) {
      const bw = 2 + Math.floor(random() * 4);
      s.add(rect(bx, stubY + 30, bw, 50, { fill: ink }));
      bx += bw + 2 + Math.floor(random() * 3);
    }
    text(s, m.project.toUpperCase() + '-' + m.commits, inset, stubY + 103, 15, 215, st.f.mono);
    st.label(s, T(m, '新增行数', 'LINES ADDED'), right - 36, stubY + 46, { anchor: 'end', size: 14 });
    candyType(s, fmt(m.linesAdded), right - 38, stubY + 99, 42, 'end', violet, w - 320);
  });
  return s;
}

export function capsulePeople(m: Model, t: number) {
  const people = authorCredits(m);
  if (!people.length) return null;
  const heights = people.map((a) => 128 + a.parts.length * 31);
  const W = 920,
    right = W - left;
  const { s } = canvas(m, st, W, 185 + heights.reduce((sum, n) => sum + n, 0));
  tag(s, T(m, '贡献记录', 'CONTRIBUTORS'), left, 66);
  text(s, m.project, right, 89, 18, 420, st.f.mono, soft, 'end');
  st.title(s, T(m, '贡献者', 'Contributors'), left, 161, 58, 'start', { maxW: right - left });
  let y = 199;
  people.forEach((a, i) => {
    const y0 = y,
      h = heights[i];
    pop(s, t, 0.05 + (0.4 * i) / Math.max(1, people.length - 1), { x: left, y: y0, w: right - left, h }, () => {
      vinyl(s, { x: left, y: y0, w: right - left, h: h - 22 }, i % 2 ? '#FFF0F6' : '#F0E8FF', 20, 3, 4);
      text(
        s,
        a.lead ? T(m, '维护者', 'MAINTAINER') : T(m, '贡献者', 'CONTRIBUTOR'),
        left + 22,
        y0 + 33,
        15,
        320,
        st.f.mono,
        soft,
      );
      text(s, a.name, left + 22, y0 + 81, 36, 375, st.f.display);
      if (a.lines) {
        text(
          s,
          a.commits ? T(m, '提交行数', 'lines in commits') : T(m, '记录行数', 'recorded lines'),
          right - 24,
          y0 + 34,
          16,
          298,
          st.f.body,
          soft,
          'end',
        );
        candyType(s, fmt(a.lines), right - 24, y0 + 81, 43, 'end', violet, 290);
      }
      a.parts.forEach((part, j) => {
        const base = y0 + 112 + j * 31;
        text(s, part.name, left + 25, base, 17, 410);
        text(s, fmt(part.lines), right - 25, base, 17, 170, st.f.mono, soft, 'end');
      });
    });
    s.hit(left, y0, right - left, h - 22, {
      k: a.key,
      t: a.name,
      d: [fmt(a.lines), ...a.parts.map((p) => p.name + '  ' + fmt(p.lines))],
    });
    y += h;
  });
  return s;
}

export function capsuleRoll(
  m: Model,
  t: number,
  sections: { head: string; credits: { name: string; key?: string }[] }[],
) {
  const people = authorCredits(m),
    tools = agents(m);
  const W = 976,
    right = W - left;
  const rolesY = (people.length ? 353 : 275) + people.length * 47;
  const creditsY = rolesY + tools.reduce((h, a) => h + 62 + a.models.length * 29, 0);
  const rightColumn = left + 250,
    nameWidth = right - rightColumn;
  const linesOf = (items: string[], font: FontSpec, size: number, width: number) => {
    const rows: string[] = [];
    for (const value of items) {
      const last = rows.at(-1),
        combined = last ? last + ' / ' + value : value;
      if (last && measure(combined, font, size) <= width) rows[rows.length - 1] = combined;
      else rows.push(value);
    }
    return rows;
  };
  const duties = sections.map((sc) => {
    const heads = linesOf(sc.head.split(' · '), st.f.mono, 17, rightColumn - left - 36);
    const toolNames = sc.credits.filter((c) => !c.key || !isHumanKey(c.key)).map((c) => c.name);
    const humans = sc.credits
      .filter((c) => c.key && isHumanKey(c.key))
      .map((c) => people.find((p) => p.key === c.key)?.name ?? c.name);
    const names = linesOf(toolNames, st.f.body, 20, nameWidth);
    if (humans.length) names.push(...linesOf(humans, st.f.body, 20, nameWidth));
    return { heads, names, height: Math.max(heads.length, names.length) * 30 + 20 };
  });
  const { s } = canvas(m, st, W, creditsY + duties.reduce((n, duty) => n + duty.height, 0) + 38);
  tag(s, T(m, '片尾名单', 'END CREDITS'), left, 68);
  text(s, range(m), right, 91, 16, 480, st.f.mono, soft, 'end');
  pop(s, t, 0, { x: left, y: 108, w: right - left, h: 153 }, () => {
    candyType(s, m.project || 'Untitled', left, 226, 104, 'start', pink, right - left - 224);
    sticker(s, 'crown', { x: right - 183, y: 111, w: 177, h: 125 });
    glint(s, right - 197, 152, 15);
  });
  if (people.length) {
    vinyl(s, { x: left, y: 267, w: right - left, h: 29 + people.length * 47 }, yellow, 19, 3, 4);
    st.label(s, T(m, '贡献者', 'CONTRIBUTORS'), left + 22, 311, { size: 16, fill: ink });
    people.forEach((a, i) => {
      const base = 317 + i * 47;
      text(s, a.name, left + 231, base, 32, 324, st.f.display);
      text(
        s,
        a.lead ? T(m, '维护者', 'Maintainer') : T(m, '贡献者', 'Contributor'),
        right - 22,
        base - 2,
        18,
        170,
        st.f.body,
        ink,
        'end',
      );
    });
  }
  let y = rolesY;
  st.label(s, T(m, '工具与模型', 'TOOLS & MODELS'), left, y - 9, { size: 16 });
  st.label(s, T(m, '新增行数', 'LINES ADDED'), right, y - 9, { size: 15, anchor: 'end' });
  tools.forEach((a, i) => {
    const y0 = y,
      h = 62 + a.models.length * 29;
    pop(s, t, 0.12 + (i / Math.max(1, tools.length - 1)) * 0.34, { x: left, y: y0, w: right - left, h }, () => {
      st.mark(s, a.key, left + 24, y0 + 39, 44);
      text(s, a.name, left + 72, y0 + 51, 33, right - left - 230, st.f.display);
      text(s, fmt(a.lines), right, y0 + 47, 24, 170, st.f.mono, soft, 'end');
      a.models.forEach((q, j) => {
        text(s, q.name, left + 74, y0 + 84 + j * 29, 20, right - left - 120);
      });
      s.hit(left, y0 + 10, right - left, h - 3, tip(m, a));
    });
    y += h;
  });
  st.rule(s, left, y + 18, right - left);
  y += 60;
  for (const duty of duties) {
    duty.heads.forEach((head, i) => {
      text(s, head, left, y + i * 30, 17, rightColumn - left - 36, st.f.mono, soft);
    });
    duty.names.forEach((name, i) => {
      text(s, name, rightColumn, y + i * 30, 20, nameWidth);
    });
    y += duty.height;
  }
  return s;
}

export function capsuleBadge(m: Model, variant: string, t: number) {
  const lead = m.agents.find((a) => a.kind === 'agent' && a.lines > 0);
  if (!lead) return null;
  const name = lead.name,
    value = pct(lead.pct);
  if (variant === 'emblem') {
    const S = 320,
      s = new Scene(S, S),
      center = S / 2;
    s.bg = '#FAFAFA';
    const points =
      Array.from({ length: 120 }, (_, i) => {
        const angle = (2 * Math.PI * i) / 120 - Math.PI / 2,
          radius = 145 + 6 * Math.cos(12 * angle);
        return `${i ? 'L' : 'M'}${(center + Math.cos(angle) * radius).toFixed(2)} ${(center - 3 + Math.sin(angle) * radius).toFixed(2)}`;
      }).join('') + 'Z';
    s.add(
      path(points, { transform: 'translate(3 6)', fill: ink, stroke: ink, strokeWidth: 3 }),
      path(points, { fill: yellow, stroke: ink, strokeWidth: 2.5 }),
      circle(center, center - 3, 127, { fill: paper, stroke: ink, strokeWidth: 2 }),
    );
    pop(s, t, 0.02, { x: 104, y: 38, w: 112, h: 68 }, () => sticker(s, 'crown', { x: 107, y: 42, w: 106, h: 64 }));
    text(s, m.project, center, 136, 21, 198, st.f.display, soft, 'middle');
    pop(s, t, 0.16, { x: 43, y: 148, w: 234, h: 65 }, () => candyType(s, value, center, 195, 60, 'middle', pink, 220));
    const labelW = Math.min(145, measure(name, st.f.body, 19)),
      start = center - (labelW + 30) / 2;
    st.mark(s, lead.key, start + 11, 224, 23);
    text(s, name, start + 32, 231, 19, labelW);
    text(s, T(m, '占全部新增行', 'of all added lines'), center, 256, 13, 170, st.f.mono, soft, 'middle');
    glint(s, 65, 125, 10);
    glint(s, 255, 122, 12, '#E1CFFF');
    if (t > 0.16) s.hit(38, 35, 244, 241, tip(m, lead));
    return s;
  }
  const composition = agentComposition(m);
  const list = (variant === 'split' ? composition.tools : composition.rows).slice(0, variant === 'flat' ? 2 : 3);
  const W = variant === 'flat' ? 540 : 620,
    H = variant === 'flat' ? 78 : variant === 'split' ? 152 + 23 * Math.max(...list.map((a) => a.models.length)) : 142;
  const s = new Scene(W, H);
  vinyl(s, { x: 4, y: 4, w: W - 14, h: H - 15 }, paper, 24, 4, 6);
  const tagW = tag(s, T(m, '工具占比', 'AI SHARE'), 20, variant === 'flat' ? 24 : 13, yellow);
  if (variant !== 'flat')
    shareStrip(s, composition, variant === 'split' ? composition.tools : composition.rows, 24, 56, W - 53, 14, 26, t);
  const x0 = variant === 'flat' ? 34 + tagW : 24,
    rowY = variant === 'flat' ? 44 : 104,
    cw = (W - x0 - 22) / list.length;
  list.forEach((a, i) => {
    const x = x0 + cw * i;
    pop(s, t, 0.05 + i * 0.15, { x, y: rowY - 28, w: cw, h: H - rowY }, () => {
      st.mark(s, a.key, x + 10, rowY - 6, 21);
      text(s, a.name, x + 26, rowY, 16, cw - 92);
      text(s, pct(a.pct), x + cw - 9, rowY, 16, 57, st.f.mono, '#9D0751', 'end');
      if (variant === 'split')
        a.models.forEach((q, j) => {
          text(s, q.name, x, rowY + 36 + j * 23, 15, cw - 15, st.f.body, soft);
        });
      s.hit(x, rowY - 21, cw - 6, H - rowY + 9, tip(m, a));
    });
  });
  return s;
}

// Ring and waffle are distributions of AI-attributed lines. The denominators, totals and
// nested model shares all change together; the original archive model is never mutated.
export function agentComposition(m: Model): Model {
  const total = m.agents.filter((a) => a.kind === 'agent').reduce((n, a) => n + a.lines, 0);
  const normalize = (rows: Agent[]) =>
    rows.flatMap((a) => {
      const members = (a.members ?? [a]).filter((q) => q.kind === 'agent' && q.lines > 0);
      if (!members.length) return [];
      const lines = members.reduce((sum, q) => sum + q.lines, 0);
      return [{ ...a, lines, pct: total ? (lines * 100) / total : 0, ...(a.members ? { members } : {}) }];
    });
  return { ...m, linesAdded: total, rows: normalize(m.rows), tools: normalize(m.tools) };
}

export function capsuleByline(m: Model, models: boolean, t: number) {
  const tools = agents(m),
    lead = models
      ? tools
          .flatMap((a) => a.models.map((q) => ({ a, name: q.name, lines: q.lines })))
          .sort((a, b) => b.lines - a.lines)[0]
      : undefined;
  const a = lead?.a ?? m.agents.find((q) => q.kind === 'agent');
  if (!a) return null;
  const s = new Scene(1200, 120);
  st.strip!(s, { x: 0, y: 0, w: s.w, h: s.h }, m, { x: 935, y: 20, w: 208, h: 80 });
  st.title(s, m.project || 'Untitled', 37, 75, 36, 'start', { maxW: 242 });
  s.add(line(312, 31, 312, 86, { stroke: '#C6BDD1', strokeWidth: 2 }));
  pop(s, t, 0.04, { x: 340, y: 24, w: 550, h: 76 }, () => {
    st.mark(s, a.key, 361, 58, 37);
    st.label(
      s,
      lead ? T(m, '新增行最多的模型', 'TOP MODEL BY ADDED LINES') : T(m, '新增行最多的工具', 'TOP TOOL BY ADDED LINES'),
      399,
      49,
      { size: 14 },
    );
    text(s, lead?.name ?? a.name, 399, 84, 29, 491, st.f.display);
    s.hit(336, 23, 570, 75, tip(m, a));
  });
  pop(s, t, 0.32, { x: 925, y: 24, w: 237, h: 76 }, () => {
    candyType(s, fmt(lead?.lines ?? a.lines), 1155, 69, 39, 'end', pink, 222);
    st.label(s, T(m, '行新增代码', 'LINES ADDED'), 1156, 92, { size: 14, anchor: 'end' });
  });
  return s;
}
