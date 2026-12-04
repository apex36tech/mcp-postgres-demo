#!/usr/bin/env node
/** stdio transport, for Claude Desktop, Claude Code and Cursor on your own machine. */
process.env.MCP_TRANSPORT = "stdio";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { bootstrap } from "../bootstrap.js";
import { buildServer } from "../server.js";

const ctx = await bootstrap();
const server = buildServer(ctx);
await server.connect(new StdioServerTransport());
process.stderr.write("mcp-postgres-demo: ready on stdio (read only)\n");
