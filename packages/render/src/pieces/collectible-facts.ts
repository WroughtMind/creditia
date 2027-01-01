// The collector edition keeps human production credits separate from recorded AI work.
import { compact, fmt, modelName, pct, type Model } from '../data.ts';
import { personaSignals, resolvePersona } from '../persona.ts';
import { T } from './common.ts';

export { resolvePersona } from '../persona.ts';

function humanDirector(m: Model) {
  const author = m.raw.project?.author;
  const named = m.named
    ? [
        ...(m.raw.directors ?? []).map((p: { name?: string }) => p.name).filter(Boolean),
        ...m.authors.filter((a) => a.me).map((a) => a.name),
      ]
    : [];
  return (
    m.sign ||
    [...new Set(named)].join(' / ') ||
    (m.named && (typeof author === 'string' ? author : author?.name)) ||
    (m.named && m.authors[0]?.name) ||
    ''
  );
}

function readFacts(m: Model) {
  const f = personaSignals(m),
    top = f.tools[0];
  const dropped = m.linesAdded ? 100 * Math.min(1, m.linesSurviving / m.linesAdded) : null;
  const tokenPrint = m.lang === 'zh' && f.tokens >= 1e8 ? (f.tokens / 1e8).toFixed(1) + ' 亿' : compact(f.tokens);
  const lead = top
    ? T(m, top.name + ' 写了 ' + pct(top.pct), top.name + ' wrote ' + pct(top.pct))
    : T(m, '记录了 ' + fmt(m.commits) + ' 次提交', fmt(m.commits) + ' commits on record');
  const spent = f.tokens
    ? T(
        m,
        fmt(f.sessions) + ' 次会话，共 ' + tokenPrint + ' Token',
        tokenPrint + ' tokens in ' + fmt(f.sessions) + ' sessions',
      )
    : T(m, '一共新增 ' + fmt(m.linesAdded) + ' 行', fmt(m.linesAdded) + ' lines added');
  return {
    ...f,
    top,
    persona: resolvePersona(m, f),
    director: humanDirector(m),
    modelNames: [...f.models].map(modelName),
    proof: lead + ' · ' + spent,
    hour: f.peak === null ? '—' : String(f.peak).padStart(2, '0') + ':00',
    retained: dropped === null ? '—' : Math.round(dropped) + '%',
    days: m.activeDays || m.days.filter((d) => Object.values(d.by).some((v) => v > 0)).length,
    span: Number.isFinite(m.spanDays) ? m.spanDays : 0,
    dates: [m.range.from, m.range.to].filter(Boolean).join(' — ') || '—',
  };
}
export type CollectorFacts = ReturnType<typeof readFacts>;
const cache = new WeakMap<Model, CollectorFacts>();
export function collectibleFacts(m: Model) {
  let facts = cache.get(m);
  if (!facts) {
    facts = readFacts(m);
    cache.set(m, facts);
  }
  return facts;
}
