// 声明式 Node CLI 命令模式与解析器（基于 Node 内置 node:util parseArgs 严格模式）。
import { parseArgs, type ParseArgsConfig } from 'node:util';

export type Lang = 'zh' | 'en';
export type Group = 'auto' | 'tool' | 'model';
export type ByView = 'tool' | 'contributor';

type OptionSpec = NonNullable<ParseArgsConfig['options']>[string];
type OptionsMap = Record<string, OptionSpec>;

export interface CommandSchema {
  options: OptionsMap;
  maxPositionals: number;
  usageZh: string;
  usageEn: string;
}

const GLOBAL_OPTIONS: OptionsMap = {
  lang: { type: 'string' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
};

const ARCHIVE_OPTIONS: OptionsMap = {
  ...GLOBAL_OPTIONS,
  repo: { type: 'string' },
  credits: { type: 'string' },
  refresh: { type: 'boolean' },
  'all-projects': { type: 'boolean' },
  'no-names': { type: 'boolean' },
  group: { type: 'string' },
};

export const NODE_COMMANDS: Record<string, CommandSchema> = {
  ci: {
    options: {
      ...GLOBAL_OPTIONS,
      repo: { type: 'string' },
      credits: { type: 'string' },
      base: { type: 'string' },
      head: { type: 'string' },
      out: { type: 'string' },
      group: { type: 'string' },
      'artifact-dir': { type: 'string' },
    },
    maxPositionals: 2,
    usageZh: '用法：creditia ci github install|uninstall|status|run | gitlab install|uninstall|status|run | local [--base R] [--head R] [--out F] [--artifact-dir DIR] [--credits FILE] [--repo P] [--group auto|tool|model] [--lang zh|en] [--json]',
    usageEn: 'Usage: creditia ci github install|uninstall|status|run | gitlab install|uninstall|status|run | local [--base R] [--head R] [--out F] [--artifact-dir DIR] [--credits FILE] [--repo P] [--group auto|tool|model] [--lang zh|en] [--json]',
  },
  vibe: {
    options: { ...ARCHIVE_OPTIONS, out: { type: 'string' } },
    maxPositionals: 0,
    usageZh: '用法：creditia vibe [--credits FILE] [--out HTML|PNG|SVG|目录] [--repo P] [--refresh] [--all-projects] [--no-names] [--group auto|tool|model] [--lang zh|en] [--json]',
    usageEn: 'Usage: creditia vibe [--credits FILE] [--out HTML|PNG|SVG|DIR] [--repo P] [--refresh] [--all-projects] [--no-names] [--group auto|tool|model] [--lang zh|en] [--json]',
  },
  doc: {
    options: { ...ARCHIVE_OPTIONS, out: { type: 'string' }, by: { type: 'string' } },
    maxPositionals: 0,
    usageZh: '用法：creditia doc [--out CREDITS.md] [--credits FILE] [--repo P] [--refresh] [--all-projects] [--no-names] [--group auto|tool|model] [--by tool|contributor] [--lang zh|en] [--json]',
    usageEn: 'Usage: creditia doc [--out CREDITS.md] [--credits FILE] [--repo P] [--refresh] [--all-projects] [--no-names] [--group auto|tool|model] [--by tool|contributor] [--lang zh|en] [--json]',
  },
  'release-notes': {
    options: { ...ARCHIVE_OPTIONS, into: { type: 'string' }, out: { type: 'string' } },
    maxPositionals: 1,
    usageZh: '用法：creditia release-notes [tag|unreleased] [--into 说明.md] [--out FILE] [--credits FILE] [--repo P] [--refresh] [--all-projects] [--no-names] [--group auto|tool|model] [--lang zh|en] [--json]',
    usageEn: 'Usage: creditia release-notes [tag|unreleased] [--into notes.md] [--out FILE] [--credits FILE] [--repo P] [--refresh] [--all-projects] [--no-names] [--group auto|tool|model] [--lang zh|en] [--json]',
  },
  'pr-comment': {
    options: { ...ARCHIVE_OPTIONS, commits: { type: 'string' }, out: { type: 'string' } },
    maxPositionals: 1,
    usageZh: '用法：creditia pr-comment [<N> | --commits a,b,c] [--out FILE] [--credits FILE] [--repo P] [--refresh] [--all-projects] [--no-names] [--group auto|tool|model] [--lang zh|en] [--json]',
    usageEn: 'Usage: creditia pr-comment [<N> | --commits a,b,c] [--out FILE] [--credits FILE] [--repo P] [--refresh] [--all-projects] [--no-names] [--group auto|tool|model] [--lang zh|en] [--json]',
  },
  summary: {
    options: {
      ...GLOBAL_OPTIONS,
      out: { type: 'string' },
      'no-names': { type: 'boolean' },
      group: { type: 'string' },
      by: { type: 'string' },
      'no-color': { type: 'boolean' },
      compact: { type: 'boolean' },
    },
    maxPositionals: 0,
    usageZh: '用法：creditia summary [--out all.json] [--no-names] [--group auto|tool|model] [--by tool|contributor] [--compact] [--no-color] [--lang zh|en] [--json]',
    usageEn: 'Usage: creditia summary [--out all.json] [--no-names] [--group auto|tool|model] [--by tool|contributor] [--compact] [--no-color] [--lang zh|en] [--json]',
  },
  'badge-json': {
    options: {
      ...GLOBAL_OPTIONS,
      repo: { type: 'string' },
      credits: { type: 'string' },
      out: { type: 'string' },
      'no-names': { type: 'boolean' },
      group: { type: 'string' },
    },
    maxPositionals: 0,
    usageZh: '用法：creditia badge-json [--out badge.json] [--credits FILE] [--repo P] [--no-names] [--group auto|tool|model] [--lang zh|en] [--json]',
    usageEn: 'Usage: creditia badge-json [--out badge.json] [--credits FILE] [--repo P] [--no-names] [--group auto|tool|model] [--lang zh|en] [--json]',
  },
  pack: {
    options: { ...ARCHIVE_OPTIONS, style: { type: 'string' }, out: { type: 'string' } },
    maxPositionals: 0,
    usageZh: '用法：creditia pack [--credits FILE] [--style S] [--out 目录或卡包.html] [--repo P] [--refresh] [--all-projects] [--no-names] [--group auto|tool|model] [--lang zh|en] [--json]',
    usageEn: 'Usage: creditia pack [--credits FILE] [--style S] [--out DIR|pack.html] [--repo P] [--refresh] [--all-projects] [--no-names] [--group auto|tool|model] [--lang zh|en] [--json]',
  },
  export: {
    options: {
      ...ARCHIVE_OPTIONS,
      list: { type: 'boolean' },
      piece: { type: 'string' },
      form: { type: 'string' },
      style: { type: 'string' },
      theme: { type: 'string' },
      variant: { type: 'string' },
      format: { type: 'string' },
      size: { type: 'string' },
      'font-mode': { type: 'string' },
      transparent: { type: 'boolean' },
      'reduced-motion': { type: 'boolean' },
      frames: { type: 'string' },
      scale: { type: 'string' },
      width: { type: 'string' },
      out: { type: 'string' },
      by: { type: 'string' },
    },
    maxPositionals: 0,
    usageZh: '用法：creditia export (--list | --piece P [--style S] [--variant V] [--format png|svg|pdf|html|md|json] [--size og|square|portrait|story|a4|WxH] [--out FILE] [--transparent] [--font-mode outline|embed] [--reduced-motion]) [--credits FILE] [--repo P] [--group auto|tool|model] [--by tool|contributor] [--lang zh|en] [--json]',
    usageEn: 'Usage: creditia export (--list | --piece P [--style S] [--variant V] [--format png|svg|pdf|html|md|json] [--size og|square|portrait|story|a4|WxH] [--out FILE] [--transparent] [--font-mode outline|embed] [--reduced-motion]) [--credits FILE] [--repo P] [--group auto|tool|model] [--by tool|contributor] [--lang zh|en] [--json]',
  },
  board: {
    options: { ...ARCHIVE_OPTIONS, style: { type: 'string' }, pieces: { type: 'string' }, out: { type: 'string' } },
    maxPositionals: 0,
    usageZh: '用法：creditia board [--style S] [--pieces a,b] [--out credits.html] [--credits FILE] [--repo P] [--refresh] [--all-projects] [--no-names] [--group auto|tool|model] [--lang zh|en] [--json]',
    usageEn: 'Usage: creditia board [--style S] [--pieces a,b] [--out credits.html] [--credits FILE] [--repo P] [--refresh] [--all-projects] [--no-names] [--group auto|tool|model] [--lang zh|en] [--json]',
  },
  publish: {
    options: {
      ...ARCHIVE_OPTIONS,
      out: { type: 'string' },
      hide: { type: 'string' },
      check: { type: 'boolean' },
      yes: { type: 'boolean' },
    },
    maxPositionals: 0,
    usageZh: '用法：creditia publish [--out credits.json] [--check] [--hide titles,paths,people,hours,repos] [--yes] [--credits FILE] [--repo P] [--refresh] [--all-projects] [--lang zh|en] [--json]',
    usageEn: 'Usage: creditia publish [--out credits.json] [--check] [--hide titles,paths,people,hours,repos] [--yes] [--credits FILE] [--repo P] [--refresh] [--all-projects] [--lang zh|en] [--json]',
  },
  site: {
    options: {
      ...ARCHIVE_OPTIONS,
      hide: { type: 'string' },
      out: { type: 'string' },
      style: { type: 'string' },
    },
    maxPositionals: 0,
    usageZh: '用法：creditia site [--out 目录] [--style S] [--hide titles,paths,people,hours,repos] [--credits FILE] [--repo P] [--refresh] [--all-projects] [--no-names] [--group auto|tool|model] [--lang zh|en] [--json]',
    usageEn: 'Usage: creditia site [--out DIR] [--style S] [--hide titles,paths,people,hours,repos] [--credits FILE] [--repo P] [--refresh] [--all-projects] [--no-names] [--group auto|tool|model] [--lang zh|en] [--json]',
  },
  fetch: {
    options: { ...ARCHIVE_OPTIONS, by: { type: 'string' }, 'no-color': { type: 'boolean' }, compact: { type: 'boolean' } },
    maxPositionals: 0,
    usageZh: '用法：creditia fetch [--credits FILE] [--repo P] [--refresh] [--all-projects] [--no-names] [--group auto|tool|model] [--by tool|contributor] [--compact] [--no-color] [--lang zh|en] [--json]',
    usageEn: 'Usage: creditia fetch [--credits FILE] [--repo P] [--refresh] [--all-projects] [--no-names] [--group auto|tool|model] [--by tool|contributor] [--compact] [--no-color] [--lang zh|en] [--json]',
  },
};

export const PASS_COMMANDS: Record<string, [string, string]> = {
  discover: ['用法：creditia discover [--all] [--lang zh|en] [--json]', 'Usage: creditia discover [--all] [--lang zh|en] [--json]'],
  init: ['用法：creditia init [--repo P] [--force] [--lang zh|en] [--json]', 'Usage: creditia init [--repo P] [--force] [--lang zh|en] [--json]'],
  analyze: ['用法：creditia analyze [--repo P] [--fresh] [--github] [--level strict|standard|loose] [--out F] [--config F] [--lang zh|en] [--json]', 'Usage: creditia analyze [--repo P] [--fresh] [--github] [--level strict|standard|loose] [--out F] [--config F] [--lang zh|en] [--json]'],
  update: ['用法：creditia update [--repo P] [--fresh] [--github] [--level strict|standard|loose] [--out F] [--config F] [--lang zh|en] [--json]', 'Usage: creditia update [--repo P] [--fresh] [--github] [--level strict|standard|loose] [--out F] [--config F] [--lang zh|en] [--json]'],
  collect: ['用法：creditia collect [--repo P | --all] [--config F] [--lang zh|en] [--json]', 'Usage: creditia collect [--repo P | --all] [--config F] [--lang zh|en] [--json]'],
  doctor: ['用法：creditia doctor [--lang zh|en] [--json]', 'Usage: creditia doctor [--lang zh|en] [--json]'],
  agents: ['用法：creditia agents [--agent ID] [--tier tier1|tier2] [--lang zh|en] [--json]', 'Usage: creditia agents [--agent ID] [--tier tier1|tier2] [--lang zh|en] [--json]'],
  run: ['用法：creditia run (--agent ID | --harness H) [--model M] [--lang zh|en] -- <命令> [参数]', 'Usage: creditia run (--agent ID | --harness H) [--model M] [--lang zh|en] -- <command> [args]'],
  capture: ['用法：creditia capture (--harness H | --agent ID) [--out F] [--lang zh|en] -- <ACP agent 命令> [参数]', 'Usage: creditia capture (--harness H | --agent ID) [--out F] [--lang zh|en] -- <ACP agent command> [args]'],
  blame: ['用法：creditia blame <路径>[:<行号>] [--repo P] [--config F] [--level strict|standard|loose] [--no-color] [--lang zh|en] [--json]', 'Usage: creditia blame <path>[:<line>] [--repo P] [--config F] [--level strict|standard|loose] [--no-color] [--lang zh|en] [--json]'],
  status: ['用法：creditia status [--repo P] [--staged] [--level strict|standard|loose] [--config F] [--lang zh|en] [--json]', 'Usage: creditia status [--repo P] [--staged] [--level strict|standard|loose] [--config F] [--lang zh|en] [--json]'],
  diff: ['用法：creditia diff [<rev|range>] [--staged] [--repo P] [--level strict|standard|loose] [--config F] [--lang zh|en] [--json]', 'Usage: creditia diff [<rev|range>] [--staged] [--repo P] [--level strict|standard|loose] [--config F] [--lang zh|en] [--json]'],
  projects: ['用法：creditia projects [--lang zh|en] [--json]', 'Usage: creditia projects [--lang zh|en] [--json]'],
  stamp: ['用法：creditia stamp (--harness H | --agent ID) [--model M] [--share S] [--repo P] [--lang zh|en] [--json]', 'Usage: creditia stamp (--harness H | --agent ID) [--model M] [--share S] [--repo P] [--lang zh|en] [--json]'],
  hook: ['用法：creditia hook install|uninstall|status [--repo P] [--lang zh|en] [--json]', 'Usage: creditia hook install|uninstall|status [--repo P] [--lang zh|en] [--json]'],
  'hook-trailers': ['用法：creditia hook-trailers <msgfile> [--repo P] [--lang zh|en] [--json]', 'Usage: creditia hook-trailers <msgfile> [--repo P] [--lang zh|en] [--json]'],
  release: ['用法：creditia release install|uninstall|status [--repo P] [--lang zh|en] [--json]', 'Usage: creditia release install|uninstall|status [--repo P] [--lang zh|en] [--json]'],
  integrations: ['用法：creditia integrations [--repo P] [--lang zh|en] [--json]', 'Usage: creditia integrations [--repo P] [--lang zh|en] [--json]'],
  paths: ['用法：creditia paths [--repo P] [--config F] [--lang zh|en] [--json]', 'Usage: creditia paths [--repo P] [--config F] [--lang zh|en] [--json]'],
  link: ['用法：creditia link <路径> [--repo P] [--config F] [--lang zh|en] [--json]', 'Usage: creditia link <path> [--repo P] [--config F] [--lang zh|en] [--json]'],
  unlink: ['用法：creditia unlink <路径> [--repo P] [--config F] [--lang zh|en] [--json]', 'Usage: creditia unlink <path> [--repo P] [--config F] [--lang zh|en] [--json]'],
  whoami: ['用法：creditia whoami [--lang zh|en] [--json]', 'Usage: creditia whoami [--lang zh|en] [--json]'],
  evidence: ['用法：creditia evidence export [--out F] | import <文件> [--repo P] [--config F] [--lang zh|en] [--json]', 'Usage: creditia evidence export [--out F] | import <file> [--repo P] [--config F] [--lang zh|en] [--json]'],
  schedule: ['用法：creditia schedule [install|uninstall|status] [--lang zh|en] [--json]', 'Usage: creditia schedule [install|uninstall|status] [--lang zh|en] [--json]'],
};

export const PASS = new Set(Object.keys(PASS_COMMANDS));

export type ParsedCli =
  | { kind: 'help'; cmd?: string; lang: Lang; json: boolean }
  | { kind: 'version'; lang: Lang; json: boolean }
  | { kind: 'pass'; cmd: string; forwardArgv: string[]; lang: Lang; json: boolean }
  | {
    kind: 'node';
    cmd: string;
    flags: Record<string, string>;
    on: Set<string>;
    pos: string[];
    lang: Lang;
    json: boolean;
    group: Group;
    by: ByView;
  }
  | { kind: 'error'; message: string; lang: Lang; json: boolean };

export function envLang(env: NodeJS.ProcessEnv = process.env): Lang {
  return (env.CREDITIA_LANG ?? 'zh').trim().toLowerCase().startsWith('en') ? 'en' : 'zh';
}

export function validateLang(raw: string, fallbackLang: Lang): Lang {
  const norm = raw.trim().toLowerCase();
  if (norm === 'zh' || norm === 'en') return norm;
  throw new Error(fallbackLang === 'en'
    ? `invalid --lang value: ${raw}; valid values: zh, en`
    : `无效的 --lang 值：${raw}；可用值：zh, en`);
}

export function validateGroup(raw: string | undefined, lang: Lang): Group {
  if (raw === undefined) return 'auto';
  const norm = raw.trim().toLowerCase();
  if (norm === 'auto' || norm === 'tool' || norm === 'model') return norm;
  throw new Error(lang === 'en'
    ? `invalid --group value: ${raw}; valid values: auto, tool, model`
    : `无效的 --group 值：${raw}；可用值：auto, tool, model`);
}

export function validateBy(raw: string | undefined, lang: Lang): ByView {
  if (raw === undefined) return 'tool';
  const norm = raw.trim().toLowerCase();
  if (norm === 'tool' || norm === 'contributor') return norm;
  throw new Error(lang === 'en'
    ? `invalid --by value: ${raw}; valid values: tool, contributor`
    : `无效的 --by 值：${raw}；可用值：tool, contributor`);
}

/** 扫描 `--` 之前的原始参数，提前检测 `--json` 与合法的 `--lang`，确保报错时也能使用正确语言和 JSON 格式 */
function sniffGlobals(argv: string[], fallback: Lang): { lang: Lang; json: boolean } {
  let lang = fallback;
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') break;
    if (a === '--json') json = true;
    else if (a === '--lang' && i + 1 < argv.length) {
      const v = argv[++i].trim().toLowerCase();
      if (v === 'zh' || v === 'en') lang = v;
    } else if (a.startsWith('--lang=')) {
      const v = a.slice(7).trim().toLowerCase();
      if (v === 'zh' || v === 'en') lang = v;
    }
  }
  return { lang, json };
}

export function commandUsage(cmd: string, lang: Lang): string | null {
  const node = NODE_COMMANDS[cmd];
  if (node) return lang === 'en' ? node.usageEn : node.usageZh;
  const pass = PASS_COMMANDS[cmd];
  if (pass) return lang === 'en' ? pass[1] : pass[0];
  return null;
}

/** 从 creditia-core 的 stdout 中解析结构化 JSON error 字段 */
export function parseCoreError(out: string, fallback: string): string {
  const trimmed = out.trim();
  if (!trimmed) return fallback;
  const tryParse = (s: string): string | null => {
    try {
      const v = JSON.parse(s);
      if (v && typeof v === 'object' && typeof v.error === 'string' && v.error.trim()) {
        return v.error.trim();
      }
    } catch { /* ignore */ }
    return null;
  };
  const direct = tryParse(trimmed);
  if (direct) return direct;
  const lines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const msg = tryParse(lines[i]);
    if (msg) return msg;
  }
  return fallback;
}

export function parseCliArgs(argv: string[], env: NodeJS.ProcessEnv = process.env): ParsedCli {
  const baseLang = envLang(env);
  const sniffed = sniffGlobals(argv, baseLang);
  let preLang: Lang | undefined;
  let preJson = false;
  let wantHelp = false;
  let wantVersion = false;
  let idx = 0;

  // 解析子命令之前的全局参数（--lang / --json / -h / --help / --version）
  while (idx < argv.length) {
    const x = argv[idx];
    if (x === '--') { idx++; break; }
    if (x === '-h' || x === '--help') { wantHelp = true; idx++; continue; }
    if (x === '--version') { wantVersion = true; idx++; continue; }
    if (x === '--json') { preJson = true; idx++; continue; }
    if (x === '--lang') {
      if (idx + 1 >= argv.length || argv[idx + 1].startsWith('-')) {
        return {
          kind: 'error',
          message: sniffed.lang === 'en' ? "option '--lang' requires a value (zh or en)" : '选项 --lang 需要一个值（zh 或 en）',
          lang: sniffed.lang,
          json: sniffed.json,
        };
      }
      try { preLang = validateLang(argv[idx + 1], sniffed.lang); }
      catch (e: any) { return { kind: 'error', message: e.message, lang: sniffed.lang, json: sniffed.json }; }
      idx += 2;
      continue;
    }
    if (x.startsWith('--lang=')) {
      try { preLang = validateLang(x.slice(7), sniffed.lang); }
      catch (e: any) { return { kind: 'error', message: e.message, lang: sniffed.lang, json: sniffed.json }; }
      idx++;
      continue;
    }
    if (x.startsWith('-')) {
      return {
        kind: 'error',
        message: sniffed.lang === 'en' ? `unknown option: ${x}` : `未知选项：${x}`,
        lang: preLang ?? sniffed.lang,
        json: preJson || sniffed.json,
      };
    }
    break;
  }

  const cmd = argv[idx] ?? '';
  const rest = argv.slice(idx + 1);
  const lang = preLang ?? sniffed.lang;
  const json = preJson || sniffed.json;

  if (wantVersion && !cmd) return { kind: 'version', lang, json };
  if (wantHelp) return { kind: 'help', cmd: cmd && (NODE_COMMANDS[cmd] || PASS.has(cmd)) ? cmd : undefined, lang, json };
  if (!cmd) return { kind: 'help', lang, json };
  if (cmd === 'help') {
    const target = rest[0];
    return { kind: 'help', cmd: target && (NODE_COMMANDS[target] || PASS.has(target)) ? target : undefined, lang, json };
  }
  if (cmd === 'version') return { kind: 'version', lang, json };

  // 透传给 Rust 核心的子命令：拦截 -- 之前的 -h/--help，校验 --lang，规范化前置全局参数，完整保留 -- 之后的原始参数
  if (PASS.has(cmd)) {
    const sep = rest.indexOf('--');
    const before = sep === -1 ? rest : rest.slice(0, sep);
    const after = sep === -1 ? [] : rest.slice(sep); // 包含 '--' 及其后全部原始参数

    let effectiveLang: Lang = preLang ?? baseLang;
    let hasLangInBefore = false;
    let hasJsonInBefore = false;

    for (let i = 0; i < before.length; i++) {
      const a = before[i];
      if (a === '-h' || a === '--help') {
        return { kind: 'help', cmd, lang, json };
      }
      if (a === '--json') { hasJsonInBefore = true; continue; }
      if (a === '--lang') {
        hasLangInBefore = true;
        if (i + 1 >= before.length || before[i + 1].startsWith('-')) {
          return {
            kind: 'error',
            message: lang === 'en' ? "option '--lang' requires a value (zh or en)" : '选项 --lang 需要一个值（zh 或 en）',
            lang,
            json,
          };
        }
        try { effectiveLang = validateLang(before[++i], lang); }
        catch (e: any) { return { kind: 'error', message: e.message, lang, json }; }
      } else if (a.startsWith('--lang=')) {
        hasLangInBefore = true;
        try { effectiveLang = validateLang(a.slice(7), lang); }
        catch (e: any) { return { kind: 'error', message: e.message, lang, json }; }
      }
    }

    const forwardBefore: string[] = [];
    if (preLang && !hasLangInBefore) forwardBefore.push('--lang', preLang);
    if (preJson && !hasJsonInBefore) forwardBefore.push('--json');
    forwardBefore.push(...before);

    return {
      kind: 'pass',
      cmd,
      forwardArgv: [cmd, ...forwardBefore, ...after],
      lang: effectiveLang,
      json: preJson || hasJsonInBefore,
    };
  }

  // Node 子命令：使用 node:util parseArgs 严格模式校验
  const schema = NODE_COMMANDS[cmd];
  if (!schema) {
    return {
      kind: 'error',
      message: lang === 'en' ? `unknown command: ${cmd}` : `未知命令：${cmd}`,
      lang,
      json,
    };
  }

  // 在 strict parseArgs 之前先拦截 `--` 之前的 -h / --help，确保即使搭配其他选项也能安全打印帮助
  const sep = rest.indexOf('--');
  const beforeSep = sep === -1 ? rest : rest.slice(0, sep);
  if (beforeSep.includes('-h') || beforeSep.includes('--help')) {
    return { kind: 'help', cmd, lang, json };
  }

  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: rest,
      options: schema.options,
      strict: true,
      allowPositionals: schema.maxPositionals > 0,
    });
  } catch (e: any) {
    const code = e?.code as string | undefined;
    const rawMsg = String(e?.message ?? e);
    let message = rawMsg;
    if (code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION') {
      const m = /Unknown option '([^']+)'/.exec(rawMsg);
      const opt = m ? m[1] : rawMsg;
      message = lang === 'en' ? `unknown option for ${cmd}: ${opt}` : `命令 ${cmd} 不支持选项：${opt}`;
    } else if (code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE') {
      const m = /Option '([^']+)'/.exec(rawMsg);
      const opt = m ? m[1] : rawMsg;
      message = lang === 'en' ? `option ${opt} requires a value` : `选项 ${opt} 需要一个值`;
    } else if (code === 'ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL') {
      message = lang === 'en' ? `unexpected argument for ${cmd}: ${rawMsg}` : `命令 ${cmd} 不接受多余参数：${rawMsg}`;
    }
    return { kind: 'error', message, lang, json };
  }

  const values = parsed.values as Record<string, string | boolean | undefined>;
  const pos = parsed.positionals;

  if (values.help === true) {
    return { kind: 'help', cmd, lang, json };
  }

  let effectiveLang: Lang = preLang ?? baseLang;
  if (typeof values.lang === 'string') {
    try { effectiveLang = validateLang(values.lang, lang); }
    catch (e: any) { return { kind: 'error', message: e.message, lang, json }; }
  }

  const effectiveJson = preJson || values.json === true;

  if (pos.length > schema.maxPositionals) {
    return {
      kind: 'error',
      message: effectiveLang === 'en'
        ? `too many arguments for ${cmd}: ${pos.slice(schema.maxPositionals).join(' ')}`
        : `命令 ${cmd} 参数过多：${pos.slice(schema.maxPositionals).join(' ')}`,
      lang: effectiveLang,
      json: effectiveJson,
    };
  }

  let group: Group;
  let by: ByView;
  try {
    group = validateGroup(typeof values.group === 'string' ? values.group : undefined, effectiveLang);
    by = validateBy(typeof values.by === 'string' ? values.by : undefined, effectiveLang);
  } catch (e: any) {
    return { kind: 'error', message: e.message, lang: effectiveLang, json: effectiveJson };
  }

  const flags: Record<string, string> = {};
  const on = new Set<string>();
  if (effectiveJson) on.add('json');
  for (const [k, v] of Object.entries(values)) {
    if (typeof v === 'string') flags[k] = v;
    else if (v === true) on.add(k);
  }

  return {
    kind: 'node',
    cmd,
    flags,
    on,
    pos,
    lang: effectiveLang,
    json: effectiveJson,
    group,
    by,
  };
}
