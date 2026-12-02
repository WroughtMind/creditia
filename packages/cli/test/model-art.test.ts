import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, readdir, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { words } from '../../render/src/imprint/plates.ts';

const bin = fileURLToPath(new URL('../bin/creditia.mjs',import.meta.url));
test('model-art exports catalog masters, aliases and new names outside a repository without a Rust core', async () => {
  const dir=await mkdtemp(path.join(tmpdir(),'creditia-model-art-'));
  const run=(...args:string[])=>spawnSync(process.execPath,[bin,...args],{cwd:dir,encoding:'utf8',
    env:{...process.env,CREDITIA_CORE:path.join(dir,'no-core'),CREDITIA_LANG:'en'}});
  try {
    const output=(...args:string[])=>{
      const result=run('model-art',...args,'--json');
      assert.equal(result.status,0,result.stdout+result.stderr);
      return JSON.parse(result.stdout) as {path:string;bytes:number};
    };
    const png=output('gpt-6.2-astra'), bytes=await readFile(png.path);
    assert.equal(path.basename(png.path),'gpt-6.2-astra.png'); assert.equal(bytes.length,png.bytes);
    assert.deepEqual(bytes,Buffer.from(words['GPT-6.2 Astra'].png,'base64'));
    const svg=await readFile(output('google/gemma-4-12B-it','--out','sub/gemma.svg').path,'utf8');
    assert.match(svg,/<title>Gemma 4 12B IT<\/title>/);
    assert.ok(svg.includes('data:image/png;base64,'+words['Gemma 4 12B IT'].png));
    for (const [i,name] of ['gpt-7-nova','claude-opus-6','qwen4-coder-72b-instruct','私有模型 A <B>'].entries()) {
      const source=await readFile(output(name,'--out','model'+i+'.svg').path,'utf8');
      assert.match(source,/<path\b/); assert.doesNotMatch(source,/<B>/);
      if(i===0 || i===2) assert.match(source,/data:image\/png;base64,/);
      const raster=await readFile(output(name,'--out','model'+i+'.png').path);
      assert.equal(raster.subarray(1,4).toString(),'PNG');
      assert.ok(raster.readUInt32BE(16)>0 && raster.readUInt32BE(20)>0);
    }
    const defaultName=output('vendor/private-new');
    assert.equal(path.dirname(defaultName.path),await realpath(dir));
    for (const args of [[],['gpt-7-nova','--out'],['gpt-7-nova','--out='],['gpt-7-nova','--out','bad.jpg']]) {
      const p=run('model-art',...args,'--json');
      assert.equal(p.status,1); assert.equal(typeof JSON.parse(p.stdout).error,'string');
    }
    assert.ok(!(await readdir(dir)).includes('bad.jpg'));
    for(const lang of ['zh','en']) assert.match(run('help','--lang',lang).stdout,/model-art/);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
