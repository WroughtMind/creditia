import { redact, type Cat } from '../../../../packages/render/src/privacy.ts';

export function openVibe(raw: unknown, lang: string, named: boolean, redaction?: { hide?: Set<Cat>; projectName?: string }) {
  const payload = redaction && (redaction.hide?.size || redaction.projectName?.trim())
    ? redact(raw, redaction.hide ?? new Set(), { projectName: redaction.projectName, lang: lang === 'en' ? 'en' : 'zh' })
    : raw;
  const dialog = document.createElement('dialog'), frame = document.createElement('iframe');
  const title = lang === 'en' ? 'Project Replay' : '项目回顾';
  dialog.className = 'vibe-theater'; dialog.setAttribute('aria-label',title);
  frame.title = title; frame.src = new URL('vibe.html?project',document.baseURI).href;
  function reply(e: MessageEvent) {
    if (e.source !== frame.contentWindow || e.origin !== location.origin) return;
    if (e.data === 'creditia:vibe-ready') frame.contentWindow?.postMessage({type:'creditia:vibe',raw:payload,lang,named:named && !redaction?.hide?.has('people')},location.origin);
    if (e.data === 'creditia:close-vibe') dialog.close();
  }
  window.addEventListener('message',reply);
  dialog.addEventListener('close',()=>{window.removeEventListener('message',reply);dialog.remove();},{once:true});
  dialog.append(frame);document.body.append(dialog);dialog.showModal();frame.focus();
}
