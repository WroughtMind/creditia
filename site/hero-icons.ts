import { AGENT_BRANDS } from '../packages/render/src/agent-brands.ts';
import { LOGOS } from '../packages/render/src/logos.ts';
import { LOGO_OF } from '../packages/render/src/style.ts';
import { TOOL_NAMES } from '../packages/render/src/data.ts';

const HERO_BASE = [
  'claude-code',
  'codex',
  'cursor',
  'gemini',
  'qwen',
  'copilot',
  'windsurf',
  'trae',
  'antigravity',
  'opencode',
  'cline',
  'roo',
  'kilo',
  'kimi',
  'grok',
  'amp',
  'zed',
  'amazon-q',
  'continue',
  'goose',
  'crush',
  'aider',
  'devin',
  'jules',
];

/** Aliases share one mark. Logo presence does not assert complete history coverage. */
export function heroIcons() {
  const ids = [...HERO_BASE, ...Object.keys(AGENT_BRANDS).map((id) => (id === 'auggie' ? 'augment' : id))];
  return ids.map((id) => {
    const mark = LOGOS[LOGO_OF[id] ?? ''];
    if (!mark) throw new Error(`Missing Hero mark: ${id}`);
    const svg =
      'svg' in mark
        ? `<svg viewBox="${mark.vb}" aria-hidden="true" fill="currentColor">${mark.svg}</svg>`
        : `<svg viewBox="${mark.vb}" aria-hidden="true"><path d="${mark.d}"${mark.rule ? ` fill-rule="${mark.rule}"` : ''}/></svg>`;
    return { id, name: TOOL_NAMES[id] ?? id, svg };
  });
}
