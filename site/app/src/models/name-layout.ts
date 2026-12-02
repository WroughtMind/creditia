import { esc } from '../../../../packages/render/src/svg.ts';
import type { Brand } from '../../../../packages/render/src/imprint/model-families.ts';
import { modelNameParts, type Role } from './model-name-parts.ts';
import { glyphBearings } from './ink-edges.ts';
import { pixelEdges } from './pixel-edges.ts';

type Face={family:string;size:number;weight:number;italic?:boolean;rise?:number;pixel?:boolean};
const sans='Helvetica Neue, Arial, PingFang SC, sans-serif', serif='Georgia, Times New Roman, Songti SC, serif';
const mono='Menlo, Consolas, PingFang SC, monospace', rounded='Arial Rounded MT Bold, Trebuchet MS, PingFang SC, sans-serif';
const type=(family:string,size:number,weight:number,italic=false,rise=0):Face=>({family,size,weight,italic,rise});
const display=type(sans,100,850), ceramic=type(rounded,100,850), book=type(serif,100,650);
const plate=type(mono,100,650), block={...type('CreditiaPixel, monospace',100,400),pixel:true};
type Palette={name:Face;version:Face;edition:Face;spec:Face};
const textStyles:Record<Brand,Palette>={
  anthropic:{name:ceramic,edition:type(rounded,75,750),version:type(rounded,58,650),spec:type(serif,42,550,true)},
  openai:{name:display,edition:type(sans,86,750),version:type(sans,86,700),spec:type(mono,41,550)},
  google:{name:book,edition:type(serif,76,600),version:type(serif,60,600),spec:type(serif,43,500,true)},
  mistral:{name:block,edition:{...block,size:60},version:{...block,size:52},spec:{...block,size:40}},
  deepseek:{name:{...book,italic:true},edition:type(serif,65,650,true),version:type(serif,73,700,true),spec:type(serif,43,550,true)},
  alibaba:{name:display,edition:type(sans,72,760),version:type(sans,65,750),spec:type(mono,42,650)},
  moonshot:{name:{...display,italic:true},edition:type(serif,61,650,true),version:type(sans,67,800,true),spec:type(sans,42,600,true)},
  xai:{name:{...display,italic:true},edition:type(sans,61,750,true),version:type(sans,80,850,true),spec:type(mono,42,600)},
  cursor:{name:plate,edition:type(mono,62,650),version:type(mono,67,750,false,15),spec:type(mono,41,550)},
  zhipu:{name:plate,edition:type(sans,48,550,false,24),version:type(mono,66,600),spec:type(mono,40,550)},
  minimax:{name:type('Impact, Haettenschweiler, Arial Narrow, PingFang SC, sans-serif',100,800),edition:type(serif,63,750),version:type(serif,71,800),spec:type(sans,42,650)},
  bytedance:{name:ceramic,edition:type(rounded,68,750),version:type(rounded,53,650),spec:type(serif,42,550,true)},
  meta:{name:ceramic,edition:type(rounded,73,750),version:type(rounded,62,700),spec:type(serif,43,550,true)},
  amazon:{name:book,edition:type(serif,72,650),version:type(mono,55,600),spec:type(mono,42,520)},
  cohere:{name:ceramic,edition:type(rounded,71,750),version:type(mono,53,600),spec:type(serif,44,550)},
  unknown:{name:type(sans,100,690),edition:type(serif,64,550),version:type(mono,58,600),spec:type(mono,42,500)},
};
const originFace=type(mono,40,500);
const canvas=document.createElement('canvas').getContext('2d')!;
const segments=new Intl.Segmenter(undefined,{granularity:'grapheme'});
const round=(v:number)=>Math.round(v*100)/100;
const fontOf=(f:Face)=>(f.italic?'italic ':'')+f.weight+' '+f.size+'px '+f.family;
function metrics(value:string,f:Face) {
  canvas.font=fontOf(f);
  const m=canvas.measureText(value);
  const chars=Array.from(value);
  const advance=f.pixel?chars.length*f.size:m.width;
  const visible=value.trim();
  if(!visible)return {advance,left:0,right:0,ascent:0,descent:0,visible:false};
  const before=value.length-value.trimStart().length,after=value.trimEnd().length;
  const lead=f.pixel?before*f.size:canvas.measureText(value.slice(0,before)).width;
  const trail=f.pixel?(value.length-after)*f.size:canvas.measureText(value.slice(after)).width;
  const ink=Array.from(visible);
  const first=ink[0],last=ink.at(-1)!;
  const left=lead+(f.pixel && pixelEdges.has(first)?pixelEdges.get(first)!.left*f.size:-glyphBearings(first,f.size,canvas.font).left);
  const right=advance-trail-(f.pixel && pixelEdges.has(last)?pixelEdges.get(last)!.right*f.size:glyphBearings(last,f.size,canvas.font).right);
  return {advance,left,right,ascent:f.pixel?f.size*.91:m.actualBoundingBoxAscent,descent:f.pixel?f.size*.08:m.actualBoundingBoxDescent,visible:true};
}
type Run={value:string;role:Role;face:Face;x:number;metrics:ReturnType<typeof metrics>};
type Row={runs:Run[];advance:number;left:number;right:number;ascent:number;descent:number};
function freshRow():Row {return {runs:[],advance:0,left:Infinity,right:-Infinity,ascent:0,descent:0};}

/** A single editable master retains the full identifier, including separators across line breaks. */
export function typesetModel(name:string,brand:Brand,limit:number) {
  const palette=textStyles[brand],pad=10,available=limit-2*pad;
  const rows:Row[]=[];let row=freshRow();
  function line(){if(row.runs.length){rows.push(row);row=freshRow();}}
  function append(value:string,role:Role,f:Face) {
    if(!value)return;
    const m=metrics(value,f),x=row.advance,rise=f.rise || 0;
    row.runs.push({value,role,face:f,x,metrics:m});row.advance+=m.advance;
    if(m.visible) {
      row.left=Math.min(row.left,x+m.left);row.right=Math.max(row.right,x+m.right);
      row.ascent=Math.max(row.ascent,m.ascent+rise);row.descent=Math.max(row.descent,m.descent-rise);
    }
  }
  for(const piece of modelNameParts(name,brand)) {
    let f=piece.role==='origin'?originFace:palette[piece.role];
    if((brand==='google'||brand==='bytedance') && /^flash$/i.test(piece.value))f={...f,italic:true};
    const value=piece.join+piece.value, advance=metrics(value,f).advance;
    if(row.runs.length && advance+row.advance>available)line();
    if(advance<=available)append(value,piece.role,f);
    else for(const {segment} of segments.segment(value)) {
      const width=metrics(segment,f).advance;
      if(row.runs.length && row.advance+width>available)line();
      append(segment,piece.role,f);
    }
    if(piece.role==='origin' && /[/.]$/.test(piece.value))line();
  }
  line();
  let y=pad;
  const inkWidth=Math.max(1,...rows.map(r=>Number.isFinite(r.left)?r.right-r.left:0));
  const bands:{top:number;bottom:number;joint:number}[]=[];
  const spans=rows.map((r,index)=>{
    const left=Number.isFinite(r.left)?r.left:0;

    const top=y,baseline=y+r.ascent;
    const content=r.runs.map(run=>{
      const f=run.face;
      return '<tspan data-name-part="'+run.role+'" x="'+round(pad+run.x-left)+'" y="'+round(baseline-(f.rise||0))+'" font-family="'+esc(f.family)+'" font-size="'+f.size+'" font-weight="'+f.weight+'" font-style="'+(f.italic?'italic':'normal')+'" textLength="'+round(run.metrics.advance)+'" lengthAdjust="spacingAndGlyphs">'+esc(run.value)+'</tspan>';
    }).join('');
    y=baseline+r.descent;
    bands.push({top:index?top:0,bottom:y,joint:top+(y-top)*.55});
    if(index<rows.length-1)y+=8;
    return content;
  }).join('');
  const height=Math.ceil(y+pad);
  if(bands.length)bands[bands.length-1].bottom=height;
  return {width:Math.ceil(inkWidth)+2*pad,height,spans,rows:bands,bounds:{x:pad,y:pad,width:inkWidth,height:Math.max(1,y-pad)}};
}
