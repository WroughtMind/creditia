// The collector edition keeps human production credits separate from recorded AI work.
import { compact, fmt, modelName, pct, type Model } from '../data.ts';
import { T } from './common.ts';

const archetypes = {
  council_crown: ['多模型混编玩家', 'Multi-Model Director'],
  midnight_lamp: ['凌晨高产夜猫子', 'Midnight Shift Owl'],
  edict_toy: ['惜字如金的甲方', 'Two-Word Spec Boss'],
  token_furnace: ['Token 消耗大户', 'Heavy Token Burner'],
  duo_controllers: ['换模接力合写派', 'Two-Model Relay'],
  resin_stamp: ['稳扎稳打实干派', 'Steady Shipper'],
} as const;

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

function signals(m: Model) {
  const tools = m.tools
    .flatMap((a) => a.members ?? [a])
    .filter((a) => a.kind === 'agent' && a.lines > 0)
    .sort((a, b) => b.lines - a.lines);
  const ids = new Set(tools.map((a) => a.tool));
  const toolByContributor = new Map<string, string>();
  const models = new Set(tools.flatMap((a) => a.models.map((b) => b.id)));
  for (const c of m.raw.contributors ?? []) {
    if (c.kind !== 'agent') continue;
    if (c.harness) {
      ids.add(c.harness);
      toolByContributor.set(c.id, c.harness);
    }
    if (c.model) models.add(c.model);
  }
  const hours = Array.from({ length: 24 }, (_, i) => m.clock.reduce((sum, row) => sum + (Number(row?.[i]) || 0), 0));
  const total = hours.reduce((sum, n) => sum + n, 0);
  const peak = total ? hours.indexOf(Math.max(...hours)) : null;
  const sessions = m.raw.totals?.sessions ?? m.timeline.filter((s) => !s.review).length;
  const prompts = m.hand.prompts || m.timeline.reduce((sum, s) => sum + s.prompts, 0);
  const tokens = m.raw.totals?.tokens ?? m.timeline.reduce((sum, s) => sum + s.tokens, 0);
  const writing = new Set(tools.map((a) => a.tool));
  const files = (m.raw.files ?? []).filter((f: { by?: Record<string, number> }) => Object.keys(f.by ?? {}).length);
  const sharedFiles = files.filter((f: { by: Record<string, number> }) => {
    const contributors = Object.entries(f.by)
      .filter(([, lines]) => lines > 0)
      .map(([id]) => toolByContributor.get(id) ?? (id.startsWith('a:') ? id.slice(2).split('/')[0] : id));
    return new Set(contributors.filter((id) => id && writing.has(id))).size >= 2;
  }).length;
  return {
    tools,
    ids,
    models,
    peak,
    sessions,
    prompts,
    tokens,
    sharedFiles,
    coOp: sharedFiles > 0 || (!files.length && tools.filter((a) => a.pct >= 0.1).length >= 2),
    night: total ? hours.slice(0, 6).reduce((sum, n) => sum + n, 0) / total : 0,
  };
}

function choose(m: Model, f: ReturnType<typeof signals>): keyof typeof archetypes {
  if (f.models.size >= 4 || f.ids.size >= 3) return 'council_crown';
  if ((f.peak !== null && f.peak < 6) || f.night >= 0.25) return 'midnight_lamp';
  if (m.linesAdded / Math.max(1, f.prompts || f.sessions) >= 250) return 'edict_toy';
  if (f.tokens >= 500_000_000) return 'token_furnace';
  if (f.coOp) return 'duo_controllers';
  return 'resin_stamp';
}

export function resolvePersona(m: Model, evidence = signals(m)) {
  const toy = choose(m, evidence);
  const aiLines = evidence.tools.reduce((sum, a) => sum + a.lines, 0);
  const [zh, en] =
    toy === 'resin_stamp' && m.linesAdded >= 200 && aiLines / m.linesAdded >= 0.8
      ? ['只管拍板的主程', 'Hands-Off Tech Lead']
      : archetypes[toy];
  return { toy, zh, en, title: T(m, zh, en) };
}

function readFacts(m: Model) {
  const f = signals(m),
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
