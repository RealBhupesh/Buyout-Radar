import { intakeSourcingPacket } from "../../pipeline/sourcing/intake.ts";
import { PACKET_EXPECTED, SOURCE_PACKET } from "./sourcing-packet-holdout.ts";

type Choice = Pick<SyntheticObservation, "companyId" | "eventId">;
type SyntheticObservation = (typeof SOURCE_PACKET.observations)[number];
type SyntheticPacket = typeof SOURCE_PACKET;

const key = (item: Choice) => item.companyId + "/" + item.eventId;
const expected = new Set<string>(PACKET_EXPECTED.map(key));

/** Parser-free baseline: first source record by ID, rank available primary notes by recency. */
export function recencyPacketBaseline(packet: SyntheticPacket): Choice[] {
  const firstSource = new Map<string, (typeof packet.sources)[number]>();
  for (const source of packet.sources)
    if (!firstSource.has(source.sourceId))
      firstSource.set(source.sourceId, source);
  const cutoff = Date.parse(packet.asOf);
  const visible = packet.observations.filter((row) => {
    const source = firstSource.get(row.sourceId);
    return (
      source?.kind === "primary" &&
      Date.parse(source.publishedOn) <= cutoff &&
      Date.parse(row.availableOn) <= cutoff
    );
  });
  visible.sort(
    (a, b) =>
      Date.parse(b.availableOn) - Date.parse(a.availableOn) ||
      a.companyId.localeCompare(b.companyId) ||
      a.eventId.localeCompare(b.eventId),
  );
  const seen = new Set<string>();
  return visible.filter((row) => {
    if (seen.has(row.companyId)) return false;
    seen.add(row.companyId);
    return true;
  });
}

export function verifiedPacketQueue(packet: SyntheticPacket): Choice[] {
  return (intakeSourcingPacket(packet).report?.candidates ?? [])
    .filter((entry) => entry.confidence === "primary-source")
    .map((entry) => entry.trigger);
}

function score(choices: Choice[], limit: number) {
  const selected = choices.slice(0, limit);
  const hits = new Set(selected.map(key).filter((id) => expected.has(id))).size;
  return {
    hits,
    wrong: selected.length - hits,
    unused: limit - selected.length,
    precision: hits / limit,
    visibleRecall: hits / expected.size,
  };
}

export function evaluateSyntheticPacket() {
  const k = 5;
  return {
    evidence: "invented excerpts and observations",
    asOf: SOURCE_PACKET.asOf,
    sourceRows: SOURCE_PACKET.sources.length,
    observationRows: SOURCE_PACKET.observations.length,
    eligibleLabelCount: PACKET_EXPECTED.length,
    capacity: k,
    baseline: score(recencyPacketBaseline(SOURCE_PACKET), k),
    packet: score(verifiedPacketQueue(SOURCE_PACKET), k),
  };
}

export function replicatedPacket(replicas = 5) {
  // Keep the benchmark at or below the intake's 100-source packet limit.
  if (
    !Number.isInteger(replicas) ||
    replicas < 1 ||
    replicas * SOURCE_PACKET.sources.length > 100
  )
    throw new Error("Fixture replicas must fit in the packet source budget");
  const replicated = structuredClone(SOURCE_PACKET);
  replicated.sources = [];
  replicated.observations = [];
  for (let index = 0; index < replicas; index++) {
    const prefix = "copy-" + index + "-";
    replicated.sources.push(
      ...SOURCE_PACKET.sources.map((source) => ({
        ...source,
        sourceId: prefix + source.sourceId,
      })),
    );
    replicated.observations.push(
      ...SOURCE_PACKET.observations.map((row) => ({
        ...row,
        companyId: prefix + row.companyId,
        sourceId: prefix + row.sourceId,
      })),
    );
  }
  return replicated;
}

export function measureLocalPacketIntake(iterations = 25) {
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 100)
    throw new Error("Expected 1 to 100 timing iterations");
  const packet = replicatedPacket();
  const time = (fn: (input: SyntheticPacket) => unknown) => {
    for (let i = 0; i < 5; i++) fn(packet);
    const measurements = Array.from({ length: iterations }, () => {
      const start = performance.now();
      fn(packet);
      return performance.now() - start;
    }).sort((a, b) => a - b);
    const middle = Math.floor(iterations / 2);
    return {
      medianMs:
        iterations % 2 === 1
          ? measurements[middle]
          : (measurements[middle] + measurements[middle - 1]) / 2,
      p95Ms: measurements[Math.ceil(iterations * 0.95) - 1],
    };
  };
  return {
    iterations,
    sources: packet.sources.length,
    observations: packet.observations.length,
    baseline: time(recencyPacketBaseline),
    packet: time(intakeSourcingPacket),
  };
}
