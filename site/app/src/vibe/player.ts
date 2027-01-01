import { esc } from '../../../../packages/render/src/svg.ts';
import { markSvg } from '../../../../packages/render/src/mark.ts';
import { availableYears, formatWindowLabel, parseDateWindow, type DateWindow } from '../../../../packages/render/src/slice.ts';
import { buildReplay, type Lang, type Replay } from '../../../../packages/render/src/vibe/archive.ts';
import { fillReplay, type ReplayFile } from '../../../../packages/render/src/vibe/document.ts';
import { posterIds, posterSvg } from '../../../../packages/render/src/vibe/posters.ts';
import { number, pick, time, type ToyArt } from '../../../../packages/render/src/vibe/story.ts';
import { details, initial, renderScene, sceneNames } from './scenes.ts';
import { shouldIgnoreArrowKey } from './keyboard.ts';
import { captureFocusKey, closeModalDialog, openModalDialog, restoreFocusKey } from '../focus-lifecycle.ts';

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const read = (id: string) => JSON.parse($(id).textContent || 'null');
const art: ToyArt = read('#vibe-art'), embedded: ReplayFile | null = read('#vibe-data');
const framed = window.parent !== window && new URLSearchParams(location.search).has('project');
const shell = '<!doctype html>\n'+document.documentElement.outerHTML;
let r: Replay | null = embedded?.replay ?? null, v = initial(embedded?.lang === 'en' ? 'en' : 'zh');
let includeNames = embedded?.named !== false;
let sourceRaw: unknown = null, activeWindow: DateWindow | null = null, periodOpen = false, periodError = '';
let uploadSeq = 0, noticeTimer = 0;
const screen = $('#screen'), dialog = $<HTMLDialogElement>('#details'), input = $<HTMLInputElement>('#archive-input');
const periodWrap = $<HTMLElement>('#period-wrap'), periodBtn = $<HTMLButtonElement>('#period-btn'), periodPop = $<HTMLElement>('#period-pop');
const icon = (path: string) => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="${path}"/></svg>`;
$('#creditia-mark').innerHTML = markSvg({ size: 23 });
function status(message: string) {
  const n = $('#notice');
  n.textContent = message; n.hidden = false; clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(()=>{ n.hidden=true; },4600);
}
function renderPeriod() {
  if (!sourceRaw) { periodWrap.hidden = true; periodPop.hidden = true; periodOpen = false; return; }
  const t = pick(v.lang);
  periodWrap.hidden = false;
  periodBtn.textContent = formatWindowLabel(activeWindow, v.lang) + ' ▾';
  periodBtn.setAttribute('aria-label', t('选择时间范围', 'Select date range'));
  periodBtn.setAttribute('aria-expanded', String(periodOpen));
  periodPop.hidden = !periodOpen;
  if (!periodOpen) return;
  const years = availableYears(sourceRaw);
  const isAll = !activeWindow || (!activeWindow.from && !activeWindow.to);
  const isYear = (y: string) => activeWindow?.from === `${y}-01-01` && activeWindow?.to === `${y}-12-31`;
  periodPop.innerHTML = `<div class="period-list" role="group" aria-label="${t('快速选择时间段', 'Quick periods')}">`
    + `<button type="button" data-act="period-all" aria-pressed="${isAll}">${t('全部时间', 'All time')}</button>`
    + years.map(y => `<button type="button" data-act="period-year" data-year="${y}" aria-pressed="${isYear(y)}">${y}</button>`).join('')
    + `</div><form class="period-custom" id="period-form">`
    + `<label><span>${t('起始日期', 'From')}</span><input type="date" name="from" value="${esc(activeWindow?.from ?? '')}"></label>`
    + `<label><span>${t('结束日期', 'To')}</span><input type="date" name="to" value="${esc(activeWindow?.to ?? '')}"></label>`
    + (periodError ? `<p class="period-error" role="alert">${esc(periodError)}</p>` : '')
    + `<button type="submit" class="period-apply">${t('应用范围', 'Apply range')}</button></form>`;
}
function applyPeriod(next: DateWindow | null) {
  if (!sourceRaw) return;
  activeWindow = next;
  periodError = '';
  periodOpen = false;
  r = buildReplay(sourceRaw, includeNames, activeWindow);
  v.trait = 0;
  paint();
}
function sceneFocusTarget(): HTMLElement | null {
  return screen.querySelector<HTMLElement>('h1, h2, .scene') ?? screen;
}
function paint(options: { moveFocus?: boolean } = {}) {
  const prevActive = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const wasInScreen = Boolean(prevActive && screen.contains(prevActive));
  const focusKey = wasInScreen ? captureFocusKey(screen) : null;
  const t = pick(v.lang), names = sceneNames(v.lang);
  document.documentElement.lang = v.lang === 'zh' ? 'zh-CN' : 'en';
  document.title = [r?.name,t('项目回顾','Replay'),'Creditia'].filter(Boolean).join(' · ');
  $('.project-label').textContent = r?.name ?? '';
  const upload = $('header [data-act=upload]');
  upload.innerHTML = icon('M3 8V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v1M3 9h18l-3 10H5Z') + (r?t('换档案','Switch file'):t('打开档案','Open file'));
  $('header [data-act=exit]').hidden = !framed;
  $('header [data-act=exit]').textContent = t('返回','Close');
  for (const lang of ['zh','en']) $(`[data-act=${lang}]`).setAttribute('aria-pressed',String(lang===v.lang));
  renderPeriod();
  $('footer').hidden = !r;
  if (!r) {
    screen.innerHTML = `<section class="scene upload-view" tabindex="-1"><img class="toy" src="${art.scroll}" alt=""><h1 tabindex="-1">${t('项目回顾','Project Replay')}</h1><button class="start" data-act="upload">${t('打开 credits.json','Open credits.json')} <span>→</span></button></section>`;
    if (wasInScreen || options.moveFocus) restoreFocusKey(screen, focusKey, sceneFocusTarget);
    return;
  }
  screen.innerHTML = renderScene(r,v,art);
  screen.scrollTop = 0;
  const prev = $<HTMLButtonElement>('footer [data-act=prev]');
  prev.disabled = v.scene===0;
  prev.querySelector('span')!.textContent = v.deck?t('返回贴纸','Stickers'):t('上一页','Previous');
  $('footer [data-act=next] span').textContent = v.deck?t('从头看','Replay'):v.scene===7?t('分享海报','Posters'):t('下一页','Next');
  $('.progress').textContent = `${String(v.scene+1).padStart(2,'0')} / 08`;
  $('.progress').setAttribute('aria-label',`${v.scene+1} / 8 · ${names[v.scene]}`);
  if (v.scene===4) screen.querySelector('.day-strip .on')?.scrollIntoView({block:'nearest',inline:'center'});
  const lostToDisabled = prevActive === prev && prev.disabled;
  if (wasInScreen || lostToDisabled) {
    restoreFocusKey(screen, options.moveFocus ? null : focusKey, sceneFocusTarget);
  } else if (options.moveFocus && (!prevActive || prevActive === document.body)) {
    restoreFocusKey(screen, null, sceneFocusTarget);
  }
}
function move(step: number) {
  if (!r) return;
  if (v.deck) { v.deck=false; v.scene=step>0?0:7; }
  else if (v.scene===7 && step>0) v.deck=true;
  else v.scene=Math.max(0,Math.min(7,v.scene+step));
  paint({ moveFocus: true });
}
function poster(step: number) { v.poster=(v.poster+step+posterIds.length)%posterIds.length;paint({ moveFocus: false }); }
function disk(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href=url; a.download=filename; document.body.append(a); a.click(); a.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),30000);
}
async function download(kind: string) {
  if (!r) return;
  const prefix = (r.name || 'creditia').replace(/[^\p{L}\p{N}._-]+/gu,'-').slice(0,80) || 'creditia';
  if (kind==='html') return disk(new Blob([fillReplay(shell,{replay:r,lang:v.lang,named:includeNames})],{type:'text/html;charset=utf-8'}),prefix+'-vibe.html');
  const id = posterIds[v.poster], filename = `${prefix}-${id}.${kind}`;
  const face = $('#vibe-style').textContent?.match(/@font-face\{[^}]+\}/)?.[0] ?? '';
  const license = $('#font-license').textContent ?? '';
  const svg = posterSvg(r,v.lang,id,art).replace('<defs>',()=>`<metadata>${esc(license)}</metadata><defs><style>${face}</style>`);
  if (kind==='svg') return disk(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}),filename);
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  await img.decode();
  const canvas=document.createElement('canvas'); canvas.width=1080; canvas.height=1440;
  const ctx=canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(img,0,0,canvas.width,canvas.height);
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
  if (!blob) throw new Error('PNG unavailable');
  disk(blob,filename);
}
function showDetails(action: string, button: HTMLElement) {
  if (!r) return;
  $('.dialog-content').innerHTML=details(r,v.lang,action,Number(button.dataset.p),Number(button.dataset.j));
  $('.dialog-content h2').id='detail-title';$('.dismiss').setAttribute('aria-label',pick(v.lang)('关闭','Close'));
  openModalDialog(dialog, { opener: button, labelledBy: 'detail-title', initialFocus: () => $('.dismiss') });
}
function activate(b: HTMLButtonElement) {
  const action=b.dataset.act, t=pick(v.lang);
  switch(action) {
    case 'zh': case 'en': v.lang=action;paint();break;
    case 'period-toggle': periodOpen=!periodOpen;periodError='';renderPeriod();break;
    case 'period-all': applyPeriod(null);break;
    case 'period-year': {
      const y = b.dataset.year;
      if (y) applyPeriod(parseDateWindow({ year: y }, v.lang));
      break;
    }
    case 'upload': input.click();break;
    case 'prev': move(-1);break;
    case 'next': move(1);break;
    case 'exit': if (framed) window.parent.postMessage('creditia:close-vibe',location.origin);break;
    case 'roll-up': case 'roll-down': {
      const reel=$('.reel');
      reel.scrollBy({top:(action==='roll-up'?-1:1)*reel.clientHeight*.78,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});break;
    }
    case 'price': case 'tools': case 'model': showDetails(action,b);break;
    case 'dismiss': closeModalDialog(dialog);break;
    case 'day': {
      const d=r?.days.find(d=>d.date===b.dataset.date);
      if (!d) break;
      for(const btn of screen.querySelectorAll('.day-strip button')) {btn.setAttribute('aria-pressed',String(btn===b));btn.classList.toggle('on',btn===b);}
      $('.day-detail').textContent = `${d.date}　${d.lines===null?t('新增行未记录','Additions unrecorded'):'+'+number(d.lines)+' '+t('行','lines')}`;break;
    }
    case 'hour': {
      const h=Number(b.dataset.hour);
      for(const btn of screen.querySelectorAll('.clock-strip button')) {btn.setAttribute('aria-pressed',String(btn===b));btn.classList.toggle('on',btn===b);}
      const unit = r?.hoursSource === 'sessions' ? t('次会话','sessions') : t('次提交','commits');
      $('.hour-detail').textContent=`${time(h*60)}–${time(h*60+59)}　${r?.hours[h]} ${unit}`;break;
    }
    case 'trait': v.trait=Number(b.dataset.i);paint();break;
    case 'bubble': b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'));break;
    case 'deck': v.deck=true;v.poster=0;paint({ moveFocus: true });break;
    case 'next-poster': poster(1);break;
    case 'prev-poster': poster(-1);break;
    case 'png': case 'svg': case 'html': download(action).catch(()=>status(t('导出失败，请再试一次。','Export failed. Please try again.')));break;
  }
}
document.addEventListener('click',e=>{
  const b=(e.target as Element).closest<HTMLButtonElement>('button[data-act]');
  if(b&&!b.disabled)activate(b);
  if(periodOpen && !(e.target as Element).closest('#period-wrap')) { periodOpen = false; periodError = ''; renderPeriod(); }
  if(e.target===dialog){const rect=dialog.getBoundingClientRect();if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)closeModalDialog(dialog);}
});
periodPop.addEventListener('submit',e=>{
  e.preventDefault();
  const form = e.target as HTMLFormElement;
  const from = (form.elements.namedItem('from') as HTMLInputElement | null)?.value ?? '';
  const to = (form.elements.namedItem('to') as HTMLInputElement | null)?.value ?? '';
  try {
    const next = !from && !to ? null : parseDateWindow({ ...(from ? { from } : {}), ...(to ? { to } : {}) }, v.lang);
    applyPeriod(next);
  } catch (err: any) {
    periodError = err?.message ?? String(err);
    renderPeriod();
  }
});
input.addEventListener('change',async()=>{
  const file=input.files?.[0], seq=++uploadSeq;
  if(!file)return;
  input.value='';
  try {
    const raw=JSON.parse(await file.text()), next=buildReplay(raw,includeNames);
    if(seq!==uploadSeq)return;
    sourceRaw=raw;activeWindow=null;periodOpen=false;periodError='';
    r=next;v=initial(v.lang);$('#notice').hidden=true;paint();
  } catch { if(seq===uploadSeq)status(pick(v.lang)('读不了这份档案，请选择有效的 credits.json。','Could not read this archive. Choose a valid credits.json.')); }
});
if(framed) window.addEventListener('message',e=>{
  if(e.source!==window.parent||e.origin!==location.origin||e.data?.type!=='creditia:vibe')return;
  try{
    ++uploadSeq;includeNames=e.data.named!==false;
    sourceRaw=e.data.raw;activeWindow=e.data.window??null;periodOpen=false;periodError='';
    r=buildReplay(sourceRaw,includeNames,activeWindow);v=initial(e.data.lang==='en'?'en':'zh');paint();
  }
  catch{status(pick(v.lang)('无法读取当前项目档案。','Could not read the current project archive.'));}
});
window.addEventListener('keydown',e=>{
  if(dialog.open||e.altKey||e.ctrlKey||e.metaKey||!r)return;
  if((e.target as Element)?.closest?.('input,textarea'))return;
  if(e.key==='Escape'){if(periodOpen){periodOpen=false;periodError='';renderPeriod();return;}if(v.deck){v.deck=false;paint({ moveFocus: true });}else if(framed)window.parent.postMessage('creditia:close-vibe',location.origin);return;}
  if(e.key!=='ArrowRight'&&e.key!=='ArrowLeft')return;
  if(shouldIgnoreArrowKey(e))return;
  e.preventDefault();const step=e.key==='ArrowRight'?1:-1;
  if(v.deck)poster(step);else move(step);
});
let start: {x:number;y:number}|null=null;
screen.addEventListener('touchstart',e=>{
  start=e.touches.length===1&&!(e.target as Element).closest('.day-strip,.traits,.reel')?{x:e.touches[0].clientX,y:e.touches[0].clientY}:null;
},{passive:true});
screen.addEventListener('touchend',e=>{
  if(!start)return;
  const dx=e.changedTouches[0].clientX-start.x, dy=e.changedTouches[0].clientY-start.y;start=null;
  if(Math.abs(dx)<45||Math.abs(dx)<1.5*Math.abs(dy)||!r)return;
  if(v.deck)poster(dx<0?1:-1);
  else if(v.scene===7){v.deck=true;paint();}
  else move(dx<0?1:-1);
},{passive:true});
screen.addEventListener('touchcancel',()=>{start=null;});
paint();
if (framed) window.parent.postMessage('creditia:vibe-ready',location.origin);
