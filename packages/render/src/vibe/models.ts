import { LOGOS } from '../logos.ts';
import { LOGO_OF } from '../agent-brands.ts';

export interface Material { color: string; light: string; shade: string; logo?: string }
const brands = {
  claude:   ['Claude',   'claude',       '#ff7542', '#ffe7b4', '#872b20'],
  gpt:      ['GPT',      'openai',       '#12bc94', '#c3ffe8', '#075047'],
  gemini:   ['Gemini',   'googlegemini', '#9470ff', '#e6e6ff', '#40247f'],
  deepseek: ['DeepSeek', 'deepseek',     '#4678ff', '#c9edff', '#152e88'],
  qwen:     ['Qwen',     'qwen',         '#8358fa', '#eccbff', '#402176'],
  kimi:     ['Kimi',     'kimi',         '#3b8cff', '#b7ffff', '#183680'],
  grok:     ['Grok',     'grok',         '#8392a9', '#f1f8ff', '#273045'],
  composer: ['Composer', 'cursor',       '#7873ac', '#fff1ff', '#302443'],
  glm:      ['GLM',      'zai',          '#6079b8', '#e8efff', '#23325c'],
  minimax:  ['MiniMax',  'minimax',      '#fc477e', '#ffe0f0', '#851941'],
  doubao:   ['Doubao',   'bytedance',    '#22b9d9', '#d2fffb', '#165573'],
  llama:    ['Llama',    'meta',         '#2586e6', '#c4f4ff', '#123c70'],
  mistral:  ['Mistral',  'mistral',      '#ffa123', '#fff6a8', '#8e3c1a'],
  nova:     ['Nova',     'aws',          '#ec9a38', '#fff2bf', '#6d4018'],
  command:  ['Command',  'cohere',       '#66ad6f', '#e6ffbf', '#285031'],
} as const;
type Brand = keyof typeof brands;
const aliases: [Brand, RegExp][] = [
  ['claude', /claude|anthropic/i], ['gpt', /^(?:openai|gpt(?=[\s.\d_-]|$)|codex|o[134](?:\b|-))/i],
  ['gemini', /gemini|google/i], ['deepseek', /deepseek/i], ['qwen', /qwen|qvq|qwq|alibaba/i],
  ['kimi', /kimi|moonshot/i], ['grok', /grok|xai/i], ['composer', /composer|cursor/i],
  ['glm', /\bglm|chatglm|z[.-]?ai|zhipu/i], ['minimax', /minimax|abab/i],
  ['doubao', /doubao|bytedance|seedance|seed[- ]/i], ['llama', /llama|meta[ -]/i],
  ['mistral', /mistral|mixtral|codestral|devstral|ministral|magistral/i],
  ['nova', /nova|amazon|\baws\b/i], ['command', /command|cohere/i],
];
const unknown: Material = { color: '#b28aaf', light: '#fff0f8', shade: '#51334e' };
export interface ModelWord { brand: Brand | 'unknown'; family: string; series: string; variant: string; name: string }
export function material(brand: ModelWord['brand']): Material {
  if (brand === 'unknown') return unknown;
  const [, logo, color, light, shade] = brands[brand];
  return { logo, color, light, shade };
}

const spelled: Record<string, string> = { gpt: 'GPT', glm: 'GLM', kimi: 'Kimi', deepseek: 'DeepSeek', minimax: 'MiniMax', qwen: 'Qwen', aws: 'AWS', ai: 'AI', oss: 'OSS', '4o': '4o' };
function word(s: string) {
  return Object.hasOwn(spelled, s.toLowerCase()) ? spelled[s.toLowerCase()] : /^[a-z]\d/i.test(s) ? s.toUpperCase() : s.charAt(0).toUpperCase() + s.slice(1);
}

export function splitModel(input: string, hint = ''): ModelWord {
  let id = input.trim().split('/').filter(Boolean).at(-1) || input.trim();
  id = id.replace(/^(?:anthropic|openai|google|amazon|meta)[.:]/i, '').replace(/[-@]\d{8}$/, '')
    .replace(/(\d)[-_](\d)(?=$|[-_ ])/g, '$1.$2').replace(/(\d+(?:\.\d+)?b)[- ](a\d+b)/ig, '$1~$2');
  const brand = (aliases.find(([, re]) => re.test(id)) ?? aliases.find(([, re]) => re.test(hint)))?.[0] ?? 'unknown';
  // Keep family, primary series and qualifiers as three runs on one shared baseline.
  id = id.replace(/(qwen|llama|gemini|gpt|glm|grok|composer|minimax|deepseek)(?=\d)/ig, '$1 ')
    .replace(/^(?:Anthropic|OpenAI|Google|Alibaba|Moonshot|xAI|Meta|AWS|Cohere|ByteDance|Z\.ai|Cursor)\s+(?=\S+\s|\S+[-\d])/i, '');
  const tags: string[] = [], core: string[] = [];
  for (const token of id.split(/[\s_-]+/u).filter(Boolean)) {
    if (/^(?:gptq|awq|int\d+|fp\d+|gguf)$/i.test(token)) tags.push(token.toUpperCase());
    else if (/^\d+(?:\.\d+)?[bmk](?:~a\d+b)?$/i.test(token)) tags.push(token.replace('~', '-').toUpperCase());
    else if (/^(?:instruct|thinking|flash|preview|latest|chat|turbo|mini|nano|lite)$/i.test(token)) tags.push(word(token));
    else core.push(word(token));
  }
  if (!core.length) core.push(brand === 'unknown' ? input || '?' : brands[brand][0]);
  const firstSeries = core.findIndex((part, i) => i > 0 && /\d/.test(part));
  const family = (firstSeries < 0 ? core : core.slice(0, firstSeries)).join(' ');
  const series = firstSeries < 0 ? '' : core.slice(firstSeries).join(' ');
  const name = family + (series ? (family === 'GPT' ? '-' : ' ') + series : '') + (tags.length ? ' ' + tags.join(' ') : '');
  return { brand, family, series, variant: tags.join(' '), name };
}

export function logoSvg(key?: string) {
  const icon = key && Object.hasOwn(LOGOS, key) ? LOGOS[key] : null;
  return icon ? `<svg aria-hidden="true" viewBox="${icon.vb}"><path fill="currentColor" fill-rule="${icon.rule ?? 'nonzero'}" d="${icon.d}"/></svg>` : '';
}
export function toolLogo(key: string) { return logoSvg(Object.hasOwn(LOGO_OF, key) ? LOGO_OF[key] : undefined); }
