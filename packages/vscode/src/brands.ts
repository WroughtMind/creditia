export const HARNESS_COLORS: Record<string, string> = {
  'claude-code': '#D97757',
  codex: '#10A37F',
  cursor: '#3B82F6',
  grok: '#6B6B70',
  kimi: '#2F6BFF',
  gemini: '#8E75B2',
  qwen: '#615CED',
  opencode: '#E8A33D',
  cline: '#5B8DEF',
  roo: '#C2410C',
  kilo: '#E5484D',
  copilot: '#6E40C9',
  aider: '#14B014',
  amp: '#F34E3F',
  windsurf: '#0FBF8F',
  trae: '#FF4D4F',
  'trae-ide': '#FF4D4F',
  crush: '#6B50FF',
  goose: '#64748B',
  continue: '#94A3B8',
  zed: '#084CCF',
  'amazon-q': '#8C4FFF',
  antigravity: '#3279F9',
  'antigravity-ide': '#3279F9',
  deepseek: '#4D6BFE',
  'github-actions': '#2088FF',
  devin: '#475569',
  jules: '#7C5CFF',
};

export const HARNESS_NAMES: Record<string, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor',
  grok: 'Grok Build',
  kimi: 'Kimi Code CLI',
  gemini: 'Gemini CLI',
  qwen: 'Qwen Code',
  opencode: 'OpenCode',
  cline: 'Cline',
  roo: 'Roo Code',
  kilo: 'Kilo Code',
  copilot: 'GitHub Copilot',
  aider: 'Aider',
  devin: 'Devin',
  jules: 'Jules',
  amp: 'Amp',
  windsurf: 'Windsurf Cascade',
  trae: 'TRAE CLI',
  'trae-ide': 'TRAE',
  crush: 'Crush',
  goose: 'Goose',
  continue: 'Continue',
  zed: 'Zed',
  'amazon-q': 'Amazon Q',
  antigravity: 'Antigravity CLI',
  'antigravity-ide': 'Antigravity',
  deepseek: 'DeepSeek',
  'github-actions': 'GitHub Actions',
  dependabot: 'Dependabot',
  renovate: 'Renovate',
};

const FALLBACK_PALETTE = [
  '#E06C75',
  '#E5C07B',
  '#98C379',
  '#56B6C2',
  '#61AFEF',
  '#C678DD',
  '#D19A66',
  '#2BBAC5',
];

export function harnessDisplayName(harness: string): string {
  return HARNESS_NAMES[harness] ?? harness;
}

export function harnessColor(harness: string, overrides?: Record<string, string>): string {
  const custom = overrides?.[harness];
  if (custom && /^#[0-9a-fA-F]{3,8}$/.test(custom.trim())) {
    return custom.trim();
  }
  if (HARNESS_COLORS[harness]) {
    return HARNESS_COLORS[harness];
  }
  let hash = 0;
  for (let i = 0; i < harness.length; i++) {
    hash = ((hash << 5) - hash + harness.charCodeAt(i)) | 0;
  }
  return FALLBACK_PALETTE[Math.abs(hash) % FALLBACK_PALETTE.length];
}
