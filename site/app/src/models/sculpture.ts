import { sculptures } from './sculpture-assets.ts';
import { editionPhotos, type EditionPhoto } from './edition-assets.ts';
import { localId, type Brand } from '../../../../packages/render/src/imprint/model-families.ts';
import { familyInscription, glassNote, paperMargin, wrapInscription, type Inscription } from './version-lettering.ts';

const stems:Partial<Record<Brand,string[]>>={
  anthropic:['claudeSonnet55','claudeFable51','claudeFable52','claudeHaiku55','claudeOpus55','fable','opus','sonnet'],openai:['gpt62Astra','gpt62Sol','gpt61Terra','gpt6Luna','gpt61Sol','gpt6Astra','gpt'],
  google:['gemini','gemma'],mistral:['mistral','ministral'],deepseek:['deepseek'],alibaba:['qwen3Coder','qwen3','qwen'],
  moonshot:['kimi'],xai:['grok'],cursor:['composer'],zhipu:['glm'],minimax:['minimax'],bytedance:['doubao'],
  meta:['llama4Maverick','llama4Scout','llama','muse'],amazon:['nova'],cohere:['command'],
};
const pad=8;
export type InkBox={x:number;y:number;width:number;height:number};
type Align=EditionPhoto['align'];
const group=(svg:string,x:number,y:number)=>!x&&!y?svg:'<g transform="translate('+x+' '+y+')">'+svg+'</g>';
const prefixes=new Map<string,RegExp>();
function matchLength(name:string,word:string) {
  let pattern=prefixes.get(word);
  if(!pattern) {
    const parts=word.split(/[\s_\p{Pd}]+/u).map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
    const boundary=/\d$/.test(word)?'(?![\\p{L}\\p{M}\\d.])':'(?![\\p{L}\\p{M}.])';
    pattern=new RegExp('^'+parts.join('[\\s_\\p{Pd}]+')+boundary,'iu');
    prefixes.set(word,pattern);
  }
  return pattern.exec(name)?.[0].length ?? 0;
}
function image(file:string,w:number,h:number) {
  return '<image width="'+w+'" height="'+h+'" xlink:href="'+file+'"/>';
}

// Inline editions share an optical baseline. Wrapped specifications start at the title's left edge.
function attach(main:Inscription,note:Inscription,align:Align,usable:number,tag:string,gap=12):Inscription {
  const detail='<g '+tag+'>'+note.svg+'</g>';
  if(align!=='under-start' && main.width+gap+note.width<=usable) {
    const h=Math.max(main.height,note.height),base=align==='baseline';
    return {width:main.width+gap+note.width,height:h,svg:group(main.svg,0,base?h-main.height:0)+group(detail,main.width+gap,base?h-note.height:0)};
  }
  return {width:Math.max(main.width,note.width),height:main.height+8+note.height,
    svg:main.svg+group(detail,0,main.height+8)};
}

function editionFor(brand:Brand,tail:string) {
  const label=tail.replace(/^[-\s]+/,'');
  const same=editionPhotos.filter(e=>e.brand===brand && matchLength(label,e.label));
  const photo=same.sort((a,b)=>b.label.length-a.label.length)[0];
  if(!photo)return;
  const height=photo.size,width=height*photo.width/photo.height;
  // A compound ID keeps its connecting hyphen. Colour the joint like the edge of its own material.
  const joints:Partial<Record<Brand,string>>={openai:'#5a6a61',deepseek:'#32668e',moonshot:'#233551',zhipu:'#609bb5',minimax:'#c33775'};
  const joint=tail.startsWith('-') && (photo.align==='baseline' || photo.align==='cap')?(brand==='openai'?14:22):0;
  const dash=joint?'<path d="M0 '+height*.57+'h'+(joint===14?10:15)+'" stroke="'+(joints[brand]||'#535465')+'" stroke-width="5"/>':'';
  return {align:photo.align,label:photo.label,rest:label.slice(matchLength(label,photo.label)).trim(),
    note:{width:width+joint,height,svg:dash+group(image(photo.file,width,height),joint,0)}};
}
function fitted(brand:Brand,tail:string,usable:number,name:string) {
  const natural=familyInscription(brand,tail,name);
  return natural.width<=usable?natural:wrapInscription(tail,brand,usable,name);
}

export function sculptureFor(name:string,brand:Brand,maxWidth:number) {
  const keys=stems[brand] || [];
  let rest=localId(name),head=name.slice(0,name.length-rest.length);
  const match=()=>keys.find(k=>matchLength(rest,sculptures[k].word));
  let key=match();
  if(!key && brand==='anthropic' && /^Claude[ -]/i.test(rest)) {
    head+=rest.slice(0,6).trimEnd();rest=rest.slice(6).trimStart();key=match();
  }
  if(!key)return;
  const photo=sculptures[key],tail=rest.slice(matchLength(rest,photo.word)).trim(),usable=maxWidth-2*pad;
  const ratio=photo.width/photo.height,artW=Math.min(Math.round(104*ratio),usable),artH=artW/ratio;
  let main:Inscription={width:artW,height:artH,svg:image(photo.file,artW,artH)};
  const spec=brand==='alibaba'?/(?:^|[-\s])(\d+(?:\.\d+)?[BM](?:-A[\d.]+[BM])?)(?:[-\s]+(.+))?$/i.exec(tail):
    brand==='meta'?/(?:^|[-\s])(\d+(?:\.\d+)?[BM](?:-\d+E)?)(?:[-\s]+(.+))?$/i.exec(tail):null;
  let titleTail=spec?tail.slice(0,spec.index):tail;
  const edition=titleTail?editionFor(brand,titleTail):undefined;
  if(edition) {
    let note=edition.note,align=edition.align;
    titleTail=edition.rest;
    if(brand==='bytedance' && /^\d{6,8}$/.test(titleTail)) {
      note=attach(note,familyInscription(brand,titleTail,name),'under-start',usable,'data-snapshot=""');
      align='cap';
      titleTail='';
    }
    main=attach(main,note,align,usable,'data-edition="'+edition.label+'"',brand==='openai'?8:12);
  }
  if(titleTail) {
    const align=edition?'under-start':brand==='cursor'?'cap':'baseline';
    main=attach(main,fitted(brand,titleTail,usable,name),align,usable,'data-inscription=""',brand==='openai'?8:12);
  }
  if(spec) {
    let note=brand==='alibaba'?paperMargin(spec[1],spec[2]):glassNote(spec[1],spec[2]);
    if(note.width>usable)note=fitted(brand,spec[0].trim(),usable,name);
    main=attach(main,note,'under-start',usable,'data-inscription=""');
  }
  if(head) {
    const label=familyInscription(brand,head,name);
    main={width:Math.max(main.width,label.width),height:label.height+5+main.height,svg:label.svg+group(main.svg,0,label.height+5)};
  }
  const width=Math.ceil(main.width+2*pad),height=Math.ceil(main.height+2*pad);
  const treatment=!tail && !head?'whole':edition?'edition':spec?'specification':'composed';
  return {key,treatment,width,height,bounds:{x:pad,y:pad,width:main.width,height:main.height},artW,artH,
    photoY:pad,plate:group(main.svg,pad,pad)};
}
