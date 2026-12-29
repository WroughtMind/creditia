import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildModel as buildTextModel } from '../../render/src/data.ts';
import { commitsComment, sanitizeMarkdown, stampedComment, type Stamped } from '../../render/src/text.ts';
import { ensureCommitRange, gitOut, gitRun, PR_COMMENT_MARKER, rangeShas, stampedOf } from './stamps.ts';

export const GITHUB_WORKFLOW_MARK = '# creditia-release';
export const GITLAB_CI_MARK = '# creditia-gitlab';

export interface CiOptions {
  repo: string;
  lang: 'zh' | 'en';
  group: 'auto' | 'tool' | 'model';
  creditsPath?: string;
  base?: string;
  head?: string;
  out?: string;
  artifactDir?: string;
  json?: boolean;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

export interface CiResult {
  ok: boolean;
  data: Record<string, unknown>;
  message: string;
}

const L = (lang: 'zh' | 'en', zh: string, en: string) => (lang === 'en' ? en : zh);

export function detectForges(repo: string): { github: boolean; gitlab: boolean; forges: ('github' | 'gitlab')[] } {
  const remotes = gitOut(repo, ['remote', '-v']).toLowerCase();
  const github = remotes.includes('github.com');
  const gitlab = remotes.includes('gitlab.com') || /[:/@]gitlab\./.test(remotes);
  const forges: ('github' | 'gitlab')[] = [];
  if (github) forges.push('github');
  if (gitlab) forges.push('gitlab');
  return { github, gitlab, forges };
}

export function githubWorkflowPath(repo: string): string {
  return path.join(repo, '.github/workflows/creditia.yml');
}

export function githubForkWorkflowPath(repo: string): string {
  return path.join(repo, '.github/workflows/creditia-pr-comment.yml');
}

export function gitlabCiPath(repo: string): string {
  return path.join(repo, '.gitlab-ci.yml');
}

export function gitlabIncludePath(repo: string): string {
  return path.join(repo, '.gitlab/creditia.yml');
}

export function githubWorkflowYaml(lang: 'zh' | 'en'): string {
  const head =
    lang === 'en'
      ? '# Written by `creditia ci github install` (alias: `creditia release install`); remove with `creditia ci github uninstall`.\n# Comments attribution on pull requests (including fork PRs via artifact handoff) and updates release notes.\n# CI has no agent logs: it reads commit stamps (`creditia hook install`) or credits.json if present.'
      : '# 由 `creditia ci github install`（别名 `creditia release install`）写入；卸载请运行 `creditia ci github uninstall`。\n# 在 Pull Request 上发表富文本归因评论（Fork PR 通过安全产物交接发布），发 Release 时更新版本说明。\n# CI 里没有本地 agent 日志：仅读取提交尾标（`creditia hook install`）或仓库里的 credits.json。';
  return `${GITHUB_WORKFLOW_MARK}
${head}
name: creditia
on:
  pull_request:
    types: [opened, synchronize, reopened, closed]
  release:
    types: [published]
permissions:
  contents: write
  pull-requests: write
jobs:
  credits:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: WroughtMind/creditia@main
        with:
          release-notes: true
          pr-comment: true
          lang: ${lang}
          pr-artifact-dir: \${{ runner.temp }}/creditia-ci-artifact
      - name: Upload fork PR attribution artifact
        if: \${{ github.event_name == 'pull_request' }}
        uses: actions/upload-artifact@v4
        with:
          name: creditia-pr-comment
          path: \${{ runner.temp }}/creditia-ci-artifact/pr-comment.json
          if-no-files-found: ignore
          retention-days: 1
`;
}

export function githubForkCommentWorkflowYaml(lang: 'zh' | 'en'): string {
  const head =
    lang === 'en'
      ? '# Written by `creditia ci github install`.\n# Fork-safe PR commenter: runs on workflow_run without checking out untrusted fork code.'
      : '# 由 `creditia ci github install` 写入。\n# Fork 安全的 PR 评论发布器：仅在 workflow_run 中读取产物，绝不检出不受信任的 Fork 代码。';
  return `${GITHUB_WORKFLOW_MARK}
${head}
name: creditia-pr-comment
on:
  workflow_run:
    workflows: ["creditia"]
    types: [completed]
permissions:
  actions: read
  pull-requests: write
jobs:
  comment:
    if: \${{ github.event.workflow_run.event == 'pull_request' && github.event.workflow_run.conclusion == 'success' }}
    runs-on: ubuntu-latest
    steps:
      - name: Publish sanitized PR attribution comment from artifact
        uses: actions/github-script@v7
        with:
          script: |
            const { owner, repo } = context.repo;
            const run = context.payload.workflow_run;
            if (run.path !== '.github/workflows/creditia.yml' || !run.head_repository?.id || !run.head_sha || !run.head_branch) return;
            const artifacts = await github.rest.actions.listWorkflowRunArtifacts({ owner, repo, run_id: run.id });
            const art = artifacts.data.artifacts.find((a) => a.name === 'creditia-pr-comment' && !a.expired);
            if (!art || art.size_in_bytes > 262144) return;
            const dl = await github.rest.actions.downloadArtifact({ owner, repo, artifact_id: art.id, archive_format: 'zip' });
            const fs = require('node:fs');
            const path = require('node:path');
            const { execFileSync } = require('node:child_process');
            const tmp = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || '/tmp', 'creditia-art-'));
            let payload;
            try {
              const zipPath = path.join(tmp, 'artifact.zip');
              fs.writeFileSync(zipPath, Buffer.from(dl.data));
              const raw = execFileSync('unzip', ['-p', zipPath, 'pr-comment.json'], { maxBuffer: 262144, timeout: 5000 });
              payload = JSON.parse(raw.toString('utf8'));
            } finally {
              fs.rmSync(tmp, { recursive: true, force: true });
            }
            const prNumber = payload.pr;
            if (!Number.isSafeInteger(prNumber) || prNumber <= 0) return;
            const { data: pull } = await github.rest.pulls.get({ owner, repo, pull_number: prNumber });
            if (pull.base.repo.id !== context.payload.repository.id || pull.head.repo?.id !== run.head_repository.id ||
                pull.head.sha !== run.head_sha || pull.head.ref !== run.head_branch || payload.head !== run.head_sha) return;
            const linked = run.pull_requests || [];
            if (linked.length) {
              if (!linked.some((pr) => pr.number === prNumber)) return;
            } else {
              // Fork runs can omit pull_requests. Require a unique open PR on the exact branch.
              const head = pull.head.repo.owner.login + ':' + run.head_branch;
              const { data: matches } = await github.rest.pulls.list({ owner, repo, state: 'open', head, per_page: 2 });
              if (matches.length !== 1 || matches[0].number !== prNumber) return;
            }
            const marker = '<!-- creditia:pr -->';
            if (typeof payload.body !== 'string' || !payload.body.startsWith(marker) || payload.body.length > 50000) return;
            // Render untrusted attribution as literal text, including links and mentions.
            const content = payload.body.slice(marker.length).trim().replace(/\\r\\n?/g, '\\n');
            if (!content) return;
            const body = marker + '\\n**Creditia**\\n\\n    ' + content.split('\\n').join('\\n    ');
            if (body.length > 65000) return;
            const comments = await github.paginate(github.rest.issues.listComments, { owner, repo, issue_number: prNumber, per_page: 100 });
            const existing = comments.find((c) => c.user?.login === 'github-actions[bot]' && typeof c.body === 'string' && c.body.startsWith(marker));
            if (existing) {
              await github.rest.issues.updateComment({ owner, repo, comment_id: existing.id, body });
            } else {
              await github.rest.issues.createComment({ owner, repo, issue_number: prNumber, body });
            }
`;
}

export function gitlabCiYaml(lang: 'zh' | 'en'): string {
  const head =
    lang === 'en'
      ? '# Written by `creditia ci gitlab install`; remove with `creditia ci gitlab uninstall`.\n# Runs on Merge Request pipelines and merge events to post/update a single attribution note.\n# Set CREDITIA_GITLAB_TOKEN (or GITLAB_TOKEN) with api scope in CI/CD variables to comment on MRs.'
      : '# 由 `creditia ci gitlab install` 写入；卸载请运行 `creditia ci gitlab uninstall`。\n# 在 Merge Request 流水线及合并事件中运行，幂等地发布或更新单条归因批注。\n# 请在 GitLab CI/CD 变量中配置具备 api 权限的 CREDITIA_GITLAB_TOKEN（或 GITLAB_TOKEN）。';
  return `${GITLAB_CI_MARK}
${head}
creditia:attribution:
  image: node:24-slim
  stage: test
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
    - if: '$CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH && $CI_PIPELINE_SOURCE == "push"'
  script:
    - npx --yes creditia ci gitlab run --lang ${lang}
`;
}

export function installGithubCi(repo: string, lang: 'zh' | 'en'): CiResult {
  const wf = githubWorkflowPath(repo);
  const forkWf = githubForkWorkflowPath(repo);
  for (const p of [wf, forkWf]) {
    if (existsSync(p) && !readFileSync(p, 'utf8').includes(GITHUB_WORKFLOW_MARK)) {
      const msg = L(
        lang,
        `${p} 已存在且不是 creditia 写入的；未覆盖`,
        `${p} already exists and wasn't written by creditia; left it alone`,
      );
      return { ok: false, data: { error: msg, path: p }, message: msg };
    }
  }
  mkdirSync(path.dirname(wf), { recursive: true });
  writeFileSync(wf, githubWorkflowYaml(lang));
  writeFileSync(forkWf, githubForkCommentWorkflowYaml(lang));
  const msg = L(
    lang,
    `已写入 ${wf} 和 ${forkWf}\n提交并推送后即可在同仓库 PR 与 Fork PR 上安全发布富文本归因评论。`,
    `Wrote ${wf} and ${forkWf}\nCommit and push them to enable fork-safe rich PR attribution comments.`,
  );
  return {
    ok: true,
    data: { installed: true, paths: [wf, forkWf], path: wf, forkWorkflowPath: forkWf, summary: msg },
    message: msg,
  };
}

export function uninstallGithubCi(repo: string, lang: 'zh' | 'en'): CiResult {
  const wf = githubWorkflowPath(repo);
  const forkWf = githubForkWorkflowPath(repo);
  const removed: string[] = [];
  for (const p of [wf, forkWf]) {
    if (existsSync(p) && readFileSync(p, 'utf8').includes(GITHUB_WORKFLOW_MARK)) {
      rmSync(p);
      removed.push(p);
    }
  }
  const msg = removed.length
    ? L(lang, `已删除 ${removed.join('、')}（提交后生效）`, `Removed ${removed.join(', ')} (commit to apply)`)
    : L(
        lang,
        '没有安装 GitHub Actions 工作流，无需删除',
        'GitHub Actions workflow is not installed; nothing to remove',
      );
  return { ok: true, data: { installed: false, removed, path: wf, summary: msg }, message: msg };
}

export function statusGithubCi(repo: string, lang: 'zh' | 'en'): CiResult {
  const wf = githubWorkflowPath(repo);
  const forkWf = githubForkWorkflowPath(repo);
  const installed = existsSync(wf) && readFileSync(wf, 'utf8').includes(GITHUB_WORKFLOW_MARK);
  const forkSafe = existsSync(forkWf) && readFileSync(forkWf, 'utf8').includes(GITHUB_WORKFLOW_MARK);
  const { github } = detectForges(repo);
  const msg = installed
    ? L(
        lang,
        `已安装：${wf}${forkSafe ? `（含 Fork 安全工作流 ${forkWf}）` : ''}`,
        `installed: ${wf}${forkSafe ? ` (with fork-safe workflow ${forkWf})` : ''}`,
      )
    : L(lang, '未安装 GitHub Actions 工作流', 'GitHub Actions workflow not installed');
  return {
    ok: true,
    data: { installed, forkSafe, github, path: wf, forkWorkflowPath: forkWf, summary: msg },
    message: msg,
  };
}

export function installGitlabCi(repo: string, lang: 'zh' | 'en'): CiResult {
  const mainPath = gitlabCiPath(repo);
  const incPath = gitlabIncludePath(repo);
  let target = mainPath;
  let included = false;
  if (existsSync(mainPath) && !readFileSync(mainPath, 'utf8').includes(GITLAB_CI_MARK)) {
    if (existsSync(incPath) && !readFileSync(incPath, 'utf8').includes(GITLAB_CI_MARK)) {
      const msg = L(
        lang,
        `${incPath} 已存在且不是 creditia 写入的；未覆盖`,
        `${incPath} already exists and wasn't written by creditia; left it alone`,
      );
      return { ok: false, data: { error: msg, path: incPath }, message: msg };
    }
    target = incPath;
    included = true;
  }
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, gitlabCiYaml(lang));
  const hint = included
    ? L(
        lang,
        `\n检测到已有 .gitlab-ci.yml，已写入独立模板。请在 .gitlab-ci.yml 中添加：\ninclude:\n  - local: '.gitlab/creditia.yml'`,
        `\nExisting .gitlab-ci.yml detected; wrote standalone template. Add to .gitlab-ci.yml:\ninclude:\n  - local: '.gitlab/creditia.yml'`,
      )
    : '';
  const msg = L(
    lang,
    `已写入 ${target}\n提交并推送后即可在 GitLab Merge Request 流水线上自动发布归因批注。${hint}`,
    `Wrote ${target}\nCommit and push it to enable GitLab Merge Request attribution notes.${hint}`,
  );
  return { ok: true, data: { installed: true, path: target, included, summary: msg }, message: msg };
}

export function uninstallGitlabCi(repo: string, lang: 'zh' | 'en'): CiResult {
  const removed: string[] = [];
  for (const p of [gitlabCiPath(repo), gitlabIncludePath(repo)]) {
    if (existsSync(p) && readFileSync(p, 'utf8').includes(GITLAB_CI_MARK)) {
      rmSync(p);
      removed.push(p);
    }
  }
  const msg = removed.length
    ? L(lang, `已删除 ${removed.join('、')}（提交后生效）`, `Removed ${removed.join(', ')} (commit to apply)`)
    : L(lang, '没有安装 GitLab CI 模板，无需删除', 'GitLab CI template is not installed; nothing to remove');
  return { ok: true, data: { installed: false, removed, summary: msg }, message: msg };
}

export function statusGitlabCi(repo: string, lang: 'zh' | 'en'): CiResult {
  const mainInstalled =
    existsSync(gitlabCiPath(repo)) && readFileSync(gitlabCiPath(repo), 'utf8').includes(GITLAB_CI_MARK);
  const incInstalled =
    existsSync(gitlabIncludePath(repo)) && readFileSync(gitlabIncludePath(repo), 'utf8').includes(GITLAB_CI_MARK);
  const installed = mainInstalled || incInstalled;
  const activePath = mainInstalled ? gitlabCiPath(repo) : incInstalled ? gitlabIncludePath(repo) : gitlabCiPath(repo);
  const { gitlab } = detectForges(repo);
  const msg = installed
    ? L(lang, `已安装：${activePath}`, `installed: ${activePath}`)
    : L(lang, '未安装 GitLab CI 模板', 'GitLab CI template not installed');
  return { ok: true, data: { installed, gitlab, path: activePath, summary: msg }, message: msg };
}

function loadExistingCredits(repo: string, explicit?: string): any | null {
  const candidate = [
    explicit && path.resolve(explicit),
    path.join(repo, '.creditia/credits.json'),
    path.join(repo, 'credits.json'),
  ].find((p) => p && existsSync(p));
  return candidate ? JSON.parse(readFileSync(candidate, 'utf8')) : null;
}

export function renderAttributionForCommits(
  repo: string,
  shas: string[],
  lang: 'zh' | 'en',
  group: 'auto' | 'tool' | 'model',
  creditsPath?: string,
): { markdown: string; commits: Stamped[] } {
  const stamped = stampedOf(repo, shas, false);
  const raw = loadExistingCredits(repo, creditsPath);
  if (raw) {
    const tm = buildTextModel(raw, { lang, named: true, group, sign: '' });
    const fromCredits = commitsComment(tm, shas, { commits: stamped, group });
    if (fromCredits) return { markdown: sanitizeMarkdown(fromCredits), commits: stamped };
  }
  const fromStamps = stampedComment(stamped, lang, group);
  return { markdown: fromStamps ? sanitizeMarkdown(fromStamps) : '', commits: stamped };
}

function detectDefaultBase(repo: string, head: string): string {
  for (const cand of ['origin/main', 'main', 'origin/master', 'master']) {
    if (gitRun(repo, ['rev-parse', '--verify', '-q', cand]).ok) {
      const mb = gitOut(repo, ['merge-base', cand, head]);
      if (mb && mb !== gitOut(repo, ['rev-parse', head])) return cand;
    }
  }
  const root = gitOut(repo, ['rev-list', '--max-parents=0', head]).split('\n')[0]?.trim();
  return root || '';
}

/** `creditia ci local`：离线预览分支范围的富文本 PR 归因摘要 */
export function runLocalCi(opts: CiOptions): CiResult {
  const head = opts.head || 'HEAD';
  const base = opts.base || detectDefaultBase(opts.repo, head);
  let shas: string[] = [];
  if (base) {
    shas = rangeShas(opts.repo, base, head);
    // 若 base 就是根提交本身（单分支测试），包含根提交
    if (!shas.length && gitRun(opts.repo, ['rev-parse', '--verify', '-q', head]).ok) {
      const out = gitOut(opts.repo, ['log', '--format=%H', '--no-merges', head]);
      shas = out
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  } else {
    const out = gitOut(opts.repo, ['log', '--format=%H', '--no-merges', head]);
    shas = out
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const { markdown, commits } = renderAttributionForCommits(opts.repo, shas, opts.lang, opts.group, opts.creditsPath);
  if (!markdown) {
    const msg = L(
      opts.lang,
      `在范围 ${base ? `${base}..${head}` : head}（${shas.length} 个提交）中没有找到 credits.json 记录或提交盖章。`,
      `No credits.json entries or commit stamps found in ${base ? `${base}..${head}` : head} (${shas.length} commits).`,
    );
    return { ok: true, data: { base, head, commits: shas.length, markdown: '', summary: msg }, message: msg };
  }
  if (opts.out) {
    mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
    writeFileSync(opts.out, markdown);
  }
  return {
    ok: true,
    data: { base, head, commits: commits.length, markdown, summary: markdown },
    message: markdown,
  };
}

function appendStepSummary(env: Record<string, string | undefined>, markdown: string): boolean {
  const summaryFile = env.GITHUB_STEP_SUMMARY;
  if (!summaryFile || !markdown.trim()) return false;
  mkdirSync(path.dirname(path.resolve(summaryFile)), { recursive: true });
  appendFileSync(summaryFile, `\n${markdown.trim()}\n`);
  return true;
}

async function upsertGitHubPrComment(
  apiBase: string,
  repoFull: string,
  prNumber: number,
  body: string,
  token: string,
  fetchImpl: typeof fetch,
): Promise<{ ok: boolean; status: number; action?: 'created' | 'updated'; id?: number; error?: string }> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'User-Agent': 'creditia-ci',
    'Content-Type': 'application/json',
  };
  const listRes = await fetchImpl(`${apiBase}/repos/${repoFull}/issues/${prNumber}/comments?per_page=100`, { headers });
  if (!listRes.ok) return { ok: false, status: listRes.status, error: await listRes.text() };
  const comments = (await listRes.json()) as { id: number; body?: string; user?: { login?: string } }[];
  const existing = comments.find(
    (c) =>
      c.user?.login === 'github-actions[bot]' && typeof c.body === 'string' && c.body.startsWith(PR_COMMENT_MARKER),
  );
  if (existing) {
    const patchRes = await fetchImpl(`${apiBase}/repos/${repoFull}/issues/comments/${existing.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ body }),
    });
    if (!patchRes.ok) return { ok: false, status: patchRes.status, error: await patchRes.text() };
    return { ok: true, status: patchRes.status, action: 'updated', id: existing.id };
  }
  const postRes = await fetchImpl(`${apiBase}/repos/${repoFull}/issues/${prNumber}/comments`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ body }),
  });
  if (!postRes.ok) return { ok: false, status: postRes.status, error: await postRes.text() };
  const created = (await postRes.json()) as { id?: number };
  return { ok: true, status: postRes.status, action: 'created', id: created.id };
}

/** `creditia ci github run`：处理同仓库 PR、Fork PR（写产物+Step Summary）、浅克隆自动拉取以及 PR closed（merged）事件 */
export async function runGithubCi(opts: CiOptions): Promise<CiResult> {
  const env = opts.env ?? process.env;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const eventName = env.GITHUB_EVENT_NAME ?? '';
  const eventPath = env.GITHUB_EVENT_PATH;
  const event = eventPath && existsSync(eventPath) ? JSON.parse(readFileSync(eventPath, 'utf8')) : {};
  const pr = event.pull_request;

  if (eventName !== 'pull_request' || !pr) {
    const msg = L(
      opts.lang,
      `跳过非 pull_request 事件（${eventName || 'unknown'}）`,
      `Skipping non-pull_request event (${eventName || 'unknown'})`,
    );
    return { ok: true, data: { skipped: true, event: eventName, summary: msg }, message: msg };
  }

  const action = String(event.action ?? '');
  if (action === 'closed' && !pr.merged) {
    const msg = L(
      opts.lang,
      `PR #${pr.number} 已关闭但未合并，跳过归因更新`,
      `PR #${pr.number} closed without merging; skipping attribution update`,
    );
    return { ok: true, data: { skipped: true, action, merged: false, pr: pr.number, summary: msg }, message: msg };
  }

  const prNumber = Number(pr.number);
  const baseSha = String(pr.base?.sha ?? opts.base ?? '');
  const headSha = String(pr.head?.sha ?? opts.head ?? '');
  const mergeSha = pr.merged && pr.merge_commit_sha ? String(pr.merge_commit_sha) : undefined;
  const baseRepo = String(pr.base?.repo?.full_name ?? env.GITHUB_REPOSITORY ?? '');
  const headRepo = String(pr.head?.repo?.full_name ?? baseRepo);
  const isFork = !!headRepo && !!baseRepo && headRepo.toLowerCase() !== baseRepo.toLowerCase();
  const forkUrl = isFork ? String(pr.head?.repo?.clone_url ?? '') : undefined;

  ensureCommitRange(opts.repo, baseSha, headSha, {
    extraRefs: [...(prNumber ? [`pull/${prNumber}/head`] : []), ...(mergeSha ? [mergeSha] : [])],
    forkUrl: forkUrl || undefined,
    forkRef: pr.head?.ref ? String(pr.head.ref) : undefined,
  });

  const shas = rangeShas(opts.repo, baseSha, headSha, mergeSha);
  const { markdown } = renderAttributionForCommits(opts.repo, shas, opts.lang, opts.group, opts.creditsPath);
  if (!markdown) {
    const msg = L(
      opts.lang,
      `PR #${prNumber} 的提交既不在 credits.json 中也没有提交盖章。`,
      `PR #${prNumber} commits are neither in credits.json nor stamped.`,
    );
    return { ok: true, data: { skipped: true, pr: prNumber, commits: shas.length, summary: msg }, message: msg };
  }

  const body = sanitizeMarkdown(`${PR_COMMENT_MARKER}\n${markdown}`);
  const summaryWritten = appendStepSummary(env, markdown);

  if (opts.out) {
    mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
    writeFileSync(opts.out, body);
  }

  const writeArtifact = () => {
    const dir = path.resolve(opts.repo, opts.artifactDir ?? env.CREDITIA_PR_ARTIFACT_DIR ?? '.creditia-ci-artifact');
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'pr-comment.json');
    writeFileSync(
      file,
      JSON.stringify({ pr: prNumber, head: headSha, body, fork: isFork, merged: !!pr.merged }, null, 2) + '\n',
    );
    return file;
  };

  const token = env.GITHUB_TOKEN || env.GH_TOKEN || '';
  const apiBase = (env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, '');

  if (isFork || !token) {
    const artifact = writeArtifact();
    const msg = L(
      opts.lang,
      `Fork PR #${prNumber}：已写入 Step Summary 并生成安全评论产物 ${artifact}`,
      `Fork PR #${prNumber}: wrote Step Summary and sanitized comment artifact ${artifact}`,
    );
    return {
      ok: true,
      data: {
        pr: prNumber,
        fork: isFork,
        merged: !!pr.merged,
        stepSummary: summaryWritten,
        artifact,
        mode: 'artifact',
        summary: msg,
      },
      message: msg,
    };
  }

  const res = await upsertGitHubPrComment(apiBase, baseRepo, prNumber, body, token, fetchImpl);
  if (!res.ok && (res.status === 403 || res.status === 401)) {
    const artifact = writeArtifact();
    const msg = L(
      opts.lang,
      `PR #${prNumber} 无直接评论权限（HTTP ${res.status}），已降级生成安全评论产物 ${artifact}`,
      `PR #${prNumber} token lacks write access (HTTP ${res.status}); wrote sanitized comment artifact ${artifact}`,
    );
    return {
      ok: true,
      data: {
        pr: prNumber,
        fork: isFork,
        merged: !!pr.merged,
        stepSummary: summaryWritten,
        artifact,
        mode: 'artifact',
        summary: msg,
      },
      message: msg,
    };
  }
  if (!res.ok) {
    const msg = L(
      opts.lang,
      `发布 GitHub PR 评论失败（HTTP ${res.status}）：${res.error ?? ''}`,
      `Failed to post GitHub PR comment (HTTP ${res.status}): ${res.error ?? ''}`,
    );
    return { ok: false, data: { error: msg, status: res.status }, message: msg };
  }

  const msg = L(
    opts.lang,
    `已${res.action === 'updated' ? '更新' : '发表'} PR #${prNumber} 的归因评论`,
    `${res.action === 'updated' ? 'Updated' : 'Created'} attribution comment on PR #${prNumber}`,
  );
  return {
    ok: true,
    data: {
      pr: prNumber,
      fork: false,
      merged: !!pr.merged,
      stepSummary: summaryWritten,
      action: res.action,
      commentId: res.id,
      mode: 'direct',
      summary: msg,
    },
    message: msg,
  };
}

interface GitLabNote {
  id: number;
  body?: string;
}

interface GitLabMergeRequest {
  iid: number;
  sha?: string;
  merge_commit_sha?: string;
  squash_commit_sha?: string;
  diff_refs?: { base_sha?: string; head_sha?: string; start_sha?: string };
}

function gitlabAuthHeaders(token: string, isJobToken: boolean): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'User-Agent': 'creditia-ci',
    ...(isJobToken ? { 'JOB-TOKEN': token } : { 'PRIVATE-TOKEN': token }),
  };
}

async function upsertGitLabMrNote(
  apiBase: string,
  projectId: string,
  mrIid: string,
  body: string,
  token: string,
  isJobToken: boolean,
  fetchImpl: typeof fetch,
): Promise<{ ok: boolean; status: number; action?: 'created' | 'updated'; id?: number; error?: string }> {
  const headers = gitlabAuthHeaders(token, isJobToken);
  const encProject = encodeURIComponent(projectId);
  const notesUrl = `${apiBase}/projects/${encProject}/merge_requests/${encodeURIComponent(mrIid)}/notes`;
  const listRes = await fetchImpl(`${notesUrl}?per_page=100`, { headers });
  if (!listRes.ok) return { ok: false, status: listRes.status, error: await listRes.text() };
  const notes = (await listRes.json()) as GitLabNote[];
  const existing = notes.find((n) => typeof n.body === 'string' && n.body.startsWith(PR_COMMENT_MARKER));
  if (existing) {
    const putRes = await fetchImpl(`${notesUrl}/${existing.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ body }),
    });
    if (!putRes.ok) return { ok: false, status: putRes.status, error: await putRes.text() };
    return { ok: true, status: putRes.status, action: 'updated', id: existing.id };
  }
  const postRes = await fetchImpl(notesUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ body }),
  });
  if (!postRes.ok) return { ok: false, status: postRes.status, error: await postRes.text() };
  const created = (await postRes.json()) as { id?: number };
  return { ok: true, status: postRes.status, action: 'created', id: created.id };
}

/** `creditia ci gitlab run`：解析 GitLab MR 上下文（含跨项目 Fork MR 与合并事件）并幂等维护单条 MR 批注 */
export async function runGitlabCi(opts: CiOptions): Promise<CiResult> {
  const env = opts.env ?? process.env;
  const fetchImpl = opts.fetchImpl ?? fetch;
  const apiBase = (env.CI_API_V4_URL || 'https://gitlab.com/api/v4').replace(/\/$/, '');
  const targetProjectId =
    env.CI_MERGE_REQUEST_TARGET_PROJECT_ID || env.CI_MERGE_REQUEST_PROJECT_ID || env.CI_PROJECT_ID || '';
  let mrIid = env.CI_MERGE_REQUEST_IID || '';
  const token = env.CREDITIA_GITLAB_TOKEN || env.GITLAB_TOKEN || env.CI_JOB_TOKEN || '';
  const isJobToken = !env.CREDITIA_GITLAB_TOKEN && !env.GITLAB_TOKEN && !!env.CI_JOB_TOKEN;
  const commitSha = env.CI_COMMIT_SHA || opts.head || gitOut(opts.repo, ['rev-parse', 'HEAD']);

  // 合并事件（push 到默认分支）：通过 commit 关联的 merged MR 反查 MR IID 与 diff_refs
  let mrMeta: GitLabMergeRequest | null = null;
  if (!mrIid && targetProjectId && commitSha && token) {
    const encProject = encodeURIComponent(targetProjectId);
    const res = await fetchImpl(`${apiBase}/projects/${encProject}/repository/commits/${commitSha}/merge_requests`, {
      headers: gitlabAuthHeaders(token, isJobToken),
    });
    if (res.ok) {
      const mrs = (await res.json()) as GitLabMergeRequest[];
      if (mrs.length) {
        mrMeta = mrs[0];
        mrIid = String(mrs[0].iid);
      }
    }
  } else if (mrIid && targetProjectId && token && !env.CI_MERGE_REQUEST_DIFF_BASE_SHA) {
    const encProject = encodeURIComponent(targetProjectId);
    const res = await fetchImpl(`${apiBase}/projects/${encProject}/merge_requests/${encodeURIComponent(mrIid)}`, {
      headers: gitlabAuthHeaders(token, isJobToken),
    });
    if (res.ok) {
      mrMeta = (await res.json()) as GitLabMergeRequest;
    }
  }

  if (!mrIid || !targetProjectId) {
    const msg = L(
      opts.lang,
      '当前流水线未关联 GitLab Merge Request，跳过归因评论',
      'No GitLab Merge Request associated with this pipeline; skipping',
    );
    return { ok: true, data: { skipped: true, summary: msg }, message: msg };
  }

  const baseSha =
    opts.base ||
    env.CI_MERGE_REQUEST_DIFF_BASE_SHA ||
    mrMeta?.diff_refs?.base_sha ||
    mrMeta?.diff_refs?.start_sha ||
    '';
  const headSha = opts.head || env.CI_COMMIT_SHA || mrMeta?.diff_refs?.head_sha || mrMeta?.sha || 'HEAD';
  const mergeFallback = mrMeta?.squash_commit_sha || mrMeta?.merge_commit_sha || commitSha;
  const sourceProjectUrl = env.CI_MERGE_REQUEST_SOURCE_PROJECT_URL || '';
  const isCrossProjectFork =
    !!env.CI_MERGE_REQUEST_SOURCE_PROJECT_ID &&
    !!env.CI_MERGE_REQUEST_TARGET_PROJECT_ID &&
    env.CI_MERGE_REQUEST_SOURCE_PROJECT_ID !== env.CI_MERGE_REQUEST_TARGET_PROJECT_ID;

  ensureCommitRange(opts.repo, baseSha, headSha, {
    extraRefs: [`refs/merge-requests/${mrIid}/head`, ...(mergeFallback ? [mergeFallback] : [])],
    forkUrl: isCrossProjectFork && sourceProjectUrl ? sourceProjectUrl : undefined,
    forkRef: env.CI_MERGE_REQUEST_SOURCE_BRANCH_NAME || undefined,
  });

  const shas = rangeShas(opts.repo, baseSha, headSha, mergeFallback);
  const { markdown } = renderAttributionForCommits(opts.repo, shas, opts.lang, opts.group, opts.creditsPath);
  if (!markdown) {
    const msg = L(
      opts.lang,
      `MR !${mrIid} 的提交既不在 credits.json 中也没有提交盖章。`,
      `MR !${mrIid} commits are neither in credits.json nor stamped.`,
    );
    return { ok: true, data: { skipped: true, mrIid, commits: shas.length, summary: msg }, message: msg };
  }

  const body = sanitizeMarkdown(`${PR_COMMENT_MARKER}\n${markdown}`);
  if (opts.out) {
    mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
    writeFileSync(opts.out, body);
  }

  if (!token) {
    const msg = L(
      opts.lang,
      `未设置 CREDITIA_GITLAB_TOKEN / GITLAB_TOKEN，已生成 MR !${mrIid} 归因摘要但未调用 GitLab API`,
      `No CREDITIA_GITLAB_TOKEN / GITLAB_TOKEN set; rendered MR !${mrIid} attribution without calling GitLab API`,
    );
    return {
      ok: true,
      data: { mrIid, projectId: targetProjectId, fork: isCrossProjectFork, posted: false, markdown, summary: msg },
      message: msg,
    };
  }

  const res = await upsertGitLabMrNote(apiBase, targetProjectId, mrIid, body, token, isJobToken, fetchImpl);
  if (!res.ok) {
    const msg = L(
      opts.lang,
      `发布 GitLab MR 批注失败（HTTP ${res.status}）：${res.error ?? ''}`,
      `Failed to post GitLab MR note (HTTP ${res.status}): ${res.error ?? ''}`,
    );
    return { ok: false, data: { error: msg, status: res.status }, message: msg };
  }

  const msg = L(
    opts.lang,
    `已${res.action === 'updated' ? '更新' : '发表'} MR !${mrIid} 的归因批注`,
    `${res.action === 'updated' ? 'Updated' : 'Created'} attribution note on MR !${mrIid}`,
  );
  return {
    ok: true,
    data: {
      mrIid,
      projectId: targetProjectId,
      fork: isCrossProjectFork,
      posted: true,
      action: res.action,
      noteId: res.id,
      summary: msg,
    },
    message: msg,
  };
}
