import type { Brand, Example } from './model-families.ts';

// Display spellings, provider IDs and documented aliases used by project archives.
const openai='https://developers.openai.com/api/docs/models', claude='https://platform.claude.com/docs/en/models/overview';
const gemini='https://ai.google.dev/gemini-api/docs/models', kimi='https://platform.kimi.com/docs/models';
const deepseek='https://api-docs.deepseek.com/quick_start/pricing', muse='https://dev.meta.ai/docs/models';
const ark='https://docs.volcengine.com/docs/ark/model-list?lang=zh', command='https://docs.cohere.com/docs/models';
const aws='https://docs.aws.amazon.com/nova/latest/userguide/what-is-nova.html';
const qwen='https://www.alibabacloud.com/help/en/model-studio/qwen4-max';
const release=(id:string,name:string,source:string,note:[string,string],aliases?:string[]):Example=>({id,name,source,note,aliases});

export const modelReleases:Partial<Record<Brand,Example[]>>={
  openai:[
    release('gpt-6.2-astra','GPT-6.2 Astra',openai,['6.2 和 Astra 共用石墨字面，薄荷绿嵌线一直绕到最后一个 a。','Mint inlay traces the brushed graphite all the way to the final a.']),
    release('gpt-6.2-sol','GPT-6.2 Sol',openai,['香槟金嵌在石墨倒角里，连小数点也带着暖光。','Champagne gold catches the graphite bevels and the decimal point.']),
    release('gpt-6.1-terra','GPT-6.1 Terra',openai,['铜棕色反光沿着整行字的倒角走过。','Warm copper catches the chamfer along the full line.']),
    release('gpt-6-luna','GPT-6 Luna',openai,['拉丝石墨的外沿抛成冷银色，L 的转角格外亮。','A cool silver rim picks out the graphite edges and the corner of the L.']),
  ],
  anthropic:[
    release('claude-fable-5-2','Claude Fable 5.2',claude,['Fable 和 5.2 浇成一行，橙色高光留在 2 的弯钩里。','Fable and 5.2 are cast in one line, with amber light in the hook of the 2.']),
    release('claude-haiku-5-5','Claude Haiku 5.5',claude,['浅青玉色树脂包住 Haiku 和两枚圆润的 5。','Pale jade resin rounds the shoulders of Haiku and both fives.']),
  ],
  google:[
    release('gemini-4-carbon','Gemini 4 Carbon',gemini,['烟蓝色的 Carbon 切出深棱，边缘带着一线冷光。','Smoky blue facets give Carbon a dark edge and a cool glint.']),
    release('gemini-4-neon','Gemini 4 Neon',gemini,['紫色 Neon 在字腹里折出粉青色的光。','Pink and cyan light refracts inside the violet Neon.']),
    release('gemini-4-hydrogen','Gemini 4 Hydrogen',gemini,['冰蓝色 Hydrogen 向前微斜，贴着 4 的底边。','Ice-blue Hydrogen leans forward beside the 4.']),
    release('gemini-4-argon','Gemini 4 Argon',gemini,['Argon 的宽衬线映着靛紫色，外缘像切开的晶体。','Wide indigo serifs show the cut crystal edge of Argon.']),
    release('gemma-4-12B-it','Gemma 4 12B IT','https://huggingface.co/google/gemma-4-12B-it',['磨砂青玻璃衬着紫色规格，4 与 12B IT 落在同一条线上。','Frosted aqua glass meets violet lettering, with 4 and 12B IT on one baseline.']),
  ],
  mistral:[
    release('mistral-large-4-0','Mistral Large 4','https://docs.mistral.ai/models/mistral-large-4-0',['Large 和 4 延续釉砖的渐变，底层都是深红。','Large and 4 continue the glazed gradient down to a deep red base.'],['mistral-large-4']),
  ],
  deepseek:[
    release('DeepSeek-V4.1-Flash','DeepSeek-V4.1-Flash','https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash',['一线浅蓝矿纹从 V4.1 延伸到前倾的 Flash。','A pale blue vein crosses V4.1 and the sloping Flash.']),
    release('deepseek-v4-pro','DeepSeek-V4-Pro',deepseek,['厚釉上的浅色矿纹穿过 V，一路延伸到 Pro。','A pale vein crosses the thick blue glaze from V to Pro.']),
    release('deepseek-flash','DeepSeek Flash',deepseek,['Flash 的斜笔顺着主字前倾，字脚留下一笔浅蓝色。','Flash follows the forward lean, with a pale blue stroke beneath its foot.']),
  ],
  alibaba:[
    release('qwen4-max','Qwen4-Max',qwen,['紫纸的山折在 M 处展开，露出浅色纸芯。','The fold opens at the M to show the lighter paper core.'],['Qwen 4 Max']),
  ],
  moonshot:[
    release('kimi-k3.1-pro','Kimi K3.1 Pro',kimi,['K3.1 与 Pro 贴着深蓝铝字的底边，小数点也有切面。','K3.1 and Pro share the aluminium baseline and a bevelled decimal point.']),
    release('kimi-k3.1-pro-highspeed','Kimi K3.1 Pro Highspeed',kimi,['Highspeed 的窄笔画向前倾，整行从 Kimi 的左缘起笔。','The narrow Highspeed leans forward from the left edge of Kimi.']),
  ],
  xai:[
    release('grok-4.7','Grok 4.7','https://docs.x.ai/developers/grok-4-7',['亮银斜切面穿过黑钢 4 和 7。','A bright silver diagonal slices through the black-steel 4 and 7.']),
  ],
  cursor:[
    release('composer-2.5','Composer 2.5','https://cursor.com/changelog/composer-2-5',['2.5 顶住主字上沿，方形小数点露出米白夹层。','The 2.5 lines up with the top edge, its square dot showing the ivory core.']),
  ],
  zhipu:[
    release('glm-5.3','GLM-5.3','https://huggingface.co/zai-org/GLM-5.3',['5.3 的冰蓝色字脚映出一道浅光。','A thin highlight runs along the foot of the ice-blue 5.3.']),
    release('glm-5.3-flash','GLM-5.3-Flash','https://huggingface.co/zai-org/GLM-5.3-Flash',['5.3 与 Flash 连成薄蓝板，板内刻着细网格。','A fine grid sits inside the slim blue plate of 5.3-Flash.']),
  ],
  minimax:[
    release('MiniMax-M3','MiniMax-M3','https://huggingface.co/MiniMaxAI/MiniMax-M3',['品红色的 3 留着一条青边，笔画的弯处最明显。','A cyan fringe shows most clearly around the curve of the magenta 3.']),
    release('MiniMax-M3.1-Flash','MiniMax-M3.1-Flash','https://huggingface.co/MiniMaxAI/MiniMax-M3.1-Flash',['Flash 的字面收细，连字符也叠着三层颜色。','Flash has a finer face, with all three colours visible even in the hyphen.']),
  ],
  bytedance:[
    release('doubao-seed-2-1-pro-260915','豆包 Seed 2.1 Pro 260915',ark,['奶白瓷字下的日期印成蓝紫色，与 Seed 左缘对齐。','The date sits in lavender beneath the ivory lettering, aligned with Seed.']),
  ],
  meta:[
    release('muse-wonder-1.0','Muse Wonder 1.0',muse,['Wonder 从钴蓝玻璃管旁伸展，版本号收在下方。','Wonder extends beside the cobalt tube, with the version tucked below.']),
    release('muse-spark-1.3','Muse Spark 1.3',muse,['蓝玻璃的反光沿着 Spark 的 S 弧面掠过。','Blue glass catches a highlight around the S in Spark.']),
    release('muse-ember-1.0','Muse Ember 1.0',muse,['Ember 的字沿收窄，侧壁泛着一点暖色。','A touch of warmth shows on the narrow edges of Ember.']),
  ],
  amazon:[
    release('amazon.nova-pro-v1:0','Nova Pro v1:0',aws,['琥珀字边映着橙光，v1:0 刻在 Pro 旁的小牌上。','An amber tag beside Pro carries the version in warm brown.'],['Amazon Nova Pro','Nova Pro','Amazon Nova Pro v1:0']),
    release('amazon.nova-2-lite-v1:0','Nova 2 Lite v1:0','https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-lite.html',['浅琥珀色版本牌贴着 Lite，保留了 v1:0 的冒号。','A pale amber tag beside Lite keeps the colon in v1:0.'],['Amazon Nova 2 Lite','Nova 2 Lite','Amazon Nova 2 Lite v1:0']),
  ],
  cohere:[
    release('command-a-03-2025','Command A 03-2025',command,['米白纸芯托住深绿字面，日期印在 A 旁的浅绿纸签上。','A pale green date label sits beside the cream-edged A.'],['Command A']),
    release('command-a-plus-05-2026','Command A+ 05-2026','https://docs.cohere.com/docs/command-a-plus',['A+ 的加号露出纸芯，日期紧随其后。','The plus sign shows its paper core, with the date on a label beside it.'],['Command A+','command-a-plus']),
  ],
};
