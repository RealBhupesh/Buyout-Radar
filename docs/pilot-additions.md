# Filing pilot additions: Igarashi and Sirca

Igarashi Motors India and Sirca Paints India were added on 13 November 2026 and rechecked on 27 December 2026. The pilot now covers 5 companies, 13 pinned filings and 50 revenue and profit observations. This is a source check, not an independent financial review, and neither company has modeled returns.

All figures are standalone, for years ended 31 March, in INR lakh. The app divides by 100 for INR crore. Revenue is revenue from operations, excluding other income. Profit is profit after tax, before other comprehensive income.

## Igarashi Motors India

| Year   |   Revenue | Profit after tax | Source                                                                                                                                                                  |
| ------ | --------: | ---------------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FY2022 | 55,640.46 |           119.00 | [Report FY2022](https://www.igarashimotors.com/uploads/investor/pdf/16577034429IMIL-30thAGM-AR-13072022.pdf#page=106), PDF p. 106, printed p. 104                       |
| FY2023 | 65,624.58 |           523.77 | [Report FY2024](https://www.igarashimotors.com/uploads/investor/pdf/17210426776Igarashi_Motors_AR_Narrative-Hires-19mb_150724.pdf#page=154), PDF p. 154, printed p. 152 |
| FY2024 | 72,504.46 |           957.31 | [Report FY2024](https://www.igarashimotors.com/uploads/investor/pdf/17210426776Igarashi_Motors_AR_Narrative-Hires-19mb_150724.pdf#page=154), PDF p. 154, printed p. 152 |
| FY2025 | 83,842.11 |         2,416.83 | [Report FY2026](https://www.igarashimotors.com/uploads/investor/pdf/17871172169IMIL-34th-Annual_Report-IMIL.pdf#page=162), PDF p. 162, printed p. 160                   |
| FY2026 | 86,591.89 |         1,214.66 | [Report FY2026](https://www.igarashimotors.com/uploads/investor/pdf/17871172169IMIL-34th-Annual_Report-IMIL.pdf#page=162), PDF p. 162, printed p. 160                   |

## Sirca Paints India

| Year   |   Revenue | Profit after tax | Source                                                                                                                                    |
| ------ | --------: | ---------------: | ----------------------------------------------------------------------------------------------------------------------------------------- |
| FY2022 | 20,002.49 |         2,772.72 | [Report FY2022](https://www.sircapaints.com/wp-content/uploads/2022/06/Annual-Report-FY-21-22-1.pdf#page=103), PDF p. 103, printed p. 122 |
| FY2023 | 26,774.94 |         4,611.08 | [Report FY2024](https://www.sircapaints.com/wp-content/uploads/2024/07/ANNUAL-REPORT-23-24.pdf#page=146), PDF p. 146, printed p. 146      |
| FY2024 | 31,172.03 |         5,143.72 | [Report FY2024](https://www.sircapaints.com/wp-content/uploads/2024/07/ANNUAL-REPORT-23-24.pdf#page=146), PDF p. 146, printed p. 146      |
| FY2025 | 37,367.93 |         4,910.41 | [Report FY2026](https://www.sircapaints.com/wp-content/uploads/2026/07/SIRCA_2026-AR.pdf#page=108), PDF p. 108, printed p. 215            |
| FY2026 | 49,248.41 |         6,505.33 | [Report FY2026](https://www.sircapaints.com/wp-content/uploads/2026/07/SIRCA_2026-AR.pdf#page=108), PDF p. 108, printed p. 215            |

## Sirca's FY2025 revenue differs between reports

The FY2026 report shows FY2025 revenue as 37,367.93 lakh. The [FY2025 report](https://www.sircapaints.com/wp-content/uploads/2025/08/Annual-Report_-FY-2024-25.pdf#page=150) (PDF p. 150) shows 37,399.52 lakh.

| FY2025, INR lakh        | FY2025 report | FY2026 report | Difference |
| ----------------------- | ------------: | ------------: | ---------: |
| Revenue from operations |     37,399.52 |     37,367.93 |     -31.59 |
| Other expenses          |      6,381.56 |      6,349.96 |     -31.60 |
| Profit before tax       |      6,548.05 |      6,548.05 |       0.00 |
| Profit after tax        |      4,910.41 |      4,910.41 |       0.00 |

This is consistent with a cost being netted against revenue: the FY2026 revenue note deducts "Incentive & Schemes", which the FY2025 note does not show. The report does not explain the change, so it needs confirming with the company. The pilot uses the FY2026 figure, so FY2025 and FY2026 are on the same basis. FY2022 to FY2024 come from earlier reports and may not be.

## Reproduce

`npm run verify:pilot -- --download` fetches the filings, checks their SHA-256 fingerprints (recorded in `apps/web/data/pilot.json`) and finds each amount on its cited page.
