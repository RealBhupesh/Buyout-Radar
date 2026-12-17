import { Radar } from "../../components/radar";
import { getScreeningUniverse } from "../../lib/repository";
export const metadata = { title: "Saved research" };
export const dynamic = "force-dynamic";
export default async function Page() {
  const universe = await getScreeningUniverse();
  return (
    <Radar
      companies={universe.companies}
      savedOnly
      screeningUnavailable={!universe.available}
    />
  );
}
