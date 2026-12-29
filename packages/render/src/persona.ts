// Unified builder persona classifier shared by Collectibles, Vibe Replay, and terminal cards.
// Must remain free of graphic engine and font dependencies.
import type { Credits } from '../../schema/types.ts';
import type { Model } from './data.ts';
import { splitModel } from './vibe/models.ts';

export const VIBE_TOYS = ['scroll', 'visor', 'lamp', 'stamp', 'laptop', 'gamepad', 'pencils', 'trophy'] as const;
export type VibeToy = typeof VIBE_TOYS[number];

export const COLLECTIBLE_TOYS = [
  'council_crown',
  'midnight_lamp',
  'edict_toy',
  'token_furnace',
  'duo_controllers',
  'resin_stamp',
] as const;
export type CollectibleToy = typeof COLLECTIBLE_TOYS[number];

export type PersonaId =
  | 'conductor'
  | 'night'
  | 'edict'
  | 'burner'
  | 'duet'
  | 'finisher'
  | 'autopilot'
  | 'favorite'
  | 'opening';

export interface PersonaDefinition {
  readonly id: PersonaId;
  readonly zh: string;
  readonly en: string;
  readonly shortZh: string;
  readonly shortEn: string;
  readonly vibeToy: VibeToy;
  readonly collectibleToy: CollectibleToy;
}

export interface PersonaSignals {
  modelCount: number;
  toolCount: number;
  peak: number | null;
  nightShare: number;
  linesAdded: number;
  agentLines: number;
  leadAgentLines: number;
  prompts: number;
  sessions: number;
  tokens: number;
  coOp: boolean;
  streak: number;
}

export interface SharedFileInfo {
  path: string;
  tools: string[];
  models: string[];
  lines: number;
}

export interface CoOpResult {
  coOp: boolean;
  sharedFiles: number;
  shared: SharedFileInfo | null;
}

export const PERSONA_REGISTRY: Record<PersonaId, PersonaDefinition> = {
  conductor: {
    id: 'conductor',
    zh: '多模型混编玩家',
    en: 'Multi-Model Director',
    shortZh: '多模混编',
    shortEn: 'Multi-model',
    vibeToy: 'visor',
    collectibleToy: 'council_crown',
  },
  night: {
    id: 'night',
    zh: '凌晨高产夜猫子',
    en: 'Midnight Shift Owl',
    shortZh: '凌晨赶工',
    shortEn: 'Night shift',
    vibeToy: 'lamp',
    collectibleToy: 'midnight_lamp',
  },
  edict: {
    id: 'edict',
    zh: '惜字如金的甲方',
    en: 'Two-Word Spec Boss',
    shortZh: '惜字如金',
    shortEn: 'Short prompts',
    vibeToy: 'scroll',
    collectibleToy: 'edict_toy',
  },
  burner: {
    id: 'burner',
    zh: 'Token 消耗大户',
    en: 'Heavy Token Burner',
    shortZh: 'Token 大户',
    shortEn: 'Token heavy',
    vibeToy: 'laptop',
    collectibleToy: 'token_furnace',
  },
  duet: {
    id: 'duet',
    zh: '换模接力合写派',
    en: 'Two-Model Relay',
    shortZh: '同页合写',
    shortEn: 'Co-op file',
    vibeToy: 'pencils',
    collectibleToy: 'duo_controllers',
  },
  finisher: {
    id: 'finisher',
    zh: '日更代码实干派',
    en: 'Daily Ship Streak',
    shortZh: '连续提交',
    shortEn: 'Full streak',
    vibeToy: 'trophy',
    collectibleToy: 'resin_stamp',
  },
  autopilot: {
    id: 'autopilot',
    zh: '只管拍板的主程',
    en: 'Hands-Off Tech Lead',
    shortZh: '拍板合入',
    shortEn: 'Hands-off',
    vibeToy: 'stamp',
    collectibleToy: 'resin_stamp',
  },
  favorite: {
    id: 'favorite',
    zh: '认准主力专一派',
    en: 'One-Tool Mainstay',
    shortZh: '认准主力',
    shortEn: 'Mainstay',
    vibeToy: 'gamepad',
    collectibleToy: 'resin_stamp',
  },
  opening: {
    id: 'opening',
    zh: '刚开新坑热身派',
    en: 'Fresh Repo Starter',
    shortZh: '刚开新坑',
    shortEn: 'Fresh starter',
    vibeToy: 'scroll',
    collectibleToy: 'resin_stamp',
  },
};

export const FALLBACK_PERSONA: PersonaDefinition = PERSONA_REGISTRY.opening;

export interface PersonaRule {
  readonly id: Exclude<PersonaId, 'opening'>;
  readonly matches: (signals: PersonaSignals) => boolean;
}

const finite = (n: number) => (typeof n === 'number' && Number.isFinite(n) ? n : 0);

// Ordered by specificity. First matching rule determines the primary persona on all surfaces.
export const PERSONA_RULES: readonly PersonaRule[] = [
  {
    id: 'conductor',
    matches: (s) => finite(s.modelCount) >= 4 || finite(s.toolCount) >= 3,
  },
  {
    id: 'night',
    matches: (s) => (s.peak !== null && Number.isFinite(s.peak) && s.peak >= 0 && s.peak < 6) || finite(s.nightShare) >= 0.25,
  },
  {
    id: 'edict',
    matches: (s) => {
      const denom = finite(s.prompts) || finite(s.sessions);
      return denom > 0 && finite(s.linesAdded) / denom >= 250;
    },
  },
  {
    id: 'burner',
    matches: (s) => finite(s.tokens) >= 500_000_000,
  },
  {
    id: 'duet',
    matches: (s) => Boolean(s.coOp),
  },
  {
    id: 'finisher',
    matches: (s) => finite(s.streak) >= 7,
  },
  {
    id: 'autopilot',
    matches: (s) => {
      const lines = finite(s.linesAdded);
      return lines >= 200 && finite(s.agentLines) / lines >= 0.85;
    },
  },
  {
    id: 'favorite',
    matches: (s) => {
      const agentLines = finite(s.agentLines);
      return agentLines > 0 && finite(s.leadAgentLines) * 2 > agentLines;
    },
  },
];

export function classifyPersonas(signals: PersonaSignals): PersonaDefinition[] {
  const matched: PersonaDefinition[] = [];
  for (const rule of PERSONA_RULES) {
    if (rule.matches(signals)) matched.push(PERSONA_REGISTRY[rule.id]);
  }
  return matched;
}

export function resolvePrimaryPersona(signals: PersonaSignals): PersonaDefinition {
  for (const rule of PERSONA_RULES) {
    if (rule.matches(signals)) return PERSONA_REGISTRY[rule.id];
  }
  return FALLBACK_PERSONA;
}

const BOT_TOOLS = new Set(['github-actions', 'dependabot', 'renovate']);
export const isBotTool = (tool: string) => BOT_TOOLS.has(tool);

type RawArchiveLike = Partial<Pick<Credits, 'contributors' | 'files' | 'days' | 'units'>>;

/**
 * Shared tool-level co-op detection used by both Collectibles and Vibe Replay.
 * Matches when at least two distinct writing agent tools co-authored a file, or—when no
 * attributed files exist—at least two writing tools each hold at least 10% share.
 */
export function detectCoOp(
  raw: RawArchiveLike | null | undefined,
  writingTools: ReadonlySet<string>,
  toolShares: readonly number[],
): CoOpResult {
  const contributors = new Map((raw?.contributors ?? []).map((c) => [c.id, c]));
  const toolByContributor = new Map<string, string>();
  for (const c of raw?.contributors ?? []) {
    if (c.kind === 'agent' && c.harness && !isBotTool(c.harness)) {
      toolByContributor.set(c.id, c.harness);
    }
  }
  const files = (raw?.files ?? []).filter((f) => f && f.by && Object.keys(f.by).length > 0);
  let sharedFiles = 0;
  let best: SharedFileInfo | null = null;
  for (const f of files) {
    const fileTools = new Set<string>();
    const fileModels = new Set<string>();
    for (const [id, value] of Object.entries(f.by ?? {})) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue;
      const c = contributors.get(id);
      if (c && c.kind !== 'agent') continue;
      const tool = toolByContributor.get(id) ?? (id.startsWith('a:') ? id.slice(2).split('/')[0] : id);
      if (tool && !isBotTool(tool) && writingTools.has(tool)) {
        fileTools.add(tool);
      }
      const model = c?.kind === 'agent' ? c.model : !c && id.startsWith('a:') ? id.split('/').slice(1).join('/') : '';
      if (model) fileModels.add(splitModel(model, c?.family).name);
    }
    if (fileTools.size >= 2) {
      sharedFiles++;
      const lines = typeof f.lines === 'number' && Number.isFinite(f.lines) && f.lines >= 0 ? f.lines : 0;
      if (!best || lines > best.lines) {
        best = { path: f.path ?? '', tools: [...fileTools].sort(), models: [...fileModels].sort(), lines };
      }
    }
  }
  const coOp = sharedFiles > 0 || (files.length === 0 && toolShares.filter((share) => Number.isFinite(share) && share >= 0.1).length >= 2);
  return { coOp, sharedFiles, shared: best };
}

const DAY_MS = 86_400_000;
function validIsoDay(s: unknown): string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  const ts = Date.parse(s);
  return Number.isFinite(ts) && new Date(ts).toISOString().slice(0, 10) === s ? s : '';
}

/** Shared consecutive active-day streak calculation matching Vibe Replay's daily activity logic. */
export function longestStreakLength(raw: RawArchiveLike | null | undefined): number {
  const dates = new Set<string>();
  for (const d of raw?.days ?? []) {
    const iso = validIsoDay(d?.date);
    if (iso) dates.add(iso);
  }
  if (!dates.size) {
    for (const u of raw?.units ?? []) {
      const iso = validIsoDay(u?.date);
      if (iso && u?.id?.startsWith('c:')) dates.add(iso);
    }
  }
  const sorted = [...dates].sort((a, b) => a.localeCompare(b));
  let start = 0;
  let best = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (i && Date.parse(sorted[i]) - Date.parse(sorted[i - 1]) !== DAY_MS) start = i;
    if (i - start + 1 > best) best = i - start + 1;
  }
  return best;
}

const validCount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

export function personaSignals(m: Model) {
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

export function resolvePersona(m: Model, evidence = personaSignals(m)) {
  const signals: PersonaSignals = {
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
  const resolved = resolvePrimaryPersona(signals);
  return { toy: resolved.collectibleToy, zh: resolved.zh, en: resolved.en, title: m.lang === 'zh' ? resolved.zh : resolved.en };
}
