import { identifyModel, type Brand } from '../../render/src/imprint/model-families.ts';
import { words, stems, type Plate } from '../../render/src/imprint/plates.ts';
import { esc, measure, el, type FontSpec } from '../../render/src/svg.ts';
import { raster } from '../../render/src/index.ts';

const inks: Record<Brand, string> = {
  anthropic:'#784676', openai:'#353e3b', google:'#473970', mistral:'#ac461a', deepseek:'#204d90',
  alibaba:'#593481', moonshot:'#233956', xai:'#28282c', cursor:'#373937', zhipu:'#275578',
  minimax:'#a02263', bytedance:'#5b528a', meta:'#225995', amazon:'#794413', cohere:'#27503e', unknown:'#35343f',
};
const xlink = 'http://www.w3.org/1999/xlink';
const image = (p: Plate, x: number, y: number, w: number, h: number) =>
  el('image', {x,y,width:w,height:h,'xlink:href':'data:image/png;base64,' + p.png});
const documentSvg = (name: string, width: number, height: number, art: string) =>
  el('svg', {xmlns:'http://www.w3.org/2000/svg','xmlns:xlink':xlink,width,height,viewBox:`0 0 ${width} ${height}`,role:'img'},
    el('title',{},esc(name)), art);

function customArt(name: string, brand: Brand) {
  const word = /^[\p{L}]+/u.exec(name)?.[0] ?? '';
  const stemKey = word === '豆包' ? 'doubao' : word.toLowerCase();
  const stem = brand !== 'unknown' && Object.hasOwn(stems, stemKey) ? stems[stemKey] : undefined;
  const font: FontSpec = {family:'Inter, Noto Sans SC', weight:700};
  const size = stem ? 86 : 96, pad = 12, stemHeight = 98;
  const stemWidth = stem ? Math.round(stemHeight * stem.w / stem.h) : 0;
  const tail = stem ? name.slice(word.length) : name;
  let art = stem ? image(stem, pad, pad, stemWidth, stemHeight) : '';
  let x = stem ? stemWidth + 8 : 0, y = pad + stemHeight, width = stemWidth;
  let run = '', advance = 0;
  // Long registry IDs wrap by grapheme. The first row stays on the photographed stem's baseline.
  const flush = () => {
    if (run) art += el('text', {x:pad+x, y, fontFamily:font.family, fontWeight:font.weight, fontSize:size,
      fill:inks[brand], 'xml:space':'preserve'}, esc(run));
    width = Math.max(width, x + advance);
    run = ''; advance = 0;
  };
  for (const {segment} of new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(tail)) {
    const next = measure(segment, font, size);
    if (x + advance + next > 1046 && (run || x)) { flush(); x = 0; y += size * 1.2; }
    run += segment; advance += next;
  }
  flush();
  const w = Math.ceil(width + pad*2), h = Math.ceil(y + size*.23 + pad);
  return {width:w, svg:documentSvg(name,w,h,art)};
}

export function modelArt(raw: string, format: 'png'|'svg') {
  const {brand,full} = identifyModel(raw);
  const plate = Object.hasOwn(words,full) ? words[full] : undefined;
  if (plate) {
    if (format === 'png') return Buffer.from(plate.png,'base64');
    const w = plate.w / 2, h = plate.h / 2;
    return documentSvg(full,w,h,image(plate,0,0,w,h));
  }
  const name = full.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu,'�');
  const {width,svg} = customArt(name,brand);
  if (format === 'png') return raster.png(svg,width*2);
  return raster.flat(svg).replace(/(<svg\b[^>]*>)/, match => match + el('title',{},esc(name)));
}
