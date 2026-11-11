import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { runTool } from '../src/server.js';
import renderStill from '../src/tools/render-still.js';
import { KEY, SECRET, bytes, ctxWith, json, mockFetch, textOf } from '../test-support/mock.js';

const INSPECT =
  'steam://rungame/730/76561202255233023/+csgo_econ_action_preview 001807209A0228043004388F85D7F30340950512E67D72';
const run = (args, ctx = ctxWith({ env: { INSPEKT_KEY: KEY } })) => runTool(renderStill, args, ctx);
const urlOf = (result) => /Still URL: (\S+)/.exec(textOf(result))[1];

describe('render_still URL building', () => {
  test('matches the documented inspect request character for character', async () => {
    const ctx = ctxWith({ env: { INSPEKT_KEY: 'cs2pk_your_key_here' } });
    const result = await run({ inspect: INSPECT, view: 'front', bg: 'rarity', width: 640, height: 400 }, ctx);
    assert.equal(
      urlOf(result),
      'https://inspekt.gg/api/still?inspect=steam%3A%2F%2Frungame%2F730%2F76561202255233023%2F%2Bcsgo_econ_action_preview%20001807209A0228043004388F85D7F30340950512E67D72&view=front&bg=rarity&w=640&h=400&key=cs2pk_your_key_here',
    );
    assert.equal(ctx.fetch.calls.length, 0, 'building a URL makes no request');
  });

  test('builds a catalog id request with wear and seed', async () => {
    const result = await run({ id: 'ak47_cu_ak47_cobra_gen', wear: 0.24, seed: 661, view: 'front', width: 640, height: 400 });
    assert.equal(
      urlOf(result),
      `https://inspekt.gg/api/still?id=ak47_cu_ak47_cobra_gen&wear=0.24&seed=661&view=front&w=640&h=400&key=${KEY}`,
    );
  });

  test('writes stickers and a charm in the documented grammar', async () => {
    const result = await run({
      id: 'm4a1_cu_m4a1_howling_gen',
      wear: 0.170842,
      seed: 655,
      stickers: [
        { slot: 3, stickerId: 7916, wear: 0.98, offsetX: -0.3514, offsetY: 0.08, rotation: 151.5 },
        { slot: 3, stickerId: 1044, wear: 0.12, rotation: 90 },
        { slot: 0, stickerId: 103, wear: 0 },
      ],
      charm: { defIndex: 37, offsetX: 15.9565, offsetY: 0.4259, offsetZ: 14.7431, stickerId: 103 },
      view: 'front',
    });
    assert.equal(
      urlOf(result),
      `https://inspekt.gg/api/still?id=m4a1_cu_m4a1_howling_gen&wear=0.170842&seed=655&st=3:7916:0.98:-0.3514:0.08:151.5,3:1044:0.12:::90,0:103:0&charm=37:15.9565:0.4259:14.7431~103&view=front&key=${KEY}`,
    );
  });

  test('adds seed, StatTrak and name tag to the request', async () => {
    const result = await run({ id: 'ak47_cu_ak47_cobra_gen', charm: { defIndex: 60, seed: 75000 }, stattrak: 0, name: 'Old Faithful', light: 'icon' });
    assert.match(urlOf(result), /&charm=60@75000&stattrak=0&name=Old%20Faithful&light=icon&key=/);
  });

  test('uses a placeholder key and says so when INSPEKT_KEY is unset', async () => {
    const result = await run({ id: 'ak47_cu_ak47_cobra_gen' }, ctxWith());
    assert.match(urlOf(result), /key=cs2pk_your_key_here$/);
    assert.match(textOf(result), /INSPEKT_KEY is not set/);
  });

  test('treats an unexpanded ${INSPEKT_KEY} as unset', async () => {
    const result = await run({ id: 'ak47_cu_ak47_cobra_gen' }, ctxWith({ env: { INSPEKT_KEY: '${INSPEKT_KEY}' } }));
    assert.match(textOf(result), /INSPEKT_KEY is not set/);
  });

  test('refuses a secret key in INSPEKT_KEY and never prints it', async () => {
    const result = await run({ id: 'ak47_cu_ak47_cobra_gen' }, ctxWith({ env: { INSPEKT_KEY: SECRET } }));
    assert.equal(result.isError, true);
    assert.match(textOf(result), /INSPEKT_SECRET/);
    assert.ok(!textOf(result).includes(SECRET));
  });
});

describe('render_still argument validation', () => {
  const cases = [
    [{}, /exactly one of inspect/],
    [{ inspect: INSPECT, id: 'ak47_cu_ak47_cobra_gen' }, /exactly one of inspect/],
    [{ id: 'ak47_redline!' }, /id:/],
    [{ id: 'ak47_cu_ak47_cobra_gen', wear: 1.5 }, /wear/],
    [{ id: 'ak47_cu_ak47_cobra_gen', seed: 1001 }, /seed/],
    [{ id: 'ak47_cu_ak47_cobra_gen', seed: 1.5 }, /seed/],
    [{ inspect: INSPECT, wear: 0.1 }, /wear: send only with id/],
    [{ inspect: 'steam://rungame/730/76561202255233023/+csgo_econ_action_preview S76561198000000000A123456789D987654321' }, /Market or inventory link/],
    [{ inspect: 'steam://rungame/730/76561202255233023/+csgo_econ_action_preview M1234567890A123456789D987654321' }, /Market or inventory link/],
    [{ id: 'x', width: 159 }, /width/],
    [{ id: 'x', height: 2561 }, /height/],
    [{ id: 'x', view: 'side' }, /view/],
    [{ id: 'x', bg: 'purple' }, /bg/],
    [{ id: 'x', light: 'dim' }, /light/],
    [{ id: 'x', stattrak: 1000000 }, /stattrak/],
    [{ id: 'x', name: 'a'.repeat(21) }, /name/],
    [{ id: 'x', name: 'tab\there' }, /name/],
    [{ id: 'x', stickers: Array.from({ length: 6 }, () => ({ slot: 0, stickerId: 1, wear: 0 })) }, /stickers/],
    [{ id: 'x', stickers: [{ slot: 8, stickerId: 1, wear: 0 }] }, /slot/],
    [{ id: 'x', stickers: [{ slot: 0, stickerId: 1, wear: 0, offsetX: 1.5 }] }, /offsetX/],
    [{ id: 'x', stickers: [{ slot: 0, stickerId: 1, wear: 0.12345 }] }, /4 decimals/],
    [{ id: 'x', charm: { defIndex: 60, offsetX: 1 } }, /all three/],
    [{ id: 'x', charm: { defIndex: 60, stickerId: 103 } }, /Sticker Slab/],
    [{ id: 'x', charm: { defIndex: 60, seed: 100001 } }, /seed/],
    [{ id: 'x', surprise: true }, /surprise/],
  ];
  for (const [args, pattern] of cases) {
    test(`rejects ${JSON.stringify(args).slice(0, 80)}`, async () => {
      const result = await run(args);
      assert.equal(result.isError, true);
      assert.match(textOf(result), pattern);
    });
  }
});

describe('render_still include_image', () => {
  const env = { INSPEKT_KEY: KEY, INSPEKT_SECRET: SECRET };
  const webp = Buffer.from('RIFF....WEBPVP8 fake image bytes');

  test('fetches with the secret in a header, never in the URL, and returns an image block', async () => {
    const fetch = mockFetch(() => bytes(webp, { 'x-cs2-counted': '1', 'x-request-id': 'b545991495f2' }));
    const result = await run({ id: 'ak47_cu_ak47_cobra_gen', wear: 0.24, seed: 661, include_image: true }, ctxWith({ env, fetch }));
    assert.equal(fetch.calls.length, 1);
    const call = fetch.calls[0];
    assert.equal(call.url, 'https://inspekt.gg/api/still?id=ak47_cu_ak47_cobra_gen&wear=0.24&seed=661');
    assert.equal(call.init.headers['x-cs2-key'], SECRET);
    assert.equal(call.init.redirect, 'error');
    assert.ok(!call.url.includes('key='));
    assert.deepEqual(result.content[1], { type: 'image', data: webp.toString('base64'), mimeType: 'image/webp' });
    assert.match(textOf(result), /Counted as one render \(request b545991495f2\)/);
    assert.ok(!textOf(result).includes(SECRET), 'the secret never appears in the result');
    assert.ok(!urlOf(result).includes(SECRET));
  });

  test('waits out a 202 and asks again', async () => {
    const waits = [];
    const fetch = mockFetch((url, init, n) => (n === 1 ? json(202, { queued: true, ahead: 12, retryAfter: 3 }, { 'retry-after': '3' }) : bytes(webp)));
    const ctx = ctxWith({ env, fetch, sleep: async (ms) => waits.push(ms) });
    const result = await run({ id: 'ak47_cu_ak47_cobra_gen', include_image: true }, ctx);
    assert.equal(fetch.calls.length, 2);
    assert.deepEqual(waits, [3000]);
    assert.equal(result.content[1].type, 'image');
  });

  test('gives up after three queued answers, without a wait after the last', async () => {
    const waits = [];
    const fetch = mockFetch(() => json(202, { queued: true }, { 'retry-after': '2' }));
    const result = await run({ id: 'ak47_cu_ak47_cobra_gen', include_image: true }, ctxWith({ env, fetch, sleep: async (ms) => waits.push(ms) }));
    assert.equal(fetch.calls.length, 3);
    assert.deepEqual(waits, [2000, 2000]);
    assert.equal(result.isError, true);
    assert.match(textOf(result), /queue is busy/);
  });

  test('reports the renders an HQ still counted', async () => {
    const fetch = mockFetch(() => bytes(webp, { 'x-cs2-counted': '1', 'x-cs2-units': '3' }));
    const result = await run({ id: 'ak47_cu_ak47_cobra_gen', width: 2560, height: 2560, include_image: true }, ctxWith({ env, fetch }));
    assert.match(textOf(result), /Counted as 3 renders/);
  });

  test('refuses a malformed INSPEKT_SECRET before any request, without echoing it', async () => {
    const fetch = mockFetch();
    const secret = `cs2sk_${'f'.repeat(24)}\n${'f'.repeat(24)}`;
    const result = await run({ id: 'ak47_cu_ak47_cobra_gen', include_image: true }, ctxWith({ env: { INSPEKT_KEY: KEY, INSPEKT_SECRET: secret }, fetch }));
    assert.equal(result.isError, true);
    assert.match(textOf(result), /INSPEKT_SECRET does not look like an inspekt key/);
    assert.ok(!textOf(result).includes('f'.repeat(24)));
    assert.equal(fetch.calls.length, 0);
  });

  test('says to set INSPEKT_SECRET and makes no request without it', async () => {
    const fetch = mockFetch();
    const result = await run({ id: 'ak47_cu_ak47_cobra_gen', include_image: true }, ctxWith({ env: { INSPEKT_KEY: KEY }, fetch }));
    assert.equal(result.isError, true);
    assert.match(textOf(result), /INSPEKT_SECRET/);
    assert.equal(fetch.calls.length, 0);
  });

  test('rejects a publishable key in INSPEKT_SECRET', async () => {
    const result = await run({ id: 'ak47_cu_ak47_cobra_gen', include_image: true }, ctxWith({ env: { INSPEKT_KEY: KEY, INSPEKT_SECRET: KEY } }));
    assert.equal(result.isError, true);
    assert.match(textOf(result), /INSPEKT_SECRET must be the secret key/);
  });

  test('maps a refusal to what to change', async () => {
    const fetch = mockFetch(() => json(402, { error: 'No plan.', code: 'plan_required', requestId: '4f9c1ad3e0b7' }));
    const result = await run({ id: 'ak47_cu_ak47_cobra_gen', include_image: true }, ctxWith({ env, fetch }));
    assert.equal(result.isError, true);
    assert.match(textOf(result), /dashboard#plan/);
    assert.match(textOf(result), /HTTP 402, code plan_required, request 4f9c1ad3e0b7/);
  });

  test('reports a network failure without throwing', async () => {
    const fetch = async () => { throw new TypeError('fetch failed'); };
    const result = await run({ id: 'ak47_cu_ak47_cobra_gen', include_image: true }, ctxWith({ env, fetch }));
    assert.equal(result.isError, true);
    assert.match(textOf(result), /Could not reach inspekt\.gg: fetch failed/);
  });
});
