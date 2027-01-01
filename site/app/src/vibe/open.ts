import { closeModalDialog, openModalDialog } from '../focus-lifecycle.ts';

export function openVibe(raw: unknown, lang: string, named: boolean, opener?: HTMLElement | null) {
  const dialog = document.createElement('dialog'),
    frame = document.createElement('iframe');
  const title = lang === 'en' ? 'Project Replay' : '项目回顾';
  dialog.className = 'vibe-theater';
  frame.title = title;
  frame.src = new URL('vibe.html?project', document.baseURI).href;
  function reply(e: MessageEvent) {
    if (e.source !== frame.contentWindow || e.origin !== location.origin) return;
    if (e.data === 'creditia:vibe-ready')
      frame.contentWindow?.postMessage({ type: 'creditia:vibe', raw, lang, named }, location.origin);
    if (e.data === 'creditia:close-vibe') closeModalDialog(dialog);
  }
  window.addEventListener('message', reply);
  dialog.append(frame);
  document.body.append(dialog);
  openModalDialog(dialog, {
    opener,
    label: title,
    initialFocus: () => frame,
    onClose: () => {
      window.removeEventListener('message', reply);
      dialog.remove();
    },
  });
}
