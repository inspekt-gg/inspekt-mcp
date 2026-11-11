#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { VERSION } from './lib.js';
import { createServer } from './server.js';

// stdout carries the protocol, so anything for a human goes to stderr.
const server = createServer();
await server.connect(new StdioServerTransport());
console.error(`inspekt-mcp ${VERSION} ready on stdio`);
