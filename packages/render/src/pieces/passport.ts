// 归因可信度护照：口径、基线提交、分段覆盖区间、证据分级占比与核验项。
import { Scene, rect, mix, measure } from '../svg.ts';
import { styleProgress } from '../motion.ts';
import { materialEnter } from '../material-motion.ts';
import type { Model } from '../data.ts';
import { fmt, pct } from '../data.ts';
import type { Style } from '../style.ts';
import { T, canvas, plateCorner, range, sign, type PieceOpts } from './common.ts';
import { valueBar } from './value-bar.ts';

function levelLabel(m: Model, level: string): string {
  if (level === 'strict') return T(m, '严格口径 · STRICT', 'STRICT');
  if (level === 'standard') return T(m, '标准口径 · STANDARD', 'STANDARD');
  if (level === 'loose') return T(m, '宽松口径 · LOOSE', 'LOOSE');
  return T(m, '未标注口径', 'UNSPECIFIED');
}

function evidenceLabel(m: Model, best: string): string {
  if (best === 'verified') return T(m, '逐行日志', 'VERIFIED');
  if (best === 'manual') return T(m, '人工标注', 'MANUAL');
  if (best === 'declared') return T(m, '明确声明', 'DECLARED');
  if (best === 'inferred') return T(m, '推断归因', 'INFERRED');
  return T(m, '未确认', 'UNATTRIBUTED');
}

export function passport(m: Model, st: Style, o: PieceOpts): Scene | null {
  const { level, head, conflictLines, binaryFiles } = m.audit;
  if (!m.linesAdded && !m.coverage.length && !level && !head) return null;

  const t = o.t ?? 1;
  const W = 1120;
  const corner = plateCorner(st, W);
  const spans = m.coverage.slice(0, 6);
  const covSectionH = spans.length ? 46 + spans.length * 58 : 74;
  const innerH = 196 + 150 + covSectionH + 156 + Math.max(0, corner - 12);
  const { s, c } = canvas(m, st, W, innerH, 34);

  const x0 = c.x + 54;
  const x1 = c.x + c.w - 54;
  const cw = x1 - x0;
  const hx0 = Math.max(x0, c.x + (c.corner ?? 0) + 14);
  const hx1 = Math.min(x1, c.x + c.w - (c.corner ?? 0) - 14);

  // 护照抬头与官方口径印章
  const shortHead = head ? head.slice(0, 7) : '—';
  const stampText = level ? level.toUpperCase() : T(m, '未标注', 'N/A');
  const stampW = Math.max(132, Math.min(220, measure(stampText, st.f.label, 14, 0.12) + 34));
  materialEnter(s, st, styleProgress(st, t, 0, 0.25), { x: hx0, y: c.y + 34, w: hx1 - hx0, h: 126 }, () => {
    st.label(s, T(m, '归因护照 · 可信度核验', 'ATTRIBUTION PASSPORT · VERIFICATION'), hx0, c.y + 56, { size: 13, fill: st.c.accent, maxW: hx1 - hx0 - stampW - 20 });
    st.title(s, m.project || T(m, '未命名项目', 'Untitled'), hx0, c.y + 116, 46, 'start', { maxW: hx1 - hx0 - stampW - 24 });
    const meta = [range(m), head ? `HEAD ${shortHead}` : ''].filter(Boolean).join(' · ');
    if (meta) s.text(meta, hx0, c.y + 148, { font: st.f.mono, size: 14, fill: st.c.soft, maxW: hx1 - hx0 - stampW - 20 });

    // 右上角检验证书章
    const sx = hx1 - stampW;
    const sy = c.y + 42;
    s.add(rect(sx, sy, stampW, 64, { fill: 'none', stroke: st.c.accent, strokeWidth: 2, rx: Math.min(st.radius || 4, 8) }));
    s.add(rect(sx + 4, sy + 4, stampW - 8, 56, { fill: st.c.accent, fillOpacity: 0.1, rx: Math.min(st.radius || 3, 6) }));
    s.text(stampText, sx + stampW / 2, sy + 30, { font: st.f.label, size: 14, fill: st.c.accent, anchor: 'middle', track: 0.1, maxW: stampW - 16 });
    s.text(shortHead, sx + stampW / 2, sy + 50, { font: st.f.mono, size: 13, fill: st.c.soft, anchor: 'middle', maxW: stampW - 16 });
    s.hit(sx, sy, stampW, 64, {
      k: 'passport-level',
      t: levelLabel(m, level),
      d: [head ? `HEAD: ${head}` : T(m, '未记录 HEAD 提交', 'No HEAD commit recorded')],
    });
  }, 'title');

  st.rule(s, x0, c.y + 174, cw, 'orn');

  // 第一部分：全局证据三级占比条
  const sec1Y = c.y + 206;
  let verifiedLines = 0;
  let declaredLines = 0;
  let inferredLines = 0;
  for (const a of m.agents) {
    verifiedLines += a.proof?.verified ?? 0;
    declaredLines += a.proof?.declared ?? 0;
    inferredLines += a.proof?.inferred ?? 0;
  }
  const unattrLines = m.unknown?.lines ?? 0;
  const proofTotal = Math.max(1, verifiedLines + declaredLines + inferredLines + unattrLines);

  const heroShare = spans.length === 1 ? spans[0].verifiedShare : m.verifiedShare;
  st.label(s, T(m, '全局证据构成', 'GLOBAL EVIDENCE MIX'), x0, sec1Y, { size: 13 });
  s.text(
    T(m, `逐行日志验证 ${pct(heroShare * 100)}`, `Line-verified ${pct(heroShare * 100)}`),
    x1, sec1Y, { font: st.f.mono, size: 14, fill: st.c.accent, anchor: 'end', maxW: cw * 0.5 },
  );

  const barY = sec1Y + 18;
  const barH = 26;
  const accentHex = st.c.accent.startsWith('#') ? st.c.accent : '#D97757';
  const segments = [
    { key: 'verified', label: T(m, '日志证据', 'Verified'), lines: verifiedLines, color: accentHex, hatch: false },
    { key: 'declared', label: T(m, '明确声明', 'Declared'), lines: declaredLines, color: mix(accentHex, st.c.paper, 0.42), hatch: false },
    { key: 'inferred', label: T(m, '推断', 'Inferred'), lines: inferredLines, color: mix(accentHex, st.c.paper, 0.7), hatch: false },
    { key: 'unattributed', label: T(m, '未确认', 'Unattributed'), lines: unattrLines, color: st.c.faint, hatch: true },
  ].filter((seg) => seg.lines > 0);

  st.track(s, x0, barY, cw, barH);
  let curX = x0;
  segments.forEach((seg, i) => {
    const sw = Math.max(3, (seg.lines / proofTotal) * cw);
    const clampedW = Math.min(sw, x1 - curX);
    if (clampedW > 0) {
      const k = styleProgress(st, t, 0.14 + i * 0.08, 0.52 + i * 0.08);
      valueBar(s, st, k, { x: curX, y: barY, w: clampedW, h: barH }, 'x', () => {
        const fill = seg.hatch ? st.hatch(s) : seg.color;
        s.add(rect(curX, barY, clampedW, barH, { fill, rx: Math.min(st.radius || 3, 4) }));
      });
      s.hit(curX, barY, clampedW, barH, {
        k: `ev-${seg.key}`,
        t: seg.label,
        d: [T(m, `${fmt(seg.lines)} 行 · ${pct((seg.lines / proofTotal) * 100)}`, `${fmt(seg.lines)} lines · ${pct((seg.lines / proofTotal) * 100)}`)],
      });
      curX += clampedW;
    }
  });

  // 证据图例
  const legY = barY + barH + 26;
  const legStep = cw / Math.max(1, segments.length);
  segments.forEach((seg, i) => {
    const lx = x0 + i * legStep;
    const fill = seg.hatch ? st.hatch(s) : seg.color;
    s.add(rect(lx, legY - 10, 12, 12, { fill, rx: 2 }));
    s.text(`${seg.label} ${pct((seg.lines / proofTotal) * 100)}`, lx + 18, legY + 1, {
      font: st.f.body, size: 13, fill: st.c.soft, maxW: legStep - 24,
    });
  });

  // 第二部分：分段覆盖区间条 coverage[]
  const sec2Y = sec1Y + 118;
  st.rule(s, x0, sec2Y - 16, cw, 'thin');
  st.label(s, T(m, '分段证据覆盖', 'PERIOD COVERAGE'), x0, sec2Y + 6, { size: 13 });
  if (spans.length > 0) {
    spans.forEach((sp, i) => {
      const ry = sec2Y + 26 + i * 58;
      const periodText = sp.name ? `${sp.name} (${sp.from} — ${sp.to})` : `${sp.from} — ${sp.to}`;
      const bestText = evidenceLabel(m, sp.best);
      const pctText = `${(sp.verifiedShare * 100).toFixed(1)}%`;
      const pillW = Math.min(132, measure(bestText, st.f.label, 11, 0.08) + 20);

      s.text(periodText, x0, ry + 16, { font: st.f.mono, size: 13, fill: st.c.ink, maxW: cw - pillW - 110 });
      const pillX = x1 - 74 - pillW;
      s.add(rect(pillX, ry + 2, pillW, 20, { fill: st.c.accent, fillOpacity: 0.14, rx: 4 }));
      s.text(bestText, pillX + pillW / 2, ry + 15, { font: st.f.label, size: 11, fill: st.c.accent, anchor: 'middle', maxW: pillW - 8 });
      st.num(s, pctText, x1, ry + 17, 16, 'end', { fill: st.c.ink });

      const trY = ry + 30;
      const trH = 12;
      st.track(s, x0, trY, cw, trH);
      const fillW = Math.max(sp.verifiedShare > 0 ? 4 : 0, sp.verifiedShare * cw);
      if (fillW > 0) {
        const covStart = Math.min(0.55, 0.24 + i * 0.06);
        valueBar(s, st, styleProgress(st, t, covStart, Math.min(0.95, covStart + 0.38)), { x: x0, y: trY, w: fillW, h: trH }, 'x', () => {
          st.bar(s, x0, trY, fillW, trH, st.c.accent, i);
        });
      }
      s.hit(x0, ry, cw, 48, {
        k: `cov-${i}`,
        t: periodText,
        d: [
          T(m, `最高证据等级：${bestText}`, `Best evidence: ${bestText}`),
          T(m, `逐行验证占比：${pctText}`, `Verified share: ${pctText}`),
        ],
      });
    });
  } else {
    s.text(T(m, '该档案未记录分段覆盖区间（coverage）', 'No period coverage spans recorded in this archive'), x0, sec2Y + 42, {
      font: st.f.body, size: 15, fill: st.c.faint, maxW: cw,
    });
  }

  // 第三部分：底部核验事实格（level / head / conflictLines / binaryFiles）
  const sec3Y = sec2Y + covSectionH + 14;
  st.rule(s, x0, sec3Y, cw, 'thin');

  const auditCells: { k: string; v: string; d: string[] }[] = [
    {
      k: T(m, '归因口径', 'Level'),
      v: level || '—',
      d: [levelLabel(m, level)],
    },
    {
      k: T(m, '基线提交', 'HEAD Commit'),
      v: shortHead,
      d: [head || T(m, '未记录 HEAD', 'No HEAD recorded')],
    },
    {
      k: T(m, '冲突行', 'Conflict Lines'),
      v: fmt(conflictLines),
      d: [T(m, `归因存在多方重叠冲突的代码行：${fmt(conflictLines)} 行`, `${fmt(conflictLines)} lines with conflicting attribution signals`)],
    },
    {
      k: T(m, '二进制文件', 'Binary Files'),
      v: fmt(binaryFiles),
      d: [T(m, `扫描时按规则排除统计的二进制文件：${fmt(binaryFiles)} 个`, `${fmt(binaryFiles)} binary files excluded from line attribution`)],
    },
  ];

  const cellW = cw / auditCells.length;
  const cellY = sec3Y + 24;
  auditCells.forEach((cell, i) => {
    const cx = x0 + i * cellW;
    const start = 0.48 + i * 0.08;
    materialEnter(s, st, styleProgress(st, t, start, start + 0.26), { x: cx, y: cellY, w: cellW - 12, h: 80 }, () => {
      st.num(s, cell.v, cx, cellY + 38, 30, 'start', { fill: i === 2 && conflictLines > 0 ? st.c.accent2 : st.c.ink });
      s.text(cell.k, cx, cellY + 66, { font: st.f.body, size: 15, fill: st.c.soft, maxW: cellW - 16 });
      s.hit(cx, cellY, cellW - 12, 80, { k: `audit-${i}`, t: cell.k, d: cell.d });
    });
  });

  sign(s, st, m, x1, cellY + 104);
  return s;
}
