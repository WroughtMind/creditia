import { localId, type Brand } from '../../../../packages/render/src/imprint/model-families.ts';

export type Role='name'|'edition'|'version'|'spec'|'origin';
const technical=/^(?:(?:A?\d+(?:\.\d+)?[BMKET]|[QF]\d+(?:_[A-Z0-9]+)*|FP\d+|BF\d+|INT\d+)(?:$|[-.])|(?:instruct|it|preview|latest|thinking|experimental|distill|chat|awq|gguf|gptq)$|\d{6,8}$|\d{2}-\d{4}$)/i;
const generation=/^(?:v\d+:\d+|(?:v|r|k|m|o)?\d+(?:\.\d+)*[a-z]?)$/i;
type Piece={join:string;value:string;role:Role};
export function modelNameParts(name:string,brand:Brand):Piece[] {
  const leaf=localId(name),prefix=name.slice(0,name.length-leaf.length);
  const pieces:Piece[]=prefix?[{join:'',value:prefix,role:'origin'}]:[];
  const words=Array.from(leaf.matchAll(/([\s_+/@:-]*)(Q\d+(?:_[A-Z0-9]+)+|v\d+:\d+|\d{2}-\d{4}(?!\d)|[a-z]+\+(?=$|[\s_/@:-])|[^\s_+/@:-]+|$)/giu)).filter(m=>m[0]);
  const claude=brand==='anthropic' && words.some(m=>/^(Fable|Opus|Sonnet|Haiku)$/i.test(m[2]));
  let hasName=false;
  for(const [,join,value] of words) {
    if(!value){pieces.push({join:'',value:join,role:'spec'});continue;}
    if(claude && /^claude$/i.test(value)){pieces.push({join,value,role:'origin'});continue;}
    if(!hasName && (!claude || /^(Fable|Opus|Sonnet|Haiku)$/i.test(value))) {
      const glued=/^(\p{L}{2,}?)([vV]?\d+(?:\.\d+)*)$/u.exec(value) || /^(.+?)(\.[vV]?\d+(?:\.\d+)*)$/u.exec(value) ||
        (brand==='openai'?/^([oO])(\d+)$/.exec(value):null);
      pieces.push({join,value:glued?.[1] || value,role:'name'});hasName=true;
      if(glued)pieces.push({join:'',value:glued[2],role:'version'});
      continue;
    }
    const role=technical.test(value)?'spec':generation.test(value)?'version':'edition';
    pieces.push({join,value,role});
  }
  return pieces;
}
