// creditia CLI：分析交给 Rust 核心（透传），这里负责档案、导出、终端名片。
// 所有命令非交互、支持 --json，方便 agent 代人调用。
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { buildModel, type Model } from '../../render/src/classic/data.ts';
import { buildModel as buildTextModel } from '../../render/src/data.ts';
import { creditsBlock, mergeCreditsMd, releaseNotes, prComment, commitsComment, mergeMarked, fetchSegs, summaryProjectsSegs, stampedComment, shieldsBadge, badgeShares, stampedBadgeShares, type View } from '../../render/src/text.ts';
import { stampedOf } from './stamps.ts';
import { installGithubCi, uninstallGithubCi, statusGithubCi, runGithubCi, installGitlabCi, uninstallGitlabCi, statusGitlabCi, runGitlabCi, runLocalCi, type CiResult } from './ci.ts';
import { BRAND } from '../../render/src/agent-brands.ts';
import { check, redact, maskRepoCredentials, CATS, CAT_NAMES, RISK_NAMES, type Cat } from './privacy.ts';
import { CoreDownloadError, downloadVerifiedCore, resolveReleaseBaseUrl, verifiedCachedCore } from './core.ts';
import { mergeCredits, filterCreditsByDateRange, type DateRangeFilter } from '../../render/src/merge.ts';
import type { Look } from './graphics.ts';

const HERE = import.meta.dirname;
const ROOT = path.resolve(HERE, '../../..');

// ───────────────────────── 参数 ─────────────────────────
const SWITCHES = new Set(['json', 'fresh', 'force', 'github', 'all', 'yes', 'list', 'no-color', 'compact', 'refresh', 'check', 'all-projects', 'no-names', 'transparent', 'reduced-motion', 'staged']);
const argv = process.argv.slice(2);
const cmd = argv[0] ?? '';
const pos: string[] = [];
const flags: Record<string, string> = {};
const on = new Set<string>();
for (let i = 1; i < argv.length; i++) {
  const x = argv[i];
  if (x === '--') { pos.push(...argv.slice(i + 1)); break; }
  if (x.startsWith('--')) {
    const k = x.slice(2);
    const eq = k.indexOf('=');
    if (eq > 0) flags[k.slice(0, eq)] = k.slice(eq + 1);
    else if (SWITCHES.has(k) || i + 1 >= argv.length || argv[i + 1].startsWith('--')) on.add(k);
    else flags[k] = argv[++i];
  } else pos.push(x);
}
const json = on.has('json');
/** 文案语言：--lang，其次环境变量 CREDITIA_LANG，默认中文。也传给核心 */
const LANG = (): 'zh' | 'en' => ((flags.lang ?? process.env.CREDITIA_LANG ?? 'zh').toLowerCase().startsWith('en') ? 'en' : 'zh');
const L = (zh: string, en: string) => (LANG() === 'en' ? en : zh);
/** 分组方式：--group tool|model，默认按工具（模型列在工具下面）；auto 和 tool 一样 */
const GROUP = (): 'auto' | 'tool' | 'model' => { const g = (flags.group ?? 'auto').toLowerCase(); return g === 'tool' || g === 'model' ? g : 'auto'; };
/** 按工具（默认）还是按贡献者看：--by tool|contributor。按贡献者要档案里有提交者明细，旧档案提示重新分析，不拿别的数据凑 */
const VIEW = (m: { authors: unknown[] }): View => {
  if (!(flags.by ?? 'tool').toLowerCase().startsWith('contrib')) return 'tool';
  if (!m.authors.length) die(L('档案里没有按贡献者的明细：重新分析一次（creditia analyze）再看', 'the credits have no per-contributor details: run creditia analyze again'));
  return 'contributor';
};

const USAGE_ZH = `用法：creditia <命令> [选项]

分析（Rust 核心，全程本地，不调用任何大模型）
  discover                          列出本机有 agent 活动的项目
  init      [--repo P]              在仓库写 .creditia/config.json
  analyze   [--repo P] [--github] [--level strict|standard|loose]
            [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--last 7d] [<rev1>..<rev2>]
  update    [--repo P]              增量更新
  collect   [--repo P | --all]      只采集证据
  agents    [--agent ID] [--tier tier1|tier2]  agent 的入口与支持范围
  run       --agent ID -- <命令>    在指定 agent 身份下启动命令
  doctor                            检查各数据源
  capture   --agent ID -- <ACP agent 命令> [参数]   按需采集 ACP 成功编辑
  blame     <路径>[:<行号>]         这一行或整个文件是谁写的
  status    [--repo P] [--staged] [--level strict|standard|loose]  查看未提交（或已暂存）变更的 AI 归因与活跃 agent
  diff      [<rev|range>] [--staged] [--repo P] [--level strict|standard|loose]  带 AI 标注的统一差异视图
  paths | link <路径> | unlink <路径>   一个项目的多处路径
  whoami                            当前在哪个 agent 里运行
  stamp     --agent ID [--model M]  给下一次提交盖章
  hook      install|uninstall|status   提交盖章：提交时自动加 Creditia-* trailer（工具、模型、各工具行数）
  ci        github|gitlab install|uninstall|status|run | local [--base R]
                                       统一 CI 归因：安装/运行 GitHub Actions（含 Fork 安全评论）与 GitLab CI，或本地预览
  release   install|uninstall|status   跟着发版：写 .github/workflows/creditia.yml（ci github install 的兼容别名）
  schedule  install|uninstall|status   每小时把各项目的新记录收进作品库：工具会清理旧日志，收进来的证据不会跟着没
  integrations                      上面两项的现状（init / analyze 在终端里会问一次要不要装）
  projects                          本地已记录的项目

档案与导出
  doc            [--out CREDITS.md]                     生成或更新 CREDITS.md（只改标记区间）
  release-notes  <tag|unreleased> [--into 说明.md]      该版本的 credits 段落；--into 时放进已有说明，输出整篇
  pr-comment     <N> | --commits a,b,c                  该 PR（或这几个提交）的一句话归因
  badge-json     [--out badge.json]                     shields.io 动态徽章的数据（没有档案时读提交盖章）
  summary        [--out all.json] [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--last 7d]
                                                        跨项目汇总：本地已记录的全部项目并成一份；其他命令加 --all-projects 也一样
  export         --piece P [--style S] [--variant V] [--format png|svg|pdf|html|md|json]
                 [--size og|square|portrait|story|a4|WxH] [--lang zh|en] [--group tool|model] [--out FILE]
                 [--transparent] [--font-mode outline|embed] [--reduced-motion]
  export         --list                                 全部卡片、版式、风格、格式
  vibe           --credits FILE --out HTML|PNG|SVG|目录   八页项目回顾与三张分享海报
  pack           --credits FILE --out 目录或卡包.html   四张纪念卡与七枚透明贴纸，或离线拆包页面
  board          [--style S] [--out credits.html]       全部卡片放进一个可交互的 HTML 页面
  fetch          [--compact] [--no-color] [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--last 7d] [<rev1>..<rev2>]
                                                        终端名片（--compact 关闭圆角盒框）
  site           [--out 目录] [--style S]               一个小网站：首页展示全部卡片，每种风格一页（给 GitHub Pages）
  publish        [--out credits.json] [--check] [--hide titles,paths,people,hours,repos] [--yes]
                 把档案放到仓库根目录，准备公开。先做隐私检查：列出将公开的内容，在终端里逐类问；
                 --check 只检查不写；看起来像密钥、邮箱、本机路径的内容要 --yes 才写

任何展示命令都可以加 --credits FILE，直接用一份现成的档案（CI 里没有 agent 日志，用的就是仓库里公开的 credits.json）
任何展示命令都可以加 --group tool|model：按工具还是按模型分行（默认按工具，模型列在工具下面）
doc、fetch、summary、export --format md 可以加 --by contributor：按贡献者看（每位提交者的提交里各工具、未确认各多少）
作品和文字默认写其他贡献者的 git 名字；--no-names 这次不写（一直不写：配置 display.hideNames）

所有命令支持 --json 和 --lang zh|en（也可以设环境变量 CREDITIA_LANG）。`;

const USAGE_EN = `Usage: creditia <command> [options]

Analysis (Rust core, all local, never calls a model)
  discover                          list projects on this machine with agent activity
  init      [--repo P]              write .creditia/config.json in the repository
  analyze   [--repo P] [--github] [--level strict|standard|loose]
            [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--last 7d] [<rev1>..<rev2>]
  update    [--repo P]              incremental update
  collect   [--repo P | --all]      only collect evidence
  agents    [--agent ID] [--tier tier1|tier2]  agent entry points and support scope
  run       --agent ID -- <command> run with an explicit agent identity
  doctor                            check every data source
  capture   --agent ID -- <ACP agent command> [args]   opt-in capture of completed ACP edits
  blame     <path>[:<line>]         which tool and model wrote this line or file
  status    [--repo P] [--staged] [--level strict|standard|loose]  live AI attribution for uncommitted (or staged) changes and active agent
  diff      [<rev|range>] [--staged] [--repo P] [--level strict|standard|loose]  unified diff with inline AI annotations
  paths | link <path> | unlink <path>   one project in several places
  whoami                            which agent this is running in
  stamp     --agent ID [--model M]  stamp the next commit
  hook      install|uninstall|status   commit stamps: Creditia-* trailers on commits (tool, model, lines per tool)
  ci        github|gitlab install|uninstall|status|run | local [--base R]
                                       unified CI attribution: install/run GitHub Actions (fork-safe) & GitLab CI, or preview locally
  release   install|uninstall|status   release credits: write .github/workflows/creditia.yml (alias for ci github install)
  schedule  install|uninstall|status   every hour, collect new records from every project into the library: tools delete old logs, collected evidence stays
  integrations                      where those two stand (init / analyze ask once in a terminal)
  projects                          projects in the library

Credits and pieces
  doc            [--out CREDITS.md]                     write or update CREDITS.md (only between the markers)
  release-notes  <tag|unreleased> [--into notes.md]     the credits paragraph for a version; with --into, merged into existing notes
  pr-comment     <N> | --commits a,b,c                  a one-line attribution for a PR (or for these commits)
  badge-json     [--out badge.json]                     data for a shields.io dynamic badge (reads commit stamps when there are no credits)
  summary        [--out all.json] [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--last 7d]
                                                        cross-project summary: every project in the library in one; other commands take --all-projects too
  export         --piece P [--style S] [--variant V] [--format png|svg|pdf|html|md|json]
                 [--size og|square|portrait|story|a4|WxH] [--lang zh|en] [--group tool|model] [--out FILE]
                 [--transparent] [--font-mode outline|embed] [--reduced-motion]
  export         --list                                 every piece, layout, style and format
  vibe           --credits FILE --out HTML|PNG|SVG|DIR   project replay and three share posters
  pack           --credits FILE --out DIR|pack.html     four collectible cards and seven stickers, or an offline pack page
  board          [--style S] [--out credits.html]       every piece on one interactive HTML page
  fetch          [--compact] [--no-color] [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--last 7d] [<rev1>..<rev2>]
                                                        terminal card (--compact omits box borders)
  site           [--out DIR] [--style S]                a small site: all pieces on the home page, one page per style (for GitHub Pages)
  publish        [--out credits.json] [--check] [--hide titles,paths,people,hours,repos] [--yes]
                 put the credits file at the repository root for publishing. Runs a privacy check first: lists what
                 becomes public and asks per category in a terminal; --check only checks; anything that looks like a
                 secret, email or local path needs --yes

Every display command takes --credits FILE to use an existing credits file (CI has no agent logs; it uses the public credits.json in the repository)
Every display command takes --group tool|model: one row per tool or per model (default per tool, with its models listed under it)
doc, fetch, summary and export --format md take --by contributor: one row per committer (how much of their commits each tool wrote, and what is unattributed)
Pieces and text name other contributors by their git name; --no-names hides them this once (always: display.hideNames in the config)

Every command takes --json and --lang zh|en (or set CREDITIA_LANG).`;
const USAGE = () => L(USAGE_ZH, USAGE_EN);

// ───────────────────────── 核心二进制 ─────────────────────────
const VERSION: string = JSON.parse(readFileSync(path.join(HERE, '../package.json'), 'utf8')).version;
const TARGETS: Record<string, string> = {
  'darwin-arm64': 'aarch64-apple-darwin', 'darwin-x64': 'x86_64-apple-darwin', 'linux-x64': 'x86_64-unknown-linux-gnu',
  'linux-arm64': 'aarch64-unknown-linux-gnu', 'win32-x64': 'x86_64-pc-windows-msvc',
};
const exeName = process.platform === 'win32' ? 'creditia-core.exe' : 'creditia-core';
/** 下载后的核心放在这里，按版本分开 */
const cachedCore = () => path.join(process.env.CREDITIA_HOME ?? path.join(process.env.HOME ?? process.env.USERPROFILE ?? '.', '.creditia'), 'bin', VERSION, exeName);

function corePath(): string | null {
  if (process.env.CREDITIA_CORE) return process.env.CREDITIA_CORE;
  for (const p of [path.join(ROOT, 'target/release', exeName), path.join(ROOT, 'target/debug', exeName)]) if (existsSync(p)) return p;
  const target = TARGETS[`${process.platform}-${process.arch}`];
  const cached = cachedCore();
  if (existsSync(cached)) {
    if (target && verifiedCachedCore(cached, path.join(HERE, '../core-checksums.json'), VERSION, target)) return cached;
    // Never rediscover a rejected cached binary via PATH.
    return null;
  }
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', [exeName], { encoding: 'utf8' });
  return which.status === 0 ? which.stdout.split('\n')[0].trim() : null;
}
/** 第一次用分析功能时，从 GitHub Releases 下载对应平台的核心并校验固定 SHA-256（只下一次） */
async function ensureCore(): Promise<string> {
  if (!PASS.has(cmd) && !LOCAL.has(cmd)) die(L(`未知命令：${cmd}\n\n${USAGE()}`, `unknown command: ${cmd}\n\n${USAGE()}`));
  const found = corePath();
  if (found) return found;
  const target = TARGETS[`${process.platform}-${process.arch}`];
  if (!target) die(L(`这个平台（${process.platform}-${process.arch}）没有预编译的核心；请从源码 cargo build --release，再设置 CREDITIA_CORE`, `no prebuilt core for this platform (${process.platform}-${process.arch}); build it with cargo build --release and set CREDITIA_CORE`));
  const out = cachedCore();
  const manifestPath = path.join(HERE, '../core-checksums.json');
  let url = '';
  try {
    const baseUrl = resolveReleaseBaseUrl(VERSION, process.env);
    url = `${baseUrl}/creditia-core-${target}${process.platform === 'win32' ? '.exe' : ''}`;
    return await downloadVerifiedCore({
      version: VERSION,
      target,
      url,
      destPath: out,
      manifestPath,
      onDownloadStart: (u) => {
        if (!json) console.error(L(`第一次运行，下载分析核心：${u}`, `First run: downloading the analysis core: ${u}`));
      },
    });
  } catch (err: any) {
    if (err instanceof CoreDownloadError) {
      if (err.code === 'invalid-url') {
        die(L(
          `下载地址协议不安全（仅允许 https://，本地测试仅允许 http://localhost 或 http://127.0.0.1）：${err.details.url ?? url}`,
          `insecure download URL protocol (only https:// is allowed; http:// is permitted only for localhost or 127.0.0.1): ${err.details.url ?? url}`,
        ));
      }
      if (err.code === 'checksum-missing') {
        die(L(
          `当前版本（v${VERSION}）缺少目标平台 ${target} 的固定 SHA-256 校验和，已拒绝下载；请重新安装正式发布包，或从源码 cargo build --release 并设置 CREDITIA_CORE`,
          `missing pinned SHA-256 checksum for v${VERSION} (${target}), refusing to download; reinstall a release package, or build from source with cargo build --release and set CREDITIA_CORE`,
        ));
      }
      if (err.code === 'checksum-mismatch') {
        die(L(
          `分析核心 SHA-256 校验失败（${url}）：期望 ${err.details.expected}，实际 ${err.details.actual}；已中止安装。请稍后重试，或从源码 cargo build --release 并设置 CREDITIA_CORE`,
          `SHA-256 checksum mismatch for ${url}: expected ${err.details.expected}, got ${err.details.actual}; installation aborted. Retry later, or build from source with cargo build --release and set CREDITIA_CORE`,
        ));
      }
      if (err.code === 'download-failed') {
        const status = err.details.status ? `（${err.details.status}）` : '';
        const statusEn = err.details.status ? ` (${err.details.status})` : '';
        die(L(
          `下载失败${status}：${url}\n可以从源码 cargo build --release，再设置 CREDITIA_CORE`,
          `download failed${statusEn}: ${url}\nYou can build it with cargo build --release and set CREDITIA_CORE`,
        ));
      }
      die(L(
        `校验或安装分析核心失败：${err.message}\n可以从源码 cargo build --release，再设置 CREDITIA_CORE`,
        `failed to verify or install analysis core: ${err.message}\nYou can build it with cargo build --release and set CREDITIA_CORE`,
      ));
    }
    throw err;
  }
}
let coreBin: string | null = null;
function core(args: string[], inherit = true): { code: number; out: string } {
  const bin = coreBin ?? corePath();
  if (!bin) die(L('找不到分析核心 creditia-core', "can't find the analysis core creditia-core"));
  const r = spawnSync(bin, args, { stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'inherit'], encoding: 'utf8', env: { ...process.env, CREDITIA_LANG: LANG() } });
  if (r.error) die(L(`运行 creditia-core 失败：${(r.error as any).message}`, `creditia-core failed to run: ${(r.error as any).message}`));
  return { code: r.status ?? 1, out: r.stdout ?? '' };
}
const EXIT_NO_CREDITS = 2;
function die(msg: string, code = 1): never {
  if (json) console.log(JSON.stringify({ error: msg }));
  else console.error(L(`错误：${msg}`, `error: ${msg}`));
  process.exit(code);
}

// ───────────────────────── 仓库与档案 ─────────────────────────
function sh(cwd: string, args: string[]) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}
/** 仓库根：在 worktree 里运行也映射回主仓库 */
function repoOf(): string {
  const start = path.resolve(flags.repo ?? process.cwd());
  const top = sh(start, ['rev-parse', '--show-toplevel']);
  if (!top) {
    if (flags.credits) return start; // 只渲染一份现成的档案，不需要仓库
    die(L(`不是 git 仓库：${start}`, `not a git repository: ${start}`));
  }
  const common = sh(top, ['rev-parse', '--git-common-dir']);
  return common.endsWith('/.git') || common === '.git' ? path.dirname(path.resolve(top, common)) : top;
}
/** 档案从哪来：--credits 指定的文件 → 本机分析结果 .creditia/credits.json（必要时现场分析）→ 仓库根目录公开的 credits.json */
function loadCredits(repo: string, refresh = false): any {
  if (on.has('all-projects')) return allProjects();
  if (flags.credits) {
    const f = path.resolve(flags.credits);
    if (!existsSync(f)) die(L(`没有 ${f}`, `no such file: ${f}`));
    return JSON.parse(readFileSync(f, 'utf8'));
  }
  const pub = path.join(repo, 'credits.json');
  const p = path.join(repo, '.creditia/credits.json');
  if (!existsSync(p) && !refresh && existsSync(pub)) return JSON.parse(readFileSync(pub, 'utf8'));
  if (refresh || !existsSync(p)) {
    const r = core(['update', '--repo', repo, '--json'], false);
    if (r.code === 1) die(L('分析失败', 'analysis failed'));
  }
  if (!existsSync(p)) die(L(`没有 ${p}；先运行 creditia analyze`, `no ${p}; run creditia analyze first`));
  return JSON.parse(readFileSync(p, 'utf8'));
}
// ───────────────────────── 范围过滤参数 ─────────────────────────
interface ParsedRange {
  active: boolean;
  since?: string;
  until?: string;
  last?: string;
  rev?: string;
  coreArgs: string[];
  dateFilter?: DateRangeFilter;
}

function isValidYmd(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === mo && dt.getUTCDate() === d;
}

function parseLastDays(s: string): number | null {
  const m = /^(\d+)([dwmy])$/i.exec(s.trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isSafeInteger(n) || n < 1) return null;
  const mult: Record<string, number> = { d: 1, w: 7, m: 30, y: 365 };
  return n * mult[m[2].toLowerCase()];
}

function parseTzOffset(s?: string): number {
  if (s) {
    const t = s.trim();
    if (/^(z|utc)$/i.test(t)) return 0;
    const m = /^([+-])(\d{2}):?(\d{2})?$/.exec(t);
    if (m) {
      const sign = m[1] === '-' ? -1 : 1;
      const h = Number(m[2]), mi = Number(m[3] ?? '0');
      if (h <= 14 && mi < 60) return sign * (h * 3600 + mi * 60);
    }
  }
  return -new Date().getTimezoneOffset() * 60;
}

function resolveLastDates(days: number): { since: string; until: string } {
  const off = parseTzOffset(process.env.CREDITIA_TZ);
  const nowSec = Math.floor(Date.now() / 1000);
  const todayDays = Math.floor((nowSec + off) / 86400);
  const fromDays = todayDays - (days - 1);
  const fmtDay = (d: number) => new Date(d * 86400 * 1000).toISOString().slice(0, 10);
  return { since: fmtDay(fromDays), until: fmtDay(todayDays) };
}

function parseRangeArgs(allowRev: boolean): ParsedRange {
  for (const k of ['since', 'until', 'last'] as const) {
    if (on.has(k)) die(L(`--${k} 缺少参数值`, `--${k} requires a value`));
  }
  if (!allowRev && pos.length > 0) {
    die(L(
      `该命令不支持提交范围参数（${pos[0]}）；请改用 --since / --until / --last`,
      `commit range (${pos[0]}) is not supported for this command; use --since / --until / --last instead`,
    ));
  }
  if (pos.length > 1) {
    die(L('参数过多：最多接受一个提交范围 <rev1>..<rev2>', 'too many positional arguments: expected at most one commit range <rev1>..<rev2>'));
  }
  const since = flags.since;
  const until = flags.until;
  const last = flags.last;
  const rev = pos[0];
  const hasDate = since !== undefined || until !== undefined;
  if (rev !== undefined && (hasDate || last !== undefined)) {
    die(L(
      '提交范围与日期过滤参数（--since / --until / --last）不能同时使用',
      'commit range cannot be combined with date filters (--since / --until / --last)',
    ));
  }
  if (last !== undefined && hasDate) {
    die(L('--last 不能与 --since 或 --until 同时使用', '--last cannot be combined with --since or --until'));
  }
  if (rev !== undefined) {
    const spec = rev.trim();
    if (!spec || spec.startsWith('-') || !spec.includes('..')) {
      die(L(`无效提交范围：${rev}（需要 <rev1>..<rev2> 格式）`, `invalid commit range: ${rev} (expected <rev1>..<rev2>)`));
    }
    return { active: true, rev: spec, coreArgs: [spec] };
  }
  if (last !== undefined) {
    const days = parseLastDays(last);
    if (days === null) die(L(`无效时间跨度：${last}（例如 7d、14d、2w、1m）`, `invalid period: ${last} (e.g. 7d, 14d, 2w, 1m)`));
    const win = resolveLastDates(days);
    return { active: true, last: last.trim(), coreArgs: ['--last', last.trim()], dateFilter: { since: win.since, until: win.until, last: last.trim() } };
  }
  if (hasDate) {
    if (since !== undefined && !isValidYmd(since)) die(L(`无效日期：${since}（需要 YYYY-MM-DD 格式）`, `invalid date: ${since} (expected YYYY-MM-DD)`));
    if (until !== undefined && !isValidYmd(until)) die(L(`无效日期：${until}（需要 YYYY-MM-DD 格式）`, `invalid date: ${until} (expected YYYY-MM-DD)`));
    if (since !== undefined && until !== undefined && since > until) {
      die(L(`起始日期（${since}）晚于结束日期（${until}）`, `--since (${since}) is after --until (${until})`));
    }
    const coreArgs: string[] = [];
    if (since !== undefined) coreArgs.push('--since', since);
    if (until !== undefined) coreArgs.push('--until', until);
    return { active: true, since, until, coreArgs, dateFilter: { since, until } };
  }
  return { active: false, coreArgs: [] };
}

/** 作品库里全部项目并成一份档案（跨项目汇总）。格式和单个项目一样，每种作品都能画 */
function allProjects(range?: ParsedRange): any {
  const args = ['all-credits', '--json', ...(range?.active ? range.coreArgs : [])];
  const r = core(args, false);
  let v: any = null;
  try { v = JSON.parse(r.out); } catch { /* 下面报错 */ }
  if (r.code === 1) die(v?.error ?? L('汇总失败', 'summary failed'));
  const parts = (v?.projects ?? []).map((p: any) => ({ name: p.name, raw: p.credits }));
  if (!parts.length) die(L('本地项目库中暂无已分析的项目；请先在项目目录运行 creditia analyze', 'no analyzed projects in the library yet; run creditia analyze in a project first'));
  return mergeCredits(parts, LANG(), range?.active ? range.dateFilter : undefined);
}
/** 现成的档案，没有就是 null（不现场分析）：CI 里写 PR 评论、Release 说明用，没有档案时改读提交盖章 */
function existingCredits(repo: string): any | null {
  const f = [flags.credits && path.resolve(flags.credits), path.join(repo, '.creditia/credits.json'), path.join(repo, 'credits.json')].find((x) => x && existsSync(x));
  return f ? JSON.parse(readFileSync(f, 'utf8')) : null;
}
/** 解析为已验证的提交 SHA；拒绝选项注入和非提交引用 */
function resolveCommit(repo: string, rev: string): string {
  return sh(repo, ['rev-parse', '--verify', '-q', '--end-of-options', `${rev}^{commit}`]);
}
/** 一个版本包含的提交范围：上一个 tag 到这个 tag；unreleased 是最后一个 tag 到 HEAD */
function releaseRange(repo: string, tag: string): string[] {
  const end = resolveCommit(repo, tag === 'unreleased' ? 'HEAD' : tag);
  if (!end) return [];
  const prevTag = sh(repo, ['describe', '--tags', '--abbrev=0', '--end-of-options', tag === 'unreleased' ? end : `${end}^`]);
  const prev = prevTag ? resolveCommit(repo, prevTag) : '';
  return [prev ? `${prev}..${end}` : end];
}

type Graphics = typeof import('./graphics.ts');
const lookOf = (graphics: Graphics, id?: string) => graphics.findLook(id)
  ?? die(L(`未知风格：${id}；creditia export --list 查看`, `unknown style: ${id}; see creditia export --list`));
const lookId = (l: Look) => (l.kind === 'classic' ? l.t.id : l.s.id);
const lookName = ({ themeName }: Graphics, l: Look, lang: 'zh' | 'en') => (l.kind === 'classic' ? themeName(l.t, lang) : lang === 'zh' ? l.s.name : l.s.en);
const lookBg = (l: Look) => (l.kind === 'classic' ? l.t.bg : l.s.c.bg);
const lookDark = (l: Look) => (l.kind === 'classic' ? l.t.dark : !!l.s.dark);
const lookDot = ({ themeDot }: Graphics, l: Look) => (l.kind === 'classic' ? themeDot(l.t) : l.s.dot());
const modelOptions = () => ({ lang: LANG(), named: !on.has('no-names'), group: GROUP() });
/** 文字类输出（CREDITS.md、发版说明、PR 评论、终端名片）用新模型：带模型名、好读的模型名 */
const textModel = (raw: any) => buildTextModel(raw, { ...modelOptions(), sign: '' });
function modelOf(repo: string, refresh = false): { m: Model; raw: any } {
  const raw = loadCredits(repo, refresh);
  const m = buildModel(raw, { director: false, ...modelOptions() });
  return { m, raw };
}
function write(out: string | undefined, data: string | Uint8Array) {
  if (!out) { process.stdout.write(data); return; }
  mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  writeFileSync(out, data);
  if (json) console.log(JSON.stringify({ path: path.resolve(out), bytes: typeof data === 'string' ? Buffer.byteLength(data) : data.length }));
  else console.error(`→ ${out}`);
}

// ───────────────────────── 命令 ─────────────────────────
const PASS = new Set(['discover', 'init', 'analyze', 'update', 'collect', 'doctor', 'agents', 'run', 'capture', 'blame', 'status', 'diff', 'projects', 'stamp', 'hook', 'hook-trailers', 'release', 'integrations', 'paths', 'link', 'unlink', 'whoami', 'evidence', 'schedule']);

const LOCAL = new Set(['vibe', 'doc', 'release-notes', 'pr-comment', 'summary', 'badge-json', 'pack', 'export', 'board', 'site', 'publish', 'fetch']);

function needsRepo(command: string): boolean {
  if (command === 'analyze' || command === 'update') return true;
  if (['init', 'blame', 'status', 'diff', 'hook', 'release', 'integrations', 'evidence', 'paths', 'link', 'unlink'].includes(command)
      || (command === 'collect' && !on.has('all'))) return !corePath();
  if (!LOCAL.has(command) || command === 'summary' || on.has('all-projects') || flags.credits) return false;
  return !(command === 'export' && on.has('list'));
}

async function main() {
  if (!cmd || cmd === 'help' || cmd === '-h' || cmd === '--help') return console.log(USAGE());
  if (cmd === '--version' || cmd === 'version') return console.log(VERSION);
  if (cmd === 'capture' || cmd === 'run') { coreBin = await ensureCore(); process.exit(core(argv).code); }
  const range = cmd === 'fetch' ? parseRangeArgs(true) : cmd === 'summary' ? parseRangeArgs(false) : { active: false, coreArgs: [] };
  // Validate repository requirements before requesting a core.
  if (needsRepo(cmd)) repoOf();
  // 只有要做分析时才需要核心：透传给核心的命令、--refresh、或者仓库里还没有任何档案
  const top = sh(path.resolve(flags.repo ?? process.cwd()), ['rev-parse', '--show-toplevel']);
  const hasCredits = !!flags.credits || (!!top && (existsSync(path.join(top, '.creditia/credits.json')) || existsSync(path.join(top, 'credits.json'))));
  // CI 里写 PR 评论、Release 说明以及 `creditia ci ...`：没有档案时读提交盖章，不用核心
  const stampsOnly = cmd === 'ci' || (cmd === 'pr-comment' && flags.commits !== undefined) || (cmd === 'release-notes' && flags.into !== undefined) || cmd === 'badge-json';
  const scopedFetch = cmd === 'fetch' && range.active && !flags.credits;
  if (PASS.has(cmd) || on.has('refresh') || on.has('all-projects') || cmd === 'summary' || scopedFetch || (!hasCredits && !on.has('list') && !stampsOnly)) coreBin = await ensureCore();
  if (PASS.has(cmd)) process.exit(core(argv).code);
  switch (cmd) {
    case 'ci': {
      await ciCmd();
      return;
    }
    case 'vibe': {
      const raw = loadCredits(flags.credits ? process.cwd() : repoOf(), on.has('refresh'));
      const { exportVibe } = await import('./vibe.ts');
      const files = await exportVibe(raw, flags.out ?? 'vibe.html', LANG(), !on.has('no-names'));
      console.log(json ? JSON.stringify({ files }) : files.join('\n'));
      return;
    }
    case 'doc': {
      const repo = repoOf();
      const { m, raw } = modelOf(repo, on.has('refresh'));
      const out = flags.out ?? path.join(repo, 'CREDITS.md');
      const existing = existsSync(out) ? readFileSync(out, 'utf8') : null;
      const tm = textModel(raw);
      writeFileSync(out, mergeCreditsMd(existing, creditsBlock(tm, 10, VIEW(tm))));
      console.log(json ? JSON.stringify({ path: out, project: m.project, updated: existing !== null }) : `${existing ? L('已更新', 'Updated') : L('已写入', 'Wrote')} ${out}`);
      return;
    }
    case 'release-notes': {
      const tag = pos[0] ?? 'unreleased';
      // --into FILE：把这一段放进已有的说明（换掉上次放的那段），输出整篇。CI 里用：档案里没有这一版就读这一版提交上的盖章
      if (flags.into !== undefined) {
        const repo = repoOf(), raw = existingCredits(repo);
        const s = (raw && releaseNotes(textModel(raw), tag)) || stampedComment(stampedOf(repo, releaseRange(repo, tag), true), LANG(), GROUP());
        if (!s) die(L(`档案里没有 ${tag}，这一版的提交上也没有盖章`, `${tag} isn't in the credits and its commits carry no stamps`), EXIT_NO_CREDITS);
        return write(flags.out, mergeMarked(existsSync(flags.into) ? readFileSync(flags.into, 'utf8') : '', s));
      }
      const { raw } = modelOf(repoOf());
      return write(flags.out, releaseNotes(textModel(raw), tag));
    }
    case 'pr-comment': {
      // --commits a,b,c：PR 分支上的提交（PR 还没合并时档案里没有 pr:N，只有这些提交）。
      // 先找档案；档案里没有（CI 里通常没有）就读这些提交上的盖章（提交盖章 hook 记下的各工具行数）
      if (flags.commits !== undefined) {
        const repo = repoOf(), raw = existingCredits(repo);
        const shas = flags.commits.split(/[\s,]+/).filter((x) => x && !x.startsWith('-'));
        const resolved = shas.map((r) => resolveCommit(repo, r)).filter(Boolean);
        const stamped = stampedOf(repo, resolved, false);
        const s = (raw && commitsComment(textModel(raw), shas, { commits: stamped, group: GROUP() })) || stampedComment(stamped, LANG(), GROUP());
        if (!s) die(L('档案里没有这些提交，提交上也没有盖章：打开提交盖章，或者在分支上 creditia publish 后提交', 'these commits are neither in the credits nor stamped: turn on commit stamps, or run creditia publish on the branch and commit'), EXIT_NO_CREDITS);
        return write(flags.out, s);
      }
      const { raw } = modelOf(repoOf());
      const id = pos[0] ? (/^\d+$/.test(pos[0]) ? `pr:${pos[0]}` : pos[0]) : die(L('需要 PR 编号', 'a PR number is required'));
      const s = prComment(textModel(raw), id);
      if (!s) die(L(`没有找到 ${id}`, `not found: ${id}`));
      return write(flags.out, s);
    }
    case 'summary': {
      // 跨项目汇总：作品库里全部项目。--out 写成一份档案（再用 --credits 出任何作品），否则在终端里印一张名片
      const raw = allProjects(range);
      if (flags.out) return write(flags.out, JSON.stringify(raw, null, 1) + '\n');
      if (json) {
        return console.log(JSON.stringify({
          project: raw.project,
          projects: raw.projects,
          totals: raw.totals,
          contributors: raw.breakdown.map((b: any) => ({
            id: b.contributor,
            linesAdded: b.linesAdded,
            ...(b.costUsd !== undefined ? { costUsd: b.costUsd, costSource: b.costSource } : {}),
            ...(b.acceptanceRate !== undefined ? { acceptanceRate: b.acceptanceRate } : {}),
            ...(b.humanOverrides !== undefined ? { humanOverrides: b.humanOverrides } : {}),
          })),
        }));
      }
      const tm = textModel(raw);
      const termOpts = { compact: on.has('compact') };
      console.log(ansi(fetchSegs(tm, VIEW(tm), termOpts)));
      const projSegs = summaryProjectsSegs(raw.projects ?? [], LANG(), termOpts);
      if (projSegs.length) console.log(ansi(projSegs));
      return;
    }
    case 'badge-json': {
      // shields.io endpoint 徽章：有档案用档案，没有（CI 里）就汇总全部提交上的盖章
      const repo = repoOf(), raw = existingCredits(repo);
      const shares = raw ? badgeShares(textModel(raw)) : stampedBadgeShares(stampedOf(repo, ['HEAD'], true));
      return write(flags.out, JSON.stringify(shieldsBadge(shares, LANG())) + '\n');
    }
    case 'pack': {
      const graphics = await import('./graphics.ts');
      const { writePack } = await import('./pack.ts');
      const raw = loadCredits(flags.credits ? process.cwd() : repoOf(), on.has('refresh'));
      const result = writePack(textModel(raw), lookOf(graphics, flags.style), flags.out ?? 'pack.html');
      console.log(json ? JSON.stringify(result) : L('已写入 ', 'Wrote ') + result.path);
      return;
    }
    case 'export': return exportCmd();
    case 'board': return boardCmd();
    case 'site': return siteCmd();
    case 'publish': return await publishCmd();
    case 'fetch': {
      let raw: any;
      if (!range.active) {
        raw = modelOf(repoOf()).raw;
      } else if (on.has('all-projects')) {
        if (range.rev) die(L('--all-projects 不支持提交范围 <rev1>..<rev2>；请使用 --since / --until / --last', 'commit range <rev1>..<rev2> is not supported with --all-projects; use --since / --until / --last'));
        raw = allProjects(range);
      } else if (flags.credits) {
        if (range.rev) die(L('--credits 文件不支持提交范围 <rev1>..<rev2>；请使用 --since / --until / --last', 'commit range <rev1>..<rev2> is not supported with --credits; use --since / --until / --last'));
        raw = filterCreditsByDateRange(loadCredits(process.cwd(), false), range.dateFilter);
      } else {
        const repo = repoOf();
        const args = ['analyze', '--repo', repo, ...(on.has('fresh') ? ['--fresh'] : []), ...(flags.level ? ['--level', flags.level] : []), ...(flags.config ? ['--config', flags.config] : []), ...range.coreArgs, '--json'];
        const r = core(args, false);
        let parsed: any = null;
        try { parsed = JSON.parse(r.out); } catch { /* 下面报错 */ }
        if (r.code === 1 || !parsed) die(parsed?.error ?? L('分析失败', 'analysis failed'));
        raw = parsed;
      }
      const tm = textModel(raw);
      console.log(ansi(fetchSegs(tm, VIEW(tm), { compact: on.has('compact') })));
      return;
    }
    default: die(L(`未知命令：${cmd}\n\n${USAGE()}`, `unknown command: ${cmd}\n\n${USAGE()}`));
  }
}

async function ciCmd() {
  const target = (pos[0] ?? '').toLowerCase();
  const action = (pos[1] ?? '').toLowerCase();
  const lang = LANG();
  const group = GROUP();
  const usage = L(
    '用法：creditia ci github install|uninstall|status|run | gitlab install|uninstall|status|run | local [--base R] [--head R]',
    'usage: creditia ci github install|uninstall|status|run | gitlab install|uninstall|status|run | local [--base R] [--head R]',
  );
  const finish = (res: CiResult) => {
    if (!res.ok) die(res.message);
    if (json) console.log(JSON.stringify(res.data));
    else if (res.message) process.stdout.write(res.message.endsWith('\n') ? res.message : `${res.message}\n`);
  };
  if (target === 'local') {
    const repo = repoOf();
    finish(runLocalCi({ repo, lang, group, creditsPath: flags.credits, base: flags.base, head: flags.head, out: flags.out, json }));
    return;
  }
  if (target === 'github') {
    const repo = repoOf();
    if (action === 'install') return finish(installGithubCi(repo, lang));
    if (action === 'uninstall') return finish(uninstallGithubCi(repo, lang));
    if (action === 'status') return finish(statusGithubCi(repo, lang));
    if (action === 'run') {
      finish(await runGithubCi({ repo, lang, group, creditsPath: flags.credits, base: flags.base, head: flags.head, out: flags.out, artifactDir: flags['artifact-dir'], json }));
      return;
    }
    die(usage);
  }
  if (target === 'gitlab') {
    const repo = repoOf();
    if (action === 'install') return finish(installGitlabCi(repo, lang));
    if (action === 'uninstall') return finish(uninstallGitlabCi(repo, lang));
    if (action === 'status') return finish(statusGitlabCi(repo, lang));
    if (action === 'run') {
      finish(await runGitlabCi({ repo, lang, group, creditsPath: flags.credits, base: flags.base, head: flags.head, out: flags.out, json }));
      return;
    }
    die(usage);
  }
  die(usage);
}

const FORMAT_EN: Record<string, string> = { png: 'social posts, chats, documents', svg: 'README, web pages, lossless scaling', pdf: 'print, résumés, portfolios', gif: 'animated: bars grow, credits roll', html: 'single file, hover for details, works offline', md: 'CREDITS.md block' };

function listAll(graphics: Graphics) {
  const { PIECE_IDS, PIECES, LOOKS, FORMATS, SIZES, pieceName, pieceQ, variantsOf, animatedClassic, themeNote, variantName } = graphics;
  const lang = LANG();
  const pieces = PIECE_IDS.map((id) => ({ id, name: pieceName(id, lang), question: pieceQ(id, lang), variants: variantsOf(id), animated: animatedClassic(id) }));
  const v2pieces = Object.entries(PIECES).filter(([id]) => id !== 'hand').map(([id, p]) => ({ id, name: lang === 'en' ? p.en : p.name, question: lang === 'en' ? p.qEn : p.q, variants: p.variants ?? [], animated: !!p.animated }));
  const styles = LOOKS.map((l) => ({ id: lookId(l), name: lookName(graphics, l, 'zh'), en: lookName(graphics, l, 'en'), renderer: l.kind, note: l.kind === 'classic' ? themeNote(l.t, lang) : lang === 'en' ? l.s.noteEn : l.s.note }));
  const formats = FORMATS.filter((f) => f.id !== 'embed').map((f) => ({ ...f, note: lang === 'en' ? FORMAT_EN[f.id] ?? f.note : f.note }));
  if (json) return console.log(JSON.stringify({ pieces, v2pieces, styles, formats: [...formats.map((f) => f.id), 'json'], sizes: SIZES.map((s) => s.id) }));
  const nameOf = (s: (typeof styles)[number]) => (lang === 'en' ? s.en : s.name);
  const seen = new Set<string>();
  const allPieces = [...pieces, ...v2pieces].filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)));
  console.log(L('卡片', 'Cards'));
  for (const p of allPieces) console.log(`  ${p.id.padEnd(10)} ${p.name.padEnd(lang === 'en' ? 16 : 8)} ${p.question}${p.animated ? L(' · 会动', ' · animated') : ''}${p.variants.length ? `\n${''.padEnd(13)}${L('版式：', 'layouts: ')}${p.variants.map((v) => L(`${v}（${variantName(v, 'zh')}）`, `${v} (${variantName(v, 'en')})`)).join(' ')}` : ''}`);
  console.log(L('\n风格', '\nStyles'));
  for (const s of styles) console.log(`  ${s.id.padEnd(14)} ${nameOf(s).padEnd(lang === 'en' ? 14 : 6)} ${s.note}`);
  console.log(`\n${L('格式', 'formats')}  ${formats.map((f) => L(`${f.id}（${f.note}）`, `${f.id} (${f.note})`)).join('  ')}`);
  console.log(`${L('尺寸', 'sizes')}  ${SIZES.map((s) => s.id).join(' ')} ${L('或 1200x630 这样的宽x高', 'or a width x height like 1200x630')}`);
}

async function exportCmd() {
  const graphics = await import('./graphics.ts');
  if (on.has('list')) return listAll(graphics);
  const repo = repoOf(), piece = flags.piece ?? flags.form ?? 'tier';
  const look = lookOf(graphics, flags.style ?? flags.theme);
  const format = flags.format ?? (flags.out ? path.extname(flags.out).slice(1) : 'svg');
  const { raw } = modelOf(repo, on.has('refresh'));
  if (!['json', 'md', 'txt', 'embed'].includes(format) && !graphics.piecesOf(look).includes(piece)) die(L(`该风格不支持卡片 ${piece}；可通过 creditia export --list 查看`, `this style has no card ${piece}; see creditia export --list`));
  const by = ['md', 'txt'].includes(format) ? VIEW(textModel(raw)) : undefined;
  const response = await graphics.renderRequest({
    version: 1, id: 'cli-export', op: 'export', raw, style: lookId(look), renderer: look.kind === 'v2' ? 'svg' : 'classic',
    piece, ...(flags.variant ? { variant: flags.variant } : {}), lang: LANG(), group: GROUP(), named: !on.has('no-names'),
    format, size: flags.size ?? 'native', fontMode: flags['font-mode'] ?? 'outline', transparent: on.has('transparent'), reducedMotion: on.has('reduced-motion'),
    ...(flags.frames !== undefined ? { frameCount: Number(flags.frames) } : {}),
    ...(flags.scale !== undefined ? { scale: Number(flags.scale) } : {}),
    ...(flags.width !== undefined ? { width: Number(flags.width) } : {}), ...(by ? { by } : {}),
  });
  if (!response.ok) return die(response.error.message);
  const result = response.result as { bytes: string };
  return write(flags.out, Buffer.from(result.bytes, 'base64'));
}

const boardIds = (l: Look) => (l.kind === 'classic'
  ? ['share', 'persona', 'tcg', 'stickers', 'vinyl', 'tier', 'people', 'asterisk', 'roll', 'receipt', 'donut', 'ribbon', 'stream', 'waffle', 'mosaic', 'versions', 'area', 'lanes', 'clock', 'settle', 'survival', 'evidence', 'areas', 'codemap', 'calendar']
  : ['share', 'persona', 'tcg', 'stickers', 'vinyl', 'tier', 'people', 'asterisk', 'roll', 'receipt', 'donut', 'stream', 'survival', 'evidence', 'versions', 'areas', 'lanes', 'clock', 'mosaic', 'codemap', 'calendar']);
/** 一页放下全部作品：可交互、可离线，适合放进项目官网的 /credits */
async function boardCmd() {
  const graphics = await import('./graphics.ts');
  const repo = repoOf();
  const look = lookOf(graphics, flags.style);
  const { m, raw } = modelOf(repo, on.has('refresh'));
  const arts = await graphics.artsOf((flags.pieces ?? boardIds(look).join(',')).split(','), raw, look, modelOptions());
  write(flags.out ?? path.join(repo, 'credits.html'), graphics.exOf(look).html(arts, { title: `${m.project} · credits`, lang: LANG(), bg: lookBg(look), note: m.project }));
}

/** 公开档案：从本机分析结果复制到仓库根目录，并列出将公开的内容让人确认 */
async function publishCmd() {
  const repo = repoOf();
  const { m, raw } = modelOf(repo, on.has('refresh'));
  const out = flags.out ?? path.join(repo, 'credits.json');
  const lang = LANG();
  const name = (c: Cat) => CAT_NAMES[c][lang === 'zh' ? 0 : 1];
  const hide = new Set<Cat>((flags.hide ?? '').split(/[\s,]+/).filter((x): x is Cat => (CATS as string[]).includes(x)));
  const rep = check(raw);
  const risky = (c: Cat) => rep.risks.some((r) => r.cat === c);
  const note = L('只含行数、工具、模型、时间与上面这些字段；不含代码、prompt、邮箱、本机路径', 'Only line counts, tools, models, times and the fields above; no code, prompts, emails or local paths');
  const samplesOf = (c: Cat) => (c === 'repos' ? rep.cats[c].samples.map(maskRepoCredentials) : rep.cats[c].samples);
  const lines = () => [
    L(`将公开：项目名「${m.project}」`, `This makes public: the project name "${m.project}"`),
    ...CATS.filter((c) => rep.cats[c].n > 0).map((c) => {
      const samples = samplesOf(c);
      return `  ${hide.has(c) ? '✕' : '·'} ${name(c)}${c === 'hours' ? '' : ` ${rep.cats[c].n}`}${samples.length ? L(`，例如：${samples.join('、')}`, `, e.g. ${samples.join(', ')}`) : ''}${hide.has(c) ? L('（隐藏）', ' (hidden)') : ''}`;
    }),
    ...(rep.risks.some((r) => !hide.has(r.cat)) ? [L('看起来不该公开的：', 'Looks like it should stay private:'), ...rep.risks.filter((r) => !hide.has(r.cat)).map((r) => `  ! ${name(r.cat)} · ${RISK_NAMES[r.kind][lang === 'zh' ? 0 : 1]}${L('：', ': ')}${r.text}`)] : []),
  ];
  const report = () => ({ path: out, project: m.project, write: !on.has('check'), categories: Object.fromEntries(CATS.map((c) => [c, { ...rep.cats[c], hidden: hide.has(c) }])), risks: rep.risks.filter((r) => !hide.has(r.cat)), hidden: [...hide], note });
  // 只检查
  if (on.has('check')) {
    if (json) return console.log(JSON.stringify(report()));
    return console.log([...lines(), note, L('（只检查，没有写入）', '(check only; nothing written)')].join('\n'));
  }
  // 终端里：逐类问。有可疑内容的那一类默认不公开
  if (process.stdin.isTTY && process.stderr.isTTY && !json && !on.has('yes')) {
    const { createInterface } = await import('node:readline');
    const rl = createInterface({ input: process.stdin });
    // 用迭代器读行：一次贴进来几行回答也不会丢
    const it = rl[Symbol.asyncIterator]();
    const ask = async (q: string) => { process.stderr.write(q); const r = await it.next(); return r.done ? '' : String(r.value); };
    try {
      console.error(lines().join('\n'));
      console.error(L('\n公开前逐项确认（直接回车用括号里大写的那个）：', '\nConfirm each before publishing (Enter picks the capital letter):'));
      for (const c of CATS) {
        if (rep.cats[c].n === 0 || hide.has(c)) continue;
        const def = risky(c) ? 'n' : 'y';
        const a = (await ask(L(`  公开「${name(c)}」？[${def === 'y' ? 'Y/n' : 'y/N'}] `, `  Publish ${name(c)}? [${def === 'y' ? 'Y/n' : 'y/N'}] `))).trim().toLowerCase() || def;
        if (!a.startsWith('y')) hide.add(c);
      }
      const go = (await ask(L(`写入 ${out}？[Y/n] `, `Write ${out}? [Y/n] `))).trim().toLowerCase();
      if (go && !go.startsWith('y')) return console.error(L('没有写入', 'Nothing written'));
    } finally { rl.close(); }
  } else if (rep.risks.some((r) => !hide.has(r.cat)) && !on.has('yes')) {
    // 不能问的时候：有可疑内容就不写，列出来，让人决定（--hide 隐藏那一类，或 --yes 确认）
    if (json) { console.log(JSON.stringify({ ...report(), write: false })); process.exit(1); }
    die([...lines(), L('有看起来不该公开的内容，没有写入。用 --hide 隐藏那一类，或确认无误后加 --yes。', 'Found things that look private; nothing written. Hide that category with --hide, or add --yes once you have checked.')].join('\n'));
  }
  writeFileSync(out, JSON.stringify(redact(raw, hide), null, 1) + '\n');
  if (json) return console.log(JSON.stringify(report()));
  console.log([L(`已写入 ${out}`, `Wrote ${out}`), ...lines(), note, ...(hide.size ? [L(`以后都这样：加 --hide ${[...hide].join(',')}；标题和路径也可以在 .creditia/config.json 的 privacy 里关掉`, `To always do this: add --hide ${[...hide].join(',')}; titles and paths can also be turned off under privacy in .creditia/config.json`)] : [])].join('\n'));
}

/** 小网站：首页是默认风格的全部作品，每种风格一页（四件代表作），顶部一排风格圆点 */
async function siteCmd() {
  const graphics = await import('./graphics.ts');
  const { LOOKS, artsOf, exOf } = graphics;
  const repo = repoOf();
  const { m, raw: full } = modelOf(repo, on.has('refresh'));
  // 网站也是公开的：--hide 和 publish 一样；有看起来不该公开的内容时提醒（CI 里跑，不拦）
  const raw = redact(full, new Set((flags.hide ?? '').split(/[\s,]+/).filter((x): x is Cat => (CATS as string[]).includes(x))));
  for (const r of check(raw).risks) console.error(L(`注意：${CAT_NAMES[r.cat][0]}里有${RISK_NAMES[r.kind][0]}：${r.text}`, `note: ${CAT_NAMES[r.cat][1]} contain a ${RISK_NAMES[r.kind][1]}: ${r.text}`));
  const out = flags.out ?? path.join(repo, '_credits');
  mkdirSync(out, { recursive: true });
  const main = lookOf(graphics, flags.style);
  const lang = LANG();
  const nav = (cur: string) => `<nav style="position:sticky;top:0;z-index:5;display:flex;flex-wrap:wrap;gap:8px;justify-content:center;padding:14px;backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px)">${LOOKS.map((l) => `<a href="${lookId(l) === lookId(main) ? 'index' : lookId(l)}.html" title="${lookName(graphics, l, lang)}" style="display:block;width:22px;height:22px;border-radius:99px;${lookId(l) === cur ? 'outline:2px solid currentColor;outline-offset:3px' : ''}"><svg viewBox="0 0 24 24" width="22" height="22">${lookDot(graphics, l)}</svg></a>`).join('')}</nav>`;
  const options = modelOptions();
  const page = async (l: Look, ids: string[]) => {
    const arts = await artsOf(ids, raw, l, options);
    return exOf(l).html(arts, { title: `${m.project} · credits · ${lookName(graphics, l, lang)}`, lang, bg: lookBg(l), note: `${m.project} · ${lookName(graphics, l, lang)}` }).replace('<body', `<body style="color:${lookDark(l) ? '#eee' : '#111'}"`).replace(/(<body[^>]*>)/, `$1${nav(lookId(l))}`);
  };
  writeFileSync(path.join(out, 'index.html'), await page(main, boardIds(main)));
  // 动态徽章：README 里用 https://img.shields.io/endpoint?url=<网站地址>/badge.json
  writeFileSync(path.join(out, 'badge.json'), JSON.stringify(shieldsBadge(badgeShares(textModel(raw)), lang)) + '\n');
  for (const l of LOOKS) if (lookId(l) !== lookId(main)) writeFileSync(path.join(out, `${lookId(l)}.html`), await page(l, ['share', 'tier', 'roll', 'receipt']));
  if (json) console.log(JSON.stringify({ path: out, pages: LOOKS.length }));
  else console.error(L(`→ ${out}/index.html（${LOOKS.length} 页）`, `→ ${out}/index.html (${LOOKS.length} pages)`));
}

// ───────────────────────── 终端颜色 ─────────────────────────
function ansi(lines: { text: string; color?: string; dim?: boolean; bold?: boolean }[][]): string {
  const color = !on.has('no-color') && !process.env.NO_COLOR && process.stdout.isTTY;
  const rgb = (hex: string) => { const r = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex); return r ? `\x1b[38;2;${parseInt(r[1], 16)};${parseInt(r[2], 16)};${parseInt(r[3], 16)}m` : ''; };
  return lines.map((ln) => ln.map((s) => {
    if (!color) return s.text;
    let pre = '';
    if (s.bold) pre += '\x1b[1m';
    if (s.dim) pre += '\x1b[2m';
    const hex = s.color ? (BRAND[s.color] ?? BRAND[s.color.split('/')[0]]) : undefined;
    if (hex) pre += rgb(hex);
    return pre ? `${pre}${s.text}\x1b[0m` : s.text;
  }).join('')).join('\n');
}

main().catch((e) => die(e?.message ?? String(e)));
