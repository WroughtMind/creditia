const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  isDialogOpen,
  openModalDialog,
  closeModalDialog,
  captureFocusKey,
  withPreservedFocus,
} = require('../src/focus-lifecycle.ts');

function makeElement(opts = {}) {
  const attrs = new Map(Object.entries(opts.attrs || {}));
  const listeners = new Map();
  const el = {
    id: opts.id || '',
    dataset: opts.dataset || {},
    hidden: !!opts.hidden,
    disabled: !!opts.disabled,
    isConnected: opts.isConnected !== false,
    ownerDocument: opts.doc || null,
    focused: 0,
    focus() {
      this.focused++;
      if (this.ownerDocument) this.ownerDocument.activeElement = this;
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    hasAttribute(k) {
      return attrs.has(k);
    },
    matches() {
      return false;
    },
    closest() {
      return null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(
      type,
      event = {
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
      },
    ) {
      for (const fn of listeners.get(type) || []) fn(event);
      return event;
    },
  };
  return el;
}

function makeDialog(doc, focusables = []) {
  const d = makeElement({ doc });
  d.open = false;
  d.showModalCalls = 0;
  d.closeCalls = 0;
  d.showModal = () => {
    d.showModalCalls++;
    d.open = true;
  };
  d.close = () => {
    if (d.open) {
      d.closeCalls++;
      d.open = false;
      d.dispatch('close');
    }
  };
  d.querySelectorAll = () => focusables;
  d.querySelector = () => focusables[0] || null;
  d.contains = (node) => node === d || focusables.includes(node);
  return d;
}

test('openModalDialog calls showModal, sets accessible name, focuses inside, and restores opener on close', () => {
  const doc = { activeElement: null };
  const opener = makeElement({ id: 'gear', doc });
  opener.focus();
  const closeBtn = makeElement({ dataset: { act: 'close' }, doc });
  const dialog = makeDialog(doc, [closeBtn]);

  openModalDialog(dialog, { labelledBy: 'sheet-title', initialFocus: () => closeBtn });
  assert.equal(dialog.showModalCalls, 1);
  assert.equal(isDialogOpen(dialog), true);
  assert.equal(dialog.getAttribute('aria-labelledby'), 'sheet-title');
  assert.equal(doc.activeElement, closeBtn);

  closeModalDialog(dialog);
  assert.equal(dialog.closeCalls, 1);
  assert.equal(isDialogOpen(dialog), false);
  assert.equal(doc.activeElement, opener);
});

test('cancel event delegates to onRequestClose and prevents default', () => {
  const doc = { activeElement: null };
  const opener = makeElement({ id: 'vibe-open', doc });
  opener.focus();
  const closeBtn = makeElement({ dataset: { act: 'close' }, doc });
  const dialog = makeDialog(doc, [closeBtn]);
  let requested = 0;

  openModalDialog(dialog, {
    label: 'Project Replay',
    onRequestClose: () => {
      requested++;
      closeModalDialog(dialog);
    },
  });
  assert.equal(dialog.getAttribute('aria-label'), 'Project Replay');
  const ev = dialog.dispatch('cancel');
  assert.equal(ev.defaultPrevented, true);
  assert.equal(requested, 1);
  assert.equal(dialog.open, false);
  assert.equal(doc.activeElement, opener);
});

test('withPreservedFocus captures stable control keys and restores focus after redraw', () => {
  const doc = { activeElement: null };
  const activeButton = makeElement({ dataset: { tab: 'export' }, doc });
  activeButton.focus();
  let newButton = null;
  const container = {
    ownerDocument: doc,
    contains: (node) => node === activeButton || node === newButton,
    querySelector: (sel) => (sel === '[data-tab="export"]' ? newButton : null),
    querySelectorAll: () => (newButton ? [newButton] : []),
  };
  global.document = doc;
  try {
    assert.equal(captureFocusKey(container), '[data-tab="export"]');
    withPreservedFocus(container, () => {
      doc.activeElement = null;
      newButton = makeElement({ dataset: { tab: 'export' }, doc });
    });
    assert.equal(doc.activeElement, newButton);
    assert.equal(newButton.focused, 1);
  } finally {
    delete global.document;
  }
});

test('a queued close event cannot clear the next card or restore its opener twice', () => {
  const doc = { activeElement: null };
  const opener = makeElement({ doc });
  const button = makeElement({ doc });
  const dialog = makeDialog(doc, [button]);
  dialog.close = () => {
    dialog.open = false;
  }; // Native close events arrive in a later task.
  const closed = [];
  openModalDialog(dialog, { opener, onClose: () => closed.push('first') });
  closeModalDialog(dialog, { restoreFocus: false });
  openModalDialog(dialog, { opener, onClose: () => closed.push('second') });
  dialog.dispatch('close');
  assert.deepEqual(closed, ['first']);
  assert.equal(dialog.open, true);
  assert.equal(doc.activeElement, button);
  assert.equal(opener.focused, 0);
  closeModalDialog(dialog);
  dialog.dispatch('close');
  assert.deepEqual(closed, ['first', 'second']);
  assert.equal(opener.focused, 1);
});
