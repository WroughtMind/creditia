import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const cli = path.join(root, 'packages/cli/bin/creditia.mjs');
const archive = path.join(root, 'packages/render/fixtures/catnap.json');
const actionPath = path.join(root, 'action.yml');
const skillPath = path.join(root, 'skills/creditia/SKILL.md');

function extractGenerateScript(yml: string): string {
  const match = yml.match(/- name: 生成 · Generate[\s\S]*?run: \|\n([\s\S]*?)\n    - name: 跟着发版/);
  assert.ok(match, 'Generate step not found in action.yml');
  return match[1].replace(/^        /gm, '');
}

test('action.yml exposes vibe, pack, and collectibles inputs with conditional dependency install', async () => {
  const yml = await readFile(actionPath, 'utf8');
  for (const input of ['vibe:', 'pack:', 'collectibles:', 'tcg:', 'persona:', 'stickers:', 'vinyl:']) {
    assert.ok(yml.includes(`  ${input}`), `action.yml should define input ${input}`);
  }
  assert.match(yml, /if:\s*inputs\.vibe != '' \|\| inputs\.pack != ''/);
  assert.match(yml, /cd "\$GITHUB_ACTION_PATH\/packages\/cli" && npm ci/);
});

test('action.yml Generate step produces vibe, pack, and collectibles and guards missing credits.json', async () => {
  const yml = await readFile(actionPath, 'utf8');
  const script = extractGenerateScript(yml);
  const dir = await mkdtemp(path.join(os.tmpdir(), 'creditia-action-'));
  const baseEnv = {
    ...process.env,
    CT: `${process.execPath} ${cli}`,
    STYLE: 'manga',
    LANG_CT: 'en',
    GROUP: 'auto',
    BADGE: '',
    BADGE_JSON: '',
    ASTERISK: '',
    DOC: '',
    SITE: '',
    VIBE: '',
    PACK: '',
    COLLECTIBLES: '',
    TCG: '',
    PERSONA: '',
    STICKERS: '',
    VINYL: '',
    NOTES: 'false',
    PRC: 'false',
  };

  try {
    // 1. Missing credits.json with only release-notes/pr-comment (no artifact outputs) exits 0
    const noCreditsOk = spawnSync('bash', ['-c', script], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...baseEnv, CREDITS: path.join(dir, 'missing.json'), NOTES: 'true' },
    });
    assert.equal(noCreditsOk.status, 0, noCreditsOk.stderr);
    assert.doesNotMatch(noCreditsOk.stdout + noCreditsOk.stderr, /no outputs configured/);

    // 2. Missing credits.json with vibe or pack requested exits 1
    for (const extra of [{ VIBE: 'vibe.html' }, { PACK: 'pack.html' }, { COLLECTIBLES: 'cards' }, { TCG: 'tcg.svg' }]) {
      const res = spawnSync('bash', ['-c', script], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...baseEnv, CREDITS: path.join(dir, 'missing.json'), ...extra },
      });
      assert.equal(res.status, 1, `expected exit 1 for missing credits with ${JSON.stringify(extra)}`);
      assert.match(res.stdout + res.stderr, /::error::/);
    }

    // 3. Valid credits.json with vibe, pack, collectibles, and individual tcg outputs
    const vibeOut = path.join(dir, 'out/vibe.html');
    const packOut = path.join(dir, 'out/pack.html');
    const collectiblesDir = path.join(dir, 'out/collectibles');
    const tcgPng = path.join(dir, 'out/tcg.png');
    const gen = spawnSync('bash', ['-c', script], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...baseEnv,
        CREDITS: archive,
        VIBE: vibeOut,
        PACK: packOut,
        COLLECTIBLES: collectiblesDir,
        TCG: tcgPng,
      },
    });
    assert.equal(gen.status, 0, gen.stderr);
    assert.ok(existsSync(vibeOut), 'vibe.html should be written');
    assert.ok(existsSync(packOut), 'pack.html should be written');
    assert.ok(existsSync(tcgPng), 'tcg.png should be written');
    for (const piece of ['tcg', 'persona', 'stickers', 'vinyl']) {
      const svgPath = path.join(collectiblesDir, `${piece}.svg`);
      assert.ok(existsSync(svgPath), `${piece}.svg should be written`);
      assert.match(await readFile(svgPath, 'utf8'), /<svg[\s>]/);
    }
    assert.match(await readFile(vibeOut, 'utf8'), /<script id="vibe-data" type="application\/json">/);
    assert.match(await readFile(packOut, 'utf8'), /catnap/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('skills/creditia/SKILL.md documents vibe, pack, collectibles, and retains confirmation rule', async () => {
  const skill = await readFile(skillPath, 'utf8');
  assert.match(skill, /\*\*公开前必须确认\*\*/);
  const workflowIdx = skill.indexOf('## 流程');
  const commandsIdx = skill.indexOf('## 常用命令');
  assert.ok(workflowIdx !== -1 && commandsIdx > workflowIdx);
  const workflow = skill.slice(workflowIdx, commandsIdx);
  const commands = skill.slice(commandsIdx);
  for (const token of ['creditia vibe', 'creditia pack', 'tcg', 'persona', 'stickers', 'vinyl']) {
    assert.ok(workflow.includes(token), `workflow section should mention ${token}`);
    assert.ok(commands.includes(token), `commands section should mention ${token}`);
  }
});
