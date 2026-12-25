#!/usr/bin/env node
// Launches the TypeScript server from any working directory: MCP hosts start
// `node /absolute/path/packages/mcp/bin.mjs`. stdout carries only the protocol.
import { register } from "tsx/esm/api";

register();
await import("./src/stdio.ts");
