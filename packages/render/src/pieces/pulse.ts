// 并发算力心电图：瞬时并行路数波形、Token 密度热力与 AI 审阅脉冲节点。
import { Scene, rect, line, path, circle, el, r, mix, measure } from '../svg.ts';
import { styleProgress } from '../motion.ts';
import { materialReveal, materialEnter } from '../material-motion.ts';
import type { Model } from '../data.ts';
import { fmt, compact, tzOf } from '../data.ts';
import type { Style } from '../style.ts';
import { T, canvas, plateCorner, sign, type PieceOpts } from './common.ts';

function formatTokens(m: Model, tokens: number): string {
  if (m.lang === 'zh' && tokens >= 1e8) return `${(tokens / 1e8).toFixed(2)} 亿`;
  if (m.lang === 'zh' && tokens >= 1e4) return `${(tokens / 1e4).toFixed(1)} 万`;
  if (tokens >= 1e9) return `${(tokens / 1e9).toFixed(2)}B`;
  return compact(tokens);
}

function dayLabel(ts: number, off: number): string {
  return new Date((ts + off) * 1000).toISOString().slice(0, 10);
}

function timeLabel(ts: number, off: number): string {
  return new Date((ts + off) * 1000).toISOString().slice(5, 16).replace('T', ' ');
}

export function pulse(m: Model, st: Style, o: PieceOpts): Scene | null {
  const ss = m.timeline
    .filter((x) => x.start > 0 && x.end > 0)
    .map((x) => (x.end < x.start ? { ...x, end: x.start } : x));
  if (ss.length < 3) return null;

  const t = o.t ?? 1;
  const W = 1400;
  const off = tzOf(m.raw);
  const t0 = Math.min(...ss.map((x) => x.start));
  const t1 = Math.max(...ss.map((x) => x.end));
  const span = Math.max(1, t1 - t0);

  const corner = plateCorner(st, W);
  const kpiH = 92;
  const plotH = 340;
  const innerH = 170 + kpiH + 34 + plotH + 74 + Math.max(0, corner - 12);
  const { s, c } = canvas(m, st, W, innerH, 34);

  const x0 = c.x + 50;
  const x1 = c.x + c.w - 50;
  const hx0 = Math.max(x0, c.x + (c.corner ?? 0) + 14);
  const hx1 = Math.min(x1, c.x + c.w - (c.corner ?? 0) - 14);
  const headW = hx1 - hx0;

  // 表头
  materialEnter(s, st, styleProgress(st, t, 0, 0.25), { x: hx0, y: c.y + 34, w: headW, h: 98 }, () => {
    st.label(s, T(m, '算力脉冲', 'CONCURRENCY PULSE'), hx0, c.y + 56, { size: 13, fill: st.c.accent });
    st.label(s, m.project, hx1, c.y + 56, { anchor: 'end', size: 13, fill: st.c.faint, maxW: headW * 0.4 });
    st.title(s, T(m, '并发算力心电图', 'Concurrency Pulse'), hx0, c.y + 114, 42, 'start', { maxW: headW });
  }, 'title');

  // 顶部核心指标条
  const cc = m.concurrency;
  const totalTokens = m.tokens || cc.totalTokens;
  const reviewSessions = ss.filter((x) => x.review);
  const reviewCount = Math.max(reviewSessions.length, m.hand.agentReviews);
  const kpis: { v: string; k: string; tip: string[] }[] = [
    {
      v: `${cc.peak}×`,
      k: T(m, '峰值并行路数', 'Peak parallel'),
      tip: [T(m, `最高同时运行 ${cc.peak} 路会话`, `Up to ${cc.peak} concurrent sessions`), ...(cc.peakTs ? [timeLabel(cc.peakTs, off)] : [])],
    },
    {
      v: fmt(cc.overlaps),
      k: T(m, '对并发重叠', 'Overlapping pairs'),
      tip: [T(m, `${fmt(ss.length)} 个会话间共有 ${fmt(cc.overlaps)} 对时间重叠`, `${fmt(cc.overlaps)} overlapping session pairs across ${fmt(ss.length)} sessions`)],
    },
    ...(totalTokens > 0 ? [{
      v: formatTokens(m, totalTokens),
      k: T(m, 'Token 消耗', 'Tokens spent'),
      tip: [T(m, `累计消耗 ${fmt(totalTokens)} Token`, `${fmt(totalTokens)} total tokens`)],
    }] : []),
    ...(reviewCount > 0 ? [{
      v: fmt(reviewCount),
      k: T(m, '次 AI 审阅', 'AI reviews'),
      tip: [T(m, `共触发 ${fmt(reviewCount)} 次 AI 审阅脉冲`, `${fmt(reviewCount)} AI review pulses recorded`)],
    }] : []),
  ];

  const kpiY = c.y + 150;
  const kw = (x1 - x0) / Math.max(1, kpis.length);
  kpis.forEach((item, i) => {
    const kx = x0 + i * kw;
    const start = 0.08 + i * 0.08;
    materialEnter(s, st, styleProgress(st, t, start, start + 0.3), { x: kx, y: kpiY, w: kw - 14, h: kpiH }, () => {
      st.num(s, item.v, kx, kpiY + 46, 36, 'start', { fill: i === 0 ? st.c.accent : st.c.ink });
      s.text(item.k, kx, kpiY + 74, { font: st.f.body, size: 15, fill: st.c.soft, maxW: kw - 18 });
      s.hit(kx, kpiY, kw - 14, kpiH, { k: 'pulse', t: item.k, d: item.tip });
    });
  });
  st.rule(s, x0, kpiY + kpiH + 10, x1 - x0, 'thin');

  // 将时间轴分桶并保留真实峰值并发
  const N = 96;
  const bucketSpan = span / N;
  const buckets = Array.from({ length: N }, (_, i) => ({
    start: t0 + i * bucketSpan,
    end: t0 + (i + 1) * bucketSpan,
    active: 0,
    tokens: 0,
    reviews: 0,
    byKey: new Map<string, number>(),
  }));

  for (const x of ss) {
    const dur = Math.max(1, x.end - x.start);
    const i0 = Math.max(0, Math.min(N - 1, Math.floor((x.start - t0) / bucketSpan)));
    const i1 = Math.max(0, Math.min(N - 1, Math.floor((x.end - t0) / bucketSpan)));
    if (x.review) buckets[i0].reviews += 1;
    for (let i = i0; i <= i1; i++) {
      const b = buckets[i];
      const ov = x.end > x.start
        ? Math.max(0, Math.min(x.end, b.end) - Math.max(x.start, b.start))
        : 1;
      if (ov > 0 || x.end === x.start) {
        const weight = x.end > x.start ? ov / dur : 1;
        b.tokens += x.tokens * weight;
        b.byKey.set(x.key, (b.byKey.get(x.key) ?? 0) + (x.end > x.start ? ov : 1));
      }
    }
  }

  // 用扫描线瞬时并发点为每个桶写入精确最大并行数
  let curActive = 0;
  let pi = 0;
  const pts = cc.points;
  for (let i = 0; i < N; i++) {
    const b = buckets[i];
    let maxInBucket = curActive;
    while (pi < pts.length && pts[pi].ts <= b.end) {
      curActive = pts[pi].active;
      if (curActive > maxInBucket) maxInBucket = curActive;
      pi++;
    }
    b.active = maxInBucket;
  }
  const peakIdx = cc.peakTs
    ? Math.max(0, Math.min(N - 1, Math.floor((cc.peakTs - t0) / bucketSpan)))
    : buckets.reduce((best, b, i) => (b.active > buckets[best].active ? i : best), 0);
  buckets[peakIdx].active = Math.max(buckets[peakIdx].active, cc.peak);

  const maxActive = Math.max(1, cc.peak, ...buckets.map((b) => b.active));
  const maxTok = Math.max(1, ...buckets.map((b) => b.tokens));

  // 波形绘图区
  const axisLeft = 48;
  const px = x0 + axisLeft;
  const py = kpiY + kpiH + 40;
  const pw = x1 - px;
  const ph = plotH - 26;
  const stepX = pw / Math.max(1, N - 1);
  const X = (i: number) => px + i * stepX;
  const Y = (v: number) => py + ph - (v / maxActive) * (ph - 28);

  // 背景水平网格与纵轴刻度
  const midTick = Math.max(1, Math.round(maxActive / 2));
  const ticks = maxActive <= 2 ? [0, maxActive] : [0, midTick, maxActive];
  for (const v of ticks) {
    const gy = Y(v);
    s.add(line(px, gy, px + pw, gy, {
      stroke: st.c.line,
      strokeWidth: v === 0 ? 1.2 : 0.9,
      strokeDasharray: v === 0 ? undefined : '4 5',
      opacity: v === 0 ? 0.9 : 0.6,
    }));
    s.text(`${v}×`, px - 10, gy + 4, { font: st.f.label, size: 12, fill: st.c.faint, anchor: 'end' });
  }

  // 心电图波形与 Token 密度着色
  const areaGrad = s.url('pulse-area', (id) => el('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 },
    el('stop', { offset: 0, stopColor: st.c.accent, stopOpacity: st.dark ? 0.34 : 0.24 }),
    el('stop', { offset: 1, stopColor: st.c.accent, stopOpacity: 0.02 })));

  const drawWave = () => {
    let lineD = '';
    buckets.forEach((b, i) => {
      lineD += `${i ? 'L' : 'M'}${r(X(i))} ${r(Y(b.active))}`;
    });
    const areaD = `${lineD}L${r(px + pw)} ${r(py + ph)}L${r(px)} ${r(py + ph)}Z`;
    s.add(path(areaD, { fill: areaGrad }));

    // 分段绘制：用颜色浓度与线宽编码区间 Token 密度
    const baseCol = st.c.soft.startsWith('#') ? st.c.soft : st.c.ink;
    const hotCol = st.c.accent.startsWith('#') ? st.c.accent : st.c.ink;
    for (let i = 0; i < N - 1; i++) {
      const b0 = buckets[i], b1 = buckets[i + 1];
      const tokRatio = Math.sqrt(Math.max(b0.tokens, b1.tokens) / maxTok);
      const col = mix(baseCol, hotCol, 0.25 + 0.75 * tokRatio);
      const sw = 1.8 + 2.4 * tokRatio;
      s.add(line(X(i), Y(b0.active), X(i + 1), Y(b1.active), {
        stroke: col,
        strokeWidth: sw,
        strokeLinecap: 'round',
      }));
    }

    // AI 审阅脉冲节点（菱形标记）
    const revCol = st.c.accent2.startsWith('#') ? st.c.accent2 : st.c.accent;
    buckets.forEach((b, i) => {
      if (!b.reviews) return;
      const cx = X(i);
      const cy = Y(b.active);
      const sz = Math.min(7, 3.8 + Math.sqrt(b.reviews));
      s.add(path(`M${r(cx)} ${r(cy - sz)}L${r(cx + sz)} ${r(cy)}L${r(cx)} ${r(cy + sz)}L${r(cx - sz)} ${r(cy)}Z`, {
        fill: revCol,
        stroke: st.c.paper,
        strokeWidth: 1.2,
      }));
    });
  };

  const waveBox = { x: px - 8, y: py - 8, w: pw + 16, h: ph + 16 };
  materialReveal(s, st, styleProgress(st, t, 0.08, 0.82), waveBox, 'right', drawWave);

  // 峰值标注气泡（严格限制在绘图区水平边界内）
  const pkX = X(peakIdx);
  const pkY = Y(buckets[peakIdx].active);
  const pkText = T(m, `峰值 ${cc.peak} 路并行`, `PEAK ${cc.peak}× PARALLEL`);
  const pkW = Math.min(220, measure(pkText, st.f.label, 12, 0.06) + 24);
  const boxX = Math.max(px + 4, Math.min(px + pw - pkW - 4, pkX - pkW / 2));
  const boxY = py + 2;
  materialEnter(s, st, styleProgress(st, t, 0.68, 0.96), { x: boxX - 4, y: boxY - 4, w: pkW + 8, h: Math.max(36, pkY - boxY + 14) }, () => {
    s.add(line(pkX, boxY + 24, pkX, pkY - 6, { stroke: st.c.accent, strokeWidth: 1.2, strokeDasharray: '3 3' }));
    s.add(circle(pkX, pkY, 5.5, { fill: st.c.accent, stroke: st.c.paper, strokeWidth: 2 }));
    s.add(rect(boxX, boxY, pkW, 24, { fill: st.c.accent, rx: Math.min(st.radius || 4, 12) }));
    s.text(pkText, boxX + pkW / 2, boxY + 16, { font: st.f.label, size: 12, fill: st.on(st.c.accent), anchor: 'middle', maxW: pkW - 12 });
  });

  // 悬停提示区：合并为 24 列，保证交互细腻且体积紧凑
  const hitCols = 24;
  const perCol = N / hitCols;
  for (let ci = 0; ci < hitCols; ci++) {
    const i0 = Math.floor(ci * perCol);
    const i1 = Math.min(N, Math.floor((ci + 1) * perCol));
    const slice = buckets.slice(i0, i1);
    if (!slice.length) continue;
    const peakC = Math.max(...slice.map((b) => b.active));
    const tokC = slice.reduce((acc, b) => acc + b.tokens, 0);
    const revC = slice.reduce((acc, b) => acc + b.reviews, 0);
    const hx = px + (ci / hitCols) * pw;
    const hw = pw / hitCols;
    const title = `${timeLabel(slice[0].start, off)} — ${timeLabel(slice[slice.length - 1].end, off)}`;
    const details = [
      T(m, `峰值并行 ${peakC} 路`, `Peak ${peakC} concurrent`),
      ...(tokC > 0 ? [T(m, `约 ${formatTokens(m, tokC)} Token`, `~${formatTokens(m, tokC)} tokens`)] : []),
      ...(revC > 0 ? [T(m, `${revC} 次 AI 审阅`, `${revC} AI reviews`)] : []),
    ];
    s.hit(hx, py, hw, ph, { k: 'pulse', t: title, d: details });
  }

  // 时间轴刻度与图例说明
  const axisY = py + ph + 26;
  s.text(dayLabel(t0, off), px, axisY, { font: st.f.label, size: 13, fill: st.c.faint });
  s.text(dayLabel(t0 + span / 2, off), px + pw / 2, axisY, { font: st.f.label, size: 13, fill: st.c.faint, anchor: 'middle' });
  s.text(dayLabel(t1, off), px + pw, axisY, { font: st.f.label, size: 13, fill: st.c.faint, anchor: 'end' });

  const footY = axisY + 30;
  const legendText = reviewCount > 0
    ? T(m, '线宽与色度 = Token 密度 · ◆ = AI 审阅脉冲', 'Stroke weight & intensity = token density · ◆ = AI review pulse')
    : T(m, '线宽与色度 = 区间 Token 密度', 'Stroke weight & intensity = token density');
  s.text(legendText, px, footY, { font: st.f.body, size: 13, fill: st.c.faint, maxW: pw - 140 });
  sign(s, st, m, x1, footY);

  return s;
}
