import * as vscode from 'vscode';
import {
  BlameController,
  type DecorationHandle,
  type DecorationOptionLike,
  type EditorLike,
  type VscodeAdapter,
} from './controller.ts';
import type { ExtensionConfig, StatusState } from './types.ts';

class RealDecorationHandle implements DecorationHandle {
  readonly id: string;
  readonly decoration: vscode.TextEditorDecorationType;

  constructor(id: string, decoration: vscode.TextEditorDecorationType) {
    this.id = id;
    this.decoration = decoration;
  }

  dispose(): void {
    this.decoration.dispose();
  }
}

function toEditorLike(editor: vscode.TextEditor): EditorLike {
  return {
    uri: editor.document.uri.toString(),
    scheme: editor.document.uri.scheme,
    fsPath: editor.document.uri.fsPath,
    lineCount: editor.document.lineCount,
    activeLine: editor.selection.active.line,
    isDirty: editor.document.isDirty,
  };
}

function findTextEditor(uri: string): vscode.TextEditor | undefined {
  return vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === uri);
}

class RealVscodeAdapter implements VscodeAdapter {
  private readonly statusBar: vscode.StatusBarItem;
  private nextId = 0;

  constructor(statusBar: vscode.StatusBarItem) {
    this.statusBar = statusBar;
  }

  getConfig(): ExtensionConfig {
    const cfg = vscode.workspace.getConfiguration('creditia');
    return {
      enabled: cfg.get<boolean>('enabled', true),
      binaryPath: cfg.inspect<string>('binaryPath')?.globalValue ?? '',
      showGutterMarkers: cfg.get<boolean>('showGutterMarkers', true),
      showInlineAnnotation: cfg.get<boolean>('showInlineAnnotation', true),
      showUnattributed: cfg.get<boolean>('showUnattributed', false),
      timeoutMs: cfg.get<number>('timeoutMs', 15000),
      harnessColors: cfg.get<Record<string, string>>('harnessColors', {}),
    };
  }

  async setEnabled(enabled: boolean): Promise<void> {
    const cfg = vscode.workspace.getConfiguration('creditia');
    await cfg.update('enabled', enabled, vscode.ConfigurationTarget.Global);
  }

  getActiveEditor(): EditorLike | undefined {
    const editor = vscode.window.activeTextEditor;
    return editor ? toEditorLike(editor) : undefined;
  }

  getVisibleEditors(): readonly EditorLike[] {
    return vscode.window.visibleTextEditors.map(toEditorLike);
  }

  createGutterDecoration(color: string, svgDataUri: string): DecorationHandle {
    const dec = vscode.window.createTextEditorDecorationType({
      gutterIconPath: vscode.Uri.parse(svgDataUri),
      gutterIconSize: 'contain',
      overviewRulerColor: color,
      overviewRulerLane: vscode.OverviewRulerLane.Left,
    });
    return new RealDecorationHandle(`gutter-${++this.nextId}`, dec);
  }

  createInlineDecoration(): DecorationHandle {
    const dec = vscode.window.createTextEditorDecorationType({
      isWholeLine: true,
      after: {
        color: new vscode.ThemeColor('editorCodeLens.foreground'),
        fontStyle: 'italic',
        margin: '0 0 0 1.5em',
      },
    });
    return new RealDecorationHandle(`inline-${++this.nextId}`, dec);
  }

  setDecorations(editorLike: EditorLike, handle: DecorationHandle, options: DecorationOptionLike[]): void {
    const editor = findTextEditor(editorLike.uri);
    if (!editor || !(handle instanceof RealDecorationHandle)) return;

    const vscodeOptions: vscode.DecorationOptions[] = options
      .filter((o) => o.line >= 0 && o.line < editor.document.lineCount)
      .map((o) => {
        const lineEnd = editor.document.lineAt(o.line).range.end;
        const range = new vscode.Range(o.line, 0, o.line, lineEnd.character);
        if (o.afterText !== undefined) {
          return {
            range,
            renderOptions: {
              after: {
                contentText: o.afterText,
              },
            },
          };
        }
        return { range };
      });

    editor.setDecorations(handle.decoration, vscodeOptions);
  }

  updateStatusBar(state: StatusState): void {
    switch (state.kind) {
      case 'active':
        this.statusBar.text = '$(sparkle) Creditia';
        this.statusBar.tooltip = state.detail
          ? `Creditia AI Blame active — ${state.detail}. Click to toggle.`
          : 'Creditia AI Blame active. Click to toggle.';
        this.statusBar.command = 'creditia.toggleAttribution';
        this.statusBar.backgroundColor = undefined;
        break;
      case 'disabled':
        this.statusBar.text = '$(eye-closed) Creditia: Off';
        this.statusBar.tooltip = 'Creditia AI Blame is hidden. Click to re-enable.';
        this.statusBar.command = 'creditia.toggleAttribution';
        this.statusBar.backgroundColor = undefined;
        break;
      case 'loading':
        this.statusBar.text = '$(sync~spin) Creditia';
        this.statusBar.tooltip = state.detail
          ? `Loading AI attribution for ${state.detail}...`
          : 'Loading AI attribution...';
        this.statusBar.command = 'creditia.toggleAttribution';
        this.statusBar.backgroundColor = undefined;
        break;
      case 'not_installed':
        this.statusBar.text = '$(info) Creditia: CLI not found';
        this.statusBar.tooltip =
          'Creditia CLI was not found on PATH. Install creditia / creditia-core or click to configure creditia.binaryPath.';
        this.statusBar.command = 'creditia.openSettings';
        this.statusBar.backgroundColor = undefined;
        break;
      case 'not_git_repo':
        this.statusBar.text = '$(git-branch) Creditia: No Git repo';
        this.statusBar.tooltip = 'Current file is not inside an initialized Git repository.';
        this.statusBar.command = 'creditia.toggleAttribution';
        this.statusBar.backgroundColor = undefined;
        break;
      case 'untracked':
        this.statusBar.text = '$(sparkle) Creditia: Untracked';
        this.statusBar.tooltip = 'Current file is not tracked by Git HEAD yet.';
        this.statusBar.command = 'creditia.refreshAttribution';
        this.statusBar.backgroundColor = undefined;
        break;
      case 'error':
        this.statusBar.text = '$(info) Creditia: Unavailable';
        this.statusBar.tooltip = state.detail
          ? `Creditia AI Blame unavailable: ${state.detail}. Click to configure settings.`
          : 'Creditia AI Blame unavailable. Click to configure settings.';
        this.statusBar.command = 'creditia.openSettings';
        this.statusBar.backgroundColor = undefined;
        break;
    }
    this.statusBar.show();
  }

  openSettings(query: string): void {
    void vscode.commands.executeCommand('workbench.action.openSettings', query);
  }
}

export function activate(context: vscode.ExtensionContext): void {
  if (!vscode.workspace.isTrusted) return;
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  const adapter = new RealVscodeAdapter(statusBar);
  const controller = new BlameController(adapter);

  const hoverProvider = vscode.languages.registerHoverProvider(
    { scheme: 'file' },
    {
      provideHover(document, position) {
        const md = controller.getHoverMarkdown(document.uri.toString(), position.line);
        if (!md) return undefined;
        const markdown = new vscode.MarkdownString(md);
        markdown.isTrusted = false;
        return new vscode.Hover(markdown);
      },
    },
  );

  const toggleCmd = vscode.commands.registerCommand('creditia.toggleAttribution', () =>
    controller.toggleAttribution(),
  );
  const refreshCmd = vscode.commands.registerCommand('creditia.refreshAttribution', () =>
    controller.refreshActiveEditor(true),
  );
  const settingsCmd = vscode.commands.registerCommand('creditia.openSettings', () =>
    adapter.openSettings('creditia.binaryPath'),
  );

  const gitHeadWatcher = vscode.workspace.createFileSystemWatcher('**/.git/HEAD');
  const gitRefsWatcher = vscode.workspace.createFileSystemWatcher('**/.git/refs/heads/**');
  const handleGitChange = () => {
    void controller.onGitHeadChanged();
  };

  context.subscriptions.push(
    statusBar,
    controller,
    hoverProvider,
    toggleCmd,
    refreshCmd,
    settingsCmd,
    gitHeadWatcher,
    gitRefsWatcher,
    gitHeadWatcher.onDidChange(handleGitChange),
    gitHeadWatcher.onDidCreate(handleGitChange),
    gitRefsWatcher.onDidChange(handleGitChange),
    gitRefsWatcher.onDidCreate(handleGitChange),
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      void controller.onActiveEditorChanged(editor ? toEditorLike(editor) : undefined);
    }),
    vscode.window.onDidChangeTextEditorSelection((event) => {
      controller.onSelectionChanged(toEditorLike(event.textEditor));
    }),
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document.uri.scheme !== 'file') return;
      controller.onDocumentChanged(
        event.document.uri.toString(),
        event.contentChanges.map((c) => ({
          startLine: c.range.start.line,
          endLine: c.range.end.line,
          text: c.text,
        })),
      );
    }),
    vscode.workspace.onDidSaveTextDocument((document) => {
      if (document.uri.scheme !== 'file') return;
      void controller.onDocumentSaved(document.uri.toString(), document.uri.fsPath);
    }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      controller.onDocumentClosed(document.uri.toString());
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('creditia')) {
        controller.onConfigurationChanged();
      }
    }),
  );

  void controller.onActiveEditorChanged(adapter.getActiveEditor());
}

export function deactivate(): void {
  // Subscriptions are disposed automatically by VS Code
}
