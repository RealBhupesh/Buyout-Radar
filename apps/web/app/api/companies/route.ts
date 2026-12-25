import { getCompanies, screeningRows } from "../../../lib/repository";
import { researchUnavailable } from "../../../lib/api";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const rows = screeningRows(await getCompanies());
    return Response.json(
      {
        data: rows.map((r) => ({
          id: r.company.id,
          name: r.company.name,
          sector: r.company.sector,
          marketCap: r.company.marketCap,
          dataKind: r.company.dataKind,
          irr: r.irr,
          qualityIssues: r.issues,
          status: r.status,
          fundingGap: r.model?.fundingGap ?? null,
          fitScore: r.fitScore,
          impliedPremium: r.impliedPremium,
        })),
        count: rows.length,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return researchUnavailable();
  }
}
