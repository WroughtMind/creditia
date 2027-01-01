const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname,'../../..');
const json = file => JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
const { buildReplay } = require('../../../packages/render/src/vibe/archive.ts');
const { toys, personas, burn, pricing } = require('../../../packages/render/src/vibe/story.ts');
const { renderScene, details, initial } = require('../src/vibe/scenes.ts');
const { shouldIgnoreArrowKey } = require('../src/vibe/keyboard.ts');
const art = Object.fromEntries(toys.map(id=>[id,'data:image/png;base64,'+fs.readFileSync(path.join(root,'packages/render/src/vibe/assets',id+'.png')).toString('base64')]));
const samples = [json('credits.json'),json('packages/render/fixtures/catnap.json'),{project:{name:'First day'}}];

test('actual archive data flows through all eight scenes and each share poster in both locales',()=>{
  for(const sample of samples)for(const lang of ['zh','en']){
    const r=buildReplay(sample), view=initial(lang);
    for(let scene=0;scene<8;scene++){
      const html=renderScene(r,{...view,scene},art);
      assert.match(html,new RegExp('data-scene="'+(scene+1)+'"'));assert.doesNotMatch(html.replace(/data:image\/png;base64,[A-Za-z0-9+/=]+/g,''),/NaN|undefined/);
      if(scene===7)assert.equal((html.match(/data-act="bubble"/g)||[]).length,8);
    }
    for(let poster=0;poster<3;poster++){
      const html=renderScene(r,{...view,scene:7,deck:true,poster},art);
      assert.match(html,/class="card front-card"/);
      for(const action of ['png','svg','html','next-poster','prev-poster'])assert.match(html,new RegExp('data-act="'+action+'"'));
    }
  }
});

test('selectable model, tool, day, hour and persona views disclose the underlying evidence',()=>{
  const r=buildReplay(samples[0]), v=initial('zh');
  assert.match(details(r,'zh','model',0,0),/整份档案/);
  assert.match(details(r,'en','price'),/Haiku 4.5/);
  const c=buildReplay(samples[1]), credit=details(c,'en','tools'), [bars,people]=credit.split('<h3>');
  assert.ok(bars.includes('48.3%'));assert.doesNotMatch(bars,/Lin<|Mara Okafor/);
  assert.match(people,/Contributors/);assert.match(people,/Lin/);assert.match(people,/Mara Okafor/);
  assert.match(renderScene(r,{...v,scene:4},art),/data-date="2026-10-14"/);
  assert.equal((renderScene(r,{...v,scene:5},art).match(/data-act="hour"/g)||[]).length,24);
  for(const [index,trait] of personas(r,'zh').entries())assert.ok(renderScene(r,{...v,scene:6,trait:index},art).includes(trait.title));
});

test('Scene 4 discloses pricing basis inline and price modal lists per-model rates, date and caveats in both locales',()=>{
  const catnap = buildReplay(samples[1]);
  const bCatnap = burn(catnap);
  assert.equal(bCatnap.mode, 'mixed');
  assert.ok(bCatnap.dollars > catnap.tokens / 1e6);

  // Mixed model archive renders inline disclosure on initial paint before opening modal.
  const sceneEn = renderScene(catnap, { ...initial('en'), scene: 3 }, art);
  const sceneZh = renderScene(catnap, { ...initial('zh'), scene: 3 }, art);
  assert.match(sceneEn, /class="note price-basis"[^>]*>Model-weighted input rates; rest at \$1\/M floor</);
  assert.match(sceneZh, /class="note price-basis"[^>]*>按模型输入价加权，其余按 \$1\/M 下限估算</);

  // Price modal lists per-model breakdown, effective date, coffee conversion, and input/output/cache note.
  const modalEn = details(catnap, 'en', 'price');
  const modalZh = details(catnap, 'zh', 'price');
  assert.match(modalEn, /Claude Opus 5\.5/);
  assert.match(modalEn, /\$5\/M/);
  assert.match(modalEn, new RegExp(pricing.effectiveDate));
  assert.match(modalEn, /input, output, and cached tokens/i);
  assert.match(modalEn, /\$4 per cup/);
  assert.match(modalZh, /Claude Opus 5\.5/);
  assert.match(modalZh, new RegExp(pricing.effectiveDate));
  assert.match(modalZh, /输入、输出与缓存/);
  assert.match(modalZh, /每杯 4 美元/);

  // 100% matched frontier archive shows pure model-weighted basis.
  const frontier = buildReplay({
    project: { name: 'frontier' },
    totals: { tokens: 2e6 },
    sessions: [
      { contributor: 'a:claude-code/claude-opus-4-6', start: 1, end: 2, tokens: 1e6 },
      { contributor: 'a:codex/gpt-5.4', start: 3, end: 4, tokens: 1e6 },
    ],
  });
  assert.equal(burn(frontier).dollars, 7);
  assert.match(renderScene(frontier, { ...initial('en'), scene: 3 }, art), /class="note price-basis"[^>]*>Model-weighted list input rates</);
  assert.match(renderScene(frontier, { ...initial('zh'), scene: 3 }, art), /class="note price-basis"[^>]*>按各模型公开输入价加权估算</);

  // Unknown-model archive discloses $1/M Haiku 4.5 floor inline.
  const unknown = buildReplay({
    project: { name: 'mystery' },
    totals: { tokens: 1e6 },
    sessions: [{ contributor: 'a:tool/indigo-7-xl', start: 1, end: 2, tokens: 1e6 }],
  });
  assert.match(renderScene(unknown, { ...initial('en'), scene: 3 }, art), /\$1\/M Haiku 4\.5 floor/);
  assert.match(renderScene(unknown, { ...initial('zh'), scene: 3 }, art), /Haiku 4\.5 \$1\/M 下限/);

  // Line-estimated archive discloses line-based fallback inline.
  const linesOnly = buildReplay({ project: { name: 'lines-only' }, totals: { linesAdded: 5000 } });
  assert.match(renderScene(linesOnly, { ...initial('en'), scene: 3 }, art), /20 tok\/line &amp; \$1\/M floor/);
  assert.match(renderScene(linesOnly, { ...initial('zh'), scene: 3 }, art), /每行 20 Token 与 \$1\/M 下限/);

  // Recorded catalog costUsd archive discloses offline catalog pricing inline.
  const recorded = buildReplay({ project: { name: 'catalog-priced' }, totals: { tokens: 1e6, costUsd: 12.5, costSource: 'catalog' } });
  assert.match(renderScene(recorded, { ...initial('en'), scene: 3 }, art), /Calculated from offline model pricing catalog/);
  assert.match(renderScene(recorded, { ...initial('zh'), scene: 3 }, art), /按归档离线模型价目表计算/);
  assert.match(details(recorded, 'en', 'price'), /costUsd/);
});

test('user-supplied markup stays text in titles, SVG lettering and credits',()=>{
  const raw={project:{name:'<custom> & studio'},contributors:[{id:'h:t',kind:'human',name:'<person>'}],totals:{tokens:1e6},sessions:[{contributor:'a:tool/<bad>',start:1,end:2,tokens:1e6}]};
  const r=buildReplay(raw);
  assert.doesNotMatch(renderScene(r,initial('en'),art),/<custom>/);
  assert.match(details(r,'en','tools'),/&lt;person&gt;/);
  assert.doesNotMatch(details(r,'en','price'),/<bad>/);
  assert.match(details(r,'en','price'),/&lt;bad&gt;/);
});

test('Scene 6 renders a 2-row 12-hour grid with 24 hour buttons and per-row labels',()=>{
  const r=buildReplay(samples[0]), html=renderScene(r,{...initial('en'),scene:5},art);
  const hours=[...html.matchAll(/data-act="hour" data-hour="(\d+)" aria-pressed="(true|false)"/g)];
  assert.equal(hours.length,24);
  assert.deepEqual(hours.map(m=>Number(m[1])),Array.from({length:24},(_,i)=>i));
  assert.equal(hours.filter(m=>m[2]==='true').length,1);
  assert.equal(Number(hours.find(m=>m[2]==='true')[1]),r.peak);
  const labelRows=[...html.matchAll(/<div class="clock-labels"[^>]*>(.*?)<\/div>/g)].map(m=>[...m[1].matchAll(/<span>(\d{2})<\/span>/g)].map(s=>s[1]));
  assert.deepEqual(labelRows,[
    ['00','01','02','03','04','05','06','07','08','09','10','11'],
    ['12','13','14','15','16','17','18','19','20','21','22','23'],
  ]);
  const vibeCss=fs.readFileSync(path.join(__dirname,'../src/vibe/style.css'),'utf8');
  assert.match(vibeCss,/\.clock-strip\{[^}]*grid-template-columns:repeat\(12,minmax\(24px,1fr\)\)/);
  assert.match(vibeCss,/\.clock-strip\{[^}]*overflow-x:auto/);
  assert.match(vibeCss,/\.clock-strip button\{[^}]*min-width:24px[^}]*min-height:24px/);
});

test('Replay arrow-key guard ignores .reel, .day-strip, form controls, scrollable containers and defaultPrevented',()=>{
  const makeEl=({matches=[],parent=null,scrollWidth=100,clientWidth=100,overflowX='visible',isContentEditable=false}={})=>{
    const el={
      parentElement:parent,
      scrollWidth,
      clientWidth,
      isContentEditable,
      style:{overflowX},
      closest(selector){
        const parts=selector.split(',').map(s=>s.trim());
        for(let cur=el;cur;cur=cur.parentElement){
          if(cur._matches.some(m=>parts.includes(m)))return cur;
        }
        return null;
      },
      _matches:matches,
    };
    return el;
  };
  const stage=makeEl();
  const pagerBtn=makeEl({parent:stage});
  const reel=makeEl({matches:['.reel'],parent:stage});
  const capsuleBtn=makeEl({parent:reel});
  const dayStrip=makeEl({matches:['.day-strip'],parent:stage});
  const dayBtn=makeEl({parent:dayStrip});
  const input=makeEl({matches:['input'],parent:stage});
  const editable=makeEl({isContentEditable:true,parent:stage});
  const hScroll=makeEl({parent:stage,scrollWidth:420,clientWidth:280,overflowX:'auto'});
  const hScrollChild=makeEl({parent:hScroll});

  assert.equal(shouldIgnoreArrowKey({defaultPrevented:false,target:pagerBtn},pagerBtn),false);
  assert.equal(shouldIgnoreArrowKey({defaultPrevented:true,target:pagerBtn},pagerBtn),true);
  assert.equal(shouldIgnoreArrowKey({defaultPrevented:false,target:reel},reel),true);
  assert.equal(shouldIgnoreArrowKey({defaultPrevented:false,target:capsuleBtn},capsuleBtn),true);
  assert.equal(shouldIgnoreArrowKey({defaultPrevented:false,target:stage},capsuleBtn),true);
  assert.equal(shouldIgnoreArrowKey({defaultPrevented:false,target:dayStrip},dayStrip),true);
  assert.equal(shouldIgnoreArrowKey({defaultPrevented:false,target:dayBtn},dayBtn),true);
  assert.equal(shouldIgnoreArrowKey({defaultPrevented:false,target:stage},dayBtn),true);
  assert.equal(shouldIgnoreArrowKey({defaultPrevented:false,target:input},input),true);
  assert.equal(shouldIgnoreArrowKey({defaultPrevented:false,target:editable},editable),true);
  assert.equal(shouldIgnoreArrowKey({defaultPrevented:false,target:hScrollChild},hScrollChild),true);
});

test('Card Pack scopes Space to sealed stage/#pack/#rip and keeps #collection-title focus-visible',()=>{
  const studioJs=fs.readFileSync(path.join(__dirname,'../src/pack/studio.js'),'utf8');
  const studioCss=fs.readFileSync(path.join(__dirname,'../src/pack/studio.css'),'utf8');
  assert.doesNotMatch(studioCss,/#collection-title:focus\{outline:0\}/);
  assert.match(studioCss,/#collection-title:focus-visible\{outline:3px solid var\(--acid\);outline-offset:4px\}/);

  const bootStudio=()=>{
    const listeners=new Map();
    const makeEl=(id)=>{
      const classes=new Set();
      return {
        id,
        hidden:false,
        disabled:false,
        textContent:'',
        src:'',
        alt:'',
        dataset:{},
        style:{setProperty(){},removeProperty(){}},
        classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c)},
        addEventListener(){},
        append(){},
        focus(){ this.focused=true; document.activeElement=this; },
        focused:false,
        getBoundingClientRect:()=>({left:0,top:0,width:200,height:40}),
      };
    };
    const ids=['pack-data','sealed','collection','inspector','pack','tear','notice','edition-name','foil-art','back','print-tilt','rip','collection-title','print','print-name','print-size','peeler','close','fan','dies'];
    const elements=Object.fromEntries(ids.map(id=>[id,makeEl(id)]));
    elements['pack-data'].textContent=JSON.stringify({lang:'en',project:'Demo',foil:'',cards:[],stickers:[]});
    elements.pack.parentElement=makeEl('foil-wrap');
    elements.collection.hidden=true;
    const body=makeEl('body'), documentElement=makeEl('html');
    documentElement.outerHTML='<html></html>';
    const document={
      body,
      documentElement,
      activeElement:body,
      getElementById:id=>elements[id]||null,
      querySelectorAll:()=>[],
      createElement:tag=>makeEl(tag),
    };
    const ctx=vm.createContext({
      document,
      location:{href:'about:srcdoc'},
      matchMedia:()=>({matches:true}),
      URL:{createObjectURL:()=>'blob:test',revokeObjectURL(){}},
      Blob:class {},
      Image:class {},
      setTimeout:fn=>{fn();return 1;},
      clearTimeout(){},
      addEventListener:(type,fn)=>listeners.set(type,fn),
    });
    vm.runInContext(studioJs,ctx);
    const dispatchSpace=()=>{
      let prevented=false;
      listeners.get('keydown')({code:'Space',repeat:false,defaultPrevented:false,altKey:false,ctrlKey:false,metaKey:false,preventDefault(){prevented=true;}});
      return prevented;
    };
    return {elements,document,dispatchSpace};
  };

  // Focusing #back or another control must ignore Space and keep pack sealed.
  {
    const {elements,document,dispatchSpace}=bootStudio();
    document.activeElement=elements.back;
    assert.equal(dispatchSpace(),false);
    assert.equal(elements.sealed.hidden,false);
    assert.equal(elements.collection.hidden,true);
    const otherButton={id:'other'};
    document.activeElement=otherButton;
    assert.equal(dispatchSpace(),false);
    assert.equal(elements.sealed.hidden,false);
  }

  // Focusing #rip, #pack, document.body, or document.documentElement allows Space to rip open the pack.
  for(const targetKey of ['rip','pack','body','documentElement']){
    const {elements,document,dispatchSpace}=bootStudio();
    document.activeElement=targetKey==='body'?document.body:targetKey==='documentElement'?document.documentElement:elements[targetKey];
    assert.equal(dispatchSpace(),true);
    assert.equal(elements.sealed.hidden,true);
    assert.equal(elements.collection.hidden,false);
    assert.equal(elements['collection-title'].focused,true);
  }
});
