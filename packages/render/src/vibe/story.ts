import { fmt } from '../data.ts';
import { classifyPersonas, resolvePrimaryPersona, VIBE_TOYS, type PersonaDefinition, type PersonaSignals, type VibeToy } from '../persona.ts';
import type { Replay, Lang } from './archive.ts';

export const toys = VIBE_TOYS;
export type Toy = VibeToy;
export type ToyArt = Record<Toy, string>;
export const pick = (lang: Lang) => (zh: string, en: string) => lang === 'zh' ? zh : en;
export const number = (value: number | null) => value === null ? '—' : fmt(value);
export const time = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
export function shortNumber(n: number | null, lang: Lang) {
  if (n === null) return '—';
  const units: [number, string][] = lang === 'zh' ? [[1e8, '亿'], [1e4, '万']] : [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  const unit = units.find(([d]) => n >= d);
  return unit ? `${+(n / unit[0]).toFixed(1)}${unit[1]}` : fmt(n);
}
export function niceDate(s: string, lang: Lang, weekday = false) {
  if (!s) return '—';
  return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', { timeZone: 'UTC', ...(weekday ? { weekday: 'short' } : { month: 'short', day: 'numeric' }) }).format(new Date(s));
}
export function span(r: Replay) {
  const end = r.from && r.from.slice(0, 4) === r.to.slice(0, 4) ? r.to.slice(5) : r.to;
  return r.from === r.to ? r.from.replaceAll('-', '.') : [r.from, end].filter(Boolean).join(' — ').replaceAll('-', '.');
}

// Prefer recorded offline catalog costUsd; fall back to a fixed $1/1M estimate for legacy archives.
export const pricing = { usdPerMillion: 1, tokensPerLine: 20, usdPerCoffee: 4, source: 'https://platform.claude.com/docs/en/models/haiku-4-5/overview' };
export function burn(r: Replay) {
  if (r.costUsd !== null) {
    return { estimatedTokens: false, dollars: r.costUsd, coffees: Math.round(r.costUsd / pricing.usdPerCoffee) };
  }
  const volume = r.tokens ?? (r.lines === null ? null : r.lines * pricing.tokensPerLine);
  const dollars = volume === null ? null : volume / 1e6 * pricing.usdPerMillion;
  return { estimatedTokens: r.tokens === null, dollars, coffees: dollars === null ? null : Math.round(dollars / pricing.usdPerCoffee) };
}
export const dollarsText = (n: number) => n > 0 && n < 0.01 ? '<$0.01' : '$' + n.toLocaleString('en-US', { maximumFractionDigits: n < 10 ? 2 : 0 });
export const autopilot = (r: Replay) => r.lines && r.agents.length ? `L${Math.min(5, Math.ceil(5 * r.agentLines / r.lines))}` : '—';

function replaySignals(r: Replay): PersonaSignals {
  return {
    modelCount: r.modelCount,
    toolCount: r.toolCount,
    peak: r.peak,
    nightShare: r.nightShare,
    linesAdded: r.lines ?? 0,
    agentLines: r.agentLines,
    leadAgentLines: r.agents[0]?.lines ?? 0,
    prompts: r.prompts,
    sessions: r.sessions,
    tokens: r.tokens ?? r.sessionTokens,
    coOp: r.coOp,
    streak: r.streak.length,
  };
}

function reasonFor(p: PersonaDefinition, r: Replay, lang: Lang): string {
  const t = pick(lang), lead = r.agents[0];
  switch (p.id) {
    case 'conductor':
      if (r.modelCount >= 4 && r.toolCount >= 2) {
        return t(`前后调了 ${r.toolCount} 个工具、${r.modelCount} 个模型一起写代码。`, `Put ${r.modelCount} models across ${r.toolCount} tools to work on one repo.`);
      }
      if (r.modelCount >= 4) {
        return t(`前后调了 ${r.modelCount} 个模型一起写代码。`, `Put ${r.modelCount} different models to work on one repo.`);
      }
      return t(`前后调了 ${r.toolCount} 个 AI 工具一起写代码。`, `Put ${r.toolCount} different AI tools to work on one repo.`);
    case 'night': {
      const night = r.hours.slice(0, 6).reduce((a, b) => a + b, 0);
      return t(`零点到早上六点之间，一共交了 ${fmt(night)} 次代码。`, `${fmt(night)} commits landed between midnight and 6 AM.`);
    }
    case 'edict': {
      const lines = r.lines ?? 0;
      if (r.prompts > 0) {
        const perPrompt = Math.floor(lines / r.prompts);
        return t(`平均每发一条提示词，对应新增 ${fmt(perPrompt)} 行代码。`, `Averaged ${fmt(perPrompt)} added lines per recorded prompt.`);
      }
      const perSession = Math.floor(lines / Math.max(1, r.sessions));
      return t(`平均每次会话新增 ${fmt(perSession)} 行代码。`, `Averaged ${fmt(perSession)} added lines per recorded session.`);
    }
    case 'burner':
      return t(`累计跑掉了 ${number(r.tokens ?? r.sessionTokens)} 个 Token。`, `Ran through ${number(r.tokens ?? r.sessionTokens)} recorded tokens in total.`);
    case 'duet':
      if (r.shared) {
        if (r.shared.models.length >= 2) {
          return t(`${r.shared.path || '同一份文件'} 里同时留着 ${r.shared.models.length} 个模型写的代码。`, `${r.shared.path || 'One file'} holds surviving lines from ${r.shared.models.length} models.`);
        }
        return t(`${r.shared.path || '同一份文件'} 里同时留着 ${r.shared.tools.length} 个工具写的代码。`, `${r.shared.path || 'One file'} holds surviving lines from ${r.shared.tools.length} tools.`);
      }
      return t('多个 AI 工具各贡献了至少 10% 的新增代码，接力完成了仓库。', 'Multiple AI tools each contributed at least 10% of added lines across the repo.');
    case 'finisher':
      return t(`最长连续 ${r.streak.length} 天都有提交记录。`, `Committed code for ${r.streak.length} consecutive days.`);
    case 'autopilot':
      return t(`AI 写了 ${Math.round(100 * r.agentLines / (r.lines || 1))}% 的新增代码，你负责定方向和把关合入。`, `AI wrote ${Math.round(100 * r.agentLines / (r.lines || 1))}% of added lines while you steered and merged.`);
    case 'favorite':
      return t(`AI 写的代码里，${lead?.name ?? ''} 占了 ${r.agentLines ? (100 * (lead?.lines ?? 0) / r.agentLines).toFixed(1) : 0}%。`, `${lead?.name ?? ''} wrote ${r.agentLines ? (100 * (lead?.lines ?? 0) / r.agentLines).toFixed(1) : 0}% of all AI-attributed lines.`);
    case 'opening':
      return t('提交记录还不多，再写几轮就能看出习惯。', 'Only a few commits so far — a few more sessions will show your habits.');
  }
}

export function personas(r: Replay, lang: Lang) {
  const t = pick(lang);
  return classifyPersonas(replaySignals(r)).map((p) => ({
    id: p.id,
    toy: p.vibeToy,
    title: t(p.zh, p.en),
    short: t(p.shortZh, p.shortEn),
    reason: reasonFor(p, r, lang),
  }));
}
export function headline(r: Replay, lang: Lang) {
  const t = pick(lang);
  const p = resolvePrimaryPersona(replaySignals(r));
  return {
    id: p.id,
    toy: p.vibeToy,
    title: t(p.zh, p.en),
    reason: reasonFor(p, r, lang),
  };
}

export function highlights(r: Replay, lang: Lang) {
  const t = pick(lang), lead = r.agents[0], level = autopilot(r);
  const pct = r.surviving !== null && r.lines ? `${Math.round(100 * r.surviving / r.lines)}%` : '—';
  const stop = r.roll.lastStop === null ? '—' : time(r.roll.lastStop);
  const aiRatio = r.lines && r.agents.length ? r.agentLines / r.lines : null;
  const aiPct = aiRatio !== null ? `${Math.round(100 * aiRatio)}%` : null;
  const tier = aiRatio !== null ? Math.min(5, Math.ceil(5 * aiRatio)) : null;
  const band = tier !== null ? (tier === 0 ? '0%' : `${(tier - 1) * 20}–${tier * 20}%`) : null;
  return [
    { label: t('主力工具', 'Main tool'), value: lead?.name ?? '—', detail: t(`写了 ${number(lead?.lines ?? null)} 行新增代码`, `${number(lead?.lines ?? null)} lines added`), unit: t('写得最多', 'top writer'), color: 'pink' },
    { label: t('新增代码', 'Code added'), value: shortNumber(r.lines, lang), detail: t(`一共新增 ${number(r.lines)} 行`, `${number(r.lines)} lines added in total`), unit: t('累计行数', 'total lines'), color: 'blue' },
    { label: t('累计消耗', 'Total usage'), value: shortNumber(r.tokens, lang), detail: t(`记录到 ${number(r.tokens)} 个 Token`, `${number(r.tokens)} recorded tokens`), unit: t('Token', 'tokens'), color: 'orange' },
    { label: t('最晚收工', 'Latest finish'), value: stop, detail: t('按凌晨六点换日，最晚结束的一次会话', 'Latest session end on a 6 AM–6 AM day'), unit: t('单次会话', 'last session'), color: 'violet' },
    { label: t('最长连续', 'Longest streak'), value: r.streak.length ? String(r.streak.length) : '—', detail: r.streak.length ? `${r.streak[0].date} → ${r.streak.at(-1)!.date}` : t('没有按天记录', 'No daily dates'), unit: t('天有提交', 'active days'), color: 'orange' },
    { label: t('代码留存', 'Retained'), value: pct, detail: t(`${number(r.surviving)} 行至今还在仓库里`, `${number(r.surviving)} lines still in the repo`), unit: t('至今还在', 'still in repo'), color: 'green' },
    {
      label: t('AI 参与度', 'AI share'),
      value: level,
      detail: aiPct !== null && band !== null
        ? t(`AI 写了 ${aiPct} 新增代码（L1–L5 按每 20% 分档，${level} 为 ${band}）`, `AI wrote ${aiPct} of added lines (L1–L5 in 20% bands; ${level} = ${band})`)
        : t('按 AI 代码占全部新增行的比例每 20% 分 L1–L5 五档', 'Five levels (L1–L5) in 20% bands of AI share of added lines'),
      unit: aiPct !== null && band !== null ? `${aiPct} · ${band}` : t('L1–L5 五档', 'L1–L5 scale'),
      note: t('L1–L5 每档 20%', 'L1–L5: 20% steps'),
      color: 'violet',
    },
    { label: t('模型阵容', 'Lineup'), value: String(r.modelCount), detail: t(`一共出现 ${r.modelCount} 个具名模型`, `${r.modelCount} named models in the archive`), unit: t('个具名模型', 'named models'), color: 'blue' },
  ];
}
