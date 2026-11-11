import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ToolError, VERSION, failure, zodMessage } from './lib.js';
import catalogSearch from './tools/catalog-search.js';
import docs from './tools/docs.js';
import embedSnippet from './tools/embed-snippet.js';
import inventoryLookup from './tools/inventory-lookup.js';
import renderStill from './tools/render-still.js';

export const TOOLS = [renderStill, embedSnippet, inventoryLookup, catalogSearch, docs];

const INSTRUCTIONS = 'Call docs for exact bounds and after any refusal code.';

/** Validate, run and turn any failure into a tool error the model can act on. */
export async function runTool(tool, args, ctx) {
  const parsed = tool.schema.safeParse(args ?? {});
  if (!parsed.success) return failure(`Invalid arguments for ${tool.name}. ${zodMessage(parsed.error)}`);
  try {
    return await tool.handler(parsed.data, ctx);
  } catch (error) {
    if (error instanceof ToolError) return failure(error.message);
    return failure(`${tool.name} failed unexpectedly: ${error?.message ?? error}`);
  }
}

export function createServer({ env = process.env, fetch = globalThis.fetch, sleep } = {}) {
  const ctx = { env, fetch, sleep, cache: new Map(), now: Date.now };
  const server = new McpServer(
    { name: 'inspekt', title: 'inspekt.gg', version: VERSION, websiteUrl: 'https://inspekt.gg' },
    { instructions: INSTRUCTIONS },
  );
  for (const tool of TOOLS) {
    server.registerTool(
      tool.name,
      { title: tool.title, description: tool.description, inputSchema: tool.schema, annotations: tool.annotations },
      (args) => runTool(tool, args, ctx),
    );
  }
  return server;
}
