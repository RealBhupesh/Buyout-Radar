import { Radar } from "../../components/radar";
import { DEMO_COMPANIES } from "../../lib/demo";
import { researchRow } from "../../lib/research";
export const metadata = { title: "Fictional demo universe" };
export default function DemoPage() {
  return (
    <>
      <p className="demo-banner" role="note">
        <strong>Fictional data.</strong> These 50 companies, their names and
        their financials are invented to demonstrate the workflow. The real
        universe is on <a href="/">Radar</a>.
      </p>
      <Radar research={DEMO_COMPANIES.map(researchRow)} />
    </>
  );
}
