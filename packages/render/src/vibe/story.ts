import { fmt } from '../data.ts';
import type { Replay, Lang } from './archive.ts';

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

// A fixed, reproducible comparison since archives do not split input, output and cached tokens.
export const pricing = { usdPerMillion: 1, tokensPerLine: 20, usdPerCoffee: 4, source: 'https://platform.claude.com/docs/en/models/haiku-4-5/overview' };
export function burn(r: Replay) {
  const volume = r.tokens ?? (r.lines === null ? null : r.lines * pricing.tokensPerLine);
  const dollars = volume === null ? null : volume / 1e6 * pricing.usdPerMillion;
  return { estimatedTokens: r.tokens === null, dollars, coffees: dollars === null ? null : Math.round(dollars / pricing.usdPerCoffee) };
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
  add(r.firstCredit, 'signature', 'stamp', ['写完初版立马署名之人', 'Signed on day one'], ['首日署名', 'Day-one credit'],
    t('项目开工第一天，提交标题里就出现了署名档案。', 'A commit on the very first day already mentions the project credits.'));
  add(r.brandCount >= 5, 'conductor', 'visor', ['五家模型同堂批阅之人', 'Conducts a whole model orchestra'], ['模型联席', 'Orchestra'],
    t(`${r.brandCount} 家厂商的模型都在这份档案里留下了名字。`, `Models from ${r.brandCount} different makers show up in the archive.`));
  add(perPrompt >= 100, 'edict', 'scroll', ['说一字逼 AI 写百行之人', 'One prompt, a hundred lines'], ['惜字如金', 'Brief briefs'],
    t(`平均每条提示，对应 ${fmt(perPrompt)} 行归到 AI 名下的新增代码。`, `Each recorded prompt works out to ${fmt(perPrompt)} agent-attributed lines.`));
  add(r.shared, 'duet', 'pencils', ['同一页也要双模联名之人', 'Two models, one byline'], ['双模联名', 'Duet'],
    t(`${r.shared?.path || '同一份文件'} 里留下了 ${r.shared?.models.length ?? 0} 个模型的代码。`, `${r.shared?.path || 'One file'} carries surviving lines from ${r.shared?.models.length ?? 0} models.`));
  add(night > 0 && r.peak !== null && r.peak < 6, 'night', 'lamp', ['凌晨还不放 AI 下班之人', 'Keeps the night shift open'], ['凌晨开工', 'Night owl'],
    t(`零点到清晨六点之前，仓库一共收下 ${fmt(night)} 次提交。`, `${fmt(night)} commits landed between midnight and 6 am.`));
  add(r.streak.length >= 7, 'finisher', 'trophy', ['死磕到底绝不烂尾之人', 'Ships right through the weekend'], ['连更到底', 'Finisher'],
    t(`最长那一段，连续 ${r.streak.length} 天都有活动记录。`, `The longest run spans ${r.streak.length} consecutive active days.`));
  add((r.tokens ?? 0) >= 1e6, 'burner', 'laptop', ['把 Token 当水烧之人', 'Boils tokens by the kettle'], ['Token 烧水', 'Token kettle'],
    t(`这一程一共用掉 ${number(r.tokens)} 个 Token。`, `The archive counts ${number(r.tokens)} tokens in all.`));
  add(lead && lead.lines * 2 > r.agentLines, 'favorite', 'gamepad', ['独宠一尊御用主笔之人', 'Has a favorite ghostwriter'], ['御用主笔', 'Favorite pen'],
    t(`${lead?.name ?? ''} 写下了 AI 署名行里的 ${r.agentLines ? (100 * (lead?.lines ?? 0) / r.agentLines).toFixed(1) : 0}%。`, `${lead?.name ?? ''} accounts for ${r.agentLines ? (100 * (lead?.lines ?? 0) / r.agentLines).toFixed(1) : 0}% of agent-attributed lines.`));
  return traits;
}
export function headline(r: Replay, lang: Lang) {
  return personas(r, lang)[0] ?? { id: 'opening', toy: 'scroll' as Toy, title: pick(lang)('故事刚翻开第一页', 'The story is just beginning'), reason: pick(lang)('这份档案还没有足够的记录来认领一种人格。', 'There is too little recorded activity to name a builder persona yet.') };
}

export function highlights(r: Replay, lang: Lang) {
  const t = pick(lang), lead = r.agents[0], level = autopilot(r);
  const pct = r.surviving !== null && r.lines ? `${Math.round(100 * r.surviving / r.lines)}%` : '—';
  const stop = r.roll.lastStop === null ? '—' : time(r.roll.lastStop);
  return [
    { label: t('本命搭档', 'Lead partner'), value: lead?.name ?? '—', detail: t(`${number(lead?.lines ?? null)} 行新增`, `${number(lead?.lines ?? null)} lines added`), unit: t('工具', 'tool'), color: 'pink' },
    { label: t('累计狂飙行', 'Lines added'), value: shortNumber(r.lines, lang), detail: t(`累计新增 ${number(r.lines)} 行`, `${number(r.lines)} lines added in all`), unit: t('行新增', 'lines'), color: 'blue' },
    { label: t('Token 火力', 'Token burn'), value: shortNumber(r.tokens, lang), detail: t(`记录了 ${number(r.tokens)} 个 Token`, `${number(r.tokens)} recorded tokens`), unit: 'tokens', color: 'orange' },
    { label: t('最晚收工', 'Last lights out'), value: stop, detail: t('按早六点换日，取最晚的会话结束时刻', 'Latest session end on a 6 am–6 am clock'), unit: t('会话结束', 'session end'), color: 'violet' },
    { label: t('最长连更', 'Best streak'), value: r.streak.length ? String(r.streak.length) : '—', detail: r.streak.length ? `${r.streak[0].date} → ${r.streak.at(-1)!.date}` : t('缺少逐日记录', 'No dated activity'), unit: t('天', 'days'), color: 'orange' },
    { label: t('代码留存', 'Still here'), value: pct, detail: t(`共 ${number(r.surviving)} 行留在仓库里`, `${number(r.surviving)} lines remain`), unit: t('仍在库中', 'surviving'), color: 'green' },
    { label: t('自动驾驶度', 'Autopilot'), value: level, detail: t('AI 署名行占全部新增的比例，每 20 个百分点升一级。', 'One level per 20 percentage points of agent-attributed additions.'), unit: t('驾驶等级', 'level'), color: 'violet' },
    { label: t('参与模型数', 'Model roll'), value: String(r.modelCount), detail: t(`${r.modelCount} 个具名创作模型`, `${r.modelCount} named authoring models`), unit: t('个具名模型', 'named models'), color: 'blue' },
  ];
}
