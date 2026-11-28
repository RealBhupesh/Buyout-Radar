import report from "../data/universe-report.json";
/** What the last universe build attempted, published and held back. Written by `npm run universe`. */
export interface Coverage {
  builtAt: string | null;
  method: string;
  attempted: number;
  published: number;
  held: { id: string; name: string; issues: string[] }[];
  failed: { id: string; reason: string }[];
}
export const COVERAGE = report as Coverage;
