import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { KEY } from '../test-support/mock.js';

// Starts the real server as a child process, the way an MCP client does, and speaks the protocol to it.
test('the server starts over stdio, lists its five tools and answers a call', async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('../src/index.js', import.meta.url))],
    env: { INSPEKT_KEY: KEY },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'smoke-test', version: '0.0.0' });
  try {
    await client.connect(transport);

    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), ['catalog_search', 'docs', 'embed_snippet', 'inventory_lookup', 'render_still']);
    for (const tool of tools) {
      assert.ok(tool.description.length > 100, `${tool.name} has a description`);
      assert.equal(tool.inputSchema.type, 'object');
      assert.equal(tool.inputSchema.additionalProperties, false, `${tool.name} rejects unknown arguments`);
      assert.equal(tool.annotations.readOnlyHint, true);
    }
    assert.deepEqual(tools.find((t) => t.name === 'docs').inputSchema.required, ['topic']);
    assert.deepEqual(tools.find((t) => t.name === 'inventory_lookup').inputSchema.required, ['steamid']);

    const snippetSchema = JSON.stringify(tools.find((t) => t.name === 'embed_snippet').inputSchema);
    assert.ok(snippetSchema.length < 8500, `embed_snippet input schema is ${snippetSchema.length} characters`);
    assert.doesNotMatch(snippetSchema, /\$ref/);

    const refused = await client.callTool({ name: 'embed_snippet', arguments: { id: 'x', controls: 'full', knife: { id: 'a', stattrak: -1 } } });
    assert.equal(refused.isError, true);
    assert.match(refused.content[0].text, /expected number to be >=0/);
    assert.match(refused.content[0].text, /stattrak/);

    // embed_snippet and render_still build text from arguments and send no request, so they are safe to call here.
    const embed = await client.callTool({ name: 'embed_snippet', arguments: { id: 'ak47_cu_ak47_cobra_gen' } });
    assert.ok(!embed.isError);
    assert.ok(embed.content[0].text.includes(`key: '${KEY}'`));

    const still = await client.callTool({ name: 'render_still', arguments: { id: 'ak47_cu_ak47_cobra_gen', wear: 2 } });
    assert.equal(still.isError, true);
    assert.match(still.content[0].text, /wear/);
  } finally {
    await client.close();
  }
});
