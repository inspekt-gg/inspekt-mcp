import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { apiGet, refused } from '../src/api.js';
import { ToolError } from '../src/lib.js';
import { SECRET, ctxWith, json, mockFetch } from '../test-support/mock.js';

const message = async (status, body, headers) => (await refused(json(status, body, headers))).message;

describe('refusal codes', () => {
  // Every access code in https://inspekt.gg/docs/errors, the status it comes with, and what the message must tell the caller.
  const codes = [
    ['key_required', 401, /Set INSPEKT_KEY/],
    ['key_unknown', 401, /Copy INSPEKT_KEY and INSPEKT_SECRET again/],
    ['key_disabled', 403, /hello@inspekt\.gg/],
    ['tenant_suspended', 403, /suspended/],
    ['plan_required', 402, /https:\/\/inspekt\.gg\/dashboard#plan/],
    ['not_in_plan', 402, /Hobby or Pro/],
    ['extension_only', 403, /Lens/],
    ['origin_not_allowed', 403, /Allowed origins/],
    ['origin_required', 403, /INSPEKT_SECRET/],
    ['token_required', 403, /Require tokens/],
    ['token_expired', 401, /Mint another/],
    ['token_invalid', 401, /Mint another/],
    ['secret_key_required', 403, /INSPEKT_SECRET/],
    ['quota_exceeded', 429, /monthly quota/],
    ['ip_daily_limit', 429, /00:00 UTC/],
    ['rate_limited', 429, /Wait and retry/],
    ['queue_full', 503, /queue is full/],
  ];
  for (const [code, status, pattern] of codes) {
    test(`${code} says what to change`, async () => {
      const text = await message(status, { error: 'server words', code, requestId: '0123456789ab' });
      assert.match(text, pattern);
      assert.match(text, new RegExp(`HTTP ${status}, code ${code}, request 0123456789ab`));
    });
  }

  test('quota_exceeded adds the usage and the server reset time', async () => {
    const text = await message(429, { error: 'Resets 2026-12-01T00:00:00Z.', code: 'quota_exceeded', limit: 10000, used: 10000 }, { 'retry-after': '86400' });
    assert.match(text, /Used 10000 of 10000/);
    assert.match(text, /Resets 2026-12-01T00:00:00Z/);
  });

  test('rate_limited adds the Retry-After seconds', async () => {
    assert.match(await message(429, { code: 'rate_limited' }, { 'retry-after': '4' }), /Retry in 4 s/);
  });

  test('a plain 400 passes the API message through', async () => {
    const text = await message(400, { error: 'wear must be 0..1', requestId: 'aaaaaaaaaaaa' });
    assert.match(text, /^The API refused the request: wear must be 0\.\.1 \(HTTP 400, request aaaaaaaaaaaa\)$/);
  });

  test('a server error suggests a retry', async () => {
    assert.match(await message(502, { error: 'still render failed' }, { 'retry-after': '10' }), /Retry in 10 s/);
    assert.match(await message(504, { error: 'timed out' }), /Retry in a moment/);
  });

  test('a body that is not JSON still produces a message', async () => {
    const text = (await refused(new Response('<html>Bad gateway</html>', { status: 502 }))).message;
    assert.match(text, /HTTP 502/);
  });

  test('returns a ToolError', async () => {
    assert.ok((await refused(json(401, { code: 'key_required' }))) instanceof ToolError);
  });
});

describe('apiGet', () => {
  test('sends the secret only in x-cs2-key and refuses redirects', async () => {
    const fetch = mockFetch(() => json(200, {}));
    await apiGet(ctxWith({ fetch }), 'https://inspekt.gg/api/inventory-lookup?steamid=1', { secret: SECRET });
    const { url, init } = fetch.calls[0];
    assert.ok(!url.includes(SECRET));
    assert.equal(init.headers['x-cs2-key'], SECRET);
    assert.equal(init.redirect, 'error');
    assert.match(init.headers['user-agent'], /^inspekt-mcp\//);
  });

  test('sends no key header when there is no secret', async () => {
    const fetch = mockFetch(() => json(200, {}));
    await apiGet(ctxWith({ fetch }), 'https://inspekt.gg/api/still?id=x');
    assert.equal('x-cs2-key' in fetch.calls[0].init.headers, false);
  });

  test('turns a timeout into a plain message', async () => {
    const fetch = async () => { throw Object.assign(new Error('The operation was aborted'), { name: 'TimeoutError' }); };
    await assert.rejects(
      apiGet(ctxWith({ fetch }), 'https://inspekt.gg/api/still?id=x', { timeoutMs: 5000 }),
      /no answer within 5 s/,
    );
  });
});
