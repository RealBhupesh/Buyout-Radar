# Sourcing performance, offline first

Baseline: public packet PR commit `911d0ad29595403eff35ff6a130e2de58b683d6b`,
tree `4e43249848417298baae9f6e4ec9808bb39d0b48`. All ranking and packet data
benchmarks use fictional fixtures, fixed cutoffs, no service credentials and
no network. A shorter local operation is not measured analyst speed, live
market coverage, or a hosting latency target.

## What changed

| Surface                                      | Repeated measurement or fixed evidence                                                                                                                                                                                                                                |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mixed 10,000-observation engine workload     | On the independent local alternating harness, median 185.6→84.9 ms and 228.6→105.8 ms across two reps. Review-heavy fixtures also improved.                                                                                                                           |
| Unique-timestamp 10,000-observation workload | Median improvement was smaller, about 9–14% in those reps. It is not interchangeable with the mixed result. Reports were byte-identical on 80 independent parity cases.                                                                                               |
| Near-cap packet source checks                | Local paired CPU median on synthetic 100-source/1,000-observation fixture: 39.3→28.1 ms in the focused verifier test. The filing-style fixture saw a smaller change (42.1→39.8 ms). Neither is a packet-tail claim.                                                   |
| Fresh packet CLI process                     | In two local alternating Node 24 runs with warm filesystem, median 994.7→495.5 ms and 723.1→518.2 ms. The same pinned fixture produced identical JSON and the same review exit code. The gains are startup overhead, not faster data acquisition.                     |
| Browser install in CI                        | The suite uses the pinned headless shell. It skips the otherwise unused 167.3 MiB headed download; source, database, MCP and browser gates remain. Overall CI duration varies by runner.                                                                              |
| Readability and review navigation            | Direct in-page links make the conflict review reachable from the initial viewport without JavaScript. The tested focus outline contrast rose from 2.31:1 to 13.90:1; compressed-equivalent HTML grew by 174 bytes and encoded JS was unchanged. No paint-speed claim. |

The ranker reuses bounded normalized-date and witness work and builds detailed
evidence only where needed. Packet intake snapshots the operator’s policy once
and avoids repeating successful checks. The CLI uses native TypeScript
where available, otherwise the existing locked tsx loader. Node 22.24 and
Node 24.24 were checked locally, including an explicitly disabled-native
compatibility run with unchanged output.

## Reproduce the dump and benchmark

```sh
npm ci
npm run --silent sourcing:packet < docs/examples/sourcing-packet.json
node scripts/bench-packet-startup.mjs
node tests/bench-sourcing.mjs 911d0ad29595403eff35ff6a130e2de58b683d6b
```

The bundle intentionally returns review code 3 for an unresolved conflict.
The CLI startup scorecard alternates two fresh child processes with the same
fictional packet, matches stdout byte-for-byte and compares identical exit
behavior. The engine harness compares full output against the checked-in Git
baseline; the [independent evaluation](sourcing-performance-evaluation.md)
documents workloads, parity and noisy tail behavior.

## Hosting is separate

The offline path is fully usable without deployment or provider accounts.
For future real data, the owner would separately supply an authorized export
in the [packet format](sourcing-packet.md), exact approved domains and
immutable source references, and the true first-available timestamps. Scope
and publication should be reviewed before anything is wired to a hosted
feed. No provider configuration, credentials or live data is needed here.
