import {
  parseCorporateHtml,
  type CorporateFact,
  type CorporateHtmlInput,
  type CorporatePassage,
} from "./corporate-html.ts";
import {
  validatePacketSource,
  type PacketSource,
  type PacketSourceError,
} from "./packet-provenance.ts";

type WitnessIssue =
  | PacketSourceError
  | "capture-review-required"
  | "wrong-capture-fingerprint"
  | "explicit-publication-time-required"
  | "witness-unavailable";

type WitnessResult =
  | {
      status: "blocked";
      issue: WitnessIssue;
    }
  | {
      status: "needs-event-review";
      source: PacketSource;
      evidence: {
        captureSha256: string;
        capturedOn: string | null;
        locator: CorporateFact["locator"] | CorporatePassage["locator"];
      };
      boundary: string;
    };

/**
 * A reader can explicitly choose one citation only after source review.
 * There is still no event, availability claim, opportunity or approved packet.
 */
export function prepareCorporatePacketWitness(
  input: CorporateHtmlInput,
  selection: { kind: "fact" | "passage"; index: number },
  policy: {
    sourceId: string;
    evidenceKind: "primary" | "secondary";
    expectedCaptureSha256: string;
    allowedHosts: readonly string[];
  },
): WitnessResult {
  // Re-parse the actual capture; a saved/exported JSON report is not a trust
  // token and might be edited without changing its claimed capture digest.
  const report = parseCorporateHtml(input, {
    allowedHosts: policy.allowedHosts,
  });
  if (report.status !== "parsed" || !report.source)
    return { status: "blocked", issue: "capture-review-required" };
  if (
    !/^[a-f0-9]{64}$/.test(policy.expectedCaptureSha256) ||
    report.source.sha256 !== policy.expectedCaptureSha256
  )
    return { status: "blocked", issue: "wrong-capture-fingerprint" };
  if (!report.source.publishedAt)
    return { status: "blocked", issue: "explicit-publication-time-required" };
  const list =
    selection.kind === "fact"
      ? report.facts
      : selection.kind === "passage"
        ? report.passages
        : [];
  const witness =
    Number.isSafeInteger(selection.index) && selection.index >= 0
      ? list[selection.index]
      : undefined;
  if (
    !witness ||
    witness.source.sha256 !== report.source.sha256 ||
    witness.source.url !== report.source.url
  )
    return { status: "blocked", issue: "witness-unavailable" };
  const checked = validatePacketSource(
    {
      sourceId: policy.sourceId,
      kind: policy.evidenceKind,
      title: report.source.title,
      url: report.source.url,
      excerpt: witness.excerpt,
      sha256: witness.excerptSha256,
      publishedOn: report.source.publishedAt,
    },
    { mode: "filing", allowedHosts: policy.allowedHosts },
  );
  if (!checked.ok) return { status: "blocked", issue: checked.reason };
  return {
    status: "needs-event-review",
    source: checked.source,
    evidence: {
      captureSha256: report.source.sha256,
      capturedOn: report.source.fetchedOn,
      locator: witness.locator,
    },
    boundary:
      "Selected evidence only. A human must decide whether an event occurred and independently supply its scope, identity and availability. Capture and publication times are not availability.",
  };
}
