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
  const named = m.named ? [
    ...((m.raw.directors ?? []).map((p: { name?: string }) => p.name).filter(Boolean)),
    ...m.authors.filter(a => a.me).map(a => a.name),
  ] : [];
  return m.sign || [...new Set(named)].join(' / ') || (m.named && (typeof author === 'string' ? author : author?.name))
    || (m.named && m.authors[0]?.name) || '';
}

function signals(m: Model) {
  const tools = m.tools.flatMap(a => a.members ?? [a]).filter(a => a.kind === 'agent' && a.lines > 0).sort((a, b) => b.lines - a.lines);
  const ids = new Set(tools.map(a => a.tool));
  const toolByContributor = new Map<string, string>();
  const models = new Set(tools.flatMap(a => a.models.map(b => b.id)));
  for (const c of m.raw.contributors ?? []) {
    if (c.kind !== 'agent') continue;
    if (c.harness) { ids.add(c.harness); toolByContributor.set(c.id, c.harness); }
    if (c.model) models.add(c.model);
  }
  const hours = Array.from({ length: 24 }, (_, i) => m.clock.reduce((sum, row) => sum + (Number(row?.[i]) || 0), 0));
  const total = hours.reduce((sum, n) => sum + n, 0);
  const peak = total ? hours.indexOf(Math.max(...hours)) : null;
  const sessions = m.raw.totals?.sessions ?? m.timeline.filter(s => !s.review).length;
  const prompts = m.hand.prompts || m.timeline.reduce((sum, s) => sum + s.prompts, 0);
  const tokens = m.raw.totals?.tokens ?? m.timeline.reduce((sum, s) => sum + s.tokens, 0);
  const writing = new Set(tools.map(a => a.tool));
  const files = (m.raw.files ?? []).filter((f: { by?: Record<string, number> }) => Object.keys(f.by ?? {}).length);
  const sharedFiles = files.filter((f: { by: Record<string, number> }) => {
    const contributors = Object.entries(f.by).filter(([, lines]) => lines > 0)
      .map(([id]) => toolByContributor.get(id) ?? (id.startsWith('a:') ? id.slice(2).split('/')[0] : id));
    return new Set(contributors.filter(id => id && writing.has(id))).size >= 2;
  }).length;
  return { tools, ids, models, peak, sessions, prompts, tokens, sharedFiles,
    coOp: sharedFiles > 0 || (!files.length && tools.filter(a => a.pct >= 0.1).length >= 2),
    night: total ? hours.slice(0, 6).reduce((sum, n) => sum + n, 0) / total : 0 };
}

function choose(m: Model, f: ReturnType<typeof signals>) {
  if (f.models.size >= 4 || f.ids.size >= 3) return 'council_crown';
  if ((f.peak !== null && f.peak < 6) || f.night >= .25) return 'midnight_lamp';
  if (m.linesAdded / Math.max(1, f.prompts || f.sessions) >= 250) return 'edict_toy';
  if (f.tokens >= 500_000_000) return 'token_furnace';
  if (f.coOp) return 'duo_controllers';
  return 'resin_stamp';
}

export function resolvePersona(m: Model, evidence = signals(m)) {
  const toy = choose(m, evidence);
  const aiLines = evidence.tools.reduce((sum, a) => sum + a.lines, 0);
  const [zh, en] = toy === 'resin_stamp' && m.linesAdded >= 200 && aiLines / m.linesAdded >= .8
    ? ['只管拍板的主程', 'Hands-Off Tech Lead'] : archetypes[toy];
  return { toy, zh, en, title: T(m, zh, en) };
}

export type RarityTier = 'R' | 'SR' | 'SSR' | 'UR';

const rarityFoil: Record<RarityTier, readonly [string, string]> = {
  R: ['R · 标准典藏', 'R · ARCHIVE EDITION'],
  SR: ['SR · 精装闪卡', 'SR · FOIL EDITION'],
  SSR: ['SSR · 纪念闪卡', 'SSR · COLLECTOR FOIL'],
  UR: ['UR · 典藏极闪', 'UR · PRISM FOIL'],
};

export function resolveRarity(m: Model, evidence = signals(m)) {
  const lines = Number.isFinite(m.linesAdded) ? Math.max(0, m.linesAdded) : 0;
  const surviving = Number.isFinite(m.linesSurviving) ? Math.max(0, m.linesSurviving) : 0;
  const commits = Number.isFinite(m.commits) ? Math.max(0, m.commits) : 0;
  const retention = lines > 0 ? Math.min(1, surviving / lines) : 0;
  const days = Math.max(0, m.activeDays || m.days.filter(d => Object.values(d.by).some(v => v > 0)).length);
  const sessions = Number.isFinite(evidence.sessions) ? Math.max(0, evidence.sessions) : 0;
  const breadth = evidence.models.size + evidence.ids.size;

  const linePts = lines >= 100_000 ? 25 : lines >= 20_000 ? 20 : lines >= 3_000 ? 14 : lines >= 300 ? 7 : 0;
  const commitPts = commits >= 500 ? 20 : commits >= 100 ? 15 : commits >= 25 ? 9 : commits >= 5 ? 4 : 0;
  const retentionPts = retention >= 0.75 ? 15 : retention >= 0.55 ? 10 : retention >= 0.35 ? 5 : 0;
  const dayPts = days >= 60 ? 20 : days >= 20 ? 14 : days >= 7 ? 8 : days >= 2 ? 3 : 0;
  const sessionPts = sessions >= 80 ? 10 : sessions >= 20 ? 7 : sessions >= 5 ? 4 : sessions >= 1 ? 2 : 0;
  const breadthPts = breadth >= 6 ? 10 : breadth >= 3 ? 6 : breadth >= 1 ? 3 : 0;

  const score = linePts + commitPts + retentionPts + dayPts + sessionPts + breadthPts;
  const tier: RarityTier = score >= 80 ? 'UR' : score >= 60 ? 'SSR' : score >= 35 ? 'SR' : 'R';
  const [foilZh, foilEn] = rarityFoil[tier];
  return {
    tier,
    score,
    badge: T(m, '纪念卡 · ' + tier, 'STAGE · ' + tier),
    foil: T(m, foilZh, foilEn),
  };
}

function readFacts(m: Model) {
  const f = signals(m), top = f.tools[0];
  const dropped = m.linesAdded ? 100 * Math.min(1, m.linesSurviving / m.linesAdded) : null;
  const tokenPrint = m.lang === 'zh' && f.tokens >= 1e8 ? (f.tokens / 1e8).toFixed(1) + ' 亿' : compact(f.tokens);
  const lead = top ? T(m, top.name + ' 写了 ' + pct(top.pct), top.name + ' wrote ' + pct(top.pct)) : T(m, '记录了 ' + fmt(m.commits) + ' 次提交', fmt(m.commits) + ' commits on record');
  const spent = f.tokens ? T(m, fmt(f.sessions) + ' 次会话，共 ' + tokenPrint + ' Token', tokenPrint + ' tokens in ' + fmt(f.sessions) + ' sessions')
    : T(m, '一共新增 ' + fmt(m.linesAdded) + ' 行', fmt(m.linesAdded) + ' lines added');
  return { ...f, top, persona: resolvePersona(m, f), rarity: resolveRarity(m, f), director: humanDirector(m),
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
