# Changelog

## 0.2.0 (2026-12-26)

- `embed_snippet` takes `mode`, `sound`, `primary`, `pistol`, `knife` and `gloves`, so an embed can open in first person with a loadout. Each pick is `id`, `id:wear`, `id:wear:seed` or an inspect link. `primary`, `pistol` and `knife` also take an object with `inspect`, or with `id`, `wear`, `seed`, `stickers`, `charm`, `stattrak` and `name`. `gloves` also takes an object with `inspect`, or with `id`, `wear` and `seed`. All six need `controls` set to `full`. `mode` works on a free account and the other five need a plan or the 10-day trial.
- `inventory_lookup` returns an `inspect` link with each item. Pass it to `render_still` or `embed_snippet`.

## 0.1.2 (2026-12-21)

- A page on `localhost` or `127.0.0.1` needs no entry under Allowed origins. `embed_snippet` and the `origin_not_allowed` message say so.

## 0.1.1 (2026-12-06)

- The embed is free. A key from sign-up serves it with no card. `embed_snippet` marks the paid values: `plate_` and `pano_` scenes, `bg` transparent and `controls` full. On a free key they draw the default. Its example uses `bg_charcoal`.
- `render_still` and `inventory_lookup` say they need a plan or the 10-day trial.
- The `plan_required` message says the account is on the free tier and what needs a plan. The `quota_exceeded` message gives the free tier's reset, 00:00 UTC on the 1st.
- The README says what a free key covers.

## 0.1.0 (2026-11-09)

- `render_still` returns the `/api/still` URL and `<img>` tag for an inspect link or a catalog id. `include_image` adds the webp as an MCP image block.
- `embed_snippet` returns a `cs2embed.js` snippet, a raw iframe or a React component.
- `catalog_search` finds catalog ids and float ranges by name and weapon.
- `inventory_lookup` returns up to `limit` items from a public Steam inventory. Needs the secret key.
- `docs` returns a topic, or one heading inside it, from the agent pack.
- Each documented refusal code returns what to change.
