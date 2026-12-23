// 贡献者：按贡献者看。每位提交者一行，条形按他的提交里各工具、没有 AI 记录、未确认分段。
// 收藏版保留单人署名，也能展示早期档案中只有行数的贡献者记录。
import { Scene, rect } from '../svg.ts';
import { styleProgress } from '../motion.ts';
import { materialEnter, materialOrder } from '../material-motion.ts';
import { capsulePeople } from './capsule.ts';
import { valueBar } from './value-bar.ts';
import type { Model, Agent } from '../data.ts';
import { pct, fmt } from '../data.ts';
import type { Style } from '../style.ts';
import { T, canvas, colorOf, range, summary, type PieceOpts } from './common.ts';

export function people(m: Model, st: Style, o: PieceOpts): Scene | null {
  if (st.id === 'capsule') return capsulePeople(m, o.t ?? 1);
  // Older archives have human contribution records but no per-committer breakdown.
  // Credit the recorded people directly without attributing any tool's work to them.
  if (st.separateAuthors && !m.authors.length && m.people.length) {
    const { s, c } = canvas(m, st, 1080, 224 + m.people.length * 74);
    const left = c.x + 50,
      right = c.x + c.w - 50;
    st.label(s, T(m, '贡献者', 'CONTRIBUTORS'), left, c.y + 52);
    st.title(s, m.project, left, c.y + 116, 52, 'start', { maxW: right - left });
    s.text(
      T(
        m,
        '归档记录了以下贡献者提交中没有 AI 线索的新增行。',
        'Added lines with no AI trace in these contributors’ commits.',
      ),
      left,
      c.y + 160,
      { font: st.f.body, size: 18, fill: st.c.soft, maxW: right - left },
    );
    m.people.forEach((p, i) => {
      const y = c.y + 194 + i * 74;
      materialEnter(
        s,
        st,
        styleProgress(st, o.t ?? 1, (i / m.people.length) * 0.4, 0.6 + (i / m.people.length) * 0.4),
        { x: left, y, w: right - left, h: 66 },
        () => {
          st.rule(s, left, y, right - left);
          s.text(p.name, left, y + 43, { font: st.f.body, size: 24, fill: st.c.ink, maxW: (right - left) * 0.65 });
          const count = T(m, fmt(p.lines) + ' 行', fmt(p.lines) + ' lines');
          st.num(s, count, right, y + 43, 24);
          s.hit(left, y, right - left, 66, { k: p.key, t: p.name, d: [count, T(m, '没有 AI 记录', 'No AI trace')] });
        },
      );
    });
    return s;
  }
  if (m.authors.length < (st.separateAuthors ? 1 : 2)) return null;
  const t = o.t ?? 1;
  const W = 1080,
    M = 34,
    P = 50,
    rowH = 96;
  const { s, c } = canvas(m, st, W, 190 + m.authors.length * rowH + 60, M);
  const x0 = c.x + P,
    x1 = c.x + c.w - P;
  st.label(s, T(m, '贡献者', 'CONTRIBUTORS'), x0, c.y + 58, { size: 13 });
  st.title(s, m.project || 'Untitled', x0, c.y + 122, 52, 'start', { maxW: x1 - x0 - 220 });
  st.label(s, range(m), x1, c.y + 58, { size: 12, anchor: 'end', fill: st.c.faint });
  const fill = (key: string) => {
    if (key === 'unattributed') return st.hatch(s);
    if (key === 'noai') return st.color('human', 0);
    const a = m.agents.find((x) => x.key === key) ?? m.rows.find((x) => x.key === key);
    return colorOf(st, a ?? ({ key, rank: 5, kind: 'agent' } as Agent));
  };
  // 条长按占全部新增行的比例，最长的那位占满一行
  const max = Math.max(...m.authors.map((a) => a.pct), 1e-9);
  let y = c.y + 196;
  m.authors.forEach((a, i) => {
    const order = materialOrder(st, i, m.authors.length);
    const k = styleProgress(st, t, order * 0.35, 0.6 + order * 0.35);
    // 先识别整位贡献者，再形成其贡献构成；名字和真值百分比是同一个阅读单元。
    materialEnter(
      s,
      st,
      styleProgress(st, t, order * 0.35, 0.3 + order * 0.35),
      { x: x0, y: y - 26, w: x1 - x0, h: 30 },
      () => {
        s.text(a.name, x0, y, { font: st.f.body, size: 22, fill: st.c.ink, maxW: (x1 - x0) * 0.62 });
        st.num(s, pct(a.pct), x1, y, 22, 'end');
      },
    );
    st.track(s, x0, y + 16, x1 - x0, 14);
    const bw = (x1 - x0) * (a.pct / max);
    let bx = x0;
    // 14px 的细条不是纸片大面；从基线形成厚度，始终保留各贡献段的真实水平长度。
    // 剪贴的单元则是整条已切好的纸条，绝不把线性比例削成斜角。
    const drawBar = () => {
      for (const p of a.parts) {
        const w = a.lines ? (bw * p.lines) / a.lines : 0;
        if (w > 0) s.add(rect(bx, y + 16, w, 14, { fill: fill(p.key) }));
        bx += w;
      }
    };
    const bar = { x: x0, y: y + 16, w: bw, h: 14 };
    if (['cutout', 'playbill'].includes(st.id)) materialEnter(s, st, k, bar, drawBar, 'paper');
    else valueBar(s, st, k, bar, 'x', drawBar);
    const parts = a.parts.map((p) => `${p.name} ${pct(p.pct)}`);
    materialEnter(
      s,
      st,
      styleProgress(st, t, 0.2 + order * 0.35, 0.65 + order * 0.35),
      { x: x0, y: y + 40, w: x1 - x0, h: 20 },
      () => {
        s.text(parts.join(' · '), x0, y + 56, {
          font: st.f.mono,
          size: 13,
          fill: st.c.soft,
          maxW: x1 - x0,
          overflow: 'clip',
        });
      },
    );
    s.hit(x0, y - 28, x1 - x0, rowH - 8, {
      k: a.key,
      t: a.name,
      d: [T(m, `${fmt(a.lines)} 行 · ${pct(a.pct)}`, `${fmt(a.lines)} lines · ${pct(a.pct)}`), ...parts],
    });
    y += rowH;
  });
  s.text(summary(m), x0, y + 12, { font: st.f.mono, size: 13, fill: st.c.soft });
  return s;
}
