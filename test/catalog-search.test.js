import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { runTool } from '../src/server.js';
import catalogSearch from '../src/tools/catalog-search.js';
import { ctxWith, json, mockFetch, textOf } from '../test-support/mock.js';

const row = (id, name, weapon, min = 0, max = 1) => ({
  id, name, weapon, itemIndex: 7, paintKitIndex: 282, wearRemapMin: min, wearRemapMax: max, rarity: 'ancient',
});
const rows = [
  row('ak47_cu_ak47_cobra_gen', 'AK-47 | Redline', 'weapon_ak47', 0.1, 0.7),
  row('ak47_gsch_ak_djiin_gen', 'AK-47 | Aphrodite', 'weapon_ak47'),
  row('m4a1_cu_m4a1_howling_gen', 'M4A4 | Howl', 'weapon_m4a1'),
  row('m4a1_silencer_cu_m4a1s_redline_gen', 'M4A1-S | Redline', 'weapon_m4a1_silencer'),
  row('bayonet_hy_ocean_knife_gen', 'Bayonet | Bright Water', 'weapon_bayonet'),
];

const search = (args, ctx = ctxWith({ fetch: mockFetch(() => json(200, rows)) })) =>
  runTool(catalogSearch, args, ctx).then((result) => ({ result, ctx, body: result.isError ? null : JSON.parse(textOf(result)) }));

describe('catalog_search', () => {
  test('downloads the public catalog once, without a key, and caches it', async () => {
    const ctx = ctxWith({ env: { INSPEKT_KEY: 'cs2pk_abcd1234', INSPEKT_SECRET: `cs2sk_${'a'.repeat(48)}` }, fetch: mockFetch(() => json(200, rows)) });
    await search({ query: 'redline' }, ctx);
    await search({ query: 'howl' }, ctx);
    assert.equal(ctx.fetch.calls.length, 1);
    assert.equal(ctx.fetch.calls[0].url, 'https://inspekt.gg/assets/skins.json');
    assert.equal(JSON.stringify(ctx.fetch.calls[0].init).includes('cs2'), false, 'no key is sent for the public catalog');
  });

  test('finds a finish by words from its name, ignoring case and punctuation', async () => {
    const { body } = await search({ query: 'ak redline' });
    assert.deepEqual(body.results.map((r) => r.id), ['ak47_cu_ak47_cobra_gen']);
    const { body: howl } = await search({ query: 'M4A4 HOWL' });
    assert.deepEqual(howl.results.map((r) => r.id), ['m4a1_cu_m4a1_howling_gen']);
  });

  test('filters by weapon, by display name or internal name', async () => {
    const byName = await search({ weapon: 'AK-47' });
    assert.deepEqual(byName.body.results.map((r) => r.id).sort(), ['ak47_cu_ak47_cobra_gen', 'ak47_gsch_ak_djiin_gen']);
    const byInternal = await search({ weapon: 'bayonet' });
    assert.equal(byInternal.body.results[0].id, 'bayonet_hy_ocean_knife_gen');
  });

  test('combines query and weapon', async () => {
    const { body } = await search({ query: 'redline', weapon: 'm4a1-s' });
    assert.deepEqual(body.results.map((r) => r.id), ['m4a1_silencer_cu_m4a1s_redline_gen']);
  });

  test('returns the documented fields, with the weapon_ prefix dropped', async () => {
    const { body } = await search({ query: 'aphrodite' });
    assert.deepEqual(body.results[0], {
      id: 'ak47_gsch_ak_djiin_gen',
      name: 'AK-47 | Aphrodite',
      weapon: 'ak47',
      itemIndex: 7,
      paintKitIndex: 282,
      wearRemapMin: 0,
      wearRemapMax: 1,
    });
  });

  test('trims to the limit and reports the total', async () => {
    const { body } = await search({ query: 'redline', limit: 1 });
    assert.equal(body.matches, 2);
    assert.equal(body.returned, 1);
  });

  test('returns an empty list for no match', async () => {
    const { body } = await search({ query: 'nonexistent finish' });
    assert.deepEqual(body, { matches: 0, returned: 0, results: [] });
  });

  test('does not cache a failed download', async () => {
    const fetch = mockFetch((url, init, n) => (n === 1 ? new Response('down', { status: 503 }) : json(200, rows)));
    const ctx = ctxWith({ fetch });
    const first = await search({ query: 'redline' }, ctx);
    assert.equal(first.result.isError, true);
    assert.match(textOf(first.result), /HTTP 503/);
    const second = await search({ query: 'redline' }, ctx);
    assert.equal(second.body.matches, 2);
    assert.equal(fetch.calls.length, 2);
  });

  test('reports a download that is not a list', async () => {
    const { result } = await search({ query: 'redline' }, ctxWith({ fetch: mockFetch(() => json(200, { skins: [] })) }));
    assert.equal(result.isError, true);
    assert.match(textOf(result), /The catalog did not load/);
  });

  const invalid = [
    [{}, /query, weapon or both/],
    [{ query: '' }, /query/],
    [{ query: 'x'.repeat(101) }, /query/],
    [{ weapon: 'x'.repeat(61) }, /weapon/],
    [{ query: 'redline', limit: 0 }, /limit/],
    [{ query: 'redline', limit: 51 }, /limit/],
    [{ query: 'redline', extra: 1 }, /extra/],
  ];
  for (const [args, pattern] of invalid) {
    test(`rejects ${JSON.stringify(args)}`, async () => {
      const ctx = ctxWith({ fetch: mockFetch() });
      const result = await runTool(catalogSearch, args, ctx);
      assert.equal(result.isError, true);
      assert.match(textOf(result), pattern);
      assert.equal(ctx.fetch.calls.length, 0);
    });
  }
});
