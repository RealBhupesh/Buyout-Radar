# Saved HTML: offline release acceptance

This check starts from the exact saved bytes of a whole, fictional page. It does
not download the page, open its links, run scripts, interpret a release as a
deal signal, or write to a database. The supported input is a bounded UTF-8
JSON capture supplied on standard input.

## Reproduce the approved example

Use a clean checkout with Node 24. The initial lockfile install needs a package
registry or a populated npm cache; the parser and release check run without any
provider account, credentials, browser, or network access.

```sh
npm ci
npm test -- tests/corporate-html-release-cli.test.ts
npm run --silent sourcing:parse-html -- \
  --allow-host=issuer.invalid \
  --expect-sha256=b83c5a5ebd07da44535538a91f890dedf78f6d7e31fa1d25499a3876084490ef \
  < tests/fixtures/acceptance-corporate-release.json
```

The reserved domain is a source label for this fixture, not a destination to
open. The example's expected pin is for the checked-in JSON file, including its
formatting and final newline. For a real reviewed capture, record the digest
when you approve it and keep that pin separate. Do not compute a replacement
pin from an incoming file you are trying to verify.

## Release gates

- A parsed report exits **0** and preserves the exact input receipt, the original
  HTML fingerprint, and the canonical excerpt fingerprint with its source
  locator. Repeat the same input with the same options and compare stdout bytes.
  The three hashes answer different questions and are not interchangeable.
- Exit **3** needs review: read the warnings and inspect the original capture
  yourself. Missing date and missing unambiguous release container are review
  conditions, not evidence that a business took an action. Do not promote a
  partial result to the evidence queue automatically.
- Exit **2** rejects an invalid request, a disallowed host, or a wrong input pin.
  A pin mismatch must not carry extracted facts or passages. An unexpected
  execution error exits **1**, not success.
- The acceptance subprocess clears the ambient environment and forbids network
  and filesystem writes. The result is a local extraction, not issuer
  authentication, independent review, historical availability verification,
  runtime hosting proof, or authorization to use the source in another system.
- Keep saved customer captures, raw commercial documents, credentials and
  provider payloads out of Git and public fixtures. If a page needs JavaScript
  rendering, login or interpretation outside the supported structure, record
  the missing evidence for a human instead of weakening the guard.
