import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { runTool } from '../src/server.js';
import inventoryLookup from '../src/tools/inventory-lookup.js';
import { KEY, SECRET, ctxWith, json, mockFetch, textOf } from '../test-support/mock.js';

const env = { INSPEKT_KEY: KEY, INSPEKT_SECRET: SECRET };
const items = Array.from({ length: 40 }, (_, i) => ({ n: i }));
const inventory = { steamid: '76561197960287930', count: 40, items, cached: true, ageMs: 42130 };

describe('inventory_lookup request', () => {
  test('sends the steamid and the secret key header, and trims the items', async () => {
    const fetch = mockFetch(() => json(200, inventory));
    const result = await runTool(inventoryLookup, { steamid: '76561197960287930', limit: 5 }, ctxWith({ env, fetch }));
    assert.ok(!result.isError, textOf(result));
    const call = fetch.calls[0];
    assert.equal(call.url, 'https://inspekt.gg/api/inventory-lookup?steamid=76561197960287930');
    assert.equal(call.init.headers['x-cs2-key'], SECRET);
    assert.equal(call.init.redirect, 'error');
    const body = JSON.parse(textOf(result));
    assert.equal(body.count, 40);
    assert.equal(body.returned, 5);
    assert.equal(body.cached, true);
    assert.equal(body.items.length, 5);
    assert.ok(!textOf(result).includes(SECRET));
  });

  test('returns 25 items by default', async () => {
    const fetch = mockFetch(() => json(200, inventory));
    const result = await runTool(inventoryLookup, { steamid: 'gaben' }, ctxWith({ env, fetch }));
    assert.equal(JSON.parse(textOf(result)).returned, 25);
  });

  test('encodes a profile URL', async () => {
    const fetch = mockFetch(() => json(200, inventory));
    await runTool(inventoryLookup, { steamid: 'https://steamcommunity.com/id/gaben' }, ctxWith({ env, fetch }));
    assert.equal(fetch.calls[0].url, 'https://inspekt.gg/api/inventory-lookup?steamid=https%3A%2F%2Fsteamcommunity.com%2Fid%2Fgaben');
  });

  test('needs INSPEKT_SECRET and makes no request without it', async () => {
    const fetch = mockFetch();
    const result = await runTool(inventoryLookup, { steamid: 'gaben' }, ctxWith({ env: { INSPEKT_KEY: KEY }, fetch }));
    assert.equal(result.isError, true);
    assert.match(textOf(result), /INSPEKT_SECRET/);
    assert.match(textOf(result), /needs INSPEKT_SECRET/);
    assert.equal(fetch.calls.length, 0);
  });
});

describe('inventory_lookup refusals', () => {
  const cases = [
    [403, { error: 'That inventory is private. Ask the owner to make it public.' }, {}, /inventory is private/],
    [404, { error: "Couldn't find a Steam profile for \"nobody\"." }, {}, /find a Steam profile/],
    [429, { error: 'That is a lot of lookups. Try again in a minute.' }, { 'retry-after': '60' }, /Retry in 60 s/],
    [503, { error: 'Steam is rate-limiting us right now.' }, {}, /Retry in a moment/],
    [402, { error: 'No plan', code: 'plan_required' }, {}, /dashboard#plan/],
    [402, { error: 'Lens', code: 'not_in_plan' }, {}, /Hobby or Pro/],
    [403, { error: 'origin', code: 'origin_required' }, {}, /INSPEKT_SECRET/],
  ];
  for (const [status, body, headers, pattern] of cases) {
    test(`maps HTTP ${status} ${body.code ?? ''}`.trim(), async () => {
      const fetch = mockFetch(() => json(status, { ...body, requestId: 'abc123abc123' }, headers));
      const result = await runTool(inventoryLookup, { steamid: 'nobody' }, ctxWith({ env, fetch }));
      assert.equal(result.isError, true);
      assert.match(textOf(result), pattern);
      assert.match(textOf(result), /request abc123abc123/);
    });
  }

  test('rejects a body without an items list', async () => {
    const fetch = mockFetch(() => json(200, { nothing: true }));
    const result = await runTool(inventoryLookup, { steamid: 'gaben' }, ctxWith({ env, fetch }));
    assert.equal(result.isError, true);
  });
});

describe('inventory_lookup argument validation', () => {
  const cases = [
    [{}, /steamid/],
    [{ steamid: '' }, /steamid/],
    [{ steamid: 'two words' }, /whitespace/],
    [{ steamid: 'has"quote' }, /quote/],
    [{ steamid: "it's" }, /quote/],
    [{ steamid: 'a'.repeat(201) }, /steamid/],
    [{ steamid: 'gaben', limit: 0 }, /limit/],
    [{ steamid: 'gaben', limit: 51 }, /limit/],
    [{ steamid: 'gaben', key: KEY }, /key/],
  ];
  for (const [args, pattern] of cases) {
    test(`rejects ${JSON.stringify(args).slice(0, 60)}`, async () => {
      const fetch = mockFetch();
      const result = await runTool(inventoryLookup, args, ctxWith({ env, fetch }));
      assert.equal(result.isError, true);
      assert.match(textOf(result), pattern);
      assert.equal(fetch.calls.length, 0);
    });
  }
});
