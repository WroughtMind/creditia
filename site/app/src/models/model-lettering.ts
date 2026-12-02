import { esc } from '../../../../packages/render/src/svg.ts';
import graphite from './media/graphite.jpg?inline';
import prism from './media/prism.jpg?inline';
import foldedPaper from './media/folded-paper.jpg?inline';
import pixelFont from './media/press-start-2p.woff2?inline';
import pixelLicense from './media/press-start-license.txt?raw';
import { identifyModel, modelDetail, modelGesture, type Brand, type Lang } from '../../../../packages/render/src/imprint/model-families.ts';
import { sculptureFor, type InkBox } from './sculpture.ts';
import { typesetModel } from './name-layout.ts';

const round=(n:number)=>Math.round(n*10)/10;
export type LetterOptions={lang?:Lang;instance?:string;motion?:boolean;delay?:number;lineWidth?:number;editable?:boolean;flushEdges?:boolean};
export type LetterArt={width:number;height:number;bounds:InkBox;svg:string};
export function modelLettering(label:string,brand:Brand,opts:LetterOptions={}):LetterArt {
  const name=Array.from(opts.editable?label.trim():identifyModel(label,brand).full,ch=>{
    const n=ch.codePointAt(0)!;
    return (n<32 && n!==9 && n!==10 && n!==13) || (n>=0xd800 && n<=0xdfff) || n===0xfffe || n===0xffff?'�':ch;
  }).join('');
  const limit=opts.lineWidth ?? Infinity;
  const sculpture=opts.editable?undefined:sculptureFor(name,brand,limit);
  const lettering=sculpture || typesetModel(name,brand,limit);
  const {width,height}=lettering;
  const bounds={...lettering.bounds};
  if(!sculpture && brand==='anthropic') {
    // The resin master is extruded six units toward the lower left.
    bounds.x-=6;bounds.width+=6;bounds.height+=6;
  }
  const rows='rows' in lettering?lettering.rows:[];
  const p='ct-'+(opts.instance||'model').replace(/[^a-zA-Z0-9_-]/g,'-');
  const id=(key:string)=>p+'-'+key, link=(key:string)=>'url(#'+id(key)+')';
  const master='plate' in lettering?'<g id="'+id('object')+'">'+lettering.plate+'</g>':
    '<text id="'+id('master')+'" xml:space="preserve" style="white-space:pre">'+lettering.spans+'</text>';
  let defs=master;
  const object=sculpture?'<use xlink:href="#'+id('object')+'"/>':'';
  const use=(fill:string,attrs='')=>'<use xlink:href="#'+id('master')+'" fill="'+fill+'" '+attrs+'/>';
  const edge=(color:string,width:number)=>'stroke="'+color+'" stroke-width="'+width+'" stroke-linejoin="round" paint-order="stroke fill"';
  const offset=(x:number,y:number)=>'transform="translate('+x+' '+y+')"';
  const grp=(part:string,body:string)=>'<g class="'+id(part)+'">'+body+'</g>';
  let rules='',metadata='';
  function animate(part:string,duration:number,frames:string,delay=0,timing='cubic-bezier(.2,.7,.2,1)') {
    if(!opts.motion)return;
    const key=id(part)+'-in';
    rules+='@keyframes '+key+'{'+frames+'}.'+id(part)+'{transform-box:fill-box;transform-origin:center;animation:'+key+' '+duration+'ms '+timing+' '+((opts.delay||0)+delay)+'ms 1 both;}';
  }
  function gradient(key:string,stops:[number,string][],diagonal=false) {
    defs+='<linearGradient id="'+id(key)+'" x1="0" y1="0" x2="'+(diagonal?'.55':'0')+'" y2="1">'+stops.map(([n,c])=>'<stop offset="'+n+'" stop-color="'+c+'"/>').join('')+'</linearGradient>';
    return link(key);
  }
  function imageFill(file:string) {
    const size=brand==='alibaba'?300:brand==='google'?342:405;
    defs+='<pattern id="'+id('image')+'" patternUnits="userSpaceOnUse" width="'+size+'" height="185"><image width="'+size+'" height="185" preserveAspectRatio="none" xlink:href="'+file+'"/></pattern>';
    return link('image');
  }
  function pattern(key:string,w:number,h:number,content:string) {
    defs+='<pattern id="'+id(key)+'" patternUnits="userSpaceOnUse" width="'+w+'" height="'+h+'">'+content+'</pattern>';return link(key);
  }
  function cut(key:string,shape:string,body:string) {
    defs+='<clipPath id="'+id(key)+'">'+shape+'</clipPath>';
    return '<g clip-path="'+link(key)+'">'+body+'</g>';
  }
  const rectangle=(x:number,y:number,w:number,h:number)=>'<rect x="'+round(x)+'" y="'+round(y)+'" width="'+round(w)+'" height="'+round(h)+'"/>';
  const inner=bounds.width;
  const tokens=name.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  const flash=tokens.includes('flash');
  const depth=(color:string,n:number,dx:number,dy:number)=>Array.from({length:n},(_,i)=>use(color,offset((n-i)*dx,(n-i)*dy))).join('');
  let art='';
  switch(brand) {
    case 'anthropic': {
      const opus=tokens.includes('opus'), sonnet=tokens.includes('sonnet'),haiku=tokens.includes('haiku');
      const colors=opus?['#49238c','#a579f5','#e1ceff','#9664e9']:sonnet?['#8b3455','#e38eac','#ffe1eb','#d27896']:haiku?['#295b4d','#89c8a0','#e0f5d9','#71ae91']:['#8b442c','#ffab77','#ffe0b6','#f79463'];
      const face=gradient('resin',[[0,colors[2]],[.29,colors[1]],[.4,colors[2]],[.65,colors[3]],[1,colors[1]]],true);
      art=grp('move',object || depth(colors[0],6,-1,1)+use(face));
      animate('move',haiku?480:opus?690:800,haiku?'0%{transform:translateY(7px);opacity:.2}73%{transform:translateY(-2px);opacity:1}100%{transform:none}':opus?'0%{transform:translateY(-17px) scaleY(1.1)}55%{transform:translateY(4px) scale(1.04,.91)}80%{transform:translateY(-2px) scaleY(1.03)}100%{transform:none}':
        sonnet?'0%{transform:rotate(9deg) translateY(9px);opacity:.2}62%{transform:rotate(-2deg);opacity:1}100%{transform:none}':
        '0%{transform:translate(-18px,9px) rotate(-9deg);opacity:.2}62%{transform:rotate(3deg);opacity:1}100%{transform:none}');
      break;
    }
    case 'openai': {
      const metal=object || depth('#263e37',4,-.7,.85)+use(imageFill(graphite),edge('#263630',1.4));
      if(tokens.includes('terra') || tokens.includes('luna')){
        const terra=tokens.includes('terra');
        art=grp('move',metal);
        animate('move',terra?610:740,terra?'0%{transform:translateY(-10px);opacity:.3}78%{transform:translateY(1px);opacity:1}100%{transform:none}':
          '0%{transform:translate(-12px,6px) rotate(-4deg);opacity:.2}70%{transform:rotate(1deg);opacity:1}100%{transform:none}');break;
      }
      if(tokens.includes('sol')){
        const joint=Math.round(width*.52);
        art=grp('left',cut('left-half',rectangle(0,0,joint,height),metal))+
          grp('right',cut('right-half',rectangle(joint,0,width-joint,height),metal));
        animate('left',650,'0%{transform:translate(-29px,7px);opacity:.35}70%{transform:translate(2px,-1px);opacity:1}100%{transform:none}');
        animate('right',650,'0%{transform:translate(29px,-7px);opacity:.35}70%{transform:translate(-2px,1px);opacity:1}100%{transform:none}');break;
      }
      const bands=(part:'upper'|'lower'|'seam')=>rows.map(({top,joint,bottom})=>
        part==='upper'?rectangle(0,top,width,joint-top):part==='lower'?rectangle(0,joint,width,bottom-joint):rectangle(0,joint-.7,width,2.4)
      ).join('');
      const seam=sculpture?sculpture.photoY+sculpture.artH*.55:0;
      art=grp('upper',cut('top',sculpture?rectangle(0,0,width,seam):bands('upper'),metal))+
        grp('lower',cut('bottom',sculpture?rectangle(0,seam,width,height-seam):bands('lower'),metal));
      if(!sculpture)art+=grp('seam',cut('joint',bands('seam'),use('#7bd9ba')));
      animate('upper',580,'0%{transform:translateX(-33px);opacity:.3}77%{transform:translateX(2px);opacity:1}100%{transform:none}');
      animate('lower',580,'0%{transform:translateX(33px);opacity:.3}77%{transform:translateX(-2px);opacity:1}100%{transform:none}');
      animate('seam',180,'0%{opacity:0}100%{opacity:1}',380);break;
    }
    case 'google': {
      art=object || depth('#514092',2,-.6,.7)+use(imageFill(prism),edge('#523a9b',1.05));
      defs+=sculpture?'<mask maskUnits="userSpaceOnUse" x="0" y="0" width="'+width+'" height="'+height+'" style="mask-type:alpha" id="'+id('letters')+'">'+object+'</mask>':
        '<clipPath id="'+id('letters')+'"><use xlink:href="#'+id('master')+'"/></clipPath>';
      art+='<g '+(sculpture?'mask':'clip-path')+'="'+link('letters')+'">'+grp('light','<path d="M-98 -22H-55L-132 '+(height+20)+'H-175Z" fill="#fff8fc" opacity=".83"/>')+'</g>';
      const sweep=tokens.includes('neon')?470:tokens.includes('hydrogen')?600:tokens.includes('argon')?970:flash?490:850;
      animate('light',sweep,'0%{transform:translateX(0)}100%{transform:translateX('+(width+225)+'px)}',flash?0:45,'cubic-bezier(.3,0,.5,1)');break;
    }
    case 'mistral': {
      const colors=['#ffcb32','#ff9b16','#f26814','#bc3413'];
      metadata='<metadata>'+esc(pixelLicense)+'</metadata>';
      defs+='<style>@font-face{font-family:CreditiaPixel;src:url('+pixelFont+') format("woff2");font-weight:400}</style>';
      if(sculpture){
        colors.forEach((_,i)=>art+=grp('course'+i,cut('band'+i,rectangle(0,i*height/4,width,height/4+.05),object)));
      }else{
        rows.forEach(({top,bottom},row)=>{
          const cuts=[0,.32,.51,.70,1],h=bottom-top;
          colors.forEach((color,i)=>art+=grp('course'+i,cut('band'+row+'-'+i,rectangle(0,top+h*cuts[i],width,h*(cuts[i+1]-cuts[i])+.1),use(color,edge('#9a3b10',.8)))));
        });
      }
      colors.forEach((_,i)=>animate('course'+i,365,'0%{transform:translateY(19px);opacity:0}100%{transform:none;opacity:1}',(3-i)*85,'steps(5,end)'));break;
    }
    case 'deepseek': {
      const water=pattern('wave',134,95,'<rect width="134" height="95" fill="#2868df"/><path d="M0 45 Q32 24 67 45 T134 45 V95 H0Z" fill="#1b48a9"/><path d="M0 51 Q32 30 67 51 T134 51" fill="none" stroke="#8ccfff" stroke-width="3"/>');
      art=grp('dive',object || depth('#172f78',3,-.8,1)+use(water,edge('#22459e',.8)));
      animate('dive',820,'0%{transform:translate(-10px,24px) rotate(5deg);opacity:.25}53%{transform:translate(3px,-9px) rotate(-3deg);opacity:1}77%{transform:translateY(2px)}100%{transform:none}');break;
    }
    case 'alibaba': {
      const paper=object || use('#402477',offset(-1.5,2.5))+use(imageFill(foldedPaper),edge('#6437a8',1.3));
      for(let i=0;i<3;i++){
        const x=i*width/3;
        art+=grp('pleat'+i,cut('panel'+i,rectangle(x,0,width/3+.3,height),paper));
        animate('pleat'+i,510,'0%{transform:skewY(-11deg) scaleX(.1);opacity:.12}76%{transform:skewY(1deg) scaleX(1.02);opacity:1}100%{transform:none}',i*92);
      }break;
    }
    case 'moonshot': {
      const y=height-(sculpture?9:23), finish=y-(sculpture?2:15);
      const tail='<path d="M'+round(width*.46)+' '+(y+2)+' Q'+round(width*.78)+' '+(y+(sculpture?7:14))+' '+(width-10)+' '+finish+'" fill="none" stroke="#3272ee" stroke-width="2.5"/>';
      art=tail+grp('lift',object || use('#141f3e'))+grp('orbit','<circle cx="'+(width-11)+'" cy="'+(finish-1)+'" r="4.2" fill="#2967f3"/>');
      animate('orbit',830,'0%{transform:translate('+(-inner*.56)+'px,-16px)}40%{transform:translate('+(-inner*.31)+'px,17px)}75%{transform:translate(-20px,6px)}100%{transform:none}');
      animate('lift',655,'0%{transform:translateY(9px) rotate(-4deg);opacity:.5}66%{transform:translateY(-3px) rotate(1deg)}100%{transform:none}');break;
    }
    case 'xai': {
      const y=height*.54,top='-2,-2 '+(width+2)+',-2 '+(width+2)+','+(y-15)+' -2,'+(y+15);
      const bottom='-2,'+(y+(sculpture?15:18))+' '+(width+2)+','+(y-(sculpture?15:12))+' '+(width+2)+','+(height+2)+' -2,'+(height+2);
      art=grp('cutA',cut('bladeA','<polygon points="'+top+'"/>',object || use('#15151b',offset(2.8,0))))+
        grp('cutB',cut('bladeB','<polygon points="'+bottom+'"/>',object || use('#22222b',offset(-2,0))));
      animate('cutA',485,'0%{transform:translate(36px,-8px);opacity:.25}72%{transform:translate(-2px,0);opacity:1}100%{transform:none}');
      animate('cutB',485,'0%{transform:translate(-36px,8px);opacity:.25}72%{transform:translate(2px,0);opacity:1}100%{transform:none}');break;
    }
    case 'cursor': {
      const fills=['#4b4b46','#888981','#c8c9bd','#272a27'];
      fills.forEach((c,i)=>{
        const n=3-i;
        if(sculpture && n){
          if(opts.motion)art+='<g class="'+id('plane'+i)+'" opacity="0">'+object+'</g>';
          animate('plane'+i,520,'0%{transform:translate('+(n*15)+'px,'+(-n*12)+'px);opacity:0}36%{opacity:.52}100%{transform:none;opacity:0}',i*69);
        }else{
          art+=grp('plane'+i,object || use(c,offset(n*1.9,-n*1.9)+' '+edge('#494b46',1.3)));
          animate('plane'+i,520,'0%{transform:translate('+(25-n*4)+'px,'+(-23+n*3)+'px);opacity:0}100%{transform:none;opacity:1}',i*69);
        }
      });break;
    }
    case 'zhipu': {
      const grid=pattern('grid',12,12,'<rect width="12" height="12" fill="#b1dbef"/><path d="M0 0 V12 M0 0 H12" fill="none" stroke="#226b92" stroke-width="1.4"/>');
      if(sculpture){
        defs+='<filter id="'+id('edge')+'"><feMorphology in="SourceAlpha" operator="dilate" radius="1.6" result="wide"/><feComposite in="wide" in2="SourceAlpha" operator="out" result="edge"/><feFlood flood-color="#24577d"/><feComposite in2="edge" operator="in"/></filter>';
        art='<g opacity="0" class="'+id('draft')+'"><g filter="'+link('edge')+'">'+object+'</g></g>'+grp('print',object);
        animate('draft',805,'0%{opacity:0;transform:scaleX(.93)}32%{opacity:1;transform:none}68%{opacity:.8}100%{opacity:0}');
      }else{
        art=grp('draft',use('none',edge('#194464',3)))+grp('print',use(grid,edge('#254c6c',1.7)));
        animate('draft',680,'0%{stroke-dasharray:360;stroke-dashoffset:360}100%{stroke-dasharray:360;stroke-dashoffset:0}');
      }
      animate('print',tokens.includes('air')?300:420,'0%{opacity:0}100%{opacity:1}',tokens.includes('air')?200:365);break;
    }
    case 'minimax': {
      if(sculpture){
        for(const [layer,color] of [['cyan','#159eac'],['red','#e5554e']]){
          defs+='<filter id="'+id('tint-'+layer)+'"><feFlood flood-color="'+color+'"/><feComposite in2="SourceAlpha" operator="in"/></filter>';
          art+='<g class="'+id(layer)+'" opacity="0"><g filter="'+link('tint-'+layer)+'">'+object+'</g></g>';
        }
        art+=grp('ink',object);
      }else art=grp('cyan',use('#1cabb3',offset(-3.4,1)))+grp('red',use('#ff5e44',offset(3.4,-.7)))+grp('ink',use('#a42062'));
      const opacity=sculpture?';opacity:.85':'',end=sculpture?';opacity:0':'';
      animate('cyan',650,'0%{transform:translateX(-31px)'+opacity+'}72%{transform:translateX(2px)'+opacity+'}100%{transform:none'+end+'}');
      animate('red',650,'0%{transform:translateX(31px)'+opacity+'}72%{transform:translateX(-2px)'+opacity+'}100%{transform:none'+end+'}');
      animate('ink',330,'0%{opacity:0}100%{opacity:1}',260);break;
    }
    case 'bytedance': {
      const glaze=gradient('glaze',[[0,'#fffaf6'],[.38,'#eeeaff'],[.58,'#c2c9ff'],[.9,'#a6aeea'],[1,'#f7f2ff']]);
      art=grp('bounce',object || use('#464988',offset(0,3.7)+' '+edge('#464988',3.3))+use(glaze,edge('#4c508d',2)));
      animate('bounce',flash?600:860,'0%{transform:translateY(-27px) scale(.96,1.08);opacity:.3}44%{transform:translateY(4px) scale(1.09,.82);opacity:1}67%{transform:translateY(-8px) scale(.97,1.06)}100%{transform:none}');break;
    }
    case 'meta': {
      const tubes=object || use('none',edge('#1462be',6))+use('none',edge('#87c7ff',2.1));
      defs+='<clipPath id="'+id('reveal')+'"><rect class="'+id('unroll')+'" x="0" y="0" width="'+width+'" height="'+height+'"/></clipPath>';
      art='<g clip-path="'+link('reveal')+'">'+tubes+'</g>';
      animate('unroll',830,'0%{transform:translateX(-100%)}100%{transform:none}',0,'cubic-bezier(.25,.45,.2,1)');break;
    }
    case 'amazon': {
      const amber=gradient('amber',[[0,'#f1c775'],[.35,'#bc7628'],[.74,'#734719'],[1,'#db9b42']]);
      art=grp('focus',object || use(amber,edge('#54381e',1.8)));
      animate('focus',620,'0%{filter:blur(2px);transform:scale(.96);opacity:.25}85%{filter:blur(0);opacity:1}100%{transform:none}');break;
    }
    case 'cohere': {
      art=grp('press',object || use('#c3cbae',offset(1.8,2.5))+use('#245241'));
      animate('press',560,'0%{transform:skewX(-7deg) translateY(-9px);opacity:.3}72%{transform:skewX(1deg) translateY(1px);opacity:1}100%{transform:none}');break;
    }
    default:
      art=grp('plain',use('#383540'));animate('plain',210,'0%{opacity:0}100%{opacity:1}');
  }
  const style=rules?'<style>@media (prefers-reduced-motion:no-preference){'+rules+'}</style>':'';
  const treatment=sculpture?.treatment ?? (brand==='unknown'?'neutral':'type');
  const trim=Boolean(opts.flushEdges),left=trim?bounds.x:0, viewport=trim?bounds.width:width;
  const svg='<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="'+viewport+'" height="'+height+'" viewBox="'+left+' 0 '+viewport+' '+height+'" preserveAspectRatio="'+(trim?'xMinYMid':'xMidYMid')+' meet" role="img" aria-label="'+esc(name)+'" data-model-brand="'+brand+'" data-lettering="'+treatment+'"'+(sculpture?' data-sculpture="'+sculpture.key+'"':'')+'><title>'+esc(name)+'</title><desc>'+esc(modelDetail(name,brand,opts.lang)+(opts.motion?' '+modelGesture(name,brand,opts.lang):''))+'</desc>'+metadata+'<defs>'+defs+'</defs>'+style+art+'</svg>';
  return {width:viewport,height,bounds:{...bounds,x:bounds.x-left},svg};
}
/** The chosen edge of the lettering, the date and the sentence share a paper margin. */
export function onPaper(art:LetterArt,edge:number,top:number,maxWidth:number,maxHeight:number,align:'start'|'end') {
  const b=art.bounds, scale=roundScale(Math.min(maxWidth/b.width,maxHeight/b.height));
  const x=edge-(align==='end'?b.x+b.width:b.x)*scale, y=top-b.y*scale;
  return {
    svg:'<g data-edge="'+align+'" transform="translate('+roundScale(x)+' '+roundScale(y)+') scale('+scale+')">'+art.svg+'</g>',
    bottom:top+b.height*scale,
  };
}
const roundScale=(n:number)=>Math.round(n*10000)/10000;
