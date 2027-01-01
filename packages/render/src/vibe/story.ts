import { fmt } from '../data.ts';
import type { Replay, Lang } from './archive.ts';
import { lookupModelRate, pricing, type RateKey } from './pricing.ts';

export { lookupModelRate, pricing, type ModelRate, type RateKey } from './pricing.ts';

export const toys = ['scroll', 'visor', 'lamp', 'stamp', 'laptop', 'gamepad', 'pencils', 'trophy'] as const;
export type Toy = typeof toys[number];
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

export interface BurnRow {
  model: string;
  tokens: number;
  share: number;
  usdPerMillion: number;
  dollars: number;
  fallback: boolean;
  rateKey: RateKey | null;
}

export interface BurnEstimate {
  estimatedTokens: boolean;
  dollars: number | null;
  coffees: number | null;
  rows: BurnRow[];
  matchedShare: number;
  usedFallback: boolean;
  mode: 'none' | 'lines' | 'weighted' | 'mixed' | 'fallback' | 'recorded';
}

// Prefer recorded offline catalog costUsd; otherwise estimate from per-model reference rates.
export function burn(r: Replay): BurnEstimate {
  if (r.costUsd !== null) {
    return {
      estimatedTokens: false,
      dollars: r.costUsd,
      coffees: Math.round(r.costUsd / pricing.usdPerCoffee),
      rows: [],
      matchedShare: r.costSource === 'catalog' ? 1 : 0,
      usedFallback: r.costSource !== 'catalog',
      mode: 'recorded',
    };
  }
  if (r.tokens === null) {
    if (r.lines === null) {
      return { estimatedTokens: true, dollars: null, coffees: null, rows: [], matchedShare: 0, usedFallback: false, mode: 'none' };
    }
    const volume = r.lines * pricing.tokensPerLine;
    const dollars = volume / 1e6 * pricing.fallbackUsdPerMillion;
    return {
      estimatedTokens: true,
      dollars,
      coffees: Math.round(dollars / pricing.usdPerCoffee),
      rows: [],
      matchedShare: 0,
      usedFallback: volume > 0,
      mode: 'lines',
    };
  }
  if (r.tokens === 0) {
    return { estimatedTokens: false, dollars: 0, coffees: 0, rows: [], matchedShare: 0, usedFallback: false, mode: 'fallback' };
  }
  const entries = (r.modelTokens ?? []).filter(m => m.tokens > 0);
  const sessionTotal = entries.reduce((sum, m) => sum + m.tokens, 0);
  const scale = sessionTotal > r.tokens ? r.tokens / sessionTotal : 1;
  const rows: BurnRow[] = [];
  let matchedTokens = 0;
  let fallbackTokens = 0;
  for (const entry of entries) {
    const tokens = entry.tokens * scale;
    const matched = lookupModelRate(entry.model, entry.family);
    const usdPerMillion = matched ? matched.rate.usdPerMillion : pricing.fallbackUsdPerMillion;
    const fallback = !matched;
    if (fallback) fallbackTokens += tokens;
    else matchedTokens += tokens;
    rows.push({
      model: entry.model,
      tokens,
      share: tokens / r.tokens,
      usdPerMillion,
      dollars: tokens / 1e6 * usdPerMillion,
      fallback,
      rateKey: matched ? matched.key : null,
    });
  }
  rows.sort((a, b) => b.dollars - a.dollars || b.tokens - a.tokens || a.model.localeCompare(b.model));
  const attributed = sessionTotal * scale;
  const unattributed = Math.max(0, r.tokens - attributed);
  if (unattributed > 0.5) {
    fallbackTokens += unattributed;
    rows.push({
      model: '',
      tokens: unattributed,
      share: unattributed / r.tokens,
      usdPerMillion: pricing.fallbackUsdPerMillion,
      dollars: unattributed / 1e6 * pricing.fallbackUsdPerMillion,
      fallback: true,
      rateKey: null,
    });
  }
  const dollars = rows.reduce((sum, row) => sum + row.dollars, 0);
  const matchedShare = matchedTokens / r.tokens;
  const usedFallback = fallbackTokens > 0;
  const mode = matchedTokens > 0 ? (usedFallback ? 'mixed' : 'weighted') : 'fallback';
  return {
    estimatedTokens: false,
    dollars,
    coffees: Math.round(dollars / pricing.usdPerCoffee),
    rows,
    matchedShare,
    usedFallback,
    mode,
  };
}
export const dollarsText = (n: number) => n > 0 && n < 0.01 ? '<$0.01' : '$' + n.toLocaleString('en-US', { maximumFractionDigits: n < 10 ? 2 : 0 });
export const autopilot = (r: Replay) => r.lines && r.agents.length ? `L${Math.min(5, Math.ceil(5 * r.agentLines / r.lines))}` : '—';

export function personas(r: Replay, lang: Lang) {
  const t = pick(lang), lead = r.agents[0];
  const night = r.hours.slice(0, 6).reduce((a, b) => a + b, 0);
  const perPrompt = r.prompts ? Math.floor(r.agentLines / r.prompts) : 0;
  // Most specific signatures first. Common traits still appear as selectable stickers.
  const traits: { id: string; title: string; short: string; toy: Toy; reason: string }[] = [];
  function add(ok: unknown, id: string, toy: Toy, title: [string, string], short: [string, string], reason: string) {
    if (ok) traits.push({ id, toy, title: t(...title), short: t(...short), reason });
  }
  add(r.brandCount >= 5, 'conductor', 'visor', ['多模型混编玩家', 'Multi-Maker Director'], ['多模混编', 'Multi-maker'],
    t(`前后调了 ${r.brandCount} 家厂商的模型一起写代码。`, `Put models from ${r.brandCount} different makers to work on one repo.`));
  add(night > 0 && r.peak !== null && r.peak < 6, 'night', 'lamp', ['凌晨高产夜猫子', 'Midnight Shift Owl'], ['凌晨赶工', 'Night shift'],
    t(`零点到早上六点之间，一共交了 ${fmt(night)} 次代码。`, `${fmt(night)} commits landed between midnight and 6 AM.`));
  add(perPrompt >= 100, 'edict', 'scroll', ['惜字如金的甲方', 'Two-Word Spec Boss'], ['惜字如金', 'Short prompts'],
    t(`平均每发一条提示词，AI 往下写 ${fmt(perPrompt)} 行新增代码。`, `Averaged ${fmt(perPrompt)} AI-written lines per recorded prompt.`));
  add((r.tokens ?? 0) >= 1e6, 'burner', 'laptop', ['Token 消耗大户', 'Heavy Token Burner'], ['Token 大户', 'Token heavy'],
    t(`累计跑掉了 ${number(r.tokens)} 个 Token。`, `Ran through ${number(r.tokens)} recorded tokens in total.`));
  add(r.shared, 'duet', 'pencils', ['换模接力合写派', 'Two-Model Relay'], ['同页合写', 'Co-op file'],
    t(`${r.shared?.path || '同一份文件'} 里同时留着 ${r.shared?.models.length ?? 0} 个模型写的代码。`, `${r.shared?.path || 'One file'} holds surviving lines from ${r.shared?.models.length ?? 0} models.`));
  add(r.streak.length >= 7, 'finisher', 'trophy', ['日更代码实干派', 'Daily Ship Streak'], ['连续提交', 'Full streak'],
    t(`最长连续 ${r.streak.length} 天都有提交记录。`, `Committed code for ${r.streak.length} consecutive days.`));
  add((r.lines ?? 0) >= 200 && r.agentLines / (r.lines || 1) >= .85, 'autopilot', 'stamp', ['只管拍板的主程', 'Hands-Off Tech Lead'], ['拍板合入', 'Hands-off'],
    t(`AI 写了 ${Math.round(100 * r.agentLines / (r.lines || 1))}% 的新增代码，你负责定方向和把关合入。`, `AI wrote ${Math.round(100 * r.agentLines / (r.lines || 1))}% of added lines while you steered and merged.`));
  add(lead && lead.lines * 2 > r.agentLines, 'favorite', 'gamepad', ['认准主力专一派', 'One-Tool Mainstay'], ['认准主力', 'Mainstay'],
    t(`AI 写的代码里，${lead?.name ?? ''} 占了 ${r.agentLines ? (100 * (lead?.lines ?? 0) / r.agentLines).toFixed(1) : 0}%。`, `${lead?.name ?? ''} wrote ${r.agentLines ? (100 * (lead?.lines ?? 0) / r.agentLines).toFixed(1) : 0}% of all AI-attributed lines.`));
  return traits;
}
export function headline(r: Replay, lang: Lang) {
  return personas(r, lang)[0] ?? { id: 'opening', toy: 'scroll' as Toy, title: pick(lang)('刚开新坑热身派', 'Fresh Repo Starter'), reason: pick(lang)('提交记录还不多，再写几轮就能看出习惯。', 'Only a few commits so far — a few more sessions will show your habits.') };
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
