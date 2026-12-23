// The collector edition keeps human production credits separate from recorded AI work.
import { compact, fmt, modelName, pct, type Model } from '../data.ts';
import { detectCoOp, isBotTool, longestStreakLength, resolvePrimaryPersona, type PersonaSignals } from '../persona.ts';
import { splitModel } from '../vibe/models.ts';
import { T } from './common.ts';

function humanDirector(m: Model) {
  const author = m.raw.project?.author;
  const named = m.named ? [
    ...((m.raw.directors ?? []).map((p: { name?: string }) => p.name).filter(Boolean)),
    ...m.authors.filter(a => a.me).map(a => a.name),
  ] : [];
  return m.sign || [...new Set(named)].join(' / ') || (m.named && (typeof author === 'string' ? author : author?.name))
    || (m.named && m.authors[0]?.name) || '';
}

const validCount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

function signals(m: Model) {
  const tools = m.tools.flatMap(a => a.members ?? [a]).filter(a => a.kind === 'agent' && a.lines > 0 && !isBotTool(a.tool)).sort((a, b) => b.lines - a.lines);
  const ids = new Set(tools.map(a => a.tool));
  const models = new Set<string>();
  const normalizedModels = new Set<string>();
  for (const a of tools) {
    for (const b of a.models) {
      models.add(b.id);
      normalizedModels.add(splitModel(b.id).name);
    }
  }
  const contributorIds = new Set<string>();
  for (const c of m.raw.contributors ?? []) {
    if (c.id) contributorIds.add(c.id);
    if (c.kind !== 'agent') continue;
    if (c.roles?.length && !c.roles.includes('author')) continue;
    if (c.harness && isBotTool(c.harness)) continue;
    if (c.harness) ids.add(c.harness);
    if (c.model) {
      models.add(c.model);
      normalizedModels.add(splitModel(c.model, c.family).name);
    }
  }
  for (const b of m.raw.breakdown ?? []) {
    if (typeof b?.contributor !== 'string' || !b.contributor.startsWith('a:') || contributorIds.has(b.contributor)) continue;
    const [harness, ...tail] = b.contributor.slice(2).split('/');
    const model = tail.join('/');
    if (harness && !isBotTool(harness)) {
      ids.add(harness);
      if (model) {
        models.add(model);
        normalizedModels.add(splitModel(model).name);
      }
    }
  }
  const hours = Array.from({ length: 24 }, (_, i) => m.clock.reduce((sum, row) => sum + (validCount(row?.[i]) ? row[i] : 0), 0));
  const total = hours.reduce((sum, n) => sum + n, 0);
  const peak = total > 0 ? hours.indexOf(Math.max(...hours)) : null;
  const sessions = validCount(m.raw.totals?.sessions) ? m.raw.totals.sessions : m.timeline.filter(s => !s.review).length;
  const prompts = m.hand.prompts || m.timeline.reduce((sum, s) => sum + s.prompts, 0);
  const tokens = validCount(m.raw.totals?.tokens) ? m.raw.totals.tokens : m.timeline.reduce((sum, s) => sum + s.tokens, 0);
  const writing = new Set(tools.map(a => a.tool));
  const coOpResult = detectCoOp(m.raw, writing, tools.map(a => a.pct / 100));
  const streak = longestStreakLength(m.raw);
  const agentLines = tools.reduce((sum, a) => sum + a.lines, 0);
  const leadAgentLines = tools[0]?.lines ?? 0;
  return {
    tools, ids, models, modelCount: normalizedModels.size, peak, sessions, prompts, tokens,
    sharedFiles: coOpResult.sharedFiles, coOp: coOpResult.coOp, streak, agentLines, leadAgentLines,
    night: total > 0 ? hours.slice(0, 6).reduce((sum, n) => sum + n, 0) / total : 0,
  };
}

export function resolvePersona(m: Model, evidence = signals(m)) {
  const personaSignals: PersonaSignals = {
    modelCount: evidence.modelCount,
    toolCount: evidence.ids.size,
    peak: evidence.peak,
    nightShare: evidence.night,
    linesAdded: m.linesAdded,
    agentLines: evidence.agentLines,
    leadAgentLines: evidence.leadAgentLines,
    prompts: evidence.prompts,
    sessions: evidence.sessions,
    tokens: evidence.tokens,
    coOp: evidence.coOp,
    streak: evidence.streak,
  };
  const resolved = resolvePrimaryPersona(personaSignals);
  return { toy: resolved.collectibleToy, zh: resolved.zh, en: resolved.en, title: T(m, resolved.zh, resolved.en) };
}

function readFacts(m: Model) {
  const f = signals(m), top = f.tools[0];
  const dropped = m.linesAdded ? 100 * Math.min(1, m.linesSurviving / m.linesAdded) : null;
  const tokenPrint = m.lang === 'zh' && f.tokens >= 1e8 ? (f.tokens / 1e8).toFixed(1) + ' 亿' : compact(f.tokens);
  const lead = top ? T(m, top.name + ' 写了 ' + pct(top.pct), top.name + ' wrote ' + pct(top.pct)) : T(m, '记录了 ' + fmt(m.commits) + ' 次提交', fmt(m.commits) + ' commits on record');
  const spent = f.tokens ? T(m, fmt(f.sessions) + ' 次会话，共 ' + tokenPrint + ' Token', tokenPrint + ' tokens in ' + fmt(f.sessions) + ' sessions')
    : T(m, '一共新增 ' + fmt(m.linesAdded) + ' 行', fmt(m.linesAdded) + ' lines added');
  return { ...f, top, persona: resolvePersona(m, f), director: humanDirector(m),
    modelNames: [...f.models].map(modelName), proof: lead + ' · ' + spent,
    hour: f.peak === null ? '—' : String(f.peak).padStart(2, '0') + ':00',
    retained: dropped === null ? '—' : Math.round(dropped) + '%',
    days: m.activeDays || m.days.filter(d => Object.values(d.by).some(v => v > 0)).length,
    span: Number.isFinite(m.spanDays) ? m.spanDays : 0,
    dates: [m.range.from, m.range.to].filter(Boolean).join(' — ') || '—' };
}
export type CollectorFacts = ReturnType<typeof readFacts>;
const cache = new WeakMap<Model, CollectorFacts>();
export function collectibleFacts(m: Model) {
  let facts = cache.get(m);
  if (!facts) { facts = readFacts(m); cache.set(m, facts); }
  return facts;
}
