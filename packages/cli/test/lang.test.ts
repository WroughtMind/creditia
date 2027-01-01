import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolveLang } from '../src/lang.ts';

const bin = path.join(import.meta.dirname, '../src/cli.ts');

test('resolveLang: defaults to en when unset or empty', () => {
  assert.equal(resolveLang(undefined, {}), 'en');
  assert.equal(resolveLang('', { CREDITIA_LANG: '', LC_ALL: '  ', LC_MESSAGES: '', LANG: '' }), 'en');
});

test('resolveLang: detects Chinese locales and falls back to en for non-Chinese locales', () => {
  for (const loc of ['zh', 'ZH', 'zh_CN.UTF-8', 'zh-CN', 'zh-Hans', 'zh_TW.UTF-8', 'cn', 'chinese']) {
    assert.equal(resolveLang(undefined, { LANG: loc }), 'zh', `expected zh for ${loc}`);
  }
  for (const loc of ['en', 'en_US.UTF-8', 'en-GB', 'fr_FR.UTF-8', 'ja_JP.UTF-8', 'C', 'POSIX', 'C.UTF-8']) {
    assert.equal(resolveLang(undefined, { LANG: loc }), 'en', `expected en for ${loc}`);
  }
});

test('resolveLang: respects priority order, empty fallthrough, and POSIX neutral overrides', () => {
  // LC_ALL=C / POSIX / C.UTF-8 overrides LANG=zh_CN.UTF-8
  assert.equal(resolveLang(undefined, { LC_ALL: 'C', LANG: 'zh_CN.UTF-8' }), 'en');
  assert.equal(resolveLang(undefined, { LC_ALL: 'POSIX', LANG: 'zh_CN.UTF-8' }), 'en');
  assert.equal(resolveLang(undefined, { LC_ALL: 'C.UTF-8', LANG: 'zh_CN.UTF-8' }), 'en');

  // Empty variables are treated as unset
  assert.equal(resolveLang('', { CREDITIA_LANG: '', LC_ALL: '', LC_MESSAGES: '', LANG: 'zh_CN.UTF-8' }), 'zh');
  assert.equal(resolveLang(undefined, { CREDITIA_LANG: '  ', LC_ALL: '', LC_MESSAGES: 'zh_TW.UTF-8', LANG: 'en_US.UTF-8' }), 'zh');

  // Explicit overrides take precedence
  assert.equal(resolveLang(undefined, { CREDITIA_LANG: 'en', LANG: 'zh_CN.UTF-8' }), 'en');
  assert.equal(resolveLang(undefined, { CREDITIA_LANG: 'zh', LC_ALL: 'C' }), 'zh');
  assert.equal(resolveLang('zh-CN', { CREDITIA_LANG: 'en', LC_ALL: 'C' }), 'zh');
  assert.equal(resolveLang('en-US', { CREDITIA_LANG: 'zh', LANG: 'zh_CN.UTF-8' }), 'en');
});

test('CLI --help resolves locale and defaults to English', () => {
  const runHelp = (args: string[], env: Record<string, string>) =>
    spawnSync(process.execPath, [bin, ...args], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH ?? '', ...env },
    });

  // Default (no locale env vars) -> English
  const def = runHelp(['--help'], {});
  assert.equal(def.status, 0, def.stderr);
  assert.ok(def.stdout.startsWith('Usage: creditia <command>'), def.stdout);

  // Chinese locale -> Chinese
  const zh = runHelp(['--help'], { LANG: 'zh_CN.UTF-8' });
  assert.equal(zh.status, 0, zh.stderr);
  assert.ok(zh.stdout.startsWith('用法：creditia <命令>'), zh.stdout);

  // LC_ALL=C overrides LANG=zh_CN.UTF-8 -> English
  const posix = runHelp(['--help'], { LC_ALL: 'C', LANG: 'zh_CN.UTF-8' });
  assert.equal(posix.status, 0, posix.stderr);
  assert.ok(posix.stdout.startsWith('Usage: creditia <command>'), posix.stdout);

  // Empty CREDITIA_LANG and LC_ALL fall through to LANG=zh_CN.UTF-8 -> Chinese
  const fallthrough = runHelp(['--help'], { CREDITIA_LANG: '', LC_ALL: '', LANG: 'zh_CN.UTF-8' });
  assert.equal(fallthrough.status, 0, fallthrough.stderr);
  assert.ok(fallthrough.stdout.startsWith('用法：creditia <命令>'), fallthrough.stdout);

  // Explicit --lang overrides locale
  const flagZh = runHelp(['--help', '--lang', 'zh_CN'], { LC_ALL: 'C' });
  assert.equal(flagZh.status, 0, flagZh.stderr);
  assert.ok(flagZh.stdout.startsWith('用法：creditia <命令>'), flagZh.stdout);

  const flagEn = runHelp(['--help', '--lang', 'en-US'], { CREDITIA_LANG: 'zh', LANG: 'zh_CN.UTF-8' });
  assert.equal(flagEn.status, 0, flagEn.stderr);
  assert.ok(flagEn.stdout.startsWith('Usage: creditia <command>'), flagEn.stdout);
});

test('CLI forwards resolved CREDITIA_LANG to creditia-core', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-lang-core-'));
  try {
    const stub = path.join(dir, 'fake-core.sh');
    writeFileSync(stub, '#!/bin/sh\nprintf "%s" "$CREDITIA_LANG"\n');
    chmodSync(stub, 0o755);

    const runCore = (args: string[], env: Record<string, string>) =>
      spawnSync(process.execPath, [bin, ...args], {
        encoding: 'utf8',
        env: { PATH: process.env.PATH ?? '', CREDITIA_CORE: stub, ...env },
      });

    assert.equal(runCore(['doctor'], {}).stdout, 'en');
    assert.equal(runCore(['doctor'], { LANG: 'zh_CN.UTF-8' }).stdout, 'zh');
    assert.equal(runCore(['doctor'], { LC_ALL: 'C', LANG: 'zh_CN.UTF-8' }).stdout, 'en');
    assert.equal(runCore(['doctor', '--lang', 'zh'], { LC_ALL: 'C' }).stdout, 'zh');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
