# Independent sourcing performance check

This measures two local, synchronous operations over invented data:
`rankSourcingSignals` and the full `intakeSourcingPacket` path (provenance and
ranking together). It does not measure network, user-facing page latency,
analyst time, memory, or the quality of real sourcing decisions.

## Replay

Pin two trusted local checkouts. The benchmark imports their code directly;
never pass a downloaded or unreviewed checkout. The script writes no files and
makes no network requests.

```sh
git worktree add --detach ../buyout-perf-old 86149f0c6f1fa3d130d83086249757cc42b02b8f
git worktree add --detach ../buyout-perf-new <engine-candidate-commit>
node --expose-gc tests/fixtures/sourcing-perf-scorecard.ts ../buyout-perf-old ../buyout-perf-new 36
```

Run three fresh processes on the same available core if practical (on Linux
prefix the command with `taskset -c <core>`). Use the same Node version, keep
other work off the core where possible, and report regressions as well as wins.
Add `--parity-only` after the pair count for the untimed result check.

## Method and scope

- Fixed seed and cutoff; generated inputs are deeply frozen. Comparing the
  baseline and candidate's serialized outputs checks all fields, order,
  explanation text, review samples and counters, not just the winning companies.
  The scorecard separately asserts exact availability cutoffs, stale alias
  quarantine, the caps on triggers and source records, and rejected packet rows.
- The 100/1,000/10,000 observation mixed fixtures contain stale/future,
  duplicate, conflicting and malformed observations. The 10,000-row
  mostly-valid unique-instant case guards against improvements that only work
  when dates repeat. The review-heavy case requests 4,000 reviews to stress
  bounded sampling. The packet fixture contains 100 inline fictional sources
  and 1,000 observations, with one intentionally tampered source pin.
- Warm both versions with 12 calls per scenario, then time 36 pairs. Alternate
  baseline-first and candidate-first in the same process on identical inputs.
  Optionally exposed GC is run once after warmup and outside the timer. Timed
  spans exclude input generation, I/O and JSON serialization, but include
  runtime GC. Short cases average a batch of 11 calls (100 observations) or 3
  calls (1,000 observations and packet) per sample; the 10,000-row cases time
  each call. These p95s are percentiles of samples, not request-level p95s
  for the batched cases. The scorecard reports p50, p95 and full range.

## Results

Pinned candidate: engine commit `18e3e405317360baa52643a6a2ea51478f2ffc2c`,
source SHA-256
`513341eddf646978ff5734f458cd30d8e15efb66bfa9b8cb628aeff0a9f7edf4`.
The packet intake and provenance files were identical in the two checkouts.
Node v24.24.0, Linux x64, Intel Xeon Platinum 8573C, one pinned core on a shared
host. The benchmark passed all 80 independent byte-for-byte comparisons.

First 36-pair run, milliseconds per call:

| Synthetic case       | Before p50 | After p50 | Before p95 | After p95 |
| -------------------- | ---------: | --------: | ---------: | --------: |
| Mixed, 100           |       2.29 |      1.21 |      14.11 |      6.95 |
| Mixed, 1,000         |      22.93 |     11.53 |      79.01 |     47.42 |
| Mixed, 10,000        |     185.56 |     84.87 |     548.67 |    128.78 |
| Unique times, 10,000 |     220.60 |    200.56 |     424.32 |    374.67 |
| Review-heavy, 10,000 |     284.42 |    110.70 |     744.15 |    245.48 |
| Full packet, 1,000   |      45.04 |     29.20 |      92.18 |    169.84 |

The largest median wins were repeated or review-heavy engine inputs. The full
packet's median improved in this run but its p95 worsened; do not cite this as
a tail-latency improvement. Host scheduling and garbage collection can move the
tails substantially. An almost-all-unique timestamp fixture benefits much less
than the repeated-date mixes. No customer-facing latency or accuracy claims
follow from these synthetic measurements.

Variability across three independent 36-pair process runs (ranges of the run
percentiles, not pooled or request-level intervals):

| Synthetic case | Before p50 range | After p50 range | Before p95 range | After p95 range |
| --- | ---: | ---: | ---: | ---: | ---: |
| mixed-100 | 1.55–3.33 | 0.83–1.40 | 4.43–14.11 | 5.85–14.87 |
| mixed-1000 | 14.13–22.93 | 7.76–11.53 | 43.11–79.01 | 28.40–47.42 |
| mixed-10000 | 178.16–228.58 | 84.87–105.84 | 449.88–561.59 | 128.78–304.45 |
| unique-instants-10000 | 164.70–239.59 | 162.45–206.62 | 316.48–431.91 | 374.67–561.64 |
| review-heavy-10000 | 198.38–284.42 | 89.35–110.70 | 564.94–744.15 | 245.48–268.90 |
| packet-1000 | 25.91–45.03 | 18.02–29.20 | 44.21–92.18 | 32.20–169.84 |

The 10,000-row mixed median was lower by 50–54% across the three engine-only runs.
The smaller or unique-timestamp cases had noisier p95s, as did full packet
intake. These runs are a local synthetic timing check, not a production
service-level target.

### Combined engine and intake changes

The integration snapshot `71688fe80e212e7b8aa3d286578516022467ce0d`
keeps the engine hash above and also changes packet intake and provenance.
An independent 18-pair run on another pinned core on the same host passed all
80 scorecard comparisons. Separately, 246 exact differential packet checks
over the existing holdout and single-field mutations agreed on reports and
diagnostics, including embargoes, invalid locators and trusted host policy
(the host names are reserved fictional examples).

| Synthetic case       | Before p50 | After p50 | Before p95 | After p95 |
| -------------------- | ---------: | --------: | ---------: | --------: |
| Mixed, 100           |       4.13 |      2.35 |      18.11 |      6.92 |
| Mixed, 1,000         |      30.51 |     16.00 |     119.79 |     41.97 |
| Mixed, 10,000        |     255.61 |    159.88 |     929.30 |    803.15 |
| Unique times, 10,000 |     187.56 |    169.53 |     481.06 |    622.10 |
| Review-heavy, 10,000 |     255.09 |     98.09 |     506.45 |    130.26 |
| Full packet, 1,000   |      34.92 |     14.30 |      65.05 |     32.50 |

The packet number includes in-process intake and ranking, not CLI startup.
With 18 pairs, a nearest-rank p95 is the maximum sample; this run does not
establish a general packet or engine tail-latency improvement.
