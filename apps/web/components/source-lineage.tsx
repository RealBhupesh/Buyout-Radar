import type { assessEvidenceLineage } from "../../../pipeline/sourcing/evidence-lineage";

type Lineage = ReturnType<typeof assessEvidenceLineage>;

type Description = { label: string; nextStep: string };

const unknown: Description = {
  label: "Lineage unknown",
  nextStep:
    "Find the source record and exact evidence reference before relying on it.",
};
const held: Description = {
  label: "Lineage held",
  nextStep:
    "Resolve the evidence record or matching problem before using this exhibit.",
};

function describe({ status, reason, origin }: Lineage): Description {
  if (status === "held") {
    switch (reason) {
      case "lineage-missing":
        return unknown;
      case "independent-verification-unavailable":
        return {
          label: held.label,
          nextStep:
            "Get independent evidence review before using this in a real pilot.",
        };
      case "lineage-binding-mismatch":
        return {
          label: held.label,
          nextStep:
            "Compare the evidence fingerprint and dates with the expected local record.",
        };
      case "after-cutoff":
        return {
          label: held.label,
          nextStep:
            "Review a later cutoff separately. Do not backdate availability.",
        };
      default:
        return held;
    }
  }
  if (status !== "offline-review-only") return held;
  switch (origin) {
    case "synthetic-fixture":
      return {
        label: "Fictional fixture",
        nextStep:
          "Use this example to test the workflow, not to draw conclusions about an issuer.",
      };
    case "offline-replay":
      return {
        label: "Offline replay",
        nextStep:
          "Inspect the saved capture and its paired receipt before relying on the exhibit.",
      };
    case "operator-artifact":
      return {
        label: "Explicitly supplied artifact",
        nextStep:
          "Compare the supplied artifact and its stated reference with the original before relying on the exhibit.",
      };
    default:
      return unknown;
  }
}

/** Receives only the validated result from the offline lineage boundary. */
export function SourceLineage({ lineage }: { lineage: Lineage }) {
  const { label, nextStep } = describe(lineage);
  return (
    <div role="group" aria-label="Evidence lineage">
      <p>
        <strong>{label}</strong>
        {lineage.status === "offline-review-only" &&
        lineage.origin !== "unknown"
          ? " · For offline review only."
          : null}
      </p>
      <p>
        <strong>Next step:</strong> {nextStep}
      </p>
      <p>
        A matching fingerprint identifies bytes. It does not authenticate a
        publisher, confirm live retrieval, or approve the evidence for use.
      </p>
    </div>
  );
}
