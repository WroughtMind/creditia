import { agentOf, fmt, type Model } from '../data.ts';
import type { Credits } from '../../../schema/types.ts';
import { identifyModel, isUnspecified, type Brand } from './model-families.ts';

type ActivityDay = { date: string; lines: number };
export type ModelCount = { full: string; brand: Brand; key: string; ids: Set<string>; count: number };
export type Facts = ReturnType<typeof readArchive>;
const archives = new WeakMap<object, Facts>();
export function factsOf(model: Model): Facts {
  let facts = archives.get(model.raw);
  if (!facts) {
    const raw = model.raw;
    facts = readArchive({ ...raw, contributors: raw.contributors ?? [], breakdown: raw.breakdown ?? [] });
    archives.set(raw, facts);
  }
  return facts;
}
const dayMs = 86400000;
const tick = (date: string) => Date.parse(date + 'T00:00:00Z');
function validDate(date: unknown): date is string {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const ms = tick(date);
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(date);
}
const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const weekday = (s: string) => '周' + '日一二三四五六'[new Date(tick(s)).getUTCDay()];
function period(from: string, to: string) {
  if (!from || !to || from === to) return (from || to).replaceAll('-', '.');
  return from.replaceAll('-', '.') + ' — ' + (to.startsWith(from.slice(0,4)) ? to.slice(5) : to).replaceAll('-', '.');
}

function modelActivity(raw: Credits) {
  const identities = new Map(raw.contributors.map(c => [c.id, c]));
  const chats = new Map<string, ModelCount>(), additions = new Map<string, ModelCount>();
  const tools = new Set<string>();
  function add(rows: Map<string, ModelCount>, id: string, amount: number) {
    const person = identities.get(id);
    if (!amount || id.startsWith('h:') || (person?.kind && person.kind !== 'agent')) return;
    const agent = agentOf(raw, id);
    if (agent?.tool) tools.add(agent.tool);
    const name = person?.model || agent?.model;
    if (!name || isUnspecified(name)) return;
    const model = identifyModel(name, person?.family), key = model.brand + '/' + model.key;
    const row = rows.get(key) ?? { key, full: model.full, brand: model.brand, ids: new Set<string>(), count: 0 };
    row.ids.add(name);
    row.count += amount;
    rows.set(key, row);
  }
  let sessions = 0;
  for (const session of raw.sessions ?? []) {
    if (!session || typeof session.contributor !== 'string' || (session.review != null && typeof session.review !== 'boolean'))
      throw new Error('档案中的会话明细无效。');
    if (session.review) continue;
    sessions++;
    add(chats, session.contributor, 1);
  }
  for (const b of raw.breakdown) add(additions, b.contributor, b.linesAdded);
  if (!raw.breakdown.length) {
    for (const day of raw.days ?? []) for (const [id, lines] of Object.entries(day.by)) add(additions, id, lines);
  }
  const ranked = (rows: Map<string, ModelCount>) => [...rows.values()].sort((a, b) => b.count - a.count);
  const chatRows = ranked(chats), codeRows = ranked(additions);
  const writer = codeRows[0]?.count !== codeRows[1]?.count ? codeRows[0] : undefined;
  return { sessions, writer, chatRows, codeRows, tools: tools.size, models: new Set([...chats.keys(), ...additions.keys()]).size };
}

function commitClock(raw: Credits) {
  const clock = raw.clock;
  if (clock == null || (Array.isArray(clock) && !clock.length)) return;
  if (!Array.isArray(clock) || clock.length !== 7 ||
      clock.some(day => !Array.isArray(day) || day.length !== 24 || !day.every(count)))
    throw new Error('档案中的提交时段明细无效。');
  const hours = Array.from({ length: 24 }, (_, i) => clock.reduce((n, day) => n + day[i], 0));
  const peak = Math.max(...hours), hour = hours.indexOf(peak);
  if (!peak) return;
  const dial = hour === hours.lastIndexOf(peak) ? String(hour).padStart(2, '0') : undefined;
  return { hours, peak, dial, total: hours.reduce((a, b) => a + b, 0) };
}

export function readArchive(input: unknown) {
  const raw = input as Credits;
  if (!raw || typeof raw !== 'object' || (raw.schemaVersion !== undefined && raw.schemaVersion !== 0) ||
      typeof raw.project?.name !== 'string' || !raw.project.name.trim() || !Array.isArray(raw.breakdown) ||
      !Array.isArray(raw.contributors) || raw.contributors.some(c => !c || typeof c.id !== 'string' ||
        (c.model != null && typeof c.model !== 'string') || (c.harness != null && typeof c.harness !== 'string')) ||
      (raw.days != null && !Array.isArray(raw.days)) || (raw.units != null && !Array.isArray(raw.units)) ||
      (raw.sessions != null && !Array.isArray(raw.sessions))) throw new Error('请选择 Creditia 的 credits.json 项目档案。');
  if (raw.breakdown.some(b => !b || typeof b.contributor !== 'string' || !count(b.linesAdded)))
    throw new Error('档案中的新增行明细无效。');
  const recorded = raw.breakdown.reduce((n,b) => n + b.linesAdded, 0);
  const byDate = new Map<string, number>();
  for (const d of raw.days ?? []) {
    if (!d || !validDate(d.date) || !d.by || typeof d.by !== 'object' || Array.isArray(d.by))
      throw new Error('档案的日期或当日明细无效。');
    let lines = byDate.get(d.date) ?? 0;
    for (const n of Object.values(d.by)) {
      if (!count(n)) throw new Error('每日新增行数无效。');
      lines += n;
    }
    if (lines) byDate.set(d.date, lines);
  }
  const activity = [...byDate].sort(([a], [b]) => a.localeCompare(b)).map(([date, lines]) => ({ date, lines }));
  const total = raw.totals?.linesAdded ?? (raw.breakdown.length ? recorded : activity.reduce((n, day) => n + day.lines, 0));
  if (!count(total) || total < recorded) throw new Error('档案的新增行数与明细不符。');
  // On a tie keep the earlier run. A missing UTC calendar date breaks a streak.
  let bestStart = 0, bestLength = 0, start = 0;
  activity.forEach((day, i) => {
    if (i && tick(day.date) - tick(activity[i - 1].date) !== dayMs) start = i;
    const length = i - start + 1;
    if (length > bestLength) { bestStart = start; bestLength = length; }
  });
  const opening = activity.slice(bestStart, bestStart + bestLength);
  const quiet = opening.reduce<ActivityDay | undefined>((low, day) => !low || day.lines < low.lines ? day : low, undefined);
  const range = raw.project.range;
  const from = validDate(range?.from) ? range.from : activity[0]?.date ?? '';
  const to = validDate(range?.to) ? range.to : activity.at(-1)?.date ?? '';
  const commits = count(raw.totals?.commits) ? raw.totals.commits : undefined;
  const activeDays = count(raw.totals?.days) ? raw.totals.days : activity.length;
  return { range: period(from, to), total, commits, activeDays, opening, quiet, partners: modelActivity(raw), clock: commitClock(raw) };
}
export function quietDayCaption(low: ActivityDay, streak: number, lang: Model['lang']) {
  if (lang === 'en') {
    const date = new Date(tick(low.date));
    const day = date.toLocaleDateString('en-US', { timeZone: 'UTC', ...(streak <= 7 ? { weekday: 'long' } : { month: 'short', day: 'numeric' }) });
    return low.lines === 1 ? 'Just 1 line on ' + day : fmt(low.lines) + ' lines on ' + day;
  }
  const day = streak <= 7 ? weekday(low.date) : Number(low.date.slice(5, 7)) + '月' + Number(low.date.slice(8)) + '日';
  return day + (streak === 1 ? '新增了 ' : low.lines === 1 ? '只添了 ' : '添了 ') + fmt(low.lines) + ' 行';
}
