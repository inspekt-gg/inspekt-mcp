import { z } from 'zod';
import {
  API, BACKGROUNDS, MARKET_LINK, MARKET_REFUSAL, checkItem, itemPairs, itemShape, publishableKey, query, text,
} from '../lib.js';

// Page origin: scheme, host and optional port, no path (https://inspekt.gg/docs/embed).
const ORIGIN = /^https?:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*(?::(\d{1,5}))?$/i;

const LOCAL_PAGE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

const PICK = /^[a-z0-9][a-z0-9_.-]{0,127}(?::(?:0(?:\.\d+)?|1(?:\.0+)?)(?::(?:1000|[1-9]\d{0,2}|0))?)?$/i;
const INSPECT_LINK = /csgo_econ_action_preview|^[0-9a-f]{24,}$/i;
const PICK_RULE = 'a catalog id, id:wear, id:wear:seed or an inspect link, wear 0 to 1, seed 0 to 1000';
const LOADOUT = ['mode', 'sound', 'primary', 'pistol', 'knife', 'gloves'];

const pickText = z.string().max(1024)
  .refine((v) => PICK.test(v) || INSPECT_LINK.test(v), PICK_RULE)
  .refine((v) => !(INSPECT_LINK.test(v) && MARKET_LINK.test(v)), MARKET_REFUSAL);

const number = z.number();
const integer = z.number().meta({ type: 'integer' });
const string = z.string();

const gloveFields = {
  inspect: string.optional(), id: string.optional(), wear: number.optional(), seed: integer.optional(),
};
const weaponFields = {
  ...gloveFields,
  stickers: z.array(z.strictObject({
    slot: integer, stickerId: integer, wear: number,
    offsetX: number.optional(), offsetY: number.optional(), rotation: number.optional(),
  })).optional(),
  charm: z.strictObject({
    defIndex: integer, offsetX: number.optional(), offsetY: number.optional(), offsetZ: number.optional(),
    seed: integer.optional(), stickerId: integer.optional(),
  }).optional(),
  stattrak: integer.optional(),
  name: string.optional(),
};

const itemRules = z.strictObject(itemShape).superRefine(checkItem);
const checkAsItem = (value, ctx) => {
  for (const { path, message } of itemRules.safeParse(value).error?.issues ?? []) {
    ctx.addIssue({ code: 'custom', path, message });
  }
};

const slot = (fields, what, object) =>
  z.union([pickText, z.strictObject(fields).superRefine(checkAsItem)], { error: PICK_RULE }).optional()
    .describe(`${what} in first person: id, id:wear, id:wear:seed or an inspect link, or an object with ${object}. Paid, needs controls full.`);

const weapon = (what) => slot(weaponFields, what, "the item's own fields");

const schema = z
  .strictObject({
    ...itemShape,
    variant: z.enum(['script', 'iframe', 'react']).default('script')
      .describe('script: the cs2embed.js loader (default). iframe: a raw iframe. react: a React component.'),
    scene: z.string().regex(/^(plate|pano|bg)_[a-z0-9_]{1,58}$/i, 'a scene id such as bg_charcoal').optional()
      .describe('Backdrop id. Map backdrops are paid: plate_train_video, plate_ancient_video, plate_office_video, plate_dust2_video, plate_test_valley_waterfall (Splinter), plate_mocha_video, plate_boulder_video, plate_creek_video or plate_zion_video. pano_ panoramas are paid. bg_ ids such as bg_charcoal are free. bg wins if both are sent.'),
    bg: z.enum(BACKGROUNDS).optional().describe('Background behind the item. transparent lets the page show through and is paid.'),
    light: z.enum(['icon', 'inspect']).optional().describe('Lighting. Defaults by view.'),
    view: z.enum(['hero', 'front', 'back', 'top']).optional().describe('Starting camera. Default front.'),
    controls: z.enum(['none', 'basic', 'poses', 'full']).optional()
      .describe('What a visitor can do. Default basic. full adds first person and is paid.'),
    mode: z.enum(['item', 'first']).optional().describe('first opens the frame in first person. Default item. Paid, needs controls full.'),
    sound: z.boolean().optional()
      .describe("First person sound, off by default. It starts at the visitor's first click or key press. Paid, needs controls full."),
    primary: weapon('Rifle, SMG, sniper rifle, shotgun, machine gun or Zeus x27'),
    pistol: weapon('Pistol'),
    knife: weapon('Knife'),
    gloves: slot(gloveFields, 'Gloves', 'id, wear and seed, or inspect'),
    autorotate: z.boolean().optional().describe('Spin until the visitor first touches the frame.'),
    ui: z.enum(['minimal', 'none']).optional().describe('none hides the name plate.'),
    theme: z.enum(['dark', 'light']).optional().describe('Styles the name plate, wordmark and buttons.'),
    width: z.number().int().min(160).max(1600).default(640).describe('Frame width in px, 160 to 1600.'),
    height: z.number().int().min(160).max(1600).default(400).describe('Frame height in px, 160 to 1600.'),
    origin: z.string().max(255).optional()
      .describe('Origin of the page that will host the frame, such as https://shop.example or http://localhost:3000.'),
  })
  .superRefine(checkItem)
  .superRefine((a, ctx) => {
    if (a.controls !== 'full' && LOADOUT.some((name) => a[name] !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['controls'],
        message: 'send controls: "full" with mode, sound, primary, pistol, knife or gloves',
      });
    }
  })
  .superRefine((a, ctx) => {
    if (a.origin === undefined) return;
    const match = ORIGIN.exec(a.origin);
    if (!match || (match[1] !== undefined && (Number(match[1]) < 1 || Number(match[1]) > 65535))) {
      ctx.addIssue({
        code: 'custom',
        path: ['origin'],
        message: 'must be a bare origin: http or https, a host and an optional port 1 to 65535, with no path or trailing slash',
      });
    }
  });

function originNote(origin) {
  if (LOCAL_PAGE.test(origin ?? '')) {
    return `${origin} needs no entry under Allowed origins. Add the public site's origin at https://inspekt.gg/dashboard before you deploy.`;
  }
  const where = origin ?? 'the origin your page runs on';
  return `Add ${where} under Allowed origins at https://inspekt.gg/dashboard. Scheme and port count. A page on localhost or 127.0.0.1 needs no entry.`;
}

// A single-quoted JS string. The < is escaped so a name tag cannot close a script element.
const js = (value) =>
  `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/</g, '\\x3C').replace(/\n/g, '\\n').replace(/\r/g, '\\r')}'`;
function literal(value, indent) {
  if (typeof value === 'string') return js(value);
  if (typeof value !== 'object') return String(value);
  const lines = Object.entries(value).map(([name, v]) => `${indent}  ${name}: ${literal(v)},\n`);
  return `{\n${lines.join('')}${indent}}`;
}

const properties = (options, indent) =>
  options.map(([name, value]) => `${indent}${name}: ${literal(value, indent)},`).join('\n');

const loaderPick = (value) => (typeof value === 'object' ? Object.fromEntries(itemPairs(value)) : value);

function addressPairs(name, value) {
  if (typeof value !== 'object') return [[name, value]];
  const { inspect, id, wear, seed, ...options } = loaderPick(value);
  return [
    [name, inspect ?? [id, wear, seed].join(':').replace(/:+$/, '')],
    ...Object.entries(options).map(([option, v]) => [`${name}_${option}`, v]),
  ];
}

const loadoutPairs = (a, soundOn) =>
  LOADOUT.filter((name) => a[name] !== undefined && a[name] !== false)
    .map((name) => [name, name === 'sound' ? soundOn : a[name]]);

function mountOptions(a, key) {
  const options = itemPairs(a, 's');
  for (const name of ['scene', 'bg', 'view', 'light', 'controls', 'autorotate', 'ui', 'theme']) {
    if (a[name] !== undefined) options.push([name, a[name]]);
  }
  options.push(...loadoutPairs(a, true).map(([name, value]) => [name, loaderPick(value)]), ['key', key]);
  return options;
}

function scriptSnippet(a, key) {
  const body = properties(mountOptions(a, key), '    ');
  return `<div id="viewer" style="width:${a.width}px;height:${a.height}px"></div>
<script src="${API}/cs2embed.js"></script>
<script>
  var viewer = CS2Embed.mount(document.getElementById('viewer'), {
${body}
  });
  viewer.on('error', function (e) { console.error('embed refused:', e.code, e.message); });
  viewer.on('fallback', function (e) { console.warn('item problem:', e.code); });
</script>`;
}

function iframeSnippet(a, key) {
  const pairs = [...itemPairs(a, 's')];
  for (const name of ['scene', 'bg', 'view', 'light', 'controls', 'ui', 'theme']) {
    if (a[name] !== undefined) pairs.push([name, a[name]]);
  }
  if (a.autorotate) pairs.push(['autorotate', 1]);
  pairs.push(...loadoutPairs(a, 1).flatMap(([name, value]) => addressPairs(name, value)));
  pairs.push(['key', key], ['origin', a.origin ?? 'https://yoursite.example']);
  // A hand-built iframe on a transparent frame needs this, or the visitor sees a dark sheet.
  const clear = a.bg === 'transparent' ? ';color-scheme:dark;background:transparent' : '';
  return `<iframe
  src="${API}/embed?${query(pairs)}"
  style="width:${a.width}px;height:${a.height}px;border:0${clear}"
  loading="lazy"
  allow="autoplay; fullscreen"
  referrerpolicy="strict-origin"
  title="3D skin viewer"
></iframe>`;
}

function reactSnippet(a, key) {
  const body = properties(mountOptions(a, key), '  ');
  return `import { useEffect, useRef } from 'react';

let loaderPromise;
function loadCs2Embed() {
  if (window.CS2Embed) return Promise.resolve(window.CS2Embed);
  if (!loaderPromise) {
    loaderPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '${API}/cs2embed.js';
      script.onload = () => resolve(window.CS2Embed);
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }
  return loaderPromise;
}

const OPTIONS = {
${body}
};

export function SkinViewer() {
  const hostRef = useRef(null);
  const viewerRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    loadCs2Embed().then((CS2Embed) => {
      if (cancelled || !hostRef.current) return;
      viewerRef.current = CS2Embed.mount(hostRef.current, OPTIONS);
      viewerRef.current.on('error', (e) => console.error('embed refused:', e.code, e.message));
    });
    return () => {
      cancelled = true;
      viewerRef.current?.destroy();
    };
  }, []);

  return <div ref={hostRef} style={{ width: ${a.width}, height: ${a.height} }} />;
}`;
}

const SNIPPETS = { script: scriptSnippet, iframe: iframeSnippet, react: reactSnippet };
const FENCE = { script: 'html', iframe: 'html', react: 'jsx' };

function handler(a, ctx) {
  const { key, placeholder } = publishableKey(ctx.env);
  const notes = [
    originNote(a.origin),
    'The publishable key belongs in page source.',
    "The live 3D view needs WebGPU in the visitor's browser.",
  ];
  if (placeholder) {
    notes.push('INSPEKT_KEY is not set. Replace cs2pk_your_key_here with the publishable key from https://inspekt.gg/dashboard.');
  }
  if (a.variant === 'iframe' && !a.origin) {
    notes.push('Replace https://yoursite.example in the origin parameter with the page origin.');
  }
  if (a.scene && a.bg) notes.push('scene is ignored when bg is set.');
  if (LOADOUT.some((name) => a[name] !== undefined)) {
    notes.push('First person and the loadout are paid. A free account gets the item view without them.');
  }
  const snippet = SNIPPETS[a.variant](a, key);
  return text(`\`\`\`${FENCE[a.variant]}\n${snippet}\n\`\`\`\n\n${notes.join('\n\n')}`);
}

export default {
  name: 'embed_snippet',
  title: 'Build a CS2 3D viewer embed',
  description:
    'Use when a web page should show the live, rotatable 3D viewer of a CS2 item. ' +
    'Returns cs2embed.js loader code (default), a raw iframe or a React component, from a Steam inspect link or a catalog id. ' +
    'Works on a free key. Paid options (plate_ and pano_ scenes, bg transparent, controls full, first person and the loadout) need a plan or the 10-day trial; on a free key they draw the default and do not error. ' +
    'mode first opens in first person, and primary, pistol, knife, gloves and sound set what the visitor holds and hears; all need controls full. ' +
    'A weapon slot takes an inspect link, or an object to add stickers, a charm, stattrak or a name tag. ' +
    'Tell the user to add the site origin under Allowed origins in the dashboard; localhost and 127.0.0.1 need no entry. ' +
    'For a flat picture use render_still. ' +
    'With a loadout: {"id":"ak47_cu_ak47_cobra_gen","knife":"knife_karambit_aa_fade_gen:0.01:412","mode":"first","controls":"full"} ' +
    'Example: {"id":"ak47_cu_ak47_cobra_gen","wear":0.24,"seed":661,"scene":"bg_charcoal","controls":"poses","origin":"https://shop.example"}',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  schema,
  handler,
};
