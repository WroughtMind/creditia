import test from 'node:test';
import assert from 'node:assert/strict';
import { Resvg } from '@resvg/resvg-js';
import { families, familyOf, identifyModel, modelDetail, modelGesture } from '../src/imprint/model-families.ts';
import { words, objects, stems } from '../src/imprint/plates.ts';
import { LOGOS } from '../src/logos.ts';

test('every model ID, display name, documented alias and provider-qualified ID resolves to one catalog entry', () => {
  assert.equal(families.length,15);
  const names = families.flatMap(f => f.models.map(m => m.name));
  assert.equal(names.length,59);
  assert.deepEqual(Object.keys(words).sort(),names.sort());
  for (const family of families) {
    assert.ok(LOGOS[family.logo],family.maker);
    for (const model of family.models) {
      const expected = {brand:family.brand,full:model.name,key:model.id};
      for (const raw of [model.name,model.id,model.id.toUpperCase(),'router/'+model.id,...model.aliases ?? []]) {
        assert.deepEqual(identifyModel(raw,'unknown'),expected,raw);
      }
      for (const note of [modelDetail,modelGesture]) {
        assert.ok(/\p{Script=Han}/u.test(note(model.name,family.brand,'zh')),model.name);
        assert.ok(/[A-Za-z]/.test(note(model.name,family.brand,'en')),model.name);
        assert.doesNotMatch(note(model.name,family.brand,'en'),/\p{Script=Han}/u);
      }
    }
  }
});

test('future models keep their series, snapshots and unknown suffixes without borrowing a catalog master', () => {
  const cases = [
    ['gpt-7-nova','openai','gpt-7-nova'],
    ['GPT-custom-edition','openai','GPT-custom-edition'],
    ['anthropic/claude-opus-6','anthropic','Claude Opus 6'],
    ['us.anthropic.claude-opus-6-20261202','anthropic','Claude Opus 6-20261202'],
    ['Qwen/qwen4-coder-72b-instruct','alibaba','Qwen4-Coder-72b-instruct'],
    ['some lab / Étoile 莲 #3','unknown','some lab / Étoile 莲 #3'],
    ['unknown','unknown','unknown'],['constructor','unknown','constructor'],
  ];
  for (const [raw,brand,full] of cases) {
    const hit=identifyModel(raw);
    assert.equal(hit.brand,brand,raw); assert.equal(hit.full,full,raw);
    assert.ok(!Object.hasOwn(words,full),raw);
  }
  assert.equal(identifyModel('private-build','gpt').brand,'openai');
  assert.equal(identifyModel('claude-opus-6','cursor').brand,'anthropic');
  assert.equal(identifyModel('auto','gpt').brand,'unknown');
  assert.equal(identifyModel('us.amazon.nova-2-lite-v1:0').full,'Nova 2 Lite v1:0');
  assert.equal(familyOf('unknown').brand,'unknown');
});

test('all inscriptions, material digits and stem masters decode at their recorded dimensions with anti-aliased transparency', () => {
  for (const kind of ['paper','resin']) for(let i=0;i<10;i++) assert.ok(objects[kind+'-'+i]);
  for (const [name,p] of Object.entries({...words,...objects,...stems})) {
    const png=Buffer.from(p.png,'base64');
    assert.ok(png.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')),name);
    assert.ok(p.w>0 && p.h>0,name);
    assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[p.w,p.h],name);
    const src=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${p.w}" height="${p.h}"><image width="${p.w}" height="${p.h}" xlink:href="data:image/png;base64,${p.png}"/></svg>`;
    const pixels=new Resvg(src,{font:{loadSystemFonts:false}}).render().pixels;
    let clear=false,solid=false,edge=false;
    for(let i=3;i<pixels.length;i+=4) {
      const a=pixels[i];
      clear ||= a===0; solid ||= a>=254; edge ||= a>0 && a<254;
      if(clear && solid && edge) break;
    }
    assert.ok(clear && solid && edge,name+' must contain empty space, lettering and a partial-alpha edge');
  }
});
