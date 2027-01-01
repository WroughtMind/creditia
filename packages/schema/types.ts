// credits.json v0 的 TypeScript 类型。与 credits.schema.json 同步维护。
export type Evidence = 'verified' | 'manual' | 'declared' | 'inferred' | 'unattributed';
export type SessionRole = 'main' | 'subagent' | 'fork' | 'reviewer';
export type CostSource = 'catalog' | 'blended' | 'mixed' | 'unknown';
export type DateStr = `${number}-${number}-${number}`;

export interface TokenBreakdown {
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
  reasoning?: number;
  tool?: number;
}

export interface SessionRecord {
  id?: string;
  contributor: string;
  start: number;
  end: number;
  tokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  tokenBreakdown?: TokenBreakdown;
  costUsd?: number | null;
  costSource?: CostSource;
  linesWritten?: number;
  reasoningEffort?: string;
  thinking?: boolean;
  contextWindow?: string;
  parentSession?: string;
  role?: SessionRole;
  compactions?: number;
  mcpServers?: string[];
  review?: boolean;
  prompts?: number;
}

export interface Credits {
  $schema?: string;
  schemaVersion: 0;
  project: { name: string; repos?: string[]; range?: { from?: DateStr; to?: DateStr } };
  generatedAt: string;
  /** 按天、会话时间用的时区偏移（秒）；旧档案没有，按 +08:00 */
  tzOffset?: number;
  level?: 'strict' | 'standard' | 'loose';
  head?: string;
  versions?: { tag: string; date: DateStr }[];
  coverage?: { name?: string; from: DateStr; to: DateStr; best: Evidence; verifiedShare?: number }[];
  contributors: Contributor[];
  totals: Partial<Totals>;
  breakdown: Breakdown[];
  /** 按提交者汇总（按贡献者看用）；旧档案没有 */
  authors?: { id: string; name?: string; me: boolean; linesAdded: number; by: Record<string, number> }[];
  human?: Partial<{ prompts: number; plans: number; reviews: number; tabAssistedLines: number; agentReviews: number; overrides: number }>;
  timeline?: { week: string; byContributor: Record<string, number> }[];
  days?: { date: DateStr; by: Record<string, number> }[];
  clock?: number[][];
  files?: { path?: string; lines: number; by: Record<string, number>; /** 按行顺序的连续分段 [贡献方 id, 行数] */ runs?: [string, number][] }[];
  sessions?: SessionRecord[];
  units: Unit[];
  conflictLines?: number;
}

export interface Contributor {
  id: string;
  kind: 'agent' | 'human' | 'unattributed';
  harness?: string;
  model?: string | null;
  family?: string | null;
  where?: 'local' | 'cloud';
  name?: string;
  roles: ('author' | 'reviewer' | 'planner')[];
  /** 谁提供的模型：anthropic、aws-bedrock、google-vertex、openrouter、relay、自定义渠道名 */
  provider?: string;
  reviews?: number;
}

export interface Totals {
  commits: number;
  units: number;
  linesAdded: number;
  linesSurviving: number;
  linesWritten: number;
  tokens: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  tokenBreakdown?: TokenBreakdown;
  costUsd: number | null;
  costSource: CostSource;
  pricingVersion: string;
  acceptanceRate: number | null;
  humanOverrides: number;
  compactions?: number;
  subagents?: number;
  sessions: number;
  days: number;
  binaryFiles: number;
}

export interface Breakdown {
  contributor: string;
  linesAdded: number;
  linesSurviving?: number;
  linesWritten?: number;
  tokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  costUsd?: number | null;
  costSource?: CostSource;
  acceptanceRate?: number | null;
  humanOverrides?: number;
  byEvidence?: Record<string, { linesAdded?: number; units?: number }>;
  byArea?: Record<string, number>;
  byVersion?: Record<string, number>;
}

export interface Unit {
  id: string;
  title: string;
  date: DateStr;
  version?: string | null;
  commits: string[];
  areas?: string[];
  lines?: number;
  shares: { contributor: string; share: number; evidence: Evidence }[];
}
