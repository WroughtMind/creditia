// 文本产物：CREDITS.md 区块、版本说明、PR 评论、终端名片、嵌入代码。都读同一个模型。
import type { Model } from './data.ts';
import { fmt, pct, pct0, compact, usd, nameOf, modelName, handFacts } from './data.ts';
import { BRAND } from './agent-brands.ts';
import { resolvePersona } from './persona.ts';

export const MARK_START = '<!-- creditia:start -->';
export const MARK_END = '<!-- creditia:end -->';
const zh = (m: Model) => m.lang === 'zh';
const T = (m: Model, a: string, b: string) => (zh(m) ? a : b);
const clean = (s: string) => s.replace(/\s*\(#\d+\)\s*$/, '');

/** 一项的主要贡献方（按工具合并） */
export function unitLead(m: Model, u: any): string {
  const by = new Map<string, number>();
  const contribs = m.raw.contributors ?? [];
  for (const s of u.shares ?? []) {
    const c = contribs.find((x: any) => x.id === s.contributor);
    // 其他贡献者也算：写名字（关掉署名时写「其他贡献者」）
    const k = c?.harness ?? (s.contributor === 'unattributed' ? 'unattributed' : m.named && c?.name ? `h:${c.name}` : 'people');
    by.set(k, (by.get(k) ?? 0) + s.share);
  }
  const top = [...by.entries()].sort((a, b) => b[1] - a[1])[0];
  return top ? (top[0].startsWith('h:') ? top[0].slice(2) : nameOf(top[0], m.lang)) : '—';
}

/** 按工具 / 模型看（默认），或按贡献者看（要档案里有 authors） */
export type View = 'tool' | 'contributor';
/** 按贡献者看的一行说明：Claude Code 44.0% · Codex 14.0% · 未确认 10.0% */
export const authorParts = (a: Model['authors'][number]) => a.parts.map((p) => `${p.name} ${pct(p.pct)}`).join(' · ');

/** 固定宽度的 Unicode 块状占比条 */
function shareBar(p: number, width = 10): string {
  const n = p > 0 ? Math.max(1, Math.min(width, Math.round((p / 100) * width))) : 0;
  return '█'.repeat(n) + '░'.repeat(width - n);
}

/** 相对主干 credits.json 历史 AI 占比的差值说明 */
function baselineDelta(curAiPct: number, baseline: Model | null | undefined, lang: 'zh' | 'en'): string {
  if (!baseline || !baseline.linesAdded) return '';
  const baseAiPct = baseline.agents.filter((a) => a.kind === 'agent').reduce((s, a) => s + a.pct, 0);
  const diff = curAiPct - baseAiPct;
  if (Math.abs(diff) < 0.05) return lang === 'zh' ? ' · 与主干持平' : ' · same as main';
  const signed = `${diff > 0 ? '+' : ''}${diff.toFixed(1)}%`;
  return lang === 'zh' ? ` · 较主干 ${signed}` : ` · ${signed} vs main`;
}

interface ReportRow { name: string; pct: number; lines?: number; isAi: boolean }

/** 富文本战报：单行摘要 + 固定宽度占比条 + 基线对比 + <details> 折叠明细表 */
function richReport(opts: {
  header: string;
  rows: ReportRow[];
  lang: 'zh' | 'en';
  baseline?: Model | null;
  totalLines?: number;
  summaryNote?: string;
  exactPct?: boolean;
}): string {
  const { header, rows, lang, baseline, totalLines, summaryNote, exactPct } = opts;
  if (!rows.length) return '';
  const aiPct = rows.filter((r) => r.isAi).reduce((s, r) => s + r.pct, 0);
  const fmtPct = (p: number) => (exactPct ? pct(p) : pct0(p));
  const delta = baselineDelta(aiPct, baseline, lang);
  const hasLines = rows.some((r) => r.lines !== undefined);
  const metaParts: string[] = [];
  if (summaryNote) metaParts.push(summaryNote);
  if (totalLines && totalLines > 0) metaParts.push(lang === 'zh' ? `+${fmt(totalLines)} 行` : `+${fmt(totalLines)} lines`);
  const summaryLabel = lang === 'zh'
    ? (metaParts.length ? `明细（${metaParts.join('，')}）` : '明细')
    : (metaParts.length ? `Breakdown (${metaParts.join(', ')})` : 'Breakdown');
  const tableHeader = hasLines
    ? (lang === 'zh' ? '| 工具 / 模型 | 占比 | 新增行 |\n|---|---:|---:|' : '| Tool / Model | Share | Lines |\n|---|---:|---:|')
    : (lang === 'zh' ? '| 工具 / 模型 | 占比 |\n|---|---:|' : '| Tool / Model | Share |\n|---|---:|');
  const tableRows = rows.map((r) => {
    const shareCell = `${fmtPct(r.pct)} \`${shareBar(r.pct, 10)}\``;
    return hasLines ? `| ${r.name} | ${shareCell} | +${fmt(Math.round(r.lines ?? 0))} |` : `| ${r.name} | ${shareCell} |`;
  });
  return [
    header,
    '',
    `\`${shareBar(aiPct, 20)}\` AI ${pct0(aiPct)}${delta}`,
    '',
    '<details>',
    `<summary>${summaryLabel}</summary>`,
    '',
    tableHeader,
    ...tableRows,
    '',
    '</details>',
    '',
  ].join('\n');
}

/** CREDITS.md 标记区间里的内容：一张表（按工具或按贡献者）、版本段落 */
export function creditsBlock(m: Model, maxPerSection = 10, view: View = 'tool'): string {
  const out: string[] = [];
  out.push([m.project, T(m, `${fmt(m.commits)} 次提交`, `${fmt(m.commits)} commits`), `+${fmt(m.linesAdded)} ${T(m, '行', 'lines')}`, m.spanDays ? T(m, `${m.spanDays} 天`, `${m.spanDays} days`) : ''].filter(Boolean).join(' · '), '');
  // 文字没有版面限制：全部列出，不折叠
  if (view === 'contributor') {
    out.push(T(m, '| 贡献者 | 占比 | 新增行 | 其中 |', '| Contributor | Share | Added | Of which |'), '|---|---:|---:|---|');
    for (const a of m.authors) out.push(`| ${a.name} | ${pct(a.pct)} | +${fmt(a.lines)} | ${authorParts(a)} |`);
  } else {
    const both = m.all.some((a) => a.kind === 'person' || a.kind === 'people');
    const byModel = m.group === 'model' && m.all.every((a) => a.models.length === 0);
    if (byModel) {
      out.push(both ? T(m, '| 模型 / 贡献者 | 所属工具 | 占比 | 新增行 | 留存行 |', '| Model / contributor | Tool | Share | Added | Retained |') : T(m, '| 模型 | 所属工具 | 占比 | 新增行 | 留存行 |', '| Model | Tool | Share | Added | Retained |'), '|---|---|---:|---:|---:|');
      for (const a of m.all) {
        const toolCol = a.kind === 'agent' || a.kind === 'bot' ? a.toolName : '—';
        out.push(`| ${a.name} | ${toolCol} | ${pct(a.pct)} \`${shareBar(a.pct, 10)}\` | +${fmt(a.lines)} | ${fmt(a.surviving)} |`);
      }
    } else {
      out.push(both ? T(m, '| 工具 / 贡献者 | 模型 | 占比 | 新增行 | 留存行 |', '| Tool / contributor | Models | Share | Added | Retained |') : T(m, '| 工具 | 模型 | 占比 | 新增行 | 留存行 |', '| Tool | Models | Share | Added | Retained |'), '|---|---|---:|---:|---:|');
      for (const a of m.all) out.push(`| ${a.name} | ${a.models.map((x) => x.name).join(', ') || '—'} | ${pct(a.pct)} \`${shareBar(a.pct, 10)}\` | +${fmt(a.lines)} | ${fmt(a.surviving)} |`);
    }
  }
  out.push('');
  const hf = handFacts(m);
  if (hf.length) {
    out.push(T(m, `**开发者**：${hf.map((f) => f.text).join('，')}。`, `**Developer**: ${hf.map((f) => f.text).join(', ')}.`), '');
  }
  const units: any[] = m.units;
  const groups: [string, string, any[]][] = [];
  const unrel = units.filter((u) => !u.version);
  if (unrel.length) groups.push([T(m, '未发布', 'Unreleased'), '', unrel]);
  for (const v of [...(m.raw.versions ?? [])].reverse()) groups.push([v.tag, v.date, units.filter((u) => u.version === v.tag)]);
  for (const [title, date, us] of groups) {
    if (!us.length) continue;
    out.push(`## ${title}${date ? ` · ${date}` : ''}`, '');
    const prs = us.filter((u) => String(u.id).startsWith('pr:')).sort((a, b) => b.date.localeCompare(a.date));
    for (const u of prs.slice(0, maxPerSection)) out.push(`- #${String(u.id).slice(3)} ${clean(u.title)} — ${unitLead(m, u)}`);
    if (prs.length > maxPerSection) out.push(T(m, `- 另有 ${prs.length - maxPerSection} 个 PR`, `- and ${prs.length - maxPerSection} more PRs`));
    const direct = us.length - prs.length;
    if (direct) out.push(T(m, `- ${direct} 个直接提交`, `- ${direct} direct commits`));
    out.push('');
  }
  out.push(`<sub>creditia · ${String(m.raw.generatedAt ?? '').slice(0, 10)}</sub>`);
  return out.join('\n');
}

/** 把区块并进已有 CREDITS.md：只改标记区间 */
export function mergeCreditsMd(existing: string | null, block: string): string {
  const wrapped = `${MARK_START}\n\n${block}\n\n${MARK_END}`;
  if (!existing) return `# Credits\n\n${wrapped}\n`;
  const a = existing.indexOf(MARK_START), b = existing.indexOf(MARK_END);
  if (a >= 0 && b > a) return existing.slice(0, a) + wrapped + existing.slice(b + MARK_END.length);
  return existing.trimEnd() + '\n\n' + wrapped + '\n';
}

export function releaseNotes(m: Model, tag: string): string {
  const v = m.versions.find((x) => x.tag === tag);
  if (!v || !v.total) return '';
  const byKey = new Map([...m.all, ...m.rows].map((a) => [a.key, a]));
  const rows: ReportRow[] = Object.entries(v.by)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => {
      const a = byKey.get(k);
      const isAi = a ? a.kind === 'agent' : k !== 'unattributed' && k !== 'people' && k !== 'human' && k !== 'noai' && !k.startsWith('h:');
      return { name: a?.name ?? nameOf(k, m.lang), pct: (n / v.total) * 100, lines: n, isAi };
    });
  if (!rows.length) return '';
  const summary = rows.map((r) => `${r.name} ${pct(r.pct)}`).join(' · ');
  return richReport({
    header: `### Credits\n\n${summary}`,
    rows,
    lang: m.lang,
    baseline: m,
    totalLines: v.total,
    exactPct: true,
  });
}

export interface StampedFile {
  path: string;
  added: number;
  deleted?: number;
}

/** 一个提交上的盖章：提交盖章 hook 写的 Creditia-Lines（各工具写了几行 / 新增总行数），或者只有 Creditia-Harness / Model；added 是这个提交新增的行数 */
export interface Stamped {
  sha?: string;
  subject?: string;
  lines?: string;
  harness?: string;
  model?: string;
  added: number;
  files?: StampedFile[];
}

export interface PrCommentOptions {
  commits?: Stamped[];
  group?: 'auto' | 'tool' | 'model';
  maxRows?: number;
}

export const PR_COMMENT_MAX_ROWS = 20;

/** 净化 Markdown 表格单元格与不受信任的提交文本，防止注入 HTML 或破坏表格结构 */
export function sanitizeCell(s: string, maxLen = 96): string {
  const cleaned = s
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/\|/g, '\\|')
    .replace(/`/g, "'")
    .trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
}

/** 净化整段 Markdown（用于 Fork PR 产物传递前的安全过滤） */
export function sanitizeMarkdown(md: string): string {
  return md
    .replace(/<\s*(script|iframe|object|embed|style|form|input|button|meta|link|base)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|style|form|input|button|meta|link|base)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');
}

function normalizeStampKey(k: string, group: 'auto' | 'tool' | 'model'): string {
  if (group === 'tool') return k.split('/')[0].toLowerCase();
  return k;
}

function formatStampKey(k: string, lang: 'zh' | 'en'): string {
  const i = k.indexOf('/');
  if (i < 0) return nameOf(k, lang);
  const tool = k.slice(0, i), model = k.slice(i + 1);
  return `${nameOf(tool, lang)}${model ? ` (${modelName(model)})` : ''}`;
}

function commitAttribution(c: Stamped, group: 'auto' | 'tool' | 'model'): { by: Map<string, number>; total: number } {
  const by = new Map<string, number>();
  let total = 0;
  const m = /^(.*)\/\s*(\d+)\s*$/.exec(c.lines ?? '');
  if (m) {
    for (const part of m[1].split(',')) {
      const x = /^\s*(\S+)\s+(\d+)\s*$/.exec(part);
      if (x) {
        const k = normalizeStampKey(x[1], group);
        by.set(k, (by.get(k) ?? 0) + Number(x[2]));
      }
    }
    total = Math.max(Number(m[2]), c.added);
  } else if (c.harness) {
    const rawKey = c.model ? `${c.harness.toLowerCase()}/${c.model}` : c.harness.toLowerCase();
    const k = normalizeStampKey(rawKey, group);
    by.set(k, (by.get(k) ?? 0) + c.added);
    total = c.added;
  } else {
    total = c.added;
  }
  return { by, total };
}

function formatAttributionParts(by: Map<string, number>, total: number, lang: 'zh' | 'en'): string {
  if (total <= 0) return '—';
  const sorted = [...by.entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const aiSum = sorted.reduce((s, [, n]) => s + n, 0);
  const rest = Math.max(0, total - aiSum);
  const entries: [string, number][] = [
    ...sorted.map(([k, n]): [string, number] => [formatStampKey(k, lang), n]),
    ...(rest > 0 ? [[nameOf('unattributed', lang), rest] as [string, number]] : []),
  ];
  return entries.map(([name, n]) => `${name} ${pct0((n / total) * 100)}`).join(' · ') || '—';
}

function renderCollapsibleTables(cs: Stamped[], lang: 'zh' | 'en', group: 'auto' | 'tool' | 'model', maxRows = PR_COMMENT_MAX_ROWS): string {
  const sections: string[] = [];
  const zhLang = lang === 'zh';
  const limit = Math.max(1, maxRows);

  const commitRows = cs.filter((c) => c.sha || c.subject);
  if (commitRows.length) {
    const summary = zhLang
      ? `提交明细（${commitRows.length} 个提交）`
      : `Commit breakdown (${commitRows.length} ${commitRows.length === 1 ? 'commit' : 'commits'})`;
    const lines = [
      `<details>`,
      `<summary>${summary}</summary>`,
      '',
      zhLang ? '| 提交 | 主题 | 归因 | 新增行 |' : '| Commit | Subject | Attribution | Added |',
      '|---|---|---|---:|',
    ];
    for (const c of commitRows.slice(0, limit)) {
      const sha = c.sha ? `\`${sanitizeCell(c.sha.slice(0, 7), 12)}\`` : '—';
      const subj = c.subject ? sanitizeCell(c.subject, 72) : '—';
      const { by, total } = commitAttribution(c, group);
      const attr = formatAttributionParts(by, total, lang);
      lines.push(`| ${sha} | ${subj} | ${attr} | +${fmt(c.added)} |`);
    }
    if (commitRows.length > limit) {
      const extra = commitRows.length - limit;
      lines.push('', zhLang ? `_另有 ${extra} 个提交未展开_` : `_and ${extra} more ${extra === 1 ? 'commit' : 'commits'}_`);
    }
    lines.push('', '</details>');
    sections.push(lines.join('\n'));
  }

  const fileMap = new Map<string, { added: number; by: Map<string, number> }>();
  for (const c of cs) {
    if (!c.files?.length) continue;
    const { by, total } = commitAttribution(c, group);
    const aiSum = [...by.values()].reduce((s, n) => s + n, 0);
    const denom = total > 0 ? total : c.added;
    for (const f of c.files) {
      if (!f.path) continue;
      const entry = fileMap.get(f.path) ?? { added: 0, by: new Map<string, number>() };
      entry.added += f.added;
      if (f.added > 0 && denom > 0 && aiSum > 0) {
        const scale = Math.min(1, aiSum / denom);
        for (const [k, n] of by) {
          const share = (n / aiSum) * scale * f.added;
          entry.by.set(k, (entry.by.get(k) ?? 0) + share);
        }
      }
      fileMap.set(f.path, entry);
    }
  }

  if (fileMap.size) {
    const sortedFiles = [...fileMap.entries()].sort((a, b) => b[1].added - a[1].added || a[0].localeCompare(b[0]));
    const summary = zhLang
      ? `文件明细（${sortedFiles.length} 个文件）`
      : `File breakdown (${sortedFiles.length} ${sortedFiles.length === 1 ? 'file' : 'files'})`;
    const lines = [
      `<details>`,
      `<summary>${summary}</summary>`,
      '',
      zhLang ? '| 文件 | 归因 | 新增行 |' : '| File | Attribution | Added |',
      '|---|---|---:|',
    ];
    for (const [filePath, info] of sortedFiles.slice(0, limit)) {
      const attr = formatAttributionParts(info.by, info.added, lang);
      lines.push(`| \`${sanitizeCell(filePath, 96)}\` | ${attr} | +${fmt(info.added)} |`);
    }
    if (sortedFiles.length > limit) {
      const extra = sortedFiles.length - limit;
      lines.push('', zhLang ? `_另有 ${extra} 个文件未展开_` : `_and ${extra} more ${extra === 1 ? 'file' : 'files'}_`);
    }
    lines.push('', '</details>');
    sections.push(lines.join('\n'));
  }

  return sections.join('\n\n');
}

function normalizePrOptions(details?: Stamped[] | PrCommentOptions): PrCommentOptions {
  if (!details) return {};
  return Array.isArray(details) ? { commits: details } : details;
}

function effectiveModelGroup(m: Model, explicit?: 'auto' | 'tool' | 'model'): 'auto' | 'tool' | 'model' {
  if (explicit && explicit !== 'auto') return explicit;
  if (!m.groupAuto) return m.group;
  return 'auto';
}

export interface StampedCommentOptions {
  group?: 'auto' | 'tool' | 'model';
  maxRows?: number;
  baseline?: Model | null;
}

export function prComment(m: Model, id: string, details?: Stamped[] | PrCommentOptions): string {
  const u = m.units.find((x: any) => x.id === id);
  if (!u) return '';
  const opt = normalizePrOptions(details);
  const group = effectiveModelGroup(m, opt.group);
  const lines = Number(u.lines) > 0 ? Number(u.lines) : undefined;
  const report = sharesReport(m, (u.shares ?? []).map((s: any) => [s.contributor, s.share] as [string, number]), lines, group);
  if (!report) return '';
  const commits = opt.commits ?? [];
  const tables = commits.length ? renderCollapsibleTables(commits, m.lang, group, opt.maxRows) : '';
  return tables ? `${report}\n\n${tables}\n` : report;
}

/** 份额 → 富文本战报：首行 `**creditia** · 工具 (模型) 71% · 贡献者 9% · 未确认 20%`，附占比条、基线对比与折叠明细 */
function sharesReport(m: Model, shares: [string, number][], totalLines?: number, group: 'auto' | 'tool' | 'model' = 'auto'): string {
  const contribs = m.raw.contributors ?? [];
  const by = new Map<string, { share: number; isAi: boolean }>();
  const toolOnly = group === 'tool';
  for (const [id, share] of shares) {
    if (share <= 0) continue;
    const c = contribs.find((x: any) => x.id === id);
    const isAi = !!c?.harness && c?.kind !== 'bot';
    const name = c?.harness ? `${nameOf(c.harness, m.lang)}${!toolOnly && c.model ? ` (${modelName(c.model)})` : ''}`
      : id === 'unattributed' || c?.kind === 'unattributed' ? nameOf('unattributed', m.lang)
      : (m.named && c?.name) || nameOf('people', m.lang);
    const prev = by.get(name);
    by.set(name, { share: (prev?.share ?? 0) + share, isAi: prev ? prev.isAi || isAi : isAi });
  }
  const rows: ReportRow[] = [...by]
    .filter(([, v]) => v.share > 0)
    .sort((a, b) => b[1].share - a[1].share)
    .map(([name, v]) => ({
      name,
      pct: v.share * 100,
      ...(totalLines ? { lines: v.share * totalLines } : {}),
      isAi: v.isAi,
    }));
  if (!rows.length) return '';
  const header = `**creditia** · ${rows.map((r) => `${r.name} ${pct0(r.pct)}`).join(' · ')}`;
  return richReport({ header, rows, lang: m.lang, baseline: m, totalLines });
}

/** 一组提交（PR 分支上的）的署名：含这些提交的单元按行数加权。档案里还没有这些提交时返回空串 */
export function commitsComment(m: Model, shas: string[], details?: Stamped[] | PrCommentOptions): string {
  const want = shas.map((s) => s.trim().toLowerCase()).filter((s) => s.length >= 7);
  const hit = (c: string) => want.some((s) => c.startsWith(s) || s.startsWith(c));
  const by = new Map<string, number>();
  let total = 0;
  let hasLines = false;
  for (const u of m.units as any[]) {
    if (!(u.commits ?? []).some((c: string) => hit(String(c).toLowerCase()))) continue;
    const rawLines = Number(u.lines);
    if (rawLines > 0) hasLines = true;
    const lines = rawLines > 0 ? rawLines : 1;
    for (const s of u.shares ?? []) { by.set(s.contributor, (by.get(s.contributor) ?? 0) + s.share * lines); total += s.share * lines; }
  }
  if (!total) return '';
  const opt = normalizePrOptions(details);
  const group = effectiveModelGroup(m, opt.group);
  const report = sharesReport(m, [...by].map(([id, v]): [string, number] => [id, v / total]), hasLines ? Math.round(total) : undefined, group);
  if (!report) return '';
  const commits = opt.commits ?? [];
  const tables = commits.length ? renderCollapsibleTables(commits, m.lang, group, opt.maxRows) : '';
  return tables ? `${report}\n\n${tables}\n` : report;
}

/** 一组提交的盖章汇总：Creditia-Lines 按行数记；只有 Harness 的提交整个算那个工具；没盖章的只计入总数 */
export function stampedShares(cs: Stamped[], group: 'auto' | 'tool' | 'model' = 'auto'): { by: [string, number][]; total: number } {
  const by = new Map<string, number>();
  let total = 0;
  for (const c of cs) {
    const { by: cby, total: ctotal } = commitAttribution(c, group);
    for (const [k, n] of cby) by.set(k, (by.get(k) ?? 0) + n);
    total += ctotal;
  }
  return { by: [...by].sort((a, b) => b[1] - a[1]), total };
}

/** 没有 credits.json 时的 PR 评论 / Release 说明：按提交盖章记下的行数。没有 AI 写的行返回空串 */
export function stampedComment(
  cs: Stamped[],
  lang: 'zh' | 'en',
  groupOrBaseline?: 'auto' | 'tool' | 'model' | Model | StampedCommentOptions | null,
  maxRows = PR_COMMENT_MAX_ROWS,
  baseline?: Model | null,
): string {
  let group: 'auto' | 'tool' | 'model' = 'auto';
  let base: Model | null | undefined = baseline;
  let limit = maxRows;
  if (typeof groupOrBaseline === 'string') {
    group = groupOrBaseline;
  } else if (groupOrBaseline && typeof groupOrBaseline === 'object') {
    if ('raw' in groupOrBaseline) {
      base = groupOrBaseline;
    } else {
      group = groupOrBaseline.group ?? 'auto';
      base = groupOrBaseline.baseline ?? baseline;
      limit = groupOrBaseline.maxRows ?? maxRows;
    }
  }
  const { by, total } = stampedShares(cs, group);
  if (!by.length || !total) return '';
  // 盖章没记到的行：提交时没对上 AI 证据，记「未确认」，让各项加起来是 100%
  const rest = Math.max(0, total - by.reduce((s, [, n]) => s + n, 0));
  const rows: ReportRow[] = [
    ...by.map(([k, n]): ReportRow => ({ name: formatStampKey(k, lang), pct: (n / total) * 100, lines: n, isAi: true })),
    ...(rest > 0 ? [{ name: nameOf('unattributed', lang), pct: (rest / total) * 100, lines: rest, isAi: false }] : []),
  ];
  const header = `**creditia** · ${rows.map((r) => `${r.name} ${pct0(r.pct)}`).join(' · ')}`;
  const summaryNote = lang === 'zh' ? '按提交盖章' : 'from commit stamps';
  const report = richReport({ header, rows, lang, baseline: base, totalLines: total, summaryNote });
  const tables = renderCollapsibleTables(cs, lang, group, limit);
  return tables ? `${report}\n\n${tables}\n` : report;
}

/** shields.io 的 endpoint 徽章：README 里写 `https://img.shields.io/endpoint?url=<这份 JSON 的地址>`，JSON 更新了徽章就跟着变 */
// 仅保留 Simple Icons 真实存在的 slug，避免破图；未收录工具省略 namedLogo 并保留 BRAND 品牌色
export const SHIELDS_LOGO: Record<string, string> = {
  'claude-code': 'claude',
  codex: 'openai',
  cursor: 'cursor',
  gemini: 'googlegemini',
  'gemini-cli': 'googlegemini',
  copilot: 'githubcopilot',
  'github-copilot': 'githubcopilot',
  windsurf: 'windsurf',
  zed: 'zedindustries',
  'github-actions': 'githubactions',
  dependabot: 'dependabot',
  renovate: 'renovate',
  replit: 'replit',
  v0: 'v0',
  warp: 'warp',
  'mistral-vibe': 'mistralai',
  'posit-assistant': 'posit',
};
export function shieldsBadge(shares: [string, number][], lang: 'zh' | 'en', maxItems = 3): object {
  const limit = Number.isFinite(maxItems) && maxItems >= 1 ? Math.floor(maxItems) : 3;
  const active = shares.filter(([, p]) => p > 0);
  const top = active.slice(0, limit);
  const rest = active.length - top.length;
  const tool = top[0]?.[0].split('/')[0] ?? '';
  const name = (k: string) => { const [t, mdl] = k.split('/'); return mdl ? `${nameOf(t, lang)} (${modelName(mdl)})` : nameOf(t, lang); };
  const message = top.length
    ? `${top.map(([k, p]) => `${name(k)} ${pct0(p)}`).join(' · ')}${rest > 0 ? ` · +${rest}` : ''}`
    : lang === 'zh' ? '暂无' : 'none yet';
  return {
    schemaVersion: 1,
    label: lang === 'zh' ? 'AI 参与' : 'written with',
    message,
    color: (BRAND[tool] ?? '#555555').replace('#', ''),
    ...(SHIELDS_LOGO[tool] ? { namedLogo: SHIELDS_LOGO[tool], logoColor: 'white' } : {}),
    cacheSeconds: 3600,
  };
}
/** 从档案：各工具（按当前分组）占全部新增行的比例 */
export const badgeShares = (m: Model): [string, number][] => m.agents.filter((a) => a.kind === 'agent').map((a) => [a.model ? `${a.tool}/${a.model}` : a.tool, a.pct]);
/** 从提交盖章 */
export function stampedBadgeShares(cs: Stamped[]): [string, number][] {
  const { by, total } = stampedShares(cs);
  return total ? by.map(([k, n]) => [k, (n / total) * 100]) : [];
}

/** 把一段署名放进已有的文字（Release 说明、PR 评论）：有标记就换掉标记之间的，没有就接在后面 */
export const RELEASE_START = '<!-- creditia:release -->', RELEASE_END = '<!-- /creditia:release -->';
export function mergeMarked(existing: string, block: string, start = RELEASE_START, end = RELEASE_END): string {
  const wrapped = `${start}\n${block.trim()}\n${end}`;
  const a = existing.indexOf(start), b = existing.indexOf(end);
  if (a >= 0 && b > a) return existing.slice(0, a) + wrapped + existing.slice(b + end.length);
  return existing.trim() ? `${existing.trimEnd()}\n\n${wrapped}\n` : `${wrapped}\n`;
}

/** 嵌入代码 */
export function embedSnippet(piece: string, style: string, src = '/.creditia/credits.json', variant?: string,
  options: { renderer?: 'classic' | 'svg'; lang?: 'zh' | 'en'; group?: 'auto' | 'tool' | 'model'; named?: boolean; sign?: string; transparent?: boolean } = {}): string {
  const escape = (value: unknown) => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
  const { renderer, ...rest } = options;
  const attributes = Object.entries({
    src, piece, style,
    ...(variant ? { variant } : {}),
    ...(renderer ? { renderer } : {}),
    ...rest,
  }).filter(([, value]) => value !== undefined).map(([key, value]) => ` ${key}="${escape(value)}"`).join('');
  return `<script type="module" src="https://cdn.jsdelivr.net/npm/@creditia/embed@0/dist/creditia-card.js"></script>\n<creditia-card${attributes}></creditia-card>\n`;
}

const GRAPHEME = new Intl.Segmenter('und', { granularity: 'grapheme' });
const ZERO_WIDTH = /^[\p{Cc}\p{Cf}\p{Mn}\p{Me}\p{Cs}\u1160-\u11FF\uD7B0-\uD7FF]+$/u;
const EMOJI_WIDE = /\p{Emoji_Presentation}/u;
const EMOJI_VS16 = /[\p{Extended_Pictographic}\u20E3]/u;

function isWideCodePoint(cp: number): boolean {
  return (
    cp >= 0x1100 && (
      cp <= 0x115f ||
      cp === 0x2329 || cp === 0x232a ||
      (cp >= 0x2e80 && cp <= 0x3247 && cp !== 0x303f) ||
      (cp >= 0x3250 && cp <= 0x4dbf) ||
      (cp >= 0x4e00 && cp <= 0xa4c6) ||
      (cp >= 0xa960 && cp <= 0xa97c) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe10 && cp <= 0xfe19) ||
      (cp >= 0xfe30 && cp <= 0xfe6b) ||
      (cp >= 0xff01 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x16fe0 && cp <= 0x16ff1) ||
      (cp >= 0x17000 && cp <= 0x18d08) ||
      (cp >= 0x1aff0 && cp <= 0x1b2fb) ||
      (cp >= 0x1f200 && cp <= 0x1f265) ||
      (cp >= 0x20000 && cp <= 0x3fffd)
    )
  );
}

function graphemeWidth(g: string): number {
  if (!g || ZERO_WIDTH.test(g)) return 0;
  if (!g.includes('\uFE0E') && (EMOJI_WIDE.test(g) || (g.includes('\uFE0F') && EMOJI_VS16.test(g)))) return 2;
  const cp = g.codePointAt(0);
  return cp !== undefined && isWideCodePoint(cp) ? 2 : 1;
}

function* graphemesWithWidth(s: string): Generator<[string, number]> {
  for (const { segment } of GRAPHEME.segment(s)) {
    yield [segment, graphemeWidth(segment)];
  }
}

/** 终端里的显示宽度（按字素簇计算，兼容扩展汉字、韩文、emoji 与组合字符） */
export function cols(s: string): number {
  let n = 0;
  for (const [, w] of graphemesWithWidth(s)) n += w;
  return n;
}

/** 按终端显示宽度安全截断：按字素簇累计宽度，超长时回退并补 `…` */
export function truncCols(s: string, maxCols: number): string {
  if (maxCols <= 0) return '';
  if (cols(s) <= maxCols) return s;
  if (maxCols === 1) return '…';
  let out = '';
  let w = 0;
  for (const [g, gw] of graphemesWithWidth(s)) {
    if (w + gw > maxCols - 1) break;
    out += g;
    w += gw;
  }
  return out + '…';
}

const padCols = (s: string, n: number) => {
  const t = truncCols(s, n);
  return t + ' '.repeat(Math.max(0, n - cols(t)));
};
const padLeft = (s: string, n: number) => ' '.repeat(Math.max(0, n - cols(s))) + s;

const BLOCKS = ['', '▏', '▎', '▍', '▌', '▋', '▊', '▉', '█'];
const SPARK = '▁▂▃▄▅▆▇█';

/** 1/8 分数块进度条：25 格具备 200 级分辨率，单格量化误差 <= 0.25 个百分点 */
export function fracBar(p: number, width = 25): { filled: string; track: string } {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(p) ? p : 0));
  let eighths = Math.round((clamped / 100) * width * 8);
  if (clamped > 0 && eighths === 0) eighths = 1;
  const full = Math.floor(eighths / 8);
  const rem = eighths % 8;
  const filled = '█'.repeat(full) + (rem ? BLOCKS[rem] : '');
  const track = '░'.repeat(Math.max(0, width - full - (rem ? 1 : 0)));
  return { filled, track };
}

/** 工具下的多模型摘要（最多 3 个，超出补 +N）；按模型分组时显示所属工具名 */
export function modelSummary(a: Model['all'][number], max = 3): string {
  if (a.model) return a.toolName;
  if (!a.models.length) return '';
  const head = a.models.slice(0, max).map((x) => x.name).join(' · ');
  return a.models.length > max ? `${head} +${a.models.length - max}` : head;
}

/** 基于 m.days 或 m.weeks 聚合的活跃度 Sparkline；无时间数据时返回空串 */
export function sparkline(m: Model, maxBins = 16): string {
  const src = m.days.length ? m.days : m.weeks;
  if (!src.length) return '';
  const raw = src.map((d) => Object.values(d.by ?? {}).reduce((s, v) => s + (Number(v) > 0 ? Number(v) : 0), 0));
  if (!raw.some((v) => v > 0)) return '';
  let vals = raw;
  if (raw.length > maxBins) {
    vals = Array.from({ length: maxBins }, (_, i) => {
      const a = Math.floor((i * raw.length) / maxBins);
      const b = Math.max(a + 1, Math.floor(((i + 1) * raw.length) / maxBins));
      let sum = 0;
      for (let j = a; j < b; j++) sum += raw[j];
      return sum;
    });
  }
  const max = Math.max(...vals);
  if (max <= 0) return '';
  return vals.map((v) => SPARK[v <= 0 ? 0 : Math.min(7, Math.floor((v / max) * 7.999))]).join('');
}

export interface Seg { text: string; color?: string; dim?: boolean; bold?: boolean }
export interface FetchOptions { compact?: boolean; width?: number }

function resolveBoxWidth(width?: number): number {
  const raw = width ?? (typeof process !== 'undefined' && process.stdout?.columns ? process.stdout.columns : 80);
  return Math.max(64, Math.min(96, Math.floor(raw)));
}

function fitSegs(segs: Seg[], maxCols: number): Seg[] {
  const out: Seg[] = [];
  let used = 0;
  for (const s of segs) {
    if (!s.text) continue;
    const w = cols(s.text);
    if (used + w <= maxCols) {
      out.push(s);
      used += w;
    } else {
      const rem = maxCols - used;
      if (rem > 0) out.push({ ...s, text: truncCols(s.text, rem) });
      break;
    }
  }
  return out;
}

function makeBox(boxW: number) {
  const innerW = boxW - 4;
  const borderW = boxW - 2;
  const top: Seg[] = [{ text: `╭${'─'.repeat(borderW)}╮`, dim: true }];
  const sep: Seg[] = [{ text: `├${'─'.repeat(borderW)}┤`, dim: true }];
  const bot: Seg[] = [{ text: `╰${'─'.repeat(borderW)}╯`, dim: true }];
  const line = (segs: Seg[]): Seg[] => {
    const fitted = fitSegs(segs, innerW);
    const used = fitted.reduce((n, s) => n + cols(s.text), 0);
    const pad = Math.max(0, innerW - used);
    return [{ text: '│ ', dim: true }, ...fitted, ...(pad ? [{ text: ' '.repeat(pad) }] : []), { text: ' │', dim: true }];
  };
  return { innerW, top, sep, bot, line };
}

/** 终端名片（圆角盒框 + 1/8 分数块 + 多模型 + Sparkline + 写法画像，支持 compact 紧凑模式） */
export function fetchSegs(m: Model, view: View = 'tool', opts: FetchOptions = {}): Seg[][] {
  const lines: Seg[][] = [];
  const boxW = resolveBoxWidth(opts.width);
  const nameW = 16;
  const barW = 25;
  const topAgents = m.tools.filter((a) => a.kind === 'agent');
  const topColor = topAgents[0]?.key ?? m.rows.find((a) => a.kind === 'agent')?.key;
  const rangeText = m.range.from || m.range.to ? `${m.range.from} → ${m.range.to}` : '';

  const bar = (name: string, p: number, key?: string): Seg[] => {
    const { filled, track } = fracBar(p, barW);
    return [
      { text: padCols(name, nameW), color: key },
      { text: ' ' },
      ...(filled ? [{ text: filled, color: key }] : []),
      ...(track ? [{ text: track, dim: true }] : []),
      { text: ` ${pct(p).padStart(6)}` },
    ];
  };

  const statsSegs = (): Seg[] => [
    { text: T(m, '提交 ', 'commits '), dim: true }, { text: fmt(m.commits) },
    { text: T(m, '  行 ', '  lines '), dim: true }, { text: fmt(m.linesAdded) },
    ...(m.tokens ? [{ text: T(m, '  token ', '  tokens '), dim: true }, { text: compact(m.tokens) }] : []),
  ];

  const roi: Seg[] = [];
  const pushRoi = (label: string, val: string) => {
    if (roi.length) roi.push({ text: '  ' });
    roi.push({ text: label, dim: true }, { text: val });
  };
  if (m.costUsd !== null) {
    const prefix = m.costSource === 'blended' ? '~' : '';
    pushRoi(T(m, '费用 ', 'cost '), `${prefix}${usd(m.costUsd)}`);
  }
  if (m.acceptanceRate !== null) pushRoi(T(m, '采纳 ', 'accepted '), pct(m.acceptanceRate * 100));
  if (m.humanOverrides > 0) pushRoi(T(m, '覆盖 ', 'overrides '), fmt(m.humanOverrides));
  const hf = handFacts(m);

  if (opts.compact) {
    lines.push([
      { text: '* ', bold: true, color: topColor },
      { text: m.project, bold: true },
      ...(rangeText ? [{ text: `  ${rangeText}`, dim: true }] : []),
    ]);
    if (view === 'contributor') {
      for (const a of m.authors) lines.push(bar(a.name, a.pct), [{ text: `  ${authorParts(a)}`, dim: true }]);
    } else {
      for (const a of m.all) {
        const ms = modelSummary(a);
        lines.push([...bar(a.name, a.pct, a.key), ...(ms ? [{ text: `  ${ms}`, dim: true }] : [])]);
      }
    }
    lines.push(statsSegs());
    if (roi.length) lines.push(roi);
    if (hf.length) lines.push([{ text: T(m, '人  ', 'people  '), dim: true }, { text: hf.map((f) => f.text).join(' · ') }]);
    return lines;
  }

  const box = makeBox(boxW);
  const logoSegs: Seg[] = Array.from({ length: 5 }, (_, i) => {
    const key = topAgents.length ? topAgents[i % topAgents.length].key : undefined;
    return key ? { text: '*', bold: true, color: key } : { text: '*', bold: true, dim: true };
  });
  const persona = resolvePersona(m);
  const spark = sparkline(m);
  const rowPrefixW = nameW + 1 + barW + 1 + 6;
  const modelBudget = Math.max(0, box.innerW - rowPrefixW - 2);

  lines.push(box.top);
  // 标题行：5 瓣 * 徽标 + 项目名 + 右对齐时间范围
  const projMax = Math.max(8, box.innerW - 6 - (rangeText ? cols(rangeText) + 2 : 0));
  const projText = truncCols(m.project, projMax);
  const headerGap = rangeText ? Math.max(2, box.innerW - 6 - cols(projText) - cols(rangeText)) : 0;
  lines.push(box.line([
    ...logoSegs,
    { text: ' ' },
    { text: projText, bold: true },
    ...(rangeText ? [{ text: ' '.repeat(headerGap) }, { text: rangeText, dim: true }] : []),
  ]));
  // 写法画像迷你标签
  lines.push(box.line([{ text: `[${persona.title}]`, dim: true }]));
  lines.push(box.sep);

  if (view === 'contributor') {
    for (const a of m.authors) {
      lines.push(box.line(bar(a.name, a.pct)));
      lines.push(box.line([{ text: `  ${truncCols(authorParts(a), Math.max(4, box.innerW - 2))}`, dim: true }]));
    }
  } else {
    for (const a of m.all) {
      const ms = modelSummary(a);
      lines.push(box.line([
        ...bar(a.name, a.pct, a.key),
        ...(ms && modelBudget > 0 ? [{ text: `  ${truncCols(ms, modelBudget)}`, dim: true }] : []),
      ]));
    }
  }

  lines.push(box.sep);
  const stats = statsSegs();
  const statsW = stats.reduce((n, s) => n + cols(s.text), 0);
  if (spark && statsW + 2 + cols(spark) <= box.innerW) {
    const gap = box.innerW - statsW - cols(spark);
    lines.push(box.line([...stats, { text: ' '.repeat(gap) }, { text: spark, color: topColor, dim: !topColor }]));
  } else {
    lines.push(box.line(stats));
  }
  if (roi.length) {
    lines.push(box.line(roi));
  }
  if (hf.length) {
    lines.push(box.line([{ text: T(m, '人  ', 'people  '), dim: true }, { text: hf.map((f) => f.text).join(' · ') }]));
  }
  lines.push(box.bot);
  return lines;
}

export interface SummaryProject {
  name: string;
  range?: { from?: string; to?: string };
  linesAdded: number;
  costUsd?: number | null;
}

/** 跨项目汇总的项目明细区块（与 fetchSegs 共享列宽、圆角盒框与 compact 选项） */
export function summaryProjectsSegs(projects: SummaryProject[], lang: 'zh' | 'en', opts: FetchOptions = {}): Seg[][] {
  if (!projects.length) return [];
  const boxW = resolveBoxWidth(opts.width);
  const unit = lang === 'zh' ? '行' : 'lines';
  const title = lang === 'zh' ? `项目明细 (${projects.length})` : `Projects (${projects.length})`;
  const dates = projects.map((p) => (p.range?.from || p.range?.to ? `${p.range?.from ?? ''} → ${p.range?.to ?? ''}` : '—'));
  const counts = projects.map((p) => `+${fmt(p.linesAdded)} ${unit}`);
  const costs = projects.map((p) => (typeof p.costUsd === 'number' && Number.isFinite(p.costUsd) ? usd(p.costUsd) : ''));
  const hasCost = costs.some(Boolean);
  const dateW = Math.max(...dates.map(cols));
  const countW = Math.max(...counts.map(cols));
  const costW = hasCost ? Math.max(...costs.map(cols)) : 0;
  const costCols = hasCost ? costW + 2 : 0;

  if (opts.compact) {
    const nameW = Math.max(8, boxW - dateW - countW - costCols - 4);
    const lines: Seg[][] = [[{ text: title, dim: true }]];
    projects.forEach((p, i) => {
      lines.push([
        { text: padCols(p.name, nameW) },
        { text: '  ' },
        { text: padCols(dates[i], dateW), dim: true },
        { text: '  ' },
        { text: padLeft(counts[i], countW) },
        ...(hasCost ? [{ text: '  ' }, { text: padLeft(costs[i], costW), dim: !costs[i] }] : []),
      ]);
    });
    return lines;
  }

  const box = makeBox(boxW);
  const nameW = Math.max(8, box.innerW - dateW - countW - costCols - 4);
  const lines: Seg[][] = [
    box.top,
    box.line([{ text: title, bold: true }]),
    box.sep,
  ];
  projects.forEach((p, i) => {
    lines.push(box.line([
      { text: padCols(p.name, nameW) },
      { text: '  ' },
      { text: padCols(dates[i], dateW), dim: true },
      { text: '  ' },
      { text: padLeft(counts[i], countW) },
      ...(hasCost ? [{ text: '  ' }, { text: padLeft(costs[i], costW), dim: !costs[i] }] : []),
    ]));
  });
  lines.push(box.bot);
  return lines;
}
