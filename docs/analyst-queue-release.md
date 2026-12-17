# Offline analyst queue release check

Use a clean checkout with its locked dependencies installed:

```sh
npm ci
npm test -- tests/sourcing-analyst-queue-release.test.ts \
  tests/sourcing-analyst-queue-release-cli.test.ts
npm run --silent sourcing:analyst-queue
```

Package installation can require network access. These tests and the example run use only invented data and require no network, browser, account, provider, or credentials. They do not qualify a hosted route.

The default queue must keep the original rank order, score and evidence dates from the pinned packet. The CLI release check also pins the exact pre-queue default sourcing output before and after running the optional example. In the local acceptance test, an earlier bound Watch is due at the cutoff but its current view is empty and partial. The follow-up is held, and nothing is offered for discovery. The separate fictional example shows default rank and score before any optional selection. If diversification is not requested, discovery keeps the eligible default order and has no displacements. The alternate view may exclude a row for a stated sector cap, but every selected row retains its original rank, score, evidence basis and dates. If no eligible rows are visible, discovery stays empty instead of filling slots from held, future, historical, or unsupported inputs.

A follow-up is a local worklist item only after a separately recorded Watch decision, date, and exact scope/snapshot/evidence binding. A date at the stated cutoff is due; one millisecond later is upcoming. A date cannot create or refresh evidence, change an original score, label an opportunity new, authorize a notification, or schedule/send anything. A historical item can need review without becoming a current discovery suggestion. A missing row in a limited view is not proof of withdrawal or nonpublication.

This offline fixture is not a coverage, market, or deal-quality test. The independent frozen corpora evaluate the ranking/policy separately. Keep the optional view fixture-only if qualification is absent or fails; a passing CLI wiring check is not a reason to replace the default ranking. A keyboard/read path or hosted availability has not been verified by this runbook.
