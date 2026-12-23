const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'../../..');
const json = file => JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
const { buildReplay } = require('../../../packages/render/src/vibe/archive.ts');
const { toys, personas, burn, pricing } = require('../../../packages/render/src/vibe/story.ts');
const { renderScene, details, initial } = require('../src/vibe/scenes.ts');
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
});

test('user-supplied markup stays text in titles, SVG lettering and credits',()=>{
  const raw={project:{name:'<custom> & studio'},contributors:[{id:'h:t',kind:'human',name:'<person>'}],totals:{tokens:1e6},sessions:[{contributor:'a:tool/<bad>',start:1,end:2,tokens:1e6}]};
  const r=buildReplay(raw);
  assert.doesNotMatch(renderScene(r,initial('en'),art),/<custom>/);
  assert.match(details(r,'en','tools'),/&lt;person&gt;/);
  assert.doesNotMatch(details(r,'en','price'),/<bad>/);
  assert.match(details(r,'en','price'),/&lt;bad&gt;/);
});
