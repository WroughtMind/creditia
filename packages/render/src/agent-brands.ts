import catalogue from '../../schema/agents.json' with { type: 'json' };

// Marks and primary colors from the cited Lobe Icons source snapshots.
// Black/white marks use contrast-aware ink in both renderer families.
export const AGENT_BRANDS: Record<string, { logo: string; color: string; onDark?: string }> = {
  "command-code": {"logo":"command-code","color":"#252525","onDark":"#E6E6E3"},
  "junie": {"logo":"junie","color":"#47E054"},
  "codeflicker": {"logo":"codeflicker","color":"#32EDDA"},
  "lovable": {"logo":"lovable","color":"#252525","onDark":"#E6E6E3"},
  "v0": {"logo":"v0","color":"#252525","onDark":"#E6E6E3"},
  "openclaw": {
    "logo": "openclaw",
    "color": "#ff4d4d"
  },
  "pi": {
    "logo": "pi",
    "color": "#252525",
    "onDark": "#E6E6E3"
  },
  "hermes-agent": {
    "logo": "hermes-agent",
    "color": "#252525",
    "onDark": "#E6E6E3"
  },
  "kiro": {
    "logo": "kiro",
    "color": "#9046ff"
  },
  "qoder": {
    "logo": "qoder",
    "color": "#252525",
    "onDark": "#E6E6E3"
  },
  "codebuddy": {
    "logo": "codebuddy",
    "color": "#6c4dff"
  },
  "mistral-vibe": {
    "logo": "mistral",
    "color": "#FA520F"
  },
  "minimax-code": {
    "logo": "minimax",
    "color": "#F23F5D"
  },
  "openhands": {
    "logo": "openhands",
    "color": "#252525",
    "onDark": "#E6E6E3"
  },
  "replit": {
    "logo": "replit",
    "color": "#FD5402"
  },
  "zencoder": {
    "logo": "zencoder",
    "color": "#E65C2C"
  },
  "warp": { "logo": "warp", "color": "#01A4FF" },
  "auggie": { "logo": "augment", "color": "#252525", "onDark": "#E6E6E3" },
  "droid": { "logo": "droid", "color": "#252525", "onDark": "#E6E6E3" },
  "aider-desk": { "logo": "aider-desk", "color": "#508888" },
  "deepagents": { "logo": "deepagents", "color": "#252525", "onDark": "#E6E6E3" },
  "dexto": { "logo": "dexto", "color": "#252525", "onDark": "#E6E6E3" },
  "forgecode": { "logo": "forgecode", "color": "#1C1D1F", "onDark": "#E6E6E3" },
  "jazz": { "logo": "jazz", "color": "#00A8CC" },
  "pochi": { "logo": "pochi", "color": "#252525", "onDark": "#E6E6E3" },
  "astrbot": { "logo": "astrbot", "color": "#2F86BD" },
  "reasonix": { "logo": "reasonix", "color": "#C99A3E" },
  "posit-assistant": { "logo": "posit-assistant", "color": "#447099" },
  "tinycloud": { "logo": "tinycloud", "color": "#3AA8E8" },
  "codestudio": { "logo": "codestudio", "color": "#3048A8" },
  "sarvam-code": { "logo": "sarvam-code", "color": "#252525", "onDark": "#E6E6E3" },
  "autohand": { "logo": "autohand", "color": "#252525", "onDark": "#E6E6E3" },
  "bob": { "logo": "bob", "color": "#0F62FE" },
  "codearts-agent": { "logo": "codearts-agent", "color": "#E03131" },
  "cortex-code": { "logo": "cortex-code", "color": "#29B5E8" },
  "fx": { "logo": "fx", "color": "#252525", "onDark": "#E6E6E3" },
  "iflow": { "logo": "iflow", "color": "#3050E0" },
  "kimchi": { "logo": "kimchi", "color": "#252525", "onDark": "#E6E6E3" },
  "mux": { "logo": "mux", "color": "#252525", "onDark": "#E6E6E3" },
  "tabnine": { "logo": "tabnine", "color": "#5C4EE5" },
  "terramind": { "logo": "terramind", "color": "#0B5ED7" },
  "zcode": { "logo": "zcode", "color": "#252525", "onDark": "#E6E6E3" },
  "zenflow": { "logo": "zenflow", "color": "#F24A07" },
  "neovate": { "logo": "neovate", "color": "#252525", "onDark": "#E6E6E3" },
  "adal": { "logo": "adal", "color": "#FF5898" },
  "firebender": { "logo": "firebender", "color": "#E85D04" },
  "moxby": { "logo": "moxby", "color": "#C026D3" },
  "lingma": { "logo": "lingma", "color": "#615CED" },
  "rovodev": { "logo": "rovodev", "color": "#0052CC" },
  "kode": { "logo": "kode", "color": "#203048", "onDark": "#E6E6E3" },
  "eve": { "logo": "eve", "color": "#252525", "onDark": "#E6E6E3" },
  "inference-sh": { "logo": "inference-sh", "color": "#D4A017" },
  "mcpjam": { "logo": "mcpjam", "color": "#252525", "onDark": "#E6E6E3" }
};

export interface Brand {
  logo?: string;
  color: string;
  onDark?: string;
}

/** 统一品牌元数据（标志、主色与暗底回退色） */
export const BRANDS: Record<string, Brand> = {
  'claude-code': { logo: 'claude', color: '#D97757' },
  codex: { logo: 'openai', color: '#10A37F' },
  cursor: { logo: 'cursor', color: '#3B82F6' },
  grok: { logo: 'grok', color: '#6B6B70' },
  kimi: { logo: 'kimi', color: '#2F6BFF' },
  gemini: { logo: 'geminicli', color: '#8E75B2' },
  qwen: { logo: 'qwen', color: '#615CED' },
  opencode: { logo: 'opencode', color: '#E8A33D' },
  cline: { logo: 'cline', color: '#5B8DEF' },
  roo: { logo: 'roocode', color: '#C2410C' },
  kilo: { logo: 'kilocode', color: '#E5484D' },
  copilot: { logo: 'githubcopilot', color: '#6E40C9' },
  aider: { logo: 'aider', color: '#14B014' },
  amp: { logo: 'amp', color: '#F34E3F' },
  windsurf: { logo: 'windsurf', color: '#0FBF8F' },
  trae: { logo: 'trae', color: '#FF4D4F' },
  crush: { logo: 'crush', color: '#6B50FF' },
  goose: { logo: 'goose', color: '#1A1A1A', onDark: '#E6E6E3' },
  continue: { logo: 'continue', color: '#3B3B3B', onDark: '#E6E6E3' },
  zed: { logo: 'zed', color: '#084CCF' },
  'amazon-q': { logo: 'amazonq', color: '#8C4FFF' },
  antigravity: { logo: 'antigravity', color: '#3279F9' },
  deepseek: { logo: 'deepseek', color: '#4D6BFE' },
  'github-actions': { logo: 'github-actions', color: '#2088FF' },
  devin: { logo: 'devin', color: '#1F2937', onDark: '#E6E6E3' },
  jules: { logo: 'googlejules', color: '#7C5CFF' },
};
Object.assign(BRANDS, AGENT_BRANDS);
BRANDS['trae-ide'] = BRANDS.trae;
BRANDS['antigravity-ide'] = BRANDS.antigravity;
for (const agent of catalogue.agents) {
  if (BRANDS[agent.harness]) BRANDS[agent.id] ??= BRANDS[agent.harness];
}

/** 工具 → logo 名 */
export const LOGO_OF: Record<string, string> = {
  dependabot: 'dependabot',
  renovate: 'renovate',
};
/** 各家熟悉的品牌色（只在愿意用品牌色的风格里用） */
export const BRAND: Record<string, string> = {};

for (const [id, brand] of Object.entries(BRANDS)) {
  if (brand.logo) LOGO_OF[id] = brand.logo;
  BRAND[id] = brand.color;
}

/** 按工具（或「工具/模型」）查品牌色；暗底时对深色品牌回退到 onDark */
export function brandColor(key: string, dark = false): string | undefined {
  const i = key.indexOf('/');
  const tool = i < 0 ? key : key.slice(0, i);
  const b = Object.hasOwn(BRANDS, tool) ? BRANDS[tool] : undefined;
  if (!b) return undefined;
  return dark && b.onDark ? b.onDark : b.color;
}
