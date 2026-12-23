import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DirtyLineTracker } from '../src/dirty.ts';

test('DirtyLineTracker marks single-line in-place edits without shifting subsequent lines', () => {
  const tracker = new DirtyLineTracker();
  const uri = 'file:///repo/a.ts';

  tracker.recordChanges(uri, [{ startLine: 2, endLine: 2, text: 'edited' }]);
  assert.equal(tracker.isLineDirty(uri, 1), false);
  assert.equal(tracker.isLineDirty(uri, 2), true);
  assert.equal(tracker.isLineDirty(uri, 3), false);
});

test('DirtyLineTracker marks edited and shifted lines when newlines are inserted or removed', () => {
  const tracker = new DirtyLineTracker();
  const uri = 'file:///repo/a.ts';

  tracker.recordChanges(uri, [{ startLine: 4, endLine: 4, text: 'a\nb' }]);
  assert.equal(tracker.isLineDirty(uri, 3), false);
  assert.equal(tracker.isLineDirty(uri, 4), true);
  assert.equal(tracker.isLineDirty(uri, 5), true);
  assert.equal(tracker.isLineDirty(uri, 20), true);

  tracker.clear(uri);
  assert.equal(tracker.hasDirtyLines(uri), false);
  assert.equal(tracker.isLineDirty(uri, 4), false);
});
