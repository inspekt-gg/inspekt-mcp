import { ToolError, VERSION } from './lib.js';

const DASHBOARD = 'https://inspekt.gg/dashboard';

// What to change for each documented refusal code (https://inspekt.gg/docs/errors).
const FIX = {
  key_required: `Set INSPEKT_KEY (cs2pk_) and INSPEKT_SECRET (cs2sk_) in this MCP server's env, both from ${DASHBOARD}. A secret key needs a plan or the 10-day trial.`,
  key_unknown: `Unknown key. Copy INSPEKT_KEY and INSPEKT_SECRET again from ${DASHBOARD}.`,
  key_disabled: 'The key is disabled. Email hello@inspekt.gg if that is unexpected.',
  tenant_suspended: 'The account is suspended. Email hello@inspekt.gg.',
  plan_required: 'This account is on the free tier. Stills, inventory lookups, secret keys and tokens need a plan or the 10-day trial, which needs a card. The embed works on the free tier. Start the trial or subscribe at https://inspekt.gg/dashboard#plan.',
  not_in_plan: `The plan does not cover this request, for example a Lens key on the Inventory API. Move to Hobby or Pro in ${DASHBOARD}.`,
  extension_only: 'A Lens key works only inside the Inspekt Lens extension. Use a Hobby or Pro key for this tool.',
  origin_not_allowed: `The origin is not registered for the key. Add it under Allowed origins in ${DASHBOARD}. Scheme and port count: http://shop.example and https://shop.example are separate entries. A page on localhost or 127.0.0.1 needs no entry.`,
  origin_required: 'No Origin or Referer was sent. From this machine, use INSPEKT_SECRET. In a page, put referrerpolicy="strict-origin" on the <img> or <iframe>.',
  token_required: 'Require tokens is on for this account. Send a token minted with the secret key (POST /api/token), or turn Require tokens off in the dashboard.',
  token_expired: 'The token has expired. Mint another with the secret key.',
  token_invalid: 'Invalid token. Mint another with the secret key.',
  secret_key_required: 'Only the secret key (cs2sk_) can do this. Set INSPEKT_SECRET.',
  quota_exceeded: `The monthly quota for this kind of request is spent. On a paid plan it resets when the billing period renews. On the free tier it resets at 00:00 UTC on the 1st. Move up a plan in ${DASHBOARD} to raise it.`,
  ip_daily_limit: `This address reached the key's daily limit for this kind of request. It resets at 00:00 UTC. Raise or turn off the limit in ${DASHBOARD}.`,
  rate_limited: 'Too many requests for the plan. Wait and retry.',
  queue_full: 'The render queue is full. Wait and retry.',
};

const RETRY_CODES = new Set(['quota_exceeded', 'ip_daily_limit', 'rate_limited', 'queue_full']);

async function readBody(res) {
  const raw = await res.text();
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return { error: raw.slice(0, 300) };
  }
}

/** Turn a non-2xx API response into a ToolError that says what to change. */
export async function refused(res) {
  const body = await readBody(res);
  const code = body.code;
  const requestId = body.requestId ?? res.headers.get('x-request-id');
  const retry = Number(res.headers.get('retry-after'));
  const tags = [`HTTP ${res.status}`, code && `code ${code}`, requestId && `request ${requestId}`].filter(Boolean);

  let message;
  if (code && FIX[code]) {
    message = FIX[code];
    if (code === 'quota_exceeded' && body.limit !== undefined) message += ` Used ${body.used} of ${body.limit}.`;
    if (code === 'quota_exceeded' && body.error) message += ` The API says: ${body.error}`;
    if (RETRY_CODES.has(code) && retry > 0 && code !== 'quota_exceeded') message += ` Retry in ${retry} s.`;
  } else {
    message = body.error ? `The API refused the request: ${body.error}` : `The API answered HTTP ${res.status}.`;
    if (res.status >= 500 || res.status === 429) {
      message += retry > 0 ? ` Retry in ${retry} s.` : ' Retry in a moment.';
    }
  }
  return new ToolError(`${message} (${tags.join(', ')})`);
}

function unreachable(error, url, timeoutMs) {
  const why = error?.name === 'TimeoutError' ? `no answer within ${timeoutMs / 1000} s` : error?.message ?? String(error);
  return new ToolError(`Could not reach ${new URL(url).host}: ${why}. Check the network and try again.`);
}

/**
 * GET an /api/ URL. The secret key travels only here, in the x-cs2-key header, and a redirect is
 * an error so the header cannot follow one to another host.
 */
export async function apiGet(ctx, url, { secret, accept = 'application/json', timeoutMs = 30000 } = {}) {
  const headers = { accept, 'user-agent': `inspekt-mcp/${VERSION}` };
  if (secret) headers['x-cs2-key'] = secret;
  try {
    return await ctx.fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    throw unreachable(error, url, timeoutMs);
  }
}

/** GET a public file (the catalog, the docs). No key is sent. */
export async function fetchStatic(ctx, url, timeoutMs = 30000) {
  let res;
  try {
    res = await ctx.fetch(url, { headers: { 'user-agent': `inspekt-mcp/${VERSION}` }, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    throw unreachable(error, url, timeoutMs);
  }
  if (!res.ok) throw new ToolError(`${new URL(url).host} answered HTTP ${res.status} for ${new URL(url).pathname}. Try again shortly.`);
  return res;
}
