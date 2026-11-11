import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { runTool } from '../src/server.js';
import docs from '../src/tools/docs.js';
import { ctxWith, mockFetch, textOf } from '../test-support/mock.js';

// A small pack with the same heading shapes as https://inspekt.gg/docs/inspekt-for-agents.md,
// including a line that looks like a heading inside a code fence.
const PACK = `<!-- Generated -->

# Inspekt for AI agents

Intro.

## 1. What Inspekt is

Two surfaces.

## 2. Sign up and get a key

Open the dashboard.

## 3. The key and the origin allowlist

Origins are checked.

## 7. Render API

GET /api/still returns a webp.

### Request

\`\`\`http
GET /api/still?id=x
## not a heading
\`\`\`

#### Catalog ids

Every id is a row.

### Charms

\`charm\` hangs one charm.

#### Sticker Slab

Defindex 37.

### Views

Four views.

## 9. Error codes

Check the code field first.

## 12. Worked example: a marketplace listing page

One still per card.

## 13. Worked example: a server-side img

Build the URL.
`;

const ctx = () => ctxWith({ fetch: mockFetch(() => new Response(PACK, { status: 200 })) });
const read = (args, c = ctx()) => runTool(docs, args, c);

describe('docs', () => {
  test('returns the whole top-level section for a topic', async () => {
    const out = textOf(await read({ topic: 'render_api' }));
    assert.match(out, /^## 7\. Render API/);
    assert.ok(out.includes('GET /api/still returns a webp.'));
    assert.ok(out.includes('### Charms'));
    assert.ok(out.includes('## not a heading'), 'a fenced line stays in the body');
    assert.ok(!out.includes('Check the code field first.'), 'the next top-level section is left out');
  });

  test('a topic can join several sections', async () => {
    const keys = textOf(await read({ topic: 'keys' }));
    assert.ok(keys.includes('Open the dashboard.') && keys.includes('Origins are checked.'));
    assert.ok(!keys.includes('Two surfaces.'));
    const examples = textOf(await read({ topic: 'examples' }));
    assert.ok(examples.includes('One still per card.') && examples.includes('Build the URL.'));
  });

  test('section returns one heading and its children only', async () => {
    const out = textOf(await read({ topic: 'render_api', section: 'charms' }));
    assert.match(out, /^### Charms/);
    assert.ok(out.includes('#### Sticker Slab') && out.includes('Defindex 37.'));
    assert.ok(!out.includes('Four views.'));
    assert.ok(!out.includes('### Request'));
  });

  test('section is case-insensitive and can name a deeper heading', async () => {
    const out = textOf(await read({ topic: 'render_api', section: 'CATALOG IDS' }));
    assert.match(out, /^#### Catalog ids/);
    assert.ok(out.includes('Every id is a row.'));
    assert.ok(!out.includes('Defindex 37.'));
  });

  test('an unknown section lists the headings that exist', async () => {
    const result = await read({ topic: 'render_api', section: 'webhooks' });
    assert.equal(result.isError, true);
    assert.match(textOf(result), /Headings there: Request, Catalog ids, Charms, Sticker Slab, Views/);
  });

  test('fetches the pack from inspekt.gg once and caches it', async () => {
    const c = ctx();
    await read({ topic: 'overview' }, c);
    await read({ topic: 'errors' }, c);
    await read({ topic: 'render_api', section: 'views' }, c);
    assert.equal(c.fetch.calls.length, 1);
    assert.equal(c.fetch.calls[0].url, 'https://inspekt.gg/docs/inspekt-for-agents.md');
  });

  test('refetches after the cache expires', async () => {
    const c = ctx();
    let clock = 0;
    c.now = () => clock;
    await read({ topic: 'overview' }, c);
    clock = 59 * 60 * 1000;
    await read({ topic: 'overview' }, c);
    assert.equal(c.fetch.calls.length, 1);
    clock = 61 * 60 * 1000;
    await read({ topic: 'overview' }, c);
    assert.equal(c.fetch.calls.length, 2);
  });

  test('names a topic the pack lacks instead of returning nothing', async () => {
    const result = await read({ topic: 'plans' });
    assert.equal(result.isError, true);
    assert.match(textOf(result), /no section for plans/);
  });

  test('refuses a page that is not the pack and does not cache it', async () => {
    const fetch = mockFetch((url, init, n) => new Response(n === 1 ? '<html>maintenance</html>' : PACK, { status: 200 }));
    const c = ctxWith({ fetch });
    const first = await read({ topic: 'overview' }, c);
    assert.equal(first.isError, true);
    assert.match(textOf(first), /The agent pack did not load/);
    assert.ok(!(await read({ topic: 'overview' }, c)).isError);
  });

  test('reports an HTTP failure', async () => {
    const result = await read({ topic: 'overview' }, ctxWith({ fetch: mockFetch(() => new Response('no', { status: 500 })) }));
    assert.equal(result.isError, true);
    assert.match(textOf(result), /HTTP 500/);
  });

  const invalid = [
    [{}, /topic/],
    [{ topic: 'billing' }, /topic/],
    [{ topic: 'errors', section: '' }, /section/],
    [{ topic: 'errors', section: 'x'.repeat(81) }, /section/],
    [{ topic: 'errors', page: 2 }, /page/],
  ];
  for (const [args, pattern] of invalid) {
    test(`rejects ${JSON.stringify(args).slice(0, 60)}`, async () => {
      const c = ctx();
      const result = await read(args, c);
      assert.equal(result.isError, true);
      assert.match(textOf(result), pattern);
      assert.equal(c.fetch.calls.length, 0);
    });
  }
});
