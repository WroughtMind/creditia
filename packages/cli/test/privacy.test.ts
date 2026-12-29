// 公开前的隐私检查：列出类别和样例，找出像密钥、邮箱、本机路径的内容；按类别隐藏只改公开的那一份
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { check, redact } from '../src/privacy.ts';

const raw = {
  project: { name: 'demo', repos: ['https://bob:hunter2@github.com/acme/demo.git'] },
  contributors: [{ id: 'h:1', kind: 'human', name: 'Bob' }, { id: 'a:codex', kind: 'agent', harness: 'codex' }],
  units: [{ id: 'pr:3', title: 'rotate sk-ant-abcdefghijklmnopqrstuvwx', commits: ['abcdef1234'] }, { id: 'c:1', title: 'fix build on /Users/bob/work', commits: ['1234567890'] }, { id: 'pr:4', title: 'PR #4', commits: [] }],
  files: [{ path: 'src/a.rs', lines: 3 }, { lines: 2 }],
  sessions: [{ start: 1, end: 2 }],
  clock: [[0, 1]],
};

test('作者独有的名字也检查、隐藏，原始档案保持不变', () => {
  const source = { authors: [{ id: 'h:42', name: 'private@example.com', linesAdded: 4, by: { 'a:codex': 4 } }] };
  assert.equal(check(source).cats.people.n, 1);
  assert.equal(check(source).risks[0]?.kind, 'email');
  const hidden = redact(source, new Set(['people']));
  assert.equal(hidden.authors[0].name, undefined);
  assert.equal(hidden.authors[0].by['a:codex'], 4);
  assert.equal(check(hidden).cats.people.n, 0);
  assert.equal(source.authors[0].name, 'private@example.com');
});

test('检查：各类有几条、样例；可疑的内容标出来，密钥不原样印', () => {
  const r = check(raw);
  assert.equal(r.cats.titles.n, 2);
  assert.equal(r.cats.paths.n, 1);
  assert.deepEqual(r.cats.people.samples, ['Bob']);
  assert.equal(r.cats.repos.n, 1);
  const kinds = r.risks.map((x) => `${x.cat}:${x.kind}`).sort();
  assert.deepEqual(kinds, ['repos:credential', 'titles:key', 'titles:local-path']);
  assert.ok(!JSON.stringify(r.risks).includes('hunter2') && !JSON.stringify(r.risks).includes('abcdefghijklmnop'), JSON.stringify(r.risks));
});

test('隐藏：标题换成编号，路径、人名、作息去掉；仓库地址里的账号密码总是去掉', () => {
  const o = redact(raw, new Set(['titles', 'paths', 'people', 'hours']));
  assert.deepEqual(o.units.map((u: any) => u.title), ['PR #3', '1234567', 'PR #4']);
  assert.ok(!o.files.some((f: any) => f.path));
  assert.ok(!o.contributors.some((c: any) => c.name));
  assert.equal(o.sessions, undefined);
  assert.deepEqual(o.project.repos, ['https://github.com/acme/demo.git']);
  assert.equal(raw.units[0].title.startsWith('rotate'), true); // 原档案不动
  assert.equal(check(redact(raw, new Set(['titles']))).risks.filter((r) => r.cat !== 'repos').length, 0);
});

test('publish：不能问的时候有可疑内容就不写；--hide 掉那一类或 --yes 才写；--check 只检查', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-pub-'));
  try {
    spawnSync('git', ['-C', dir, 'init', '-q']);
    const src = path.join(dir, 'in.json');
    writeFileSync(src, JSON.stringify(raw));
    const bin = path.join(import.meta.dirname, '../src/cli.ts');
    const run = (...a: string[]) => spawnSync(process.execPath, [bin, 'publish', '--credits', src, '--repo', dir, '--lang', 'en', ...a], { encoding: 'utf8', env: { ...process.env, CREDITIA_CORE: '/nonexistent' } });
    const out = path.join(dir, 'credits.json');
    const chk = run('--check', '--json');
    assert.equal(chk.status, 0, chk.stderr);
    assert.equal(JSON.parse(chk.stdout).risks.length, 3);
    assert.ok(!existsSync(out));
    const no = run();
    assert.notEqual(no.status, 0);
    assert.ok(!/[\u3000-\u9fff\uff00-\uffef]/.test(no.stderr), no.stderr);
    assert.ok(!existsSync(out), 'should not write');
    const ok = run('--hide', 'titles,repos', '--json');
    assert.equal(ok.status, 0, ok.stderr);
    const pub = JSON.parse(readFileSync(out, 'utf8'));
    assert.equal(pub.units[0].title, 'PR #3');
    assert.equal(pub.project.repos, undefined);
    assert.equal(pub.files[0].path, 'src/a.rs');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('publish：--hide titles 不会抑制 project.name 风险；隐藏 project 或提供 --project-name 后才允许写入', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-pub-proj-'));
  try {
    spawnSync('git', ['-C', dir, 'init', '-q']);
    const src = path.join(dir, 'in.json');
    const riskyProject = {
      ...raw,
      project: { name: 'ops@corp.internal', repos: ['https://github.com/acme/demo.git'] },
    };
    writeFileSync(src, JSON.stringify(riskyProject));
    const bin = path.join(import.meta.dirname, '../src/cli.ts');
    const run = (...a: string[]) => spawnSync(process.execPath, [bin, 'publish', '--credits', src, '--repo', dir, '--lang', 'en', ...a], { encoding: 'utf8', env: { ...process.env, CREDITIA_CORE: '/nonexistent' } });
    const out = path.join(dir, 'credits.json');

    const blocked = run('--hide', 'titles');
    assert.notEqual(blocked.status, 0, 'project.name risk must not be suppressed by --hide titles');
    assert.match(blocked.stderr, /project name/i);
    assert.ok(!existsSync(out));

    const aliased = run('--hide', 'titles', '--project-name', 'Internal API', '--json');
    assert.equal(aliased.status, 0, aliased.stderr);
    const pub = JSON.parse(readFileSync(out, 'utf8'));
    assert.equal(pub.project.name, 'Internal API');
    assert.equal(pub.units[0].title, 'PR #3');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('vibe、pack、export、board 支持 --hide、--project-name 和 --safe-share，并在仍有风险时输出 stderr 警告', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-share-redact-'));
  try {
    spawnSync('git', ['-C', dir, 'init', '-q']);
    const src = path.join(dir, 'in.json');
    const archive = {
      schemaVersion: 0,
      project: {
        name: 'secret-client@corp.internal',
        repos: ['https://github.com/acme/secret-client.git'],
        range: { from: '2026-09-01', to: '2026-09-05' },
      },
      totals: { commits: 5, units: 2, linesAdded: 300, linesSurviving: 260, days: 3, tokens: 50000, sessions: 2 },
      contributors: [
        { id: 'h:bob', kind: 'human', name: 'Bob Private' },
        { id: 'a:codex/gpt-5-codex', kind: 'agent', harness: 'codex', model: 'gpt-5-codex' },
      ],
      authors: [{ id: 'h:bob', name: 'Bob Private', me: true, linesAdded: 300, by: { 'a:codex/gpt-5-codex': 240, 'h:bob': 60 } }],
      directors: [{ id: 'h:bob', name: 'Bob Private' }],
      breakdown: [
        { contributor: 'a:codex/gpt-5-codex', linesAdded: 240, linesSurviving: 210 },
        { contributor: 'h:bob', linesAdded: 60, linesSurviving: 50 },
      ],
      units: [
        { id: 'pr:7', title: 'Secret commit sk-ant-abcdefghijklmnopqrstuvwx', commits: ['abcdef123456'], date: '2026-09-02', lines: 200 },
        { id: 'c:2', title: 'Touch /Users/bob/secret-work', commits: ['1234567890ab'], date: '2026-09-03', lines: 100 },
      ],
      files: [
        { path: 'src/billing/secret-file.ts', lines: 120, by: { 'a:codex/gpt-5-codex': 100, 'h:bob': 20 } },
        { path: 'src/auth/private-sso.ts', lines: 100, by: { 'a:codex/gpt-5-codex': 80, 'h:bob': 20 } },
        { path: 'src/ops/internal-deploy.ts', lines: 80, by: { 'a:codex/gpt-5-codex': 60, 'h:bob': 20 } },
      ],
      days: [
        { date: '2026-09-01', by: { 'a:codex/gpt-5-codex': 120 } },
        { date: '2026-09-02', by: { 'a:codex/gpt-5-codex': 120 } },
      ],
      sessions: [{ contributor: 'a:codex/gpt-5-codex', start: 1788224400, end: 1788228000, tokens: 50000, prompts: 4 }],
      clock: Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => (d === 2 && h === 3 ? 6 : 0))),
    };
    writeFileSync(src, JSON.stringify(archive));
    const bin = path.join(import.meta.dirname, '../src/cli.ts');
    const run = (...a: string[]) => spawnSync(process.execPath, [bin, ...a, '--credits', src, '--repo', dir, '--lang', 'en'], { encoding: 'utf8', env: { ...process.env, CREDITIA_CORE: '/nonexistent' } });

    const forbidden = ['secret-client', 'corp.internal', 'Bob Private', 'Secret commit', 'secret-file.ts', 'private-sso.ts', 'internal-deploy.ts', '03:00'];

    // Unredacted export emits localized risk warning on stderr
    const warnExport = run('export', '--piece', 'mosaic', '--style', 'ink', '--format', 'svg', '--out', path.join(dir, 'warn.svg'));
    assert.equal(warnExport.status, 0, warnExport.stderr);
    assert.match(warnExport.stderr, /note:/i);

    // Redacted vibe HTML
    const vibeOut = path.join(dir, 'vibe.html');
    const vibeRes = run('vibe', '--hide', 'project,titles,paths,people,hours', '--project-name', 'Internal API', '--out', vibeOut);
    assert.equal(vibeRes.status, 0, vibeRes.stderr);
    assert.doesNotMatch(vibeRes.stderr, /note:/i);
    const vibeDoc = readFileSync(vibeOut, 'utf8');
    assert.ok(vibeDoc.includes('Internal API'));
    for (const s of forbidden) assert.ok(!vibeDoc.includes(s), `vibe HTML leaked ${s}`);

    // Redacted pack HTML
    const packOut = path.join(dir, 'pack.html');
    const packRes = run('pack', '--style', 'ink', '--safe-share', '--project-name', 'Internal API', '--out', packOut);
    assert.equal(packRes.status, 0, packRes.stderr);
    assert.doesNotMatch(packRes.stderr, /note:/i);
    const packDoc = readFileSync(packOut, 'utf8');
    assert.ok(packDoc.includes('Internal API'));
    for (const s of forbidden) assert.ok(!packDoc.includes(s), `pack HTML leaked ${s}`);

    // Redacted export (mosaic HTML with interactive tooltips)
    const expOut = path.join(dir, 'mosaic.html');
    const expRes = run('export', '--piece', 'mosaic', '--style', 'ink', '--format', 'html', '--hide', 'project,titles,paths,people,hours', '--project-name', 'Internal API', '--out', expOut);
    assert.equal(expRes.status, 0, expRes.stderr);
    assert.doesNotMatch(expRes.stderr, /note:/i);
    const expDoc = readFileSync(expOut, 'utf8');
    for (const s of forbidden) assert.ok(!expDoc.includes(s), `export HTML leaked ${s}`);

    // Redacted board HTML
    const boardOut = path.join(dir, 'board.html');
    const boardRes = run('board', '--style', 'ink', '--pieces', 'share,mosaic,codemap,clock', '--hide', 'project,titles,paths,people,hours', '--project-name', 'Internal API', '--out', boardOut);
    assert.equal(boardRes.status, 0, boardRes.stderr);
    assert.doesNotMatch(boardRes.stderr, /note:/i);
    const boardDoc = readFileSync(boardOut, 'utf8');
    assert.ok(boardDoc.includes('Internal API'));
    for (const s of forbidden) assert.ok(!boardDoc.includes(s), `board HTML leaked ${s}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('无协议前缀的归一化远程凭据归类为 credential、掩码展示且 redact 彻底剥离', () => {
  const legacy = {
    project: {
      name: 'legacy',
      repos: [
        'demo_user/demo_secret_marker!@example.com/org/repo',
        'demo_user/demo_alnum_token_999@example.com/org/repo',
        'token_only_secret@example.com/org/repo',
        'https://single_token_secret@github.com/acme/demo.git',
        'ssh://user:ssh_secret@host:22/org/repo.git',
        'github.com/org/@scope/repo',
      ],
    },
  };
  const r = check(legacy);
  assert.equal(r.risks.length, 5);
  assert.ok(r.risks.every((x) => x.cat === 'repos' && x.kind === 'credential'), JSON.stringify(r.risks));
  for (const secret of ['demo_secret_marker!', 'demo_alnum_token_999', 'token_only_secret', 'single_token_secret', 'ssh_secret']) {
    assert.ok(!JSON.stringify(r).includes(secret), `leaked ${secret} in ${JSON.stringify(r)}`);
  }

  const cleaned = redact(legacy, new Set());
  assert.deepEqual(cleaned.project.repos, [
    'example.com/org/repo',
    'example.com/org/repo',
    'example.com/org/repo',
    'https://github.com/acme/demo.git',
    'ssh://host:22/org/repo.git',
    'github.com/org/@scope/repo',
  ]);
  assert.equal(check(cleaned).risks.length, 0);
});

test('publish 处理旧版无协议前缀凭据：check/拦截不打印原凭据，--yes 写入干净地址', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-pub-legacy-'));
  try {
    spawnSync('git', ['-C', dir, 'init', '-q']);
    const src = path.join(dir, 'in.json');
    writeFileSync(src, JSON.stringify({
      project: {
        name: 'legacy',
        repos: [
          'demo_user/demo_secret_marker!@example.com/org/repo',
          'demo_user/demo_alnum_token_999@example.com/org/repo',
        ],
      },
    }));
    const bin = path.join(import.meta.dirname, '../src/cli.ts');
    const out = path.join(dir, 'published.json');
    const run = (...a: string[]) => spawnSync(process.execPath, [bin, 'publish', '--credits', src, '--repo', dir, '--out', out, '--lang', 'en', ...a], { encoding: 'utf8', env: { ...process.env, CREDITIA_CORE: '/nonexistent' } });

    const chk = run('--check');
    assert.equal(chk.status, 0, chk.stderr);
    assert.ok(!chk.stdout.includes('demo_secret_marker!') && !chk.stderr.includes('demo_secret_marker!'), chk.stdout + chk.stderr);
    assert.ok(!chk.stdout.includes('demo_alnum_token_999') && !chk.stderr.includes('demo_alnum_token_999'), chk.stdout + chk.stderr);

    const blocked = run();
    assert.notEqual(blocked.status, 0);
    assert.ok(!blocked.stdout.includes('demo_secret_marker!') && !blocked.stderr.includes('demo_secret_marker!'), blocked.stdout + blocked.stderr);
    assert.ok(!blocked.stdout.includes('demo_alnum_token_999') && !blocked.stderr.includes('demo_alnum_token_999'), blocked.stdout + blocked.stderr);
    assert.ok(!existsSync(out));

    const ok = run('--yes');
    assert.equal(ok.status, 0, ok.stderr);
    assert.ok(!ok.stdout.includes('demo_secret_marker!') && !ok.stderr.includes('demo_secret_marker!'), ok.stdout + ok.stderr);
    assert.ok(!ok.stdout.includes('demo_alnum_token_999') && !ok.stderr.includes('demo_alnum_token_999'), ok.stdout + ok.stderr);
    const pub = JSON.parse(readFileSync(out, 'utf8'));
    assert.deepEqual(pub.project.repos, ['example.com/org/repo', 'example.com/org/repo']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
