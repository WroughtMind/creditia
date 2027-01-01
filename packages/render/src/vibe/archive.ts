import type { Credits, Contributor } from '../../../schema/types.ts';
import { tzOf } from '../data.ts';
import { TOOL_NAMES } from '../tool-names.ts';
import { splitModel } from './models.ts';

export type Lang = 'zh' | 'en';
export type Day = { date: string; lines: number | null };
type Archive = Credits & { directors?: { id: string; name?: string }[] };
export interface RollEntry {
  key: string; tool: string; model: string; family: string; lines: number | null; sessions: number | null;
}
export interface Appearance { index: number; lines: number | null; sessions: number | null }
export interface Period { date: string; rows: Appearance[] }
export interface ModelTokens { model: string; family: string; tokens: number }
const validCount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const count = (n: unknown) => validCount(n) ? n : 0;
const sum = (by: Record<string, number>) => Object.values(by).reduce((a, b) => a + count(b), 0);
const dayMs = 86400000;
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
function day(s: unknown): string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  const ts = Date.parse(s);
  return Number.isFinite(ts) && iso(ts) === s ? s : '';
}
function monday(date: string) {
  const ms = Date.parse(date);
  return iso(ms - ((new Date(ms).getUTCDay() + 6) % 7) * dayMs);
}
function dailyActivity(raw: Archive): Day[] {
  const daily = new Map<string, number | null>();
  for (const d of raw.days ?? []) {
    if (!day(d.date)) continue;
    if (d.by) daily.set(d.date, (daily.get(d.date) ?? 0) + sum(d.by));
    else if (!daily.has(d.date)) daily.set(d.date, null);
  }
  if (!daily.size) {
    for (const u of raw.units ?? []) if (day(u.date) && u.id?.startsWith('c:')) daily.set(u.date, null);
  }
  return [...daily].sort(([a], [b]) => a.localeCompare(b)).map(([date, lines]) => ({ date, lines }));
}
function longestStreak(days: Day[]) {
  let start = 0, best = 0, length = 0;
  for (let i = 0; i < days.length; i++) {
    if (i && Date.parse(days[i].date) - Date.parse(days[i - 1].date) !== dayMs) start = i;
    if (i - start + 1 > length) { best = start; length = i - start + 1; }
  }
  return days.slice(best, best + length);
}

function modelRoll(raw: Archive, from: string, to: string) {
  const offset = tzOf(raw), byId = new Map((raw.contributors ?? []).map(c => [c.id, c]));
  const tools = new Set([...byId.values()].filter(c => c.kind === 'agent').map(c => c.harness));
  const entries: RollEntry[] = [], index = new Map<string, number>();
  const periods = new Map<string, Map<number, Appearance>>();
  // Older archives keep tool-level days but model-level weeks. Preserve that exact resolution.
  const detailedWeeks = (raw.timeline ?? []).filter(w => /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/.test(w.week));
  const useWeekTotals = detailedWeeks.some(w => Object.keys(w.byContributor ?? {}).some(id => id.startsWith('a:') || byId.get(id)?.model))
    && (!(raw.days ?? []).length || (raw.days ?? []).some(d => Object.keys(d.by ?? {}).some(id => tools.has(id))));
  const weekly = useWeekTotals || !!from && !!to && Date.parse(to) - Date.parse(from) <= 42 * dayMs;
  function resolve(id: string, bare = false): number | null {
    const c = byId.get(id);
    if (c && (c.kind !== 'agent' || c.roles?.length && !c.roles.includes('author'))) return null;
    if (!c && !id.startsWith('a:') && !(bare && tools.has(id))) return null;
    const [harness, ...tail] = id.replace(/^a:/, '').split('/');
    const tool = c?.harness || harness, model = c?.model || tail.join('/');
    if (/^(github-actions|dependabot|renovate)$/.test(tool)) return null;
    const key = JSON.stringify([tool, model]);
    if (!index.has(key)) {
      index.set(key, entries.length);
      entries.push({ key, tool, model, family: c?.family || '', lines: null, sessions: raw.sessions ? 0 : null });
    }
    return index.get(key)!;
  }
  function appear(date: string, i: number) {
    const key = weekly ? monday(date) : date.slice(0, 7);
    const rows = periods.get(key) ?? new Map<number, Appearance>();
    periods.set(key, rows);
    if (!rows.has(i)) rows.set(i, { index: i, lines: null, sessions: raw.sessions ? 0 : null });
    return rows.get(i)!;
  }
  for (const b of raw.breakdown ?? []) {
    const i = resolve(b.contributor);
    if (i !== null && validCount(b.linesAdded)) entries[i].lines = (entries[i].lines ?? 0) + b.linesAdded;
  }
  const weekBuckets = useWeekTotals ? detailedWeeks.map(w => {
    const [year, week] = w.week.split('-W');
    const firstMonday = Date.parse(monday(year + '-01-04'));
    return { date: iso(firstMonday + (Number(week) - 1) * 7 * dayMs), by: w.byContributor };
  }) : [];
  const recordedWeeks = new Set(weekBuckets.map(w => w.date));
  const buckets = [...weekBuckets, ...(raw.days ?? []).filter(d => day(d.date) && !recordedWeeks.has(monday(d.date)))];
  for (const d of buckets) {
    if (!day(d.date)) continue;
    for (const [id, lines] of Object.entries(d.by ?? {})) {
      // Some archives only know the tool for a day. Never distribute those lines among its models.
      if (!byId.has(id) && tools.has(id) && entries.some(e => e.tool === id && e.model)) continue;
      const i = resolve(id, true);
      if (i !== null && lines > 0) {
        const row = appear(d.date, i);
        row.lines = (row.lines ?? 0) + lines;
      }
    }
  }
  const starts = Array.from({ length: 24 }, () => new Map<number, number>());
  let lastStop: number | null = null;
  const shiftMinute = (minute: number) => (minute + 18 * 60) % 1440;
  for (const s of raw.sessions ?? []) {
    if (s.review) continue;
    const i = resolve(s.contributor);
    if (i === null) continue;
    entries[i].sessions = (entries[i].sessions ?? 0) + 1;
    if (s.start > 0 && validCount(s.start)) {
      const at = new Date((s.start + offset) * 1000);
      if (Number.isFinite(at.getTime())) {
        const row = appear(iso(at.getTime()), i);
        row.sessions = (row.sessions ?? 0) + 1;
        const h = starts[at.getUTCHours()];
        h.set(i, (h.get(i) ?? 0) + 1);
      }
    }
    if (s.end > 0 && validCount(s.end)) {
      const at = new Date((s.end + offset) * 1000), minute = at.getUTCHours() * 60 + at.getUTCMinutes();
      if (Number.isFinite(minute) && (lastStop === null || shiftMinute(minute) > shiftMinute(lastStop))) lastStop = minute;
    }
  }
  for (const c of byId.values()) if (c.roles?.includes('author')) resolve(c.id);
  const groups: Period[] = [...periods].sort(([a], [b]) => a.localeCompare(b)).map(([date, rs]) => ({
    date, rows: [...rs.values()].sort((a, b) => (b.lines ?? 0) - (a.lines ?? 0) || (b.sessions ?? 0) - (a.sessions ?? 0)),
  }));
  const dated = new Set(groups.flatMap(p => p.rows.map(r => r.index)));
  const undated = entries.flatMap((_, i) => dated.has(i) ? [] : [{ index: i, lines: null, sessions: null }]);
  if (undated.length) groups.push({ date: '', rows: undated });
  const partners = starts.map(hour => {
    const first = [...hour].sort((a, b) => b[1] - a[1])[0];
    return first ? { index: first[0], starts: first[1] } : null;
  });
  return { entries, groups, weekly, partners, lastStop };
}

function sharedFile(raw: Archive) {
  const contributors = new Map((raw.contributors ?? []).map(c => [c.id, c]));
  let best: { path: string; models: string[]; lines: number } | null = null;
  for (const f of raw.files ?? []) {
    const models = new Set<string>();
    for (const [id, value] of Object.entries(f.by ?? {})) {
      const c = contributors.get(id);
      const model = c?.kind === 'agent' ? c.model : !c && id.startsWith('a:') ? id.split('/').slice(1).join('/') : '';
      if (value > 0 && model) models.add(splitModel(model).name);
    }
    if (models.size > 1 && (!best || f.lines > best.lines)) best = { path: f.path ?? '', models: [...models].sort(), lines: f.lines };
  }
  return best;
}

function sessionModelTokens(raw: Archive, contributors: Map<string, Contributor>): ModelTokens[] {
  const totals = new Map<string, ModelTokens>();
  for (const s of raw.sessions ?? []) {
    if (!validCount(s.tokens) || s.tokens <= 0) continue;
    const id = typeof s.contributor === 'string' ? s.contributor : '';
    const c = contributors.get(id);
    if (c?.kind === 'human' || c?.kind === 'unattributed' || id === 'unattributed' || id.startsWith('h:')) continue;
    const [, ...tail] = id.replace(/^a:/, '').split('/');
    const rawModel = c?.model || (id.startsWith('a:') ? tail.join('/') : '');
    if (!rawModel) continue;
    const parsed = splitModel(rawModel, c?.family || '');
    const existing = totals.get(parsed.name);
    if (existing) existing.tokens += s.tokens;
    else totals.set(parsed.name, { model: parsed.name, family: c?.family || (parsed.brand === 'unknown' ? '' : parsed.brand), tokens: s.tokens });
  }
  return [...totals.values()].sort((a, b) => b.tokens - a.tokens || a.model.localeCompare(b.model));
}

export function buildReplay(input: unknown, named = true) {
  const raw = input as Archive;
  if (!raw || typeof raw !== 'object' || typeof raw.project?.name !== 'string' ||
    raw.schemaVersion !== undefined && raw.schemaVersion !== 0) throw new Error('Invalid Creditia archive');
  for (const key of ['contributors', 'breakdown', 'units', 'days', 'files', 'clock', 'authors', 'sessions', 'directors'] as const) {
    if (raw[key] != null && !Array.isArray(raw[key])) throw new Error('Invalid Creditia archive');
  }
  const contributors = new Map((raw.contributors ?? []).map(c => [c.id, c]));
  const toolLines = new Map<string, number>();
  let attributed = 0, humanLines = 0, unknownLines = 0, botLines = 0;
  for (const b of raw.breakdown ?? []) {
    const c = contributors.get(b.contributor), n = count(b.linesAdded);
    attributed += n;
    if (c?.kind === 'human' || b.contributor.startsWith('h:')) { humanLines += n; continue; }
    if (c?.kind === 'unattributed' || b.contributor === 'unattributed') { unknownLines += n; continue; }
    const tool = c?.harness || (b.contributor.startsWith('a:') ? b.contributor.slice(2).split('/')[0] : '');
    if (/^(github-actions|dependabot|renovate)$/.test(tool) || String(c?.kind) === 'bot') { botLines += n; continue; }
    if (tool) toolLines.set(tool, (toolLines.get(tool) ?? 0) + n);
    else unknownLines += n;
  }
  const lines = validCount(raw.totals?.linesAdded) ? raw.totals.linesAdded : raw.breakdown?.length ? attributed : null;
  const days = dailyActivity(raw), streak = longestStreak(days);
  const from = day(raw.project.range?.from) || days.at(0)?.date || '', to = day(raw.project.range?.to) || days.at(-1)?.date || '';
  const roll = modelRoll(raw, from, to);
  const quiet = days.reduce<Day | null>((best, d) => d.lines !== null && (best?.lines == null || best.lines > d.lines) ? d : best, null);
  const agents = [...toolLines].filter(([, n]) => n > 0).sort((a,b) => b[1]-a[1]).map(([tool,n]) =>
    ({ tool, name: toolName(tool), lines: n, pct: lines ? n * 100 / lines : 0 }));
  const agentLines = agents.reduce((n, a) => n + a.lines, 0);
  const directors = new Set<string>();
  if (named) {
    const authors = new Map((raw.authors ?? []).map(a => [a.id,a]));
    for (const d of raw.directors ?? []) {
      const person = authors.get(d.id) ?? contributors.get(d.id) ?? d;
      if (person.name) directors.add(person.name);
    }
    for (const a of authors.values()) if (a.me && a.name) directors.add(a.name);
  }
  const humans = named ? [...new Set([...(raw.authors ?? []), ...(raw.contributors ?? []).filter((c: Contributor) => c.kind === 'human')].map(c => c.name).filter((n): n is string => !!n && !directors.has(n)))] : [];
  const hours = Array.from({ length: 24 }, (_, h) => (raw.clock ?? []).reduce((n, weekday) => n + count(weekday?.[h]), 0));
  const peak = hours.some(Boolean) ? hours.indexOf(Math.max(...hours)) : null;
  const titleOf = (title: string) => title?.split(/\s+Creditia-(?:Harness|Model|Lines):/i)[0]?.trim() ?? '';
  const units = (raw.units ?? []).filter(u => titleOf(u.title));
  const work = units.reduce<typeof units[number] | null>((a, b) => !a || count(b.lines) > count(a.lines) ? b : a, null);
  const namedModels = roll.entries.filter(e => e.model);
  const tokens = validCount(raw.totals?.tokens) ? raw.totals.tokens : null;
  const modelTokens = sessionModelTokens(raw, contributors);
  const costUsd = validCount(raw.totals?.costUsd) ? raw.totals.costUsd : null;
  const costSource = typeof raw.totals?.costSource === 'string' ? raw.totals.costSource : null;
  return {
    name: raw.project.name, from, to, commits: validCount(raw.totals?.commits) ? raw.totals.commits : null,
    activeDays: validCount(raw.totals?.days) ? raw.totals.days : days.length || null,
    lines, surviving: validCount(raw.totals?.linesSurviving) ? raw.totals.linesSurviving : null,
    tokens, modelTokens, costUsd, costSource, prompts: count(raw.human?.prompts), agents, agentLines, directors: [...directors], humans,
    humanLines, unknownLines, botLines, roll, days, streak, quiet, hours, peak,
    modelCount: new Set(namedModels.map(e => splitModel(e.model, e.family).name)).size,
    brandCount: new Set(namedModels.map(e => splitModel(e.model, e.family).brand).filter(b => b !== 'unknown')).size,
    shared: sharedFile(raw), work: work ? { title: titleOf(work.title), date: day(work.date), lines: validCount(work.lines) ? work.lines : null } : null,
  };
}
export type Replay = ReturnType<typeof buildReplay>;
export const toolName = (tool: string) => Object.hasOwn(TOOL_NAMES, tool) ? TOOL_NAMES[tool] : tool;
export const entryName = (entry: RollEntry) => entry.model ? splitModel(entry.model, entry.family).name : toolName(entry.tool);
