import { z } from 'zod';
import { apiGet, refused } from '../api.js';
import {
  API, BACKGROUNDS, ToolError, checkItem, itemPairs, itemShape, publishableKey, query, secretKey,
} from '../lib.js';

const schema = z
  .strictObject({
    ...itemShape,
    view: z.enum(['hero', 'front', 'back', 'top']).optional()
      .describe('Camera. hero (default) is the inventory icon angle, front is square-on for listing rows.'),
    bg: z.enum(BACKGROUNDS).optional()
      .describe('Background. steel is the default, rarity is the item tier plate, transparent keeps alpha.'),
    light: z.enum(['icon', 'inspect']).optional().describe('Lighting. Defaults by view.'),
    width: z.number().int().min(160).max(2560).optional()
      .describe('Pixels, 160 to 2560. Default 1200. Above 1600 needs a key on a plan and counts extra renders.'),
    height: z.number().int().min(160).max(2560).optional()
      .describe('Pixels, 160 to 2560. Default 630. Above 1600 needs a key on a plan and counts extra renders.'),
    include_image: z.boolean().default(false)
      .describe('Also return the picture as an image block. Needs INSPEKT_SECRET and counts as one render.'),
  })
  .superRefine(checkItem);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function handler(a, ctx) {
  const { key, placeholder } = publishableKey(ctx.env);
  const picture = [];
  if (a.view) picture.push(['view', a.view]);
  if (a.bg) picture.push(['bg', a.bg]);
  if (a.light) picture.push(['light', a.light]);
  if (a.width) picture.push(['w', a.width]);
  if (a.height) picture.push(['h', a.height]);

  const pairs = [...itemPairs(a, 'id'), ...picture];
  const url = `${API}/api/still?${query([...pairs, ['key', key]])}`;
  const size = a.width && a.height ? ` width="${a.width}" height="${a.height}"` : '';
  const lines = [
    `Still URL: ${url}`,
    `As an image: <img src="${url}"${size} referrerpolicy="strict-origin" alt="CS2 skin">`,
    'The first load of a new picture can take up to 95 seconds. Register the page origin under Allowed origins at https://inspekt.gg/dashboard.',
  ];
  if (placeholder) {
    lines.push('INSPEKT_KEY is not set. Replace cs2pk_your_key_here with the publishable key from https://inspekt.gg/dashboard.');
  }
  const content = [];

  if (a.include_image) {
    const secret = secretKey(ctx.env, 'include_image');
    const fetchUrl = `${API}/api/still?${query(pairs)}`;
    const sleeper = ctx.sleep ?? sleep;
    let res;
    for (let attempt = 1; ; attempt += 1) {
      res = await apiGet(ctx, fetchUrl, {
        secret,
        accept: 'application/json, image/webp;q=0.9',
        timeoutMs: 100000,
      });
      if (res.status !== 202 || attempt === 3) break;
      await sleeper(Math.min(Number(res.headers.get('retry-after')) || 3, 10) * 1000);
    }
    if (res.status === 202) {
      throw new ToolError('The render queue is busy. Call render_still again in a few seconds.');
    }
    if (!res.ok) throw await refused(res);
    const type = (res.headers.get('content-type') ?? '').split(';')[0];
    if (!type.startsWith('image/')) throw new ToolError(`The API answered with ${type || 'no content type'} instead of an image.`);
    const bytes = Buffer.from(await res.arrayBuffer());
    const notes = res.headers.get('x-cs2-notes');
    // A still larger than 1600 x 1600 counts several renders and says how many in x-cs2-units.
    const units = res.headers.get('x-cs2-counted') === '1' ? Number(res.headers.get('x-cs2-units') ?? 1) : 0;
    lines.push(
      `Counted as ${['no render', 'one render'][units] ?? `${units} renders`} (request ${res.headers.get('x-request-id') ?? 'unknown'}).`,
    );
    if (notes) lines.push(`The API notes: ${notes}`);
    content.push({ type: 'image', data: bytes.toString('base64'), mimeType: type });
  }

  return { content: [{ type: 'text', text: lines.join('\n') }, ...content] };
}

export default {
  name: 'render_still',
  title: 'Render a CS2 skin still',
  description:
    'Use when you need a picture of one CS2 item at an exact float, pattern seed, stickers, charm, StatTrak count and name tag. ' +
    'Name the item with a Steam inspect link or with a catalog id from catalog_search. ' +
    'Returns the /api/still webp URL and an img tag. A still needs a plan or the 10-day trial; a free key gets 402 plan_required. ' +
    'include_image: true also returns the picture; it needs INSPEKT_SECRET and counts as one render. ' +
    'Steam Market and inventory links (ending S...A...D... or M...A...D...) are refused; use id instead. ' +
    'For the live 3D viewer use embed_snippet. ' +
    'Example: {"id":"ak47_cu_ak47_cobra_gen","wear":0.24,"seed":661,"view":"front","bg":"rarity","width":640,"height":400}',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  schema,
  handler,
};
