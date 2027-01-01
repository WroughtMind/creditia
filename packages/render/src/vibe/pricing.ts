import { splitModel, type ModelWord } from './models.ts';

export interface ModelRate {
  /** Official published list input price in USD per 1M tokens. */
  usdPerMillion: number;
  /** Short label for the pricing tier. */
  tier: string;
  /** Reference pricing documentation URL. */
  source: string;
}

/**
 * Dated offline reference table of official list input rates (USD per 1M input tokens).
 * Keyed by normalized `<brand>:<tier>` derived from `splitModel()`.
 * Archives do not split input, output, and cached tokens; unrecognized or unattributed
 * tokens fall back to `fallbackUsdPerMillion` (Claude Haiku 4.5 input floor).
 */
export const pricing = {
  effectiveDate: '2026-04-01',
  fallbackUsdPerMillion: 1,
  fallbackModel: 'Haiku 4.5',
  tokensPerLine: 20,
  usdPerCoffee: 4,
  source: 'https://platform.claude.com/docs/en/about-claude/pricing',
  rates: {
    // Anthropic Claude — https://platform.claude.com/docs/en/about-claude/pricing
    'claude:opus': { usdPerMillion: 5, tier: 'Claude Opus', source: 'https://platform.claude.com/docs/en/about-claude/pricing' },
    'claude:sonnet': { usdPerMillion: 3, tier: 'Claude Sonnet', source: 'https://platform.claude.com/docs/en/about-claude/pricing' },
    'claude:haiku': { usdPerMillion: 1, tier: 'Claude Haiku', source: 'https://platform.claude.com/docs/en/about-claude/pricing' },

    // OpenAI GPT & o-series — https://openai.com/api/pricing/
    'gpt:pro': { usdPerMillion: 15, tier: 'GPT Pro', source: 'https://openai.com/api/pricing/' },
    'gpt:standard': { usdPerMillion: 2, tier: 'GPT', source: 'https://openai.com/api/pricing/' },
    'gpt:o-series': { usdPerMillion: 2, tier: 'OpenAI o-series', source: 'https://openai.com/api/pricing/' },
    'gpt:o-mini': { usdPerMillion: 1.1, tier: 'OpenAI o-mini', source: 'https://openai.com/api/pricing/' },
    'gpt:mini': { usdPerMillion: 0.25, tier: 'GPT Mini', source: 'https://openai.com/api/pricing/' },
    'gpt:nano': { usdPerMillion: 0.05, tier: 'GPT Nano', source: 'https://openai.com/api/pricing/' },

    // Google Gemini — https://ai.google.dev/gemini-api/docs/pricing
    'gemini:pro': { usdPerMillion: 1.25, tier: 'Gemini Pro', source: 'https://ai.google.dev/gemini-api/docs/pricing' },
    'gemini:flash': { usdPerMillion: 0.3, tier: 'Gemini Flash', source: 'https://ai.google.dev/gemini-api/docs/pricing' },
    'gemini:flash-lite': { usdPerMillion: 0.1, tier: 'Gemini Flash-Lite', source: 'https://ai.google.dev/gemini-api/docs/pricing' },

    // DeepSeek — https://api-docs.deepseek.com/quick_start/pricing
    'deepseek:reasoner': { usdPerMillion: 0.55, tier: 'DeepSeek Reasoner', source: 'https://api-docs.deepseek.com/quick_start/pricing' },
    'deepseek:chat': { usdPerMillion: 0.28, tier: 'DeepSeek Chat', source: 'https://api-docs.deepseek.com/quick_start/pricing' },

    // xAI Grok — https://docs.x.ai/docs/models
    'grok:standard': { usdPerMillion: 3, tier: 'Grok', source: 'https://docs.x.ai/docs/models' },
    'grok:mini': { usdPerMillion: 0.3, tier: 'Grok Mini', source: 'https://docs.x.ai/docs/models' },
    'grok:code': { usdPerMillion: 0.2, tier: 'Grok Code', source: 'https://docs.x.ai/docs/models' },

    // Moonshot Kimi — https://platform.moonshot.ai/docs/pricing/chat
    'kimi:k-series': { usdPerMillion: 0.6, tier: 'Kimi K', source: 'https://platform.moonshot.ai/docs/pricing/chat' },

    // Alibaba Qwen — https://www.alibabacloud.com/help/en/model-studio/model-pricing
    'qwen:max': { usdPerMillion: 1.6, tier: 'Qwen Max', source: 'https://www.alibabacloud.com/help/en/model-studio/model-pricing' },
    'qwen:plus': { usdPerMillion: 0.4, tier: 'Qwen Plus / Coder', source: 'https://www.alibabacloud.com/help/en/model-studio/model-pricing' },
    'qwen:turbo': { usdPerMillion: 0.05, tier: 'Qwen Turbo', source: 'https://www.alibabacloud.com/help/en/model-studio/model-pricing' },

    // Z.ai / Zhipu GLM — https://docs.z.ai/guides/overview/pricing
    'glm:standard': { usdPerMillion: 0.6, tier: 'GLM', source: 'https://docs.z.ai/guides/overview/pricing' },

    // MiniMax — https://www.minimax.io/platform/document/pricing
    'minimax:standard': { usdPerMillion: 0.3, tier: 'MiniMax', source: 'https://www.minimax.io/platform/document/pricing' },

    // Mistral — https://mistral.ai/pricing
    'mistral:large': { usdPerMillion: 2, tier: 'Mistral Large', source: 'https://mistral.ai/pricing' },
    'mistral:code': { usdPerMillion: 0.3, tier: 'Codestral / Devstral', source: 'https://mistral.ai/pricing' },
  } satisfies Record<string, ModelRate>,
} as const;

export type RateKey = keyof typeof pricing.rates;

export function rateKeyForModel(word: ModelWord): RateKey | null {
  const full = `${word.family} ${word.series} ${word.variant}`.toLowerCase();
  switch (word.brand) {
    case 'claude':
      if (/\bopus\b/.test(full)) return 'claude:opus';
      if (/\bsonnet\b/.test(full)) return 'claude:sonnet';
      if (/\bhaiku\b/.test(full)) return 'claude:haiku';
      return null;
    case 'gpt': {
      const isO = /^o[134]\b/i.test(word.family);
      if (/\bpro\b/.test(full)) return 'gpt:pro';
      if (/\bnano\b/.test(full)) return 'gpt:nano';
      if (/\bmini\b/.test(full)) return isO ? 'gpt:o-mini' : 'gpt:mini';
      if (isO) return 'gpt:o-series';
      if (word.family === 'GPT') return 'gpt:standard';
      return null;
    }
    case 'gemini':
      if (/\bflash\b/.test(full) && /\blite\b/.test(full)) return 'gemini:flash-lite';
      if (/\bflash\b/.test(full)) return 'gemini:flash';
      if (/\bpro\b/.test(full)) return 'gemini:pro';
      return null;
    case 'deepseek':
      if (/\b(?:r1|reasoner)\b/.test(full)) return 'deepseek:reasoner';
      if (/\b(?:v3|chat)\b/.test(full)) return 'deepseek:chat';
      return null;
    case 'grok':
      if (/\bmini\b/.test(full)) return 'grok:mini';
      if (/\bcode\b/.test(full)) return 'grok:code';
      if (word.family === 'Grok' && /\d/.test(word.series)) return 'grok:standard';
      return null;
    case 'kimi':
      if (/\bk\d/.test(full)) return 'kimi:k-series';
      return null;
    case 'qwen':
      if (/\bmax\b/.test(full)) return 'qwen:max';
      if (/\b(?:turbo|flash)\b/.test(full)) return 'qwen:turbo';
      if (/\b(?:plus|coder)\b/.test(full)) return 'qwen:plus';
      return null;
    case 'glm':
      if (word.family === 'GLM' && /\d/.test(word.series)) return 'glm:standard';
      return null;
    case 'minimax':
      if (word.family === 'MiniMax' && /\bm\d/.test(full)) return 'minimax:standard';
      return null;
    case 'mistral':
      if (/\blarge\b/.test(full)) return 'mistral:large';
      if (/\b(?:codestral|devstral)\b/.test(full)) return 'mistral:code';
      return null;
    default:
      return null;
  }
}

export function lookupModelRate(model: string, family = ''): { key: RateKey; rate: ModelRate } | null {
  if (!model.trim()) return null;
  const key = rateKeyForModel(splitModel(model, family));
  return key ? { key, rate: pricing.rates[key] } : null;
}
