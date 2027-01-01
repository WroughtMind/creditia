const { test } = require('node:test');
const assert = require('node:assert/strict');
const { canCopyImage, canShareImage, copyPng, sharePng } = require('../src/share.ts');

class FakeClipboardItem {
  constructor(items) {
    this.items = items;
  }
}

class FakeFile {
  constructor(parts, name, options = {}) {
    this.parts = parts;
    this.name = name;
    this.type = options.type || '';
  }
}

test('capability detection accurately reflects clipboard and Web Share file support', () => {
  assert.equal(canCopyImage({}), false);
  assert.equal(canCopyImage({ clipboard: {}, ClipboardItem: FakeClipboardItem }), false);
  assert.equal(canCopyImage({ clipboard: { write: async () => {} }, ClipboardItem: FakeClipboardItem }), true);

  assert.equal(canShareImage({}), false);
  assert.equal(canShareImage({ share: async () => {}, canShare: () => false, File: FakeFile }), false);
  assert.equal(canShareImage({ share: async () => {}, canShare: () => { throw new Error('blocked'); }, File: FakeFile }), false);
  assert.equal(canShareImage({ share: async () => {}, canShare: (d) => Array.isArray(d?.files) && d.files[0]?.type === 'image/png', File: FakeFile }), true);
});

test('copyPng writes image/png ClipboardItem directly with user-gesture promise', async () => {
  const written = [];
  let fallbackCalled = false;
  const blob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
  const env = {
    clipboard: { write: async (items) => { written.push(items); } },
    ClipboardItem: FakeClipboardItem,
  };

  const result = await copyPng(Promise.resolve(blob), () => { fallbackCalled = true; }, env);
  assert.deepEqual(result, { status: 'copied' });
  assert.equal(fallbackCalled, false);
  assert.equal(written.length, 1);
  assert.ok(written[0][0] instanceof FakeClipboardItem);
  assert.ok('image/png' in written[0][0].items);
});

test('copyPng retries with resolved Blob when Promise ClipboardItem is rejected', async () => {
  let attempts = 0;
  const blob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
  const env = {
    clipboard: {
      write: async (items) => {
        attempts++;
        if (typeof items[0].items['image/png']?.then === 'function') {
          throw new TypeError('Promise payload not supported');
        }
      },
    },
    ClipboardItem: FakeClipboardItem,
  };

  const result = await copyPng(Promise.resolve(blob), () => { throw new Error('should not fallback'); }, env);
  assert.deepEqual(result, { status: 'copied' });
  assert.equal(attempts, 2);
});

test('copyPng falls back to download when clipboard is unavailable or write fails', async () => {
  let downloads = 0;
  const blob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });

  const unsupported = await copyPng(blob, () => { downloads++; }, {});
  assert.deepEqual(unsupported, { status: 'downloaded', reason: 'unsupported' });
  assert.equal(downloads, 1);

  const failingEnv = {
    clipboard: { write: async () => { throw new Error('NotAllowedError'); } },
    ClipboardItem: FakeClipboardItem,
  };
  const failed = await copyPng(blob, () => { downloads++; }, failingEnv);
  assert.equal(failed.status, 'downloaded');
  assert.equal(failed.reason, 'failed');
  assert.equal(downloads, 2);
});

test('sharePng shares a PNG File via navigator.share and handles cancellation and errors', async () => {
  const shared = [];
  const blob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
  const env = {
    File: FakeFile,
    canShare: (d) => Array.isArray(d?.files) && d.files[0]?.type === 'image/png',
    share: async (data) => { shared.push(data); },
  };

  const ok = await sharePng(Promise.resolve(blob), 'card.png', { title: 'Catnap' }, env);
  assert.deepEqual(ok, { status: 'shared' });
  assert.equal(shared.length, 1);
  assert.equal(shared[0].title, 'Catnap');
  assert.equal(shared[0].files[0].name, 'card.png');
  assert.equal(shared[0].files[0].type, 'image/png');

  const cancelled = await sharePng(blob, 'card.png', {}, {
    ...env,
    share: async () => { const err = new Error('User cancelled'); err.name = 'AbortError'; throw err; },
  });
  assert.deepEqual(cancelled, { status: 'cancelled' });

  const unsupported = await sharePng(blob, 'card.png', {}, {});
  assert.deepEqual(unsupported, { status: 'unsupported' });

  const failed = await sharePng(blob, 'card.png', {}, {
    ...env,
    share: async () => { throw new Error('Share failed'); },
  });
  assert.equal(failed.status, 'failed');
});
