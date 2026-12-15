#!/usr/bin/env node
import { runCli } from './cli-core.js';

const code = await runCli(
  process.argv.slice(2),
  {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text)
  },
  async () => {
    const { startStdioServer } = await import('./mcp-server.js');
    await startStdioServer();
  }
);
process.exitCode = code;
