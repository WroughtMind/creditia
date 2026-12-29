import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { artsOf, findLook, LOOKS } from '../src/graphics.ts';
import { art as classicArt, buildModel as buildClassicModel } from '../../render/src/classic/index.ts';
import * as V2 from '../../render/src/index.ts';

const fixture = JSON.parse(readFileSync(new URL('../../render/fixtures/catnap.json', import.meta.url), 'utf8'));

function instrumentContributors(source: any) {
  const raw = structuredClone(source);
  const contributors = raw.contributors;
  let reads = 0;
  Object.defineProperty(raw, 'contributors', {
    enumerable: true,
    get() {
      reads++;
      return contributors;
    },
  });
  return { raw, reads: () => reads };
}

const normalizeSvgIds = (svg: string) => svg.replace(/\bs[0-9a-z]+_/g, 'sN_').replace(/\bc[0-9a-z]+-/g, 'cN-');

test('artsOf produces identical SVGs for classic and v2 looks across group modes', async () => {
  const classicLook = findLook('minimal-light')!;
  const v2Look = findLook('ink')!;
  assert.equal(classicLook.kind, 'classic');
  assert.equal(v2Look.kind, 'v2');

  for (const group of ['tool', 'model'] as const) {
    const classicIds = ['tier', 'roll', 'receipt', 'donut'];
    const classicArts = await artsOf(classicIds, fixture, classicLook, { lang: 'zh', named: true, group });
    const classicModel = buildClassicModel(fixture, { director: false, lang: 'zh', named: true, group });
    const expectedClassic = [];
    for (const id of classicIds) {
      const a = await classicArt(id, classicModel, classicLook.t, { lang: 'zh' });
      if (a) expectedClassic.push(a);
    }
    assert.deepEqual(
      classicArts.map((a) => normalizeSvgIds(a.svg)),
      expectedClassic.map((a) => normalizeSvgIds(a.svg)),
    );

    const v2Ids = ['share', 'tier', 'roll', 'receipt'];
    const v2Arts = await artsOf(v2Ids, fixture, v2Look, { lang: 'en', named: true, group });
    const v2Model = V2.buildModel(fixture, { sign: '', lang: 'en', named: true, group });
    const expectedV2 = [];
    for (const id of v2Ids) {
      const a = V2.art(id, v2Model, v2Look.s, {});
      if (a) expectedV2.push(a);
    }
    assert.deepEqual(
      v2Arts.map((a) => normalizeSvgIds(a.svg)),
      expectedV2.map((a) => normalizeSvgIds(a.svg)),
    );
  }
});

test('artsOf caches classic models per (raw, options) and normalizes default options', async () => {
  const { raw, reads } = instrumentContributors(fixture);
  const single = instrumentContributors(fixture);
  const classicLooks = LOOKS.filter((l) => l.kind === 'classic');
  assert.ok(classicLooks.length >= 2);

  // Rendering 4 pieces reads raw.contributors the same number of times as rendering 1 piece (1 model build)
  await artsOf(['tier'], single.raw, classicLooks[0], { lang: 'zh' });
  const ids = ['tier', 'roll', 'receipt', 'donut'];
  await artsOf(ids, raw, classicLooks[0], { lang: 'zh' });
  const afterFirst = reads();
  assert.ok(afterFirst > 0);
  assert.equal(afterFirst, single.reads());

  // Same archive + explicit defaults + different classic look reuses cached model with zero extra reads
  await artsOf(ids, raw, classicLooks[1], { lang: 'zh', named: true, group: 'auto' });
  assert.equal(reads(), afterFirst);

  // Changing lang, named, or group isolates cache entries and builds a fresh model
  await artsOf(['tier'], raw, classicLooks[0], { lang: 'en', named: true, group: 'auto' });
  const afterEn = reads();
  assert.ok(afterEn > afterFirst);

  await artsOf(['tier'], raw, classicLooks[0], { lang: 'zh', named: false, group: 'auto' });
  const afterAnon = reads();
  assert.ok(afterAnon > afterEn);

  await artsOf(['tier'], raw, classicLooks[0], { lang: 'zh', named: true, group: 'model' });
  assert.ok(reads() > afterAnon);
});

test('artsOf caches v2 models per (raw, options) and isolates option tuples', async () => {
  const { raw, reads } = instrumentContributors(fixture);
  const single = instrumentContributors(fixture);
  const v2Looks = LOOKS.filter((l) => l.kind === 'v2');
  assert.ok(v2Looks.length >= 2);

  await artsOf(['share'], single.raw, v2Looks[0], { lang: 'zh' });
  const ids = ['share', 'tier', 'roll', 'receipt'];
  const first = await artsOf(ids, raw, v2Looks[0], { lang: 'zh' });
  const afterFirst = reads();
  assert.ok(afterFirst > 0);
  assert.equal(afterFirst, single.reads());

  // Reusing across another v2 look with explicit defaults hits the cache with zero extra reads
  await artsOf(ids, raw, v2Looks[1], { lang: 'zh', named: true, group: 'auto' });
  assert.equal(reads(), afterFirst);

  // Distinct options do not cross-contaminate
  const anon = await artsOf(['tier'], raw, v2Looks[0], { lang: 'zh', named: false, group: 'auto' });
  const afterAnon = reads();
  assert.ok(afterAnon > afterFirst);
  assert.notEqual(anon[0].svg, first[1].svg);

  const en = await artsOf(['tier'], raw, v2Looks[0], { lang: 'en', named: true, group: 'auto' });
  assert.ok(reads() > afterAnon);
  assert.notEqual(en[0].svg, first[1].svg);
});

test('artsOf skips WeakMap lookup when raw is null or non-object', async () => {
  const v2Look = findLook('ink')!;
  assert.deepEqual(await artsOf([], null, v2Look, { lang: 'zh' }), []);
  await assert.rejects(
    () => artsOf(['tier'], null, v2Look, { lang: 'zh' }),
    (err: unknown) => err instanceof TypeError && !/weak map/i.test(err.message),
  );
});
