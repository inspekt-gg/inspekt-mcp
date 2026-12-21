import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { runTool } from '../src/server.js';
import embedSnippet from '../src/tools/embed-snippet.js';
import { KEY, SECRET, ctxWith, textOf } from '../test-support/mock.js';

const INSPECT =
  'steam://rungame/730/76561202255233023/+csgo_econ_action_preview 001807209A0228043004388F85D7F30340950512E67D72';
const run = (args, env = { INSPEKT_KEY: KEY }) => {
  const ctx = ctxWith({ env });
  return runTool(embedSnippet, args, ctx).then((result) => ({ result, ctx }));
};

describe('embed_snippet output', () => {
  test('script variant follows the loader docs and sends no request', async () => {
    const { result, ctx } = await run({ inspect: INSPECT, view: 'front', autorotate: true });
    const out = textOf(result);
    assert.ok(!result.isError, out);
    assert.match(out, /^```html\n/);
    assert.ok(out.includes('<div id="viewer" style="width:640px;height:400px"></div>'));
    assert.ok(out.includes('<script src="https://inspekt.gg/cs2embed.js"></script>'));
    assert.ok(out.includes("CS2Embed.mount(document.getElementById('viewer'), {"));
    assert.ok(out.includes(`inspect: '${INSPECT}',`));
    assert.ok(out.includes(`key: '${KEY}',`));
    assert.ok(out.includes('view: \'front\','));
    assert.ok(out.includes('autorotate: true,'));
    assert.ok(out.includes("viewer.on('error'"));
    assert.equal(ctx.fetch.calls.length, 0);
  });

  test('a catalog id goes in as s, with wear and seed', async () => {
    const { result } = await run({ id: 'ak47_cu_ak47_cobra_gen', wear: 0.24, seed: 661, scene: 'plate_train_video' });
    const out = textOf(result);
    assert.ok(out.includes("s: 'ak47_cu_ak47_cobra_gen',"));
    assert.ok(out.includes('wear: 0.24,'));
    assert.ok(out.includes('seed: 661,'));
    assert.ok(out.includes("scene: 'plate_train_video',"));
  });

  test('iframe variant matches the documented raw iframe', async () => {
    const { result } = await run({ id: 'ak47_cu_ak47_cobra_gen', controls: 'full', variant: 'iframe' }, { INSPEKT_KEY: 'cs2pk_your_key_here' });
    const out = textOf(result);
    assert.ok(
      out.includes(`<iframe
  src="https://inspekt.gg/embed?s=ak47_cu_ak47_cobra_gen&controls=full&key=cs2pk_your_key_here&origin=https%3A%2F%2Fyoursite.example"
  style="width:640px;height:400px;border:0"
  loading="lazy"
  allow="autoplay; fullscreen"
  referrerpolicy="strict-origin"
  title="3D skin viewer"
></iframe>`),
      out,
    );
    assert.match(out, /Replace https:\/\/yoursite\.example/);
  });

  test('iframe uses the origin you pass and names it in the registration note', async () => {
    const { result } = await run({ id: 'ak47_cu_ak47_cobra_gen', variant: 'iframe', origin: 'http://localhost:3000', autorotate: true });
    const out = textOf(result);
    assert.ok(out.includes('&autorotate=1&'));
    assert.ok(out.includes('&origin=http%3A%2F%2Flocalhost%3A3000"'));
    assert.match(out, /http:\/\/localhost:3000 needs no entry under Allowed origins/);
    assert.doesNotMatch(out, /Add http:\/\/localhost/);
  });

  test('a transparent iframe carries the colour-scheme pin the docs require', async () => {
    const { result } = await run({ id: 'ak47_cu_ak47_cobra_gen', variant: 'iframe', bg: 'transparent' });
    assert.ok(textOf(result).includes('border:0;color-scheme:dark;background:transparent"'));
  });

  test('react variant loads the script once and mounts with the options', async () => {
    const { result } = await run({ inspect: INSPECT, variant: 'react', scene: 'plate_dust2_video', width: 800, height: 500 });
    const out = textOf(result);
    assert.match(out, /^```jsx\n/);
    assert.ok(out.includes("import { useEffect, useRef } from 'react';"));
    assert.ok(out.includes("script.src = 'https://inspekt.gg/cs2embed.js';"));
    assert.ok(out.includes('const OPTIONS = {'));
    assert.ok(out.includes("  scene: 'plate_dust2_video',"));
    assert.ok(out.includes('CS2Embed.mount(hostRef.current, OPTIONS)'));
    assert.ok(out.includes('export function SkinViewer()'));
    assert.ok(out.includes('style={{ width: 800, height: 500 }}'));
  });

  test('every variant ends with the origin registration note', async () => {
    for (const variant of ['script', 'iframe', 'react']) {
      const { result } = await run({ id: 'ak47_cu_ak47_cobra_gen', variant });
      const out = textOf(result);
      assert.match(out, /Add the origin your page runs on under Allowed origins at https:\/\/inspekt\.gg\/dashboard/);
      assert.match(out, /A page on localhost or 127\.0\.0\.1 needs no entry/);
    }
  });

  test('a site origin is to be added, and a localhost one is not', async () => {
    const note = async (origin) => textOf((await run({ id: 'ak47_cu_ak47_cobra_gen', origin })).result);
    assert.match(await note('https://shop.example'), /Add https:\/\/shop\.example under Allowed origins/);
    assert.match(await note('http://127.0.0.1:8461'), /http:\/\/127\.0\.0\.1:8461 needs no entry/);
    assert.match(await note('http://localhost.example'), /Add http:\/\/localhost\.example under Allowed origins/);
  });

  test('a name tag cannot close the script element or break the string', async () => {
    const { result } = await run({ id: 'ak47_cu_ak47_cobra_gen', name: "a'b</script>" });
    const out = textOf(result);
    assert.ok(out.includes("name: 'a\\'b\\x3C/script>',"));
    assert.equal(out.split('</script>').length - 1, 2, 'only the two real closing tags');
  });

  test('a line break in an inspect value cannot break the string', async () => {
    const { result } = await run({ inspect: `${INSPECT}\r\n` });
    assert.ok(textOf(result).includes(`inspect: '${INSPECT}\\r\\n',`));
  });

  test('uses a placeholder key and says so when INSPEKT_KEY is unset', async () => {
    const { result } = await run({ id: 'ak47_cu_ak47_cobra_gen' }, {});
    assert.ok(textOf(result).includes("key: 'cs2pk_your_key_here',"));
    assert.match(textOf(result), /INSPEKT_KEY is not set/);
  });

  test('never puts a secret key into page code', async () => {
    const { result } = await run({ id: 'ak47_cu_ak47_cobra_gen' }, { INSPEKT_KEY: SECRET });
    assert.equal(result.isError, true);
    assert.ok(!textOf(result).includes(SECRET));
  });
});

describe('embed_snippet argument validation', () => {
  const cases = [
    [{}, /exactly one of inspect/],
    [{ inspect: INSPECT, id: 'x' }, /exactly one of inspect/],
    [{ id: 'x', variant: 'vue' }, /variant/],
    [{ id: 'x', controls: 'all' }, /controls/],
    [{ id: 'x', ui: 'hidden' }, /ui/],
    [{ id: 'x', theme: 'blue' }, /theme/],
    [{ id: 'x', scene: 'map_dust2' }, /scene/],
    [{ id: 'x', width: 100 }, /width/],
    [{ id: 'x', height: 1601 }, /height/],
    [{ id: 'x', origin: 'https://shop.example/listings' }, /bare origin/],
    [{ id: 'x', origin: 'https://shop.example/' }, /bare origin/],
    [{ id: 'x', origin: 'https://shop.example:70000' }, /bare origin/],
    [{ id: 'x', origin: 'ftp://shop.example' }, /bare origin/],
    [{ inspect: INSPECT, seed: 3 }, /seed: send only with id/],
    [{ inspect: 'steam://rungame/730/1/+csgo_econ_action_preview M1A2D3' }, /Market or inventory link/],
    [{ id: 'x', autorotate: 'yes' }, /autorotate/],
  ];
  for (const [args, pattern] of cases) {
    test(`rejects ${JSON.stringify(args).slice(0, 80)}`, async () => {
      const { result } = await run(args);
      assert.equal(result.isError, true);
      assert.match(textOf(result), pattern);
    });
  }

  test('accepts the origins the docs list as valid', async () => {
    for (const origin of ['https://shop.example', 'http://localhost:3000', 'http://127.0.0.1:8461']) {
      const { result } = await run({ id: 'x', origin });
      assert.ok(!result.isError, `${origin}: ${textOf(result)}`);
    }
  });
});
