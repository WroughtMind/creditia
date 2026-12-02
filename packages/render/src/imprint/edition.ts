import type { Model } from '../data.ts';
import type { Art } from '../export.ts';
import { IMPRINT_BOARD } from '../boards.ts';
import { historyLabels } from '../history.ts';
import { markPaths } from '../mark.ts';
import { esc } from '../svg.ts';
import { factsOf } from './facts.ts';

const titles: Record<string, [string, string]> = {
  share: ['开场封面', 'Opening print'],
  calendar: ['桌上台历', 'Desk calendar'],
  receipt: ['投入小票', 'Work receipt'],
  tier: ['代码贡献', 'Code Credits'],
  clock: ['提交时刻表', 'Commit timetable'],
  persona: ['写法画像', 'Builder persona'],
  tcg: ['收藏闪卡', 'Collector card'],
  stickers: ['模切贴纸', 'Sticker sheet'],
  vinyl: ['黑胶唱盘', 'Vinyl record'],
  hand: ['提示与审阅', 'Prompts and reviews'],
  versions: ['版本贡献', 'Release contributions'],
  badge: ['项目票签', 'Project tag'],
  asterisk: ['项目星号', 'Project asterisk'],
  roll: ['片尾字幕', 'End Credits'],
  people: ['贡献者', 'Contributors'],
  donut: ['代码占比', 'Code shares'],
  waffle: ['百格份额', 'A hundred squares'],
  survival: ['代码留存', 'Code retention'],
  evidence: ['归因凭据', 'Attribution evidence'],
  stream: ['每周新增', 'Weekly additions'],
  areas: ['模块分工', 'Work by module'],
  lanes: ['会话时间线', 'Session timeline'],
  mosaic: ['文件拼图', 'File mosaic'],
  codemap: ['代码地图', 'Code map'],
  byline: ['项目铭牌', 'Project nameplate'],
};
export function printTitle(id: string, lang: Model['lang'], basis?: Model['history']['basis']) {
  return id === 'versions' && basis ? historyLabels(basis, lang).name : titles[id][lang === 'zh' ? 0 : 1];
}
export type Print = { id: string; name: string; art: Art };
export interface Edition {
  project: string;
  range: string;
  lang: Model['lang'];
  prints: Print[];
  skipped: string[];
}
export async function composeEdition(m: Model, render: (id: string) => Art | null | Promise<Art | null>): Promise<Edition> {
  const facts = factsOf(m),
    prints: Print[] = [],
    skipped: string[] = [];
  if (
    !facts.total &&
    !facts.commits &&
    !facts.activeDays &&
    !facts.partners.sessions &&
    !m.tokens &&
    !m.sessions && !m.hand.prompts && !m.hand.reviews && !m.hand.written &&
    !m.linesAdded &&
    !m.linesSurviving &&
    !m.history.buckets.some((b) => b.total > 0) &&
    !m.authors.some((a) => a.lines > 0) &&
    !m.files.some((f) => f.lines > 0) &&
    !m.clock.some((day) => day.some((n) => n > 0)) &&
    !facts.opening.length
  )
    return { project: m.project, range: facts.range, lang: m.lang, prints, skipped: IMPRINT_BOARD.map((p) => p.id) };
  for (const { id } of IMPRINT_BOARD) {
    const art = id === 'versions' && !m.history.buckets.some(b => b.total > 0) ? null : await render(id);
    if (!art) {
      skipped.push(id);
      continue;
    }
    const name = printTitle(id, m.lang, m.history.basis);
    prints.push({ id, name, art });
  }
  return { project: m.project, range: facts.range, lang: m.lang, prints, skipped };
}

export type EditionImage = { id: string; name: string; width: number; height: number; svg: string; png?: string };
/** Images may be local ZIP members or data URLs for the single, fully portable HTML edition. */
export function editionPage(meta: Pick<Edition, 'project' | 'range' | 'lang'>, images: EditionImage[]) {
  const zh = meta.lang === 'zh',
    title = meta.project + ' · ' + (zh ? '立体手记' : 'Imprint');
  const sections = [
    { id: 'featured', title: zh ? '精选主卡' : 'Featured prints', pieces: ['share', 'calendar', 'receipt', 'tier', 'clock'] },
    { id: 'collectibles', title: zh ? '纪念藏品' : 'Collectibles', pieces: ['persona', 'tcg', 'stickers', 'vinyl'] },
    { id: 'charts', title: zh ? '统计图表' : 'Charts and credits' },
  ];
  const sectionOf = (id: string) => sections.find(s => s.pieces?.includes(id)) ?? sections[2];
  const visible = sections.map(s => ({ ...s, works: images.filter(image => sectionOf(image.id) === s) })).filter(s => s.works.length);
  const figure = ({ id, name, width, height, svg, png }: EditionImage) => {
    const download = png ? `<a download="${id}.png" href="${esc(png)}">2× PNG</a>` : `<button type="button" data-png="${id}">2× PNG</button>`;
    const svgLink = svg.startsWith('data:') ? 'data-original' : `href="${esc(svg)}"`;
    return `<figure id="${id}"><button class="art" type="button" aria-label="${esc((zh ? '放大' : 'Enlarge') + ' ' + name)}"><img loading="${id === 'share' ? 'eager' : 'lazy'}" width="${width}" height="${height}" src="${esc(svg)}" alt="${esc(name)}"></button><figcaption><b>${esc(name)}</b><span><a download="${id}.svg" ${svgLink}>SVG</a>${download}</span></figcaption></figure>`;
  };
  const mark = `<svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true">${markPaths({})}</svg>`;
  const count = images.length + (zh ? ' 件作品' : images.length === 1 ? ' print' : ' prints');
  return `<!doctype html>
<html lang="${zh ? 'zh-CN' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>
*{box-sizing:border-box}
:root{color-scheme:light;scroll-behavior:smooth}
body{margin:0;color:#221b2d;background:#FAFAFA;background-image:radial-gradient(#dcd7e4 .85px,transparent .85px);background-size:16px 16px;font-family:Inter,"PingFang SC","Microsoft YaHei",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:1320px;margin:auto;padding:clamp(26px,4.2vw,62px) clamp(18px,4.5vw,66px) 80px}
header{padding-bottom:26px;border-bottom:2px solid #30283a}
.brand{display:flex;align-items:center;gap:8px;font-size:21px;line-height:1;font-weight:850;letter-spacing:-.045em}
h1{font-size:clamp(40px,5.5vw,76px);line-height:1.13;letter-spacing:-.055em;margin:24px 0;overflow-wrap:anywhere}
.header-foot,nav,.meta,figcaption,figcaption span{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.header-foot,figcaption{justify-content:space-between}.header-foot{gap:18px}
.meta span,nav a,figcaption a,figcaption button,dialog button{border:0;border-radius:100px;white-space:nowrap}
.meta span{background:#eeeaf5;color:#514365;padding:7px 13px;font:600 13px/1.3 ui-monospace,"PingFang SC",monospace}
nav a{padding:8px 14px;font-size:13px;font-weight:700;color:#473a59;background:#fff;box-shadow:inset 0 0 0 1px #e1dbe9;text-decoration:none}
nav a:hover,nav a:focus-visible{background:#ede7fb;color:#462379}
section{scroll-margin:20px;margin-top:38px}h2{display:flex;align-items:center;gap:11px;font-size:clamp(20px,2vw,25px);letter-spacing:-.035em;line-height:1.25;margin:0 0 17px}h2:before{content:"";width:10px;height:10px;border-radius:50%;background:#9972d5}#collectibles h2:before{background:#ed8754}#charts h2:before{background:#328c82}
.prints{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));align-items:start;gap:24px}
figure{margin:0;min-width:0;grid-column:span 6;border-radius:18px;overflow:hidden;background:#fff;box-shadow:0 10px 28px rgba(28,22,45,0.07)}
#share,#tier{grid-column:span 8}#calendar,#receipt{grid-column:span 4}
#clock,#codemap,#lanes,#stream,#byline{grid-column:1/-1}
.art{display:block;width:100%;padding:0;border:0;background:transparent;text-align:inherit;cursor:zoom-in}.art img{display:block;width:100%;height:auto}
figcaption{min-height:59px;padding:12px clamp(13px,1.4vw,21px);gap:8px;line-height:1.25}figcaption b{font-size:16px;letter-spacing:-.02em}
figcaption a,figcaption button{font:650 12px/1.3 ui-monospace,monospace;color:#544667;background:#f3eff8;padding:6px 11px;text-decoration:none;cursor:pointer}
figcaption a:hover,figcaption button:hover{background:#e6dbf5}
:focus-visible{outline:3px solid #8051cc;outline-offset:2px}.art:focus-visible{outline-offset:-4px}
dialog{position:fixed;border:0;color:#201a29;border-radius:18px;overflow:auto;padding:0;width:fit-content;max-width:94vw;max-height:94vh;box-shadow:0 24px 90px #20162755;background:#fff}
dialog[open]{animation:zoom-in .18s ease-out}dialog::backdrop{background:#21192dd6}dialog header{position:sticky;top:0;display:flex;align-items:center;justify-content:space-between;gap:24px;background:#fff;padding:12px 16px;border:0;z-index:1}
dialog button{background:#32253e;color:#fff;cursor:pointer;font:inherit;padding:5px 14px}dialog img{display:block;width:auto;height:auto;max-width:min(90vw,1250px);margin:auto}
output{display:block;color:#912a42;margin-top:16px}
@keyframes zoom-in{from{opacity:.5;transform:scale(.975)}to{opacity:1;transform:scale(1)}}
@media(max-width:760px){.prints{gap:18px}figure,#share,#tier,#calendar,#receipt{grid-column:1/-1}.header-foot{align-items:flex-start;flex-direction:column}section{margin-top:28px}}
@media(prefers-reduced-motion:reduce){:root{scroll-behavior:auto}dialog[open]{animation:none}}
</style></head><body><main><header><div class="brand">${mark}creditia</div><h1>${esc(title)}</h1><div class="header-foot"><div class="meta">${meta.range ? '<span>' + esc(meta.range) + '</span>' : ''}<span>${count}</span></div><nav aria-label="${zh ? '作品分区' : 'Print sections'}">${visible.map(s => `<a href="#${s.id}">${s.title}</a>`).join('')}</nav></div></header>
${visible.map(s => `<section id="${s.id}"><h2>${s.title}</h2><div class="prints">${s.works.map(figure).join('\n')}</div></section>`).join('\n')}
<output role="status"></output></main><dialog aria-labelledby="zoom-title"><header><b id="zoom-title"></b><button type="button" autofocus>${zh ? '收起' : 'Close'}</button></header><img alt=""></dialog>
<script>
const viewer=document.querySelector('dialog'), preview=viewer.querySelector('img');
for(const link of document.querySelectorAll('a[data-original]'))link.href=link.closest('figure').querySelector('img').src;
viewer.querySelector('button').onclick=()=>viewer.close();
viewer.addEventListener('click',e=>{if(e.target===viewer){const r=viewer.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)viewer.close()}});
viewer.addEventListener('close',()=>preview.removeAttribute('src'));
document.querySelector('main').addEventListener('click',async e=>{
  const btn=e.target.closest('figure button');if(!btn)return;
  const pic=btn.closest('figure').querySelector('img');
  if(btn.classList.contains('art')){preview.src=pic.src;preview.alt=pic.alt;document.querySelector('#zoom-title').textContent=pic.alt;viewer.showModal();viewer.scrollTop=0;return}
  btn.disabled=true;
  try{
    await pic.decode();
    const canvas=document.createElement('canvas');canvas.width=2*pic.naturalWidth;canvas.height=2*pic.naturalHeight;
    canvas.getContext('2d').drawImage(pic,0,0,canvas.width,canvas.height);
    const blob=await new Promise((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(Error('PNG')),'image/png'));
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=btn.dataset.png+'.png';
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }catch(err){document.querySelector('output').textContent=String(err.message||err)}finally{btn.disabled=false}
});</script></body></html>`;
}
