/**
 * Centralized per-ticker configuration.
 * Each ticker has a base config; user overrides are applied to a deep-cloned reactive copy.
 * Part A: config shape without behavior change — values match existing defaults.
 */

// ─── NVDA ───────────────────────────────────────────────────────────────────
export const NVDA_CONFIG = {
  ticker: 'NVDA',
  metric: 'EPS',
  valuationMetric: 'EPS',
  baseValue: 4.77,  // normalized non-GAAP (not GAAP 4.90) — DCF seed, NOT the live P/E denominator
  baseValueLabel: 'FY2026 normalized non-GAAP EPS',
  baseValueMeta: { asOf: '2026-01-25', source: 'Q4/FY2026 earnings release', verified: true },
  // Rolling trailing-twelve-months non-GAAP diluted EPS for the live P/E point.
  // Construction: sum of the four most recent reported quarters (below).
  // All figures verified against NVIDIA earnings releases (nvidianews.nvidia.com).
  //
  // Since Q1 FY2027 NVIDIA's non-GAAP measures no longer exclude stock-based
  // compensation, and each FY2027 release restates the prior-period figures it
  // shows on that basis. Both are listed; the TTM uses the restated figure
  // wherever one has been published, so all four quarters share one definition.
  //                                  as first   restated
  //                                  reported   (incl. SBC)
  //   Q1 FY2026 (ended 2025-04-27):    0.81       0.78   — Q1 FY2027 release
  //   Q2 FY2026 (ended 2025-07-27):    1.05       1.01   — Q2 FY2027 release
  //   Q3 FY2026 (ended 2025-10-26):    1.30       1.27   — Q3 FY2027 release
  //   Q4 FY2026 (ended 2026-01-25):    1.62       1.59   — Q1 FY2027 release
  //   Q1 FY2027 (ended 2026-04-26):    1.87
  //   Q2 FY2027 (ended 2026-07-26):    2.22  (excludes the $7.8B gain on equity
  //                                           securities; GAAP EPS was 2.46)
  //   Q3 FY2027 (ended 2026-10-25):    2.68  (GAAP 2.70)
  // TTM = last four quarters: 1.59 + 1.87 + 2.22 + 2.68 = 8.36.
  // (With Q4 FY2026 as first reported, 1.62, it would be 8.39.)
  // As of the Q3 FY2027 release (Nov 17, 2026). Distinct from baseValue by design.
  // NOTE: the source spreadsheet's "TTM P/E 33.0 @ $225.31" implies ~6.83 TTM EPS,
  // which no combination of filed quarters reproduces — likely a forward/blended
  // cell, flagged upstream. Do not re-derive this field from that anchor.
  ttmEps: 8.36,
  ttmEpsMeta: { asOf: '2026-10-25', source: 'Q3 FY2027 earnings release', verified: true },
  // Consensus normalized EPS after the Q3 FY2027 print: FY2027 (Jan 2027) avg of
  // 53 analysts, FY2028 avg of 56. After the Q2 print it was 9.31 / 15.68.
  forward: { y1: 9.65, y2: 16.62 },
  forwardMeta: { asOf: '2026-12-16', source: 'Yahoo Finance analyst consensus', verified: true },
  // Default band = the Base scenario's (applied on load). How the three
  // scenario bands were set is in multipleBandMeta below.
  multipleBand: { min: 20.0, max: 25.0 },
  // The scenario bands were re-set on 2026-12-16, after the stock fell from
  // $210.96 (Oct 23) to about $119 and the TTM multiple from 25.2x to 14.2x.
  // The old bands (bear 25-33x, base 29-40x, bull 37-48x) were anchored to
  // 2024-2025 multiples the stock no longer trades near. Each band is now
  // tied to a dated, observable multiple:
  //   today   = 14.2x  ($119.06 ÷ 8.36 TTM, Dec 16, 2026)
  //   October = 25.2x  (last quarter end before the November events)
  //   July    = 29.5x  (the quarter end before that)
  //   bear 12-16x: the multiple stays about where it is (today ± 15%); the
  //                Qtr-12 trend estimate, 14.9x, falls inside it
  //   base 20-25x: recovers from halfway back (19.7x) up to October's level
  //   bull 25-30x: back to the July-October 2026 range
  // These are judgment calls, not statistics. Change them here.
  multipleBandMeta: { asOf: '2026-12-16', peAtReset: 14.2 },
  // What the model cannot see: shown under the verdict. Facts from NVIDIA's
  // 8-K of Nov 23, 2026 and Q3 FY2027 10-Q (filed Dec 9, 2026) and S&P's
  // Nov 25 action. Update or remove it as the situation changes.
  caveat: {
    asOf: '2026-12-16',
    title: 'What this model does not price',
    // Printed under the verdict word while this note is up.
    qualifier: 'on earnings alone',
    text: 'The verdict compares price with earnings. It does not weigh governance or legal risk. '
        + 'In November 2026 NVIDIA\u2019s CEO resigned and was reinstated on November 23. The company '
        + 'filed its third-quarter 10-Q late, on December 9, reporting four material weaknesses in '
        + 'internal control and no restatement, and disclosed investigations by the SEC, the Justice '
        + 'Department, the Commerce Department and several states. S&P placed its AA rating on '
        + 'CreditWatch negative on November 25. The share price fell from $210.96 on October 23 to '
        + 'about $119. A low multiple may be the market pricing those risks.',
  },
  projectionGrowth: 33.6,
  // rf: 10-year Treasury par yield, 4.84% on 2026-12-15 (Treasury daily yield
  // curve). It was 4.56%, a mid-2026 level. BX and GOOGL use the same rate.
  // Beta: Blume-adjusted (0.67 × raw + 0.33, the standard correction for raw
  // betas drifting toward 1) from Yahoo Finance's 5Y monthly raw beta of 2.32
  // (2026-12-16; it was 2.22 on 2026-09-29, giving 1.82 and d = 14.57%).
  // Same source and method for NVDA, BX and GOOGL.
  capm: { rf: 0.0484, erp: 0.055, beta: 1.88 },  // d = 15.18%
  capmMeta: { rawBeta: 2.32, asOf: '2026-12-16', source: 'Yahoo Finance 5Y monthly beta; Treasury 10-year par yield' },
  seedValues: [9.65, 16.62],  // FY2027, FY2028 consensus
  growthStages: [
    { years: 3, rate: 0.30 },   // years 3-5
    { years: 5, rate: 0.20 },   // years 6-10
  ],
  // After the staged years: `years` of fade growth (Rx formula), then a
  // perpetuity at `perpetualGrowth`. Without the perpetuity the model valued
  // nothing past year 20.
  terminal: { growth: 0.15, years: 10, perpetualGrowth: 0.035 },
  // Q1–Q3 actual; Q4 is company guidance ($130.0B ± 3%, a 14-week quarter,
  // assuming no data center compute revenue from China).
  revenueModel: { q1: 81.6, q2: 96.2, q3: 115.8, q4: 130 },
  // Revenue → EPS conversion for the revenue model and the implied-revenue
  // check. Non-GAAP, first nine months of FY2027 (Q3 FY2027 release):
  //   grossMargin: gross profit $220.1B ÷ revenue $293.7B
  //   opexShare:   operating expenses $24.5B ÷ gross profit (a share of gross
  //                profit, not of revenue — that is how the formula applies it)
  //   taxRate:     1 − net income $164.4B ÷ operating income $195.6B (so it
  //                nets out other income as well as tax)
  //   dilutedShares: Q3 FY2027 weighted-average diluted shares, in billions
  // These reproduce Q3's 2.68. Q4 is guided to a lower 71–72% gross margin, so
  // the model's FY2027 EPS runs a little above consensus.
  earningsModel: { grossMargin: 0.75, opexShare: 0.111, taxRate: 0.16, dilutedShares: 24.186 },
  earningsModelMeta: { asOf: '2026-10-25', source: 'Q3 FY2027 earnings release (nine months)', verified: true },
  // Seeds internal chart/positioning math only. UI shows a skeleton until the
  // live quote resolves — never displayed as a live price, never used for verdicts.
  priceFallback: 119.22,
  // Canonical completed-quarter TTM P/E series (chronological, dated). Single
  // source of truth for the component; the live Current point is derived from
  // price ÷ ttmEps and is never stored here.
  // Dates are NVDA's actual fiscal quarter ends (not calendar month ends).
  // EPS basis: points through Jan 2026 use the non-GAAP EPS NVIDIA reported at
  // the time (excluding stock-based compensation); Apr and Jul 2026 mix that
  // with FY2027 quarters that include it; from Oct 2026 all four quarters are
  // on the current definition. The definitions differ by about 2% of EPS.
  historicalMultiple: [
    { label: 'Oct 2024', date: '2024-10-27', value: 62.24 },
    { label: 'Jan 2025', date: '2025-01-26', value: 47.40 },
    { label: 'Apr 2025', date: '2025-04-27', value: 37.05 },
    { label: 'Jul 2025', date: '2025-07-27', value: 57.38 },
    { label: 'Oct 2025', date: '2025-10-26', value: 57.69 },
    { label: 'Jan 2026', date: '2026-01-25', value: 47.31 },
    { label: 'Apr 2026', date: '2026-04-26', value: 40.70 },
    { label: 'Jul 2026', date: '2026-07-26', value: 29.51 },  // $206.84 close (Jul 24) ÷ 7.01 TTM
    { label: 'Oct 2026', date: '2026-10-25', value: 25.23 },  // $210.96 close (Oct 23) ÷ 8.36 TTM
  ],
  sliderConfig: {
    sections: [
      {
        section: 'P/E Valuation',
        items: [
          { key: 'y1', label: '1-year forward EPS', min: 5, max: 15, step: 0.01, fmt: 'dlr' },
          { key: 'y2', label: '2-year forward EPS', min: 5, max: 20, step: 0.01, fmt: 'dlr' },
          { key: 'minMultiple', label: 'Min P/E multiple', min: 8, max: 80, step: 0.1, fmt: 'multiple' },
          { key: 'maxMultiple', label: 'Max P/E multiple', min: 8, max: 120, step: 0.1, fmt: 'multiple' },
          { key: 'projGrowth', label: 'Projection growth g', min: 10, max: 80, step: 0.1, fmt: 'percent' },
        ],
      },
      {
        section: 'Staged DCF (Advanced)',
        items: [
          { key: 'capmRf', label: 'Risk-free rate (rf)', min: 1, max: 8, step: 0.01, fmt: 'percent' },
          { key: 'capmErp', label: 'Equity risk premium', min: 2, max: 10, step: 0.1, fmt: 'percent' },
          { key: 'capmBeta', label: 'Beta', min: 0.5, max: 3, step: 0.01, fmt: 'decimal' },
        ],
      },
      {
        section: 'FY2027 Revenue Model',
        items: [
          { key: 'revQ1', label: 'Q1 Apr 2026 ($B)', min: 40, max: 130, step: 0.5, fmt: 'billion' },
          { key: 'revQ2', label: 'Q2 Jul 2026 ($B)', min: 50, max: 160, step: 0.5, fmt: 'billion' },
          { key: 'revQ3', label: 'Q3 Oct 2026 ($B)', min: 60, max: 190, step: 0.5, fmt: 'billion' },
          { key: 'revQ4', label: 'Q4 Jan 2027 ($B)', min: 80, max: 230, step: 0.5, fmt: 'billion' },
        ],
      },
    ],
  },
  scenarios: {
    bear: {
      label: 'Bear',
      description: 'Deceleration begins in FY2028. The multiple stays about '
                 + 'where the market has put it since November 2026 (12\u201316x).',
      seedValues: [9.65],
      growthStages: [
        { years: 1, rate: 0.25 },
        { years: 3, rate: 0.12 },
        { years: 5, rate: 0.05 }
      ],
      terminal: { growth: 0.04, years: 10, perpetualGrowth: 0.035 },
      multipleBand: { min: 12.0, max: 16.0 }
    },

    base: {
      label: 'Base',
      description: 'Consensus through FY2028, then decelerating toward a '
                 + 'mature growth rate. The multiple recovers part of the way '
                 + 'to its October 2026 level (20\u201325x).',
      seedValues: [9.65, 16.62],
      growthStages: [
        { years: 3, rate: 0.20 },
        { years: 5, rate: 0.12 }
      ],
      terminal: { growth: 0.08, years: 10, perpetualGrowth: 0.035 },
      multipleBand: { min: 20.0, max: 25.0 }
    },

    bull: {
      label: 'Bull',
      description: 'Sustained hyper-growth: 30% for three years, then 20%, '
                 + 'with a 15% terminal. The multiple returns to its mid-2026 '
                 + 'range (25\u201330x). The ceiling case — no scenario models above it.',
      seedValues: [9.65, 16.62],
      growthStages: [
        { years: 3, rate: 0.30 },
        { years: 5, rate: 0.20 }
      ],
      terminal: { growth: 0.15, years: 10, perpetualGrowth: 0.035 },
      multipleBand: { min: 25.0, max: 30.0 }
    }
  },

  defaultScenario: 'base'
}

// ─── BX ─────────────────────────────────────────────────────────────────────
export const BX_CONFIG = {
  ticker: 'BX',
  metric: 'DE',  // P/DE multiple targets still use DE
  valuationMetric: 'DpS',  // DCF now uses Distributions per Share
  baseValue: 5.06,  // starting point (first seed overrides in staged DCF)
  baseValueLabel: 'CY2026 Distributions per Share (DpS)',
  // Rolling LTM Distributable Earnings per common share for the live P/DE point.
  // $5.95 as stated in Blackstone's Q3 2026 earnings release (2026-10-22); cross-check
  // via roll-forward: prior LTM 6.15 (Q2 2026 release) − Q3 2025 (1.52) + Q3 2026
  // (1.32) = 5.95. Quarters: Q4 2025 1.75, Q1 2026 1.36, Q2 2026 1.52, Q3 2026 1.32.
  // Distinct from baseValue (DpS) by design. Nothing UNVERIFIED.
  ttmDePerShare: 5.95,
  ttmDeLabel: 'LTM Q3 2026',
  ttmDeQuarter: { label: 'Q3 2026', dePerShare: 1.32 },
  ttmDePerShareMeta: { asOf: '2026-09-30', source: 'Q3 2026 earnings release (LTM as stated)', verified: true },
  // DE consensus for CY2026 / CY2027 after the Q3 2026 print: Yahoo Finance,
  // 24 and 25 analysts (stockanalysis.com shows the same 5.95 for 2026). It was
  // 6.02 / 7.48 after the Q2 print. The 2026 consensus now equals the LTM.
  forward: { y1: 5.95, y2: 7.34 },
  forwardMeta: { asOf: '2026-12-16', source: 'Yahoo Finance analyst consensus', verified: true },
  forwardDE: { y1: 5.95, y2: 7.34 },  // explicit DE for multiple calcs (DE ≠ DpS)
  multipleBand: { min: 22, max: 29 },  // applied to DE, not DpS
  projectionGrowth: 10,
  // rf: 10-year Treasury par yield, 4.84% on 2026-12-15 — see NVDA.
  // Beta: Blume-adjusted from Yahoo Finance's 5Y monthly raw beta of 1.50
  // (2026-12-16; it was 1.56 on 2026-09-29, giving 1.38 and d = 12.15%).
  capm: { rf: 0.0484, erp: 0.055, beta: 1.34 },  // d = 12.21%
  capmMeta: { rawBeta: 1.50, asOf: '2026-12-16', source: 'Yahoo Finance 5Y monthly beta; Treasury 10-year par yield' },
  // CY2026, CY2027 DpS: the 85% payout applied to consensus DE (5.95, 7.34).
  // Checks: dividends paid over the LTM were $5.06 (Q3 2026 release), which is
  // 85% of LTM DE, and stockanalysis.com's FY2026 dividend consensus is 5.09.
  // No verified CY2027 dividend consensus was found. Before: 5.23, 6.29.
  seedValues: [5.06, 6.24],
  growthStages: [
    { years: 8, rate: 0.10 },   // years 3-10 at flat 10%
  ],
  // 20 fade years at 8%, then a perpetuity — see NVDA. The fade was 12%
  // (above the discount rate) back when nothing past the fade was valued.
  terminal: { growth: 0.08, years: 20, perpetualGrowth: 0.035 },
  payoutRatio: 85,
  revenueModel: null,  // BX doesn't have a quarterly revenue model in the UI
  // Seeds internal chart/positioning math only — see NVDA note. Never displayed.
  priceFallback: 108.73,
  historicalMultiple: [
    { label: 'Q3 2026', value: 18.84 },  // $112.09 close ÷ 5.95 LTM DE
    { label: 'Q2 2026', value: 19.13 },  // $117.67 close ÷ 6.15 LTM DE
    { label: 'Q1 2026', value: 19.69 },  // $114.99 close ÷ 5.84 LTM DE
    { label: 'Q4 2025', value: 27.36 },
    { label: 'Q3 2025', value: 27.64 },
    { label: 'Q2 2025', value: 30.96 },
    { label: 'Q1 2025', value: 29.84 },
    { label: 'Q4 2024', value: 29.34 },
    { label: 'Q3 2024', value: 37.10 },
    { label: 'Q2 2024', value: 37.73 },
    { label: 'Q1 2024', value: 31.04 },
    { label: 'Q4 2023', value: 33.23 },
    { label: 'Q3 2023', value: 33.22 },
    { label: 'Q2 2023', value: 27.43 },
    { label: 'Q1 2023', value: 23.11 },
    { label: 'Q4 2022', value: 19.14 },
    { label: 'Q3 2022', value: 14.33 },
    { label: 'Q2 2022', value: 14.40 },
    { label: 'Q1 2022', value: 15.12 },
    { label: 'Q4 2021', value: 23.66 },
    { label: 'Q3 2021', value: 27.09 },
    { label: 'Q2 2021', value: 27.70 },
    { label: 'Q1 2021', value: 27.34 },
    { label: 'Q4 2020', value: 23.55 },
    { label: 'Q3 2020', value: 24.38 },
    { label: 'Q2 2020', value: 23.23 },
    { label: 'Q1 2020', value: 25.89 },
    { label: 'Q4 2019', value: 19.66 },
    { label: 'Q3 2019', value: 24.38 },
    { label: 'Q2 2019', value: 21.62 },
    { label: 'Q1 2019', value: 18.24 },
    { label: 'Q4 2018', value: 13.69 },
    { label: 'Q3 2018', value: 11.79 },
    { label: 'Q2 2018', value: 13.38 },
    { label: 'Q1 2018', value: 12.32 },
    { label: 'Q4 2017', value: 12.46 },
    { label: 'Q3 2017', value: 10.08 },
    { label: 'Q2 2017', value: 12.23 },
    { label: 'Q1 2017', value: 12.38 },
    { label: 'Q4 2016', value: 11.96 },
    { label: 'Q3 2016', value: 15.12 },
    { label: 'Q2 2016', value: 13.07 },
    { label: 'Q1 2016', value: 11.99 },
    { label: 'Q4 2015', value: 11.25 },
    { label: 'Q3 2015', value: 9.10 },
    { label: 'Q2 2015', value: 9.28 },
    { label: 'Q1 2015', value: 12.19 },
    { label: 'Q4 2014', value: 12.43 },
  ],
  sliderConfig: {
    sections: [
      {
        section: 'P/DE Valuation (uses DE)',
        items: [
          { key: 'y1', label: '1-year forward DE', min: 3, max: 12, step: 0.01, fmt: 'dlr' },
          { key: 'y2', label: '2-year forward DE', min: 3, max: 15, step: 0.01, fmt: 'dlr' },
          { key: 'minMultiple', label: 'Min P/DE multiple', min: 10, max: 40, step: 0.1, fmt: 'multiple' },
          { key: 'maxMultiple', label: 'Max P/DE multiple', min: 10, max: 50, step: 0.1, fmt: 'multiple' },
        ],
      },
      {
        section: 'Staged DCF (uses DpS)',
        items: [
          { key: 'capmRf', label: 'Risk-free rate (rf)', min: 1, max: 8, step: 0.01, fmt: 'percent' },
          { key: 'capmErp', label: 'Equity risk premium', min: 2, max: 10, step: 0.1, fmt: 'percent' },
          { key: 'capmBeta', label: 'Beta', min: 0.5, max: 2, step: 0.01, fmt: 'decimal' },
        ],
      },
    ],
  },
}

// ─── GOOGL ──────────────────────────────────────────────────────────────────
export const GOOGL_CONFIG = {
  ticker: 'GOOGL',
  metric: 'EPS',
  valuationMetric: 'EPS',
  baseValue: 10.81,  // 2025 full-year GAAP diluted EPS — DCF seed, NOT the live P/E denominator
  baseValueLabel: '2025 actual EPS',
  baseValueMeta: { asOf: '2025-12-31', source: 'Q4/FY2025 earnings release', verified: true },
  // Rolling trailing-twelve-months diluted EPS for the live P/E point, excluding
  // gains and losses on equity securities (SpaceX/Anthropic marks) using the
  // per-share effects stated in Alphabet's own releases:
  //   Q3 2025 (ended 2025-09-30): 2.87 as filed        — dropped from the TTM
  //   Q4 2025 (ended 2025-12-31): 2.82 as filed        — Q4/FY2025 release
  //   Q1 2026 (ended 2026-03-31): 5.11 − 2.35 = 2.76   — Q1 2026 release (gain effect stated)
  //   Q2 2026 (ended 2026-06-30): 9.11 − 6.26 = 2.85   — Q2 2026 release (gain effect stated)
  //   Q3 2026 (ended 2026-09-30): 2.12 + 0.55 = 2.67   — Q3 2026 release (an $8.7B LOSS on
  //                                                      equity securities cut EPS by $0.55)
  //   TTM = 2.82 + 2.76 + 2.85 + 2.67 = 11.10. All figures traceable to Alphabet
  //   quarterly earnings releases; as of the Q3 2026 release (2026-10-28).
  //   From Q3 2026 EPS is on net income available to common shareholders, after
  //   dividends on the mandatory convertible preferred issued in 2026 ($298M in Q3).
  ttmEps: 11.10,
  ttmEpsMeta: { asOf: '2026-09-30', source: 'Q3 2026 earnings release (ex equity gains and losses)', verified: true },
  // Consensus diluted EPS, ex equity gains and losses, to match ttmEps. Yahoo's
  // CY2026 average ($19.53, 51 analysts) includes the reported Q1 and Q2 gains
  // (+$2.35, +$6.26 a share) and the Q3 loss (−$0.55), so
  // y1 = 19.53 − 2.35 − 6.26 + 0.55 = 11.47. Check: 2.76 + 2.85 + 2.67 reported
  // + Q4 consensus 3.19 = 11.47. CY2027 ($14.89, 53 analysts) assumes none.
  // After the Q2 print these were 12.03 / 14.94. (stockanalysis.com shows 12.87
  // for 2026 on a basis it does not state.)
  forward: { y1: 11.47, y2: 14.89 },
  forwardMeta: { asOf: '2026-12-16', source: 'Yahoo Finance analyst consensus (ex equity gains and losses)', verified: true },
  multipleBand: { min: 18.0, max: 26.0 },
  projectionGrowth: 15,
  // rf: 10-year Treasury par yield, 4.84% on 2026-12-15 — see NVDA.
  // Beta: Blume-adjusted from Yahoo Finance's 5Y monthly raw beta of 1.20
  // (2026-12-16; it was 1.23 on 2026-09-29, giving 1.15 and d = 10.88%).
  // Replaces the fixed 10% override (kept as fallback).
  capm: { rf: 0.0484, erp: 0.055, beta: 1.13 },  // d = 11.06%
  capmMeta: { rawBeta: 1.20, asOf: '2026-12-16', source: 'Yahoo Finance 5Y monthly beta; Treasury 10-year par yield' },
  discountRateOverride: 0.10,
  seedValues: null,  // no consensus seeds; start from baseValue
  growthStages: [
    { years: 5, rate: 0.20 },   // years 1-5
    { years: 5, rate: 0.12 },   // years 6-10
  ],
  // 10 fade years at 8%, then a perpetuity — see NVDA. The fade was 12%
  // (above the discount rate) back when nothing past the fade was valued.
  terminal: { growth: 0.08, years: 10, perpetualGrowth: 0.035 },
  // Q1 ($109.9B), Q2 ($119.8B) and Q3 ($127.6B) actual; Q4 is the consensus
  // ($142.3B, 39 analysts), which is also the CY2026 consensus ($499.6B) less
  // the other three.
  revenueModel: { q1: 109.9, q2: 119.8, q3: 127.6, q4: 142.3 },
  // Seeds internal chart/positioning math only — see NVDA note. Never displayed.
  priceFallback: 262.57,
  // Canonical completed-quarter TTM P/E series (chronological, dated) — see NVDA note.
  // Rebuilt 2026-09-29 at Alphabet's own quarter ends: quarter-end close (Yahoo
  // Finance; last trading day on or before the date) ÷ TTM diluted EPS, the sum
  // of the last four quarters' EPS from Finnhub's quarterly series (matches the
  // earnings releases). Q1 and Q2 2026 exclude the unrealized equity gains
  // Alphabet stated ($2.35 and $6.26 a share) and Q3 2026 the stated loss
  // ($0.55 a share), the same basis as ttmEps; earlier
  // quarters are as filed, as baseValue is. Check: TTM at 2025-12-31 = 10.81
  // (baseValue) and at 2026-06-30 = 11.30 (ttmEps). Replaces six points of
  // unknown provenance dated to NVIDIA's quarter-end months.
  historicalMultiple: [
    { label: 'Sep 2023', date: '2023-09-30', value: 25.09 },  // $130.86 ÷ 5.22
    { label: 'Dec 2023', date: '2023-12-31', value: 24.06 },  // $139.69 ÷ 5.81
    { label: 'Mar 2024', date: '2024-03-31', value: 23.15 },  // $150.93 ÷ 6.52
    { label: 'Jun 2024', date: '2024-06-30', value: 26.13 },  // $182.15 ÷ 6.97
    { label: 'Sep 2024', date: '2024-09-30', value: 22.00 },  // $165.85 ÷ 7.54
    { label: 'Dec 2024', date: '2024-12-31', value: 23.95 },  // $189.30 ÷ 7.91
    { label: 'Mar 2025', date: '2025-03-31', value: 17.52 },  // $154.64 ÷ 8.83
    { label: 'Jun 2025', date: '2025-06-30', value: 19.06 },  // $176.23 ÷ 9.25
    { label: 'Sep 2025', date: '2025-09-30', value: 24.32 },  // $243.10 ÷ 10.00
    { label: 'Dec 2025', date: '2025-12-31', value: 28.97 },  // $313.00 ÷ 10.81
    { label: 'Mar 2026', date: '2026-03-31', value: 26.73 },  // $287.56 ÷ 10.76
    { label: 'Jun 2026', date: '2026-06-30', value: 31.62 },  // $357.37 ÷ 11.30
    { label: 'Sep 2026', date: '2026-09-30', value: 31.00 },  // $344.08 ÷ 11.10
  ],
  sliderConfig: {
    sections: [
      {
        section: 'P/E Valuation',
        items: [
          { key: 'y1', label: '1-year forward EPS', min: 5, max: 20, step: 0.01, fmt: 'dlr' },
          { key: 'y2', label: '2-year forward EPS', min: 5, max: 25, step: 0.01, fmt: 'dlr' },
          { key: 'minMultiple', label: 'Min P/E multiple', min: 10, max: 50, step: 0.1, fmt: 'multiple' },
          { key: 'maxMultiple', label: 'Max P/E multiple', min: 10, max: 60, step: 0.1, fmt: 'multiple' },
          { key: 'projGrowth', label: 'Projection growth g', min: 5, max: 40, step: 0.1, fmt: 'percent' },
        ],
      },
      {
        section: 'FY2026 Revenue Model',
        items: [
          { key: 'revQ1', label: 'Q1 Jan–Mar 2026 ($B)', min: 60, max: 150, step: 0.5, fmt: 'billion' },
          { key: 'revQ2', label: 'Q2 Apr–Jun 2026 ($B)', min: 60, max: 160, step: 0.5, fmt: 'billion' },
          { key: 'revQ3', label: 'Q3 Jul–Sep 2026 ($B)', min: 60, max: 170, step: 0.5, fmt: 'billion' },
          { key: 'revQ4', label: 'Q4 Oct–Dec 2026 ($B)', min: 60, max: 180, step: 0.5, fmt: 'billion' },
        ],
      },
    ],
  },
}

export const TICKER_CONFIG = {
  NVDA: NVDA_CONFIG,
  BX: BX_CONFIG,
  GOOGL: GOOGL_CONFIG,
}

// ─── Staleness guard ─────────────────────────────────────────────────────────
// 100 rather than 90 gives a grace period past quarter-end for the release itself.
export const STALENESS_THRESHOLD_DAYS = 100
// Reported results are dated by fiscal quarter end, and the next quarter's
// release lands about 110–125 days after that (91–98 days to the next quarter
// end, then 3–4 weeks to the release). Past this, a quarter has been missed.
export const RESULTS_STALENESS_DAYS = 125

/** Whole days elapsed since an ISO date (UTC-parsed). */
export function daysSince(isoDate, now = new Date()) {
  return Math.floor((now.getTime() - Date.parse(isoDate)) / 86_400_000)
}

/** Newest asOf across a ticker's dated financial inputs (meta fields + historical series). */
export function mostRecentAsOf(ticker, config = TICKER_CONFIG) {
  const cfg = config[ticker]
  if (!cfg) return null
  const dates = []
  for (const key of ['ttmEpsMeta', 'ttmDePerShareMeta', 'baseValueMeta', 'forwardMeta']) {
    if (cfg[key]?.asOf) dates.push(cfg[key].asOf)
  }
  for (const entry of cfg.historicalMultiple ?? []) {
    if (entry.date) dates.push(entry.date)
  }
  return dates.length ? dates.sort().at(-1) : null  // ISO dates sort lexicographically
}

/** Quarter end of the latest reported results behind the live multiple. */
export function resultsAsOf(ticker, config = TICKER_CONFIG) {
  const cfg = config[ticker]
  return cfg?.ttmEpsMeta?.asOf ?? cfg?.ttmDePerShareMeta?.asOf ?? null
}

/**
 * The date the staleness note should cite, or null when the inputs are current.
 * Two tests: the reported results are a quarter behind (a newer consensus
 * snapshot must not hide a missed earnings release), or nothing at all has
 * been refreshed within the general threshold.
 */
export function staleAsOf(ticker, now = new Date(), config = TICKER_CONFIG) {
  const results = resultsAsOf(ticker, config)
  if (results != null && daysSince(results, now) > RESULTS_STALENESS_DAYS) return results
  const newest = mostRecentAsOf(ticker, config)
  return newest != null && daysSince(newest, now) > STALENESS_THRESHOLD_DAYS ? newest : null
}

/** True when a ticker's financial inputs are stale by either test above. */
export function isStale(ticker, now = new Date(), config = TICKER_CONFIG) {
  return staleAsOf(ticker, now, config) != null
}

/**
 * Helper: deep-clone config for reactive mutation.
 * Used on mount to create a reactive store that survives slider changes.
 */
export function cloneConfigForReactive(config) {
  return JSON.parse(JSON.stringify(config))
}

/**
 * Helper: reset a reactive store back to config defaults.
 * Call this from scenario preset buttons.
 */
export function resetConfigToDefaults(reactiveStore, originalConfig) {
  const fresh = cloneConfigForReactive(originalConfig)
  Object.assign(reactiveStore, fresh)
}

/**
 * Helper: apply a scenario preset to a reactive store.
 * Scenario defines seedValues, growthStages, terminal, and multipleBand.
 * The forward/y1/y2 are computed from seedValues or not applied (left as-is).
 */
export function applyScenario(reactiveStore, scenarioKey, tickerConfig) {
  if (!tickerConfig.scenarios || !tickerConfig.scenarios[scenarioKey]) {
    console.warn(`Scenario '${scenarioKey}' not found in ${tickerConfig.ticker} config`)
    return
  }

  const scenario = tickerConfig.scenarios[scenarioKey]

  // Apply scenario fields to the store
  if (scenario.seedValues !== undefined) {
    reactiveStore.seedValues = JSON.parse(JSON.stringify(scenario.seedValues))
  }
  if (scenario.growthStages !== undefined) {
    reactiveStore.growthStages = JSON.parse(JSON.stringify(scenario.growthStages))
  }
  if (scenario.terminal !== undefined) {
    reactiveStore.terminal = JSON.parse(JSON.stringify(scenario.terminal))
  }
  // Scenarios don't define CAPM — applying one resets CAPM to the ticker
  // default so the dirty-state (which includes capm) clears on reset.
  if (tickerConfig.capm != null) {
    reactiveStore.capm = JSON.parse(JSON.stringify(tickerConfig.capm))
  }

  if (scenario.multipleBand !== undefined) {
    reactiveStore.multipleBand = JSON.parse(JSON.stringify(scenario.multipleBand))
  }
}
