import { z } from 'zod';
import { fetchStatic } from '../api.js';
import { API, ToolError, cached, text } from '../lib.js';

const PACK_URL = `${API}/docs/inspekt-for-agents.md`;
const ONE_HOUR = 60 * 60 * 1000;

// Each topic picks the top-level sections ("## 7. Render API") of the agent pack by title.
const TOPICS = {
  overview: /^what inspekt is/i,
  keys: /^(sign up and get a key|the key and the origin allowlist)/i,
  quickstart: /^quickstart/i,
  embed: /^embed parameters/i,
  postmessage: /^postmessage api/i,
  render_api: /^render api/i,
  inventory_api: /^inventory api/i,
  errors: /^error codes/i,
  limits: /^limits and sla/i,
  plans: /^plans and quotas/i,
  examples: /^worked example/i,
  checklist: /^go live/i,
};

const schema = z.strictObject({
  topic: z.enum(Object.keys(TOPICS)).describe(
    'overview, keys (sign-up, key kinds, origin allowlist), quickstart, embed (parameters and loader), postmessage, render_api, inventory_api, errors (refusal codes), limits, plans, examples, checklist.',
  ),
  section: z.string().min(1).max(80).optional()
    .describe('Part of a heading inside the topic.'),
});

/** Split the pack into headed blocks. Lines inside code fences are never headings. */
function parse(markdown) {
  const blocks = [];
  let fenced = false;
  for (const line of markdown.split('\n')) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    const heading = !fenced && /^(#{2,4}) (.+?)\s*$/.exec(line);
    if (heading) blocks.push({ level: heading[1].length, title: heading[2], lines: [line] });
    else if (blocks.length) blocks[blocks.length - 1].lines.push(line);
  }
  return blocks;
}

function load(ctx) {
  return cached(ctx, 'pack', ONE_HOUR, async () => {
    const markdown = await (await fetchStatic(ctx, PACK_URL, 30000)).text();
    if (!/^# Inspekt for AI agents/m.test(markdown)) {
      throw new ToolError('The agent pack did not load. Try again shortly.');
    }
    return parse(markdown);
  });
}

/** The blocks of one top-level section, each as { level, title, lines }. */
function sectionsFor(blocks, pattern) {
  const picked = [];
  let inside = false;
  for (const block of blocks) {
    if (block.level === 2) inside = pattern.test(block.title.replace(/^\d+\.\s*/, ''));
    if (inside) picked.push(block);
  }
  return picked;
}

async function handler(a, ctx) {
  const blocks = sectionsFor(await load(ctx), TOPICS[a.topic]);
  if (!blocks.length) {
    throw new ToolError(`The agent pack has no section for ${a.topic}. Read ${PACK_URL} directly.`);
  }
  let chosen = blocks;
  if (a.section) {
    const wanted = a.section.toLowerCase();
    const start = blocks.findIndex((b) => b.level > 2 && b.title.toLowerCase().includes(wanted));
    if (start < 0) {
      const titles = blocks.filter((b) => b.level > 2).map((b) => b.title).join(', ');
      throw new ToolError(`No heading in ${a.topic} contains "${a.section}". Headings there: ${titles || 'none'}.`);
    }
    let end = start + 1;
    while (end < blocks.length && blocks[end].level > blocks[start].level) end += 1;
    chosen = blocks.slice(start, end);
  }
  return text(chosen.map((b) => b.lines.join('\n').trim()).join('\n\n'));
}

export default {
  name: 'docs',
  title: 'Read the inspekt agent pack',
  description:
    'Use when you need the exact rules: parameters and bounds, which key goes where, the origin allowlist, refusal codes, limits, plans or a worked example. ' +
    'Returns one topic of the inspekt agent pack. ' +
    'section narrows it to one heading, such as "charms" or "secret keys". ' +
    'Read errors after a refusal code, and keys before advising which key goes where. ' +
    'Example: {"topic":"render_api","section":"charms"}',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  schema,
  handler,
};
