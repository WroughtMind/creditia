const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'../../..');
const json = file => JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
const { buildReplay } = require('../../../packages/render/src/vibe/archive.ts');
const { toys, personas } = require('../../../packages/render/src/vibe/story.ts');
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

test('user-supplied markup stays text in titles, SVG lettering and credits',()=>{
  const raw={project:{name:'<custom> & studio'},contributors:[{id:'h:t',kind:'human',name:'<person>'}]};
  const r=buildReplay(raw);
  assert.doesNotMatch(renderScene(r,initial('en'),art),/<custom>/);
  assert.match(details(r,'en','tools'),/&lt;person&gt;/);
});

test('standalone vibe player offers one-click catnap sample and landing page replaces desktop-only mobile fallback',()=>{
  const player=fs.readFileSync(path.join(root,'site/app/src/vibe/player.ts'),'utf8');
  assert.match(player,/data-act="upload"/);
  assert.match(player,/data-act="sample"/);
  assert.match(player,/Try catnap replay/);
  assert.match(player,/__CREDITIA_DEMO__/);
  const build=fs.readFileSync(path.join(root,'site/build.ts'),'utf8');
  assert.match(build,/\['index\.html',\s*'pack\.html',\s*'vibe\.html'\]/);
  const landing=fs.readFileSync(path.join(root,'site/index.html'),'utf8');
  assert.doesNotMatch(landing,/Open this page on a computer to try the app right here|在电脑上打开这一页，可以直接上手试/);
  assert.match(landing,/data-mtab="vibe"/);
  assert.match(landing,/data-mtab="pack"/);
  assert.match(landing,/app\/vibe\.html\?sample=catnap/);
});
