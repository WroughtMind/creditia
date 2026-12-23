export interface TextChangeRange {
  startLine: number; // 0-based
  endLine: number;   // 0-based inclusive
  text: string;
}

/**
 * Tracks lines modified in unsaved editor buffers.
 * In v1, unsaved edits are not mapped to git blame; edited lines (and any lines
 * shifted by line insertions/deletions) are marked as unsaved until the document
 * is saved or reloaded.
 */
export class DirtyLineTracker {
  private readonly dirtyByUri = new Map<string, { lines: Set<number>; shiftedFromLine: number | null }>();

  recordChanges(uri: string, changes: readonly TextChangeRange[]): void {
    if (changes.length === 0) return;
    let state = this.dirtyByUri.get(uri);
    if (!state) {
      state = { lines: new Set<number>(), shiftedFromLine: null };
      this.dirtyByUri.set(uri, state);
    }

    for (const change of changes) {
      const oldLineSpan = change.endLine - change.startLine;
      const insertedNewlines = countNewlines(change.text);
      const newEndLine = change.startLine + insertedNewlines;

      for (let ln = change.startLine; ln <= newEndLine; ln++) {
        state.lines.add(ln);
      }

      if (insertedNewlines !== oldLineSpan) {
        // Line numbers below startLine shifted relative to git HEAD
        if (state.shiftedFromLine === null || change.startLine < state.shiftedFromLine) {
          state.shiftedFromLine = change.startLine;
        }
      }
    }
  }

  isLineDirty(uri: string, lineZeroBased: number): boolean {
    const state = this.dirtyByUri.get(uri);
    if (!state) return false;
    if (state.shiftedFromLine !== null && lineZeroBased >= state.shiftedFromLine) {
      return true;
    }
    return state.lines.has(lineZeroBased);
  }

  hasDirtyLines(uri: string): boolean {
    const state = this.dirtyByUri.get(uri);
    return Boolean(state && (state.lines.size > 0 || state.shiftedFromLine !== null));
  }

  clear(uri: string): void {
    this.dirtyByUri.delete(uri);
  }

  clearAll(): void {
    this.dirtyByUri.clear();
  }
}

function countNewlines(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) count++;
  }
  return count;
}
