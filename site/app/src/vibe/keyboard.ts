const BLOCKED_ARROW_SELECTOR =
  '.reel,.day-strip,input,textarea,select,[contenteditable]:not([contenteditable="false"])';

function toElement(target: EventTarget | null | undefined): Element | null {
  if (!target || typeof target !== 'object') return null;
  if ('closest' in target && typeof (target as Element).closest === 'function') return target as Element;
  if ('parentElement' in target) return (target as Node).parentElement;
  return null;
}

function isHorizontallyScrollable(el: Element | null): boolean {
  const doc = el?.ownerDocument;
  const getStyle =
    doc?.defaultView?.getComputedStyle ?? (typeof getComputedStyle === 'function' ? getComputedStyle : null);
  for (let cur: Element | null = el; cur; cur = cur.parentElement) {
    if (doc && (cur === doc.body || cur === doc.documentElement)) break;
    if (cur.scrollWidth > cur.clientWidth + 1) {
      const overflowX = getStyle ? getStyle(cur).overflowX : (cur as HTMLElement).style?.overflowX;
      if (overflowX === 'auto' || overflowX === 'scroll') return true;
    }
  }
  return false;
}

function isBlockedElement(el: Element | null): boolean {
  if (!el) return false;
  if (el.closest(BLOCKED_ARROW_SELECTOR)) return true;
  if ((el as HTMLElement).isContentEditable) return true;
  return isHorizontallyScrollable(el);
}

export function shouldIgnoreArrowKey(
  e: Pick<KeyboardEvent, 'defaultPrevented' | 'target'>,
  activeElement: Element | null = typeof document !== 'undefined' ? document.activeElement : null,
): boolean {
  if (e.defaultPrevented) return true;
  return isBlockedElement(toElement(e.target)) || isBlockedElement(activeElement);
}
