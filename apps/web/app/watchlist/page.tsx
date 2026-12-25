import { Radar } from "../../components/radar";
import { getScreeningUniverse, screeningRows } from "../../lib/repository";
export const metadata = { title: "Saved research" };
export const dynamic = "force-dynamic";
export default async function Page() {
  const universe = await getScreeningUniverse();
  return (
    <Radar
      research={screeningRows(universe.companies)}
      savedOnly
      screeningUnavailable={!universe.available}
    />
  );
}
