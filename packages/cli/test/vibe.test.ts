import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const file = (p: string) => fileURLToPath(new URL(p,import.meta.url));
const cli=file('../bin/creditia.mjs'), archive=file('../../render/fixtures/catnap.json');

test('creditia vibe writes an offline bilingual player, one retina PNG, or the complete six-file poster deck',async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'creditia-vibe-'));
  const run=(out:string)=>{
    const p=spawnSync(process.execPath,[cli,'vibe','--credits',archive,'--out',out,'--lang','en','--json'],{cwd:dir,encoding:'utf8'});
    assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout).files;
  };
  try {
    const html=path.join(dir,'replay.html');assert.deepEqual(run(html),[html]);
    const doc=await readFile(html,'utf8');
    const data=JSON.parse(doc.match(/<script id="vibe-data" type="application\/json">([^<]+)</)![1]);
    assert.equal(data.lang,'en');assert.equal(data.replay.name,'catnap');assert.equal(data.replay.directors[0],'Lin');
    assert.ok(Array.isArray(data.replay.modelTokens) && data.replay.modelTokens.length > 0);
    assert.ok(data.replay.modelTokens.some((m: { model: string; tokens: number }) => m.model === 'Claude Opus 5.5' && m.tokens > 0));
    assert.match(doc,/price-basis/);
    assert.doesNotMatch(doc,/<script[^>]+src=|__VIBE_PLAYER__|__REPLAY_FONT__|github\.com\/example\/catnap/);
    const png=path.join(dir,'one.png');assert.deepEqual(run(png),[png]);
    const bytes=await readFile(png);assert.equal(bytes.readUInt32BE(16),1080);assert.equal(bytes.readUInt32BE(20),1440);
    const deck=path.join(dir,'deck');assert.equal(run(deck).length,6);
    assert.deepEqual((await readdir(deck)).sort(),['highlights.png','highlights.svg','persona.png','persona.svg','quote.png','quote.svg']);
    assert.deepEqual(await readFile(path.join(deck,'persona.png')),bytes);
    for(const id of ['persona','highlights','quote'])assert.match(await readFile(path.join(deck,id+'.svg'),'utf8'),/data:image\/png;base64,/);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
