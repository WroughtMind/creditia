/** Names come from the archive or the linked model cards. The art direction belongs to Creditia. */
import { modelReleases } from './model-releases.ts';
export type Brand = 'anthropic'|'openai'|'google'|'moonshot'|'deepseek'|'alibaba'|'mistral'|'xai'|'cursor'|'zhipu'|'minimax'|'bytedance'|'meta'|'amazon'|'cohere'|'unknown';
export type Example = { id:string; name:string; source:string; note?:[string,string]; aliases?:string[] };
export type Lang = 'zh'|'en';
type Family = { brand:Brand; label:string; maker:string; makerEn?:string; logo:string; paper:string; material:string; materialEn:string; gesture:string; gestureEn:string; models:Example[] };
const archive='https://github.com/WroughtMind/creditia/blob/251e57b9da067c37c2f5aeee844ded13a871e300/credits.json';
const ex=(id:string,name:string,source:string):Example=>({id,name,source});
const hf=(owner:string,id:string,name=id):Example=>ex(id,name,'https://huggingface.co/'+owner+'/'+id);
export const families:Family[]=[
  {
    brand:'anthropic',label:'Claude',maker:'Anthropic',logo:'anthropic',paper:'#fff1e7',
    material:'圆润的树脂把光留在字肩，颜色在厚边处渐深。',
    materialEn:'Rounded resin catches the light at the shoulders and deepens at the edges.',
    gesture:'树脂字轻晃两下，落回基线。',
    gestureEn:'The resin letters rock gently onto the baseline.',
    models:[
      ex('claude-fable-5-1','Claude Fable 5.1',archive),
      ex('claude-opus-5-5','Claude Opus 5.5',archive),
      ex('claude-sonnet-5-5','Claude Sonnet 5.5',archive)
    ],
  },
  {
    brand:'openai',label:'GPT',maker:'OpenAI',logo:'openai',paper:'#e4efe9',
    material:'拉丝石墨的深色切面上嵌着一圈细金属线。',
    materialEn:'A fine metal inlay follows the bevel of each brushed graphite letter.',
    gesture:'上下两段沿接缝滑入。',
    gestureEn:'The two halves slide together along a horizontal seam.',
    models:[
      ex('gpt-6-astra','GPT-6 Astra',archive),
      ex('gpt-6.1-sol','GPT-6.1 Sol',archive)
    ],
  },
  {
    brand:'google',label:'Gemini',maker:'Google',logo:'googlegemini',paper:'#f0eafc',
    material:'玻璃的切面把光折成蓝、紫、粉三色。',
    materialEn:'Faceted glass breaks the light into blue, violet and pink.',
    gesture:'一束斜光从左扫过字面。',
    gestureEn:'A sliver of light sweeps across the face.',
    models:[
      ex('gemini-2.5-pro','Gemini 2.5 Pro','https://ai.google.dev/gemini-api/docs/models/gemini-2.5-pro'),
      ex('gemini-2.5-flash','Gemini 2.5 Flash','https://ai.google.dev/gemini-api/docs/models/gemini-2.5-flash')
    ],
  },
  {
    brand:'mistral',label:'Mistral',maker:'Mistral AI',logo:'mistral',paper:'#fff2d7',
    material:'金黄、橙红的釉砖堆出方正的笔画。',
    materialEn:'Glazed tiles run from golden yellow to brick red.',
    gesture:'色砖从底层开始，一排排落到位。',
    gestureEn:'The tiles settle one row at a time, from the bottom up.',
    models:[
      ex('mistral-large-2512','Mistral Large 3','https://docs.mistral.ai/resources/release-note/2025-12-02-mistral-large-3-and-ministral-3-release'),
      ex('ministral-8b-2512','Ministral 3 8B','https://docs.mistral.ai/resources/release-note/2025-12-02-mistral-large-3-and-ministral-3-release')
    ],
  },
  {
    brand:'deepseek',label:'DeepSeek',maker:'DeepSeek',logo:'deepseek',paper:'#e6efff',
    material:'一道浅色矿纹穿过前倾的钴蓝釉面。',
    materialEn:'A pale mineral vein runs through slanted cobalt glaze.',
    gesture:'字样从下方浮起，再缓缓落稳。',
    gestureEn:'The letters rise from below, crest, then settle.',
    models:[
      hf('deepseek-ai','DeepSeek-R1'),
      hf('deepseek-ai','DeepSeek-V3.2')
    ],
  },
  {
    brand:'alibaba',label:'Qwen',maker:'阿里巴巴',makerEn:'Alibaba',logo:'qwen',paper:'#eee9ff',
    material:'紫纸一折，笔画便有了明暗两面。',
    materialEn:'Each fold gives the purple paper a light face and a dark one.',
    gesture:'三段折面从左向右展开。',
    gestureEn:'Three folded panels open from left to right.',
    models:[
      hf('Qwen','Qwen3-32B'),
      hf('Qwen','Qwen3-Coder-30B-A3B-Instruct')
    ],
  },
  {
    brand:'moonshot',label:'Kimi',maker:'Moonshot AI',logo:'kimi',paper:'#e7edfa',
    material:'深蓝铝字向前倾，字脚掠过一道钴蓝弧线。',
    materialEn:'Forward-leaning midnight aluminium skims a cobalt arc.',
    gesture:'蓝点划过弧线，带着字尾轻轻上扬。',
    gestureEn:'A blue dot traces the arc as the lettering lifts.',
    models:[
      hf('moonshotai','Kimi-K2-Thinking','Kimi K2 Thinking'),
      hf('moonshotai','Kimi-K2-Instruct')
    ],
  },
  {
    brand:'xai',label:'Grok',maker:'xAI',logo:'grok',paper:'#edebe7',
    material:'一刀斜切黑钢，露出亮银色的断面。',
    materialEn:'A diagonal cut exposes bright silver inside black steel.',
    gesture:'两半沿切口滑动，合成一行。',
    gestureEn:'The halves slide along the cut and meet.',
    models:[
      ex('grok-4','Grok 4','https://x.ai/news/grok-4'),
      ex('grok-3','Grok 3','https://x.ai/news/grok-3')
    ],
  },
  {
    brand:'cursor',label:'Composer',maker:'Cursor',logo:'cursor',paper:'#ebe9e2',
    material:'石墨与米白硬板叠压，切边露出三层颜色。',
    materialEn:'Three layers of graphite and ivory show along the cut edges.',
    gesture:'三层轮廓从右上方依次落下。',
    gestureEn:'Three layers settle in from the upper right.',
    models:[
      ex('composer-2','Composer 2','https://cursor.com/blog/composer-2'),
      ex('composer-1.5','Composer 1.5','https://cursor.com/blog/composer-2')
    ],
  },
  {
    brand:'zhipu',label:'GLM',maker:'智谱 · Z.ai',makerEn:'Z.ai',logo:'zai',paper:'#eaf2f6',
    material:'冰蓝亚克力里刻着一层细网格。',
    materialEn:'A fine grid is etched into ice-blue acrylic.',
    gesture:'轮廓先出现，蓝色字面随后印上。',
    gestureEn:'The outline appears first, followed by the blue face.',
    models:[
      hf('zai-org','GLM-4.5'),
      hf('zai-org','GLM-4.5-Air')
    ],
  },
  {
    brand:'minimax',label:'MiniMax',maker:'MiniMax',logo:'minimax',paper:'#ffe9ec',
    material:'青、红、品红三片色板在字边略微错开。',
    materialEn:'Cyan, red and magenta plates leave a fringe of colour at the edges.',
    gesture:'红版和青版从两侧滑到一起。',
    gestureEn:'The red and cyan impressions slide into register.',
    models:[
      hf('MiniMaxAI','MiniMax-M2'),
      ex('minimax-m1','MiniMax-M1','https://github.com/MiniMax-AI/MiniMax-M1')
    ],
  },
  {
    brand:'bytedance',label:'豆包',maker:'字节跳动',makerEn:'ByteDance',logo:'bytedance',paper:'#f0ebff',
    material:'奶白开片瓷的底边积着一层蓝紫釉。',
    materialEn:'Blue-violet glaze pools along the foot of the ivory porcelain.',
    gesture:'瓷字落下，轻轻弹起一次。',
    gestureEn:'The porcelain lands with a single soft bounce.',
    models:[
      ex('doubao-seed-1-6','豆包 Seed 1.6','https://seed.bytedance.com/en/seed1_6'),
      ex('doubao-seed-1-6-flash','豆包 Seed 1.6 Flash','https://developer.volcengine.com/articles/7518983626017472553')
    ],
  },
  {
    brand:'meta',label:'Llama',maker:'Meta',logo:'meta',paper:'#e8f0ff',
    material:'钴蓝玻璃沿着笔画弯折，转角处透出亮光。',
    materialEn:'Cobalt glass bends around the strokes and catches the light at each turn.',
    gesture:'字形从左向右展开。',
    gestureEn:'The lettering unfurls from left to right.',
    models:[
      hf('meta-llama','Llama-4-Scout-17B-16E-Instruct','Llama 4 Scout 17B-16E-Instruct'),
      hf('meta-llama','Llama-4-Maverick-17B-128E-Instruct','Llama 4 Maverick 17B-128E-Instruct')
    ],
  },
  {
    brand:'amazon',label:'Nova',maker:'Amazon',logo:'aws',paper:'#f7edde',
    material:'琥珀色透镜的切边映出一道暖橙光。',
    materialEn:'An amber lens catches a band of orange along its cut edge.',
    gesture:'字面由虚到实，最后显出清晰的切边。',
    gestureEn:'The amber edges sharpen gently into focus.',
    models:[],
  },
  {
    brand:'cohere',label:'Command',maker:'Cohere',logo:'cohere',paper:'#e8efe4',
    material:'深绿纸板露出米白纸芯，切边还留着纤维。',
    materialEn:'Forest-green board reveals cream paper fibres at the cut edges.',
    gesture:'绿色印面滚压下来，字脚依次落平。',
    gestureEn:'The green face rolls into place, one letter at a time.',
    models:[],
  },
];
for(const family of families) family.models.push(...modelReleases[family.brand] || []);
export const neutral:Family={brand:'unknown',label:'自定义模型',maker:'',logo:'',paper:'#f0ede7',material:'墨色字面保留你输入的拼写和标点。',materialEn:'Ink lettering keeps your spelling and punctuation.',gesture:'字样慢慢显现。',gestureEn:'The lettering fades in.',models:[]};
const byBrand=new Map<Brand,Family>(families.map(f=>[f.brand,f]));
export const familyOf=(brand:Brand)=>byBrand.get(brand) ?? neutral;
const details=new Map<string,[string,string]>([
  ['Claude Fable 5.1',['琥珀树脂把 Fable 连成一行，小数点像一滴橙色糖浆。','Amber resin runs through Fable, right down to the orange bead of its decimal point.']],
  ['Claude Opus 5.5',['两个 5 和 Opus 共用紫水晶色的圆角。','Both fives share the rounded amethyst edges of Opus.']],
  ['Claude Sonnet 5.5',['玫瑰色树脂在圆角上透亮，在字脚下渐深。','Rose resin glows at the shoulders and deepens at the foot.']],
  ['GPT-6 Astra',['冷薄荷色的嵌线沿着石墨字的倒角转弯。','A cool mint inlay follows the graphite bevels.']],
  ['GPT-6.1 Sol',['金线绕过石墨字的内角，小数点也带着暖光。','Gold follows the inner bevels and lights the decimal point.']],
  ['Gemini 2.5 Pro',['直立的衬线切出蓝紫棱面，一直延伸到 Pro。','Blue-violet facets run through the upright serifs of Pro.']],
  ['Gemini 2.5 Flash',['倾斜的 Flash 把粉色反光收进玻璃斜面。','The slanted Flash catches pink reflections in its glass facets.']],
  ['Mistral Large 3',['三色釉砖排到末尾的 3，最下层砖脚齐平。','Three colours of glazed brick carry through to the final 3.']],
  ['Ministral 3 8B',['3 和 8B 接在主字旁，红砖底边齐平。','The red bottom row runs level through Ministral, 3 and 8B.']],
  ['DeepSeek-R1',['R 的斜腿和数字 1 上横过一道浅蓝矿纹。','A pale vein crosses the sloping R and the blue-glazed 1.']],
  ['DeepSeek-V3.2',['V 和 3.2 顺着主字前倾，小数点是一粒蓝釉。','V3.2 follows the forward slant, with a bead of glaze for the decimal point.']],
  ['Qwen3-32B',['32B 印在 Q 的下方，一小截浅紫折边刚好托住它。','A short lilac fold beneath the Q carries the capacity.']],
  ['Qwen3-Coder-30B-A3B-Instruct',['容量和 Instruct 并排印在同一道浅紫折边上。','Capacity and edition sit side by side on a single lilac fold.']],
  ['Kimi K2 Thinking',['前倾的 Thinking 掠过字脚下的蓝色轨道。','The sloping Thinking skims the blue track beneath the letters.']],
  ['Kimi-K2-Instruct',['深蓝铝字另起一行，两个 K 的左缘相齐。','The second line of midnight aluminium starts under the first K.']],
  ['Grok 4',['亮银切面从黑钢数字 4 的斜笔穿过。','A silver cut crosses the diagonal stroke of the black-steel 4.']],
  ['Grok 3',['黑钢 3 的弧面保留着细密的拉丝纹。','Fine brush lines follow the curves of the black-steel 3.']],
  ['Composer 2',['方正的 2 露出米白夹层，上缘和主字齐平。','The square-cut 2 shows its ivory core, level with the top of Composer.']],
  ['Composer 1.5',['小数点像一块方料，和数字露出同样的三层切口。','The square decimal point shows the same three cut layers as the numerals.']],
  ['GLM-4.5',['冰蓝亚克力的细网格一路刻进 4.5。','The etched grid continues through the ice-blue numerals.']],
  ['GLM-4.5-Air',['Air 比数字更轻，薄边里仍看得见网格。','Air has a thinner edge, with the same grid visible inside.']],
  ['MiniMax-M2',['青、红两片透明板从 M2 的边缘微微错开。','Clear cyan and red plates peek out at the edges of M2.']],
  ['MiniMax-M1',['窄直的 1 收住字面，青红两色留在它的边缘。','The narrow 1 finishes the line with a fringe of cyan and red.']],
  ['豆包 Seed 1.6',['奶白瓷字沿底边积着一圈蓝釉。','A rim of blue glaze gathers around the ivory lettering.']],
  ['豆包 Seed 1.6 Flash',['Flash 的斜笔带出蓝紫釉色，左边与「豆」对齐。','The slanted Flash picks up blue-violet glaze beneath the first porcelain character.']],
  ['Llama 4 Scout 17B-16E-Instruct',['容量和 Instruct 并排刻在一片浅蓝玻璃上。','Capacity and edition are etched into one strip of pale blue glass.']],
  ['Llama 4 Maverick 17B-128E-Instruct',['钴蓝玻璃字下，浅色铭牌从第一个 L 起笔。','A pale glass label sits directly beneath the first cobalt L.']],
]);
export function modelDetail(name:string,brand:Brand,lang:Lang='zh') {
  const sample=known.get(fold(localId(name)))?.example;
  const note=sample?.note ?? details.get(sample?.name ?? name);
  const family=familyOf(brand);
  return note?.[lang==='en'?1:0] ?? (lang==='en'?family.materialEn:family.material);
}
export function modelGesture(name:string,brand:Brand,lang:Lang='zh') {
  const pick=(zh:string,en:string)=>lang==='zh'?zh:en;
  if(brand==='openai') {
    if(/\bTerra\b/i.test(name))return pick('整块字落下，触底时轻轻回弹。','The slab drops and rebounds slightly on contact.');
    if(/\bLuna\b/i.test(name))return pick('银色字从斜下方摆入，转过水平后停稳。','The silver letters swing in from below and rock gently to level.');
    if(/\bSol\b/i.test(name))return pick('左右两半沿对角线滑入，合在一起。','Two halves slide together on a diagonal.');
  }
  if(brand==='anthropic') {
    if(/haiku/i.test(name))return pick('玉色树脂轻抬一次，又贴回基线。','The jade resin lifts once and settles back on the baseline.');
    if(/opus/i.test(name))return pick('树脂轻压到底，随即回弹。','The resin compresses as it lands, then springs back.');
    if(/sonnet/i.test(name))return pick('字样微微倾斜，轻摆回正。','The lettering tips and gently rocks upright.');
  }
  const family=familyOf(brand);
  return lang==='en'?family.gestureEn:family.gesture;
}
const known=new Map<string,{family:Family; example:Example}>();
const fold=(s:string)=>s.trim().toLowerCase().replace(/[\p{Pd}\u2212\s_]+/gu,'-');
for (const family of families) for (const example of family.models) {
  for(const key of [example.id,example.name,...example.aliases || []]) known.set(fold(localId(key)),{family,example});
}
const rules:[Brand,RegExp][]=[
  ['anthropic',/^(?:claude|fable|opus|sonnet|haiku)(?:\b|\d)/i],['openai',/^(?:gpt(?=\d|-|$)|chatgpt\b|codex(?:-|$)|o\d+(?:\b|$))/i],
  ['google',/^(?:gemini|gemma)(?:\b|\d)/i],['mistral',/^(?:mistral|ministral|mixtral|codestral|devstral|magistral|pixtral)(?:\b|\d)/i],
  ['deepseek',/^(?:deepseek|deep-seek)(?:\b|\d)/i],['alibaba',/^(?:qwen|qwq)(?:\b|\d)/i],
  ['moonshot',/^(?:kimi|moonshot|k[23](?:\.\d+)?)(?:\b|\d)/i],['xai',/^grok(?:\b|\d)/i],
  ['cursor',/^composer(?:\b|\d)/i],['zhipu',/^(?:glm|chatglm|zhipu)(?:\b|\d)/i],['minimax',/^(?:minimax|abab)(?:\b|\d)/i],
  ['bytedance',/^(?:doubao|seed|豆包)(?:\b|-|\d|$)/i],['meta',/^(?:llama|code-?llama|muse)(?:\b|\d)/i],
  ['amazon',/^(?:amazon-)?nova(?:\b|\d)/i],['cohere',/^command(?:\b|\d)/i],
];
const aliases:Record<string,Brand>={claude:'anthropic',gpt:'openai',gemini:'google',grok:'xai',kimi:'moonshot',moonshotai:'moonshot',qwen:'alibaba',glm:'zhipu',zai:'zhipu','z.ai':'zhipu',doubao:'bytedance',llama:'meta',composer:'cursor'};
export const isUnspecified=(s:string)=>/^(auto|default|unknown|codex-auto-review)$/i.test(localId(s));
export function localId(raw:string) {
  const leaf=raw.trim().split('/').at(-1) || raw.trim();
  return leaf.replace(/^(?:(?:us|eu|apac|global|jp|au)\.)?(?:anthropic|openai|google|meta|mistral|moonshot|xai|qwen|deepseek|amazon|cohere)\./i,'');
}
// Only documented series and literal version fields are rewritten. Unknown suffixes and snapshots
// stay in the name. Routing prefixes are still available in the archive's original model field.
function displaySpelling(id:string,brand:Brand) {
  const local=localId(id).replace(/[\p{Pd}\u2212]/gu,'-');
  const title=(s:string)=>s.charAt(0).toUpperCase()+s.slice(1).toLowerCase();
  if(brand==='anthropic') {
    const a=/^claude[- _](fable|opus|sonnet|haiku)[- _](\d+)(?:[-.]((?!\d{6,8}(?:$|[-:@]))\d+))?(.*)$/i.exec(local);
    if(a)return 'Claude '+title(a[1])+' '+a[2]+(a[3]?'.'+a[3]:'')+a[4];
  }
  const series=brand==='openai'?/^(gpt)[- _]?(\d+(?:\.\d+)*)(?:[- _](astra|sol|terra|luna))(?=$|[- _:@])(.*)$/i:
    brand==='google'?/^(gemini)[- _]?(\d+(?:\.\d+)*)(?:[- _](carbon|neon|hydrogen|argon|pro|flash))(?=$|[- _:@])(.*)$/i:
    brand==='alibaba'?/^(qwen)[- _]?(\d+(?:\.\d+)*)(?:[- _](max|plus|coder|instruct))(?=$|[- _:@])(.*)$/i:null;
  const m=series?.exec(local);
  if(m)return (brand==='openai'?'GPT-':brand==='google'?'Gemini ':'Qwen')+m[2]+(brand==='alibaba'?'-':' ')+title(m[3])+m[4];
  return id.trim();
}
export function identifyModel(id:string,familyHint?:string|null) {
  const local=localId(id), key=fold(local);
  if (!key || isUnspecified(local)) return {brand:'unknown' as Brand,full:id.trim(),key};
  const hit=known.get(key);
  if (hit) return {brand:hit.family.brand,full:hit.example.name,key:hit.example.id};
  const hint=fold(typeof familyHint==='string'?familyHint:'');
  const recognized=rules.find(([,pattern])=>pattern.test(key))?.[0];
  const brand=recognized ?? (Object.hasOwn(aliases,hint)?aliases[hint]:undefined) ?? (byBrand.has(hint as Brand)?hint as Brand:'unknown');
  const full=displaySpelling(id,brand);
  return {brand,full,key:recognized?fold(localId(full)):id.trim()};
}
