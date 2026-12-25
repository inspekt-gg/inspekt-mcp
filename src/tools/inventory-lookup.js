import { z } from 'zod';
import { apiGet, refused } from '../api.js';
import { API, ToolError, query, secretKey, text } from '../lib.js';

const schema = z.strictObject({
  steamid: z.string().min(1).max(200).regex(/^[^\s"'`]+$/, 'no whitespace or quote characters')
    .describe('A SteamID64, a vanity profile name or a full profile URL.'),
  // 50 items stay under the 25,000-token tool result Claude Code accepts by default.
  limit: z.number().int().min(1).max(50).default(25)
    .describe('Items to return, 1 to 50.'),
});

async function handler(a, ctx) {
  const secret = secretKey(ctx.env, 'inventory_lookup');
  const res = await apiGet(ctx, `${API}/api/inventory-lookup?${query([['steamid', a.steamid]])}`, {
    secret,
    timeoutMs: 70000,
  });
  if (!res.ok) throw await refused(res);
  const body = await res.json().catch(() => null);
  if (!body || !Array.isArray(body.items)) {
    throw new ToolError('Unexpected response from the Inventory API. Try again in a minute. If it persists, email hello@inspekt.gg.');
  }
  const items = body.items.slice(0, a.limit);
  return text(
    JSON.stringify(
      {
        steamid: body.steamid,
        count: body.count,
        returned: items.length,
        cached: body.cached,
        ageMs: body.ageMs,
        items,
      },
      null,
      1,
    ),
  );
}

export default {
  name: 'inventory_lookup',
  title: 'Look up a public Steam inventory',
  description:
    'Use when you need the CS2 items in a public Steam inventory, given a SteamID64, a vanity name or a profile URL. ' +
    'Needs INSPEKT_SECRET and a plan or the 10-day trial. Returns the item count and up to limit items. ' +
    'Pass an item\'s inspect link as inspect to render_still or embed_snippet, or as a loadout pick to embed_snippet. ' +
    'Each lookup counts against the inventory quota, with 5 uncached lookups a minute per address. Reuse the answer. ' +
    'Example: {"steamid":"76561197960287930","limit":10}',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  schema,
  handler,
};
