# Check expected-source coverage offline

From Sourcing signals, open **Source coverage** to compare two views of the same fixed fictional registry. Complete visibility describes the supplied snapshot slice only, not a complete market search. In a partial slice, an unseen expected source is not known missing. Review, late arrivals and future-excluded observations are distinct from confirmed facts and never establish a withdrawal.

The same reports are available without a browser:

```sh
npm run --silent sourcing:coverage
```

The example intentionally exits 3 because the fictional sources are not all fresh at the recorded cutoff. Exit 0 would mean only that the configured cohort was fresh within the complete supplied slice. The JSON includes the exact fixed UTC cutoff, registry-bound source IDs and evidence fingerprints, counts and classified reasons. Retrieval URLs, raw input, credentials and source notes are omitted. The command accepts no input, source URL, file or provider settings.

The evidence clock is publication and explicit availability, not the time a row was read again. A current hold is a reason to review; it does not make the last visible reference current. These checks are an offline fixture, not monitoring, publisher authentication, or market coverage.
