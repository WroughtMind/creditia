import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('preflight rejects invalid commands and missing repositories before fetching or running a core', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'creditia-preflight-'));
  const cli = path.join(import.meta.dirname, '../src/cli.ts');
  const offline = 'data:text/javascript,' + encodeURIComponent('globalThis.fetch = () => process.exit(92)');
  try {
    for (const command of ['unknown-cmd', 'analyze', 'fetch']) {
      for (const override of ['', path.join(dir, 'no-core')]) {
        const result = spawnSync(process.execPath, ['--import', offline, cli, command, '--lang', 'en'], {
          cwd: dir,
          encoding: 'utf8',
          env: {
            ...process.env,
            GIT_CEILING_DIRECTORIES: path.dirname(dir),
            CREDITIA_HOME: dir,
            CREDITIA_CORE: override,
          },
        });
        assert.equal(result.status, 1, result.stderr);
        assert.match(
          result.stderr,
          command === 'unknown-cmd' ? /unknown command: unknown-cmd/ : /not a git repository/,
        );
        assert.doesNotMatch(result.stderr, /downloading the analysis core/i);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
