const test = require('node:test');
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const { readFileSync } = require('node:fs');
const { fileURLToPath } = require('node:url');
const { families } = require('../../../packages/render/src/imprint/model-families.ts');
const { modelNameParts } = require('../src/models/model-name-parts.ts');
const { buildReplay } = require('../../../packages/render/src/vibe/archive.ts');
const { details } = require('../src/vibe/scenes.ts');

test('the editable fields preserve the entire inscription including routing, punctuation and capacity', () => {
  for (const family of families) for (const sample of family.models) {
    const parts=modelNameParts(sample.name,family.brand);
    assert.equal(parts.map(p=>p.join+p.value).join(''),sample.name);
  }
  for (const name of ['router/lab-v2:0','私有模型 <A> + 7','vendor/llama4-72B_Q4_K']) {
    assert.equal(modelNameParts(name,'unknown').map(p=>p.join+p.value).join(''),name);
  }
});

test('replay links preserve the recorded ID and locale, and portable replays omit sibling navigation', () => {
  const r=buildReplay(require('../../../credits.json'));
  const entry=r.roll.entries[r.roll.groups[0].rows[0].index];
  entry.model='router/gpt-7-nova & v1:0';
  for(const lang of ['zh','en']) {
    const href='./models.html?lang='+lang+'#'+encodeURIComponent(entry.model);
    assert.ok(details(r,lang,'model',0,0).includes('href="'+href+'"'));
    assert.ok(!details(r,lang,'model',0,0,false).includes('models.html'));
  }
  entry.model='';
  assert.ok(!details(r,'zh','model').includes('models.html'));
});

test('whole-word masters, compact notes and shared baselines follow the optical layout rules', () => {
  // Test layout independently of the host's fonts. WebKit renders the actual type in the visual review.
  const ctx={font:'',measureText:s=>({width:[...s].length*parseFloat(/([0-9.]+)px/.exec(ctx.font)?.[1]??16)*.58}),
    fillText(){},getImageData:()=>({data:new Uint8Array()})};
  global.document={createElement:()=>({getContext:()=>ctx})};
  const hooks=registerHooks({load(url,opts,next) {
    if(!url.endsWith('.webp'))return next(url,opts);
    const path=fileURLToPath(url);
    assert.equal(readFileSync(path).toString('ascii',8,12),'WEBP');
    return {format:'module',source:'export default '+JSON.stringify(url),shortCircuit:true};
  }});
  try {
    const { sculptureFor }=require('../src/models/sculpture.ts');
    const { paperMargin,glassNote,familyInscription }=require('../src/models/version-lettering.ts');
    const plate=(name,brand)=>sculptureFor(name,brand,1070);
    for(const family of families) for(const model of family.models) {
      const p=plate(model.name,family.brand);
      assert.ok(p.width>0 && p.width<=1070 && p.height>0,model.name);
      if(family.brand==='openai') {
        assert.equal(p.treatment,'whole',model.name);
        assert.equal((p.plate.match(/<image /g)||[]).length,1);
      }
    }
    const gemma=familyInscription('google','4 12B IT','Gemma 4 12B IT').svg;
    const text=[...gemma.matchAll(/<text [^>]*y="(\d+)"[^>]*font-size="(\d+)"[^>]*>([^<]*)<\/text>/g)];
    assert.deepEqual(text.map(m=>m.slice(1)),[['60','60','4'],['60','60','12B IT']]);
    assert.ok(paperMargin('32B').width<paperMargin('30B-A3B','Instruct').width);
    assert.match(paperMargin('30B-A3B','Instruct').svg,/>30B-A3B · Instruct<\/text>/);
    for(const capacity of ['17B-16E','17B-128E']) {
      const glass=glassNote(capacity,'Instruct').svg;
      assert.ok(glass.includes('>'+capacity+' · Instruct</text>'));
      assert.equal((glass.match(/<text /g)||[]).length,1); assert.match(glass,/<rect .*rx=/);
    }
    for(const name of ['Kimi K3.1 Pro Highspeed','Kimi-K2-Instruct','Llama 4 Scout 17B-16E-Instruct']) {
      const p=plate(name,name.startsWith('Kimi')?'moonshot':'meta');
      assert.match(p.plate,/<g transform="translate\(0 [1-9][\d.]*\)"><g data-(?:edition|inscription)/);
    }
    const date=plate('豆包 Seed 2.1 Pro 260915','bytedance').plate;
    assert.match(date,/translate\(0 [1-9][\d.]*\)"><g data-snapshot/);
    assert.match(date,/#5B528A[^>]*>260915<\/text>/);
    for(const [brand,name,tag] of [['amazon','Nova Pro v1:0','v1:0'],['amazon','Nova 2 Lite v1:0','v1:0'],
      ['cohere','Command A 03-2025','03-2025'],['cohere','Command A+ 05-2026','05-2026']]) {
      const p=plate(name,brand); assert.ok(p.height<=121,name);
      assert.match(p.plate,/<rect .*rx=/); assert.ok(p.plate.includes('>'+tag+'</text>'));
    }
    assert.ok(plate('Ministral 3 8B','mistral').height<=121);
    const custom=plate('GPT-7-nova','openai');
    assert.equal(custom.key,'gpt'); assert.match(custom.plate,/>7-nova<\/text>/);
  } finally { hooks.deregister(); delete global.document; }
});

test('PNG export doubles both intrinsic dimensions, draws on a clear canvas and releases its temporary URL on every exit', async () => {
  const { retinaPng }=require('../src/models/export.ts');
  const source=new Blob(['<svg/>'],{type:'image/svg+xml'}), urls=[];
  let fail='',drawn;
  global.Image=class {
    set src(value) { urls.push(value); queueMicrotask(()=>fail==='decode'?this.onerror():this.onload()); }
  };
  const result=new Blob(['encoded by canvas'],{type:'image/png'});
  const canvas={width:0,height:0,getContext:()=>({drawImage(_image,...args){drawn=args;}}),
    toBlob(done,type){assert.equal(type,'image/png'); done(fail==='encode' ? null : result);}};
  global.document={createElement:tag=>{assert.equal(tag,'canvas');return canvas;}};
  try {
    assert.equal(await retinaPng(source,782,121),result);
    assert.deepEqual([canvas.width,canvas.height],[1564,242]); assert.deepEqual(drawn,[0,0,1564,242]);
    for (fail of ['decode','encode']) await assert.rejects(retinaPng(source,782,121));
    for (const url of urls) await assert.rejects(fetch(url));
  } finally { delete global.Image; delete global.document; }
});
