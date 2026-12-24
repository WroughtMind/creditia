// AI 供应链桑基图：运行环境（where）→ 模型供应商（provider）→ 工具/模型 → 产出角色（编写 / 审阅）。
import { Scene, rect, path, r, mix } from '../svg.ts';
import { styleProgress } from '../motion.ts';
import { materialReveal, materialEnter } from '../material-motion.ts';
import type { Model, Agent } from '../data.ts';
import { fmt, nameOf, modelName } from '../data.ts';
import type { Style } from '../style.ts';
import { T, colorOf, canvas, plateCorner, sign, type PieceOpts } from './common.ts';

interface FlowNode {
  id: string;
  label: string;
  sub: string;
  value: number;
  color: string;
  markKey?: string;
  tip: string[];
  x: number;
  y: number;
  h: number;
  outCursor: number;
  inCursor: number;
}

interface FlowEdge {
  from: string;
  to: string;
  value: number;
  color: string;
  tip: string[];
}

const PROVIDER_NAMES: Record<string, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  'aws-bedrock': 'AWS Bedrock',
  'google-vertex': 'Google Vertex',
  openrouter: 'OpenRouter',
  relay: 'Relay',
};

function providerLabel(m: Model, p: string): string {
  if (!p) return T(m, '直连 / 默认', 'Direct');
  return PROVIDER_NAMES[p.toLowerCase()] ?? p;
}

function whereLabel(m: Model, w: string): string {
  if (w === 'local') return T(m, '本地运行', 'Local');
  if (w === 'cloud') return T(m, '云端运行', 'Cloud');
  return T(m, '未标注环境', 'Unspecified');
}

export function supply(m: Model, st: Style, o: PieceOpts): Scene | null {
  const raw = m.raw ?? {};
  const contribs: any[] = raw.contributors ?? [];
  const byId = new Map(contribs.map((x) => [x.id, x]));
  const breakdown: any[] = raw.breakdown ?? [];

  // 汇总每个 AI 贡献条目的 (where, provider, agentKey, lines)
  const agentMap = new Map<string, Agent>();
  for (const a of m.agents) agentMap.set(a.key, a);
  const topKeys = new Set(m.agents.slice(0, 6).map((a) => a.key));
  const foldKey = (k: string) => (topKeys.has(k) || m.agents.length <= 6 ? k : 'other');

  interface RecordItem {
    where: string;
    provider: string;
    agentKey: string;
    lines: number;
  }
  const items: RecordItem[] = [];
  let hasWhere = false;
  let hasProvider = false;
  let totalAiLines = 0;

  for (const b of breakdown) {
    const lines = typeof b.linesAdded === 'number' && isFinite(b.linesAdded) && b.linesAdded > 0 ? b.linesAdded : 0;
    if (!lines) continue;
    const c = byId.get(b.contributor);
    const isAgent = c?.kind === 'agent' || c?.kind === 'bot' || (typeof b.contributor === 'string' && b.contributor.startsWith('a:'));
    if (!isAgent) continue;
    const rawKey = m.keyOf(b.contributor);
    const agentKey = agentMap.has(rawKey) ? foldKey(rawKey) : foldKey(c?.harness ?? rawKey);
    const where = typeof c?.where === 'string' && c.where ? c.where : '';
    const provider = typeof c?.provider === 'string' && c.provider ? c.provider : '';
    if (where) hasWhere = true;
    if (provider) hasProvider = true;
    totalAiLines += lines;
    items.push({ where, provider, agentKey, lines });
  }

  // 汇总 AI 审阅者
  const reviewerItems: { where: string; provider: string; agentKey: string; reviews: number; label: string }[] = [];
  let totalReviews = 0;
  for (const c of contribs) {
    if (c.kind !== 'agent') continue;
    const rev = typeof c.reviews === 'number' && isFinite(c.reviews) && c.reviews > 0 ? c.reviews : 0;
    if (!rev) continue;
    const where = typeof c.where === 'string' && c.where ? c.where : '';
    const provider = typeof c.provider === 'string' && c.provider ? c.provider : '';
    if (where) hasWhere = true;
    if (provider) hasProvider = true;
    const harness = c.harness || 'codex';
    const agentKey = m.group === 'model' && c.model
      ? (agentMap.has(`${harness}/${c.model}`) ? foldKey(`${harness}/${c.model}`) : `${harness}/${c.model}`)
      : (agentMap.has(harness) ? foldKey(harness) : harness);
    totalReviews += rev;
    reviewerItems.push({ where, provider, agentKey, reviews: rev, label: c.model ? modelName(c.model) : nameOf(harness, m.lang) });
  }
  const agentReviews = Math.max(totalReviews, m.hand.agentReviews);
  if (totalAiLines <= 0 && agentReviews <= 0) return null;

  // 若仅有 human.agentReviews 而无带 reviews 字段的 reviewer，归到首位 AI 工具
  if (agentReviews > 0 && reviewerItems.length === 0 && m.agents.length > 0) {
    const first = m.agents[0];
    reviewerItems.push({ where: first.wheres[0] ?? '', provider: first.providers[0] ?? '', agentKey: foldKey(first.key), reviews: agentReviews, label: first.name });
  }

  const t = o.t ?? 1;
  const W = 1400;
  const corner = plateCorner(st, W);
  const plotH = 440;
  const innerH = 165 + plotH + 76 + Math.max(0, corner - 12);
  const { s, c } = canvas(m, st, W, innerH, 34);

  const x0 = c.x + 50;
  const x1 = c.x + c.w - 50;
  const hx0 = Math.max(x0, c.x + (c.corner ?? 0) + 14);
  const hx1 = Math.min(x1, c.x + c.w - (c.corner ?? 0) - 14);
  const headW = hx1 - hx0;

  // 表头
  const activeLayerNames: string[] = [];
  if (hasWhere) activeLayerNames.push(T(m, '运行环境', 'Environment'));
  if (hasProvider) activeLayerNames.push(T(m, '供应商', 'Provider'));
  activeLayerNames.push(m.group === 'model' ? T(m, '模型', 'Model') : T(m, '工具', 'Tool'));
  activeLayerNames.push(T(m, '产出角色', 'Role'));

  materialEnter(s, st, styleProgress(st, t, 0, 0.24), { x: hx0, y: c.y + 34, w: headW, h: 100 }, () => {
    st.label(s, T(m, '供应链', 'AI SUPPLY CHAIN'), hx0, c.y + 56, { size: 13, fill: st.c.accent });
    st.label(s, m.project, hx1, c.y + 56, { anchor: 'end', size: 13, fill: st.c.faint, maxW: headW * 0.4 });
    st.title(s, T(m, 'AI 供应链流向', 'AI Supply Chain'), hx0, c.y + 114, 42, 'start', { maxW: headW * 0.65 });
    const summaryText = agentReviews > 0
      ? T(m, `${fmt(totalAiLines)} 行代码 · ${fmt(agentReviews)} 次 AI 审阅`, `${fmt(totalAiLines)} AI lines · ${fmt(agentReviews)} AI reviews`)
      : T(m, `${fmt(totalAiLines)} 行 AI 代码`, `${fmt(totalAiLines)} AI lines`);
    s.text(summaryText, hx1, c.y + 110, { font: st.f.body, size: 16, fill: st.c.soft, anchor: 'end', maxW: headW * 0.34 });
  }, 'title');

  // 构造各层节点与流向权重（审阅次数折算为可读视觉权重，标注保留真实次数）
  const reviewVisualWeight = totalAiLines > 0
    ? Math.max(totalAiLines * 0.14, 1) / Math.max(1, agentReviews)
    : 1;

  type LayerSpec = { kind: 'where' | 'provider' | 'agent' | 'role'; title: string; nodes: FlowNode[] };
  const layers: LayerSpec[] = [];
  const edges: FlowEdge[] = [];
  const edgeAcc = new Map<string, FlowEdge>();

  const addEdge = (from: string, to: string, value: number, color: string, tip: string[]) => {
    if (value <= 0) return;
    const k = `${from}->${to}`;
    const prev = edgeAcc.get(k);
    if (prev) {
      prev.value += value;
    } else {
      const e: FlowEdge = { from, to, value, color, tip };
      edgeAcc.set(k, e);
      edges.push(e);
    }
  };

  const colorForAgent = (agentKey: string): string => {
    const a = agentMap.get(agentKey);
    if (a) return colorOf(st, m.rows.find((q) => q.key === a.key) ?? a);
    const baseTool = agentKey.split('/')[0];
    const byTool = m.agents.find((q) => q.tool === baseTool);
    if (byTool) return colorOf(st, byTool);
    return st.color(baseTool, 0);
  };
  const nameForAgent = (agentKey: string): string => {
    if (agentKey === 'other') return nameOf('other', m.lang);
    const a = agentMap.get(agentKey);
    if (a) return a.name;
    const i = agentKey.indexOf('/');
    return i >= 0 ? modelName(agentKey.slice(i + 1)) : nameOf(agentKey, m.lang);
  };

  // 聚合节点统计
  const whereTotals = new Map<string, { val: number; lines: number; reviews: number }>();
  const provTotals = new Map<string, { val: number; lines: number; reviews: number }>();
  const agentTotals = new Map<string, { val: number; lines: number; reviews: number }>();

  const bump = (map: Map<string, { val: number; lines: number; reviews: number }>, key: string, val: number, lines: number, reviews: number) => {
    const cur = map.get(key) ?? { val: 0, lines: 0, reviews: 0 };
    cur.val += val; cur.lines += lines; cur.reviews += reviews;
    map.set(key, cur);
  };

  for (const it of items) {
    const wKey = `w:${it.where || 'unknown'}`;
    const pKey = `p:${it.provider || 'direct'}`;
    const aKey = `a:${it.agentKey}`;
    const col = colorForAgent(it.agentKey);
    if (hasWhere) bump(whereTotals, wKey, it.lines, it.lines, 0);
    if (hasProvider) bump(provTotals, pKey, it.lines, it.lines, 0);
    bump(agentTotals, aKey, it.lines, it.lines, 0);

    const chain: string[] = [];
    if (hasWhere) chain.push(wKey);
    if (hasProvider) chain.push(pKey);
    chain.push(aKey, 'r:author');
    for (let i = 0; i < chain.length - 1; i++) {
      addEdge(chain[i], chain[i + 1], it.lines, col, [
        `${nameForAgent(it.agentKey)}`,
        T(m, `${fmt(it.lines)} 行代码`, `${fmt(it.lines)} lines`),
      ]);
    }
  }

  for (const rv of reviewerItems) {
    const wVal = rv.reviews * reviewVisualWeight;
    const wKey = `w:${rv.where || 'unknown'}`;
    const pKey = `p:${rv.provider || 'direct'}`;
    const aKey = `a:${rv.agentKey}`;
    const col = colorForAgent(rv.agentKey);
    if (hasWhere) bump(whereTotals, wKey, wVal, 0, rv.reviews);
    if (hasProvider) bump(provTotals, pKey, wVal, 0, rv.reviews);
    bump(agentTotals, aKey, wVal, 0, rv.reviews);

    const chain: string[] = [];
    if (hasWhere) chain.push(wKey);
    if (hasProvider) chain.push(pKey);
    chain.push(aKey, 'r:reviewer');
    for (let i = 0; i < chain.length - 1; i++) {
      addEdge(chain[i], chain[i + 1], wVal, col, [
        rv.label,
        T(m, `${fmt(rv.reviews)} 次 AI 审阅`, `${fmt(rv.reviews)} AI reviews`),
      ]);
    }
  }

  const mkNode = (id: string, label: string, sub: string, value: number, color: string, tip: string[], markKey?: string): FlowNode => ({
    id, label, sub, value, color, tip, markKey, x: 0, y: 0, h: 0, outCursor: 0, inCursor: 0,
  });

  if (hasWhere) {
    const nodes = [...whereTotals.entries()]
      .sort((a, b) => b[1].val - a[1].val)
      .map(([id, st0], idx) => {
        const rawW = id.slice(2);
        const label = whereLabel(m, rawW === 'unknown' ? '' : rawW);
        const sub = st0.lines ? T(m, `${fmt(st0.lines)} 行`, `${fmt(st0.lines)} lines`) : T(m, `${fmt(st0.reviews)} 次审阅`, `${fmt(st0.reviews)} reviews`);
        const col = idx === 0 ? st.c.accent : mix(st.c.soft.startsWith('#') ? st.c.soft : st.c.ink, st.c.accent, 0.3);
        return mkNode(id, label, sub, st0.val, col, [label, sub]);
      });
    layers.push({ kind: 'where', title: T(m, '运行环境', 'ENVIRONMENT'), nodes });
  }

  if (hasProvider) {
    const nodes = [...provTotals.entries()]
      .sort((a, b) => b[1].val - a[1].val)
      .map(([id, st0], idx) => {
        const rawP = id.slice(2);
        const label = providerLabel(m, rawP === 'direct' ? '' : rawP);
        const sub = st0.lines ? T(m, `${fmt(st0.lines)} 行`, `${fmt(st0.lines)} lines`) : T(m, `${fmt(st0.reviews)} 次审阅`, `${fmt(st0.reviews)} reviews`);
        const col = st.series[idx % st.series.length] ?? st.c.accent;
        return mkNode(id, label, sub, st0.val, col, [label, sub]);
      });
    layers.push({ kind: 'provider', title: T(m, '模型供应商', 'PROVIDER'), nodes });
  }

  const agentNodes = [...agentTotals.entries()]
    .sort((a, b) => b[1].val - a[1].val)
    .map(([id, st0]) => {
      const ak = id.slice(2);
      const label = nameForAgent(ak);
      const parts: string[] = [];
      if (st0.lines) parts.push(T(m, `${fmt(st0.lines)} 行`, `${fmt(st0.lines)} lines`));
      if (st0.reviews) parts.push(T(m, `${fmt(st0.reviews)} 审阅`, `${fmt(st0.reviews)} rev`));
      return mkNode(id, label, parts.join(' · '), st0.val, colorForAgent(ak), [label, ...parts], ak);
    });
  layers.push({ kind: 'agent', title: m.group === 'model' ? T(m, '模型', 'MODEL') : T(m, 'AI 工具', 'TOOL'), nodes: agentNodes });

  const roleNodes: FlowNode[] = [];
  if (totalAiLines > 0) {
    const sub = T(m, `${fmt(totalAiLines)} 行`, `${fmt(totalAiLines)} lines`);
    roleNodes.push(mkNode('r:author', T(m, '代码编写', 'Code Authoring'), sub, totalAiLines, st.c.accent, [T(m, '代码编写', 'Code Authoring'), sub]));
  }
  if (agentReviews > 0) {
    const sub = T(m, `${fmt(agentReviews)} 次审阅`, `${fmt(agentReviews)} reviews`);
    roleNodes.push(mkNode('r:reviewer', T(m, 'AI 审阅', 'AI Review'), sub, agentReviews * reviewVisualWeight, st.c.accent2, [T(m, 'AI 审阅', 'AI Review'), sub]));
  }
  layers.push({ kind: 'role', title: T(m, '产出角色', 'ROLE'), nodes: roleNodes });

  // 计算每列节点坐标与高度
  const plotTop = c.y + 184;
  const plotBottom = plotTop + plotH - 34;
  const availH = plotBottom - plotTop;
  const nodeW = 16;
  const leftPad = 148;
  const rightPad = 164;
  const usableW = Math.max(200, (x1 - x0) - leftPad - rightPad - nodeW);
  const colStep = layers.length > 1 ? usableW / (layers.length - 1) : 0;

  const nodeById = new Map<string, FlowNode>();
  layers.forEach((layer, li) => {
    const colX = x0 + leftPad + li * colStep;
    const gap = Math.min(18, Math.max(8, Math.floor(80 / Math.max(1, layer.nodes.length))));
    const minH = 22;
    const totalVal = layer.nodes.reduce((acc, nd) => acc + nd.value, 0) || 1;
    const rawHeights = layer.nodes.map((nd) => Math.max(minH, (nd.value / totalVal) * (availH - gap * Math.max(0, layer.nodes.length - 1))));
    const sumH = rawHeights.reduce((a, b) => a + b, 0) + gap * Math.max(0, layer.nodes.length - 1);
    const scale = sumH > availH ? availH / sumH : 1;
    const usedH = sumH * scale;
    let cy = plotTop + (availH - usedH) / 2;

    layer.nodes.forEach((nd, ni) => {
      nd.x = colX;
      nd.y = cy;
      nd.h = Math.max(12, rawHeights[ni] * scale);
      nd.outCursor = nd.y;
      nd.inCursor = nd.y;
      cy += nd.h + gap * scale;
      nodeById.set(nd.id, nd);
    });
  });

  // 列标题
  layers.forEach((layer, li) => {
    const colX = x0 + leftPad + li * colStep;
    const anchor = li === 0 ? 'end' : li === layers.length - 1 ? 'start' : 'middle';
    const tx = li === 0 ? colX + nodeW : li === layers.length - 1 ? colX : colX + nodeW / 2;
    st.label(s, layer.title, tx, plotTop - 22, { size: 12, anchor, fill: st.c.faint });
  });

  // 按目标节点 y 排序流向带以减少交叉
  const sortedEdges = [...edges].sort((a, b) => {
    const fa = nodeById.get(a.from), fb = nodeById.get(b.from);
    const ta = nodeById.get(a.to), tb = nodeById.get(b.to);
    return (fa?.x ?? 0) - (fb?.x ?? 0) || (fa?.y ?? 0) - (fb?.y ?? 0) || (ta?.y ?? 0) - (tb?.y ?? 0);
  });

  // 预计算每个节点的出流/入流总和，避免超出节点高度
  const outTotals = new Map<string, number>();
  const inTotals = new Map<string, number>();
  for (const e of sortedEdges) {
    outTotals.set(e.from, (outTotals.get(e.from) ?? 0) + e.value);
    inTotals.set(e.to, (inTotals.get(e.to) ?? 0) + e.value);
  }

  // 绘制流向带（按列分阶段显现）
  const drawRibbons = () => {
    for (const e of sortedEdges) {
      const src = nodeById.get(e.from);
      const dst = nodeById.get(e.to);
      if (!src || !dst) continue;
      const sh = Math.max(2, (e.value / Math.max(1, outTotals.get(e.from) ?? e.value)) * src.h);
      const dh = Math.max(2, (e.value / Math.max(1, inTotals.get(e.to) ?? e.value)) * dst.h);
      const sy0 = Math.min(src.y + src.h - sh, src.outCursor);
      const dy0 = Math.min(dst.y + dst.h - dh, dst.inCursor);
      src.outCursor += sh;
      dst.inCursor += dh;

      const sx = src.x + nodeW;
      const dx = dst.x;
      const mx = (sx + dx) / 2;
      const d = `M${r(sx)} ${r(sy0)}C${r(mx)} ${r(sy0)} ${r(mx)} ${r(dy0)} ${r(dx)} ${r(dy0)}L${r(dx)} ${r(dy0 + dh)}C${r(mx)} ${r(dy0 + dh)} ${r(mx)} ${r(sy0 + sh)} ${r(sx)} ${r(sy0 + sh)}Z`;
      s.add(path(d, { fill: e.color, fillOpacity: st.dark ? 0.30 : 0.22 }));
      const midY = (sy0 + dy0) / 2;
      const midH = Math.max(10, (sh + dh) / 2);
      s.hit(sx, midY, Math.max(8, dx - sx), midH, { k: 'supply', t: `${src.label} → ${dst.label}`, d: e.tip });
    }
  };
  materialReveal(s, st, styleProgress(st, t, 0.12, 0.88), { x: x0 + leftPad, y: plotTop - 4, w: usableW + nodeW, h: availH + 8 }, 'right', drawRibbons);

  // 绘制各层节点和标签
  layers.forEach((layer, li) => {
    const start = 0.05 + (li / Math.max(1, layers.length - 1)) * 0.45;
    const k = styleProgress(st, t, start, start + 0.35);
    layer.nodes.forEach((nd) => {
      const isFirst = li === 0;
      const isLast = li === layers.length - 1;
      const midY = nd.y + nd.h / 2;
      materialEnter(s, st, k, { x: nd.x - 4, y: nd.y - 4, w: nodeW + 8, h: nd.h + 8 }, () => {
        s.add(rect(nd.x, nd.y, nodeW, nd.h, { fill: nd.color, rx: Math.min(st.radius || 3, 4) }));
        if (isFirst) {
          const lx = nd.x - 12;
          const maxW = Math.max(60, lx - x0);
          s.text(nd.label, lx, midY - (nd.h >= 34 ? 2 : -4), { font: st.f.body, size: 15, fill: st.c.ink, anchor: 'end', maxW });
          if (nd.h >= 34) s.text(nd.sub, lx, midY + 15, { font: st.f.label, size: 12, fill: st.c.faint, anchor: 'end', maxW });
          s.hit(x0, nd.y, nd.x + nodeW - x0, nd.h, { k: nd.id, t: nd.label, d: nd.tip });
        } else if (isLast) {
          const rx = nd.x + nodeW + 12;
          const maxW = Math.max(60, x1 - rx);
          s.text(nd.label, rx, midY - (nd.h >= 34 ? 2 : -4), { font: st.f.body, size: 15, fill: st.c.ink, anchor: 'start', maxW });
          if (nd.h >= 34) s.text(nd.sub, rx, midY + 15, { font: st.f.label, size: 12, fill: st.c.faint, anchor: 'start', maxW });
          s.hit(nd.x, nd.y, x1 - nd.x, nd.h, { k: nd.id, t: nd.label, d: nd.tip });
        } else {
          // 中间层标签放在节点右侧（避开左侧流带，限制最大宽度不压到下一列）
          const rx = nd.x + nodeW + 10;
          const maxW = Math.max(64, colStep - nodeW - 22);
          const hasLogo = !!nd.markKey && nd.h >= 24 && nd.markKey !== 'other';
          const textX = hasLogo ? rx + 20 : rx;
          const textMaxW = Math.max(48, maxW - (hasLogo ? 20 : 0));
          if (hasLogo) st.mark(s, nd.markKey!, rx + 8, midY, 16, nd.color);
          s.text(nd.label, textX, midY - (nd.h >= 34 ? 2 : -4), { font: st.f.body, size: 14, fill: st.c.ink, anchor: 'start', maxW: textMaxW });
          if (nd.h >= 34) s.text(nd.sub, textX, midY + 14, { font: st.f.label, size: 11, fill: st.c.soft, anchor: 'start', maxW: textMaxW });
          s.hit(nd.x, nd.y, Math.min(colStep - 8, nodeW + maxW + 10), nd.h, { k: nd.id, t: nd.label, d: nd.tip });
        }
      });
    });
  });

  // 底部摘要
  const footY = plotBottom + 42;
  const note = activeLayerNames.join(' → ');
  s.text(note, x0, footY, { font: st.f.label, size: 12, fill: st.c.faint, maxW: x1 - x0 - 140 });
  sign(s, st, m, x1, footY);

  return s;
}
