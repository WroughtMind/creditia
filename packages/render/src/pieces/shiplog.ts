// 演进卷轴：消费 Model.units[]，以杂志目录卷轴形式呈现里程碑 PR（或核心提交）的交付节奏、板块标签与多模型合写份额。
import { Scene, rect, circle, line, clip, measure, mix } from '../svg.ts';
import type { Model, Agent } from '../data.ts';
import { fmt, nameOf, pct0 } from '../data.ts';
import type { Style } from '../style.ts';
import { T, canvas, colorOf, fillOf, keyRank, tip, type PieceOpts } from './common.ts';
import { styleProgress, reveal } from '../motion.ts';
import { materialEnter, materialOrder } from '../material-motion.ts';

const MAX_ITEMS = 10;

const AREA_LABELS: Record<string, [string, string]> = {
  core: ['核心', 'Core'],
  frontend: ['界面', 'Interface'],
  tests: ['测试', 'Tests'],
  docs: ['文档', 'Docs'],
  build: ['构建', 'Build'],
  assets: ['素材', 'Assets'],
};

export interface ShipItem {
  id: string;
  badge: string;
  isPr: boolean;
  title: string;
  date: string;
  lines: number;
  commits: number;
  areas: string[];
  shares: { key: string; share: number }[];
  multi: boolean;
  order: number;
}

export interface ShipLogSummary {
  items: ShipItem[];
  shown: ShipItem[];
  isPrMode: boolean;
  totalCount: number;
  multiCount: number;
  participants: string[];
}

/** 清理提交/PR 标题中的 Creditia-Harness 等机器 trailer 文本与冗余空白。 */
export function cleanUnitTitle(raw: unknown, fallback = ''): string {
  const firstLine = String(raw ?? '').split(/\r?\n/)[0] ?? '';
  const cleaned = firstLine
    .replace(/\s*(?:Creditia-[A-Za-z-]+|Co-authored-by|Assisted-by|Signed-off-by)\s*:.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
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

function areaLabel(m: Model, area: string): string {
  const pair = AREA_LABELS[area];
  return pair ? T(m, pair[0], pair[1]) : area;
}

function prNumOf(id: string): number {
  const match = /(?:^|:)pr:(\d+)$/.exec(id);
  return match ? Number(match[1]) : 0;
}

function badgeOf(id: string): { badge: string; isPr: boolean } {
  const prMatch = /(?:^|:)pr:(\d+)$/.exec(id);
  if (prMatch) return { badge: `#${prMatch[1]}`, isPr: true };
  const cMatch = /(?:^|:)c:([0-9a-f]+)$/i.exec(id);
  if (cMatch) return { badge: cMatch[1].slice(0, 7), isPr: false };
  return { badge: id.slice(0, 8), isPr: false };
}

/** 聚合 Model.units[]，优先取 pr:* 单元，按当前分组口径合并贡献份额并精选里程碑。 */
export function analyzeShipLog(m: Model): ShipLogSummary | null {
  const rawUnits = Array.isArray(m.units) ? m.units.filter((u) => u && typeof u === 'object') : [];
  if (!rawUnits.length) return null;

  const parse = (u: any, idx: number): ShipItem | null => {
    const id = String(u.id ?? `u:${idx}`);
    const { badge, isPr } = badgeOf(id);
    const by = new Map<string, number>();
    for (const sh of Array.isArray(u.shares) ? u.shares : []) {
      const val = typeof sh?.share === 'number' && isFinite(sh.share) && sh.share > 0 ? sh.share : 0;
      if (val <= 0 || !sh?.contributor) continue;
      const k = m.keyOf(String(sh.contributor));
      by.set(k, (by.get(k) ?? 0) + val);
    }
    const lines = typeof u.lines === 'number' && isFinite(u.lines) && u.lines > 0 ? u.lines : 0;
    const rawTitle = cleanUnitTitle(u.title, badge);
    // 若标题末尾已带 (#123) 且徽章已是 #123，去重显示更清爽
    const title = isPr ? rawTitle.replace(new RegExp(`\\s*\\(${badge.replace('#', '#')}\\)$`), '').trim() || rawTitle : rawTitle;
    if (!lines && !by.size && !u.title) return null;

    const totalShare = [...by.values()].reduce((a, b) => a + b, 0) || 1;
    const shares = [...by.entries()]
      .map(([key, v]) => ({ key, share: v / totalShare }))
      .sort((a, b) => b.share - a.share || keyRank(m, a.key) - keyRank(m, b.key));
    const areas = Array.isArray(u.areas) ? u.areas.filter((x: unknown): x is string => typeof x === 'string' && x.length > 0) : [];
    const commits = Array.isArray(u.commits) ? u.commits.length : 1;
    const date = typeof u.date === 'string' ? u.date.slice(0, 10) : '';

    return {
      id,
      badge,
      isPr,
      title,
      date,
      lines,
      commits,
      areas,
      shares,
      multi: shares.length >= 2,
      order: idx,
    };
  };

  const all = rawUnits.map(parse).filter((x): x is ShipItem => x !== null);
  if (!all.length) return null;

  const prs = all.filter((x) => x.isPr);
  const isPrMode = prs.length > 0;
  const items = isPrMode ? prs : all;
  const multiCount = items.filter((x) => x.multi).length;

  // 精选里程碑：优先展示多模型合写 PR 与体量较大的交付，随后按时间正序排列成卷轴
  let shown: ShipItem[];
  if (items.length <= MAX_ITEMS) {
    shown = [...items];
  } else {
    const scored = [...items].sort((a, b) => {
      const aSecond = a.shares[1]?.share ?? 0;
      const bSecond = b.shares[1]?.share ?? 0;
      const aTier = a.multi ? (aSecond >= 0.05 ? 2_000_000 : 1_000_000) : 0;
      const bTier = b.multi ? (bSecond >= 0.05 ? 2_000_000 : 1_000_000) : 0;
      return (bTier + b.lines) - (aTier + a.lines) || b.commits - a.commits;
    });
    shown = scored.slice(0, MAX_ITEMS);
  }
  shown.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : prNumOf(a.id) - prNumOf(b.id) || a.order - b.order));

  const seenKeys = new Set<string>();
  for (const item of shown) for (const sh of item.shares) seenKeys.add(sh.key);
  const participants = [...seenKeys].sort((a, b) => keyRank(m, a) - keyRank(m, b));

  return {
    items,
    shown,
    isPrMode,
    totalCount: items.length,
    multiCount,
    participants,
  };
}

export function shiplog(m: Model, st: Style, o: PieceOpts): Scene | null {
  const data = analyzeShipLog(m);
  if (!data) return null;

  const t = o.t ?? 1;
  const W = 1200;
  const rowH = 66;
  const listH = data.shown.length * rowH;
  const innerH = 158 + listH + 74;

  const { s, c } = canvas(m, st, W, innerH, 34);
  const x0 = c.x + 50;
  const x1 = c.x + c.w - 50;
  const pw = x1 - x0;
  const hx0 = Math.max(x0, c.x + (c.corner ?? 0) + 14);
  const hx1 = Math.min(x1, c.x + c.w - (c.corner ?? 0) - 14);

  // 表头
  const headK = styleProgress(st, t, 0, 0.22);
  materialEnter(s, st, headK, { x: hx0, y: c.y + 34, w: hx1 - hx0, h: 98 }, () => {
    st.label(s, T(m, 'PR 演进卷轴', 'SHIP LOG'), hx0, c.y + 56, { size: 13 });
    st.title(
      s,
      data.isPrMode ? T(m, 'PR 协作演进录', 'PR evolution log') : T(m, '提交协作演进录', 'Commit evolution log'),
      hx0,
      c.y + 112,
      38,
      'start',
      { maxW: (hx1 - hx0) * 0.6 },
    );
    st.label(s, m.project || 'Untitled', hx1, c.y + 56, { anchor: 'end', size: 13, fill: st.c.faint, maxW: (hx1 - hx0) * 0.36 });
    st.num(s, fmt(data.totalCount), hx1, c.y + 104, 34, 'end');
    const statLabel = data.isPrMode
      ? T(m, `个 PR · ${fmt(data.multiCount)} 个多方合写`, `PRS · ${fmt(data.multiCount)} CO-AUTHORED`)
      : T(m, `次提交 · ${fmt(data.multiCount)} 次多方合写`, `COMMITS · ${fmt(data.multiCount)} CO-AUTHORED`);
    st.label(s, statLabel, hx1, c.y + 126, { anchor: 'end', size: 12, fill: st.c.soft, maxW: (hx1 - hx0) * 0.4 });
  }, 'title');

  const listY = c.y + 156;
  const dateColW = 82;
  const railX = x0 + dateColW + 18;
  const contentX = railX + 24;
  const barW = 232;
  const barX = x1 - barW;
  const titleAreaW = barX - contentX - 24;

  // 纵向时间轴轨道
  if (data.shown.length > 1) {
    const railTop = listY + 24;
    const railBottom = listY + (data.shown.length - 1) * rowH + 24;
    reveal(s, styleProgress(st, t, 0.04, 0.84), { x: railX - 8, y: railTop - 4, w: 16, h: railBottom - railTop + 8 }, 'down', () => {
      s.add(line(railX, railTop, railX, railBottom, { stroke: st.c.line, strokeWidth: 1.5 }));
    });
  }

  data.shown.forEach((item, i) => {
    const y = listY + i * rowH;
    const order = materialOrder(st, i, data.shown.length);
    const rowK = styleProgress(st, t, order * 0.4, 0.34 + order * 0.4);
    const barK = styleProgress(st, t, 0.1 + order * 0.42, 0.5 + order * 0.42);
    const nodeY = y + 24;

    materialEnter(s, st, rowK, { x: x0, y, w: barX - x0 - 12, h: rowH - 4 }, () => {
      // 左侧日期
      const shortDate = item.date.length >= 10 ? item.date.slice(5) : item.date;
      s.text(shortDate || '—', x0 + dateColW, nodeY + 4, { font: st.f.mono, size: 12, fill: st.c.soft, anchor: 'end', maxW: dateColW });

      // 时间轴节点：多方合写用强调色双圈高亮
      if (item.multi) {
        s.add(
          circle(railX, nodeY, 6.5, { fill: st.c.paper, stroke: st.c.accent, strokeWidth: 2 }),
          circle(railX, nodeY, 3, { fill: st.c.accent }),
        );
      } else {
        s.add(circle(railX, nodeY, 4, { fill: st.c.paper, stroke: st.c.soft, strokeWidth: 1.5 }));
      }

      // 徽章 + 合写标签 + 清洗后标题
      let tx = contentX;
      const badgeW = measure(item.badge, st.f.mono, 12) + 12;
      s.add(rect(tx, y + 11, badgeW, 20, { fill: mix(st.c.paper, st.c.line, 0.6), rx: Math.min(st.radius, 4) }));
      s.text(item.badge, tx + badgeW / 2, y + 21, { font: st.f.mono, size: 12, fill: st.c.ink, anchor: 'middle', base: 'middle' });
      tx += badgeW + 8;

      if (item.multi) {
        const tag = T(m, `${item.shares.length}方合写`, `${item.shares.length}× CO-OP`);
        const tagW = measure(tag, st.f.label, 11, 0.04) + 12;
        s.add(rect(tx, y + 11, tagW, 20, { fill: st.c.accent, rx: Math.min(st.radius, 4) }));
        s.text(tag, tx + tagW / 2, y + 21, { font: st.f.label, size: 11, fill: st.on(st.c.accent), anchor: 'middle', base: 'middle', track: 0.04 });
        tx += tagW + 8;
      }

      const maxTitleW = Math.max(80, barX - tx - 20);
      const clippedTitle = clip(item.title, st.f.body, 16, maxTitleW);
      s.text(clippedTitle, tx, y + 26, { font: st.f.body, size: 16, fill: st.c.ink, maxW: maxTitleW, overflow: 'clip' });

      // 次行：板块标签 + 变更行数 + 提交数
      const areaTags = item.areas.slice(0, 3).map((a) => areaLabel(m, a));
      const metaParts = [
        ...(areaTags.length ? [areaTags.join(' · ')] : []),
        ...(item.lines ? [T(m, `+${fmt(item.lines)} 行`, `+${fmt(item.lines)} lines`)] : []),
        ...(item.commits > 1 ? [T(m, `${fmt(item.commits)} 提交`, `${fmt(item.commits)} commits`)] : []),
      ];
      if (metaParts.length) {
        s.text(clip(metaParts.join('  ·  '), st.f.body, 12, titleAreaW), contentX, y + 48, {
          font: st.f.body,
          size: 12,
          fill: st.c.soft,
          maxW: titleAreaW,
          overflow: 'clip',
        });
      }
    }, 'content');

    // 右侧：内嵌多模型贡献份额条
    const barY = y + 14;
    const barH = 14;
    reveal(s, barK, { x: barX, y: barY - 2, w: barW, h: barH + 28 }, 'right', () => {
      st.track(s, barX, barY, barW, barH);
      let sx = barX;
      item.shares.forEach((sh, si) => {
        const sw = sh.share * barW;
        if (sw < 0.6) return;
        const fill = paintOfKey(s, st, m, sh.key);
        const drawW = Math.max(1.5, sw - (item.shares.length > 1 ? 1 : 0));
        if (!st.cells && st.id !== 'neon' && drawW >= 6 && sh.key !== 'unattributed') {
          st.bar(s, sx, barY, drawW, barH, solidColorOfKey(st, m, sh.key), si);
        } else {
          s.add(rect(sx, barY, drawW, barH, { fill, rx: Math.min(st.radius, 3) }));
        }
        sx += sw;
      });
      const fmtShare = (share: number) => (item.shares.length > 1 && share >= 0.995 ? '99%' : pct0(share * 100));
      const caption = item.shares
        .slice(0, 2)
        .map((sh) => `${labelOfKey(m, sh.key)} ${fmtShare(sh.share)}`)
        .join(' · ');
      s.text(clip(caption, st.f.body, 12, barW), barX, y + 48, {
        font: st.f.body,
        size: 12,
        fill: st.c.soft,
        maxW: barW,
        overflow: 'clip',
      });
    });

    if (i < data.shown.length - 1) st.rule(s, contentX, y + rowH - 2, x1 - contentX, 'thin');

    // 悬停提示：完整标题、日期、提交数与各贡献方明细
    const headDetail = [
      item.date,
      item.badge,
      item.lines ? T(m, `+${fmt(item.lines)} 行`, `+${fmt(item.lines)} lines`) : '',
      T(m, `${fmt(item.commits)} 次提交`, `${fmt(item.commits)} commits`),
    ].filter(Boolean).join(' · ');
    const shareDetails = item.shares.slice(0, 5).map((sh) => `${labelOfKey(m, sh.key)} ${pct0(sh.share * 100)}`);
    s.hit(x0, y, pw, rowH - 4, {
      k: item.shares[0]?.key,
      t: item.title,
      d: [headDetail, ...shareDetails],
    });
  });

  // 底部图例与汇总
  const footY = listY + listH + 14;
  st.rule(s, x0, footY, pw, 'thin');
  const legY = footY + 34;
  let lx = hx0;
  const restCount = Math.max(0, data.totalCount - data.shown.length);
  const rightSummary = restCount
    ? T(m, `精选 ${data.shown.length} / ${data.totalCount} 条（其余 ${restCount} 条已汇总）`, `Showing ${data.shown.length} of ${data.totalCount} (+${restCount} more)`)
    : T(m, `共 ${data.totalCount} 条交付记录`, `${data.totalCount} delivery units`);
  const summaryW = measure(rightSummary, st.f.body, 12);
  const maxLegX = hx1 - summaryW - 24;

  for (const k of data.participants.slice(0, 6)) {
    const a = agentOfKey(m, k);
    const label = labelOfKey(m, k);
    const tw = measure(label, st.f.body, 13);
    if (lx + tw + 30 > maxLegX) break;
    s.add(rect(lx, legY - 9, 11, 11, { fill: paintOfKey(s, st, m, k), rx: Math.min(3, st.radius) }));
    s.text(label, lx + 17, legY + 1, { font: st.f.body, size: 13, fill: st.c.soft });
    s.hit(lx - 2, legY - 14, tw + 24, 22, a ? tip(m, a) : { k, t: label });
    lx += tw + 30;
  }

  s.text(rightSummary, hx1, legY + 1, { font: st.f.body, size: 12, fill: st.c.faint, anchor: 'end', maxW: (hx1 - hx0) * 0.45 });

  return s;
}
