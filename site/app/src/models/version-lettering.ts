import { esc } from '../../../../packages/render/src/svg.ts';
import type { Brand } from '../../../../packages/render/src/imprint/model-families.ts';
import { glyphBearings } from './ink-edges.ts';

// All coordinates are in the same optical em as the photographed letters.
const sans = 'Helvetica Neue, Arial, sans-serif';
const serif = 'Georgia, Times New Roman, serif';
const rounded = 'Arial Rounded MT Bold, Trebuchet MS, Arial, sans-serif';
const mono = 'Menlo, Consolas, monospace';
const pixel = 'CreditiaPixel, monospace';
const ctx = document.createElement('canvas').getContext('2d')!;
type Face = {size:number; weight:number; family:string; italic?:boolean};
const face = (size:number, weight:number, family=sans, italic=false):Face => ({size,weight,family,italic});
const n = (value:number) => Math.round(value*100)/100;

// Align visible ink, including an italic's overhang, rather than the invisible font bearings.
function setting(value:string, f:Face) {
  ctx.font = (f.italic?'italic ':'')+f.weight+' '+f.size+'px '+f.family;
  const m=ctx.measureText(value);
  const letters=Array.from(value);
  const advance=f.family===pixel?letters.length*f.size:m.width;
  const left=f.family===pixel?0:glyphBearings(letters[0],f.size,ctx.font).left;
  const right=f.family===pixel?0:glyphBearings(letters.at(-1)!,f.size,ctx.font).right;
  const width=advance+left-right;
  return {
    width:n(Math.max(1,width)),
    draw(x:number,baseline:number,fill:string,attrs='') {
      return '<text x="'+n(x+left)+'" y="'+n(baseline)+'" font-family="'+esc(f.family)+'" font-size="'+f.size+'" font-weight="'+f.weight+'" font-style="'+(f.italic?'italic':'normal')+'" textLength="'+n(advance)+'" lengthAdjust="spacingAndGlyphs" fill="'+fill+'" '+attrs+'>'+esc(value)+'</text>';
    },
  };
}
const rule = (d:string,color:string,width=1) => '<path d="'+d+'" fill="none" stroke="'+color+'" stroke-width="'+width+'" stroke-linecap="round" stroke-linejoin="round"/>';
const lines = (body:string,x:number,y:number) => '<g transform="translate('+n(x)+' '+n(y)+')">'+body+'</g>';
export type Inscription = {width:number; height:number; svg:string};
const inscription = (width:number,height:number,svg:string):Inscription => ({width:Math.ceil(width),height,svg});

/** Keep the fold just long enough for the printed specification, including its turned corner. */
export function paperMargin(capacity:string,edition?:string) {
  const print=setting([capacity,edition].filter(Boolean).join(' · '),face(33,700,sans));
  const width=Math.ceil(print.width)+42, fold=width-15;
  const paper='<path d="M0 3H'+width+'L'+fold+' 53H0Z" fill="#e5d6f4"/>'+
    '<path d="M'+(width-23)+' 3h23l-15 50h-15Z" fill="#d3bde7"/>'+
    rule('M1 52H'+(fold-1),'#bda6ce');
  return inscription(width,54,paper+print.draw(13,39,'#4e3269'));
}

function caption(text:string,fill:string,stroke:string,ink:string,size=31):Inscription {
  const print=setting(text,face(size,650,sans));
  const width=Math.ceil(print.width)+32, height=size+20;
  const pill='<rect x="1" y="1" width="'+(width-2)+'" height="'+(height-2)+'" rx="'+(height/2)+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="2"/>';
  return inscription(width,height,pill+print.draw(16,size+7,ink));
}

export function glassNote(capacity:string,edition?:string) {
  return caption([capacity,edition].filter(Boolean).join(' · '),'#e3efff','#a0c4eb','#20578f',39);
}

// Inline editions finish on the main name's baseline. Split a version from an edition only when its syntax matches.
export function familyInscription(brand:Brand,tail:string,subject=''):Inscription {
  const text=tail.replace(/^[-\s]+/,'') || tail;
  const pair=/^(\S+)[ -]+(.+)$/.exec(text);
  if(brand==='amazon' || brand==='cohere' || (brand==='meta' && /^Muse\b/i.test(subject))) {
    const fields= /^(.*?)\s+(v\d+:\d+|\d{2}-\d{4}|\d+\.\d+)$/.exec(text);
    const cohere=brand==='cohere',nova=brand==='amazon',main=fields?.[1] || text;
    const light=/\b(?:Lite|Spark)\b/i.test(main),ember=/\bEmber\b/.test(main);
    const ink=cohere?'#204d40':nova?'#75400e':ember?'#413d68':'#164982';
    const rim=cohere?'#c4d1ac':nova?'#e9b067':ember?'#da9a74':'#86bfdf';
    const title=setting(main,face(light?51:61,cohere?770:light?560:690,nova?serif:rounded));
    if(fields) {
      const tag=caption(fields[2],nova?'#f9ead2':cohere?'#edf2e5':ember?'#f5eae5':'#e6f2fc',rim,ink);
      const x=title.width+14, y=61-tag.height;
      return inscription(x+tag.width,62,title.draw(2,56,rim)+title.draw(0,54,ink)+lines(tag.svg,x,y));
    }
    return inscription(title.width+2,59,title.draw(2,54,rim)+title.draw(0,52,ink));
  }
  if(brand==='google' && pair) {
    const style=face(60,650,'Times New Roman, Times, serif',pair[2]==='Flash');
    const version=setting(pair[1],style),tier=setting(pair[2],style),x=version.width+14;
    return inscription(x+tier.width+2,66,version.draw(0,60,'#473970')+tier.draw(x,60,'#473970'));
  }
  if(brand==='mistral') {
    const tile=setting(text,face(36,400,pixel));
    return inscription(tile.width+2,46,tile.draw(2,41,'#8c321d')+tile.draw(0,38,'#ae471e'));
  }
  if(brand==='deepseek') {
    const glaze=setting(text,face(69,700,serif,true));
    return inscription(glaze.width+2,67,glaze.draw(1.5,60,'#78aad2')+glaze.draw(0,58,'#214b9b')+
      rule('M2 64Q'+n(glaze.width*.3)+' 60 '+n(glaze.width*.57)+' 63T'+n(glaze.width)+' 60','#688ec5',1.8));
  }
  if(brand==='moonshot' && pair) {
    const code=setting(pair[1],face(59,800,sans,true)), edition=setting(pair[2],face(39,520,serif,true));
    const x=code.width+12;
    return inscription(x+edition.width,62,code.draw(0,54,'#263a68')+edition.draw(x,54,'#305393'));
  }
  if(brand==='xai' || brand==='cursor' || brand==='minimax') {
    const plate=setting(text,brand==='xai'?face(77,900,sans,true):brand==='cursor'?face(65,750,mono):face(64,900,sans));
    if(brand==='xai')return inscription(plate.width+3,74,plate.draw(3,67,'#939698')+plate.draw(0,65,'#27282c'));
    if(brand==='cursor')return inscription(plate.width+4,65,plate.draw(4,60,'#51524e')+plate.draw(2,58,'#c7c5b8')+plate.draw(0,56,'#343833'));
    return inscription(plate.width+6,65,plate.draw(0,58,'#23a0b2')+plate.draw(6,55,'#e95147')+plate.draw(3,56,'#942657'));
  }
  if(brand==='zhipu') {
    const number=setting(pair?.[1] || text,face(60,550,mono)), edition=pair?setting(pair[2],face(37,500,sans)):null;
    const x=number.width+13,width=edition?x+edition.width:number.width;
    return inscription(width,65,number.draw(0,55,'#244f70')+(edition?edition.draw(x,32,'#376184'):'')+
      rule('M0 63H'+n(width)+'v-4','#70a2bf',1.5));
  }
  if(brand==='bytedance') {
    if(/^\d{6,8}$/.test(text))return caption(text,'#eeebf7','#cbc5e0','#5B528A');
    const parts=/^(Seed)\s+([\d.]+)(?:\s+(.+))?$/.exec(text);
    if(parts) {
      const seed=setting(parts[1],face(52,750,rounded)), version=setting(parts[2],face(40,700,rounded));
      const tier=parts[3]?setting(parts[3],face(39,600,serif,true)):null;
      const x=seed.width+10,end=x+version.width;
      return inscription(end+(tier?12+tier.width:0),57,seed.draw(0,49,'#b5abd9')+seed.draw(0,47,'#524a81')+
        version.draw(x,46,'#635f8d')+(tier?tier.draw(end+12,30,'#695196'):''));
    }
  }
  if(brand==='anthropic') {
    const name=setting(tail.trim(),face(51,730,rounded)), colors=/opus/i.test(subject)?['#57318a','#aa81dc']:/sonnet/i.test(subject)?['#803353','#cc779b']:/haiku/i.test(subject)?['#285447','#91c8a3']:['#803d24','#d9854d'];
    return inscription(name.width+2,54,name.draw(0,49,colors[0])+name.draw(2,46,colors[1],'stroke="'+colors[0]+'" stroke-width=".9" paint-order="stroke fill"'));
  }
  if(brand==='openai') {
    const name=setting(text,face(100,750,sans)), edge=/sol/i.test(subject)?'#b7975d':/terra/i.test(subject)?'#a3704c':/luna/i.test(subject)?'#a2b6cb':'#65a490';
    const joint=tail.startsWith('-')?14:0;
    const dash=joint?rule('M0 48h10',edge,5):'';
    return inscription(joint+name.width+2,86,dash+name.draw(joint+2,79,edge)+name.draw(joint,77,'#323a38'));
  }
  if(brand==='alibaba') {
    const name=setting(text,face(55,750,sans));
    return inscription(name.width+2,55,name.draw(0,49,'#44266b')+name.draw(2,46,'#7953aa'));
  }
  if(brand==='meta') {
    const name=setting(text,face(56,650,rounded));
    return inscription(name.width+3,56,name.draw(1.5,49,'#3d86b8','stroke="#215a99" stroke-width="2.5" paint-order="stroke fill"')+name.draw(1.5,47,'#25638e'));
  }
  if(brand==='google') {
    const name=setting(text,face(59,550,serif,/flash/i.test(text)));
    return inscription(name.width+2,60,name.draw(2,54,'#b883b9')+name.draw(0,52,'#453881'));
  }
  if(brand==='moonshot') {
    const name=setting(text,face(54,750,sans,true));
    return inscription(name.width+1,55,name.draw(1,49,'#4777ac')+name.draw(0,47,'#243652'));
  }
  const name=setting(tail,brand==='bytedance'?face(51,700,rounded):face(43,600));
  return inscription(name.width,55,brand==='bytedance'?name.draw(0,48,'#a69ec7')+name.draw(0,45,'#635c88'):name.draw(0,46,'#38383e'));
}

/** Unfamiliar, very long editions keep their spelling. Choose a word boundary before splitting a single token. */
export function wrapInscription(tail:string,brand:Brand,limit:number,subject=''):Inscription {
  const rows:Inscription[]=[];
  let row='';
  const make=(s:string)=>familyInscription(brand,s,subject);
  const push=()=>{if(row.trim())rows.push(make(row.trimEnd()));row='';};
  for(const token of tail.match(/[^\s/-]+|[-/]|\s+/gu) || [tail]) {
    if(row.trim() && make(row+token).width>limit)push();
    for(const ch of token) {
      if(row && make(row+ch).width>limit)push();
      if(row || ch.trim())row+=ch;
    }
  }
  push();
  let height=0;
  const svg=rows.map(part=>{const y=height;height+=part.height;return lines(part.svg,0,y);}).join('');
  return inscription(Math.max(1,...rows.map(r=>r.width)),height,svg);
}
