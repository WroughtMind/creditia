// 接力图谱：直接消费 files[].runs，呈现核心文件的多模型交替接力 DNA 条码、两两接力矩阵与全局接力统计。
import { Scene, rect, clip, measure, mix, r, type FontSpec } from '../svg.ts';
import type { Model, Agent } from '../data.ts';
import { fmt, nameOf, pct0 } from '../data.ts';
import type { Style } from '../style.ts';
import { T, canvas, colorOf, fillOf, keyRank, tip, type PieceOpts } from './common.ts';
import { styleProgress, reveal } from '../motion.ts';
import { materialEnter, materialOrder } from '../material-motion.ts';

const MAX_FILES = 10;
const MAX_MATRIX = 5;
const MIN_SEG_PX = 1.4;

export interface RelayFile {
  path: string;
  lines: number;
  segs: [string, number][];
  switches: number;
  keys: string[];
  by: Map<string, number>;
}

export interface RelaySummary {
  files: RelayFile[];
  totalFiles: number;
  totalSwitches: number;
  peakSegs: number;
  participants: string[];
  pairs: Map<string, number>;
  topPairs: { a: string; b: string; count: number }[];
}

function agentOfKey(m: Model, k: string): Agent | undefined {
  return m.rows.find((a) => a.key === k) ?? m.all.find((a) => a.key === k);
}

function labelOfKey(m: Model, k: string): string {
  const a = agentOfKey(m, k);
  if (a) return a.name;
  if (k === 'human') return nameOf('human', m.lang);
  if (k === 'unattributed') return nameOf('unattributed', m.lang);
  if (k === 'noai') return nameOf('noai', m.lang);
  return nameOf(k, m.lang);
}

function paintOfKey(s: Scene, st: Style, m: Model, k: string): string {
  const a = agentOfKey(m, k);
  if (a) return fillOf(s, st, a);
  if (k === 'unattributed') return st.hatch(s);
  if (k === 'noai') return st.c.faint;
  if (k === 'human') return st.color('human', 0);
  return colorOf(st, { key: k, rank: 5, kind: 'agent', shade: 0 } as Agent);
}

function solidColorOfKey(st: Style, m: Model, k: string): string {
  const a = agentOfKey(m, k);
  if (a) return colorOf(st, a);
  if (k === 'unattributed' || k === 'noai') return st.c.faint;
  if (k === 'human') return st.color('human', 0);
  return colorOf(st, { key: k, rank: 5, kind: 'agent', shade: 0 } as Agent);
}

/** 截断文件路径时尽量保留尾部文件名。 */
function clipPath(p: string, font: FontSpec, size: number, maxW: number): string {
  if (measure(p, font, size) <= maxW) return p;
  const parts = p.split('/');
  if (parts.length > 1) {
    const tail = parts[parts.length - 1];
    const prefix = '…/';
    if (measure(prefix + tail, font, size) <= maxW) {
      let cur = tail;
      for (let i = parts.length - 2; i >= 0; i--) {
        const next = `${parts[i]}/${cur}`;
        if (measure(prefix + next, font, size) <= maxW) cur = next;
        else break;
      }
      return prefix + cur;
    }
  }
  return clip(p, font, size, maxW);
}

/** 从 Model.files[].runs 汇总真实交替接力数据；无多方交替时返回 null。 */
export function analyzeRelay(m: Model): RelaySummary | null {
  const files: RelayFile[] = [];
  const pairs = new Map<string, number>();
  const partyHits = new Map<string, number>();
  let totalSwitches = 0;
  let peakSegs = 0;

  for (const f of m.files) {
    if (!f.runs?.length) continue;
    const segs: [string, number][] = [];
    for (const [k, v] of f.runs) {
      if (!k || v <= 0) continue;
      if (segs.length && segs[segs.length - 1][0] === k) segs[segs.length - 1][1] += v;
      else segs.push([k, v]);
    }
    if (segs.length < 2) continue;
    const by = new Map<string, number>();
    let segLines = 0;
    for (const [k, v] of segs) {
      by.set(k, (by.get(k) ?? 0) + v);
      segLines += v;
    }
    const switches = segs.length - 1;
    totalSwitches += switches;
    if (segs.length > peakSegs) peakSegs = segs.length;
    for (let i = 0; i < switches; i++) {
      const a = segs[i][0], b = segs[i + 1][0];
      if (a === b) continue;
      const [lo, hi] = a < b ? [a, b] : [b, a];
      const pk = `${lo}\0${hi}`;
      pairs.set(pk, (pairs.get(pk) ?? 0) + 1);
      partyHits.set(a, (partyHits.get(a) ?? 0) + 1);
      partyHits.set(b, (partyHits.get(b) ?? 0) + 1);
    }
    const keys = [...by.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
    files.push({ path: f.path || T(m, '未命名文件', 'untitled'), lines: f.lines || segLines, segs, switches, keys, by });
  }

  if (!files.length) return null;
  files.sort((a, b) => b.switches - a.switches || b.keys.length - a.keys.length || b.lines - a.lines);

  const participants = [...partyHits.entries()]
    .sort((a, b) => b[1] - a[1] || keyRank(m, a[0]) - keyRank(m, b[0]))
    .map(([k]) => k);

  const topPairs = [...pairs.entries()]
    .map(([pk, count]) => {
      const [a, b] = pk.split('\0');
      return { a, b, count };
    })
    .sort((x, y) => y.count - x.count);

  return {
    files,
    totalFiles: m.files.filter((f) => f.lines > 0).length,
    totalSwitches,
    peakSegs,
    participants,
    pairs,
    topPairs,
  };
}

/**
 * 将真实 runs 转为条码片段：保留交替序列，仅当极长文件的单段宽度小于最小像素阈值时做最小像素宽度合并，
 * 不退化为固定步长众数抽样。
 */
function barcodeSlices(segs: [string, number][], barW: number): { key: string; x: number; w: number }[] {
  const total = segs.reduce((sum, [, n]) => sum + n, 0) || 1;
  const out: { key: string; x: number; w: number }[] = [];
  let cursor = 0;
  let pendingStart = 0;
  let pendingW = 0;
  let pendingVotes = new Map<string, number>();

  const flushPending = () => {
    if (pendingW <= 0) return;
    let bestKey = '';
    let bestVal = -1;
    for (const [k, v] of pendingVotes) {
      if (v > bestVal) { bestVal = v; bestKey = k; }
    }
    if (bestKey) out.push({ key: bestKey, x: pendingStart, w: pendingW });
    pendingW = 0;
    pendingVotes = new Map();
  };

  for (const [key, n] of segs) {
    const w = (n / total) * barW;
    if (w >= MIN_SEG_PX) {
      flushPending();
      out.push({ key, x: cursor, w });
    } else {
      if (pendingW === 0) pendingStart = cursor;
      pendingW += w;
      pendingVotes.set(key, (pendingVotes.get(key) ?? 0) + n);
      if (pendingW >= MIN_SEG_PX) flushPending();
    }
    cursor += w;
  }
  flushPending();
  return out;
}

export function relay(m: Model, st: Style, o: PieceOpts): Scene | null {
  const data = analyzeRelay(m);
  if (!data) return null;

  const t = o.t ?? 1;
  const shown = data.files.slice(0, MAX_FILES);
  const matrixKeys = data.participants.slice(0, MAX_MATRIX);
  const kCount = matrixKeys.length;
  const cellSize = 36;
  const matrixH = kCount >= 2 ? 42 + kCount * cellSize + 36 : 100;
  const rowH = 54;
  const listH = shown.length * rowH;
  const W = 1200;
  const innerH = 158 + listH + 34 + matrixH + 56;

  const { s, c } = canvas(m, st, W, innerH, 34);
  const x0 = c.x + 50;
  const x1 = c.x + c.w - 50;
  const pw = x1 - x0;
  const hx0 = Math.max(x0, c.x + (c.corner ?? 0) + 14);
  const hx1 = Math.min(x1, c.x + c.w - (c.corner ?? 0) - 14);

  // 表头
  const headK = styleProgress(st, t, 0, 0.25);
  materialEnter(s, st, headK, { x: hx0, y: c.y + 34, w: hx1 - hx0, h: 98 }, () => {
    st.label(s, T(m, '多模型接力图谱', 'MODEL RELAY'), hx0, c.y + 56, { size: 13 });
    st.title(s, T(m, '代码交替接力序列', 'Code relay sequences'), hx0, c.y + 112, 38, 'start', { maxW: (hx1 - hx0) * 0.62 });
    st.label(s, m.project || 'Untitled', hx1, c.y + 56, { anchor: 'end', size: 13, fill: st.c.faint, maxW: (hx1 - hx0) * 0.34 });
    st.num(s, fmt(data.totalSwitches), hx1, c.y + 104, 34, 'end');
    st.label(
      s,
      T(m, `次接力 · ${data.files.length} 个共写文件`, `HANDOFFS · ${data.files.length} RELAYED FILES`),
      hx1,
      c.y + 126,
      { anchor: 'end', size: 12, fill: st.c.soft, maxW: (hx1 - hx0) * 0.38 },
    );
  }, 'title');

  // DNA 交织条码区
  const labelColW = 300;
  const barX = x0 + labelColW + 20;
  const barW = x1 - barX;
  const barH = 22;
  const listY = c.y + 154;

  shown.forEach((f, i) => {
    const y = listY + i * rowH;
    const order = materialOrder(st, i, shown.length);
    const labelK = styleProgress(st, t, order * 0.35, 0.28 + order * 0.35);
    const barK = styleProgress(st, t, 0.08 + order * 0.42, 0.48 + order * 0.42);
    const totalSegLines = f.segs.reduce((sum, [, n]) => sum + n, 0) || 1;
    const slices = barcodeSlices(f.segs, barW);

    materialEnter(s, st, labelK, { x: x0, y, w: labelColW, h: rowH - 6 }, () => {
      const displayPath = clipPath(f.path, st.f.mono, 14, labelColW);
      s.text(displayPath, x0, y + 20, { font: st.f.mono, size: 14, fill: st.c.ink, maxW: labelColW, overflow: 'clip' });
      const sub = T(
        m,
        `${fmt(f.segs.length)} 段 · ${f.keys.length} 方 · ${fmt(f.lines)} 行`,
        `${fmt(f.segs.length)} runs · ${f.keys.length} parties · ${fmt(f.lines)} lines`,
      );
      s.text(sub, x0, y + 40, { font: st.f.body, size: 12, fill: st.c.soft, maxW: labelColW, overflow: 'clip' });
    }, 'content');

    const barY = y + 11;
    reveal(s, barK, { x: barX, y: barY - 2, w: barW, h: barH + 4 }, 'right', () => {
      st.track(s, barX, barY, barW, barH);
      for (const sl of slices) {
        const fill = paintOfKey(s, st, m, sl.key);
        const rw = Math.max(0.8, sl.w);
        if (st.tile && rw >= 3) st.tile(s, barX + sl.x, barY, rw, barH, fill);
        else s.add(rect(barX + sl.x, barY, rw, barH, { fill }));
      }
      // 细框线让浅色段落与底板区分清晰
      s.add(rect(barX, barY, barW, barH, { fill: 'none', stroke: st.c.line, strokeWidth: 0.8, rx: Math.min(st.radius, 3) }));
    });

    if (i < shown.length - 1) st.rule(s, x0, y + rowH - 3, pw, 'thin');

    const topShares = [...f.by.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([k, v]) => `${labelOfKey(m, k)} ${pct0((v / totalSegLines) * 100)}`);
    s.hit(x0, y, pw, rowH - 4, {
      k: f.keys[0],
      t: f.path,
      d: [
        T(m, `${fmt(f.segs.length)} 段交替（${fmt(f.switches)} 次接力） · ${fmt(f.lines)} 行`, `${fmt(f.segs.length)} runs (${fmt(f.switches)} handoffs) · ${fmt(f.lines)} lines`),
        ...topShares,
      ],
    });
  });

  // 底部：两两接力矩阵 + 高频接力对与图例
  const footY = listY + listH + 22;
  st.rule(s, x0, footY, pw, 'orn');
  const matY = footY + 26;
  const matK = styleProgress(st, t, 0.52, 0.96);

  // 左侧：两两接力频次矩阵
  const nameW = 148;
  const matGridX = x0 + nameW + 10;
  const matGridY = matY + 28;
  const maxPairCount = Math.max(1, ...data.topPairs.map((p) => p.count));

  materialEnter(s, st, matK, { x: x0, y: matY - 6, w: pw, h: matrixH + 10 }, () => {
    st.label(s, T(m, '两两接力矩阵', 'PAIRWISE HANDOFF MATRIX'), x0, matY + 10, { size: 12 });

    if (kCount >= 2) {
      matrixKeys.forEach((rk, ri) => {
        const ry = matGridY + ri * cellSize;
        const rName = clip(labelOfKey(m, rk), st.f.body, 12, nameW - 18);
        s.add(rect(x0, ry + 11, 10, 10, { fill: paintOfKey(s, st, m, rk), rx: 2 }));
        s.text(rName, x0 + 16, ry + 20, { font: st.f.body, size: 12, fill: st.c.ink, maxW: nameW - 18, overflow: 'clip' });

        // 列标：用序号与色块对应左侧行标，避免旋转文字或窄列溢出
        const cx = matGridX + ri * cellSize;
        s.add(rect(cx + cellSize / 2 - 5, matGridY - 15, 10, 10, { fill: paintOfKey(s, st, m, rk), rx: 2 }));

        matrixKeys.forEach((ck, ci) => {
          const cellX = matGridX + ci * cellSize;
          if (ri === ci) {
            s.add(rect(cellX + 2, ry + 2, cellSize - 4, cellSize - 4, { fill: st.c.line, opacity: 0.35, rx: Math.min(st.radius, 4) }));
            return;
          }
          const [lo, hi] = rk < ck ? [rk, ck] : [ck, rk];
          const count = data.pairs.get(`${lo}\0${hi}`) ?? 0;
          const ratio = count / maxPairCount;
          const baseColor = solidColorOfKey(st, m, rk);
          const bg = count > 0 ? mix(st.c.paper, baseColor, 0.18 + ratio * 0.62) : mix(st.c.paper, st.c.line, 0.35);
          s.add(rect(cellX + 2, ry + 2, cellSize - 4, cellSize - 4, { fill: bg, stroke: st.c.line, strokeWidth: 0.6, rx: Math.min(st.radius, 4) }));
          if (count > 0) {
            const txtColor = st.on(bg);
            const label = count >= 1000 ? `${(count / 1000).toFixed(1)}k` : String(count);
            s.text(label, cellX + cellSize / 2, ry + cellSize / 2, { font: st.f.num, size: 11, fill: txtColor, anchor: 'middle', base: 'middle', maxW: cellSize - 6 });
            s.hit(cellX + 2, ry + 2, cellSize - 4, cellSize - 4, {
              k: rk,
              t: `${labelOfKey(m, rk)} ↔ ${labelOfKey(m, ck)}`,
              d: [T(m, `${fmt(count)} 次直接交替接力`, `${fmt(count)} direct handoffs`)],
            });
          }
        });
      });
    }

    // 右侧：高频接力对 + 全局统计摘要
    const rightX = Math.max(matGridX + kCount * cellSize + 44, x0 + pw * 0.44);
    const rightW = x1 - rightX;
    st.label(s, T(m, '高频接力组合', 'TOP HANDOFF PAIRS'), rightX, matY + 10, { size: 12 });

    const topShow = data.topPairs.slice(0, 4);
    topShow.forEach((pair, idx) => {
      const py = matGridY + idx * 36;
      const aName = labelOfKey(m, pair.a);
      const bName = labelOfKey(m, pair.b);
      const titleText = clip(`${aName} / ${bName}`, st.f.body, 13, rightW - 70);
      s.add(rect(rightX, py + 2, 9, 9, { fill: paintOfKey(s, st, m, pair.a), rx: 2 }));
      s.add(rect(rightX + 12, py + 2, 9, 9, { fill: paintOfKey(s, st, m, pair.b), rx: 2 }));
      s.text(titleText, rightX + 28, py + 11, { font: st.f.body, size: 13, fill: st.c.ink, maxW: rightW - 96, overflow: 'clip' });
      st.num(s, fmt(pair.count), x1, py + 11, 13, 'end');
      const bw = Math.max(4, (pair.count / maxPairCount) * (rightW - 28));
      st.track(s, rightX + 28, py + 18, rightW - 28, 6);
      st.bar(s, rightX + 28, py + 18, bw, 6, solidColorOfKey(st, m, pair.a), idx);
      s.hit(rightX, py - 2, rightW, 30, {
        k: pair.a,
        t: `${aName} ↔ ${bName}`,
        d: [T(m, `${fmt(pair.count)} 次交替接力`, `${fmt(pair.count)} handoffs`)],
      });
    });

    // 全局底部汇总说明
    const restCount = Math.max(0, data.files.length - shown.length);
    const summaryText = T(
      m,
      `共 ${data.files.length}/${data.totalFiles} 个文件存在接力 · 最高单文件 ${fmt(data.peakSegs)} 段${restCount ? ` · 另有 ${restCount} 个接力文件未展开` : ''}`,
      `${data.files.length}/${data.totalFiles} files relayed · peak ${fmt(data.peakSegs)} runs${restCount ? ` · +${restCount} more relayed files` : ''}`,
    );
    s.text(summaryText, hx0, c.y + c.h - 24, { font: st.f.body, size: 13, fill: st.c.faint, maxW: hx1 - hx0, overflow: 'clip' });
  }, 'data');

  // 参与者图例（点击/悬停高亮）
  const legY = matGridY + Math.max(kCount, 1) * cellSize + 14;
  let lx = hx0;
  for (const k of data.participants.slice(0, 6)) {
    const a = agentOfKey(m, k);
    const label = labelOfKey(m, k);
    const tw = measure(label, st.f.body, 13);
    if (lx + tw + 34 > hx1) break;
    s.add(rect(lx, legY - 9, 11, 11, { fill: paintOfKey(s, st, m, k), rx: Math.min(3, st.radius) }));
    s.text(label, lx + 17, legY + 1, { font: st.f.body, size: 13, fill: st.c.soft });
    s.hit(lx - 2, legY - 14, tw + 24, 22, a ? tip(m, a) : { k, t: label });
    lx += tw + 34;
  }

  return s;
}
