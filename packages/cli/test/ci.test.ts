import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  installGithubCi,
  uninstallGithubCi,
  statusGithubCi,
  installGitlabCi,
  uninstallGitlabCi,
  statusGitlabCi,
  runGithubCi,
  runGitlabCi,
  runLocalCi,
  detectForges,
} from '../src/ci.ts';
import { ensureCommitRange, PR_COMMENT_MARKER } from '../src/stamps.ts';

const bin = path.join(import.meta.dirname, '../src/cli.ts');
const git = (cwd: string, ...a: string[]) => {
  const r = spawnSync(
    'git',
    ['-C', cwd, '-c', 'user.name=Dev', '-c', 'user.email=dev@example.com', '-c', 'commit.gpgsign=false', ...a],
    { encoding: 'utf8' },
  );
  assert.equal(r.status, 0, `git ${a.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
};

function makeStampedRepo() {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-ci-repo-'));
  git(dir, 'init', '-q', '-b', 'main');
  writeFileSync(path.join(dir, 'README.md'), '# demo\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'chore: init');
  const baseSha = git(dir, 'rev-parse', 'HEAD');

  git(dir, 'checkout', '-q', '-b', 'feat/demo');
  mkdirSync(path.join(dir, 'src'), { recursive: true });
  writeFileSync(
    path.join(dir, 'src/a.ts'),
    Array.from({ length: 10 }, (_, i) => `export const a${i} = ${i};`).join('\n') + '\n',
  );
  writeFileSync(
    path.join(dir, 'src/b.ts'),
    Array.from({ length: 10 }, (_, i) => `export const b${i} = ${i};`).join('\n') + '\n',
  );
  git(dir, 'add', '-A');
  git(
    dir,
    'commit',
    '-q',
    '-m',
    'feat: add a & b\n\nCreditia-Lines: claude-code/claude-opus-5-5 15, codex/gpt-5.6-sol 5 / 20',
  );
  const c1 = git(dir, 'rev-parse', 'HEAD');

  writeFileSync(
    path.join(dir, 'src/c.ts'),
    Array.from({ length: 5 }, (_, i) => `export const c${i} = ${i};`).join('\n') + '\n',
  );
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'chore: human tweak');
  const headSha = git(dir, 'rev-parse', 'HEAD');

  return { dir, baseSha, c1, headSha };
}

test('ci github install / status / uninstall generates fork-safe workflows', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-gh-install-'));
  try {
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'remote', 'add', 'origin', 'https://github.com/org/repo.git');
    assert.deepEqual(detectForges(dir), { github: true, gitlab: false, forges: ['github'] });

    const inst = installGithubCi(dir, 'en');
    assert.equal(inst.ok, true);
    const mainWf = readFileSync(path.join(dir, '.github/workflows/creditia.yml'), 'utf8');
    const forkWf = readFileSync(path.join(dir, '.github/workflows/creditia-pr-comment.yml'), 'utf8');
    assert.ok(mainWf.startsWith('# creditia-release'));
    assert.ok(mainWf.includes('types: [opened, synchronize, reopened, closed]'));
    assert.ok(mainWf.includes('actions/upload-artifact@v4'));
    assert.ok(forkWf.includes('workflow_run:'));
    assert.ok(forkWf.includes('actions: read'));
    assert.ok(forkWf.includes('pull.head.sha !== run.head_sha'));
    assert.ok(forkWf.includes('matches.length !== 1'));
    assert.ok(forkWf.includes('pull.head.repo?.id !== run.head_repository.id'));
    assert.ok(forkWf.includes('github-actions[bot]'));
    assert.ok(forkWf.includes("['-p', zipPath, 'pr-comment.json']"));
    assert.ok(mainWf.includes('runner.temp'));
    assert.ok(forkWf.includes('pull-requests: write'));
    assert.ok(!forkWf.includes('actions/checkout'), 'fork commenter must never check out untrusted fork code');

    const st = statusGithubCi(dir, 'en');
    assert.equal(st.data.installed, true);
    assert.equal(st.data.forkSafe, true);

    const un = uninstallGithubCi(dir, 'en');
    assert.equal(un.ok, true);
    assert.equal(existsSync(path.join(dir, '.github/workflows/creditia.yml')), false);
    assert.equal(existsSync(path.join(dir, '.github/workflows/creditia-pr-comment.yml')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ci gitlab install / status / uninstall handles fresh repo and existing .gitlab-ci.yml', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-gl-install-'));
  try {
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'remote', 'add', 'origin', 'git@gitlab.example.com:team/app.git');
    assert.deepEqual(detectForges(dir), { github: false, gitlab: true, forges: ['gitlab'] });

    // Fresh repo writes .gitlab-ci.yml
    const inst = installGitlabCi(dir, 'zh');
    assert.equal(inst.ok, true);
    assert.equal(inst.data.included, false);
    const yml = readFileSync(path.join(dir, '.gitlab-ci.yml'), 'utf8');
    assert.ok(yml.includes('# creditia-gitlab'));
    assert.ok(yml.includes('creditia ci gitlab run'));
    assert.ok(yml.includes('merge_request_event'));
    assert.equal(statusGitlabCi(dir, 'zh').data.installed, true);

    uninstallGitlabCi(dir, 'zh');
    assert.equal(existsSync(path.join(dir, '.gitlab-ci.yml')), false);

    // Existing user-owned .gitlab-ci.yml is preserved; writes .gitlab/creditia.yml
    writeFileSync(path.join(dir, '.gitlab-ci.yml'), 'stages:\n  - test\n');
    const inst2 = installGitlabCi(dir, 'en');
    assert.equal(inst2.ok, true);
    assert.equal(inst2.data.included, true);
    assert.equal(readFileSync(path.join(dir, '.gitlab-ci.yml'), 'utf8'), 'stages:\n  - test\n');
    assert.ok(readFileSync(path.join(dir, '.gitlab/creditia.yml'), 'utf8').includes('creditia ci gitlab run'));
    assert.equal(statusGitlabCi(dir, 'en').data.installed, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ci local renders full offline Markdown with collapsible commit and file tables (CLI)', () => {
  const { dir } = makeStampedRepo();
  try {
    const r = spawnSync(process.execPath, [bin, 'ci', 'local', '--base', 'main', '--repo', dir, '--lang', 'en'], {
      encoding: 'utf8',
      env: { ...process.env, CREDITIA_CORE: '/nonexistent' },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(
      r.stdout.startsWith(
        '**creditia** · Claude Code (Claude Opus 5.5) 60% · Codex (GPT-5.6 Sol) 20% · Unattributed 20%',
      ),
      r.stdout,
    );
    assert.ok(r.stdout.includes('<summary>Commit breakdown (2 commits)</summary>'), r.stdout);
    assert.ok(r.stdout.includes('<summary>File breakdown (3 files)</summary>'), r.stdout);
    assert.ok(
      r.stdout.includes('`src/a.ts`') && r.stdout.includes('`src/b.ts`') && r.stdout.includes('`src/c.ts`'),
      r.stdout,
    );

    // --group tool aggregates by tool name without model
    const toolRes = runLocalCi({ repo: dir, lang: 'zh', group: 'tool', base: 'main', head: 'HEAD' });
    assert.equal(toolRes.ok, true);
    assert.ok(toolRes.message.includes('Claude Code 60% · Codex 20% · 未确认 20%'), toolRes.message);
    assert.ok(toolRes.message.includes('提交明细（2 个提交）'), toolRes.message);
    assert.ok(toolRes.message.includes('文件明细（3 个文件）'), toolRes.message);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('shallow clone auto-fetches missing base and head commits without fetch-depth: 0', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'creditia-shallow-'));
  try {
    const upstream = path.join(root, 'upstream');
    mkdirSync(upstream);
    git(upstream, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(upstream, 'base.txt'), '0\n');
    git(upstream, 'add', '-A');
    git(upstream, 'commit', '-q', '-m', 'base');
    const baseSha = git(upstream, 'rev-parse', 'HEAD');

    writeFileSync(path.join(upstream, 'f1.ts'), 'a\nb\nc\nd\n');
    git(upstream, 'add', '-A');
    git(upstream, 'commit', '-q', '-m', 'feat: f1\n\nCreditia-Lines: claude-code/claude-opus-5-5 4 / 4');

    writeFileSync(path.join(upstream, 'f2.ts'), 'x\ny\n');
    git(upstream, 'add', '-A');
    git(upstream, 'commit', '-q', '-m', 'feat: f2\n\nCreditia-Lines: codex 2 / 2');
    const headSha = git(upstream, 'rev-parse', 'HEAD');

    const shallow = path.join(root, 'shallow');
    spawnSync('git', ['clone', '-q', '--depth=1', `file://${upstream}`, shallow], { encoding: 'utf8' });
    // Before auto-fetch, baseSha is not present in depth=1 clone
    const checkBefore = spawnSync('git', ['-C', shallow, 'cat-file', '-e', `${baseSha}^{commit}`]);
    assert.notEqual(checkBefore.status, 0);

    const ok = ensureCommitRange(shallow, baseSha, headSha);
    assert.equal(ok, true);
    const checkAfter = spawnSync('git', ['-C', shallow, 'merge-base', baseSha, headSha]);
    assert.equal(checkAfter.status, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('ci github run handles same-repo PR idempotent updates, fork PR artifacts, step summary, and merged closed PRs', async () => {
  const { dir, baseSha, headSha } = makeStampedRepo();
  const requests: { method: string; url: string; body?: any }[] = [];
  let comments: { id: number; body: string }[] = [];

  const mockFetch = (async (input: any, init?: any) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(init.body) : undefined;
    requests.push({ method, url, body });
    if (method === 'GET' && url.includes('/comments')) {
      return new Response(JSON.stringify(comments), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (method === 'POST' && url.includes('/comments')) {
      const created = { id: 101, body: body.body, user: { login: 'github-actions[bot]' } };
      comments.push(created);
      return new Response(JSON.stringify(created), { status: 201, headers: { 'Content-Type': 'application/json' } });
    }
    if (method === 'PATCH' && url.includes('/comments/101')) {
      comments[0].body = body.body;
      return new Response(JSON.stringify(comments[0]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;

  try {
    const eventFile = path.join(dir, 'event.json');
    const summaryFile = path.join(dir, 'step-summary.md');

    // 1. Same-repo PR: creates comment + writes GITHUB_STEP_SUMMARY
    writeFileSync(
      eventFile,
      JSON.stringify({
        action: 'opened',
        pull_request: {
          number: 42,
          merged: false,
          base: { sha: baseSha, repo: { full_name: 'org/repo' } },
          head: { sha: headSha, repo: { full_name: 'org/repo' } },
        },
      }),
    );
    const r1 = await runGithubCi({
      repo: dir,
      lang: 'en',
      group: 'auto',
      env: {
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_EVENT_PATH: eventFile,
        GITHUB_REPOSITORY: 'org/repo',
        GITHUB_TOKEN: 'tok',
        GITHUB_STEP_SUMMARY: summaryFile,
      },
      fetchImpl: mockFetch,
    });
    assert.equal(r1.ok, true);
    assert.equal(r1.data.action, 'created');
    assert.equal(r1.data.stepSummary, true);
    assert.ok(readFileSync(summaryFile, 'utf8').includes('Commit breakdown'));
    assert.ok(comments[0].body.startsWith(PR_COMMENT_MARKER));

    // 2. Same-repo PR synchronize: idempotently updates existing comment (PATCH)
    const r2 = await runGithubCi({
      repo: dir,
      lang: 'en',
      group: 'auto',
      env: {
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_EVENT_PATH: eventFile,
        GITHUB_REPOSITORY: 'org/repo',
        GITHUB_TOKEN: 'tok',
        GITHUB_STEP_SUMMARY: summaryFile,
      },
      fetchImpl: mockFetch,
    });
    assert.equal(r2.ok, true);
    assert.equal(r2.data.action, 'updated');
    assert.equal(comments.length, 1);

    // 3. Fork PR: writes sanitized artifact instead of posting directly
    writeFileSync(
      eventFile,
      JSON.stringify({
        action: 'opened',
        pull_request: {
          number: 99,
          merged: false,
          base: { sha: baseSha, repo: { full_name: 'org/repo' } },
          head: { sha: headSha, repo: { full_name: 'contrib/repo' } },
        },
      }),
    );
    const artDir = path.join(dir, 'art');
    const r3 = await runGithubCi({
      repo: dir,
      lang: 'en',
      group: 'auto',
      artifactDir: artDir,
      env: {
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_EVENT_PATH: eventFile,
        GITHUB_REPOSITORY: 'org/repo',
        GITHUB_TOKEN: 'tok',
        GITHUB_STEP_SUMMARY: summaryFile,
      },
      fetchImpl: mockFetch,
    });
    assert.equal(r3.ok, true);
    assert.equal(r3.data.mode, 'artifact');
    assert.equal(r3.data.fork, true);
    const payload = JSON.parse(readFileSync(path.join(artDir, 'pr-comment.json'), 'utf8'));
    assert.equal(payload.pr, 99);
    assert.equal(payload.head, JSON.parse(readFileSync(eventFile, 'utf8')).pull_request.head.sha);
    assert.ok(payload.body.startsWith(PR_COMMENT_MARKER));
    assert.ok(payload.body.includes('File breakdown'));

    // 4. Closed without merge: skipped
    writeFileSync(
      eventFile,
      JSON.stringify({
        action: 'closed',
        pull_request: {
          number: 42,
          merged: false,
          base: { sha: baseSha, repo: { full_name: 'org/repo' } },
          head: { sha: headSha, repo: { full_name: 'org/repo' } },
        },
      }),
    );
    const r4 = await runGithubCi({
      repo: dir,
      lang: 'en',
      group: 'auto',
      env: {
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_EVENT_PATH: eventFile,
        GITHUB_REPOSITORY: 'org/repo',
        GITHUB_TOKEN: 'tok',
      },
      fetchImpl: mockFetch,
    });
    assert.equal(r4.data.skipped, true);

    // 5. Closed & merged: refreshes PR comment
    writeFileSync(
      eventFile,
      JSON.stringify({
        action: 'closed',
        pull_request: {
          number: 42,
          merged: true,
          merge_commit_sha: headSha,
          base: { sha: baseSha, repo: { full_name: 'org/repo' } },
          head: { sha: headSha, repo: { full_name: 'org/repo' } },
        },
      }),
    );
    const r5 = await runGithubCi({
      repo: dir,
      lang: 'en',
      group: 'auto',
      env: {
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_EVENT_PATH: eventFile,
        GITHUB_REPOSITORY: 'org/repo',
        GITHUB_TOKEN: 'tok',
      },
      fetchImpl: mockFetch,
    });
    assert.equal(r5.ok, true);
    assert.equal(r5.data.merged, true);
    assert.equal(r5.data.action, 'updated');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ci gitlab run posts and updates a single MR note via GitLab API including cross-project fork MRs', async () => {
  const { dir, baseSha, headSha } = makeStampedRepo();
  const notes: { id: number; body: string }[] = [];
  const seenUrls: string[] = [];

  const server = createServer((req, res) => {
    const url = req.url ?? '';
    seenUrls.push(`${req.method} ${url}`);
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'GET' && url.includes('/merge_requests/7/notes')) {
        res.end(JSON.stringify(notes));
      } else if (req.method === 'POST' && url.includes('/merge_requests/7/notes')) {
        const body = JSON.parse(raw);
        const created = { id: 501, body: body.body };
        notes.push(created);
        res.statusCode = 201;
        res.end(JSON.stringify(created));
      } else if (req.method === 'PUT' && url.includes('/merge_requests/7/notes/501')) {
        const body = JSON.parse(raw);
        notes[0].body = body.body;
        res.end(JSON.stringify(notes[0]));
      } else {
        res.statusCode = 404;
        res.end('{}');
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const apiBase = `http://127.0.0.1:${addr.port}/api/v4`;

  try {
    const env = {
      CI_API_V4_URL: apiBase,
      CI_PROJECT_ID: '999',
      CI_MERGE_REQUEST_SOURCE_PROJECT_ID: '888',
      CI_MERGE_REQUEST_TARGET_PROJECT_ID: '123',
      CI_MERGE_REQUEST_IID: '7',
      CI_MERGE_REQUEST_DIFF_BASE_SHA: baseSha,
      CI_COMMIT_SHA: headSha,
      CREDITIA_GITLAB_TOKEN: 'glpat-test',
    };

    const first = await runGitlabCi({ repo: dir, lang: 'en', group: 'auto', env });
    assert.equal(first.ok, true, first.message);
    assert.equal(first.data.action, 'created');
    assert.equal(first.data.fork, true);
    assert.equal(first.data.projectId, '123');
    assert.equal(notes.length, 1);
    assert.ok(notes[0].body.startsWith(PR_COMMENT_MARKER));
    assert.ok(notes[0].body.includes('Commit breakdown'));
    assert.ok(notes[0].body.includes('File breakdown'));
    assert.ok(seenUrls.some((u) => u.includes('/projects/123/merge_requests/7/notes')));

    // Second run updates the same note idempotently
    const second = await runGitlabCi({ repo: dir, lang: 'zh', group: 'tool', env });
    assert.equal(second.ok, true, second.message);
    assert.equal(second.data.action, 'updated');
    assert.equal(notes.length, 1);
    assert.ok(notes[0].body.includes('提交明细'));
    assert.ok(notes[0].body.includes('文件明细'));
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
