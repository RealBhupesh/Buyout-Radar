import { Radar } from "../../components/radar";
import { getScreeningUniverse } from "../../lib/repository";
import { researchRow } from "../../lib/research";
export const metadata = { title: "Saved research" };
export const dynamic = "force-dynamic";
export default async function Page() {
  const universe = await getScreeningUniverse();
  return (
    <Radar
      research={universe.companies.map(researchRow)}
      savedOnly
      screeningUnavailable={!universe.available}
    />
  );
}
