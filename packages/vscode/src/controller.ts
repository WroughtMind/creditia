import { harnessColor } from './brands.ts';
import { BlameCache } from './cache.ts';
import { resolveGitContext, runFileBlame, type GitFileContext } from './cli.ts';
import { DirtyLineTracker, type TextChangeRange } from './dirty.ts';
import {
  createGutterSvgDataUri,
  formatHoverMarkdown,
  formatInlineLabel,
  formatUnsavedHoverMarkdown,
  formatUnsavedInlineLabel,
  isAiAttributed,
} from './format.ts';
import type { BlameRunResult, ExtensionConfig, FileBlameResult, LineBlame, StatusState } from './types.ts';

export interface DisposableLike {
  dispose(): void;
}

export interface DecorationOptionLike {
  line: number; // 0-based
  afterText?: string;
}

export interface EditorLike {
  uri: string;
  scheme: string;
  fsPath: string;
  lineCount: number;
  activeLine: number; // 0-based
  isDirty: boolean;
}

export interface DecorationHandle extends DisposableLike {
  readonly id: string;
}

export interface VscodeAdapter {
  getConfig(): ExtensionConfig;
  setEnabled(enabled: boolean): Promise<void>;
  getActiveEditor(): EditorLike | undefined;
  getVisibleEditors(): readonly EditorLike[];
  createGutterDecoration(color: string, svgDataUri: string): DecorationHandle;
  createInlineDecoration(): DecorationHandle;
  setDecorations(editor: EditorLike, handle: DecorationHandle, options: DecorationOptionLike[]): void;
  updateStatusBar(state: StatusState): void;
  openSettings(query: string): void;
}

export interface BlameRunnerDeps {
  resolveGitContext: typeof resolveGitContext;
  runFileBlame: typeof runFileBlame;
}

const DEFAULT_DEPS: BlameRunnerDeps = {
  resolveGitContext,
  runFileBlame,
};

export class BlameController implements DisposableLike {
  private readonly cache = new BlameCache(100);
  private readonly dirty = new DirtyLineTracker();
  private readonly blameByUri = new Map<string, FileBlameResult>();
  private readonly repoByUri = new Map<string, string>();
  private readonly gutterDecorations = new Map<string, DecorationHandle>();
  private inlineDecoration: DecorationHandle;
  private activeAbort: AbortController | null = null;
  private activeRequestId = 0;
  private enabledOverride: boolean | null = null;
  private readonly adapter: VscodeAdapter;
  private readonly deps: BlameRunnerDeps;

  constructor(adapter: VscodeAdapter, deps: BlameRunnerDeps = DEFAULT_DEPS) {
    this.adapter = adapter;
    this.deps = deps;
    this.inlineDecoration = adapter.createInlineDecoration();
  }

  isEnabled(): boolean {
    if (this.enabledOverride !== null) {
      return this.enabledOverride;
    }
    return this.adapter.getConfig().enabled;
  }

  async toggleAttribution(): Promise<boolean> {
    const next = !this.isEnabled();
    this.enabledOverride = next;
    await this.adapter.setEnabled(next);
    if (!next) {
      this.cancelInFlight();
      this.clearAllDecorations();
      this.adapter.updateStatusBar({ kind: 'disabled' });
    } else {
      const editor = this.adapter.getActiveEditor();
      if (editor) {
        await this.refreshEditor(editor, false);
      } else {
        this.adapter.updateStatusBar({ kind: 'active' });
      }
    }
    return next;
  }

  async refreshActiveEditor(force = true): Promise<void> {
    const editor = this.adapter.getActiveEditor();
    if (!editor) return;
    await this.refreshEditor(editor, force);
  }

  onConfigurationChanged(): void {
    this.enabledOverride = null;
    this.rebuildDecorations();
    if (!this.isEnabled()) {
      this.cancelInFlight();
      this.clearAllDecorations();
      this.adapter.updateStatusBar({ kind: 'disabled' });
      return;
    }
    const editor = this.adapter.getActiveEditor();
    if (editor) {
      void this.refreshEditor(editor, false);
    }
  }

  async onActiveEditorChanged(editor: EditorLike | undefined): Promise<void> {
    // Cancel any stale child CLI process immediately on tab switch
    this.cancelInFlight();

    if (!this.isEnabled()) {
      this.adapter.updateStatusBar({ kind: 'disabled' });
      return;
    }
    if (!editor || editor.scheme !== 'file') {
      this.adapter.updateStatusBar({ kind: 'active' });
      return;
    }
    await this.refreshEditor(editor, false);
  }

  onSelectionChanged(editor: EditorLike): void {
    if (!this.isEnabled() || editor.scheme !== 'file') return;
    const data = this.blameByUri.get(editor.uri);
    if (!data) return;
    this.applyInlineDecoration(editor, data);
  }

  onDocumentChanged(uri: string, changes: readonly TextChangeRange[]): void {
    if (changes.length === 0) return;
    this.dirty.recordChanges(uri, changes);
    if (!this.isEnabled()) return;
    const data = this.blameByUri.get(uri);
    if (!data) return;
    for (const editor of this.adapter.getVisibleEditors()) {
      if (editor.uri === uri) {
        this.applyDecorations(editor, data);
      }
    }
  }

  async onDocumentSaved(uri: string, fsPath: string): Promise<void> {
    this.dirty.clear(uri);
    this.cache.invalidateFile(fsPath);
    if (!this.isEnabled()) return;
    const active = this.adapter.getActiveEditor();
    if (active && active.uri === uri) {
      await this.refreshEditor(active, true);
    }
  }

  onDocumentClosed(uri: string): void {
    this.dirty.clear(uri);
    this.blameByUri.delete(uri);
    this.repoByUri.delete(uri);
  }

  async onGitHeadChanged(repoRoot?: string): Promise<void> {
    if (repoRoot) {
      this.cache.invalidateRepo(repoRoot);
    } else {
      this.cache.clear();
    }
    if (!this.isEnabled()) return;
    const active = this.adapter.getActiveEditor();
    if (active && active.scheme === 'file') {
      await this.refreshEditor(active, true);
    }
  }

  getHoverMarkdown(uri: string, lineZeroBased: number): string | null {
    if (!this.isEnabled()) return null;
    if (this.dirty.isLineDirty(uri, lineZeroBased)) {
      return formatUnsavedHoverMarkdown();
    }
    const data = this.blameByUri.get(uri);
    if (!data) return null;
    const lineNum = lineZeroBased + 1;
    const entry =
      data.lines[lineZeroBased]?.line === lineNum
        ? data.lines[lineZeroBased]
        : data.lines.find((l) => l.line === lineNum);
    if (!entry) return null;
    return formatHoverMarkdown(entry, data.tzOffset ?? 0);
  }

  async refreshEditor(editor: EditorLike, force: boolean): Promise<void> {
    if (!this.isEnabled()) {
      this.clearEditorDecorations(editor);
      this.adapter.updateStatusBar({ kind: 'disabled' });
      return;
    }
    if (editor.scheme !== 'file') {
      return;
    }

    this.cancelInFlight();
    const requestId = ++this.activeRequestId;
    const abort = new AbortController();
    this.activeAbort = abort;

    const cfg = this.adapter.getConfig();
    if (force) {
      this.cache.invalidateFile(editor.fsPath);
    }

    const gitResult = await this.deps.resolveGitContext(editor.fsPath, abort.signal);
    if (requestId !== this.activeRequestId || abort.signal.aborted) {
      return;
    }
    if (!gitResult.ok) {
      this.clearEditorDecorations(editor);
      this.blameByUri.delete(editor.uri);
      if (gitResult.kind === 'not_git_repo') {
        this.adapter.updateStatusBar({ kind: 'not_git_repo', detail: gitResult.message });
      } else if (gitResult.kind !== 'cancelled') {
        this.adapter.updateStatusBar({ kind: 'error', detail: gitResult.message });
      }
      return;
    }

    const ctx: GitFileContext = gitResult.ctx;
    this.repoByUri.set(editor.uri, ctx.repoRoot);

    const cacheKey = {
      repoRoot: ctx.repoRoot,
      head: ctx.head,
      filePath: editor.fsPath,
      mtimeMs: ctx.mtimeMs,
    };

    const cached = force ? undefined : this.cache.get(cacheKey);
    if (cached) {
      this.blameByUri.set(editor.uri, cached);
      this.applyDecorations(editor, cached);
      this.adapter.updateStatusBar({ kind: 'active', detail: `${cached.file} (${cached.head.slice(0, 7)})` });
      return;
    }

    this.adapter.updateStatusBar({ kind: 'loading', detail: ctx.relPath });

    const runResult: BlameRunResult = await this.deps.runFileBlame(
      ctx,
      { binaryPath: cfg.binaryPath, timeoutMs: cfg.timeoutMs },
      abort.signal,
    );

    if (requestId !== this.activeRequestId || abort.signal.aborted) {
      return;
    }

    if (!runResult.ok) {
      this.clearEditorDecorations(editor);
      this.blameByUri.delete(editor.uri);
      switch (runResult.kind) {
        case 'not_installed':
          this.adapter.updateStatusBar({ kind: 'not_installed', detail: runResult.message });
          break;
        case 'not_git_repo':
          this.adapter.updateStatusBar({ kind: 'not_git_repo', detail: runResult.message });
          break;
        case 'not_tracked':
          this.adapter.updateStatusBar({ kind: 'untracked', detail: runResult.message });
          break;
        case 'cancelled':
          break;
        default:
          this.adapter.updateStatusBar({ kind: 'error', detail: runResult.message });
          break;
      }
      return;
    }

    this.cache.set(cacheKey, runResult.data);
    this.blameByUri.set(editor.uri, runResult.data);
    this.applyDecorations(editor, runResult.data);
    this.adapter.updateStatusBar({
      kind: 'active',
      detail: `${runResult.data.file} (${runResult.data.head.slice(0, 7)})`,
    });
  }

  private applyDecorations(editor: EditorLike, data: FileBlameResult): void {
    const cfg = this.adapter.getConfig();
    const linesByHarness = new Map<string, DecorationOptionLike[]>();

    if (cfg.showGutterMarkers) {
      for (const entry of data.lines) {
        const lineZero = entry.line - 1;
        if (lineZero < 0 || lineZero >= editor.lineCount) continue;
        if (this.dirty.isLineDirty(editor.uri, lineZero)) continue;
        if (!isAiAttributed(entry) || !entry.harness) continue;
        let list = linesByHarness.get(entry.harness);
        if (!list) {
          list = [];
          linesByHarness.set(entry.harness, list);
        }
        list.push({ line: lineZero });
      }
    }

    // Apply updated ranges per harness and clear harnesses no longer present in this file
    for (const [harness, handle] of this.gutterDecorations.entries()) {
      this.adapter.setDecorations(editor, handle, linesByHarness.get(harness) ?? []);
    }
    for (const [harness, ranges] of linesByHarness.entries()) {
      if (!this.gutterDecorations.has(harness)) {
        const color = harnessColor(harness, cfg.harnessColors);
        const handle = this.adapter.createGutterDecoration(color, createGutterSvgDataUri(color));
        this.gutterDecorations.set(harness, handle);
        this.adapter.setDecorations(editor, handle, ranges);
      }
    }

    this.applyInlineDecoration(editor, data);
  }

  private applyInlineDecoration(editor: EditorLike, data: FileBlameResult): void {
    const cfg = this.adapter.getConfig();
    if (!cfg.showInlineAnnotation) {
      this.adapter.setDecorations(editor, this.inlineDecoration, []);
      return;
    }

    const activeLine = editor.activeLine;
    if (activeLine < 0 || activeLine >= editor.lineCount) {
      this.adapter.setDecorations(editor, this.inlineDecoration, []);
      return;
    }

    if (this.dirty.isLineDirty(editor.uri, activeLine)) {
      this.adapter.setDecorations(editor, this.inlineDecoration, [
        { line: activeLine, afterText: formatUnsavedInlineLabel() },
      ]);
      return;
    }

    const lineNum = activeLine + 1;
    const entry: LineBlame | undefined =
      data.lines[activeLine]?.line === lineNum ? data.lines[activeLine] : data.lines.find((l) => l.line === lineNum);

    if (!entry) {
      this.adapter.setDecorations(editor, this.inlineDecoration, []);
      return;
    }

    const text = formatInlineLabel(entry, cfg.showUnattributed);
    if (!text) {
      this.adapter.setDecorations(editor, this.inlineDecoration, []);
      return;
    }

    this.adapter.setDecorations(editor, this.inlineDecoration, [{ line: activeLine, afterText: text }]);
  }

  private clearEditorDecorations(editor: EditorLike): void {
    for (const handle of this.gutterDecorations.values()) {
      this.adapter.setDecorations(editor, handle, []);
    }
    this.adapter.setDecorations(editor, this.inlineDecoration, []);
  }

  private clearAllDecorations(): void {
    for (const editor of this.adapter.getVisibleEditors()) {
      this.clearEditorDecorations(editor);
    }
  }

  private rebuildDecorations(): void {
    for (const handle of this.gutterDecorations.values()) {
      handle.dispose();
    }
    this.gutterDecorations.clear();
    this.inlineDecoration.dispose();
    this.inlineDecoration = this.adapter.createInlineDecoration();
  }

  private cancelInFlight(): void {
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
  }

  dispose(): void {
    this.cancelInFlight();
    for (const handle of this.gutterDecorations.values()) {
      handle.dispose();
    }
    this.gutterDecorations.clear();
    this.inlineDecoration.dispose();
    this.cache.clear();
    this.dirty.clearAll();
    this.blameByUri.clear();
    this.repoByUri.clear();
  }
}
