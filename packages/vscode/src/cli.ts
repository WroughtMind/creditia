import { spawn, type ChildProcess } from 'node:child_process';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { BlameRunResult, FileBlameResult } from './types.ts';

export interface GitFileContext {
  repoRoot: string;
  head: string;
  relPath: string;
  mtimeMs: number;
}

export interface RunnerOptions {
  binaryPath?: string;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
}

interface ExecResult {
  code: number | null;
  stdout: string;
  stderr: string;
  error?: NodeJS.ErrnoException;
  cancelled?: boolean;
  timedOut?: boolean;
}

function runProcess(
  command: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
  signal?: AbortSignal,
  env?: NodeJS.ProcessEnv,
): Promise<ExecResult> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({ code: null, stdout: '', stderr: '', cancelled: true });
      return;
    }

    let child: ChildProcess;
    try {
      child = spawn(command, args, {
        cwd,
        env: env ?? process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err) {
      resolve({ code: null, stdout: '', stderr: '', error: err as NodeJS.ErrnoException });
      return;
    }

    let stdout = '';
    let stderr = '';
    let settled = false;
    let cancelled = false;
    let timedOut = false;

    const killChild = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        // already exited
      }
      const forceTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // already exited
        }
      }, 1500);
      forceTimer.unref?.();
    };

    const onAbort = () => {
      cancelled = true;
      killChild();
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      killChild();
    }, timeoutMs);
    timer.unref?.();

    const finish = (result: ExecResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(result);
    };

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk;
    });

    child.on('error', (error: NodeJS.ErrnoException) => {
      finish({ code: null, stdout, stderr, error, cancelled, timedOut });
    });

    child.on('close', (code) => {
      finish({ code, stdout, stderr, cancelled, timedOut });
    });
  });
}

export async function resolveGitContext(
  filePath: string,
  signal?: AbortSignal,
  timeoutMs = 5000,
): Promise<
  { ok: true; ctx: GitFileContext } | { ok: false; kind: 'not_git_repo' | 'cancelled' | 'error'; message: string }
> {
  const dir = path.dirname(filePath);

  const topRes = await runProcess('git', ['-C', dir, 'rev-parse', '--show-toplevel'], dir, timeoutMs, signal);
  if (topRes.cancelled) {
    return { ok: false, kind: 'cancelled', message: 'Cancelled' };
  }
  if (topRes.error || topRes.code !== 0 || !topRes.stdout.trim()) {
    return { ok: false, kind: 'not_git_repo', message: topRes.stderr.trim() || 'Not inside a git repository' };
  }
  const repoRoot = topRes.stdout.trim();

  const headRes = await runProcess('git', ['-C', repoRoot, 'rev-parse', 'HEAD'], repoRoot, timeoutMs, signal);
  if (headRes.cancelled) {
    return { ok: false, kind: 'cancelled', message: 'Cancelled' };
  }
  if (headRes.error || headRes.code !== 0 || !headRes.stdout.trim()) {
    return { ok: false, kind: 'not_git_repo', message: headRes.stderr.trim() || 'Repository has no HEAD commit' };
  }
  const head = headRes.stdout.trim();

  let mtimeMs = 0;
  try {
    const st = await stat(filePath);
    mtimeMs = st.mtimeMs;
  } catch {
    mtimeMs = 0;
  }

  const relPath = path.relative(repoRoot, filePath).split(path.sep).join('/');
  return {
    ok: true,
    ctx: { repoRoot, head, relPath, mtimeMs },
  };
}

export function candidateBinaries(configuredBinaryPath?: string): string[] {
  const trimmed = configuredBinaryPath?.trim();
  if (trimmed) {
    return [trimmed];
  }
  return ['creditia-core', 'creditia'];
}

export async function runFileBlame(
  ctx: GitFileContext,
  options: RunnerOptions = {},
  signal?: AbortSignal,
): Promise<BlameRunResult> {
  const timeoutMs = options.timeoutMs ?? 15000;
  const binaries = candidateBinaries(options.binaryPath);
  let lastError: BlameRunResult = {
    ok: false,
    kind: 'not_installed',
    message: 'creditia CLI not found on PATH',
  };

  for (const bin of binaries) {
    const args = ['blame', ctx.relPath, '--json', '--repo', ctx.repoRoot];
    const res = await runProcess(bin, args, ctx.repoRoot, timeoutMs, signal, options.env);

    if (res.cancelled) {
      return { ok: false, kind: 'cancelled', message: 'Blame cancelled' };
    }
    if (res.timedOut) {
      return { ok: false, kind: 'timeout', message: `Creditia blame timed out after ${timeoutMs}ms` };
    }
    if (res.error) {
      if (res.error.code === 'ENOENT') {
        lastError = {
          ok: false,
          kind: 'not_installed',
          message: `Executable not found: ${bin}`,
        };
        continue;
      }
      return {
        ok: false,
        kind: 'error',
        message: res.error.message,
      };
    }

    if (res.code !== 0) {
      const combined = `${res.stderr}\n${res.stdout}`.trim();
      if (/not a git repository|不是 git 仓库/i.test(combined)) {
        return { ok: false, kind: 'not_git_repo', message: combined };
      }
      if (/not found:|没找到/i.test(combined)) {
        return { ok: false, kind: 'not_tracked', message: combined };
      }
      return {
        ok: false,
        kind: 'error',
        message: combined || `creditia exited with code ${res.code}`,
      };
    }

    try {
      const parsed = JSON.parse(res.stdout) as FileBlameResult;
      if (!parsed || !Array.isArray(parsed.lines)) {
        return {
          ok: false,
          kind: 'error',
          message: 'Unexpected blame JSON payload (missing lines array)',
        };
      }
      return { ok: true, data: parsed, repoRoot: ctx.repoRoot };
    } catch (err) {
      return {
        ok: false,
        kind: 'error',
        message: `Failed to parse blame JSON: ${(err as Error).message}`,
      };
    }
  }

  return lastError;
}
