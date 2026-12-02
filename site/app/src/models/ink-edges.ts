const canvas=document.createElement('canvas');
const pen=canvas.getContext('2d',{willReadFrequently:true})!;
const bearings=new Map<string,{left:number;right:number}>();

/** Distance from the visible glyph to each advance edge. CJK punctuation, italic overhangs and tabular
 * digits have large side bearings that WebKit's reported text bounds can include as visible ink. */
export function glyphBearings(glyph:string,size:number,font:string) {
  const key=font+' '+glyph,cached=bearings.get(key);
  if(cached)return cached;
  pen.font=font;
  const pad=Math.ceil(size*.5),advance=pen.measureText(glyph).width;
  canvas.width=Math.ceil(advance+2*pad);canvas.height=Math.ceil(2*size);
  pen.font=font;pen.fillText(glyph,pad,size*1.28);
  const {data}=pen.getImageData(0,0,canvas.width,canvas.height);
  let left=canvas.width,right=0;
  for(let i=3;i<data.length;i+=4)if(data[i]>72) {
    const x=((i-3)/4)%canvas.width;
    left=Math.min(left,x);right=Math.max(right,x+1);
  }
  const result=right?{left:pad-left,right:advance-(right-pad)}:{left:0,right:0};
  bearings.set(key,result);
  return result;
}
