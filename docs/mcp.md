# Local Buyout Radar MCP server

Use Node 22.18 or newer. From a reviewed checkout:

```sh
npm --prefix tools/mcp ci --ignore-scripts
npm ci                     # Needed for the CLI parity test only.
npm --prefix tools/mcp test
```

For hosts that accept local MCP configuration, launch the Node executable directly
with the absolute path to the server. Keep stdout free for the MCP protocol;
do not use an npm script or shell wrapper as the host's command.

```json
{
  "mcpServers": {
    "buyout-radar": {
      "command": "node",
      "args": ["/absolute/path/to/Buyout-Radar/tools/mcp/server.mjs"]
    }
  }
}
```

Point the host at a full checkout, not a copy of `tools/mcp`. Use an absolute path
to Node if the host cannot find it. Installing the package needs npm access;
the running server uses only stdio and the checked-in sources. No database, LLM,
API keys, HTTP listener, writable cache or deployed site is required.

| Tool                 | Example input                                                                              | What it returns                                                                                                                                                                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_companies`     | `{"dataset":"public-filing","limit":3}`                                                    | The three bundled filing pilot IDs and FYs; the separate `demo` dataset lists the Aster Precision worked fixture. Limit is 1–10.                                                                                                              |
| `get_source`         | `{"dataset":"public-filing","companyId":"pilot-shanthi-gears","year":2026,"metric":"pat"}` | One raw reported value in its original unit plus the local manifest's source metadata. Missing observations return `not_found`, not a guessed value.                                                                                          |
| `run_research_brief` | `{"companyId":"fixture-disagreement","years":[2026],"metrics":["revenue"]}`                | The deterministic workflow used by the CLI, limited to synthetic fixtures and at most two distinct FYs and metrics. This fixture sends a conflicting amount to review without returning an amount. Use `fixture-foundry` for a matching cell. |

Source observations are bounded to FY2022–FY2026 and revenue or profit after tax.
`get_source` uses the checked-in filing pilot manifest or fictional demo manifest,
not the whole Radar screening universe. It does **not** re-download or re-check
filings: dates, PDF and printed page numbers, and the file fingerprint describe the
manifest snapshot. URLs are citations, not network actions. The workflow brief
runs with no filing loader and cannot access caller-supplied paths, raw files,
online sources, SQL, cloud records, or user notes. It returns a bounded stage trace,
not a deal endorsement or a model-generated answer.

### Synthetic sourcing snapshot

Call `list_sourcing_signals` with `{"limit":3}` (optional, 1–10, default 5).
It always uses the checked-in fictional sourcing catalog and its fixed
point-in-time cutoff and recency window. The response carries that cutoff, the
original event, publication and availability dates, evidence fingerprints and
confidence labels. Conflicting reports appear separately for review; duplicate
sources do not add confidence. Stale and not-yet-available reports do not enter
the ranking. The server checks cited fixture fingerprints before returning them.

The caller cannot supply a catalog, company search, path, URL, date or credentials.
These examples are not leads, claims that a company is for sale, live filings, deal
predictions or investment recommendations. There is no outreach or write function.

The tests compare identical fixture and disagreement results from the CLI and MCP. They launch the server as a child process over stdio using the pinned
[official MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/serving/stdio.md).
They cover current SDK discovery, legacy initialization, both evidence namespaces,
malformed IDs and fields, and the workflow's answer, review and abstention.
The test server is denied network, file writes and process spawning. Tool results
are historical research or fictional examples, not live prices, audited returns,
or investment recommendations.
