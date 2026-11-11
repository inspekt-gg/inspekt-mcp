import { z } from 'zod';
import { fetchStatic } from '../api.js';
import { API, ToolError, cached, text } from '../lib.js';

const CATALOG_URL = `${API}/assets/skins.json`;
const SIX_HOURS = 6 * 60 * 60 * 1000;

const schema = z
  .strictObject({
    query: z.string().min(1).max(100).optional()
      .describe('Words from the name, such as "redline" or "ak redline".'),
    weapon: z.string().min(1).max(60).optional()
      .describe('Weapon, such as "AK-47", "ak47", "karambit" or "m4a4".'),
    limit: z.number().int().min(1).max(50).default(10).describe('Most rows to return, 1 to 50.'),
  })
  .superRefine((a, ctx) => {
    if (!a.query && !a.weapon) ctx.addIssue({ code: 'custom', message: 'send query, weapon or both' });
  });

const norm = (value) => String(value ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');

function load(ctx) {
  return cached(ctx, 'catalog', SIX_HOURS, async () => {
    const rows = await (await fetchStatic(ctx, CATALOG_URL, 60000)).json().catch(() => null);
    if (!Array.isArray(rows)) throw new ToolError('The catalog did not load. Try again shortly.');
    return rows.map((row) => {
      const [gun, finish] = String(row.name ?? '').split(' | ');
      return { row, full: norm(row.name), gun: norm(gun), weaponId: norm(row.weapon), finish: norm(finish ?? gun) };
    });
  });
}

async function handler(a, ctx) {
  const index = await load(ctx);
  const words = (a.query ?? '').toLowerCase().split(/\s+/).map(norm).filter(Boolean);
  const gun = norm(a.weapon);
  const hits = index.filter((e) =>
    words.every((w) => e.full.includes(w)) && (!gun || e.gun.includes(gun) || e.weaponId.includes(gun)));
  const whole = norm(a.query);
  const rank = (e) => (e.finish === whole ? 0 : e.finish.startsWith(whole) ? 1 : 2);
  hits.sort((x, y) => rank(x) - rank(y));
  const results = hits.slice(0, a.limit).map(({ row }) => ({
    id: row.id,
    name: row.name,
    weapon: String(row.weapon ?? '').replace(/^weapon_/, ''),
    itemIndex: row.itemIndex,
    paintKitIndex: row.paintKitIndex,
    wearRemapMin: row.wearRemapMin,
    wearRemapMax: row.wearRemapMax,
  }));
  return text(JSON.stringify({ matches: hits.length, returned: results.length, results }, null, 1));
}

export default {
  name: 'catalog_search',
  title: 'Search the skin catalog',
  description:
    'Use to find the catalog id of a skin before render_still or embed_snippet, or to read the float range a finish comes in. ' +
    'Matches finish name and weapon, ignoring case and punctuation ("ak redline", "AK-47", "m4a4 howl"). ' +
    'Each row has id (pass it as id), name, weapon, itemIndex, paintKitIndex and the float range wearRemapMin to wearRemapMax. ' +
    'No key needed. ' +
    'Example: {"query":"redline","weapon":"ak47"}',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  schema,
  handler,
};
