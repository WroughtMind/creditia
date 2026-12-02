/** ImageGen edition lettering, sized in the same em as the main sculptures. */
import openai62Astra from './media/editions/openai62Astra.webp';
import openai62Sol from './media/editions/openai62Sol.webp';
import openai61Terra from './media/editions/openai61Terra.webp';
import openai6Luna from './media/editions/openai6Luna.webp';
import google4Carbon from './media/editions/google4Carbon.webp';
import google4Neon from './media/editions/google4Neon.webp';
import google4Hydrogen from './media/editions/google4Hydrogen.webp';
import google4Argon from './media/editions/google4Argon.webp';
import qwen4Max from './media/editions/qwen4Max.webp';
import kimi31Pro from './media/editions/kimi31Pro.webp';
import kimi31Highspeed from './media/editions/kimi31Highspeed.webp';
import deepseekV4Pro from './media/editions/deepseekV4Pro.webp';
import deepseekV41Flash from './media/editions/deepseekV41Flash.webp';
import minimaxM3 from './media/editions/minimaxM3.webp';
import minimaxM31Flash from './media/editions/minimaxM31Flash.webp';
import glm53 from './media/editions/glm53.webp';
import glm53Flash from './media/editions/glm53Flash.webp';
import grok47 from './media/editions/grok47.webp';
import composer25 from './media/editions/composer25.webp';
import mistralLarge4 from './media/editions/mistralLarge4.webp';
import doubao21Pro from './media/editions/doubao21Pro.webp';
import type { Brand } from '../../../../packages/render/src/imprint/model-families.ts';
import google25Pro from './media/editions/google25Pro.webp';
import google25Flash from './media/editions/google25Flash.webp';
import mistralLarge3 from './media/editions/mistralLarge3.webp';
import mistral38B from './media/editions/mistral38B.webp';
import deepseekR1 from './media/editions/deepseekR1.webp';
import deepseekV32 from './media/editions/deepseekV32.webp';
import moonshotK2Thinking from './media/editions/moonshotK2Thinking.webp';
import moonshotK2Instruct from './media/editions/moonshotK2Instruct.webp';
import xai4 from './media/editions/xai4.webp';
import xai3 from './media/editions/xai3.webp';
import cursor2 from './media/editions/cursor2.webp';
import cursor15 from './media/editions/cursor15.webp';
import zhipu45 from './media/editions/zhipu45.webp';
import zhipu45Air from './media/editions/zhipu45Air.webp';
import minimaxM2 from './media/editions/minimaxM2.webp';
import minimaxM1 from './media/editions/minimaxM1.webp';
import bytedanceSeed16 from './media/editions/bytedanceSeed16.webp';
import bytedanceSeed16Flash from './media/editions/bytedanceSeed16Flash.webp';

export type EditionPhoto={brand:Brand;label:string;file:string;width:number;height:number;size:number;align:'baseline'|'cap'|'under-start'};
export const editionPhotos:EditionPhoto[]=[
  {brand:'google',label:'2.5 Pro',file:google25Pro,width:1401,height:348,size:70,align:'baseline'},
  {brand:'google',label:'2.5 Flash',file:google25Flash,width:1634,height:321,size:72,align:'baseline'},
  {brand:'mistral',label:'Large 3',file:mistralLarge3,width:1478,height:364,size:65,align:'baseline'},
  {brand:'mistral',label:'3 8B',file:mistral38B,width:1067,height:339,size:73,align:'baseline'},
  {brand:'deepseek',label:'R1',file:deepseekR1,width:847,height:504,size:76,align:'baseline'},
  {brand:'deepseek',label:'V3.2',file:deepseekV32,width:1121,height:483,size:73,align:'baseline'},
  {brand:'moonshot',label:'K2 Thinking',file:moonshotK2Thinking,width:1865,height:325,size:62,align:'baseline'},
  {brand:'moonshot',label:'K2-Instruct',file:moonshotK2Instruct,width:1932,height:273,size:61,align:'under-start'},
  {brand:'xai',label:'4',file:xai4,width:654,height:649,size:82,align:'baseline'},
  {brand:'xai',label:'3',file:xai3,width:619,height:696,size:81,align:'baseline'},
  {brand:'cursor',label:'2',file:cursor2,width:459,height:597,size:69,align:'cap'},
  {brand:'cursor',label:'1.5',file:cursor15,width:765,height:532,size:63,align:'cap'},
  {brand:'zhipu',label:'4.5',file:zhipu45,width:912,height:432,size:67,align:'baseline'},
  {brand:'zhipu',label:'4.5-Air',file:zhipu45Air,width:1384,height:342,size:62,align:'cap'},
  {brand:'minimax',label:'M2',file:minimaxM2,width:941,height:535,size:72,align:'baseline'},
  {brand:'minimax',label:'M1',file:minimaxM1,width:873,height:547,size:74,align:'baseline'},
  {brand:'bytedance',label:'Seed 1.6',file:bytedanceSeed16,width:1327,height:330,size:62,align:'baseline'},
  {brand:'bytedance',label:'Seed 1.6 Flash',file:bytedanceSeed16Flash,width:1875,height:284,size:60,align:'under-start'},
  {brand:'openai',label:'6.2 Astra',file:openai62Astra,width:1491,height:291,size:86,align:'baseline'},
  {brand:'openai',label:'6.2 Sol',file:openai62Sol,width:1489,height:294,size:86,align:'baseline'},
  {brand:'openai',label:'6.1 Terra',file:openai61Terra,width:1537,height:303,size:86,align:'baseline'},
  {brand:'openai',label:'6 Luna',file:openai6Luna,width:1236,height:288,size:86,align:'baseline'},
  {brand:'google',label:'4 Carbon',file:google4Carbon,width:1639,height:316,size:67,align:'baseline'},
  {brand:'google',label:'4 Neon',file:google4Neon,width:1252,height:302,size:71,align:'baseline'},
  {brand:'google',label:'4 Hydrogen',file:google4Hydrogen,width:1576,height:321,size:69,align:'baseline'},
  {brand:'google',label:'4 Argon',file:google4Argon,width:1258,height:324,size:73,align:'baseline'},
  {brand:'alibaba',label:'4-Max',file:qwen4Max,width:1429,height:360,size:81,align:'baseline'},
  {brand:'moonshot',label:'K3.1 Pro',file:kimi31Pro,width:1948,height:344,size:70,align:'baseline'},
  {brand:'moonshot',label:'K3.1 Pro Highspeed',file:kimi31Highspeed,width:2122,height:211,size:60,align:'under-start'},
  {brand:'deepseek',label:'V4-Pro',file:deepseekV4Pro,width:1530,height:345,size:74,align:'baseline'},
  {brand:'deepseek',label:'V4.1-Flash',file:deepseekV41Flash,width:1631,height:305,size:66,align:'baseline'},
  {brand:'minimax',label:'M3',file:minimaxM3,width:808,height:379,size:72,align:'baseline'},
  {brand:'minimax',label:'M3.1-Flash',file:minimaxM31Flash,width:1493,height:241,size:64,align:'baseline'},
  {brand:'zhipu',label:'5.3',file:glm53,width:999,height:377,size:70,align:'baseline'},
  {brand:'zhipu',label:'5.3-Flash',file:glm53Flash,width:1997,height:228,size:62,align:'cap'},
  {brand:'xai',label:'4.7',file:grok47,width:962,height:445,size:81,align:'baseline'},
  {brand:'cursor',label:'2.5',file:composer25,width:958,height:442,size:66,align:'cap'},
  {brand:'mistral',label:'Large 4',file:mistralLarge4,width:1516,height:356,size:68,align:'baseline'},
  {brand:'bytedance',label:'Seed 2.1 Pro',file:doubao21Pro,width:2146,height:305,size:65,align:'under-start'},
];
