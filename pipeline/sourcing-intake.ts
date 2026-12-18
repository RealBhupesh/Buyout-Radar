import { createHash } from "node:crypto";
import { intakeSourcingPacket } from "./sourcing/intake.ts";

const maxBytes = 512_000;
const usage = [
  "Usage: npm run --silent sourcing:packet -- [--expect-sha256=<digest>] [--allow-host=<exact-domain>] < packet.json",
  "Only local UTF-8 JSON on standard input is read. No URL, document path, provider key, or live ingestion is used.",
].join("\n");

function options(args: string[]) {
  const hostFlags = args.filter((arg) => arg.startsWith("--allow-host="));
  const pinFlags = args.filter((arg) => arg.startsWith("--expect-sha256="));
  const allowedHosts = hostFlags.map((arg) =>
    arg.slice("--allow-host=".length),
  );
  const pin = pinFlags[0]?.slice("--expect-sha256=".length);
  if (
    new Set(args).size !== args.length ||
    args.length !== hostFlags.length + pinFlags.length ||
    hostFlags.length > 8 ||
    pinFlags.length > 1 ||
    allowedHosts.some(
      (host) =>
        host.length > 253 ||
        !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host),
    ) ||
    (pin !== undefined && !/^[a-f0-9]{64}$/.test(pin))
  )
    return null;
  return { allowedHosts, pin };
}

async function packetFromStdin() {
  if (process.stdin.isTTY)
    throw new Error("Input requires redirected packet bytes.");
  let size = 0;
  const parts: Buffer[] = [];
  for await (const chunk of process.stdin) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += part.length;
    if (size > maxBytes) throw new Error("Input packet exceeds byte budget.");
    parts.push(part);
  }
  if (size === 0) throw new Error("Empty packet.");
  return Buffer.concat(parts);
}
function emit(value: unknown) {
  console.log(JSON.stringify(value, null, 2));
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  const flags = options(args);
  if (!flags) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  let bytes: Buffer;
  try {
    bytes = await packetFromStdin();
  } catch {
    emit({
      status: "invalid-packet",
      reason: "invalid-bounded-stdin",
      report: null,
    });
    process.exitCode = 2;
    return;
  }
  const packetSha256 = createHash("sha256").update(bytes).digest("hex");
  if (flags.pin !== undefined && flags.pin !== packetSha256) {
    emit({
      status: "invalid-packet",
      reason: "packet-pin-mismatch",
      packetSha256,
      report: null,
    });
    process.exitCode = 2;
    return;
  }
  let input: unknown;
  try {
    input = JSON.parse(
      new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
    );
  } catch {
    emit({
      status: "invalid-packet",
      reason: "invalid-utf8-json",
      packetSha256,
      report: null,
    });
    process.exitCode = 2;
    return;
  }
  const result = intakeSourcingPacket(input, {
    allowedHosts: flags.allowedHosts,
  });
  emit({
    ...result,
    packetSha256,
    providedPinMatched: flags.pin !== undefined,
  });
  if (result.status === "invalid-packet") process.exitCode = 2;
  else if (
    result.status === "partial" ||
    (result.report?.review.length ?? 0) > 0
  )
    process.exitCode = 3;
}

main().catch(() => {
  console.error("Packet intake could not complete. No ranking was returned.");
  process.exitCode = 1;
});
