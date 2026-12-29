// 跨项目汇总：把几个项目的档案并成一份，格式和单个项目一样，所以每种作品都能直接画「全部项目」。
// 加得起来的（行数、按天、按周、作息、会话、证据等级、板块）相加；版本是各项目自己的，不合并；
// 文件路径、项（PR / 提交）前面加上项目名，免得不同项目的同名文件、同号 PR 混在一起。

import { isSubWindow, isWindowActive, sliceCredits, type DateWindow } from './slice.ts';

export interface Part { name: string; raw: any }

const num = (x: unknown) => (typeof x === 'number' && isFinite(x) ? x : 0);
const roundUsd = (x: number) => Math.round(x * 1e6) / 1e6;
function combineCostSource(sources: Set<string>): string {
  if (sources.has('mixed') || (sources.has('catalog') && sources.has('blended'))) return 'mixed';
  if (sources.has('catalog')) return 'catalog';
  if (sources.has('blended')) return 'blended';
  return 'unknown';
}
/** 两个只含数字（可以嵌套）的对象相加 */
function addInto(dst: any, src: any) {
  for (const [k, v] of Object.entries(src ?? {})) {
    if (typeof v === 'number') dst[k] = num(dst[k]) + v;
    else if (v && typeof v === 'object' && !Array.isArray(v)) addInto((dst[k] ??= {}), v);
  }
  return dst;
}

export function mergeCredits(parts: Part[], lang: 'zh' | 'en' = 'zh', window?: DateWindow | null): any {
  const validParts = parts.filter((p) => p.raw && typeof p.raw === 'object');
  const windowActive = isWindowActive(window);
  const subWindowed = windowActive && validParts.some((p) => isSubWindow(p.raw, window));
  const ps = windowActive
    ? validParts.map(({ name, raw }) => ({ name, raw: sliceCredits(raw, window) }))
    : validParts;
  const contributors = new Map<string, any>();
  const breakdown = new Map<string, any>();
  const breakdownCostSources = new Map<string, Set<string>>();
  const breakdownHasCost = new Set<string>();
  const authors = new Map<string, any>();
  const weeks = new Map<string, any>(), days = new Map<string, any>();
  const coverage = new Map<string, any>();
  const clock: number[][] = Array.from({ length: 7 }, () => Array(24).fill(0));
  const totals: any = {}, human: any = {};
  const totalCostSources = new Set<string>();
  let totalCostUsd = 0, hasTotalCost = false, hasAnyCostField = false, pricingVersion: string | undefined;
  const files: any[] = [], sessions: any[] = [], units: any[] = [], directors: any[] = [];
  let from = '', to = '', conflictLines = 0, generatedAt = '';
  let hasClock = false;
  for (const { name, raw } of ps) {
    for (const c of raw.contributors ?? []) {
      const e = contributors.get(c.id);
      if (!e) contributors.set(c.id, structuredClone(c));
      else e.roles = [...new Set([...(e.roles ?? []), ...(c.roles ?? [])])];
    }
    for (const b of raw.breakdown ?? []) {
      const { contributor, byVersion: _v, acceptanceRate: _ar, costUsd, costSource, ...rest } = b;
      if (subWindowed) {
        delete rest.linesSurviving;
        delete rest.linesWritten;
      }
      const dst = breakdown.get(contributor) ?? breakdown.set(contributor, { contributor }).get(contributor);
      addInto(dst, rest);
      if (!subWindowed) {
        if (typeof costUsd === 'number' && isFinite(costUsd)) {
          dst.costUsd = roundUsd(num(dst.costUsd) + costUsd);
          breakdownHasCost.add(contributor);
        } else if (costUsd === null && !breakdownHasCost.has(contributor)) {
          dst.costUsd = null;
        }
        if (typeof costSource === 'string') {
          const set = breakdownCostSources.get(contributor) ?? breakdownCostSources.set(contributor, new Set()).get(contributor)!;
          set.add(costSource);
        }
      }
    }
    if (!subWindowed) {
      // 提交者按 id 相加；「你」在各项目里 id 可能不同，渲染时都归到「你」那一行
      for (const a of raw.authors ?? []) {
        const e = authors.get(a.id) ?? authors.set(a.id, { id: a.id, me: !!a.me, linesAdded: 0, by: {}, ...(a.name ? { name: a.name } : {}) }).get(a.id);
        e.linesAdded += num(a.linesAdded);
        addInto(e.by, a.by);
      }
    }
    for (const w of raw.timeline ?? []) addInto((weeks.get(w.week) ?? weeks.set(w.week, { week: w.week, byContributor: {} }).get(w.week)).byContributor, w.byContributor);
    for (const d of raw.days ?? []) addInto((days.get(d.date) ?? days.set(d.date, { date: d.date, by: {} }).get(d.date)).by, d.by);
    for (const cv of raw.coverage ?? []) {
      const e = coverage.get(cv.name);
      if (!e) coverage.set(cv.name, { ...cv, _n: 1 });
      else {
        e.from = e.from < cv.from ? e.from : cv.from; e.to = e.to > cv.to ? e.to : cv.to;
        if (cv.best === 'verified') e.best = 'verified';
        e.verifiedShare = (e.verifiedShare * e._n + num(cv.verifiedShare)) / (e._n + 1); e._n++;
      }
    }
    if (!subWindowed && Array.isArray(raw.clock) && raw.clock.length) {
      hasClock = true;
      raw.clock.forEach((row: number[], i: number) => row?.forEach((v, j) => { if (clock[i]) clock[i][j] += num(v); }));
    }
    const { acceptanceRate: _tar, costUsd: tCostUsd, costSource: tCostSource, pricingVersion: tPv, ...restTotals } = raw.totals ?? {};
    addInto(totals, restTotals);
    if (!subWindowed) {
      if (typeof tCostUsd === 'number' && isFinite(tCostUsd)) {
        totalCostUsd += tCostUsd;
        hasTotalCost = true;
        hasAnyCostField = true;
      } else if (tCostUsd === null) {
        hasAnyCostField = true;
      }
      if (typeof tCostSource === 'string') {
        totalCostSources.add(tCostSource);
        hasAnyCostField = true;
      }
      if (!pricingVersion && typeof tPv === 'string') pricingVersion = tPv;
    }
    addInto(human, raw.human);
    if (!subWindowed) {
      for (const f of raw.files ?? []) files.push(f.path ? { ...f, path: `${name}/${f.path}` } : f);
    }
    sessions.push(...(raw.sessions ?? []));
    for (const u of raw.units ?? []) units.push({ ...u, id: `${name}:${u.id}`, title: u.title ? `${name} · ${u.title}` : name, version: undefined });
    directors.push(...(raw.directors ?? []));
    const hasPartActivity = (raw.days?.length ?? 0) > 0 || (raw.sessions?.length ?? 0) > 0 || (raw.units?.length ?? 0) > 0 || num(raw.totals?.linesAdded) > 0;
    const r = raw.project?.range ?? {};
    if (!subWindowed || hasPartActivity) {
      if (r.from && (!from || r.from < from)) from = r.from;
      if (r.to && (!to || r.to > to)) to = r.to;
    }
    conflictLines += num(raw.conflictLines);
    if ((raw.generatedAt ?? '') > generatedAt) generatedAt = raw.generatedAt;
  }
  sessions.sort((a, b) => num(a.start) - num(b.start));
  const dayList = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  totals.days = dayList.length;
  totals.units = units.length;
  if (subWindowed) {
    delete totals.linesSurviving;
    delete totals.linesWritten;
    delete totals.binaryFiles;
    delete totals.humanOverrides;
    if (!from && !to) {
      from = window?.from ?? '';
      to = window?.to ?? '';
    }
  } else {
    if (hasAnyCostField) {
      totals.costUsd = hasTotalCost ? roundUsd(totalCostUsd) : null;
      totals.costSource = combineCostSource(totalCostSources);
      if (pricingVersion) totals.pricingVersion = pricingVersion;
    }
    let aiLinesAdded = 0;
    for (const b of breakdown.values()) {
      const c = contributors.get(b.contributor);
      const isAgent = c ? c.kind === 'agent' : b.contributor.startsWith('a:');
      if (isAgent) aiLinesAdded += num(b.linesAdded);
      const srcs = breakdownCostSources.get(b.contributor);
      if (srcs?.size) b.costSource = combineCostSource(srcs);
      if (num(b.linesWritten) > 0) {
        b.acceptanceRate = Math.round(Math.min(1, num(b.linesAdded) / b.linesWritten) * 1000) / 1000;
      }
    }
    if (num(totals.linesWritten) > 0) {
      totals.acceptanceRate = Math.round(Math.min(1, aiLinesAdded / totals.linesWritten) * 1000) / 1000;
    } else if (ps.some(({ raw }) => raw.totals && 'acceptanceRate' in raw.totals)) {
      totals.acceptanceRate = null;
    }
  }
  const tzOffset = ps.find((p) => typeof p.raw.tzOffset === 'number')?.raw.tzOffset;
  return {
    schemaVersion: 0,
    project: { name: lang === 'zh' ? '全部项目' : 'All projects', repos: [], range: { from, to } },
    /** 汇总了哪些项目：各自的名字、时间、行数与开销 */
    projects: ps.map(({ name, raw }) => ({
      name,
      range: raw.project?.range ?? {},
      linesAdded: num(raw.totals?.linesAdded),
      commits: num(raw.totals?.commits),
      ...(raw.totals && 'costUsd' in raw.totals ? { costUsd: typeof raw.totals.costUsd === 'number' && isFinite(raw.totals.costUsd) ? raw.totals.costUsd : null } : {}),
      ...(raw.totals && 'acceptanceRate' in raw.totals ? { acceptanceRate: typeof raw.totals.acceptanceRate === 'number' && isFinite(raw.totals.acceptanceRate) ? raw.totals.acceptanceRate : null } : {}),
      ...(raw.totals && 'humanOverrides' in raw.totals ? { humanOverrides: num(raw.totals.humanOverrides) } : {}),
    })),
    generatedAt,
    ...(tzOffset !== undefined ? { tzOffset } : {}),
    level: ps[0]?.raw.level,
    versions: [],
    coverage: [...coverage.values()].map(({ _n, ...c }) => c).sort((a, b) => String(a.from).localeCompare(String(b.from))),
    directors,
    contributors: [...contributors.values()],
    totals,
    breakdown: [...breakdown.values()].sort((a, b) => num(b.linesAdded) - num(a.linesAdded)),
    ...(subWindowed ? {} : { authors: [...authors.values()].sort((a, b) => b.linesAdded - a.linesAdded) }),
    ...(Object.keys(human).length ? { human } : {}),
    timeline: [...weeks.values()].sort((a, b) => a.week.localeCompare(b.week, 'en', { numeric: true })),
    days: dayList,
    ...(subWindowed ? {} : { clock: hasClock ? clock : [] }),
    ...(subWindowed ? {} : { files: files.sort((a, b) => num(b.lines) - num(a.lines)) }),
    sessions,
    units: units.sort((a, b) => String(a.date).localeCompare(String(b.date))),
    ...(subWindowed ? {} : { conflictLines }),
  };
}
