import { readFileSync } from 'node:fs';
import { z } from 'zod';

export const API = 'https://inspekt.gg';
export const PLACEHOLDER_KEY = 'cs2pk_your_key_here';
export const VERSION = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
).version;

/** An error whose message is written for the caller and returned as a tool error. */
export class ToolError extends Error {}

// ---- keys ------------------------------------------------------------------

const KEY_SHAPE = /^[a-z0-9_-]{4,64}$/i;

// A client that cannot expand ${VAR} passes the text through, so treat it as unset.
function clean(value) {
  const text = String(value ?? '').trim();
  return /^\$\{.*\}$/.test(text) ? '' : text;
}

/** The publishable key for URLs and snippets. Falls back to the docs placeholder. */
export function publishableKey(env) {
  const key = clean(env.INSPEKT_KEY);
  if (!key) return { key: PLACEHOLDER_KEY, placeholder: true };
  if (key.startsWith('cs2sk_')) {
    throw new ToolError(
      'INSPEKT_KEY holds a secret key (cs2sk_). Set INSPEKT_KEY to the publishable key (cs2pk_) and ' +
        'INSPEKT_SECRET to the secret key, both from https://inspekt.gg/dashboard.',
    );
  }
  if (!KEY_SHAPE.test(key)) {
    throw new ToolError('INSPEKT_KEY does not look like an inspekt key. Copy the cs2pk_ key from https://inspekt.gg/dashboard.');
  }
  return { key, placeholder: false };
}

/** The secret key for calls from this machine. `why` names the tool that needs it. */
export function secretKey(env, why) {
  const secret = clean(env.INSPEKT_SECRET);
  if (!secret) {
    throw new ToolError(
      `${why} needs INSPEKT_SECRET. Create a secret key under Secret key at https://inspekt.gg/dashboard, ` +
        "set it as INSPEKT_SECRET in this MCP server's env, and restart the client. A secret key needs a plan or the 10-day trial.",
    );
  }
  if (!secret.startsWith('cs2sk_')) {
    throw new ToolError('INSPEKT_SECRET must be the secret key (cs2sk_...).');
  }
  // fetch echoes an invalid header value in its error, so a malformed secret never reaches it.
  if (!KEY_SHAPE.test(secret)) {
    throw new ToolError('INSPEKT_SECRET does not look like an inspekt key. Copy the cs2sk_ key from https://inspekt.gg/dashboard again.');
  }
  return secret;
}

// ---- item parameters shared by render_still and embed_snippet ------------------

const fourDecimals = (n) => Math.abs(n * 1e4 - Math.round(n * 1e4)) < 1e-6;
const dec = (schema) => schema.refine(fourDecimals, 'at most 4 decimals');

const sticker = z
  .strictObject({
    slot: z.number().int().min(0).max(7).describe('Sticker position, 0 to 7. A slot may repeat.'),
    stickerId: z.number().int().min(1).max(999999).describe('Steam sticker definition index.'),
    wear: dec(z.number().min(0).max(1)).describe('Sticker scrape, 0 to 1.'),
    offsetX: dec(z.number().min(-1).max(1)).optional().describe('Move from the slot default, -1 to 1.'),
    offsetY: dec(z.number().min(-1).max(1)).optional().describe('Move from the slot default, -1 to 1.'),
    rotation: dec(z.number().min(-360).max(360)).optional().describe('Degrees, -360 to 360.'),
  });

const offset = (axis) =>
  dec(z.number().min(-64).max(64)).optional().describe(`${axis} of the hanging point in Source units, -64 to 64. Send all three offsets or none.`);

const charm = z
  .strictObject({
    defIndex: z.number().int().min(1).max(999999).describe('Steam charm definition index.'),
    offsetX: offset('X'),
    offsetY: offset('Y'),
    offsetZ: offset('Z'),
    seed: z.number().int().min(0).max(100000).optional().describe('Charm pattern seed, 0 to 100000.'),
    stickerId: z.number().int().min(1).max(999999).optional().describe('Sticker in a Sticker Slab. defIndex 37 only.'),
  })
  .superRefine((c, ctx) => {
    const given = [c.offsetX, c.offsetY, c.offsetZ].filter((v) => v !== undefined).length;
    if (given !== 0 && given !== 3) {
      ctx.addIssue({ code: 'custom', message: 'send all three of offsetX, offsetY and offsetZ, or none' });
    }
    if (c.stickerId !== undefined && c.defIndex !== 37) {
      ctx.addIssue({ code: 'custom', message: 'only the Sticker Slab (defIndex 37) holds a sticker' });
    }
  });

export const itemShape = {
  inspect: z.string().min(1).max(1024).optional()
    .describe('Steam inspect link with the item as hex (copied from inside CS2, or a gen link), or the hex alone.'),
  id: z.string().max(128).regex(/^[a-z0-9][a-z0-9_.-]*$/i, 'a catalog id such as ak47_cu_ak47_cobra_gen').optional()
    .describe('Catalog id from catalog_search.'),
  wear: z.number().min(0).max(1).optional().describe('Float, 0 to 1. Only with id.'),
  seed: z.number().int().min(0).max(1000).optional().describe('Pattern seed, 0 to 1000. Only with id.'),
  stickers: z.array(sticker).max(5).optional().describe('Up to 5 stickers. Only with id.'),
  charm: charm.optional().describe('One charm. Only with id.'),
  stattrak: z.number().int().min(0).max(999999).optional().describe('Kill counter. Any value makes the item StatTrak, 0 included. Only with id.'),
  name: z.string().max(20).regex(/^[^\u0000-\u001f\u007f]*$/, 'no control characters').optional()
    .describe('Name tag, up to 20 printable characters. Only with id.'),
};

// A Steam Market or inventory link ends in S...A...D... or M...A...D... and carries no item data.
export const MARKET_LINK = /[SMsm]\d+[Aa]\d+[Dd]\d+\s*$/;
export const MARKET_REFUSAL = 'a Steam Market or inventory link (ending S...A...D... or M...A...D...) is refused. Send a link copied from inside CS2, a gen link, or id.';

/** Cross-field rules for the item. Used with superRefine on each tool schema. */
export function checkItem(a, ctx) {
  const bad = (message, path) => ctx.addIssue({ code: 'custom', message, path: path ? [path] : [] });
  if (Boolean(a.inspect) === Boolean(a.id)) {
    bad('send exactly one of inspect (a Steam inspect link) or id (a catalog id from catalog_search)');
  }
  if (a.inspect && MARKET_LINK.test(a.inspect)) {
    bad(MARKET_REFUSAL, 'inspect');
  }
  if (a.inspect) {
    for (const field of ['wear', 'seed', 'stickers', 'charm', 'stattrak', 'name']) {
      if (a[field] !== undefined) bad('send only with id', field);
    }
  }
}

const stickerString = (s) => {
  const tail = [s.offsetX, s.offsetY, s.rotation].map((v) => (v === undefined ? '' : v));
  while (tail.length && tail[tail.length - 1] === '') tail.pop();
  return [s.slot, s.stickerId, s.wear, ...tail].join(':');
};

const charmString = (c) => {
  let out = String(c.defIndex);
  if (c.offsetX !== undefined) out += `:${c.offsetX}:${c.offsetY}:${c.offsetZ}`;
  if (c.seed !== undefined) out += `@${c.seed}`;
  if (c.stickerId !== undefined) out += `~${c.stickerId}`;
  return out;
};

/** The item as ordered [name, value] pairs. The embed calls the catalog id `s`, the still calls it `id`. */
export function itemPairs(a, idName = 'id') {
  const pairs = [a.inspect ? ['inspect', a.inspect] : [idName, a.id]];
  if (a.wear !== undefined) pairs.push(['wear', a.wear]);
  if (a.seed !== undefined) pairs.push(['seed', a.seed]);
  if (a.stickers?.length) pairs.push(['st', a.stickers.map(stickerString).join(',')]);
  if (a.charm) pairs.push(['charm', charmString(a.charm)]);
  if (a.stattrak !== undefined) pairs.push(['stattrak', a.stattrak]);
  if (a.name !== undefined) pairs.push(['name', a.name]);
  return pairs;
}

const READABLE = new Set(['st', 'charm', 'primary', 'pistol', 'knife', 'gloves']);

export function query(pairs) {
  return pairs
    .map(([name, value]) => {
      let text = encodeURIComponent(String(value));
      if (READABLE.has(name.replace(/^(primary|pistol|knife)_/, ''))) text = text.replace(/%3A/g, ':').replace(/%2C/g, ',').replace(/%40/g, '@');
      return `${name}=${text}`;
    })
    .join('&');
}

export const BACKGROUNDS = [
  'steel', 'black', 'white', 'charcoal', 'ember', 'violet', 'rarity', 'transparent',
  'rarity-stock', 'rarity-consumer', 'rarity-industrial', 'rarity-milspec',
  'rarity-restricted', 'rarity-classified', 'rarity-covert', 'rarity-contraband',
];

// ---- results ---------------------------------------------------------------

export const text = (value) => ({ content: [{ type: 'text', text: value }] });
export const failure = (message) => ({ isError: true, content: [{ type: 'text', text: message }] });

const unwrap = (issues, base = []) => issues.flatMap((issue) => {
  const path = [...base, ...issue.path];
  const branch = issue.code === 'invalid_union'
    && issue.errors.find((errors) => errors.every((e) => e.path.length || e.code !== 'invalid_type'));
  return branch ? unwrap(branch, path) : [{ path, message: issue.message }];
});

export function zodMessage(error) {
  return unwrap(error.issues)
    .map((issue) => `${issue.path.length ? issue.path.join('.') : 'arguments'}: ${issue.message}`)
    .join('; ');
}

// ---- cache -----------------------------------------------------------------

/** Memoise an async loader for ttlMs. A failed load is dropped so the next call retries. */
export function cached(ctx, name, ttlMs, load) {
  const hit = ctx.cache.get(name);
  if (hit && ctx.now() - hit.at < ttlMs) return hit.value;
  const value = load().catch((error) => {
    if (ctx.cache.get(name)?.value === value) ctx.cache.delete(name);
    throw error;
  });
  ctx.cache.set(name, { at: ctx.now(), value });
  return value;
}
