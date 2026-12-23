// 声明式 Node CLI 解析器、--hide 校验、枚举校验与核心错误透传测试
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, existsSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CATS, parseHideCategories } from '../src/privacy.ts';
import { parseCliArgs, parseCoreError } from '../src/args.ts';

const cliBin = path.join(import.meta.dirname, '../src/cli.ts');
const fixture = path.join(import.meta.dirname, '../../render/fixtures/catnap.json');

const runCli = (args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [cliBin, ...args], {
    encoding: 'utf8',
    env: { ...process.env, CREDITIA_CORE: '/nonexistent', ...env },
  });

test('parseHideCategories 接受合法类别并拒绝空值与拼写错误（中英文）', () => {
  assert.deepEqual([...parseHideCategories(undefined, 'en')], []);
  assert.deepEqual([...parseHideCategories('titles,paths', 'en')], ['titles', 'paths']);
  assert.deepEqual([...parseHideCategories('people, hours repos', 'zh')], ['people', 'hours', 'repos']);

  assert.throws(
    () => parseHideCategories('', 'en'),
    (e: any) => e instanceof Error && e.message.includes('empty') && CATS.every((c) => e.message.includes(c)),
  );
  assert.throws(
    () => parseHideCategories(' , ', 'zh'),
    (e: any) => e instanceof Error && e.message.includes('不能为空') && CATS.every((c) => e.message.includes(c)),
  );
  assert.throws(
    () => parseHideCategories('title,path,titles', 'en'),
    (e: any) => e instanceof Error && e.message.includes('title, path') && CATS.every((c) => e.message.includes(c)),
  );
  assert.throws(
    () => parseHideCategories('title', 'zh'),
    (e: any) => e instanceof Error && e.message.includes('title') && e.message.includes('可用类别') && CATS.every((c) => e.message.includes(c)),
  );
});

test('parseCoreError 解析结构化 JSON error 字段并在非 JSON 时回退', () => {
  assert.equal(parseCoreError('{"error":"corrupted git index"}\n', 'analysis failed'), 'corrupted git index');
  assert.equal(parseCoreError('noise\n{"error":"db locked"}\n', 'analysis failed'), 'db locked');
  assert.equal(parseCoreError('not json', 'analysis failed'), 'analysis failed');
  assert.equal(parseCoreError('', 'analysis failed'), 'analysis failed');
  assert.equal(parseCoreError('{"error":"   "}', 'analysis failed'), 'analysis failed');
});

test('parseCliArgs 支持前置全局参数、透传转发与严格模式拒绝未知项', () => {
  const preLang = parseCliArgs(['--lang', 'en', 'doc', '--out', 'CREDITS.md'], {});
  assert.equal(preLang.kind, 'node');
  if (preLang.kind === 'node') {
    assert.equal(preLang.cmd, 'doc');
    assert.equal(preLang.lang, 'en');
    assert.equal(preLang.flags.out, 'CREDITS.md');
  }

  const passRun = parseCliArgs(['--lang', 'en', 'run', '--agent', 'codex', '--', 'my-cmd', '--help', '--unknown'], {});
  assert.equal(passRun.kind, 'pass');
  if (passRun.kind === 'pass') {
    assert.equal(passRun.cmd, 'run');
    assert.equal(passRun.lang, 'en');
    assert.deepEqual(passRun.forwardArgv, ['run', '--lang', 'en', '--agent', 'codex', '--', 'my-cmd', '--help', '--unknown']);
  }

  const passHelp = parseCliArgs(['run', '--help', '--', 'my-cmd'], {});
  assert.equal(passHelp.kind, 'help');
  if (passHelp.kind === 'help') assert.equal(passHelp.cmd, 'run');

  const unk = parseCliArgs(['doc', '--unknown'], {});
  assert.equal(unk.kind, 'error');
});

test('publish 和 site 遇到拼写错误的 --hide 时退出码为 1 且不写入任何文件', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-hide-'));
  try {
    spawnSync('git', ['-C', dir, 'init', '-q']);
    const pubOut = path.join(dir, 'credits.json');
    const pub = runCli(['publish', '--credits', fixture, '--repo', dir, '--out', pubOut, '--hide', 'title,path', '--yes', '--lang', 'en']);
    assert.equal(pub.status, 1);
    assert.match(pub.stderr, /title, path/);
    for (const c of CATS) assert.ok(pub.stderr.includes(c), pub.stderr);
    assert.ok(!existsSync(pubOut), 'publish must not write credits.json on invalid --hide');

    const siteOut = path.join(dir, '_credits');
    const site = runCli(['site', '--credits', fixture, '--repo', dir, '--out', siteOut, '--hide', 'title', '--lang', 'en']);
    assert.equal(site.status, 1);
    assert.match(site.stderr, /title/);
    for (const c of CATS) assert.ok(site.stderr.includes(c), site.stderr);
    assert.ok(!existsSync(siteOut), 'site must not create output directory on invalid --hide');

    const emptyHide = runCli(['publish', '--credits', fixture, '--repo', dir, '--out', pubOut, '--hide', '', '--yes', '--lang', 'zh']);
    assert.equal(emptyHide.status, 1);
    assert.match(emptyHide.stderr, /不能为空/);
    assert.ok(!existsSync(pubOut));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('所有子命令在 -- 之前传入 --help 或 -h 时打印帮助并以 0 退出且不修改文件', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-help-'));
  try {
    spawnSync('git', ['-C', dir, 'init', '-q']);
    const docOut = path.join(dir, 'CREDITS.md');
    const pubOut = path.join(dir, 'credits.json');
    const siteOut = path.join(dir, '_credits');

    for (const [args, expectText] of [
      [['doc', '--help', '--out', docOut], /creditia doc/],
      [['publish', '--help', '--out', pubOut], /creditia publish/],
      [['site', '--help', '--out', siteOut], /creditia site/],
      [['init', '--help', '--repo', dir], /creditia init/],
      [['run', '-h', '--agent', 'codex', '--', 'echo', 'hi'], /creditia run/],
    ] as [string[], RegExp][]) {
      const r = runCli([...args, '--lang', 'en']);
      assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`);
      assert.match(r.stdout, expectText);
    }

    assert.ok(!existsSync(docOut), 'doc --help must not write CREDITS.md');
    assert.ok(!existsSync(pubOut), 'publish --help must not write credits.json');
    assert.ok(!existsSync(siteOut), 'site --help must not create _credits');
    assert.ok(!existsSync(path.join(dir, '.creditia')), 'init --help must not create .creditia');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('子命令前的 --lang en 生效并输出英文内容', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-prelang-'));
  try {
    const out = path.join(dir, 'CREDITS.md');
    const r = runCli(['--lang', 'en', 'doc', '--credits', fixture, '--out', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^Wrote /);
    assert.ok(existsSync(out));

    const help = runCli(['--lang', 'en', '--help']);
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /^Usage: creditia <command>/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('未知参数与无效枚举值（--group / --by / --lang）以退出码 1 返回清晰报错并支持 --json', () => {
  const cases: [string[], RegExp][] = [
    [['doc', '--unknown', '--lang', 'en'], /unknown option/i],
    [['--unknown', 'doc', '--lang', 'en'], /unknown option/i],
    [['doc', '--group', 'invalid', '--lang', 'en'], /invalid --group/i],
    [['doc', '--by', 'unknown', '--lang', 'en'], /invalid --by/i],
    [['--lang', 'fr', 'doc'], /--lang/i],
    [['doc', '--lang', 'fr'], /--lang/i],
  ];
  for (const [args, pattern] of cases) {
    const r = runCli(args);
    assert.equal(r.status, 1, `expected exit 1 for ${args.join(' ')}`);
    assert.match(r.stderr, pattern, `unexpected stderr for ${args.join(' ')}: ${r.stderr}`);

    const rj = runCli([...args, '--json']);
    assert.equal(rj.status, 1, `expected exit 1 with --json for ${args.join(' ')}`);
    const payload = JSON.parse(rj.stdout);
    assert.match(payload.error, pattern);
  }
});

test('核心刷新与跨项目汇总失败时透传 creditia-core 的精确 JSON 错误信息', () => {
  if (process.platform === 'win32') return;
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-core-err-'));
  try {
    spawnSync('git', ['-C', dir, 'init', '-q']);
    const fakeCore = path.join(dir, 'fake-core.sh');
    writeFileSync(
      fakeCore,
      `#!/bin/sh
if [ "$1" = "update" ]; then
  printf '{"error":"git object database corrupted"}\\n'
  exit 1
fi
if [ "$1" = "all-credits" ]; then
  printf '{"error":"library sqlite locked"}\\n'
  exit 1
fi
if [ "$1" = "run" ]; then
  printf '%s\\n' "$@"
  exit 0
fi
exit 1
`,
    );
    chmodSync(fakeCore, 0o755);

    const rDoc = runCli(['doc', '--repo', dir, '--lang', 'en'], { CREDITIA_CORE: fakeCore });
    assert.equal(rDoc.status, 1);
    assert.match(rDoc.stderr, /git object database corrupted/);
    assert.doesNotMatch(rDoc.stderr, /analysis failed/);

    const rSum = runCli(['summary', '--lang', 'en', '--json'], { CREDITIA_CORE: fakeCore });
    assert.equal(rSum.status, 1);
    assert.deepEqual(JSON.parse(rSum.stdout), { error: 'library sqlite locked' });

    const rRun = runCli(['--lang', 'en', 'run', '--agent', 'codex', '--', 'my-cmd', '--help', '--unknown'], { CREDITIA_CORE: fakeCore });
    assert.equal(rRun.status, 0, rRun.stderr);
    assert.deepEqual(rRun.stdout.trim().split('\n'), ['run', '--lang', 'en', '--agent', 'codex', '--', 'my-cmd', '--help', '--unknown']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
