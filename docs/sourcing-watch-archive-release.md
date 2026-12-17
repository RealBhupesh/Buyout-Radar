# Pinned watch archive: offline release check

This check covers one explicitly authorized watch resolved against one retained prior snapshot. It does not combine historical watches into a queue, allocate a five-slot attention budget across artifacts, or mount a CLI, upload route or scheduler. It uses only invented records from the repository's bundled sourcing packet.

```sh
npm ci
npm test -- tests/sourcing-watch-archive.test.ts \
  tests/sourcing-watch-archive-release.test.ts
npm run typecheck
```

## Independent expectation and exact clocks

- Keep the expected schema, scope, prior snapshot ID, policy version and SHA-256 in the trusted local manifest. It must be held separately from the archive bytes and the caller's Watch. Do not calculate a new expected pin from bytes arriving with the request or substitute a nearby snapshot. Compact v1 UTF-8 JSON must match the stored archive byte for byte; reformatting or adding a line ending changes the digest. A deliberate fixture update needs a newly reviewed manifest.
- Keep the prior cutoff, the date the archive was recorded, the explicit Watch authorization, the due date and the current review cutoff separate. The artifact must be retained and already known at authorization. Validate scope, the exact event and source fingerprint, and comparable complete supplied coverage. A missing, ambiguous, unmatched or revoked artifact is not a prompt to pick a different prior.
- Resolve the two fixture watches independently at **09:00 UTC on December 18, 2026**. One is due at cutoff; the other is upcoming by one millisecond. Advancing the stated cutoff makes the second due without re-reading or renewing its old evidence. Both remain historical-only. Dropping one required artifact gives a bounded missing-archive hold without showing its event or source identifiers. A missing observation in a compatible supplied view is not a withdrawal.

## What may leave the check

The local success projection can identify the scoped prior and current snapshots, timing, event/source IDs and pinned fingerprints. It must not copy the raw archive, URL, excerpt, private locator or arbitrary caller fields. A hold is a safe reason and no watch binding. Neither outcome verifies a publisher, estimates market coverage, approves a deal, or creates a real-mode artifact. Do not enable an aggregate queue, alert, live retrieval or externally shared report on this test's authority.
