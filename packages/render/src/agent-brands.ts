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
  "warp": { "logo": "warp", "color": "#252525", "onDark": "#E6E6E3" },
  "auggie": { "logo": "augment", "color": "#252525", "onDark": "#E6E6E3" },
  "droid": { "logo": "droid", "color": "#252525", "onDark": "#E6E6E3" },
  "aider-desk": { "logo": "aider-desk", "color": "#252525", "onDark": "#E6E6E3" },
  "deepagents": { "logo": "deepagents", "color": "#252525", "onDark": "#E6E6E3" },
  "dexto": { "logo": "dexto", "color": "#252525", "onDark": "#E6E6E3" },
  "forgecode": { "logo": "forgecode", "color": "#252525", "onDark": "#E6E6E3" },
  "jazz": { "logo": "jazz", "color": "#00A8CC" },
  "pochi": { "logo": "pochi", "color": "#252525", "onDark": "#E6E6E3" },
  "astrbot": { "logo": "astrbot", "color": "#2F86BD" },
  "reasonix": { "logo": "reasonix", "color": "#D4A652" },
  "posit-assistant": { "logo": "posit-assistant", "color": "#447099" },
  "tinycloud": { "logo": "tinycloud", "color": "#38A3E8" },
  "codestudio": { "logo": "codestudio", "color": "#4D5195", "onDark": "#8B8FE0" },
  "sarvam-code": { "logo": "sarvam-code", "color": "#252525", "onDark": "#E6E6E3" },
  "autohand": { "logo": "autohand", "color": "#252525", "onDark": "#E6E6E3" },
  "bob": { "logo": "bob", "color": "#252525", "onDark": "#E6E6E3" },
  "codearts-agent": { "logo": "codearts-agent", "color": "#252525", "onDark": "#E6E6E3" },
  "cortex-code": { "logo": "cortex-code", "color": "#252525", "onDark": "#E6E6E3" },
  "fx": { "logo": "fx", "color": "#252525", "onDark": "#E6E6E3" },
  "iflow": { "logo": "iflow", "color": "#7D78F1" },
  "kimchi": { "logo": "kimchi", "color": "#252525", "onDark": "#E6E6E3" },
  "mux": { "logo": "mux", "color": "#252525", "onDark": "#E6E6E3" },
  "tabnine": { "logo": "tabnine", "color": "#4BA1FC" },
  "terramind": { "logo": "terramind", "color": "#0F3C6F", "onDark": "#6CA6E8" },
  "zcode": { "logo": "zcode", "color": "#252525", "onDark": "#E6E6E3" },
  "zenflow": { "logo": "zenflow", "color": "#F24A07" },
  "neovate": { "logo": "neovate", "color": "#252525", "onDark": "#E6E6E3" },
  "adal": { "logo": "adal", "color": "#FF5898" },
  "firebender": { "logo": "firebender", "color": "#252525", "onDark": "#E6E6E3" },
  "moxby": { "logo": "moxby", "color": "#954DD3" },
  "lingma": { "logo": "lingma", "color": "#252525", "onDark": "#E6E6E3" },
  "rovodev": { "logo": "rovodev", "color": "#252525", "onDark": "#E6E6E3" },
  "kode": { "logo": "kode", "color": "#304E72", "onDark": "#7BA8D9" },
  "eve": { "logo": "eve", "color": "#252525", "onDark": "#E6E6E3" },
  "inference-sh": { "logo": "inference-sh", "color": "#5415FF" },
  "mcpjam": { "logo": "mcpjam", "color": "#F2735B" }
};

/** 工具 → logo 名 */
export const LOGO_OF: Record<string, string> = {
  'claude-code': 'claude', codex: 'openai', cursor: 'cursor', grok: 'grok', kimi: 'kimi', gemini: 'geminicli', qwen: 'qwen', cline: 'cline',
  copilot: 'githubcopilot', amp: 'amp', windsurf: 'windsurf', trae: 'trae', deepseek: 'deepseek', 'github-actions': 'github-actions',
  dependabot: 'dependabot', renovate: 'renovate', opencode: 'opencode', roo: 'roocode', kilo: 'kilocode', devin: 'devin', jules: 'googlejules', aider: 'aider',
  crush: 'crush', goose: 'goose', continue: 'continue', zed: 'zed', 'amazon-q': 'amazonq', antigravity: 'antigravity',
};
/** 各家熟悉的品牌色（只在愿意用品牌色的风格里用） */
export const BRAND: Record<string, string> = {
  'claude-code': '#D97757', codex: '#10A37F', cursor: '#3B82F6', grok: '#6B6B70', kimi: '#2F6BFF', gemini: '#8E75B2', qwen: '#615CED',
  opencode: '#E8A33D', cline: '#5B8DEF', roo: '#C2410C', kilo: '#E5484D', copilot: '#6E40C9', aider: '#14B014', amp: '#F34E3F',
  windsurf: '#0FBF8F', trae: '#FF4D4F', crush: '#6B50FF', goose: '#1A1A1A', continue: '#3B3B3B', zed: '#084CCF', 'amazon-q': '#8C4FFF', antigravity: '#3279F9', deepseek: '#4D6BFE', 'github-actions': '#2088FF', dependabot: '#025E8C', renovate: '#1A1F6C', warp: '#01A4FF', 'posit-assistant': '#447099', devin: '#1F2937', jules: '#7C5CFF',
};

for (const [id, brand] of Object.entries(AGENT_BRANDS)) { LOGO_OF[id] = brand.logo; BRAND[id] = brand.color; }
LOGO_OF['trae-ide'] = LOGO_OF.trae; LOGO_OF['antigravity-ide'] = LOGO_OF.antigravity;
BRAND['trae-ide'] = BRAND.trae; BRAND['antigravity-ide'] = BRAND.antigravity;
for (const agent of catalogue.agents) {
  if (LOGO_OF[agent.harness]) LOGO_OF[agent.id] ??= LOGO_OF[agent.harness];
  if (BRAND[agent.harness]) BRAND[agent.id] ??= BRAND[agent.harness];
}
