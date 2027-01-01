// 提交盖章：没有 credits.json 时，PR 评论和 Release 说明读提交上的 Creditia-Lines（CI 里的情形）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { stampedShares, stampedComment, commitsComment } from '../../render/src/text.ts';
import { buildModel } from '../../render/src/data.ts';
import { stampedOf } from '../src/stamps.ts';

test('盖章汇总：Creditia-Lines 按行数记，只有 Harness 的整个提交算那个工具，没盖章的只计入总数', () => {
  const cs = [
    { lines: 'claude-code/claude-opus-5-5 60, codex 20 / 100', added: 100 },
    { harness: 'Kimi', model: 'kimi-k3', added: 20 },
    { added: 80 },
  ];
  const { by, total } = stampedShares(cs);
  assert.deepEqual(by, [['claude-code/claude-opus-5-5', 60], ['codex', 20], ['kimi/kimi-k3', 20]]);
  assert.equal(total, 200);
  const s = stampedComment(cs, 'en');
  assert.ok(s.startsWith('**creditia** · Claude Code (Claude Opus 5.5) 30% · Codex 10% · Kimi'), s);
  assert.ok(!/[　-鿿]/.test(s), s);
  assert.equal(stampedComment([{ added: 10 }], 'zh'), '');
  // 在 agent 里提交、一行 AI 代码都没有：hook 写 `/ 30`，不能退回去把整个提交算给章上的工具
  const zero = stampedShares([{ lines: '/ 30', harness: 'claude-code', model: 'claude-opus-5-5', added: 30 }]);
  assert.deepEqual(zero, { by: [], total: 30 });
});

// 直接跑源码（本机可能有打包过的旧 dist）
const bin = path.join(import.meta.dirname, '../src/cli.ts');
const git = (cwd: string, ...a: string[]) => spawnSync('git', ['-C', cwd, '-c', 'user.name=x', '-c', 'user.email=x@example.com', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8' }).stdout.trim();

test('CI 里没有 credits.json：PR 评论读这些提交的盖章，Release 说明读这一版的提交', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-stamps-'));
  try {
    git(dir, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(dir, 'a.txt'), 'one\n');
    git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'base');
    git(dir, 'tag', 'v0.1.0');
    writeFileSync(path.join(dir, 'b.txt'), Array.from({ length: 10 }, (_, i) => `line ${i}`).join('\n') + '\n');
    git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'add b\n\nCreditia-Lines: codex/gpt-5.6-sol 8 / 10');
    const head = git(dir, 'rev-parse', 'HEAD');
    git(dir, 'tag', 'v0.2.0');
    const run = (...a: string[]) => spawnSync(process.execPath, [bin, ...a, '--repo', dir, '--lang', 'en'], { encoding: 'utf8', env: { ...process.env, CREDITIA_CORE: '/nonexistent' } });
    const pr = run('pr-comment', '--commits', head);
    assert.equal(pr.status, 0, pr.stderr);
    assert.ok(pr.stdout.startsWith('**creditia** · Codex (GPT-5.6 Sol) 80%'), pr.stdout);
    const notes = path.join(dir, 'notes.md');
    writeFileSync(notes, 'Fixes.');
    const rel = run('release-notes', 'v0.2.0', '--into', notes);
    assert.equal(rel.status, 0, rel.stderr);
    assert.ok(rel.stdout.startsWith('Fixes.\n\n<!-- creditia:release -->\n**creditia** · Codex (GPT-5.6 Sol) 80%'), rel.stdout);
    // 上一版没有盖章：说清楚，不出空段，返回退出码 2
    const old = run('release-notes', 'v0.1.0', '--into', notes);
    assert.equal(old.status, 2, old.stderr);
    const base = git(dir, 'rev-parse', 'v0.1.0');
    const unstampedPr = run('pr-comment', '--commits', base);
    assert.equal(unstampedPr.status, 2, unstampedPr.stderr);
    void readFileSync;
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('格式错误的 credits.json 返回退出码 1（不与缺失盖章的退出码 2 混淆）', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-malformed-'));
  try {
    git(dir, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(dir, 'a.txt'), 'one\n');
    git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'base');
    const head = git(dir, 'rev-parse', 'HEAD');
    git(dir, 'tag', 'v0.1.0');
    writeFileSync(path.join(dir, 'credits.json'), '{not valid json');
    const notes = path.join(dir, 'notes.md');
    writeFileSync(notes, 'Notes.');
    const run = (...a: string[]) => spawnSync(process.execPath, [bin, ...a, '--repo', dir, '--lang', 'en'], { encoding: 'utf8', env: { ...process.env, CREDITIA_CORE: '/nonexistent' } });
    const rel = run('release-notes', 'v0.1.0', '--into', notes);
    assert.equal(rel.status, 1, rel.stderr);
    assert.match(rel.stderr, /error:/i);
    const pr = run('pr-comment', '--commits', head);
    assert.equal(pr.status, 1, pr.stderr);
    assert.match(pr.stderr, /error:/i);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('动态徽章：shields endpoint 的格式，没有档案时汇总全部提交的盖章', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-badge-'));
  try {
    git(dir, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(dir, 'a.txt'), Array.from({ length: 4 }, (_, i) => `l${i}`).join('\n') + '\n');
    git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'a\n\nCreditia-Lines: claude-code/claude-opus-5-5 3 / 4');
    const r = spawnSync(process.execPath, [bin, 'badge-json', '--repo', dir, '--lang', 'en'], { encoding: 'utf8', env: { ...process.env, CREDITIA_CORE: '/nonexistent' } });
    assert.equal(r.status, 0, r.stderr);
    const v = JSON.parse(r.stdout);
    assert.equal(v.schemaVersion, 1);
    assert.equal(v.label, 'written with');
    assert.equal(v.message, 'Claude Code (Claude Opus 5.5) 75%');
    assert.match(v.color, /^[0-9A-Fa-f]{6}$/);
    assert.equal(v.namedLogo, 'claude');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('CI 读取 refs/notes/creditia：无提交 trailer 也能生成 PR 评论与 Release 说明', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-notes-ci-'));
  try {
    git(dir, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(dir, 'a.txt'), 'base\n');
    git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'base');
    git(dir, 'tag', 'v0.1.0');
    writeFileSync(path.join(dir, 'b.txt'), Array.from({ length: 10 }, (_, i) => `line ${i}`).join('\n') + '\n');
    git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'feat: no trailer commit');
    const head = git(dir, 'rev-parse', 'HEAD');
    git(dir, 'notes', '--ref=refs/notes/creditia', 'add', '-m', JSON.stringify({
      version: 1,
      summary: [[['claude-code/claude-opus-5-5', 7], ['codex', 3]], 10],
    }), head);
    git(dir, 'tag', 'v0.2.0');
    const run = (...a: string[]) => spawnSync(process.execPath, [bin, ...a, '--repo', dir, '--lang', 'en'], { encoding: 'utf8', env: { ...process.env, CREDITIA_CORE: '/nonexistent' } });
    const pr = run('pr-comment', '--commits', head);
    assert.equal(pr.status, 0, pr.stderr);
    assert.ok(pr.stdout.startsWith('**creditia** · Claude Code (Claude Opus 5.5) 70% · Codex 30%'), pr.stdout);
    const notesFile = path.join(dir, 'notes.md');
    writeFileSync(notesFile, 'Release body.');
    const rel = run('release-notes', 'v0.2.0', '--into', notesFile);
    assert.equal(rel.status, 0, rel.stderr);
    assert.ok(rel.stdout.includes('Claude Code (Claude Opus 5.5) 70% · Codex 30%'), rel.stdout);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('stampedOf 保留提交 SHA、主题和每个文件的新增行数（多提交、多文件、无印记）', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-stampedof-'));
  try {
    git(dir, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(dir, 'base.txt'), 'init\n');
    git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'init');
    const base = git(dir, 'rev-parse', 'HEAD');

    writeFileSync(path.join(dir, 'alpha.ts'), 'a1\na2\na3\na4\n');
    writeFileSync(path.join(dir, 'beta.ts'), 'b1\nb2\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'feat: add alpha | beta\n\nCreditia-Lines: claude-code/claude-opus-5-5 4, codex/gpt-5.6-sol 2 / 6');
    const c1 = git(dir, 'rev-parse', 'HEAD');

    writeFileSync(path.join(dir, 'beta.ts'), 'b1\nb2\nb3\nb4\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'chore: manual edit without stamp');
    const c2 = git(dir, 'rev-parse', 'HEAD');

    const cs = stampedOf(dir, [`${base}..${c2}`], true);
    assert.equal(cs.length, 2);
    const first = cs.find((c) => c.sha === c1)!;
    const second = cs.find((c) => c.sha === c2)!;
    assert.equal(first.subject, 'feat: add alpha | beta');
    assert.equal(first.added, 6);
    assert.deepEqual(first.files?.map((f) => [f.path, f.added]), [['alpha.ts', 4], ['beta.ts', 2]]);
    assert.equal(second.subject, 'chore: manual edit without stamp');
    assert.equal(second.lines, undefined);
    assert.equal(second.added, 2);
    assert.deepEqual(second.files?.map((f) => [f.path, f.added]), [['beta.ts', 2]]);

    // 中英双语 + --group tool|model
    const zhModel = stampedComment(cs, 'zh', 'model');
    assert.ok(zhModel.includes('Claude Code (Claude Opus 5.5) 50%'), zhModel);
    assert.ok(zhModel.includes('<summary>提交明细（2 个提交）</summary>'), zhModel);
    assert.ok(zhModel.includes('<summary>文件明细（2 个文件）</summary>'), zhModel);
    assert.ok(zhModel.includes('feat: add alpha \\| beta'), 'pipes in subject are escaped');

    const enTool = stampedComment(cs, 'en', 'tool');
    assert.ok(enTool.startsWith('**creditia** · Claude Code 50% · Codex 25% · Unattributed 25%'), enTool);
    assert.ok(enTool.includes('<summary>Commit breakdown (2 commits)</summary>'), enTool);
    assert.ok(enTool.includes('<summary>File breakdown (2 files)</summary>'), enTool);
    assert.ok(!/[\u3000-\u9fff]/.test(enTool), enTool);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('stampedComment 限制表格行数并显示溢出计数，且对不受信任内容净化', () => {
  const manyFiles = Array.from({ length: 25 }, (_, i) => ({ path: `src/file-${String(i).padStart(2, '0')}.ts`, added: 25 - i }));
  const cs = [
    {
      sha: 'abcdef1234567890',
      subject: 'fix: <script>alert(1)</script> sanitize | cell',
      lines: 'claude-code/claude-opus-5-5 200, claude-code/claude-sonnet-4 100 / 325',
      added: 325,
      files: manyFiles,
    },
  ];
  const en = stampedComment(cs, 'en', 'tool');
  assert.ok(en.startsWith('**creditia** · Claude Code 92% · Unattributed 8%'), en);
  assert.ok(en.includes('_and 5 more files_'), en);
  assert.ok(!en.includes('<script>'), 'script tags must be stripped');

  const zh = stampedComment(cs, 'zh', 'model');
  assert.ok(zh.includes('Claude Code (Claude Opus 5.5) 62%'), zh);
  assert.ok(zh.includes('_另有 5 个文件未展开_'), zh);

  // commitsComment with details also renders collapsible tables
  const model = buildModel({
    project: { name: 'demo', range: { from: '2026-01-01', to: '2026-01-02' } },
    totals: { commits: 1, units: 1, linesAdded: 325 },
    breakdown: [{ contributor: 'a:claude-code/claude-opus-5-5', linesAdded: 325, linesSurviving: 325, byVersion: {}, byEvidence: {} }],
    contributors: [{ id: 'a:claude-code/claude-opus-5-5', kind: 'agent', harness: 'claude-code', model: 'claude-opus-5-5', roles: ['author'] }],
    units: [{ id: 'pr:1', title: 'test', date: '2026-01-02', commits: ['abcdef1234567890'], lines: 325, shares: [{ contributor: 'a:claude-code/claude-opus-5-5', share: 1 }] }],
  }, { lang: 'en', group: 'tool', named: true, sign: '' });
  const rich = commitsComment(model, ['abcdef1234567890'], { commits: cs, group: 'tool' });
  assert.ok(rich.startsWith('**creditia** · Claude Code 100%'), rich);
  assert.ok(rich.includes('<summary>Commit breakdown (1 commit)</summary>'), rich);
  assert.ok(rich.includes('<summary>File breakdown (25 files)</summary>'), rich);
});

test('安全护栏：pr-comment --commits 过滤以连字符开头的标志输入，不创建外部文件', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-pr-sec-'));
  const canary = path.join(tmpdir(), `creditia-canary-pr-${process.pid}-${Date.now()}`);
  try {
    git(dir, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(dir, 'a.txt'), 'one\ntwo\nthree\nfour\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'add a\n\nCreditia-Lines: codex/gpt-5.6-sol 3 / 4');
    const run = (...a: string[]) => spawnSync(process.execPath, [bin, ...a, '--repo', dir, '--lang', 'en'], { encoding: 'utf8', env: { ...process.env, CREDITIA_CORE: '/nonexistent' } });

    const mixed = run('pr-comment', '--commits', `HEAD,--output=${canary}`);
    assert.equal(mixed.status, 0, mixed.stderr);
    assert.ok(mixed.stdout.startsWith('**creditia** · Codex (GPT-5.6 Sol) 75%'), mixed.stdout);
    assert.equal(existsSync(canary), false, 'canary file must not be created');

    const onlyFlag = run('pr-comment', '--commits', `--output=${canary}`);
    assert.notEqual(onlyFlag.status, 0);
    assert.equal(existsSync(canary), false, 'canary file must not be created for flag-only input');
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(canary, { force: true });
  }
});

test('安全护栏：release-notes --into 遇到以连字符开头的旧 tag 时解析为提交 SHA，不注入 git log 选项', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-tag-sec-'));
  const canaryPrefix = path.join(tmpdir(), `creditia-canary-tag-${process.pid}-${Date.now()}`);
  const canaryFile = `${canaryPrefix}..v1.0`;
  try {
    git(dir, 'init', '-q', '-b', 'main');
    writeFileSync(path.join(dir, 'base.txt'), 'base\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'base');
    git(dir, 'update-ref', `refs/tags/--output=${canaryPrefix}`, 'HEAD');

    writeFileSync(path.join(dir, 'feat.txt'), 'a\nb\nc\nd\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'feat\n\nCreditia-Lines: claude-code/claude-opus-5-5 4 / 4');
    git(dir, 'tag', '-a', 'v1.0', '-m', 'release v1.0');

    const notes = path.join(dir, 'notes.md');
    const out = path.join(dir, 'out.md');
    writeFileSync(notes, 'Release body.');
    const r = spawnSync(
      process.execPath,
      [bin, 'release-notes', 'v1.0', '--repo', dir, '--into', notes, '--out', out, '--lang', 'en'],
      { encoding: 'utf8', env: { ...process.env, CREDITIA_CORE: '/nonexistent' } },
    );
    assert.equal(r.status, 0, r.stderr);
    assert.equal(existsSync(canaryFile), false, 'canary file must not be created from dash-prefixed prior tag');
    const content = readFileSync(out, 'utf8');
    assert.ok(content.includes('Claude Code (Claude Opus 5.5) 100%'), content);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(canaryFile, { force: true });
  }
});
