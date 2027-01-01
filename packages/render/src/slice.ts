// 渲染层时间窗口切片器：按闭区间 [from, to] 筛选已有 credits.json 归档。
// 只从带日期的数组重新汇总可准确切片的指标；无法从归档切片的仅全生命周期字段
// （files、authors、clock、totals.linesSurviving、totals.linesWritten、totals.binaryFiles）
// 在子窗口生效时直接省略，绝不按比例估算或伪造。

import type { Credits, DateStr } from '../../schema/types.ts';
import { tzOf } from './data.ts';

export interface DateWindow {
  from?: string;
  to?: string;
}

export type WindowLang = 'zh' | 'en';

const DAY_MS = 86400000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_YEAR = /^\d{4}$/;
const ISO_WEEK = /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/;

const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : 0);

/** 严格校验 YYYY-MM-DD 格式及真实日历日期（拒绝如 2026-02-30） */
export function isValidDate(s: unknown): s is DateStr {
  if (typeof s !== 'string' || !ISO_DATE.test(s)) return false;
  const ms = Date.parse(s + 'T00:00:00Z');
  return Number.isFinite(ms) && isoDate(ms) === s;
}

/** 严格校验四位年份 */
export function isValidYear(s: unknown): s is string {
  return typeof s === 'string' && ISO_YEAR.test(s);
}

/** 校验并归一化 --year / --from / --to 为闭区间 DateWindow；未指定时返回 null */
export function parseDateWindow(
  input: { year?: string; from?: string; to?: string },
  lang: WindowLang = 'zh',
): DateWindow | null {
  const L = (zh: string, en: string) => (lang === 'en' ? en : zh);
  const year = input.year?.trim();
  const from = input.from?.trim();
  const to = input.to?.trim();

  if (input.year !== undefined && !year) {
    throw new Error(L('--year 需要四位年份（例如 2026）', '--year requires a four-digit year (e.g. 2026)'));
  }
  if (input.from !== undefined && !from) {
    throw new Error(L('--from 需要 YYYY-MM-DD 格式的日期', '--from requires a date in YYYY-MM-DD format'));
  }
  if (input.to !== undefined && !to) {
    throw new Error(L('--to 需要 YYYY-MM-DD 格式的日期', '--to requires a date in YYYY-MM-DD format'));
  }

  if (year && (from || to)) {
    throw new Error(L('不能同时指定 --year 和 --from / --to', 'Cannot combine --year with --from or --to'));
  }
  if (year) {
    if (!isValidYear(year)) {
      throw new Error(L(`无效年份：${year}；请使用四位年份（例如 2026）`, `Invalid year: ${year}; expected a four-digit year (e.g. 2026)`));
    }
    return { from: `${year}-01-01`, to: `${year}-12-31` };
  }
  if (!from && !to) return null;
  if (from && !isValidDate(from)) {
    throw new Error(L(`无效起始日期：${from}；请使用 YYYY-MM-DD 格式`, `Invalid --from date: ${from}; expected YYYY-MM-DD`));
  }
  if (to && !isValidDate(to)) {
    throw new Error(L(`无效结束日期：${to}；请使用 YYYY-MM-DD 格式`, `Invalid --to date: ${to}; expected YYYY-MM-DD`));
  }
  if (from && to && from > to) {
    throw new Error(L(`日期范围倒置：起始日期 ${from} 晚于结束日期 ${to}`, `Inverted date range: start date ${from} is after end date ${to}`));
  }
  return { ...(from ? { from } : {}), ...(to ? { to } : {}) };
}

export function isWindowActive(window?: DateWindow | null): window is DateWindow {
  return !!(window && (window.from || window.to));
}

export function formatWindowLabel(window: DateWindow | null | undefined, lang: WindowLang = 'zh'): string {
  if (!isWindowActive(window)) return lang === 'en' ? 'All time' : '全部时间';
  const { from, to } = window;
  if (from && to && from.slice(0, 4) === to.slice(0, 4) && from.endsWith('-01-01') && to.endsWith('-12-31')) {
    return from.slice(0, 4);
  }
  if (from && to) return from === to ? from : `${from} → ${to}`;
  if (from) return lang === 'en' ? `From ${from}` : `${from} 起`;
  return lang === 'en' ? `Until ${to}` : `截至 ${to}`;
}

function mondayOf(date: string): string {
  const ms = Date.parse(date + 'T00:00:00Z');
  const dow = (new Date(ms).getUTCDay() + 6) % 7;
  return isoDate(ms - dow * DAY_MS);
}

/** ISO 周 YYYY-Www 对应的起止日期 [周一, 周日] */
function isoWeekBounds(week: string): [string, string] | null {
  const m = ISO_WEEK.exec(week);
  if (!m) return null;
  const firstMonday = Date.parse(mondayOf(`${m[1]}-01-04`) + 'T00:00:00Z');
  const startMs = firstMonday + (Number(m[2]) - 1) * 7 * DAY_MS;
  return [isoDate(startMs), isoDate(startMs + 6 * DAY_MS)];
}

/** YYYY-MM-DD 对应的 ISO 周 YYYY-Www */
function isoWeekOf(date: string): string {
  const ms = Date.parse(date + 'T00:00:00Z');
  const dow = (new Date(ms).getUTCDay() + 6) % 7; // Mon=0 .. Sun=6
  const thursdayMs = ms + (3 - dow) * DAY_MS;
  const isoYear = new Date(thursdayMs).getUTCFullYear();
  const firstMondayMs = Date.parse(mondayOf(`${isoYear}-01-04`) + 'T00:00:00Z');
  const weekNum = Math.floor((thursdayMs - firstMondayMs) / (7 * DAY_MS)) + 1;
  return `${isoYear}-W${String(weekNum).padStart(2, '0')}`;
}

function sessionDate(s: { start?: number; end?: number }, offset: number): string {
  const ts = typeof s.start === 'number' && Number.isFinite(s.start) && s.start > 0
    ? s.start
    : typeof s.end === 'number' && Number.isFinite(s.end) && s.end > 0
      ? s.end
      : 0;
  if (!ts) return '';
  const d = new Date((ts + offset) * 1000);
  if (!Number.isFinite(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function inWindow(date: string, from?: string, to?: string): boolean {
  if (!isValidDate(date)) return false;
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
}

/** 收集归档的整体起止日期（用于判断请求窗口是否严格为子窗口） */
function archiveBounds(raw: any): { min: string; max: string } {
  let min = '', max = '';
  const add = (d: unknown) => {
    if (!isValidDate(d)) return;
    if (!min || d < min) min = d;
    if (!max || d > max) max = d;
  };
  add(raw?.project?.range?.from);
  add(raw?.project?.range?.to);
  for (const d of raw?.days ?? []) add(d?.date);
  for (const u of raw?.units ?? []) add(u?.date);
  for (const v of raw?.versions ?? []) add(v?.date);
  for (const c of raw?.coverage ?? []) { add(c?.from); add(c?.to); }
  const offset = tzOf(raw);
  for (const s of raw?.sessions ?? []) add(sessionDate(s, offset));
  for (const w of raw?.timeline ?? []) {
    const b = typeof w?.week === 'string' ? isoWeekBounds(w.week) : null;
    if (b) { add(b[0]); add(b[1]); }
  }
  return { min, max };
}

/** 检测归档中出现的所有四位日历年（降序，最新年份在前） */
export function availableYears(raw: Credits | any): string[] {
  if (!raw || typeof raw !== 'object') return [];
  const years = new Set<string>();
  const addDate = (d: unknown) => {
    if (isValidDate(d)) years.add(d.slice(0, 4));
  };
  const r = raw.project?.range;
  if (isValidDate(r?.from) && isValidDate(r?.to)) {
    const y0 = Number(r.from.slice(0, 4)), y1 = Number(r.to.slice(0, 4));
    for (let y = y0; y <= y1; y++) years.add(String(y));
  } else {
    addDate(r?.from);
    addDate(r?.to);
  }
  for (const d of raw.days ?? []) addDate(d?.date);
  for (const u of raw.units ?? []) addDate(u?.date);
  for (const v of raw.versions ?? []) addDate(v?.date);
  for (const c of raw.coverage ?? []) { addDate(c?.from); addDate(c?.to); }
  const offset = tzOf(raw);
  for (const s of raw.sessions ?? []) addDate(sessionDate(s, offset));
  for (const w of raw.timeline ?? []) {
    const b = typeof w?.week === 'string' ? isoWeekBounds(w.week) : null;
    if (b) { addDate(b[0]); addDate(b[1]); }
  }
  return [...years].sort((a, b) => b.localeCompare(a));
}

/** 判断请求窗口是否排除了归档的部分生命周期（即子窗口切片生效） */
export function isSubWindow(raw: any, window?: DateWindow | null): boolean {
  if (!isWindowActive(window)) return false;
  const { from, to } = window;
  const { min, max } = archiveBounds(raw);
  if (!min || !max) return true;
  if (from && from > min) return true;
  if (to && to < max) return true;
  return false;
}

/** 按闭区间 [from, to] 切片 Credits 归档。未启用窗口或窗口覆盖全生命周期时原样返回。 */
export function sliceCredits(raw: any, window?: DateWindow | null): any {
  if (!raw || typeof raw !== 'object' || !isWindowActive(window)) return raw;
  const from = window.from && isValidDate(window.from) ? window.from : undefined;
  const to = window.to && isValidDate(window.to) ? window.to : undefined;
  if (!from && !to) return raw;
  if (from && to && from > to) {
    throw new Error(`Inverted date range: ${from} > ${to}`);
  }
  if (!isSubWindow(raw, { from, to })) return raw;

  const offset = tzOf(raw);
  const allContribs: any[] = Array.isArray(raw.contributors) ? raw.contributors : [];
  const contribById = new Map(allContribs.map((c) => [c.id, c]));
  const knownTools = new Set<string>(allContribs.filter((c) => c?.harness).map((c) => String(c.harness)));

  // 1. 筛选各带日期数组
  const hasDays = Array.isArray(raw.days);
  const filteredDays = (raw.days ?? []).filter((d: any) => inWindow(d?.date, from, to));

  const hasSessions = Array.isArray(raw.sessions);
  const filteredSessions = (raw.sessions ?? []).filter((s: any) => {
    const d = sessionDate(s, offset);
    return !!d && inWindow(d, from, to);
  });

  const filteredUnits = (raw.units ?? []).filter((u: any) => inWindow(u?.date, from, to));
  const filteredVersions = (raw.versions ?? []).filter((v: any) => inWindow(v?.date, from, to));

  const filteredCoverage = (raw.coverage ?? []).flatMap((cv: any) => {
    if (!isValidDate(cv?.from) || !isValidDate(cv?.to)) return [];
    if (from && cv.to < from) return [];
    if (to && cv.from > to) return [];
    const cFrom = from && cv.from < from ? from : cv.from;
    const cTo = to && cv.to > to ? to : cv.to;
    return [{ ...cv, from: cFrom, to: cTo }];
  });

  // 2. 判断 days 是否为旧版纯工具名粒度（如 catnap.json），并筛选/重建 timeline
  const daysHaveBareTools = (raw.days ?? []).some((d: any) =>
    Object.keys(d?.by ?? {}).some((k) => !contribById.has(k) && !k.includes(':') && knownTools.has(k)),
  );

  let filteredTimeline: { week: string; byContributor: Record<string, number> }[] | undefined;
  if (Array.isArray(raw.timeline)) {
    if (hasDays && !daysHaveBareTools) {
      const weeks = new Map<string, Record<string, number>>();
      for (const d of filteredDays) {
        const wk = isoWeekOf(d.date);
        const by = weeks.get(wk) ?? weeks.set(wk, {}).get(wk)!;
        for (const [id, v] of Object.entries(d.by ?? {})) {
          const val = num(v);
          if (val > 0) by[id] = (by[id] ?? 0) + val;
        }
      }
      filteredTimeline = [...weeks.entries()]
        .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
        .map(([week, byContributor]) => ({ week, byContributor }));
    } else {
      filteredTimeline = raw.timeline.filter((w: any) => {
        const b = typeof w?.week === 'string' ? isoWeekBounds(w.week) : null;
        if (!b) return false;
        if (from && b[1] < from) return false;
        if (to && b[0] > to) return false;
        return true;
      });
    }
  }

  // 3. 基于窗口内的带日期数组重新计算 breakdown 行数总计
  const normalizeId = (id: string) => {
    if (contribById.has(id) || id === 'unattributed' || id.includes(':')) return id;
    if (knownTools.has(id)) return `a:${id}`;
    return id;
  };

  const lineTotals = new Map<string, number>();
  const addLines = (id: string, v: unknown) => {
    const val = num(v);
    if (val <= 0) return;
    const key = normalizeId(id);
    lineTotals.set(key, (lineTotals.get(key) ?? 0) + val);
  };

  if (hasDays && (raw.days?.length ?? 0) > 0) {
    for (const d of filteredDays) {
      for (const [id, v] of Object.entries(d.by ?? {})) addLines(id, v);
    }
  } else if (filteredTimeline && (raw.timeline?.length ?? 0) > 0) {
    for (const w of filteredTimeline) {
      for (const [id, v] of Object.entries(w.byContributor ?? {})) addLines(id, v);
    }
  } else if (Array.isArray(raw.units) && raw.units.length > 0) {
    for (const u of filteredUnits) {
      const lines = num(u.lines);
      if (!lines) continue;
      for (const s of u.shares ?? []) {
        const share = typeof s?.share === 'number' && Number.isFinite(s.share) && s.share > 0 ? s.share : 0;
        if (share > 0) addLines(String(s.contributor), Math.round(lines * share));
      }
    }
  }

  const breakdown = [...lineTotals.entries()]
    .filter(([, linesAdded]) => linesAdded > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([contributor, linesAdded]) => ({ contributor, linesAdded }));

  // 4. 筛选在当前窗口中实际出现的 contributors（避免其他年份的模型混入）
  const activeIds = new Set<string>();
  const activeTools = new Set<string>();
  const markId = (id: string) => {
    activeIds.add(id);
    if (id.startsWith('a:') && !id.includes('/')) activeTools.add(id.slice(2));
    else if (knownTools.has(id)) activeTools.add(id);
  };
  for (const b of breakdown) markId(b.contributor);
  for (const d of filteredDays) for (const id of Object.keys(d.by ?? {})) markId(id);
  for (const w of filteredTimeline ?? []) for (const id of Object.keys(w.byContributor ?? {})) markId(id);
  for (const s of filteredSessions) if (s?.contributor) markId(String(s.contributor));
  for (const u of filteredUnits) for (const s of u.shares ?? []) if (s?.contributor) markId(String(s.contributor));

  const contributors = allContribs.filter((c) =>
    activeIds.has(c.id) || (c.harness && activeTools.has(c.harness) && !c.model),
  );

  // 5. 重新计算 totals（省略仅全生命周期字段：linesSurviving, linesWritten, binaryFiles）
  const linesAdded = breakdown.reduce((sum, b) => sum + b.linesAdded, 0);
  const commits = filteredUnits.reduce((sum: number, u: any) => sum + (Array.isArray(u?.commits) ? u.commits.length : 0), 0);
  const nonReviewSessions = filteredSessions.filter((s: any) => !s?.review);
  const hasSessionTokens = hasSessions && raw.sessions.some((s: any) => typeof s?.tokens === 'number' && Number.isFinite(s.tokens));

  const totals: Record<string, number> = {
    linesAdded,
    days: filteredDays.length,
    units: filteredUnits.length,
    commits,
  };
  if (hasSessions) {
    totals.sessions = nonReviewSessions.length;
  }
  if (hasSessionTokens) {
    totals.tokens = filteredSessions.reduce((sum: number, s: any) => sum + num(s?.tokens), 0);
  }

  // 6. 重新计算 human.prompts（仅当 sessions 带 prompts 时；不沿用全生命周期 human 字段）
  const hasSessionPrompts = hasSessions && raw.sessions.some((s: any) => typeof s?.prompts === 'number' && Number.isFinite(s.prompts));
  const human = hasSessionPrompts
    ? { prompts: filteredSessions.reduce((sum: number, s: any) => sum + num(s?.prompts), 0) }
    : undefined;

  // 7. 重新计算 project.range（取窗口内实际匹配日期的首末；无匹配时保留请求窗口）
  let rangeFrom = '', rangeTo = '';
  const trackRange = (d: string) => {
    if (!isValidDate(d)) return;
    if (!rangeFrom || d < rangeFrom) rangeFrom = d;
    if (!rangeTo || d > rangeTo) rangeTo = d;
  };
  for (const d of filteredDays) trackRange(d.date);
  for (const s of filteredSessions) trackRange(sessionDate(s, offset));
  for (const u of filteredUnits) trackRange(u.date);
  for (const v of filteredVersions) trackRange(v.date);
  if (!rangeFrom && !rangeTo && filteredTimeline?.length) {
    for (const w of filteredTimeline) {
      const b = isoWeekBounds(w.week);
      if (!b) continue;
      const clampedStart = from && b[0] < from ? from : b[0];
      const clampedEnd = to && b[1] > to ? to : b[1];
      if (clampedStart <= clampedEnd) {
        trackRange(clampedStart);
        trackRange(clampedEnd);
      }
    }
  }
  const range: { from?: string; to?: string } = rangeFrom || rangeTo
    ? { from: rangeFrom, to: rangeTo }
    : { ...(from ? { from } : {}), ...(to ? { to } : {}) };

  // 8. 组装切片结果（显式省略 files、authors、clock 及仅全生命周期 totals 字段）
  const {
    files: _files,
    authors: _authors,
    clock: _clock,
    conflictLines: _conflictLines,
    human: _human,
    ...rest
  } = raw;

  return {
    ...rest,
    project: {
      ...(raw.project ?? {}),
      range,
    },
    contributors,
    totals,
    breakdown,
    ...(human ? { human } : {}),
    ...(filteredTimeline !== undefined ? { timeline: filteredTimeline } : {}),
    ...(hasDays ? { days: filteredDays } : {}),
    ...(hasSessions ? { sessions: filteredSessions } : {}),
    units: filteredUnits,
    ...(Array.isArray(raw.versions) ? { versions: filteredVersions } : {}),
    ...(Array.isArray(raw.coverage) ? { coverage: filteredCoverage } : {}),
  };
}
