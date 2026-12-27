import {
  requestAssumptions,
  apiError,
  withCompany,
} from "../../../../../lib/api";
import { parseDealTerms } from "../../../../../lib/diligence";
import { buildOnePager } from "../../../../../lib/one-pager";
import { UNIVERSE_COMPANIES } from "../../../../../lib/repository";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return withCompany((await params).id, async (c) => {
    try {
      const buffer = await buildOnePager(
        c,
        requestAssumptions(request, c),
        parseDealTerms(new URL(request.url).searchParams),
        // The committed universe holds standalone accounts only.
        { basis: UNIVERSE_COMPANIES.includes(c) ? "Standalone" : undefined },
      );
      const filename = `${c.ticker.replace(/[^a-zA-Z0-9_-]/g, "")}-one-pager.pdf`;
      return new Response(buffer as BodyInit, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "no-store",
        },
      });
    } catch (e) {
      return apiError((e as Error).message, c.qualityIssues.length ? 422 : 400);
    }
  });
}
