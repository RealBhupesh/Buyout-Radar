#!/usr/bin/env -S npx tsx
/** Serves Buyout Radar over stdio: `npm run mcp`. */
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer } from "./server";

serveStdio(createServer);
// stdout carries the protocol; diagnostics go to stderr.
console.error("buyout-radar-mcp-server running on stdio");
