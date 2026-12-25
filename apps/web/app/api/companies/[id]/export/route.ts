import { buildWorkbook } from "@buyout/excel";
import {
  companyAssumptions,
  type Assumptions,
  type Company,
} from "@buyout/engine";
import { DEMO_COMPANIES } from "../../../../../lib/demo";
import {
  requestAssumptions,
  apiError,
  withCompany,
} from "../../../../../lib/api";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Only the fixed, bundled base cases are reusable. Database reads and edited
// scenarios always get their own workbook, even if a company ID matches.
const baseWorkbooks = new WeakMap<Company, Promise<Uint8Array>>();
function workbook(c: Company, a: Assumptions) {
  if (!DEMO_COMPANIES.includes(c)) return buildWorkbook(c, a);
  const base = companyAssumptions(c);
  if (
    (Object.keys(base) as (keyof Assumptions)[]).some(
      (key) => base[key] !== a[key],
    )
  )
    return buildWorkbook(c, a);
  const existing = baseWorkbooks.get(c);
  if (existing) return existing;
  const pending = buildWorkbook(c, a).catch((error) => {
    baseWorkbooks.delete(c);
    throw error;
  });
  baseWorkbooks.set(c, pending);
  return pending;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withCompany((await params).id, async (c) => {
    try {
      const a = requestAssumptions(request, c);
      const buffer = await workbook(c, a);
      const filename = `${c.ticker.replace(/[^a-zA-Z0-9_-]/g, "")}-buyout.xlsx`;
      return new Response(buffer as BodyInit, {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "no-store",
        },
      });
    } catch (e) {
      return apiError((e as Error).message, c.qualityIssues.length ? 422 : 400);
    }
  });
}
