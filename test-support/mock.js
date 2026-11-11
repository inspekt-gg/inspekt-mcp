// Shared test helpers. They sit outside test/ so that node --test does not run this file as a test.
// No test touches the network: ctx.fetch is always this mock.
export const KEY = 'cs2pk_0123456789abcdef0123456789abcdef';
export const SECRET = `cs2sk_${'f'.repeat(48)}`;

/** A fetch stand-in. `answer(url, init, callNumber)` returns a Response. Calls are kept on `.calls`. */
export function mockFetch(answer = () => json(200, {})) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return answer(String(url), init, calls.length);
  };
  fn.calls = calls;
  return fn;
}

export const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

export const bytes = (data, headers = {}) =>
  new Response(data, { status: 200, headers: { 'content-type': 'image/webp', ...headers } });

/** The context a tool handler receives, with no waiting in sleep. */
export function ctxWith({ env = {}, fetch = mockFetch(), sleep = async () => {} } = {}) {
  return { env, fetch, sleep, cache: new Map(), now: Date.now };
}

export const textOf = (result) => result.content.map((part) => part.text ?? '').join('\n');
