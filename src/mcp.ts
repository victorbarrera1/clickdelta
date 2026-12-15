#!/usr/bin/env node
import { startStdioServer } from './mcp-server.js';

try {
  await startStdioServer();
} catch (error) {
  process.stderr.write(`[clickdelta-mcp] fatal: ${(error as Error).message}\n`);
  process.exitCode = 4;
}
