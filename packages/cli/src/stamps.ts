import { spawnSync } from 'node:child_process';
import type { Stamped, StampedFile } from '../../render/src/text.ts';

export const PR_COMMENT_MARKER = '<!-- creditia:pr -->';

export function gitRun(cwd: string, args: string[]): { ok: boolean; stdout: string; stderr: string } {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  return {
    ok: r.status === 0,
    stdout: (r.stdout ?? '').trim(),
    stderr: (r.stderr ?? '').trim(),
  };
}

export function gitOut(cwd: string, args: string[]): string {
  const r = gitRun(cwd, args);
  return r.ok ? r.stdout : '';
}

/** 解析 refs/notes/creditia 里的 JSON note（兼容 concatenate 拼接的多段 JSON） */
function parseCreditiaNote(raw: string): { lines?: string; harness?: string; model?: string } | null {
  const s = raw.trim();
  if (!s) return null;
  const notes: any[] = [];
  let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') { if (depth === 0) start = i; depth++; }
    else if (ch === '}') {
      depth--;
      if (depth === 0 && start >= 0) {
        try { notes.push(JSON.parse(s.slice(start, i + 1))); } catch { /* ignore malformed */ }
        start = -1;
      }
    }
  }
  if (!notes.length) return null;
  let total = 0, hasSummary = false;
  const counts = new Map<string, number>();
  const harnesses = new Map<string, string | undefined>();
  for (const n of notes) {
    if (typeof n?.harness === 'string' && n.harness) {
      harnesses.set(n.harness, typeof n.model === 'string' && n.model ? n.model : undefined);
    }
    if (Array.isArray(n?.summary) && n.summary.length === 2 && Array.isArray(n.summary[0]) && typeof n.summary[1] === 'number') {
      hasSummary = true;
      total += n.summary[1];
      for (const pair of n.summary[0]) {
        if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'number') {
          counts.set(pair[0], (counts.get(pair[0]) ?? 0) + pair[1]);
        }
      }
    }
  }
  let lines: string | undefined;
  if (hasSummary) {
    const parts = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, v]) => `${k} ${v}`);
    lines = parts.length ? `${parts.join(', ')} / ${total}` : `/ ${total}`;
  }
  const single = harnesses.size === 1 ? [...harnesses.entries()][0] : undefined;
  return { lines, harness: single?.[0], model: single?.[1] };
}

/** 提交上的盖章（优先读 refs/notes/creditia，回退到提交 trailer）、提交 SHA、提交主题和每个文件的新增行数。walk 为假时 revs 就是那几个提交，否则是一个范围 */
export function stampedOf(repo: string, revs: string[], walk: boolean): Stamped[] {
  if (!revs.length) return [];
  const noteCommits = new Set<string>();
  if (gitOut(repo, ['rev-parse', '--verify', '-q', 'refs/notes/creditia'])) {
    for (const row of gitOut(repo, ['notes', '--ref=refs/notes/creditia', 'list']).split('\n')) {
      const sha = row.trim().split(/\s+/)[1];
      if (sha) noteCommits.add(sha);
    }
  }
  const fmt = '--format=@@@%x00%H%x00%s%x00%(trailers:key=Creditia-Lines,valueonly,separator=%x7C)%x00%(trailers:key=Creditia-Harness,valueonly,separator=%x7C)%x00%(trailers:key=Creditia-Model,valueonly,separator=%x7C)';
  const out = gitOut(repo, ['log', ...(walk ? [] : ['--no-walk=unsorted']), '--no-merges', '--numstat', fmt, '--end-of-options', ...revs]);
  if (!out) return [];
  const cs: Stamped[] = [];
  for (const line of out.split('\n')) {
    if (line.startsWith('@@@\0')) {
      const parts = line.split('\0');
      const sha = parts[1]?.trim() || undefined;
      const subject = parts[2]?.trim() || undefined;
      const pick = (raw?: string) => raw?.split('|')[0]?.trim() || undefined;
      const l = pick(parts[3]);
      const h = pick(parts[4]);
      const m = pick(parts[5]);
      const note = sha && noteCommits.has(sha) ? parseCreditiaNote(gitOut(repo, ['notes', '--ref=refs/notes/creditia', 'show', sha])) : null;
      const files: StampedFile[] = [];
      cs.push({
        sha,
        subject,
        lines: note?.lines ?? l,
        harness: note?.harness ?? h,
        model: note?.model ?? m,
        added: 0,
        files,
      });
    } else if (cs.length) {
      const m = /^(\d+)\t(\d+)\t(.+)$/.exec(line);
      if (m) {
        const added = Number(m[1]);
        const deleted = Number(m[2]);
        const filePath = m[3].trim();
        const cur = cs[cs.length - 1];
        cur.added += added;
        if (!cur.files) cur.files = [];
        cur.files.push({ path: filePath, added, deleted });
      }
    }
  }
  return cs;
}

function hasCommit(repo: string, rev: string): boolean {
  return !!rev && gitRun(repo, ['cat-file', '-e', `${rev}^{commit}`]).ok;
}

function canComputeRange(repo: string, base: string, head: string): boolean {
  if (!hasCommit(repo, base) || !hasCommit(repo, head)) return false;
  return gitRun(repo, ['merge-base', base, head]).ok;
}

export interface FetchRangeOptions {
  remote?: string;
  extraRefs?: string[];
  forkUrl?: string;
  forkRef?: string;
}

/**
 * 在浅克隆（例如 actions/checkout 默认 depth=1）下自动拉取缺失的基准提交和头部提交，
 * 使 `base..head` 或单提交归因能够正常工作，无需用户手动配置 fetch-depth: 0。
 */
export function ensureCommitRange(repo: string, base: string, head: string, opts: FetchRangeOptions = {}): boolean {
  if (base && head && canComputeRange(repo, base, head)) return true;
  if (!base && head && hasCommit(repo, head)) return true;

  const remote = opts.remote ?? 'origin';
  const isShallow = gitOut(repo, ['rev-parse', '--is-shallow-repository']) === 'true';

  const refs = [base, head, ...(opts.extraRefs ?? [])].filter(Boolean);
  for (const ref of refs) {
    if (!hasCommit(repo, ref)) {
      gitRun(repo, ['fetch', '--no-tags', '--filter=blob:none', remote, ref]);
      if (!hasCommit(repo, ref)) {
        gitRun(repo, ['fetch', '--no-tags', remote, ref]);
      }
    }
  }

  if (opts.forkUrl && head && !hasCommit(repo, head)) {
    const forkTarget = opts.forkRef || head;
    gitRun(repo, ['fetch', '--no-tags', opts.forkUrl, forkTarget]);
    if (!hasCommit(repo, head) && forkTarget !== head) {
      gitRun(repo, ['fetch', '--no-tags', opts.forkUrl, head]);
    }
  }

  if (base && head && canComputeRange(repo, base, head)) return true;
  if (!base && head && hasCommit(repo, head)) return true;

  // 若仍因浅克隆历史不足导致 merge-base 失败，逐步加深或解除浅克隆
  if (isShallow) {
    gitRun(repo, ['fetch', '--no-tags', '--deepen=100', remote]);
    if (base && head && canComputeRange(repo, base, head)) return true;
    gitRun(repo, ['fetch', '--no-tags', '--unshallow', remote]);
    if (base && head && canComputeRange(repo, base, head)) return true;
  }

  // 最后尝试拉取远端默认引用后再查
  if (base && !hasCommit(repo, base)) {
    gitRun(repo, ['fetch', '--no-tags', remote, base]);
  }
  if (head && !hasCommit(repo, head)) {
    gitRun(repo, ['fetch', '--no-tags', remote, head]);
  }
  return base && head ? canComputeRange(repo, base, head) : hasCommit(repo, head);
}

/** 列出 base..head 的提交 SHA；若为单提交（例如 squash merge 提交）则回退返回 [head] */
export function rangeShas(repo: string, base: string, head: string, fallbackSha?: string): string[] {
  if (base && head) {
    const out = gitOut(repo, ['log', '--format=%H', '--no-merges', '--end-of-options', `${base}..${head}`]);
    const list = out.split('\n').map((s) => s.trim()).filter(Boolean);
    if (list.length) return list;
  }
  if (fallbackSha && hasCommit(repo, fallbackSha)) return [fallbackSha];
  if (head && hasCommit(repo, head)) return [head];
  return [];
}
