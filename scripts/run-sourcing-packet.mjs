// Native stripping on supported Node releases avoids a loader worker. Older
// Node 22 setups still use the same repository-locked tsx transpiler.
const entry = new URL("../pipeline/sourcing-intake.ts", import.meta.url);
if (process.features?.typescript) {
  await import(entry.href);
} else {
  const { tsImport } = await import("tsx/esm/api");
  await tsImport(entry.href, import.meta.url);
}
