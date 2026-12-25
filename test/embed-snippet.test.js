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

const LOADOUT = {
  id: 'ak47_cu_ak47_cobra_gen',
  pistol: 'usp_silencer_cu_usp_printstream_gen:0.03',
  knife: 'knife_karambit_aa_fade_gen:0.01:412',
  gloves: 'specialist_gloves_specialist_fade_gen:0.07',
  mode: 'first',
  sound: true,
  controls: 'full',
};
const PAID_NOTE = /first person and the loadout are paid\. A free account gets the item view without them/i;

describe('embed_snippet first person loadout', () => {
  for (const [variant, indent] of [['script', '    '], ['react', '  ']]) {
    test(`${variant} variant passes every option to the loader`, async () => {
      const { result } = await run({ ...LOADOUT, primary: 'awp_cu_medieval_dragon_awp:0', variant });
      const out = textOf(result);
      assert.ok(!result.isError, out);
      assert.ok(
        out.includes([
          "controls: 'full',",
          "mode: 'first',",
          'sound: true,',
          "primary: 'awp_cu_medieval_dragon_awp:0',",
          "pistol: 'usp_silencer_cu_usp_printstream_gen:0.03',",
          "knife: 'knife_karambit_aa_fade_gen:0.01:412',",
          "gloves: 'specialist_gloves_specialist_fade_gen:0.07',",
        ].map((line) => indent + line).join('\n')),
        out,
      );
      assert.match(out, PAID_NOTE);
    });
  }

  test('iframe variant puts every option in the address, with sound as 1', async () => {
    const { result } = await run({ ...LOADOUT, variant: 'iframe' }, { INSPEKT_KEY: 'cs2pk_your_key_here' });
    const out = textOf(result);
    assert.ok(!result.isError, out);
    assert.ok(
      out.includes('src="https://inspekt.gg/embed?s=ak47_cu_ak47_cobra_gen&controls=full&mode=first&sound=1'
        + '&pistol=usp_silencer_cu_usp_printstream_gen:0.03&knife=knife_karambit_aa_fade_gen:0.01:412'
        + '&gloves=specialist_gloves_specialist_fade_gen:0.07'
        + '&key=cs2pk_your_key_here&origin=https%3A%2F%2Fyoursite.example"'),
      out,
    );
    assert.match(out, PAID_NOTE);
  });

  test('sound false is left out of every variant', async () => {
    for (const variant of ['script', 'iframe', 'react']) {
      const { result } = await run({ id: 'x', controls: 'full', sound: false, variant });
      const out = textOf(result);
      assert.ok(!result.isError, out);
      assert.doesNotMatch(out, /sound[:=]/);
    }
  });

  test('no paid note without any of the six options', async () => {
    const { result } = await run({ id: 'x', controls: 'full' });
    assert.doesNotMatch(textOf(result), PAID_NOTE);
  });

  for (const extra of [
    { mode: 'item' }, { mode: 'first' }, { sound: false }, { primary: 'x' }, { pistol: 'x' }, { knife: 'x' }, { gloves: 'x' },
  ]) {
    test(`refuses ${JSON.stringify(extra)} without controls full`, async () => {
      for (const controls of [undefined, 'poses']) {
        const { result } = await run({ id: 'x', controls, ...extra });
        assert.equal(result.isError, true);
        assert.match(textOf(result), /controls: send controls: "full" with mode, sound, primary, pistol, knife or gloves/);
      }
    });
  }

  test('accepts the pick forms at their bounds', async () => {
    for (const pick of ['a', 'a:0', 'a:1', 'a:0.5:0', 'a:1.0:1000']) {
      const { result } = await run({ id: 'x', controls: 'full', knife: pick });
      assert.ok(!result.isError, `${pick}: ${textOf(result)}`);
    }
  });

  for (const slot of ['primary', 'pistol', 'knife', 'gloves']) {
    test(`rejects a malformed ${slot} pick`, async () => {
      for (const pick of ['a:1.5', 'a:-0.1', 'a:0.1:1001', 'a:0.1:1.5', 'a::5', 'a:0.1:1:1', '', 'https://inspekt.gg/embed?s=a']) {
        const { result } = await run({ id: 'x', controls: 'full', [slot]: pick });
        assert.equal(result.isError, true, pick);
        assert.ok(textOf(result).includes(`${slot}: a catalog id, id:wear, id:wear:seed or an inspect link`), `${pick}: ${textOf(result)}`);
      }
    });
  }

  const USP = 'usp_silencer_cu_usp_printstream_gen';
  const HEX = '001807209A0228043004388F85D7F30340950512E67D72';
  const RICH = {
    id: 'ak47_cu_ak47_cobra_gen',
    controls: 'full',
    mode: 'first',
    pistol: { id: USP, wear: 0, stickers: [{ slot: 0, stickerId: 76, wear: 0 }], charm: { defIndex: 3, seed: 7 }, stattrak: 0, name: 'Quiet' },
    knife: { inspect: INSPECT },
  };

  for (const [variant, indent] of [['script', '    '], ['react', '  ']]) {
    test(`${variant} variant prints an object pick with the loader's field names`, async () => {
      const { result } = await run({ ...RICH, variant });
      const out = textOf(result);
      assert.ok(!result.isError, out);
      assert.ok(
        out.includes([
          'pistol: {',
          `  id: '${USP}',`,
          '  wear: 0,',
          "  st: '0:76:0',",
          "  charm: '3@7',",
          '  stattrak: 0,',
          "  name: 'Quiet',",
          '},',
          'knife: {',
          `  inspect: '${INSPECT}',`,
          '},',
        ].map((line) => indent + line).join('\n')),
        out,
      );
    });
  }

  const address = async (args) => {
    const { result } = await run({ id: 'x', controls: 'full', variant: 'iframe', ...args });
    const out = textOf(result);
    assert.ok(!result.isError, out);
    return { out, q: new URL(/src="([^"]*)"/.exec(out)[1]).searchParams };
  };

  test('iframe variant writes an object pick as the slot and its options', async () => {
    const { out, q } = await address(RICH);
    assert.ok(out.includes(`&pistol=${USP}:0&pistol_st=0:76:0&pistol_charm=3@7&pistol_stattrak=0&pistol_name=Quiet&knife=`), out);
    assert.equal(q.get('knife'), INSPECT);
    assert.deepEqual([...q.keys()].filter((k) => k.startsWith('knife_')), []);
  });

  test('iframe variant keeps a seed without a wear in third place', async () => {
    const { q } = await address({ primary: { id: 'a', seed: 412 }, pistol: { id: 'b', wear: 0.5 }, knife: { id: 'c' } });
    assert.deepEqual([q.get('primary'), q.get('pistol'), q.get('knife')], ['a::412', 'b:0.5', 'c']);
  });

  test('iframe variant encodes a name tag and an inspect link so they arrive unchanged', async () => {
    const name = 'a&b #1+"<\'>%';
    const link = `${INSPECT}&x=1`;
    const { q } = await address({ primary: { id: 'a', name }, pistol: link, gloves: INSPECT });
    assert.deepEqual([q.get('primary_name'), q.get('pistol'), q.get('gloves')], [name, link, INSPECT]);
    assert.equal(q.get('key'), KEY);
  });

  test('a name tag in a slot cannot close the script element', async () => {
    const { result } = await run({ id: 'x', controls: 'full', knife: { id: 'a', name: "a'b</script>" } });
    const out = textOf(result);
    assert.ok(out.includes("name: 'a\\'b\\x3C/script>',"), out);
    assert.equal(out.split('</script>').length - 1, 2);
  });

  test('every slot takes an inspect link as a string, as a link or as hex', async () => {
    for (const slot of ['primary', 'pistol', 'knife', 'gloves']) {
      for (const pick of [INSPECT, HEX, INSPECT.toUpperCase()]) {
        const { result } = await run({ id: 'x', controls: 'full', [slot]: pick });
        assert.ok(!result.isError, `${slot} ${pick}: ${textOf(result)}`);
      }
    }
  });

  for (const [pick, pattern] of [
    ['steam://rungame/730/1/+csgo_econ_action_preview M1A2D3', /knife: a Steam Market or inventory link/],
    [{ inspect: 'steam://rungame/730/1/+csgo_econ_action_preview M1A2D3' }, /knife\.inspect: a Steam Market or inventory link/],
    [{ wear: 0.1 }, /knife: send exactly one of inspect/],
    [{ id: 'a', inspect: INSPECT }, /knife: send exactly one of inspect/],
    [{ inspect: INSPECT, stattrak: 1 }, /knife\.stattrak: send only with id/],
    [{ id: 'a', stattrak: -1 }, /knife\.stattrak:/],
    [{ id: 'a', seed: '3' }, /knife\.seed: .*expected number/],
    [{ id: 'a', stickers: [{ slot: 0, stickerId: 1 }] }, /knife\.stickers\.0\.wear:/],
    [{ id: 'a', st: '0:1:0' }, /knife: Unrecognized key: "st"/],
    [5, /knife: a catalog id, id:wear, id:wear:seed or an inspect link/],
  ]) {
    test(`rejects the weapon pick ${JSON.stringify(pick).slice(0, 60)}`, async () => {
      const { result } = await run({ id: 'x', controls: 'full', knife: pick });
      assert.equal(result.isError, true);
      assert.match(textOf(result), pattern);
    });
  }

  test('gloves take an object with id, wear and seed, or inspect', async () => {
    const script = textOf((await run({ id: 'x', controls: 'full', gloves: { id: 'g', wear: 0.07, seed: 3 } })).result);
    assert.ok(script.includes(['gloves: {', "  id: 'g',", '  wear: 0.07,', '  seed: 3,', '},'].map((line) => `    ${line}`).join('\n')), script);
    assert.equal((await address({ gloves: { id: 'g', seed: 3 } })).q.get('gloves'), 'g::3');
    assert.equal((await address({ gloves: { inspect: INSPECT } })).q.get('gloves'), INSPECT);
  });

  for (const [gloves, pattern] of [
    [{ id: 'g', stattrak: 1 }, /gloves: Unrecognized key: "stattrak"/],
    [{ id: 'g', stickers: [] }, /gloves: Unrecognized key: "stickers"/],
    [{ id: 'g', charm: { defIndex: 1 } }, /gloves: Unrecognized key: "charm"/],
    [{ id: 'g', name: 'a' }, /gloves: Unrecognized key: "name"/],
    [{ inspect: INSPECT, wear: 0.1 }, /gloves\.wear: send only with id/],
    [{ id: 'g', wear: 2 }, /gloves\.wear: Too big/],
    [{ wear: 0.1 }, /gloves: send exactly one of inspect/],
  ]) {
    test(`rejects the gloves pick ${JSON.stringify(gloves).slice(0, 60)}`, async () => {
      const { result } = await run({ id: 'x', controls: 'full', gloves });
      assert.equal(result.isError, true);
      assert.match(textOf(result), pattern);
    });
  }

  for (const [pick, pattern] of [
    [{ id: 'a', wear: 2 }, /knife\.wear: Too big/],
    [{ id: 'a', seed: 1.5 }, /knife\.seed: .*expected int/],
    [{ id: 'a b' }, /knife\.id: a catalog id such as/],
    [{ id: 'a', name: 'x'.repeat(21) }, /knife\.name: Too big/],
    [{ id: 'a', stickers: [{ slot: 9, stickerId: 1, wear: 0 }] }, /knife\.stickers\.0\.slot: Too big/],
    [{ id: 'a', stickers: [{ slot: 0, stickerId: 1, wear: 0.00001 }] }, /knife\.stickers\.0\.wear: at most 4 decimals/],
    [{ id: 'a', charm: { defIndex: 1, offsetX: 1 } }, /knife\.charm: send all three/],
    [{ id: 'a', charm: { defIndex: 1, stickerId: 2 } }, /knife\.charm: only the Sticker Slab/],
  ]) {
    test(`checks the limits of the weapon pick ${JSON.stringify(pick).slice(0, 60)}`, async () => {
      const { result } = await run({ id: 'x', controls: 'full', knife: pick });
      assert.equal(result.isError, true);
      assert.match(textOf(result), pattern);
    });
  }

  test('an object pick needs controls full', async () => {
    const { result } = await run({ id: 'x', pistol: { id: 'a' } });
    assert.match(textOf(result), /controls: send controls: "full"/);
  });

  test('both description examples are accepted', () => {
    const examples = [...embedSnippet.description.matchAll(/(?:With a loadout|Example): (\{[^}]*\})/g)];
    assert.equal(examples.length, 2);
    for (const [, json] of examples) assert.ok(embedSnippet.schema.safeParse(JSON.parse(json)).success, json);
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
