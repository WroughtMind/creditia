import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BlameController,
  type BlameRunnerDeps,
  type DecorationHandle,
  type DecorationOptionLike,
  type EditorLike,
  type VscodeAdapter,
} from '../src/controller.ts';
import type { ExtensionConfig, FileBlameResult, StatusState } from '../src/types.ts';

function createMockHarness(initialConfig: Partial<ExtensionConfig> = {}) {
  const config: ExtensionConfig = {
    enabled: true,
    binaryPath: '',
    showGutterMarkers: true,
    showInlineAnnotation: true,
    showUnattributed: false,
    timeoutMs: 5000,
    harnessColors: {},
    ...initialConfig,
  };

  let activeEditor: EditorLike | undefined;
  let nextHandle = 0;
  const createdGutterColors: string[] = [];
  const applied = new Map<string, DecorationOptionLike[]>();
  const statuses: StatusState[] = [];
  const settingsOpened: string[] = [];

  const adapter: VscodeAdapter = {
    getConfig: () => ({ ...config }),
    setEnabled: async (enabled: boolean) => {
      config.enabled = enabled;
    },
    getActiveEditor: () => activeEditor,
    getVisibleEditors: () => (activeEditor ? [activeEditor] : []),
    createGutterDecoration: (color: string): DecorationHandle => {
      const id = `gutter:${++nextHandle}:${color}`;
      createdGutterColors.push(color);
      return { id, dispose: () => {} };
    },
    createInlineDecoration: (): DecorationHandle => ({ id: `inline:${++nextHandle}`, dispose: () => {} }),
    setDecorations: (_editor, handle, options) => {
      applied.set(handle.id, options);
    },
    updateStatusBar: (state) => {
      statuses.push(state);
    },
    openSettings: (query) => {
      settingsOpened.push(query);
    },
  };

  return {
    config,
    adapter,
    createdGutterColors,
    applied,
    statuses,
    settingsOpened,
    setActiveEditor: (ed: EditorLike | undefined) => {
      activeEditor = ed;
    },
  };
}

const sampleBlame: FileBlameResult = {
  file: 'src/app.ts',
  head: '1234567890abcdef',
  tzOffset: 0,
  lines: [
    {
      line: 1,
      contributor: 'a:claude-code/claude-opus-4-6',
      harness: 'claude-code',
      model: 'claude-opus-4-6',
      name: null,
      evidence: 'verified',
      commit: '1234567890',
      date: '2026-06-01',
      subject: 'Initial AI code',
      unit: 'pr:7',
      unitTitle: 'Feature PR',
      session: 's1',
      sessionTime: 1780315200,
    },
    {
      line: 2,
      contributor: 'a:codex/gpt-5.4',
      harness: 'codex',
      model: 'gpt-5.4',
      name: null,
      evidence: 'declared',
      commit: '1234567890',
      date: '2026-06-01',
      subject: '',
      unit: null,
      unitTitle: null,
      session: null,
      sessionTime: null,
    },
    {
      line: 3,
      contributor: 'unattributed',
      harness: null,
      model: null,
      name: null,
      evidence: 'unattributed',
      commit: '1234567890',
      date: '2026-06-01',
      subject: 'Initial AI code',
      unit: null,
      unitTitle: null,
      session: null,
      sessionTime: null,
    },
  ],
};

test('BlameController renders per-harness gutter decorations, hover details, and toggles cleanly', async () => {
  const mock = createMockHarness();
  let cliCalls = 0;
  const deps: BlameRunnerDeps = {
    resolveGitContext: async () => ({
      ok: true,
      ctx: { repoRoot: '/repo', head: sampleBlame.head, relPath: 'src/app.ts', mtimeMs: 100 },
    }),
    runFileBlame: async () => {
      cliCalls++;
      return { ok: true, data: sampleBlame, repoRoot: '/repo' };
    },
  };

  const editor: EditorLike = {
    uri: 'file:///repo/src/app.ts',
    scheme: 'file',
    fsPath: '/repo/src/app.ts',
    lineCount: 3,
    activeLine: 0,
    isDirty: false,
  };
  mock.setActiveEditor(editor);

  const controller = new BlameController(mock.adapter, deps);
  await controller.onActiveEditorChanged(editor);

  assert.equal(cliCalls, 1);
  // Two distinct harness gutter colors (#D97757 for claude-code, #10A37F for codex)
  assert.deepEqual(mock.createdGutterColors, ['#D97757', '#10A37F']);

  // Hover on line 0 shows Claude Code metadata
  const hover0 = controller.getHoverMarkdown(editor.uri, 0);
  assert.ok(hover0 && hover0.includes('Claude Code') && hover0.includes('claude-opus-4-6') && hover0.includes('s1'));

  // Re-activating same file with same HEAD & mtime hits cache (no second CLI call)
  await controller.onActiveEditorChanged(editor);
  assert.equal(cliCalls, 1);

  // Toggling attribution off clears decorations and hides hover
  const enabledAfterOff = await controller.toggleAttribution();
  assert.equal(enabledAfterOff, false);
  assert.equal(controller.getHoverMarkdown(editor.uri, 0), null);
  assert.equal(mock.statuses.at(-1)?.kind, 'disabled');
  for (const ranges of mock.applied.values()) {
    assert.equal(ranges.length, 0);
  }

  // Toggling attribution back on restores from cache without restart
  const enabledAfterOn = await controller.toggleAttribution();
  assert.equal(enabledAfterOn, true);
  assert.equal(cliCalls, 1);
  assert.ok(controller.getHoverMarkdown(editor.uri, 0)?.includes('Claude Code'));

  // Dirty line marks line 0 as unsaved and clears after save
  controller.onDocumentChanged(editor.uri, [{ startLine: 0, endLine: 0, text: 'edited' }]);
  assert.match(controller.getHoverMarkdown(editor.uri, 0) ?? '', /Unsaved edits/);

  await controller.onDocumentSaved(editor.uri, editor.fsPath);
  assert.equal(cliCalls, 2);
  assert.ok(controller.getHoverMarkdown(editor.uri, 0)?.includes('Claude Code'));

  // Git HEAD change invalidates cache and refreshes
  await controller.onGitHeadChanged('/repo');
  assert.equal(cliCalls, 3);

  controller.dispose();
});

test('BlameController cancels stale CLI requests on rapid tab switch and handles missing binary silently', async () => {
  const mock = createMockHarness();
  let abortedCount = 0;
  let callIndex = 0;
  let notifyFirstStarted!: () => void;
  const firstStarted = new Promise<void>((resolve) => {
    notifyFirstStarted = resolve;
  });

  const deps: BlameRunnerDeps = {
    resolveGitContext: async (fsPath) => ({
      ok: true,
      ctx: { repoRoot: '/repo', head: 'head1', relPath: fsPath.replace('/repo/', ''), mtimeMs: 1 },
    }),
    runFileBlame: async (_ctx, _opts, signal) => {
      const idx = ++callIndex;
      if (idx === 1) {
        notifyFirstStarted();
        return new Promise((resolve) => {
          signal?.addEventListener('abort', () => {
            abortedCount++;
            resolve({ ok: false, kind: 'cancelled', message: 'cancelled' });
          });
        });
      }
      return { ok: false, kind: 'not_installed', message: 'creditia not found' };
    },
  };

  const ed1: EditorLike = {
    uri: 'file:///repo/a.ts',
    scheme: 'file',
    fsPath: '/repo/a.ts',
    lineCount: 10,
    activeLine: 0,
    isDirty: false,
  };
  const ed2: EditorLike = {
    uri: 'file:///repo/b.ts',
    scheme: 'file',
    fsPath: '/repo/b.ts',
    lineCount: 10,
    activeLine: 0,
    isDirty: false,
  };

  const controller = new BlameController(mock.adapter, deps);
  mock.setActiveEditor(ed1);
  const firstPromise = controller.onActiveEditorChanged(ed1);
  await firstStarted;

  // Immediately switch to ed2 while ed1's CLI process is in flight
  mock.setActiveEditor(ed2);
  await controller.onActiveEditorChanged(ed2);
  await firstPromise;

  assert.equal(abortedCount, 1);
  assert.equal(mock.statuses.at(-1)?.kind, 'not_installed');

  controller.dispose();
});
