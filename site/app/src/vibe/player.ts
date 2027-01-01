import { esc } from '../../../../packages/render/src/svg.ts';
import { markSvg } from '../../../../packages/render/src/mark.ts';
import { buildReplay, type Replay } from '../../../../packages/render/src/vibe/archive.ts';
import { fillReplay, type ReplayFile } from '../../../../packages/render/src/vibe/document.ts';
import { posterIds, posterSvg, sceneSnapshotSvg } from '../../../../packages/render/src/vibe/posters.ts';
import { number, pick, time, type ToyArt } from '../../../../packages/render/src/vibe/story.ts';
import { details, initial, renderScene, sceneMood, sceneNames } from './scenes.ts';
import { shouldIgnoreArrowKey } from './keyboard.ts';
import { captureFocusKey, closeModalDialog, openModalDialog, restoreFocusKey } from '../focus-lifecycle.ts';

const DEMO_ARCHIVE = {
  schemaVersion: 0,
  project: { name: 'catnap-demo', range: { from: '2026-08-01', to: '2026-08-14' } },
  tzOffset: 8 * 3600,
  totals: { commits: 142, days: 12, linesAdded: 18420, linesSurviving: 15290, tokens: 64200000, sessions: 38 },
  human: { prompts: 94 },
  directors: [{ id: 'h:lin', name: 'Lin' }],
  contributors: [
    { id: 'a:claude-code/claude-opus-5-5', kind: 'agent', harness: 'claude-code', model: 'claude-opus-5-5', roles: ['author'] },
    { id: 'a:codex/gpt-5.6-sol', kind: 'agent', harness: 'codex', model: 'gpt-5.6-sol', roles: ['author'] },
    { id: 'a:cursor/composer-2', kind: 'agent', harness: 'cursor', model: 'composer-2', roles: ['author'] },
    { id: 'h:lin', kind: 'human', name: 'Lin' },
  ],
  breakdown: [
    { contributor: 'a:claude-code/claude-opus-5-5', linesAdded: 10240 },
    { contributor: 'a:codex/gpt-5.6-sol', linesAdded: 5380 },
    { contributor: 'a:cursor/composer-2', linesAdded: 1940 },
    { contributor: 'h:lin', linesAdded: 860 },
  ],
  days: [
    { date: '2026-08-01', by: { 'a:claude-code/claude-opus-5-5': 1620 } },
    { date: '2026-08-02', by: { 'a:claude-code/claude-opus-5-5': 2180, 'a:codex/gpt-5.6-sol': 940 } },
    { date: '2026-08-03', by: { 'a:codex/gpt-5.6-sol': 1420 } },
    { date: '2026-08-04', by: { 'a:claude-code/claude-opus-5-5': 1850, 'a:cursor/composer-2': 620 } },
    { date: '2026-08-05', by: { 'a:claude-code/claude-opus-5-5': 18 } },
    { date: '2026-08-06', by: { 'a:codex/gpt-5.6-sol': 1560, 'a:cursor/composer-2': 740 } },
    { date: '2026-08-07', by: { 'a:claude-code/claude-opus-5-5': 2410 } },
    { date: '2026-08-08', by: { 'a:claude-code/claude-opus-5-5': 2162, 'a:codex/gpt-5.6-sol': 1460, 'a:cursor/composer-2': 580 } },
  ],
  clock: [[24, 18, 9, 4, 1, 0, 0, 0, 2, 5, 8, 7, 4, 6, 9, 11, 8, 6, 5, 7, 10, 14, 17, 21]],
  sessions: [
    { contributor: 'a:claude-code/claude-opus-5-5', start: Date.parse('2026-08-02T16:10:00Z') / 1000, end: Date.parse('2026-08-02T17:45:00Z') / 1000 },
    { contributor: 'a:codex/gpt-5.6-sol', start: Date.parse('2026-08-06T16:20:00Z') / 1000, end: Date.parse('2026-08-06T18:12:00Z') / 1000 },
  ],
  files: [{ path: 'src/vibe/player.ts', lines: 420, by: { 'a:claude-code/claude-opus-5-5': 260, 'a:codex/gpt-5.6-sol': 160 } }],
  units: [{ id: 'c:demo1', title: 'feat: launch Vibe Replay 2.0 emotional stage', date: '2026-08-07', lines: 2410 }],
};

const $ = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const read = (id: string) => JSON.parse($(id).textContent || 'null');
const art: ToyArt = read('#vibe-art'), embedded: ReplayFile | null = read('#vibe-data');
const framed = window.parent !== window && new URLSearchParams(location.search).has('project');
const shell = '<!doctype html>\n'+document.documentElement.outerHTML;
let r: Replay | null = embedded?.replay ?? null, v = initial(embedded?.lang === 'en' ? 'en' : 'zh');
let includeNames = embedded?.named !== false;
let uploadSeq = 0, noticeTimer = 0;
const replayEl = $('#replay'), screen = $('#screen'), dialog = $<HTMLDialogElement>('#details'), input = $<HTMLInputElement>('#archive-input');
const icon = (path: string) => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="${path}"/></svg>`;
$('#creditia-mark').innerHTML = markSvg({ size: 23 });
function status(message: string) {
  const n = $('#notice');
  n.textContent = message; n.hidden = false; clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(()=>{ n.hidden=true; },4600);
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
  const snapshot = $('header [data-act=snapshot]');
  snapshot.hidden = !r;
  snapshot.innerHTML = icon('M4 7h3l2-2h6l2 2h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Zm8 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z') + t('单页快拍','Snapshot');
  const upload = $('header [data-act=upload]');
  upload.innerHTML = icon('M3 8V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v1M3 9h18l-3 10H5Z') + (r?t('换档案','Switch file'):t('打开档案','Open file'));
  $('header [data-act=exit]').hidden = !framed;
  $('header [data-act=exit]').textContent = t('返回','Close');
  for (const lang of ['zh','en']) $(`[data-act=${lang}]`).setAttribute('aria-pressed',String(lang===v.lang));
  const nav = $('.scene-progress');
  nav.hidden = !r;
  $('footer').hidden = !r;
  if (!r) {
    replayEl.removeAttribute('data-scene');
    replayEl.dataset.mood = 'upload';
    screen.innerHTML = `<section class="scene upload-view" tabindex="-1"><img class="toy" src="${art.scroll}" alt=""><h1 tabindex="-1">${t('项目回顾','Project Replay')}</h1><div class="upload-actions"><button class="start" data-act="upload">${t('打开 credits.json','Open credits.json')} <span aria-hidden="true">→</span></button><button class="start secondary" data-act="demo">${t('体验示例档案','Try sample archive')} <span aria-hidden="true">✦</span></button></div></section>`;
    if (wasInScreen || options.moveFocus) restoreFocusKey(screen, focusKey, sceneFocusTarget);
    return;
  }
  replayEl.dataset.scene = String(v.scene + 1);
  replayEl.dataset.mood = sceneMood(v);
  nav.setAttribute('aria-label', t('章节进度', 'Chapter progress'));
  nav.innerHTML = names.map((name, i) => {
    const active = !v.deck && i === v.scene, done = v.deck || i < v.scene;
    const label = `${i + 1} / 8 · ${name}`;
    return `<button type="button" data-act="jump" data-scene="${i}" class="${active ? 'active' : done ? 'done' : ''}"${active ? ' aria-current="step"' : ''} aria-label="${esc(label)}" title="${esc(label)}"><span></span></button>`;
  }).join('');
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
  const isSnapshot = kind === 'snapshot';
  const id = posterIds[v.poster];
  const filename = isSnapshot ? `${prefix}-scene-${String(v.scene + 1).padStart(2, '0')}.png` : `${prefix}-${id}.${kind}`;
  const face = $('#vibe-style').textContent?.match(/@font-face\{[^}]+\}/)?.[0] ?? '';
  const license = $('#font-license').textContent ?? '';
  const rawSvg = isSnapshot ? sceneSnapshotSvg(r, v.lang, v.scene, art, v.trait) : posterSvg(r, v.lang, id, art);
  const svg = rawSvg.replace('<defs>',()=>`<metadata>${esc(license)}</metadata><defs><style>${face}</style>`);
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
    case 'upload': input.click();break;
    case 'demo': ++uploadSeq;r=buildReplay(DEMO_ARCHIVE,includeNames);v=initial(v.lang);$('#notice').hidden=true;paint();break;
    case 'jump': if (!r) break; v.deck=false;v.scene=Math.max(0,Math.min(7,Number(b.dataset.scene)||0));paint();break;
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
      $('.hour-detail').textContent=`${time(h*60)}–${time(h*60+59)}　${r?.hours[h]} ${t('次提交','commits')}`;break;
    }
    case 'trait': v.trait=Number(b.dataset.i);paint();break;
    case 'bubble': b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'));break;
    case 'deck': v.deck=true;v.poster=0;paint({ moveFocus: true });break;
    case 'next-poster': poster(1);break;
    case 'prev-poster': poster(-1);break;
    case 'png': case 'svg': case 'html': case 'snapshot': download(action).catch(()=>status(t('导出失败，请再试一次。','Export failed. Please try again.')));break;
  }
}
document.addEventListener('click',e=>{
  const b=(e.target as Element).closest<HTMLButtonElement>('button[data-act]');
  if(b&&!b.disabled)activate(b);
  if(e.target===dialog){const rect=dialog.getBoundingClientRect();if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)closeModalDialog(dialog);}
});
input.addEventListener('change',async()=>{
  const file=input.files?.[0], seq=++uploadSeq;
  if(!file)return;
  input.value='';
  try {
    const raw=JSON.parse(await file.text()), next=buildReplay(raw,includeNames);
    if(seq!==uploadSeq)return;
    r=next;v=initial(v.lang);$('#notice').hidden=true;paint();
  } catch { if(seq===uploadSeq)status(pick(v.lang)('读不了这份档案，请选择有效的 credits.json。','Could not read this archive. Choose a valid credits.json.')); }
});
if(framed) window.addEventListener('message',e=>{
  if(e.source!==window.parent||e.origin!==location.origin||e.data?.type!=='creditia:vibe')return;
  try{++uploadSeq;includeNames=e.data.named!==false;r=buildReplay(e.data.raw,includeNames);v=initial(e.data.lang==='en'?'en':'zh');paint();}
  catch{status(pick(v.lang)('无法读取当前项目档案。','Could not read the current project archive.'));}
});
window.addEventListener('keydown',e=>{
  if(dialog.open||e.altKey||e.ctrlKey||e.metaKey||!r)return;
  if(e.key==='Escape'){if(v.deck){v.deck=false;paint({ moveFocus: true });}else if(framed)window.parent.postMessage('creditia:close-vibe',location.origin);return;}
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
