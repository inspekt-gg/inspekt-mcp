# Changelog

## 0.1.0 (2026-11-09)

- `render_still` returns the `/api/still` URL and `<img>` tag for an inspect link or a catalog id. `include_image` adds the webp as an MCP image block.
- `embed_snippet` returns a `cs2embed.js` snippet, a raw iframe or a React component.
- `catalog_search` finds catalog ids and float ranges by name and weapon.
- `inventory_lookup` returns up to `limit` items from a public Steam inventory. Needs the secret key.
- `docs` returns a topic, or one heading inside it, from the agent pack.
- Each documented refusal code returns what to change.
