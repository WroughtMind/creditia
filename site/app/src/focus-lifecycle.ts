export interface ModalDialogOptions {
  opener?: HTMLElement | null;
  labelledBy?: string;
  label?: string;
  initialFocus?: () => HTMLElement | null;
  onCancel?: (event: Event) => void;
  onRequestClose?: () => void;
  onClose?: () => void;
  restoreFocus?: boolean | (() => HTMLElement | null);
}

interface ModalState {
  opener: HTMLElement | null;
  skipRestore: boolean;
  finalized: boolean;
  onCancel?: (event: Event) => void;
  onRequestClose?: () => void;
  onClose?: () => void;
  restoreFocus?: boolean | (() => HTMLElement | null);
  cancelListener: (event: Event) => void;
  closeListener: () => void;
}

const modalStates = new WeakMap<HTMLElement, ModalState>();

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function escapeAttr(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value);
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function activeElementOf(node?: { ownerDocument?: Document | null } | null): HTMLElement | null {
  const doc = node?.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
  const active = doc?.activeElement ?? null;
  return active && typeof (active as HTMLElement).focus === 'function' ? (active as HTMLElement) : null;
}

export function isDialogOpen(dialog: HTMLDialogElement | HTMLElement | null | undefined): boolean {
  if (!dialog) return false;
  if ('open' in dialog && typeof dialog.open === 'boolean') return dialog.open;
  return !dialog.hidden;
}

export function firstFocusable(container: ParentNode): HTMLElement | null {
  const list = container.querySelectorAll?.<HTMLElement>(FOCUSABLE_SELECTOR) ?? [];
  for (const el of list) {
    if (el.hidden || el.closest?.('[hidden]')) continue;
    return el;
  }
  return null;
}

export function focusElement(target: HTMLElement | null | undefined): boolean {
  if (!target || typeof target.focus !== 'function') return false;
  if ('isConnected' in target && target.isConnected === false) return false;
  if ('disabled' in target && (target as HTMLButtonElement).disabled) return false;
  target.focus({ preventScroll: true });
  return true;
}

export function setDialogAccessibleName(
  dialog: HTMLElement,
  options: Pick<ModalDialogOptions, 'labelledBy' | 'label'>,
): void {
  if (typeof dialog.setAttribute !== 'function') return;
  if (options.labelledBy) {
    dialog.setAttribute('aria-labelledby', options.labelledBy);
    dialog.removeAttribute?.('aria-label');
  } else if (options.label) {
    dialog.setAttribute('aria-label', options.label);
    dialog.removeAttribute?.('aria-labelledby');
  }
}

export function setModalOpener(dialog: HTMLElement, opener: HTMLElement | null): void {
  const state = modalStates.get(dialog);
  if (state) state.opener = opener;
}

function finalizeModalClose(dialog: HTMLElement, state: ModalState): void {
  if (state.finalized) return;
  state.finalized = true;
  const opener = state.opener;
  const skip = state.skipRestore;
  const restore = state.restoreFocus;
  const onClose = state.onClose;
  state.opener = null;
  state.skipRestore = false;
  onClose?.();
  if (skip || restore === false) return;
  const target = typeof restore === 'function' ? restore() : opener;
  if (target && (!('isConnected' in target) || target.isConnected)) {
    focusElement(target);
  }
}

export function openModalDialog(dialog: HTMLDialogElement, options: ModalDialogOptions = {}): void {
  const wasOpen = isDialogOpen(dialog);
  let state = modalStates.get(dialog);
  if (!state) {
    const cancelListener = (event: Event) => {
      const current = modalStates.get(dialog);
      if (!current) return;
      if (current.onCancel) {
        current.onCancel(event);
        return;
      }
      if (current.onRequestClose) {
        event.preventDefault();
        current.onRequestClose();
      }
    };
    const closeListener = () => {
      const current = modalStates.get(dialog);
      // A native close event is queued. The same dialog may already display the next card.
      if (!current || isDialogOpen(dialog)) return;
      finalizeModalClose(dialog, current);
    };
    state = {
      opener: null,
      skipRestore: false,
      finalized: false,
      cancelListener,
      closeListener,
    };
    modalStates.set(dialog, state);
    dialog.addEventListener?.('cancel', cancelListener);
    dialog.addEventListener?.('close', closeListener);
  }

  if (!wasOpen) {
    state.opener = options.opener !== undefined ? options.opener : activeElementOf(dialog);
  } else if (options.opener !== undefined) {
    state.opener = options.opener;
  }
  state.skipRestore = false;
  state.finalized = false;
  state.onCancel = options.onCancel;
  state.onRequestClose = options.onRequestClose;
  state.onClose = options.onClose;
  state.restoreFocus = options.restoreFocus;

  setDialogAccessibleName(dialog, options);

  if (!wasOpen) {
    if ('hidden' in dialog && dialog.hidden) dialog.hidden = false;
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else if ('open' in dialog) {
      (dialog as unknown as { open: boolean }).open = true;
    }
  }

  if (!wasOpen) {
    const target = options.initialFocus?.() ?? firstFocusable(dialog);
    if (!focusElement(target)) {
      if (typeof dialog.setAttribute === 'function' && !dialog.hasAttribute?.('tabindex')) {
        dialog.setAttribute('tabindex', '-1');
      }
      focusElement(dialog);
    }
  }
}

export function closeModalDialog(dialog: HTMLDialogElement, options: { restoreFocus?: boolean } = {}): void {
  const state = modalStates.get(dialog);
  if (state && options.restoreFocus === false) {
    state.skipRestore = true;
  }
  if (typeof dialog.close === 'function') {
    if (dialog.open) {
      dialog.close();
      // Finish this session before its handlers are replaced by a synchronous reopen.
      if (state && !isDialogOpen(dialog)) finalizeModalClose(dialog, state);
      return;
    }
  } else {
    if ('open' in dialog) (dialog as unknown as { open: boolean }).open = false;
    if ('hidden' in dialog) dialog.hidden = true;
  }
  if (state) finalizeModalClose(dialog, state);
}

export function captureFocusKey(container: ParentNode): string | null {
  const active = activeElementOf(container as { ownerDocument?: Document | null });
  if (!active) return null;
  if ('contains' in container && typeof container.contains === 'function' && !container.contains(active)) {
    return null;
  }
  const ds = active.dataset;
  if (ds?.tab) return `[data-tab="${escapeAttr(ds.tab)}"]`;
  if (ds?.lang) return `[data-lang="${escapeAttr(ds.lang)}"]`;
  if (ds?.logo) return `[data-logo="${escapeAttr(ds.logo)}"]`;
  if (active.hasAttribute?.('data-fresh')) return '[data-fresh]';
  if (ds?.x) {
    let sel = `[data-x="${escapeAttr(ds.x)}"]`;
    if (ds.v !== undefined) sel += `[data-v="${escapeAttr(ds.v)}"]`;
    if (ds.m !== undefined) sel += `[data-m="${escapeAttr(ds.m)}"]`;
    if (ds.path !== undefined) sel += `[data-path="${escapeAttr(ds.path)}"]`;
    return sel;
  }
  if (ds?.act) {
    let sel = `[data-act="${escapeAttr(ds.act)}"]`;
    if (ds.i !== undefined) sel += `[data-i="${escapeAttr(ds.i)}"]`;
    if (ds.date !== undefined) sel += `[data-date="${escapeAttr(ds.date)}"]`;
    if (ds.hour !== undefined) sel += `[data-hour="${escapeAttr(ds.hour)}"]`;
    if (ds.p !== undefined) sel += `[data-p="${escapeAttr(ds.p)}"]`;
    if (ds.j !== undefined) sel += `[data-j="${escapeAttr(ds.j)}"]`;
    return sel;
  }
  if (ds?.v !== undefined) return `[data-v="${escapeAttr(ds.v)}"]`;
  if (ds?.s) return `[data-s="${escapeAttr(ds.s)}"]`;
  if (active.id) return `#${escapeAttr(active.id)}`;
  return null;
}

export function restoreFocusKey(
  container: ParentNode,
  key: string | null,
  fallback?: () => HTMLElement | null,
): boolean {
  if (key) {
    const match = container.querySelector?.<HTMLElement>(key) ?? null;
    if (focusElement(match)) return true;
  }
  if (fallback) {
    const target = fallback();
    if (
      target &&
      typeof target.setAttribute === 'function' &&
      !target.hasAttribute?.('tabindex') &&
      !target.matches?.(FOCUSABLE_SELECTOR)
    ) {
      target.setAttribute('tabindex', '-1');
    }
    if (focusElement(target)) return true;
  }
  return false;
}

export function withPreservedFocus(
  container: ParentNode,
  update: () => void,
  fallback?: () => HTMLElement | null,
): void {
  const active = activeElementOf(container as { ownerDocument?: Document | null });
  const hadFocus = Boolean(
    active && 'contains' in container && typeof container.contains === 'function' && container.contains(active),
  );
  const key = hadFocus ? captureFocusKey(container) : null;
  update();
  if (hadFocus) {
    restoreFocusKey(container, key, fallback ?? (() => firstFocusable(container)));
  }
}
