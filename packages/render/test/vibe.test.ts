import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildReplay } from '../src/vibe/archive.ts';
import { splitModel, material, logoSvg } from '../src/vibe/models.ts';
import { highlights, personas, headline, burn, pricing, toys, type ToyArt } from '../src/vibe/story.ts';
import { posterSvg, posterIds } from '../src/vibe/posters.ts';
import { fillReplay } from '../src/vibe/document.ts';

const load = (path: string) => JSON.parse(readFileSync(new URL(path,import.meta.url),'utf8'));
const creditia = load('../../../credits.json'), catnap = load('../fixtures/catnap.json');
const art = Object.fromEntries(toys.map(toy => [toy,'data:image/png;base64,'+readFileSync(new URL(`../src/vibe/assets/${toy}.png`,import.meta.url)).toString('base64')])) as ToyArt;
const sparse = { project:{name:'First light'} };

test('Creditia facts retain source totals, exact per-period lines and sessions, and the midnight hour',()=>{
  const r=buildReplay(creditia);
  assert.equal(r.lines,71278);assert.equal(r.tokens,1129281257);assert.equal(r.agents[0].pct.toFixed(1),'89.0');
  assert.equal(r.humanLines,6747);assert.equal(r.unknownLines,95);assert.equal(r.agentLines+r.humanLines+r.unknownLines,r.lines);
  assert.deepEqual(r.streak.map(d=>d.date),Array.from({length:7},(_,i)=>`2026-10-${10+i}`));
  assert.deepEqual(r.quiet,{date:'2026-10-14',lines:1});assert.equal(r.peak,0);assert.equal(r.hours[0],14);
  assert.equal(r.roll.entries.reduce((sum,e)=>sum+(e.sessions??0),0),creditia.totals.sessions);
  const idx=r.roll.entries.findIndex(e=>e.model==='claude-opus-5-5');
  assert.equal(r.roll.entries[idx].lines,54375);
  assert.equal(r.roll.groups[0].rows.find(row=>row.index===idx)?.lines,2929+9237);
  assert.equal(r.shared!.models.length>=2,true);
});

test('catnap keeps human direction and contributors separate, and uses its dated model-level weekly rows',()=>{
  const r=buildReplay(catnap);
  assert.deepEqual(r.directors,['Lin']);assert.deepEqual(r.humans,['Mara Okafor']);
  assert.ok(r.agents.every(a=>!['Lin','Mara Okafor'].includes(a.name)));
  assert.equal(r.agents[0].lines,24220);assert.equal(r.agents[0].pct.toFixed(1),'48.3');assert.equal(r.brandCount,5);
  assert.equal(r.roll.groups.length,catnap.timeline.length);
  assert.ok(r.roll.groups.some(group=>group.date.startsWith('2026-09')));
  const opus=r.roll.entries.findIndex(e=>e.model==='claude-opus-5-5');
  assert.equal(r.roll.groups[0].rows.find(row=>row.index===opus)?.lines,catnap.timeline[0].byContributor['a:claude-code/claude-opus-5-5']);
  assert.equal(r.shared,null); // Tool-level file credits alone cannot prove two distinct models.
  assert.deepEqual(buildReplay(catnap,false).directors,[]);assert.deepEqual(buildReplay(catnap,false).humans,[]);
});

test('explicit human identities always stay outside agent bars, including a contributor with a harness',()=>{
  const r=buildReplay({...sparse,contributors:[{id:'a:person',kind:'human',harness:'codex',name:'Ada'}],breakdown:[{contributor:'a:person',linesAdded:23}]});
  assert.deepEqual(r.agents,[]);assert.equal(r.humanLines,23);assert.deepEqual(r.humans,['Ada']);
});
test('empty archives, explicit zero, missing metrics and a lines-based estimate remain distinguishable',()=>{
  const r=buildReplay(sparse);assert.equal(r.peak,null);assert.equal(r.quiet,null);assert.deepEqual(r.streak,[]);
  assert.equal(r.lines,null);assert.equal(r.tokens,null);assert.equal(burn(r).dollars,null);assert.equal(headline(r,'en').id,'opening');
  assert.equal(burn(buildReplay({...sparse,totals:{tokens:0,linesAdded:1000}})).dollars,0);
  assert.deepEqual(burn(buildReplay({...sparse,totals:{linesAdded:1000}})),{estimatedTokens:true,dollars:.02,coffees:0,rows:[],matchedShare:0,usedFallback:true,mode:'lines'});
  assert.deepEqual(burn(buildReplay({...sparse,totals:{tokens:1000000,costUsd:12.5,costSource:'catalog'}})),{estimatedTokens:false,dollars:12.5,coffees:3,rows:[],matchedShare:1,usedFallback:false,mode:'recorded'});
  assert.throws(()=>buildReplay({}));assert.throws(()=>buildReplay({...sparse,schemaVersion:2}));
});

test('buildReplay retains per-model session tokens and burn applies model-weighted rates with $1/M fallback',()=>{
  const rCreditia = buildReplay(creditia), bCreditia = burn(rCreditia);
  assert.ok(rCreditia.modelTokens.length > 0);
  assert.equal(rCreditia.modelTokens.reduce((sum,m)=>sum+m.tokens,0), creditia.totals.tokens);
  assert.equal(bCreditia.estimatedTokens, false);
  assert.equal(bCreditia.mode, 'mixed');
  assert.ok(bCreditia.dollars! > creditia.totals.tokens / 1e6 * pricing.fallbackUsdPerMillion);
  assert.ok(bCreditia.matchedShare > 0.5 && bCreditia.matchedShare < 1);
  assert.equal(bCreditia.usedFallback, true);

  const rCatnap = buildReplay(catnap), bCatnap = burn(rCatnap);
  assert.equal(rCatnap.modelTokens.reduce((sum,m)=>sum+m.tokens,0), catnap.totals.tokens);
  assert.equal(bCatnap.mode, 'mixed');
  assert.ok(bCatnap.dollars! > catnap.totals.tokens / 1e6 * pricing.fallbackUsdPerMillion);
  const opusRow = bCatnap.rows.find(row => row.model === 'Claude Opus 5.5');
  assert.ok(opusRow && !opusRow.fallback && opusRow.usdPerMillion === pricing.rates['claude:opus'].usdPerMillion);

  // Pure frontier multi-model archive: 100% matched, no fallback.
  const frontier = buildReplay({
    ...sparse,
    totals: { tokens: 3e6 },
    contributors: [
      { id: 'a:claude-code/claude-opus-4-6', kind: 'agent', harness: 'claude-code', model: 'claude-opus-4-6', family: 'anthropic', roles: ['author'] },
      { id: 'a:claude-code/claude-sonnet-4-6', kind: 'agent', harness: 'claude-code', model: 'claude-sonnet-4-6', family: 'anthropic', roles: ['author'] },
    ],
    sessions: [
      { contributor: 'a:claude-code/claude-opus-4-6', start: 1, end: 2, tokens: 1e6 },
      { contributor: 'a:claude-code/claude-sonnet-4-6', start: 3, end: 4, tokens: 2e6 },
    ],
  });
  const bFrontier = burn(frontier);
  assert.equal(bFrontier.mode, 'weighted');
  assert.equal(bFrontier.usedFallback, false);
  assert.equal(bFrontier.matchedShare, 1);
  assert.equal(bFrontier.dollars, 1 * 5 + 2 * 3);
  assert.equal(bFrontier.coffees, Math.round(11 / pricing.usdPerCoffee));

  // Unrecognized model + unattributed remainder cleanly fall back to $1/M.
  const unknown = buildReplay({
    ...sparse,
    totals: { tokens: 2e6 },
    sessions: [{ contributor: 'a:tool/indigo-7-xl', start: 1, end: 2, tokens: 1.5e6 }],
  });
  const bUnknown = burn(unknown);
  assert.equal(bUnknown.mode, 'fallback');
  assert.equal(bUnknown.usedFallback, true);
  assert.equal(bUnknown.matchedShare, 0);
  assert.equal(bUnknown.dollars, 2);
  assert.equal(bUnknown.rows.length, 2);
  assert.equal(bUnknown.rows[1].model, '');
  assert.equal(bUnknown.rows[1].tokens, 0.5e6);

  // Archive omitting sessions still works and falls back to $1/M.
  const noSessions = buildReplay({ ...sparse, totals: { tokens: 4e6 } });
  assert.deepEqual(noSessions.modelTokens, []);
  const bNoSessions = burn(noSessions);
  assert.equal(bNoSessions.mode, 'fallback');
  assert.equal(bNoSessions.usedFallback, true);
  assert.equal(bNoSessions.dollars, 4);
});

test('agent sessions honor archive time zone, dates are consecutive across year boundaries, and zero-line days are active',()=>{
  const r=buildReplay({...sparse,tzOffset:-8*3600,days:[{date:'2027-01-01',by:{}},{date:'2026-12-31',by:{'a:code':1}},{date:'2027-02-30',by:{}}],
    sessions:[{contributor:'a:code',start:Date.parse('2027-01-01T08:13Z')/1000,end:Date.parse('2027-01-01T09:27Z')/1000}]});
  assert.equal(r.streak.length,2);assert.equal(r.quiet?.lines,0);assert.equal(r.roll.lastStop,87);assert.equal(r.roll.partners[0]?.starts,1);
});

test('all fifteen model houses have distinct materials and actual brand paths; both identifier forms share the same baseline parts',()=>{
  const cases=[
    ['claude-opus-5-5','Claude Opus 5.5','claude','Claude Opus','5.5',''],
    ['gpt-6.2-astra','GPT-6.2 Astra','gpt','GPT','6.2 Astra',''],
    ['qwen3-coder-30b-a3b-instruct','Qwen3 Coder 30B-A3B Instruct','qwen','Qwen','3 Coder','30B-A3B Instruct'],
    ['google/gemini-3.5-flash-thinking','Gemini 3.5 Flash Thinking','gemini','Gemini','3.5','Flash Thinking'],
  ];
  for(const [raw,display,brand,family,series,variant] of cases){
    const parsed=splitModel(raw);assert.deepEqual(splitModel(display),parsed);assert.deepEqual([parsed.brand,parsed.family,parsed.series,parsed.variant],[brand,family,series,variant]);
  }
  const others=['deepseek-v3','kimi-k3','grok-5','composer-2','glm-4.7','minimax-m2','doubao-seed-1.6','llama-3.3-70b','mistral-large','amazon.nova-pro','command-r-plus'];
  const materials=[...cases.map(c=>c[0]),...others].map(id=>material(splitModel(id).brand));
  assert.equal(new Set(materials.map(m=>m.color)).size,15);assert.ok(materials.every(m=>logoSvg(m.logo).includes('<path')));
  assert.equal(splitModel('indigo-7-xl').brand,'unknown');assert.match(splitModel('indigo-7-xl').name,/Indigo 7/i);
});

test('each of eight personas can win on its own evidence in both languages',()=>{
  const days=(n:number)=>Array.from({length:n},(_,i)=>({date:`2026-02-${String(i+1).padStart(2,'0')}`,by:{}}));
  const group=(names:string[])=>({contributors:names.map((model,i)=>({id:`a:t${i}`,kind:'agent',harness:`t${i}`,model,roles:['author']})),breakdown:names.map((_,i)=>({contributor:`a:t${i}`,linesAdded:100}))});
  const midnight=Array(24).fill(0);midnight[1]=3;
  const cases=[
    ['conductor',group(['claude-3','gpt-5','gemini-3','qwen3','grok-4'])],
    ['night',{clock:[midnight]}],
    ['edict',{...group(['gpt-5']),human:{prompts:1}}],
    ['burner',{totals:{tokens:2e6}}],
    ['duet',{...group(['gpt-5','gpt-6']),files:[{path:'a.ts',by:{'a:t0':1,'a:t1':1},lines:2}]}],
    ['finisher',{days:days(7)}],
    ['autopilot',{contributors:[{id:'a:t0',kind:'agent',harness:'t0',model:'gpt-5'},{id:'a:t1',kind:'agent',harness:'t1',model:'claude-4'}],breakdown:[{contributor:'a:t0',linesAdded:150},{contributor:'a:t1',linesAdded:150}]}],
    ['favorite',group(['gpt-5'])],
  ] as const;
  for(const [id,fields] of cases){
    const r=buildReplay({...sparse,...fields});
    for(const lang of ['zh','en'] as const){const h=headline(r,lang);assert.equal(h.id,id);assert.ok(h.reason);assert.ok(toys.includes(h.toy));}
    assert.notEqual(headline(r,'zh').title,headline(r,'en').title);
  }
  assert.ok(personas(buildReplay(creditia),'zh').length>1);
});

test('three self-contained 3:4 posters and eight two-sided highlights in both locales',()=>{
  for(const raw of [creditia,catnap,sparse])for(const lang of ['zh','en'] as const){
    const r=buildReplay(raw);const svgs=posterIds.map(id=>posterSvg(r,lang,id,art));
    assert.equal(new Set(svgs).size,3);assert.equal(highlights(r,lang).length,8);
    for(const svg of svgs){assert.match(svg,/viewBox="0 0 540 720"/);assert.match(svg,/data:image\/png;base64,/);assert.doesNotMatch(svg.replace(/data:image\/png;base64,[A-Za-z0-9+/=]+/g,''),/foreignObject|NaN|undefined/);}
  }
});

test('offline metadata safely round-trips project names, ampersands and literal replacement characters',()=>{
  const replay=buildReplay({project:{name:"<sample> & $& </script>"}});
  const out=fillReplay('<script id="vibe-data" type="application/json">null</script>',{replay,lang:'en'});
  const body=out.slice(out.indexOf('>')+1,out.lastIndexOf('<'));
  assert.ok(!body.includes('<'));assert.equal(JSON.parse(body).replay.name,replay.name);
});
