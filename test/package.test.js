import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { TOOLS } from '../src/server.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'));

test('package.json and server.json agree and point at real files', () => {
  const pkg = read('package.json');
  const server = read('server.json');
  assert.equal(pkg.name, '@inspekt-gg/mcp');
  assert.equal(server.name, pkg.mcpName);
  assert.equal(server.version, pkg.version);
  assert.equal(server.packages[0].identifier, pkg.name);
  assert.equal(server.packages[0].version, pkg.version);
  assert.equal(pkg.repository.url, `git+${server.repository.url}.git`);
  assert.ok(existsSync(new URL(`../${pkg.bin['inspekt-mcp']}`, import.meta.url)));
  assert.match(readFileSync(new URL('../src/index.js', import.meta.url), 'utf8'), /^#!\/usr\/bin\/env node\n/);
  assert.ok(server.description.length <= 100, 'the registry caps the description at 100 characters');
});

test('server.json lists the two environment variables, the secret one marked secret', () => {
  const vars = Object.fromEntries(read('server.json').packages[0].environmentVariables.map((v) => [v.name, v]));
  assert.deepEqual(Object.keys(vars).sort(), ['INSPEKT_KEY', 'INSPEKT_SECRET']);
  assert.equal(vars.INSPEKT_KEY.isRequired, true);
  assert.equal(vars.INSPEKT_SECRET.isSecret, true);
});

test('each tool description ends with an example call its schema accepts', () => {
  for (const tool of TOOLS) {
    const example = /Example: (\{.*\})$/.exec(tool.description);
    assert.ok(example, `${tool.name} has an example`);
    const parsed = tool.schema.safeParse(JSON.parse(example[1]));
    assert.ok(parsed.success, `${tool.name}: ${parsed.error?.message}`);
  }
});
