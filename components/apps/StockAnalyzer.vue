<script setup>
import { ref, reactive, computed, watch, onMounted, onUnmounted } from 'vue'
import { buildProjectionChart } from '~/composables/useProjectionChart.js'
import {
  computeHistoricalStats,
  computeLinearTrend,
  gainLinkStats,
  computeStagedDCF,
  getVerdict,
} from '~/composables/useStockValuation.js'
import { TICKER_CONFIG, cloneConfigForReactive, resetConfigToDefaults, applyScenario, staleAsOf, resultsAsOf, daysSince } from '~/config/tickerConfig.mjs'
import { DEFAULT_WATCHLIST } from '~/config/watchlist.mjs'
import { groupWatchlist, nameOf, compactFromMillions, rangePosition, usd } from '~/composables/useWatchlist.js'

// ─── Chart.js (dynamic import — SSR-safe) ─────────────────────
let ChartJS = null
let nProjChart = null, nRevChart = null, nDcfChart = null
let bProjChart = null, bDeChart = null, bDeGainChart = null
let gProjChart = null, gRevChart = null, gHistPeChart = null, gEpsGainChart = null, gDcfChart = null
let nHistPeChart = null, nEpsGainChart = null, bHistPdeChart = null

// API key now server-only — all Finnhub calls go through /api/finnhub/*
// No FINNHUB_KEY on the client.

const activeTab = ref('nvda')

const prices = reactive({})
const prevPrices = reactive({})
const dayRanges = reactive({})   // ticker → { o, h, l } from the latest quote
const refStats = reactive({})    // ticker → { mcap, avgVol, hi52, lo52 } (daily)

// ─── Price resolution state ───────────────────────────────────
// ticker → 'pending' | 'resolved' | 'error'. Verdicts, live multiples, and
// "% from today" figures are suppressed until 'resolved' — never computed
// from the config fallback price. Once resolved, a failed poll does not
// downgrade the state (a stale real price is still a real price).
const priceStates = reactive({})
const nPriceState = computed(() => priceStates['NVDA'] ?? 'pending')
const bPriceState = computed(() => priceStates['BX'] ?? 'pending')
const gPriceState = computed(() => priceStates['GOOGL'] ?? 'pending')
const nPriceReady = computed(() => nPriceState.value === 'resolved')
const bPriceReady = computed(() => bPriceState.value === 'resolved')
const gPriceReady = computed(() => gPriceState.value === 'resolved')

// ─── Staleness guard ──────────────────────────────────────────
// Informational amber note when a ticker's reported results are a quarter
// behind, or its newest financial input is older than
// STALENESS_THRESHOLD_DAYS. Unrelated to price pending/error states.
// clientNow is set on mount so SSR and client render identically.
const clientNow = ref(null)
const staleness = computed(() => {
  if (!clientNow.value) return {}
  const out = {}
  for (const t of ['NVDA', 'BX', 'GOOGL']) {
    const asOf = staleAsOf(t, clientNow.value)
    if (asOf) {
      out[t] = {
        results: asOf === resultsAsOf(t),
        days: daysSince(asOf, clientNow.value),
        formatted: new Date(asOf).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }),
      }
    }
  }
  return out
})
const statusText = ref('Fetching prices...')
const livePaused = ref(false)
const POLL_INTERVAL_MS = 30_000
// The watchlist is ~40 symbols, one Finnhub call each against a 60/min
// budget, so it refreshes every other tick and only while its tab is open.
const WATCHLIST_EVERY_TICKS = 2
let pollTimer = null
let pollTick = 0

// ─── Per-ticker reactive stores (cloned from config on mount) ───
const nvdaState = reactive({})
const bxState = reactive({})
const googlState = reactive({})

// ─── Sidebar ──────────────────────────────────────────────────
const isLg = ref(true)
const sidebarOpen = ref(false)
const sidebarScrollEl = ref(null)

function checkBreakpoint() {
  const wasLg = isLg.value
  isLg.value = window.matchMedia('(min-width: 1024px)').matches
  if (wasLg !== isLg.value) sidebarOpen.value = isLg.value
}
function toggleSidebar() { sidebarOpen.value = !sidebarOpen.value }

// ─── Scenario preset handler ───────────────────────────────────
const nLastScenario = ref(TICKER_CONFIG.NVDA.defaultScenario ?? null)
function applyNVDAScenario(scenarioKey) {
  applyScenario(nvdaState, scenarioKey, TICKER_CONFIG.NVDA)
  nLastScenario.value = scenarioKey
  // The conviction ladder is rebuilt from the new band — a prior signal from
  // the old band must not pin the verdict through hysteresis.
  nConvictionPrior.value = null
}

// ─── NVDA Historical P/E seed ─────────────────────────────────
// Hardcoded 7-quarter seed (newest first). Chart reverses to chronological.
// Overridden at mount if Finnhub returns ≥8 quarters since 2016.
// Canonical completed-quarter series from config.historicalMultiple (dated,
// chronological, single source of truth). NEVER overwritten by API data —
// Finnhub contributes only the live "Current" point (price ÷ TTM EPS).
const NVDA_PE_CANONICAL = TICKER_CONFIG.NVDA.historicalMultiple

// Live current-quarter P/E — appended only once the quote resolves.
// Denominator is the ROLLING TTM normalized EPS (config ttmEps), not the
// annual baseValue: FY2026 − Q1 FY2026 + Q1 FY2027.
const nCurrentPE = computed(() =>
  nPriceReady.value ? +(nvdaPrice.value / TICKER_CONFIG.NVDA.ttmEps).toFixed(2) : null
)

// Newest-first (existing orientation; charts reverse to chronological).
const nHistPE = computed(() => {
  const series = nCurrentPE.value != null
    ? [...NVDA_PE_CANONICAL, { label: 'Current', value: nCurrentPE.value }]
    : [...NVDA_PE_CANONICAL]
  return series.reverse()
})

// ─── BX Historical P/DE data (static quarterly base + live current point) ────
// Finnhub supplies the live price. BX distributable earnings come from company
// filings because Finnhub basic-financials does not expose non-GAAP DE/share.
// Sourced from config (ttmDePerShare) — refresh there when new quarters land.
const BX_LATEST_DE_SOURCE = {
  label: TICKER_CONFIG.BX.ttmDeLabel,
  dePerShare: TICKER_CONFIG.BX.ttmDePerShare,
  source: `Blackstone ${TICKER_CONFIG.BX.ttmDeQuarter.label} earnings release`,
  quarter: TICKER_CONFIG.BX.ttmDeQuarter,
}
// Quarter-end close (Yahoo Finance) ÷ LTM DE/share from that quarter's release,
// newest first. Kept in config (historicalMultiple) with the other BX inputs.
const BX_HIST_PDE = TICKER_CONFIG.BX.historicalMultiple

const BX_DE_VS_GAIN = [
  // DE/share is Blackstone non-GAAP DE per common share. Capital gain excludes distributions.
  { year: '2021', de: 6.17, deGain: 84.7, cap: 99.65 },
  { year: '2022', de: 6.63, deGain:  7.5, cap: -42.66 },
  { year: '2023', de: 5.06, deGain: -23.7, cap: 76.47 },
  { year: '2024', de: 5.97, deGain: 17.9, cap: 31.70 },
  { year: '2025', de: 5.57, deGain: -6.7, cap: -10.60 },
]

// ─── EPS vs Capital Gain historical evidence ──────────────────
const EPS_VS_GAIN = [
  // FY2017–FY2020: from original spreadsheet (source of truth)
  { year: 'FY2017', eps: 182.87, cap: 223.91 },
  { year: 'FY2018', eps:  79.81, cap:  81.27 },
  { year: 'FY2019', eps: -48.31, cap: -30.94 },
  { year: 'FY2020', eps:  66.32, cap:  76.09 },
  // FY2021–FY2026: sourced from MacroTrends (EPS YoY) + Slickcharts (cap gain)
  { year: 'FY2021', eps: 147.06, cap: 125.29 },
  { year: 'FY2022', eps: -55.00, cap:  -50.31 },
  { year: 'FY2023', eps: -55.00, cap: 238.87 },
  { year: 'FY2024', eps: 600.00, cap: 171.17 },
  { year: 'FY2025', eps: 147.06, cap:  38.88 },
  { year: 'FY2026', eps:  66.67, cap:  -36.08 },  // $119.22 (Dec 15, 2026) vs $186.50 (Dec 31, 2025)
]

// ─── GOOGL Historical P/E seed ────────────────────────────────
// Newest-first. Overridden at mount if Finnhub returns ≥8 quarters since 2016.
// Canonical completed-quarter series from config (see NVDA note).
const GOOGL_PE_CANONICAL = TICKER_CONFIG.GOOGL.historicalMultiple

// Denominator is the ROLLING TTM diluted EPS ex-equity-gains (config ttmEps),
// not the annual baseValue.
const gCurrentPE = computed(() =>
  gPriceReady.value ? +(googlPrice.value / TICKER_CONFIG.GOOGL.ttmEps).toFixed(2) : null
)

const gHistPE = computed(() => {
  const series = gCurrentPE.value != null
    ? [...GOOGL_PE_CANONICAL, { label: 'Current', value: gCurrentPE.value }]
    : [...GOOGL_PE_CANONICAL]
  return series.reverse()
})

// ─── GOOGL EPS vs Capital Gain ────────────────────────────────
// EPS YoY from MacroTrends, capital gain from Slickcharts (calendar year).
// Fiscal year = calendar year — no offset needed unlike NVDA.
const GOOGL_EPS_VS_GAIN = [
  { year: '2017', eps:  19.15, cap:  32.93 },
  { year: '2018', eps:   3.46, cap:  -0.80 },
  { year: '2019', eps:  12.20, cap:  28.18 },
  { year: '2020', eps:  19.11, cap:  30.85 },
  { year: '2021', eps:  91.43, cap:  65.30 },
  { year: '2022', eps: -20.97, cap: -39.09 },
  { year: '2023', eps:  27.19, cap:  58.32 },
  { year: '2024', eps:  38.62, cap:  35.51 },
  { year: '2025', eps:  34.45, cap:  65.35 },
]

// ─── Computed getters/setters over reactive stores ──────────────
// Store is the single source of truth. Computed refs expose store fields.
// Template binds to computed, not to hardcoded refs.

// NVDA computed refs
const nEps1 = computed({
  get: () => nvdaState.forward?.y1 ?? TICKER_CONFIG.NVDA.forward.y1,
  set: (v) => { nvdaState.forward.y1 = v }
})
const nEps2 = computed({
  get: () => nvdaState.forward?.y2 ?? TICKER_CONFIG.NVDA.forward.y2,
  set: (v) => { nvdaState.forward.y2 = v }
})
const nPeMin = computed({
  get: () => nvdaState.multipleBand?.min ?? TICKER_CONFIG.NVDA.multipleBand.min,
  set: (v) => { nvdaState.multipleBand.min = v }
})
const nPeMax = computed({
  get: () => nvdaState.multipleBand?.max ?? TICKER_CONFIG.NVDA.multipleBand.max,
  set: (v) => { nvdaState.multipleBand.max = v }
})
const nG = computed({
  get: () => nvdaState.projectionGrowth ?? TICKER_CONFIG.NVDA.projectionGrowth,
  set: (v) => { nvdaState.projectionGrowth = v }
})
const nG5 = computed({
  get: () => {
    const stages = nvdaState.growthStages ?? TICKER_CONFIG.NVDA.growthStages
    return (stages?.[0]?.rate ?? 0) * 100
  },
  set: (v) => { /* read-only; derived from staged growth config */ }
})
const nH5 = computed({
  get: () => {
    const stages = nvdaState.growthStages ?? TICKER_CONFIG.NVDA.growthStages
    return (stages?.[stages.length - 1]?.rate ?? 0) * 100
  },
  set: (v) => { /* read-only; derived from staged growth config */ }
})
const nD = computed({
  get: () => +(nDiscountRate.value * 100).toFixed(2),
  set: (v) => { /* read-only; discount rate is CAPM-derived */ }
})
const nCapmRf = computed({
  get: () => +((nvdaState.capm?.rf ?? TICKER_CONFIG.NVDA.capm.rf) * 100).toFixed(2),
  set: (v) => { if (Number.isFinite(v) && nvdaState.capm) nvdaState.capm.rf = v / 100 }
})
const nCapmErp = computed({
  get: () => +((nvdaState.capm?.erp ?? TICKER_CONFIG.NVDA.capm.erp) * 100).toFixed(2),
  set: (v) => { if (Number.isFinite(v) && nvdaState.capm) nvdaState.capm.erp = v / 100 }
})
const nCapmBeta = computed({
  get: () => nvdaState.capm?.beta ?? TICKER_CONFIG.NVDA.capm.beta,
  set: (v) => { if (Number.isFinite(v) && nvdaState.capm) nvdaState.capm.beta = v }
})
const nBaseEPS = computed({
  get: () => nvdaState.baseValue ?? TICKER_CONFIG.NVDA.baseValue,
  set: (v) => { nvdaState.baseValue = v }
})
const nR1 = computed({
  get: () => nvdaState.revenueModel?.q1 ?? TICKER_CONFIG.NVDA.revenueModel.q1,
  set: (v) => { nvdaState.revenueModel.q1 = v }
})
const nR2 = computed({
  get: () => nvdaState.revenueModel?.q2 ?? TICKER_CONFIG.NVDA.revenueModel.q2,
  set: (v) => { nvdaState.revenueModel.q2 = v }
})
const nR3 = computed({
  get: () => nvdaState.revenueModel?.q3 ?? TICKER_CONFIG.NVDA.revenueModel.q3,
  set: (v) => { nvdaState.revenueModel.q3 = v }
})
const nR4 = computed({
  get: () => nvdaState.revenueModel?.q4 ?? TICKER_CONFIG.NVDA.revenueModel.q4,
  set: (v) => { nvdaState.revenueModel.q4 = v }
})

// BX computed refs
const bDe1 = computed({
  get: () => bxState.forward?.y1 ?? TICKER_CONFIG.BX.forward.y1,
  set: (v) => { bxState.forward.y1 = v }
})
const bDe2 = computed({
  get: () => bxState.forward?.y2 ?? TICKER_CONFIG.BX.forward.y2,
  set: (v) => { bxState.forward.y2 = v }
})
const bPay = computed({
  get: () => bxState.payoutRatio ?? TICKER_CONFIG.BX.payoutRatio,
  set: (v) => { bxState.payoutRatio = v }
})
const bPMin = computed({
  get: () => bxState.multipleBand?.min ?? TICKER_CONFIG.BX.multipleBand.min,
  set: (v) => { bxState.multipleBand.min = v }
})
const bPMax = computed({
  get: () => bxState.multipleBand?.max ?? TICKER_CONFIG.BX.multipleBand.max,
  set: (v) => { bxState.multipleBand.max = v }
})
const bG = computed({
  get: () => bxState.projectionGrowth ?? TICKER_CONFIG.BX.projectionGrowth,
  set: (v) => { bxState.projectionGrowth = v }
})
const bD = computed({
  get: () => +(bDiscountRate.value * 100).toFixed(2),
  set: (v) => { /* read-only; discount rate is CAPM-derived */ }
})
const bCapmRf = computed({
  get: () => +((bxState.capm?.rf ?? TICKER_CONFIG.BX.capm.rf) * 100).toFixed(2),
  set: (v) => { if (Number.isFinite(v) && bxState.capm) bxState.capm.rf = v / 100 }
})
const bCapmErp = computed({
  get: () => +((bxState.capm?.erp ?? TICKER_CONFIG.BX.capm.erp) * 100).toFixed(2),
  set: (v) => { if (Number.isFinite(v) && bxState.capm) bxState.capm.erp = v / 100 }
})
const bCapmBeta = computed({
  get: () => bxState.capm?.beta ?? TICKER_CONFIG.BX.capm.beta,
  set: (v) => { if (Number.isFinite(v) && bxState.capm) bxState.capm.beta = v }
})

// GOOGL computed refs
const gEps1 = computed({
  get: () => googlState.forward?.y1 ?? TICKER_CONFIG.GOOGL.forward.y1,
  set: (v) => { googlState.forward.y1 = v }
})
const gEps2 = computed({
  get: () => googlState.forward?.y2 ?? TICKER_CONFIG.GOOGL.forward.y2,
  set: (v) => { googlState.forward.y2 = v }
})
const gPeMin = computed({
  get: () => googlState.multipleBand?.min ?? TICKER_CONFIG.GOOGL.multipleBand.min,
  set: (v) => { googlState.multipleBand.min = v }
})
const gPeMax = computed({
  get: () => googlState.multipleBand?.max ?? TICKER_CONFIG.GOOGL.multipleBand.max,
  set: (v) => { googlState.multipleBand.max = v }
})
const gG = computed({
  get: () => googlState.projectionGrowth ?? TICKER_CONFIG.GOOGL.projectionGrowth,
  set: (v) => { googlState.projectionGrowth = v }
})
const gG5 = computed({
  get: () => {
    const stages = googlState.growthStages ?? TICKER_CONFIG.GOOGL.growthStages
    return (stages?.[0]?.rate ?? 0) * 100
  },
  set: (v) => { /* read-only; derived from staged growth config */ }
})
const gH5 = computed({
  get: () => {
    const stages = googlState.growthStages ?? TICKER_CONFIG.GOOGL.growthStages
    return (stages?.[stages.length - 1]?.rate ?? 0) * 100
  },
  set: (v) => { /* read-only; derived from staged growth config */ }
})
const gDiscountRate = computed(() => {
  const capm = TICKER_CONFIG.GOOGL.capm
  return capm ? capm.rf + capm.beta * capm.erp : TICKER_CONFIG.GOOGL.discountRateOverride
})
const gD = computed({
  get: () => +(gDiscountRate.value * 100).toFixed(2),
  set: (v) => { /* read-only; CAPM from config */ }
})
const gBaseEPS = computed({
  get: () => googlState.baseValue ?? TICKER_CONFIG.GOOGL.baseValue,
  set: (v) => { googlState.baseValue = v }
})
const gR1 = computed({
  get: () => googlState.revenueModel?.q1 ?? TICKER_CONFIG.GOOGL.revenueModel.q1,
  set: (v) => { googlState.revenueModel.q1 = v }
})
const gR2 = computed({
  get: () => googlState.revenueModel?.q2 ?? TICKER_CONFIG.GOOGL.revenueModel.q2,
  set: (v) => { googlState.revenueModel.q2 = v }
})
const gR3 = computed({
  get: () => googlState.revenueModel?.q3 ?? TICKER_CONFIG.GOOGL.revenueModel.q3,
  set: (v) => { googlState.revenueModel.q3 = v }
})
const gR4 = computed({
  get: () => googlState.revenueModel?.q4 ?? TICKER_CONFIG.GOOGL.revenueModel.q4,
  set: (v) => { googlState.revenueModel.q4 = v }
})

// ─── Slider configs ───────────────────────────────────────────
const dlr = n => '$' + n.toFixed(2)
const pct = (n, d = 1) => (n >= 0 ? '+' : '') + (n * 100).toFixed(d) + '%'
const colCls = n => n >= 0 ? 'pos' : 'neg'
const absDlr = n => (n >= 0 ? '+$' : '\u2212$') + Math.abs(n).toFixed(2)
const fmtX = v => v.toFixed(1) + '\u00d7'
const pctPoint = n => +(n * 100).toFixed(2)

function computeDcfBreakdown({ baseEPS, g5, h5, d, terminalMultiplier }) {
  let ann = baseEPS
  let pvEarnings = 0
  for (let y = 1; y <= 5; y++) {
    ann *= (1 + g5)
    pvEarnings += ann / Math.pow(1 + d, y)
  }
  for (let y = 6; y <= 10; y++) {
    ann *= (1 + h5)
    pvEarnings += ann / Math.pow(1 + d, y)
  }
  const terminalValue = ann * terminalMultiplier
  const pvTerminal = terminalValue / Math.pow(1 + d, 10)
  return {
    yr5EPS: baseEPS * Math.pow(1 + g5, 5),
    yr10EPS: ann,
    pvEarnings,
    terminalValue,
    pvTerminal,
    floor: pvEarnings + pvTerminal,
  }
}

// ─── Slider config key → computed ref mapper ─────────────────────
function buildSliderSections(ticker, sliderConfig, refMap, fmtMap) {
  return sliderConfig.sections.map(section => ({
    section: section.section,
    items: section.items.map(item => {
      const model = refMap[item.key]
      const fmtFn = fmtMap[item.fmt]
      return {
        label: item.label,
        model,
        min: item.min,
        max: item.max,
        step: item.step,
        fmt: fmtFn
      }
    })
  }))
}

// Format functions (used in computed() refs will format display)
const formatters = {
  dlr: v => dlr(v),
  multiple: v => fmtX(v),
  percent: v => v.toFixed(1) + '%',
  billion: v => '$' + v.toFixed(1) + 'B',
  decimal: v => v.toFixed(2),
}

// ─── Dynamic slider generation from config ─────────────────────

// NVDA: map config keys to computed refs
const nvdaSliders = buildSliderSections('NVDA', TICKER_CONFIG.NVDA.sliderConfig, {
  y1: nEps1, y2: nEps2,
  minMultiple: nPeMin, maxMultiple: nPeMax,
  projGrowth: nG,
  baseValue: nBaseEPS,
  dcfG5: nG5, dcfH5: nH5, discountRate: nD,
  capmRf: nCapmRf, capmErp: nCapmErp, capmBeta: nCapmBeta,
  revQ1: nR1, revQ2: nR2, revQ3: nR3, revQ4: nR4,
}, formatters)

// BX: map config keys to computed refs
const bxSliders = buildSliderSections('BX', TICKER_CONFIG.BX.sliderConfig, {
  y1: bDe1, y2: bDe2,
  payoutRatio: bPay,
  minMultiple: bPMin, maxMultiple: bPMax,
  projGrowth: bG,
  discountRate: bD,
  capmRf: bCapmRf, capmErp: bCapmErp, capmBeta: bCapmBeta,
}, formatters)

// GOOGL: map config keys to computed refs
const googlSliders = buildSliderSections('GOOGL', TICKER_CONFIG.GOOGL.sliderConfig, {
  y1: gEps1, y2: gEps2,
  minMultiple: gPeMin, maxMultiple: gPeMax,
  projGrowth: gG,
  baseValue: gBaseEPS,
  dcfG5: gG5, dcfH5: gH5, discountRate: gD,
  revQ1: gR1, revQ2: gR2, revQ3: gR3, revQ4: gR4,
}, formatters)

const currentSliders = computed(() => {
  if (activeTab.value === 'nvda')  return nvdaSliders
  if (activeTab.value === 'bx')    return bxSliders
  if (activeTab.value === 'googl') return googlSliders
  return []
})

// ─── Watchlist ────────────────────────────────────────────────
// v2: the default list was replaced — a v1 list saved in a visitor's browser
// would otherwise hide it.
const WATCHLIST_KEY = 'sa-stock-watchlist-v2'

function normalizeWatchlist(raw) {
  if (!Array.isArray(raw)) return []
  const seen = new Set()
  return raw.reduce((out, item) => {
    const t = String(item).trim().toUpperCase()
    if (!t || !/^[A-Z0-9.\-]{1,16}$/.test(t) || seen.has(t)) return out
    seen.add(t); out.push(t); return out
  }, [])
}

const watchlist = ref([...DEFAULT_WATCHLIST])
if (import.meta.client) {
  try {
    const stored = localStorage.getItem(WATCHLIST_KEY)
    if (stored) {
      const n = normalizeWatchlist(JSON.parse(stored))
      if (n.length) watchlist.value = n
    }
  } catch { /* ignore */ }
}
const newTicker = ref('')
const watchlistIsDefault = computed(() =>
  watchlist.value.length === DEFAULT_WATCHLIST.length && watchlist.value.every((t, i) => t === DEFAULT_WATCHLIST[i]))

// ─── Canvas refs ──────────────────────────────────────────────
const nProjCanvas    = ref(null)
const nRevCanvas     = ref(null)
const nHistPeCanvas  = ref(null)
const nEpsGainCanvas = ref(null)
const nDcfCanvas     = ref(null)
const bProjCanvas    = ref(null)
const bDeCanvas      = ref(null)
const bDeGainCanvas  = ref(null)
const bHistPdeCanvas = ref(null)
const gProjCanvas    = ref(null)
const gRevCanvas     = ref(null)
const gHistPeCanvas  = ref(null)
const gEpsGainCanvas = ref(null)
const gDcfCanvas     = ref(null)

// ─── Misc state ───────────────────────────────────────────────
const nvdaGlossaryOpen  = ref(false)
const bxGlossaryOpen    = ref(false)
const googlGlossaryOpen = ref(false)
const nProjZoomed       = ref(false)
const bProjZoomed       = ref(false)
const gProjZoomed       = ref(false)

// ─── NVDA computed ────────────────────────────────────────────
const nvdaPrice   = computed(() => prices['NVDA'] || TICKER_CONFIG.NVDA.priceFallback)
const nvdaPrev    = computed(() => prevPrices['NVDA'] || nvdaPrice.value)
const nvdaChg     = computed(() => nvdaPrice.value - nvdaPrev.value)
const nvdaChgPct  = computed(() => nvdaChg.value / nvdaPrev.value)

const nP1h = computed(() => nEps1.value * nPeMax.value)
const nP1l = computed(() => nEps1.value * nPeMin.value)
const nP2h = computed(() => nEps2.value * nPeMax.value)
const nP2l = computed(() => nEps2.value * nPeMin.value)

const n1Range    = computed(() => `${dlr(nP1l.value)}\u2013${dlr(nP1h.value)}`)
const n2Range    = computed(() => `${dlr(nP2l.value)}\u2013${dlr(nP2h.value)}`)
const n1RangeSub = computed(() => `${pct((nP1l.value - nvdaPrice.value) / nvdaPrice.value)} to ${pct((nP1h.value - nvdaPrice.value) / nvdaPrice.value)}`)
const n2RangeSub = computed(() => `${pct((nP2l.value - nvdaPrice.value) / nvdaPrice.value)} to ${pct((nP2h.value - nvdaPrice.value) / nvdaPrice.value)}`)

// NVDA Staged DCF with CAPM-derived discount rate
const nDiscountRate = computed(() => {
  const capm = nvdaState.capm ?? TICKER_CONFIG.NVDA.capm
  if (capm) {
    return capm.rf + capm.beta * capm.erp
  }
  return TICKER_CONFIG.NVDA.discountRateOverride / 100  // fallback (not used for NVDA)
})

const nDcfFull = computed(() => computeStagedDCF({
  baseValue: nvdaState.baseValue ?? TICKER_CONFIG.NVDA.baseValue,
  seedValues: nvdaState.seedValues ?? TICKER_CONFIG.NVDA.seedValues,
  growthStages: nvdaState.growthStages ?? TICKER_CONFIG.NVDA.growthStages,
  terminal: nvdaState.terminal ?? TICKER_CONFIG.NVDA.terminal,
  discountRate: nDiscountRate.value,
}))

const nFloor = computed(() => nDcfFull.value.intrinsic)
const nTerminalDiverges = computed(() => nDcfFull.value.terminalDiverges)
const nTerminalPercent = computed(() => nDcfFull.value.terminalAsPercentOfIntrinsic)

// ─── Staged-growth editor + value path (model inputs UI) ────────────────────
const nGrowthStages = computed(() => nvdaState.growthStages ?? TICKER_CONFIG.NVDA.growthStages)
const nSeedValues = computed(() => nvdaState.seedValues ?? TICKER_CONFIG.NVDA.seedValues ?? [])
const nTerminal = computed(() => nvdaState.terminal ?? TICKER_CONFIG.NVDA.terminal)

function nAddGrowthStage() {
  if (nvdaState.growthStages) nvdaState.growthStages.push({ years: 1, rate: 0.10 })
}
function nRemoveGrowthStage(i) {
  if (nvdaState.growthStages && nvdaState.growthStages.length > 1) nvdaState.growthStages.splice(i, 1)
}
function nSetStageYears(stage, v) {
  const y = Math.round(+v)
  if (Number.isFinite(y) && y >= 1 && y <= 20) stage.years = y
}
function nSetStageRate(stage, v) {
  const r = +v
  if (Number.isFinite(r)) stage.rate = r / 100
}
function nSetTerminalGrowth(v) {
  const g = +v
  if (Number.isFinite(g) && nvdaState.terminal) nvdaState.terminal.growth = g / 100
}
function nSetTerminalYears(v) {
  const y = Math.round(+v)
  if (Number.isFinite(y) && y >= 1 && y <= 50 && nvdaState.terminal) nvdaState.terminal.years = y
}
function nSetPerpetualGrowth(v) {
  const g = +v
  if (Number.isFinite(g) && g >= 0 && g <= 10 && nvdaState.terminal) nvdaState.terminal.perpetualGrowth = g / 100
}

// Value path rows: seed years are consensus INPUTS, the rest are model output.
const nValuePath = computed(() => {
  const seedCount = nSeedValues.value?.length ?? 0
  return nDcfFull.value.valuePath.map((v, i) => ({
    year: i + 1,
    value: v,
    consensus: i < seedCount,
  }))
})

// Keep old breakdown for backward compatibility (will be replaced by nDcfFull)
const nDcfBreakdown = computed(() => {
  const full = nDcfFull.value
  return {
    valuePath: full.valuePath,
    pvPath: full.pvPath,
    intrinsic: full.intrinsic,
    Rx: full.Rx,
    mult: full.mult,
    terminalNumerator: full.terminalNumerator,
    pvTerminal: full.pvTerminal,
    pvFade: full.pvFade,
    pvPerpetual: full.pvPerpetual,
    perpetualDiverges: full.perpetualDiverges,
    pvEarnings: full.intrinsic - full.pvTerminal,
    floor: full.intrinsic,
    yr5EPS: full.valuePath[4] ?? 0,
    yr10EPS: full.valuePath[full.valuePath.length - 1] ?? 0,
  }
})
const nVsFloor = computed(() => (nFloor.value - nvdaPrice.value) / nvdaPrice.value)

// ─── Scenario comparison: compute all three scenario floors ─────────────────
const nScenarioFloors = computed(() => {
  const scenarios = TICKER_CONFIG.NVDA.scenarios
  const results = {}

  for (const [key, scenario] of Object.entries(scenarios)) {
    const dcf = computeStagedDCF({
      baseValue: TICKER_CONFIG.NVDA.baseValue,
      seedValues: scenario.seedValues,
      growthStages: scenario.growthStages,
      terminal: scenario.terminal,
      discountRate: nDiscountRate.value,
    })
    results[key] = {
      floor: dcf.intrinsic,
      yr10EPS: dcf.valuePath[dcf.valuePath.length - 1],
    }
  }
  return results
})

// Revenue → EPS bridge, from the latest reported non-GAAP income statement
// (config earningsModel). Net margin = GM × (1 − opex share of gross profit)
// × (1 − tax); EPS per $1B of revenue = net margin ÷ diluted shares (B).
// EPS-vs-price figures for the evidence card, computed from the yearly table
// it charts (EPS_VS_GAIN) so they move when a row does.
const N_GAIN_LINK = gainLinkStats(EPS_VS_GAIN.map(d => ({ x: d.eps, y: d.cap })))
const nGainLink = {
  years: N_GAIN_LINK.n,
  correlation: N_GAIN_LINK.correlation.toFixed(2),
  slope: N_GAIN_LINK.slope.toFixed(2),
  epsCagr: N_GAIN_LINK.xCagr.toFixed(0),
  priceCagr: N_GAIN_LINK.yCagr.toFixed(0),
}
const G_GAIN_LINK = gainLinkStats(GOOGL_EPS_VS_GAIN.map(d => ({ x: d.eps, y: d.cap })))
const gGainLink = {
  correlation: G_GAIN_LINK.correlation.toFixed(2),
  slope: G_GAIN_LINK.slope.toFixed(2),
}
const longDate = iso => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })
const nCaveat = TICKER_CONFIG.NVDA.caveat
  ? { ...TICKER_CONFIG.NVDA.caveat, formatted: longDate(TICKER_CONFIG.NVDA.caveat.asOf) }
  : null
const nBandsSet = {
  formatted: longDate(TICKER_CONFIG.NVDA.multipleBandMeta.asOf),
  pe: TICKER_CONFIG.NVDA.multipleBandMeta.peAtReset.toFixed(1),
}
const capmNoteFor = ticker => ({
  raw: TICKER_CONFIG[ticker].capmMeta.rawBeta.toFixed(2),
  beta: TICKER_CONFIG[ticker].capm.beta.toFixed(2),
})
const nCapmNote = capmNoteFor('NVDA')
const bCapmNote = capmNoteFor('BX')
const gCapmNote = capmNoteFor('GOOGL')
// Default consensus step for the GOOGL note (config values, not the sliders).
const G_FORWARD = TICKER_CONFIG.GOOGL.forward
const gConsensusStep = {
  y1: G_FORWARD.y1.toFixed(2),
  y2: G_FORWARD.y2.toFixed(2),
  growth: ((G_FORWARD.y2 / G_FORWARD.y1 - 1) * 100).toFixed(1),
}
const N_EARNINGS = TICKER_CONFIG.NVDA.earningsModel
const N_NET_MARGIN = N_EARNINGS.grossMargin * (1 - N_EARNINGS.opexShare) * (1 - N_EARNINGS.taxRate)
const N_EPS_PER_REV_B = N_NET_MARGIN / N_EARNINGS.dilutedShares
const nEarningsNote = {
  gm: (N_EARNINGS.grossMargin * 100).toFixed(0),
  opex: (N_EARNINGS.opexShare * 100).toFixed(1),
  tax: (N_EARNINGS.taxRate * 100).toFixed(0),
  shares: N_EARNINGS.dilutedShares.toFixed(3),
  netMargin: (N_NET_MARGIN * 100).toFixed(1),
}

// Implied revenue ($B) for each scenario = Yr-10 EPS ÷ EPS per $1B of revenue
const nScenarioImpliedRev = computed(() => {
  const results = {}
  for (const [key, data] of Object.entries(nScenarioFloors.value)) {
    results[key] = data.yr10EPS / N_EPS_PER_REV_B
  }
  return results
})

// Generate comparison caption
const nScenarioCaption = computed(() => {
  const bearFloor = nScenarioFloors.value.bear?.floor ?? 0
  const baseFloor = nScenarioFloors.value.base?.floor ?? 0
  const bullFloor = nScenarioFloors.value.bull?.floor ?? 0
  const price = nvdaPrice.value

  if (nPriceState.value === 'error') {
    return 'Live price unavailable — scenario floors shown without a spot comparison.'
  }
  if (!nPriceReady.value) {
    return 'Fetching live price… scenario floors shown below.'
  }
  if (price < bearFloor) {
    return `At $${price.toFixed(2)}, NVDA is priced below the Bear case.`
  } else if (price >= bearFloor && price < baseFloor) {
    return `At $${price.toFixed(2)}, NVDA is priced between the Bear and Base cases.`
  } else if (price >= baseFloor && price < bullFloor) {
    return `At $${price.toFixed(2)}, NVDA is priced between the Base and Bull cases.`
  } else {
    return `At $${price.toFixed(2)}, NVDA is priced above the Bull case.`
  }
})

// Compute scenario numberline positions (0 to 100%)
const nScenarioLinePositions = computed(() => {
  const floors = nScenarioFloors.value
  const price = nvdaPrice.value

  const minVal = Math.min(price, floors.bear?.floor, floors.base?.floor, floors.bull?.floor) * 0.9
  const maxVal = Math.max(price, floors.bear?.floor, floors.base?.floor, floors.bull?.floor) * 1.1
  const range = maxVal - minVal

  return {
    bear: ((floors.bear?.floor - minVal) / range) * 100,
    base: ((floors.base?.floor - minVal) / range) * 100,
    bull: ((floors.bull?.floor - minVal) / range) * 100,
    price: ((price - minVal) / range) * 100,
  }
})

// Track active scenario and dirty state (derived from store vs scenario config,
// anchored on the last-applied scenario — not on edit events)
const nActiveScenario = computed(() => {
  const active = nLastScenario.value
  if (!active) return { active: null, isDirty: false }
  const scenario = TICKER_CONFIG.NVDA.scenarios?.[active]
  if (!scenario) return { active: null, isDirty: false }

  const stateSeeds = nvdaState.seedValues ?? TICKER_CONFIG.NVDA.seedValues
  const stateStages = nvdaState.growthStages ?? TICKER_CONFIG.NVDA.growthStages
  const stateTerminal = nvdaState.terminal ?? TICKER_CONFIG.NVDA.terminal
  const stateMultiple = nvdaState.multipleBand ?? TICKER_CONFIG.NVDA.multipleBand
  // Scenarios don't define CAPM — dirty means the store's capm differs from
  // the ticker default (applyScenario resets it there).
  const stateCapm = nvdaState.capm ?? TICKER_CONFIG.NVDA.capm

  const isDirty = !(
    JSON.stringify(stateSeeds) === JSON.stringify(scenario.seedValues) &&
    JSON.stringify(stateStages) === JSON.stringify(scenario.growthStages) &&
    JSON.stringify(stateTerminal) === JSON.stringify(scenario.terminal) &&
    JSON.stringify(stateMultiple) === JSON.stringify(scenario.multipleBand) &&
    JSON.stringify(stateCapm) === JSON.stringify(TICKER_CONFIG.NVDA.capm)
  )

  return { active, isDirty }
})

const nScenarioButtonLabel = computed(() => {
  const as = nActiveScenario.value
  if (!as.active) return null
  const label = TICKER_CONFIG.NVDA.scenarios[as.active].label
  return as.isDirty ? `${label} (modified)` : label
})

// Implied revenue with sanity check for staged DCF current config
const REVENUE_SANITY_CEILING = 1.5e12  // ~2x current global semiconductor industry revenue (~$750B)
const nDcfImpliedRev = computed(() => {
  const path = nDcfFull.value.valuePath
  const yr10EPS = path[path.length - 1] ?? 0
  // impliedRev ($) = Yr-10 EPS ÷ EPS per $1B of revenue, × 1e9
  const impliedRev = yr10EPS / N_EPS_PER_REV_B * 1e9

  return {
    value: impliedRev,
    flagged: impliedRev > REVENUE_SANITY_CEILING,
  }
})

// Historical P/E stats (reactive — updates if Finnhub data replaces seed)
const nHistStats = computed(() => {
  const chronological = [...nHistPE.value].reverse()
  const values = chronological.map(d => d.value)
  return computeHistoricalStats(values)
})

// Dynamic range caption — generated from the actual series, never hardcoded.
const nHistCaption = computed(() => {
  const chrono = [...nHistPE.value].reverse()
  return `Range derived from ${chrono.length} quarters, ${chrono[0].label} to ${chrono[chrono.length - 1].label}.`
})

// ─── Forward P/E trend estimate (least-squares over the series) ─────────────
const nPeTrend = computed(() =>
  computeLinearTrend([...nHistPE.value].reverse().map(d => d.value))
)
const nTrendQ12 = computed(() => nPeTrend.value.at(12))

// Consecutive quarters of multiple compression, counted from the newest point.
const nCompressionStreak = computed(() => {
  const vals = [...nHistPE.value].reverse().map(d => d.value)
  let streak = 0
  for (let i = vals.length - 1; i > 0 && vals[i] < vals[i - 1]; i--) streak++
  return streak
})

// Tension flag: trend estimate below the ACTIVE scenario's multiple band floor.
// Gated on price resolution — the trend includes the live current point.
const nTrendTension = computed(() => {
  if (!nPriceReady.value) return null
  const band = nvdaState.multipleBand ?? TICKER_CONFIG.NVDA.multipleBand
  const trendVal = nTrendQ12.value
  if (trendVal >= band.min) return null
  return { trend: trendVal, min: band.min }
})

const nRevs        = computed(() => [nR1.value, nR2.value, nR3.value, nR4.value])
const nRevTotal    = computed(() => nRevs.value.reduce((a, b) => a + b, 0))
const nQEPS        = computed(() => nRevs.value.map(r => r * N_EPS_PER_REV_B))
const nRevEPSTotal = computed(() => nQEPS.value.reduce((a, b) => a + b, 0))
const nRevQoQ      = computed(() => ((nR4.value / nR1.value) ** (1 / 3) - 1) * 100)
const nRevHit1T    = computed(() => nRevTotal.value >= 1000)
const nExpectedPrice1 = computed(() => (nP1l.value + nP1h.value) / 2)
const nExpectedPrice2 = computed(() => (nP2l.value + nP2h.value) / 2)
const nForwardEpsRows = computed(() => [
  { label: 'FY2027E', eps: nEps1.value, source: 'Yahoo normalized consensus / slider EPS' },
  { label: 'FY2028E', eps: nEps2.value, source: 'Yahoo normalized consensus / slider EPS' },
])
const nExpectedPriceRow1 = computed(() => nExpectedPrice1.value)
const nExpectedPriceRow2 = computed(() => {
  const eps = nForwardEpsRows.value[1]?.eps ?? nEps2.value
  return eps * ((nPeMin.value + nPeMax.value) / 2)
})
const nEpsGainSeries = computed(() => {
  const row1 = nForwardEpsRows.value[0]
  const row2 = nForwardEpsRows.value[1]
  const price1 = nExpectedPriceRow1.value
  const price2 = nExpectedPriceRow2.value
  return [
    ...EPS_VS_GAIN.map(d => ({ ...d, projected: false })),
    {
      year: row1.label,
      eps: pctPoint(row1.eps / nBaseEPS.value - 1),
      cap: pctPoint(price1 / nvdaPrice.value - 1),
      epsEstimate: row1.eps,
      expectedPrice: price1,
      projected: true,
      source: row1.source,
      priceSource: 'slider midpoint target',
    },
    {
      year: row2.label,
      eps: pctPoint(row2.eps / row1.eps - 1),
      cap: pctPoint(price2 / price1 - 1),
      epsEstimate: row2.eps,
      expectedPrice: price2,
      projected: true,
      source: row2.source,
      priceSource: 'EPS estimate × P/E midpoint',
    },
  ]
})

// NVDA conviction signal — current P/E vs normal historical range, resolved
// through getVerdict (hysteresis + collision-safe label). Suppressed until
// the live quote resolves — never rendered off a fallback price.
const PE_CONVICTION_CONTEXT = {
  'EXTREME BUY': avg => `Deepest discount in the dataset. Multiple compressed far below any historical norm.`,
  'STRONG BUY': avg => `Trading below the historical low-end multiple. Long-run avg is ${avg.toFixed(1)}×.`,
  'BUY': () => `Multiple compressed below the long-run average — room to re-rate upward.`,
  'HOLD / FAIR': () => `Multiple within the normal historical range. Not cheap, not extended.`,
  'RICH': () => `Multiple extended beyond the historical high-end. Expect compression risk.`,
}
const SCENARIO_CONVICTION_CONTEXT = {
  'STRONG BUY': label => `Well below the ${label} band floor — the market prices in less than this scenario assumes.`,
  'BUY': label => `Below the ${label} band floor — cheaper than this scenario's multiple assumptions.`,
  'HOLD / FAIR': label => `Consistent with the ${label} scenario's multiple assumptions.`,
  'RICH': label => `Above the ${label} band ceiling — richer than this scenario assumes.`,
}
const nConvictionPrior = ref(null)
const nConviction = computed(() => {
  if (!nPriceReady.value) return null
  const pe = nHistPE.value[0]?.value ?? null
  if (!pe) return null
  const { avg, sigma, low, high } = nHistStats.value
  const active = nActiveScenario.value.active

  // No active scenario (shouldn't happen — base applies on mount): historical basis.
  if (!active) {
    const v = getVerdict({ pe, low, avg, high, sigma, prior: nConvictionPrior.value })
    return { signal: v.signal, color: v.color, reason: v.label, context: PE_CONVICTION_CONTEXT[v.signal](avg) }
  }

  // Grade against the ACTIVE scenario's multiple band (live store values, so
  // slider edits move the yardstick with the "(modified)" state).
  const band = nvdaState.multipleBand ?? TICKER_CONFIG.NVDA.multipleBand
  const scenarioLabel = TICKER_CONFIG.NVDA.scenarios[active].label
  const v = getVerdict({ pe, band, bandName: `${scenarioLabel} scenario`, prior: nConvictionPrior.value })

  // Raw historical read (no hysteresis) — surfaced when the two yardsticks disagree.
  const hist = getVerdict({ pe, low, avg, high, sigma })
  const divergence = hist.signal !== v.signal
    ? `Historical band would read ${hist.signal}. The scenario band reads ${v.signal}. The historical band is drawn from ${nHistPE.value.length} quarters inside the steepest growth period in company history.`
    : null

  return { signal: v.signal, color: v.color, reason: v.label, context: SCENARIO_CONVICTION_CONTEXT[v.signal](scenarioLabel), divergence }
})
watch(nConviction, v => { if (v?.signal) nConvictionPrior.value = v.signal })

// ─── BX computed ──────────────────────────────────────────────
const bxPrice   = computed(() => prices['BX'] || TICKER_CONFIG.BX.priceFallback)
const bxPrev    = computed(() => prevPrices['BX'] || bxPrice.value)
const bxChg     = computed(() => bxPrice.value - bxPrev.value)
const bxChgPct  = computed(() => bxChg.value / bxPrev.value)

const bxQuarterCount = BX_HIST_PDE.length
const bxCurrentPde = computed(() => +(bxPrice.value / BX_LATEST_DE_SOURCE.dePerShare).toFixed(2))
const bxHistPdeSeries = computed(() => [
  { label: 'Current', value: bxCurrentPde.value, isLive: true },
  ...BX_HIST_PDE,
])
const bxHistStats = computed(() => {
  const values = BX_HIST_PDE.map(d => d.value)
  return computeHistoricalStats(values, { buyZoneThreshold: 20 })
})
const bxHistAvg = computed(() => bxHistStats.value.avg)
const bxHistBelowBuyZone = computed(() => bxHistStats.value.belowBuyZone)
const bxCurrentBelowBuyZone = computed(() => bxCurrentPde.value < 20)

const bP1h = computed(() => bDe1.value * bPMax.value)
const bP1l = computed(() => bDe1.value * bPMin.value)
const bP2h = computed(() => bDe2.value * bPMax.value)
const bP2l = computed(() => bDe2.value * bPMin.value)

const b1Range    = computed(() => `${dlr(bP1l.value)}\u2013${dlr(bP1h.value)}`)
const b2Range    = computed(() => `${dlr(bP2l.value)}\u2013${dlr(bP2h.value)}`)
const b1RangeSub = computed(() => `${pct((bP1l.value - bxPrice.value) / bxPrice.value)} to ${pct((bP1h.value - bxPrice.value) / bxPrice.value)}`)
const b2RangeSub = computed(() => `${pct((bP2l.value - bxPrice.value) / bxPrice.value)} to ${pct((bP2h.value - bxPrice.value) / bxPrice.value)}`)

const bYld1 = computed(() => (bPay.value / 100 * bDe1.value) / bxPrice.value)
const bYld2 = computed(() => (bPay.value / 100 * bDe2.value) / bxPrice.value)
const bExpectedPrice1 = computed(() => (bP1l.value + bP1h.value) / 2)
const bExpectedPrice2 = computed(() => (bP2l.value + bP2h.value) / 2)
const bDeGainSeries = computed(() => [
  ...BX_DE_VS_GAIN.map(d => ({ ...d, projected: false })),
  {
    year: '2026E',
    de: bDe1.value,
    deGain: pctPoint(bDe1.value / BX_LATEST_DE_SOURCE.dePerShare - 1),
    cap: pctPoint(bExpectedPrice1.value / bxPrice.value - 1),
    distYield: pctPoint(bYld1.value),
    expectedPrice: bExpectedPrice1.value,
    projected: true,
    source: `DE slider / ${BX_LATEST_DE_SOURCE.label} base`,
    priceSource: 'P/DE midpoint target',
  },
  {
    year: '2027E',
    de: bDe2.value,
    deGain: pctPoint(bDe2.value / bDe1.value - 1),
    cap: pctPoint(bExpectedPrice2.value / bExpectedPrice1.value - 1),
    distYield: pctPoint(bYld2.value),
    expectedPrice: bExpectedPrice2.value,
    projected: true,
    source: 'DE slider',
    priceSource: 'P/DE midpoint target',
  },
])

// BX Staged DCF with CAPM-derived discount rate (uses DpS, not DE)
const bDiscountRate = computed(() => {
  const capm = bxState.capm ?? TICKER_CONFIG.BX.capm
  if (capm) {
    return capm.rf + capm.beta * capm.erp
  }
  return TICKER_CONFIG.BX.discountRateOverride / 100  // fallback
})

const bDcfFull = computed(() => computeStagedDCF({
  baseValue: TICKER_CONFIG.BX.baseValue,
  seedValues: TICKER_CONFIG.BX.seedValues,
  growthStages: TICKER_CONFIG.BX.growthStages,
  terminal: TICKER_CONFIG.BX.terminal,
  discountRate: bDiscountRate.value,
}))

const bFloor = computed(() => bDcfFull.value.intrinsic)
const bTerminalDiverges = computed(() => bDcfFull.value.terminalDiverges)
const bTerminalPercent = computed(() => bDcfFull.value.terminalAsPercentOfIntrinsic)
const bVsFloor = computed(() => (bFloor.value - bxPrice.value) / bxPrice.value)

const bDeYears  = computed(() => {
  const g = bG.value / 100
  return [0, 1, 2, 3].map(y => +(bDe1.value * Math.pow(1 + g, y)).toFixed(2))
})
const bDistYears = computed(() => bDeYears.value.map(v => +(v * bPay.value / 100).toFixed(2)))
const bYr3Yield  = computed(() => (bDistYears.value[3] / bxPrice.value) * 100)

// BX conviction signal — based on current P/DE vs fair-range thresholds.
// getVerdict returns null unless the live quote has resolved; the raw
// prices map (no fallback) is passed on purpose. Hysteresis via prior.
const bConvictionPrior = ref(null)
const bConviction = computed(() => {
  const v = getVerdict({
    priceState: bPriceState.value,
    price: prices['BX'],
    dePerShare: BX_LATEST_DE_SOURCE.dePerShare,
    prior: bConvictionPrior.value,
  })
  if (!v) return null
  const context = {
    'STRONG BUY': `Only ${bxHistBelowBuyZone.value} of ${bxQuarterCount} tracked quarters have reached this level. Rare entry.`,
    'BUY': `Approaching the lower bound of the 22–29× historical fair range.`,
    'HOLD / FAIR': `Multiple within the historically sourced fair-value band.`,
    'RICH': `Multiple extended beyond historical fair value. Compression risk elevated.`,
  }[v.signal]
  return { signal: v.signal, color: v.color, reason: v.label, context }
})
watch(bConviction, v => { if (v?.signal) bConvictionPrior.value = v.signal })

// ─── GOOGL computed ────────────────────────────────────────────
const googlPrice  = computed(() => prices['GOOGL'] || TICKER_CONFIG.GOOGL.priceFallback)
const googlPrev   = computed(() => prevPrices['GOOGL'] || googlPrice.value)
const googlChg    = computed(() => googlPrice.value - googlPrev.value)
const googlChgPct = computed(() => googlChg.value / googlPrev.value)

const gP1h = computed(() => gEps1.value * gPeMax.value)
const gP1l = computed(() => gEps1.value * gPeMin.value)
const gP2h = computed(() => gEps2.value * gPeMax.value)
const gP2l = computed(() => gEps2.value * gPeMin.value)

const g1Range    = computed(() => `${dlr(gP1l.value)}\u2013${dlr(gP1h.value)}`)
const g2Range    = computed(() => `${dlr(gP2l.value)}\u2013${dlr(gP2h.value)}`)
const g1RangeSub = computed(() => `${pct((gP1l.value - googlPrice.value) / googlPrice.value)} to ${pct((gP1h.value - googlPrice.value) / googlPrice.value)}`)
const g2RangeSub = computed(() => `${pct((gP2l.value - googlPrice.value) / googlPrice.value)} to ${pct((gP2h.value - googlPrice.value) / googlPrice.value)}`)

// GOOGL Staged DCF, CAPM discount rate from config (read-only in the UI)
const gDcfFull = computed(() => computeStagedDCF({
  baseValue: TICKER_CONFIG.GOOGL.baseValue,
  seedValues: TICKER_CONFIG.GOOGL.seedValues,
  growthStages: TICKER_CONFIG.GOOGL.growthStages,
  terminal: TICKER_CONFIG.GOOGL.terminal,
  discountRate: gDiscountRate.value,
}))

const gFloor = computed(() => gDcfFull.value.intrinsic)
const gTerminalDiverges = computed(() => gDcfFull.value.terminalDiverges)
const gTerminalPercent = computed(() => gDcfFull.value.terminalAsPercentOfIntrinsic)

// Keep old breakdown for backward compat
const gDcfBreakdown = computed(() => {
  const full = gDcfFull.value
  return {
    valuePath: full.valuePath,
    pvPath: full.pvPath,
    intrinsic: full.intrinsic,
    Rx: full.Rx,
    mult: full.mult,
    terminalNumerator: full.terminalNumerator,
    pvTerminal: full.pvTerminal,
    pvFade: full.pvFade,
    pvPerpetual: full.pvPerpetual,
    pvEarnings: full.intrinsic - full.pvTerminal,
    floor: full.intrinsic,
    yr5EPS: full.valuePath[4] ?? 0,
    yr10EPS: full.valuePath[full.valuePath.length - 1] ?? 0,
  }
})
const gVsFloor = computed(() => (gFloor.value - googlPrice.value) / googlPrice.value)

// Revenue model — FY2026 (calendar 2026)
// Fixed ratios (not refit each quarter): gm=0.58, ox=0.449 → operating margin
// 31.9%, tax 14% → ~27.5% net, 12.3B shares. The card's note shows how far the
// result sits from consensus.
const gRevs        = computed(() => [gR1.value, gR2.value, gR3.value, gR4.value])
const gRevTotal    = computed(() => gRevs.value.reduce((a, b) => a + b, 0))
const gQEPS        = computed(() => {
  const gm = 0.58, ox = 0.449, tx = 0.14, sh = 12.3
  return gRevs.value.map(r => (r * gm * (1 - ox)) * (1 - tx) / sh)
})
const gRevEPSTotal = computed(() => gQEPS.value.reduce((a, b) => a + b, 0))
const gRevQoQ      = computed(() => ((gR4.value / gR1.value) ** (1 / 3) - 1) * 100)
const gExpectedPrice1 = computed(() => (gP1l.value + gP1h.value) / 2)
const gExpectedPrice2 = computed(() => (gP2l.value + gP2h.value) / 2)
const gForwardEpsRows = computed(() => [
  { label: '2026E', eps: gEps1.value, source: 'Yahoo normalized consensus / slider EPS' },
  { label: '2027E', eps: gEps2.value, source: 'Yahoo normalized consensus / slider EPS' },
])
const gExpectedPriceRow1 = computed(() => gExpectedPrice1.value)
const gExpectedPriceRow2 = computed(() => {
  const eps = gForwardEpsRows.value[1]?.eps ?? gEps2.value
  return eps * ((gPeMin.value + gPeMax.value) / 2)
})
const gEpsGainSeries = computed(() => {
  const row1 = gForwardEpsRows.value[0]
  const row2 = gForwardEpsRows.value[1]
  const price1 = gExpectedPriceRow1.value
  const price2 = gExpectedPriceRow2.value
  return [
    ...GOOGL_EPS_VS_GAIN.map(d => ({ ...d, projected: false })),
    {
      year: row1.label,
      eps: pctPoint(row1.eps / gBaseEPS.value - 1),
      cap: pctPoint(price1 / googlPrice.value - 1),
      epsEstimate: row1.eps,
      expectedPrice: price1,
      projected: true,
      source: row1.source,
      priceSource: 'slider midpoint target',
    },
    {
      year: row2.label,
      eps: pctPoint(row2.eps / row1.eps - 1),
      cap: pctPoint(price2 / price1 - 1),
      epsEstimate: row2.eps,
      expectedPrice: price2,
      projected: true,
      source: row2.source,
      priceSource: 'EPS estimate × P/E midpoint',
    },
  ]
})

const gHistStats = computed(() => {
  const chronological = [...gHistPE.value].reverse()
  const values = chronological.map(d => d.value)
  return computeHistoricalStats(values)
})

const gHistCaption = computed(() => {
  const chrono = [...gHistPE.value].reverse()
  return `Range derived from ${chrono.length} quarters, ${chrono[0].label} to ${chrono[chrono.length - 1].label}.`
})

const gConvictionPrior = ref(null)
const gConviction = computed(() => {
  if (!gPriceReady.value) return null
  const pe = gHistPE.value[0]?.value ?? null
  if (!pe) return null
  const { avg, sigma, low, high } = gHistStats.value
  const v = getVerdict({ pe, low, avg, high, sigma, prior: gConvictionPrior.value })
  return { signal: v.signal, color: v.color, reason: v.label, context: PE_CONVICTION_CONTEXT[v.signal](avg) }
})
watch(gConviction, v => { if (v?.signal) gConvictionPrior.value = v.signal })

// ─── Watchlist ────────────────────────────────────────────────
const watchlistGroups = computed(() =>
  groupWatchlist(watchlist.value.map(t => {
    const p = prices[t] || 0, pp = prevPrices[t] || p
    const c = p - pp, pc = p > 0 ? c / pp : 0
    const day = dayRanges[t] ?? {}, st = refStats[t] ?? {}
    return {
      ticker: t, name: nameOf(t), price: p, change: c, changePct: pc,
      open: day.o ?? null, high: day.h ?? null, low: day.l ?? null,
      mcap: compactFromMillions(st.mcap), avgVol: compactFromMillions(st.avgVol),
      lo52: st.lo52 ?? null, hi52: st.hi52 ?? null,
      pos52: rangePosition(p, st.lo52, st.hi52),
    }
  }))
)

// ─── Chart helpers ────────────────────────────────────────────
function safeDestroyChart(c) { try { c?.destroy() } catch { /* ignore */ } }

function canPatchBarChart(chart, el) {
  if (!ChartJS || !chart?.canvas || !el) return false
  try {
    if (chart.canvas !== el) return false
    const reg = ChartJS.getChart(el)
    if (reg != null && reg !== chart) return false
    return chart.config?.type === 'bar' && chart.data?.datasets?.length === 2
  } catch { return false }
}

function gc() {
  return window.matchMedia('(prefers-color-scheme:dark)').matches
    ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'
}

// ─── NVDA projection chart ────────────────────────────────────
function renderNVDAProjChart() {
  if (!ChartJS) return
  const el = nProjCanvas.value
  if (!el) return
  try {
    nProjChart = buildProjectionChart(
      ChartJS, el, nvdaPrice.value,
      nEps1.value, nEps2.value, nPeMin.value, nPeMax.value, nG.value / 100,
      nProjChart, nProjZoomed.value ? 3 : 10,
    )
  } catch {
    safeDestroyChart(nProjChart); nProjChart = null
    try {
      nProjChart = buildProjectionChart(
        ChartJS, el, nvdaPrice.value,
        nEps1.value, nEps2.value, nPeMin.value, nPeMax.value, nG.value / 100,
        null, nProjZoomed.value ? 3 : 10,
      )
    } catch { /* give up */ }
  }
}

// ─── NVDA revenue chart ───────────────────────────────────────
function renderNVDARevChart() {
  if (!ChartJS) return
  const el = nRevCanvas.value
  if (!el) return
  const revData = nRevs.value.map(v => +v.toFixed(1))
  const epsData = nQEPS.value.map(v => +v.toFixed(2))
  const g = gc()

  if (canPatchBarChart(nRevChart, el)) {
    try {
      nRevChart.data.datasets[0].data = revData
      nRevChart.data.datasets[1].data = epsData
      nRevChart.options.scales.y.grid.color = g
      nRevChart.update(); return
    } catch { /* fall through */ }
  }
  safeDestroyChart(nRevChart); nRevChart = null
  try {
    nRevChart = new ChartJS(el, {
      type: 'bar',
      data: {
        labels: ['Q1 Apr26', 'Q2 Jul26', 'Q3 Oct26', 'Q4 Jan27'],
        datasets: [
          { label: 'Revenue', data: revData, backgroundColor: '#378ADD', yAxisID: 'y' },
          { label: 'EPS', data: epsData, type: 'line', borderColor: '#BA7517', backgroundColor: 'transparent', pointBackgroundColor: '#BA7517', pointRadius: 5, yAxisID: 'y2' },
        ],
      },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          y: { grid: { color: g }, title: { display: true, text: 'Revenue ($B)', font: { size: 11 } }, ticks: { font: { size: 11 } } },
          y2: { position: 'right', title: { display: true, text: 'EPS ($)', font: { size: 11 } }, ticks: { font: { size: 11 } }, grid: { drawOnChartArea: false } },
          x: { grid: { display: false }, ticks: { font: { size: 11 }, autoSkip: false } },
        },
      },
    })
  } catch { /* give up */ }
}

// ─── NVDA Historical P/E chart ────────────────────────────────
function renderNVDAHistPEChart() {
  if (!ChartJS) return
  const el = nHistPeCanvas.value
  if (!el) return
  safeDestroyChart(nHistPeChart); nHistPeChart = null

  // Data in chronological order (oldest → newest = left → right)
  const ordered = [...nHistPE.value].reverse()
  const values  = ordered.map(d => d.value)
  const { avg, sigma } = nHistStats.value
  const N = values.length

  // Dashed least-squares extension, four quarters past the series (only
  // once the live point is in — the trend includes it).
  const showTrend = nPriceReady.value
  const EXT = showTrend ? 4 : 0
  const total = N + EXT
  const labels = [...ordered.map(d => d.label), ...Array.from({ length: EXT }, (_, i) => `+${i + 1}Q`)]
  const trend = nPeTrend.value
  const trendLine = showTrend
    ? Array.from({ length: total }, (_, i) => (i >= N - 1 ? +trend.at(i + 1).toFixed(2) : null))
    : []

  const upperBand = Array(total).fill(+(avg + sigma).toFixed(2))
  const lowerBand = Array(total).fill(+(avg - sigma).toFixed(2))
  const avgLine   = Array(total).fill(+avg.toFixed(2))
  const g = gc()
  const currentPriceLabel = dlr(nvdaPrice.value)

  try {
    nHistPeChart = new ChartJS(el, {
      type: 'line',
      data: {
        labels,
        datasets: [
          // 0: upper sigma band — fill down to dataset 1
          { data: upperBand, borderColor: 'transparent', backgroundColor: 'rgba(55,138,221,0.10)', pointRadius: 0, fill: '+1', borderWidth: 0, tension: 0 },
          // 1: lower sigma band
          { data: lowerBand, borderColor: 'rgba(55,138,221,0.25)', backgroundColor: 'transparent', pointRadius: 0, fill: false, borderWidth: 1, borderDash: [2, 4], tension: 0 },
          // 2: avg reference line
          { data: avgLine, borderColor: '#888780', backgroundColor: 'transparent', pointRadius: 0, fill: false, borderWidth: 1.5, borderDash: [5, 4], tension: 0 },
          // 3: actual P/E
          { data: values, borderColor: '#378ADD', backgroundColor: 'transparent', pointRadius: 4, pointBackgroundColor: '#378ADD', fill: false, borderWidth: 2, tension: 0.1, spanGaps: false },
          // 4: dashed trend extension (least-squares, 4 quarters forward)
          { data: trendLine, borderColor: '#f59e0b', backgroundColor: 'transparent', pointRadius: 2, pointBackgroundColor: '#f59e0b', fill: false, borderWidth: 1.5, borderDash: [6, 4], tension: 0, spanGaps: false },
        ],
      },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: c => {
                if (c.datasetIndex === 4) return c.raw != null ? `Trend: ${c.raw}×` : null
                if (c.datasetIndex !== 3) return null
                return c.dataIndex === values.length - 1
                  ? `Current: ${c.raw}×`
                  : `${c.label}: ${c.raw}×`
              },
              afterLabel: c => {
                if (c.datasetIndex !== 3 || c.dataIndex !== values.length - 1) return null
                return `Price: ${currentPriceLabel}`
              },
            },
          },
        },
        scales: {
          y: { grid: { color: g }, ticks: { font: { size: 11 }, callback: v => v + '×' }, title: { display: true, text: 'TTM P/E', font: { size: 11 } } },
          x: { grid: { color: g }, ticks: { font: { size: 11 }, maxRotation: 45, autoSkip: true, maxTicksLimit: 12 } },
        },
      },
    })
  } catch { /* give up */ }
}

// ─── NVDA EPS vs Capital Gain chart ──────────────────────────
function renderNVDAEpsGainChart() {
  if (!ChartJS) return
  const el = nEpsGainCanvas.value
  if (!el) return
  safeDestroyChart(nEpsGainChart); nEpsGainChart = null
  const g = gc()
  const rows = nEpsGainSeries.value
  const epsColors = rows.map(d => d.projected ? '#7dd3fc' : '#378ADD')
  const capColors = rows.map(d => d.projected ? '#86efac' : '#1D9E75')

  try {
    nEpsGainChart = new ChartJS(el, {
      type: 'bar',
      data: {
        labels: rows.map(d => d.year),
        datasets: [
          { label: 'EPS gain %', data: rows.map(d => d.eps), backgroundColor: epsColors },
          { label: 'Capital gain %', data: rows.map(d => d.cap), backgroundColor: capColors },
        ],
      },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: c => {
                const row = rows[c.dataIndex]
                const suffix = row?.projected ? ' (projected)' : ''
                return `${c.dataset.label}${suffix}: ${c.raw}%`
              },
              afterBody: items => {
                const row = rows[items?.[0]?.dataIndex]
                if (!row?.projected) return null
                return [
                  `EPS estimate: ${dlr(row.epsEstimate)}`,
                  `Implied price: ${dlr(row.expectedPrice)}`,
                  `EPS source: ${row.source}`,
                  `Price source: ${row.priceSource}`,
                ]
              },
            },
          },
        },
        scales: {
          y: { grid: { color: g }, ticks: { font: { size: 11 }, callback: v => v + '%' }, title: { display: true, text: 'Annual gain %', font: { size: 11 } } },
          x: { grid: { display: false }, ticks: { font: { size: 11 } } },
        },
      },
    })
  } catch { /* give up */ }
}

// ─── NVDA DCF EPS growth path chart ──────────────────────────
function renderNVDADcfChart() {
  if (!ChartJS) return
  const el = nDcfCanvas.value
  if (!el) return
  safeDestroyChart(nDcfChart); nDcfChart = null

  // Draw the ACTUAL staged path from the engine: base at Yr 0, consensus seed
  // years, then growth-derived years — no synthetic two-phase approximation.
  const full = nDcfFull.value
  const base = nBaseEPS.value
  const seedCount = (nvdaState.seedValues ?? TICKER_CONFIG.NVDA.seedValues ?? []).length
  const eps = [base, ...full.valuePath]
  const N = eps.length
  const seedSeg = eps.map((v, i) => i <= seedCount ? +v.toFixed(2) : null)
  const derivedSeg = eps.map((v, i) => i >= seedCount ? +v.toFixed(2) : null)
  const pvLine = [+base.toFixed(2), ...full.pvPath.map(v => +v.toFixed(2))]
  const g = gc()

  try {
    nDcfChart = new ChartJS(el, {
      type: 'line',
      data: {
        labels: eps.map((_, i) => `Yr ${i}`),
        datasets: [
          {
            label: 'Consensus EPS (seed)',
            data: seedSeg,
            borderColor: '#378ADD',
            backgroundColor: 'transparent',
            pointRadius: eps.map((_, i) => (i === 0 || i === seedCount) ? 5 : 3),
            pointBackgroundColor: '#378ADD',
            borderWidth: 2.5,
            tension: 0.2,
            spanGaps: false,
          },
          {
            label: 'Derived EPS (staged growth)',
            data: derivedSeg,
            borderColor: '#1D9E75',
            backgroundColor: 'transparent',
            pointRadius: eps.map((_, i) => (i === seedCount || i === N - 1) ? 5 : 3),
            pointBackgroundColor: '#1D9E75',
            borderWidth: 2.5,
            tension: 0.2,
            spanGaps: false,
          },
          {
            label: 'PV at d%',
            data: pvLine,
            borderColor: '#f59e0b',
            backgroundColor: 'rgba(245,158,11,0.08)',
            fill: true,
            pointRadius: 0,
            borderWidth: 1.5,
            borderDash: [4, 3],
            tension: 0.2,
          },
        ],
      },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: c => `${c.dataset.label}: $${c.raw}` } },
        },
        scales: {
          y: {
            grid: { color: g },
            ticks: { font: { size: 11 }, callback: v => '$' + v },
            title: { display: true, text: 'EPS ($)', font: { size: 11 } },
          },
          x: { grid: { display: false }, ticks: { font: { size: 11 } } },
        },
      },
    })
  } catch { /* give up */ }
}

function renderNVDACharts() {
  renderNVDAProjChart()
  renderNVDARevChart()
  renderNVDAHistPEChart()
  renderNVDAEpsGainChart()
  renderNVDADcfChart()
}

// ─── BX projection chart ──────────────────────────────────────
function renderBXProjChart() {
  if (!ChartJS) return
  const el = bProjCanvas.value
  if (!el) return
  try {
    bProjChart = buildProjectionChart(
      ChartJS, el, bxPrice.value,
      bDe1.value, bDe2.value, bPMin.value, bPMax.value, bG.value / 100,
      bProjChart, bProjZoomed.value ? 3 : 10,
    )
  } catch {
    safeDestroyChart(bProjChart); bProjChart = null
    try {
      bProjChart = buildProjectionChart(
        ChartJS, el, bxPrice.value,
        bDe1.value, bDe2.value, bPMin.value, bPMax.value, bG.value / 100,
        null, bProjZoomed.value ? 3 : 10,
      )
    } catch { /* give up */ }
  }
}

// ─── BX DE growth chart ───────────────────────────────────────
function renderBXDeChart() {
  if (!ChartJS) return
  const el = bDeCanvas.value
  if (!el) return
  const deData = [...bDeYears.value], distData = [...bDistYears.value]
  const g = gc()

  if (canPatchBarChart(bDeChart, el)) {
    try {
      bDeChart.data.datasets[0].data = deData
      bDeChart.data.datasets[1].data = distData
      bDeChart.options.scales.y.grid.color = g
      bDeChart.update(); return
    } catch { /* fall through */ }
  }
  safeDestroyChart(bDeChart); bDeChart = null
  try {
    bDeChart = new ChartJS(el, {
      type: 'bar',
      data: {
        labels: ['Now', 'Year 1', 'Year 2', 'Year 3'],
        datasets: [
          { label: 'DE/share',   data: deData,   backgroundColor: '#378ADD', yAxisID: 'y' },
          { label: 'Dist/share', data: distData, type: 'line', borderColor: '#1D9E75', backgroundColor: 'transparent', pointBackgroundColor: '#1D9E75', pointRadius: 5, yAxisID: 'y2' },
        ],
      },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          y:  { grid: { color: g }, title: { display: true, text: 'DE per share ($)', font: { size: 11 } }, ticks: { font: { size: 11 } } },
          y2: { position: 'right', title: { display: true, text: 'Distribution/share ($)', font: { size: 11 } }, ticks: { font: { size: 11 } }, grid: { drawOnChartArea: false } },
          x:  { grid: { display: false }, ticks: { font: { size: 11 }, autoSkip: false } },
        },
      },
    })
  } catch { /* give up */ }
}

// ─── BX DE vs capital gain chart ───────────────────────────────
function renderBXDeGainChart() {
  if (!ChartJS) return
  const el = bDeGainCanvas.value
  if (!el) return
  safeDestroyChart(bDeGainChart); bDeGainChart = null
  const g = gc()
  const rows = bDeGainSeries.value
  const deColors = rows.map(d => d.projected ? '#7dd3fc' : '#378ADD')
  const capColors = rows.map(d => d.projected ? '#86efac' : '#1D9E75')

  try {
    bDeGainChart = new ChartJS(el, {
      type: 'bar',
      data: {
        labels: rows.map(d => d.year),
        datasets: [
          { label: 'DE/share gain %', data: rows.map(d => d.deGain), backgroundColor: deColors },
          { label: 'Capital gain %', data: rows.map(d => d.cap), backgroundColor: capColors },
        ],
      },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: c => {
                const row = rows[c.dataIndex]
                const suffix = row?.projected ? ' (projected)' : ''
                return `${c.dataset.label}${suffix}: ${c.raw}%`
              },
              afterBody: items => {
                const row = rows[items?.[0]?.dataIndex]
                if (!row) return null
                const lines = [`DE/share: ${dlr(row.de)}`]
                if (row.projected) {
                  lines.push(`Implied price: ${dlr(row.expectedPrice)}`)
                  lines.push(`Distribution yield: ${row.distYield}%`)
                  lines.push(`DE source: ${row.source}`)
                  lines.push(`Price source: ${row.priceSource}`)
                }
                return lines
              },
            },
          },
        },
        scales: {
          y: { grid: { color: g }, ticks: { font: { size: 11 }, callback: v => v + '%' }, title: { display: true, text: 'Annual gain %', font: { size: 11 } } },
          x: { grid: { display: false }, ticks: { font: { size: 11 } } },
        },
      },
    })
  } catch { /* give up */ }
}

// ─── BX Historical P/DE chart ─────────────────────────────────
function renderBXHistPDEChart() {
  if (!ChartJS) return
  const el = bHistPdeCanvas.value
  if (!el) return
  safeDestroyChart(bHistPdeChart); bHistPdeChart = null

  // Chronological order (oldest left), with a live current point at far right.
  const ordered  = [...bxHistPdeSeries.value].reverse()
  const labels   = ordered.map(d => d.label)
  const values   = ordered.map(d => d.value)
  const N        = values.length
  const g        = gc()
  const currentPriceLabel = dlr(bxPrice.value)
  const currentDeLabel = dlr(BX_LATEST_DE_SOURCE.dePerShare)

  // Fair range band (22–29×) and buy-zone line (20×)
  const fairHigh  = Array(N).fill(29)
  const fairLow   = Array(N).fill(22)
  const buyZone   = Array(N).fill(20)
  const avgLine   = Array(N).fill(+bxHistAvg.value.toFixed(2))

  try {
    bHistPdeChart = new ChartJS(el, {
      type: 'line',
      data: {
        labels,
        datasets: [
          // 0: fair range top (fills to dataset 1)
          { data: fairHigh, borderColor: 'rgba(55,138,221,0.25)', backgroundColor: 'rgba(55,138,221,0.07)', pointRadius: 0, fill: '+1', borderWidth: 1, borderDash: [2, 4], tension: 0 },
          // 1: fair range bottom
          { data: fairLow,  borderColor: 'rgba(55,138,221,0.25)', backgroundColor: 'transparent', pointRadius: 0, fill: false, borderWidth: 1, borderDash: [2, 4], tension: 0 },
          // 2: buy-zone reference (20×)
          { data: buyZone,  borderColor: '#f59e0b', backgroundColor: 'transparent', pointRadius: 0, fill: false, borderWidth: 1.5, borderDash: [4, 3], tension: 0 },
          // 3: all-time avg
          { data: avgLine,  borderColor: '#888780', backgroundColor: 'transparent', pointRadius: 0, fill: false, borderWidth: 1.5, borderDash: [5, 4], tension: 0 },
          // 4: actual P/DE — amber below 20×, blue above
          {
            data: values,
            borderWidth: 2,
            pointRadius: ordered.map(d => d.isLive ? 5 : 3),
            pointHoverRadius: ordered.map(d => d.isLive ? 7 : 5),
            fill: false,
            tension: 0.1,
            spanGaps: false,
            segment: {
              borderColor: ctx => (ctx.p0.parsed.y < 20 || ctx.p1.parsed.y < 20) ? '#f59e0b' : '#378ADD',
            },
            pointBackgroundColor: values.map(v => v < 20 ? '#f59e0b' : '#378ADD'),
          },
        ],
      },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: c => {
                if (c.datasetIndex !== 4) return null
                const point = ordered[c.dataIndex]
                if (point?.isLive) return `Current: ${c.raw}×`
                return `${c.label}: ${c.raw}×`
              },
              afterLabel: c => {
                if (c.datasetIndex !== 4) return null
                const point = ordered[c.dataIndex]
                if (!point?.isLive) return null
                return [
                  `Price: ${currentPriceLabel}`,
                  `DE/share: ${currentDeLabel} (${BX_LATEST_DE_SOURCE.label})`,
                ]
              },
            },
          },
        },
        scales: {
          y: { grid: { color: g }, ticks: { font: { size: 11 }, callback: v => v + '×' }, title: { display: true, text: 'P/DE', font: { size: 11 } }, min: 0 },
          x: { grid: { color: g }, ticks: { font: { size: 11 }, maxRotation: 45, autoSkip: true, maxTicksLimit: 16 } },
        },
      },
    })
  } catch { /* give up */ }
}

function renderBXCharts() {
  renderBXProjChart()
  renderBXDeChart()
  renderBXDeGainChart()
  renderBXHistPDEChart()
}

// ─── GOOGL revenue chart ─────────────────────────────────────
function renderGOOGLRevChart() {
  if (!ChartJS) return
  const el = gRevCanvas.value
  if (!el) return
  const revData = gRevs.value.map(v => +v.toFixed(1))
  const epsData = gQEPS.value.map(v => +v.toFixed(2))
  const g = gc()

  if (canPatchBarChart(gRevChart, el)) {
    try {
      gRevChart.data.datasets[0].data = revData
      gRevChart.data.datasets[1].data = epsData
      gRevChart.options.scales.y.grid.color = g
      gRevChart.update(); return
    } catch { /* fall through */ }
  }
  safeDestroyChart(gRevChart); gRevChart = null
  try {
    gRevChart = new ChartJS(el, {
      type: 'bar',
      data: {
        labels: ['Q1 Jan26', 'Q2 Apr26', 'Q3 Jul26', 'Q4 Oct26'],
        datasets: [
          { label: 'Revenue', data: revData, backgroundColor: '#378ADD', yAxisID: 'y' },
          { label: 'EPS', data: epsData, type: 'line', borderColor: '#BA7517', backgroundColor: 'transparent', pointBackgroundColor: '#BA7517', pointRadius: 5, yAxisID: 'y2' },
        ],
      },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          y:  { grid: { color: g }, title: { display: true, text: 'Revenue ($B)', font: { size: 11 } }, ticks: { font: { size: 11 } } },
          y2: { position: 'right', title: { display: true, text: 'EPS ($)', font: { size: 11 } }, ticks: { font: { size: 11 } }, grid: { drawOnChartArea: false } },
          x:  { grid: { display: false }, ticks: { font: { size: 11 }, autoSkip: false } },
        },
      },
    })
  } catch { /* give up */ }
}

// ─── GOOGL projection chart ───────────────────────────────────
function renderGOOGLProjChart() {
  if (!ChartJS) return
  const el = gProjCanvas.value
  if (!el) return
  try {
    gProjChart = buildProjectionChart(
      ChartJS, el, googlPrice.value,
      gEps1.value, gEps2.value, gPeMin.value, gPeMax.value, gG.value / 100,
      gProjChart, gProjZoomed.value ? 3 : 10,
    )
  } catch {
    safeDestroyChart(gProjChart); gProjChart = null
    try {
      gProjChart = buildProjectionChart(
        ChartJS, el, googlPrice.value,
        gEps1.value, gEps2.value, gPeMin.value, gPeMax.value, gG.value / 100,
        null, gProjZoomed.value ? 3 : 10,
      )
    } catch { /* give up */ }
  }
}

// ─── GOOGL Historical P/E chart ──────────────────────────────
function renderGOOGLHistPEChart() {
  if (!ChartJS) return
  const el = gHistPeCanvas.value
  if (!el) return
  safeDestroyChart(gHistPeChart); gHistPeChart = null

  const ordered = [...gHistPE.value].reverse()
  const labels  = ordered.map(d => d.label)
  const values  = ordered.map(d => d.value)
  const { avg, sigma } = gHistStats.value
  const N = values.length
  const upperBand = Array(N).fill(+(avg + sigma).toFixed(2))
  const lowerBand = Array(N).fill(+(avg - sigma).toFixed(2))
  const avgLine   = Array(N).fill(+avg.toFixed(2))
  const g = gc()
  const currentPriceLabel = dlr(googlPrice.value)

  try {
    gHistPeChart = new ChartJS(el, {
      type: 'line',
      data: {
        labels,
        datasets: [
          { data: upperBand, borderColor: 'transparent', backgroundColor: 'rgba(55,138,221,0.10)', pointRadius: 0, fill: '+1', borderWidth: 0, tension: 0 },
          { data: lowerBand, borderColor: 'rgba(55,138,221,0.25)', backgroundColor: 'transparent', pointRadius: 0, fill: false, borderWidth: 1, borderDash: [2, 4], tension: 0 },
          { data: avgLine, borderColor: '#888780', backgroundColor: 'transparent', pointRadius: 0, fill: false, borderWidth: 1.5, borderDash: [5, 4], tension: 0 },
          { data: values, borderColor: '#378ADD', backgroundColor: 'transparent', pointRadius: 4, pointBackgroundColor: '#378ADD', fill: false, borderWidth: 2, tension: 0.1, spanGaps: false },
        ],
      },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: c => {
                if (c.datasetIndex !== 3) return null
                return c.dataIndex === values.length - 1
                  ? `Current: ${c.raw}×`
                  : `${c.label}: ${c.raw}×`
              },
              afterLabel: c => {
                if (c.datasetIndex !== 3 || c.dataIndex !== values.length - 1) return null
                return `Price: ${currentPriceLabel}`
              },
            },
          },
        },
        scales: {
          y: { grid: { color: g }, ticks: { font: { size: 11 }, callback: v => v + '×' }, title: { display: true, text: 'TTM P/E', font: { size: 11 } } },
          x: { grid: { color: g }, ticks: { font: { size: 11 }, maxRotation: 45, autoSkip: true, maxTicksLimit: 12 } },
        },
      },
    })
  } catch { /* give up */ }
}

// ─── GOOGL EPS vs Capital Gain chart ─────────────────────────
function renderGOOGLEpsGainChart() {
  if (!ChartJS) return
  const el = gEpsGainCanvas.value
  if (!el) return
  safeDestroyChart(gEpsGainChart); gEpsGainChart = null
  const g = gc()
  const rows = gEpsGainSeries.value
  const epsColors = rows.map(d => d.projected ? '#7dd3fc' : '#378ADD')
  const capColors = rows.map(d => d.projected ? '#86efac' : '#1D9E75')

  try {
    gEpsGainChart = new ChartJS(el, {
      type: 'bar',
      data: {
        labels: rows.map(d => d.year),
        datasets: [
          { label: 'EPS gain %', data: rows.map(d => d.eps), backgroundColor: epsColors },
          { label: 'Capital gain %', data: rows.map(d => d.cap), backgroundColor: capColors },
        ],
      },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: c => {
                const row = rows[c.dataIndex]
                const suffix = row?.projected ? ' (projected)' : ''
                return `${c.dataset.label}${suffix}: ${c.raw}%`
              },
              afterBody: items => {
                const row = rows[items?.[0]?.dataIndex]
                if (!row?.projected) return null
                return [
                  `EPS estimate: ${dlr(row.epsEstimate)}`,
                  `Implied price: ${dlr(row.expectedPrice)}`,
                  `EPS source: ${row.source}`,
                  `Price source: ${row.priceSource}`,
                ]
              },
            },
          },
        },
        scales: {
          y: { grid: { color: g }, ticks: { font: { size: 11 }, callback: v => v + '%' }, title: { display: true, text: 'Annual gain %', font: { size: 11 } } },
          x: { grid: { display: false }, ticks: { font: { size: 11 } } },
        },
      },
    })
  } catch { /* give up */ }
}

// ─── GOOGL DCF EPS growth path chart ─────────────────────────
// Continuous line yr 0–10. Phase 1 (blue, yr 0–5) and Phase 2 (teal, yr 5–10)
// as separate datasets that share yr 5 to connect. Amber fill = PV of each
// year's EPS at d — the gap between EPS and PV widens with higher d.
function renderGOOGLDcfChart() {
  if (!ChartJS) return
  const el = gDcfCanvas.value
  if (!el) return
  safeDestroyChart(gDcfChart); gDcfChart = null

  const base = gBaseEPS.value
  const g5 = gG5.value / 100
  const h5 = gH5.value / 100
  const d  = gD.value  / 100

  const years = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  const epsAt = yr => {
    if (yr <= 5) return base * Math.pow(1 + g5, yr)
    return base * Math.pow(1 + g5, 5) * Math.pow(1 + h5, yr - 5)
  }

  // Phase 1: yr 0–5 visible, then null (no line drawn into phase 2)
  const phase1 = years.map(yr => yr <= 5 ? +epsAt(yr).toFixed(2) : null)
  // Phase 2: null up to yr 4, then yr 5–10 (shares yr 5 to connect segments)
  const phase2 = years.map(yr => yr >= 5 ? +epsAt(yr).toFixed(2) : null)
  // PV line: EPS discounted at d for each year
  const pvLine = years.map(yr => +(epsAt(yr) / Math.pow(1 + d, yr)).toFixed(2))

  const g = gc()

  try {
    gDcfChart = new ChartJS(el, {
      type: 'line',
      data: {
        labels: years.map(yr => `Yr ${yr}`),
        datasets: [
          {
            label: 'Phase 1 EPS (g5)',
            data: phase1,
            borderColor: '#378ADD',
            backgroundColor: 'transparent',
            pointRadius: years.map(yr => (yr === 0 || yr === 5) ? 5 : 3),
            pointBackgroundColor: '#378ADD',
            borderWidth: 2.5,
            tension: 0.2,
            spanGaps: false,
          },
          {
            label: 'Phase 2 EPS (h5)',
            data: phase2,
            borderColor: '#1D9E75',
            backgroundColor: 'transparent',
            pointRadius: years.map(yr => (yr === 5 || yr === 10) ? 5 : 3),
            pointBackgroundColor: '#1D9E75',
            borderWidth: 2.5,
            tension: 0.2,
            spanGaps: false,
          },
          {
            label: 'PV at d%',
            data: pvLine,
            borderColor: '#f59e0b',
            backgroundColor: 'rgba(245,158,11,0.08)',
            fill: true,
            pointRadius: 0,
            borderWidth: 1.5,
            borderDash: [4, 3],
            tension: 0.2,
          },
        ],
      },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: c => `${c.dataset.label}: $${c.raw}`,
            },
          },
        },
        scales: {
          y: {
            grid: { color: g },
            ticks: { font: { size: 11 }, callback: v => '$' + v },
            title: { display: true, text: 'EPS ($)', font: { size: 11 } },
          },
          x: { grid: { display: false }, ticks: { font: { size: 11 } } },
        },
      },
    })
  } catch { /* give up */ }
}

function renderGOOGLCharts() {
  renderGOOGLRevChart()
  renderGOOGLProjChart()
  renderGOOGLHistPEChart()
  renderGOOGLEpsGainChart()
  renderGOOGLDcfChart()
}

// ─── Finnhub via server routes (no key on client) ────────────
const CORE_TICKERS = ['NVDA', 'BX', 'GOOGL']
const watchlistExtras = computed(() => watchlist.value.filter(t => !CORE_TICKERS.includes(t)))
const allTickers = computed(() =>
  activeTab.value === 'watchlist' ? [...CORE_TICKERS, ...watchlistExtras.value] : CORE_TICKERS)

async function fetchQuotes(tickers) {
  if (!tickers.length) return
  try {
    const data = await $fetch(`/api/finnhub/quote?symbols=${tickers.join(',')}`)
    for (const ticker of tickers) {
      const q = data[ticker]
      if (q && Number.isFinite(q.c) && q.c > 0) {
        prices[ticker]      = q.c
        prevPrices[ticker]  = q.pc
        dayRanges[ticker]   = { o: q.o ?? null, h: q.h ?? null, l: q.l ?? null }
        priceStates[ticker] = 'resolved'
      } else if (priceStates[ticker] !== 'resolved') {
        priceStates[ticker] = 'error'
      }
    }
  } catch {
    for (const ticker of tickers) {
      if (priceStates[ticker] !== 'resolved') priceStates[ticker] = 'error'
    }
  }
}

// Daily reference stats (market cap, avg volume, 52-wk range). A rate-limited
// first load returns some symbols as `pending`; those are retried a minute later.
let statsRetryTimer = null
async function fetchStats(tickers, attempt = 0) {
  const missing = tickers.filter(t => !refStats[t])
  if (!missing.length) return
  try {
    const { stats, pending } = await $fetch(`/api/finnhub/stats?symbols=${missing.join(',')}`)
    Object.assign(refStats, stats)
    if (pending?.length && attempt < 3) {
      clearTimeout(statsRetryTimer)
      statsRetryTimer = setTimeout(() => fetchStats(pending, attempt + 1), 65_000)
    }
  } catch { /* stats are optional — cells show a dash */ }
}

async function refreshWatchlist() {
  await fetchQuotes(allTickers.value)
  fetchStats(watchlist.value)
}

// NOTE: the historical P/E series are canonical (see *_PE_CANONICAL) and are
// never overwritten by Finnhub — the API contributes only the live price,
// from which the current-quarter P/E point is derived.

// ─── Polling (replaces WebSocket — API key stays server-only) ─
function startPolling() {
  stopPolling()
  pollTick = 0
  pollTimer = setInterval(async () => {
    if (livePaused.value) return
    pollTick++
    const withList = activeTab.value === 'watchlist' && pollTick % WATCHLIST_EVERY_TICKS === 0
    await fetchQuotes(withList ? allTickers.value : CORE_TICKERS)
    statusText.value = 'Live (30s)'
  }, POLL_INTERVAL_MS)
}

function stopPolling() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null }
  clearTimeout(statsRetryTimer)
}

async function toggleLiveStream() {
  if (livePaused.value) {
    livePaused.value = false
    statusText.value = 'Fetching...'
    await fetchQuotes(allTickers.value)
    statusText.value = 'Live (30s)'
    startPolling()
  } else {
    livePaused.value = true
    stopPolling()
    statusText.value = 'Paused'
  }
}

// ─── Watchlist actions ────────────────────────────────────────
async function addTicker() {
  const t = newTicker.value.trim().toUpperCase()
  if (!t || watchlist.value.includes(t)) { newTicker.value = ''; return }
  watchlist.value.push(t)
  newTicker.value = ''
  await fetchQuotes([t])
  fetchStats([t])
}

function removeTicker(t) {
  watchlist.value = watchlist.value.filter(x => x !== t)
}

function resetWatchlist() {
  watchlist.value = [...DEFAULT_WATCHLIST]
  refreshWatchlist()
}

// ─── Throttle for price-driven chart redraws ──────────────────
const CHART_PRICE_UPDATE_MS = 2000

function throttle(fn, ms) {
  let last = 0, timeout = null
  return () => {
    const now = Date.now()
    const run = () => { last = Date.now(); fn() }
    if (now - last >= ms) {
      if (timeout) { clearTimeout(timeout); timeout = null }
      run()
    } else if (!timeout) {
      timeout = setTimeout(() => { timeout = null; run() }, ms - (now - last))
    }
  }
}
const throttledNVDAPriceCharts = throttle(() => {
  if (activeTab.value !== 'nvda') return
  renderNVDAProjChart()
  renderNVDAHistPEChart()
  renderNVDAEpsGainChart()
}, CHART_PRICE_UPDATE_MS)
const throttledBXPriceCharts = throttle(() => {
  if (activeTab.value !== 'bx') return
  renderBXProjChart()
  renderBXDeGainChart()
  renderBXHistPDEChart()
}, CHART_PRICE_UPDATE_MS)
const throttledGOOGLPriceCharts = throttle(() => {
  if (activeTab.value !== 'googl') return
  renderGOOGLProjChart()
  renderGOOGLHistPEChart()
  renderGOOGLEpsGainChart()
}, CHART_PRICE_UPDATE_MS)

// ─── Lifecycle ────────────────────────────────────────────────
onMounted(async () => {
  // ─── Initialize reactive stores from config ─────────────────
  // Computed getters/setters now expose these to the template.
  // No watch() syncing needed — computed handles two-way binding.
  clientNow.value = new Date()
  Object.assign(nvdaState, cloneConfigForReactive(TICKER_CONFIG.NVDA))
  Object.assign(bxState, cloneConfigForReactive(TICKER_CONFIG.BX))
  Object.assign(googlState, cloneConfigForReactive(TICKER_CONFIG.GOOGL))
  if (TICKER_CONFIG.NVDA.defaultScenario) applyNVDAScenario(TICKER_CONFIG.NVDA.defaultScenario)

  isLg.value = window.matchMedia('(min-width: 1024px)').matches
  sidebarOpen.value = isLg.value
  window.addEventListener('resize', checkBreakpoint)

  const { default: Chart } = await import('chart.js/auto')
  ChartJS = Chart

  // Render immediately with defaults
  renderNVDACharts()

  // Fetch quotes then start polling. The historical P/E series are canonical;
  // the quote alone drives the live current-quarter point.
  await fetchQuotes(allTickers.value)
  statusText.value = 'Live (30s)'
  startPolling()
})

onUnmounted(() => {
  window.removeEventListener('resize', checkBreakpoint)
  stopPolling()
  ;[nProjChart, nRevChart, nHistPeChart, nEpsGainChart, nDcfChart,
    bProjChart, bDeChart, bDeGainChart, bHistPdeChart,
    gProjChart, gRevChart, gHistPeChart, gEpsGainChart, gDcfChart].forEach(safeDestroyChart)
})

// ─── Watchers ─────────────────────────────────────────────────
// NVDA P/E projection
watch([nEps1, nEps2, nPeMin, nPeMax, nG, nProjZoomed], () => {
  if (activeTab.value !== 'nvda') return
  renderNVDAProjChart()
  renderNVDAEpsGainChart()
})
// NVDA revenue model
watch([nR1, nR2, nR3, nR4], () => {
  if (activeTab.value === 'nvda') renderNVDARevChart()
})
// NVDA DCF chart
watch(nDcfFull, () => {
  if (activeTab.value !== 'nvda') return
  renderNVDADcfChart()
  renderNVDAEpsGainChart()
})
// NVDA historical P/E (updates when Finnhub data arrives)
watch(nHistPE, () => {
  if (activeTab.value === 'nvda') renderNVDAHistPEChart()
}, { deep: true })
// BX projection
watch([bDe1, bDe2, bPMin, bPMax, bG, bD, bProjZoomed], () => {
  if (activeTab.value !== 'bx') return
  renderBXProjChart()
  renderBXDeGainChart()
})
// BX DE growth
watch([bDe1, bDe2, bPay, bG], () => {
  if (activeTab.value !== 'bx') return
  renderBXDeChart()
  renderBXDeGainChart()
})
// Price throttle
watch(nvdaPrice, throttledNVDAPriceCharts)
watch(bxPrice, throttledBXPriceCharts)
watch(googlPrice, throttledGOOGLPriceCharts)
// GOOGL revenue model
watch([gR1, gR2, gR3, gR4], () => {
  if (activeTab.value === 'googl') renderGOOGLRevChart()
})
// GOOGL projection
watch([gEps1, gEps2, gPeMin, gPeMax, gG, gProjZoomed], () => {
  if (activeTab.value !== 'googl') return
  renderGOOGLProjChart()
  renderGOOGLEpsGainChart()
})
// GOOGL historical P/E (updates when Finnhub data arrives)
watch(gHistPE, () => {
  if (activeTab.value === 'googl') renderGOOGLHistPEChart()
}, { deep: true })
// GOOGL DCF chart
watch([gBaseEPS, gG5, gH5, gD], () => {
  if (activeTab.value !== 'googl') return
  renderGOOGLDcfChart()
  renderGOOGLEpsGainChart()
})
// Tab switch — render newly visible charts
// Opening the watchlist pulls its quotes + stats straight away rather than
// waiting for the next poll.
let watchlistFetchedAt = 0
watch(activeTab, (tab) => {
  if (tab !== 'watchlist' || livePaused.value || Date.now() - watchlistFetchedAt < POLL_INTERVAL_MS) return
  watchlistFetchedAt = Date.now()
  refreshWatchlist()
})
watch(activeTab, (tab) => {
  if (tab === 'nvda')  renderNVDACharts()
  if (tab === 'bx')    renderBXCharts()
  if (tab === 'googl') renderGOOGLCharts()
}, { flush: 'post' })
// Persist watchlist
watch(watchlist, () => {
  if (!import.meta.client) return
  try { localStorage.setItem(WATCHLIST_KEY, JSON.stringify(watchlist.value)) } catch {}
}, { deep: true })
</script>

<template>
  <div class="sa-root relative flex flex-col lg:flex-row gap-0 h-full min-h-0">

    <!-- ── Mobile drawer ──────────────────────────────────────── -->
    <Teleport to="body">
      <div v-if="sidebarOpen && !isLg" class="lg:hidden fixed inset-0 z-[1100] bg-black/60" @click="toggleSidebar" aria-hidden="true" />
      <aside v-if="sidebarOpen && !isLg" class="lg:hidden fixed inset-y-0 left-0 z-[1101] w-[85vw] max-w-sm bg-zinc-950 backdrop-blur-xl flex flex-col overflow-hidden">
        <div class="flex-1 overflow-y-auto px-5 pt-8 pb-6 space-y-1">
          <div class="flex items-center justify-between mb-4">
            <span class="text-[12px] font-semibold tracking-widest uppercase text-zinc-400">Controls</span>
            <button @click="toggleSidebar" class="p-1.5 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors">
              <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>
          <template v-for="group in currentSliders" :key="group.section + '-m'">
            <p class="pt-3 pb-1 text-[10px] font-semibold tracking-widest uppercase text-zinc-600">{{ group.section }}</p>
            <div v-for="s in group.items" :key="s.label + '-m'" class="py-1.5">
              <div class="flex items-baseline justify-between mb-1 gap-2">
                <span class="text-[12px] text-zinc-400 leading-tight">{{ s.label }}</span>
                <span class="text-[13px] font-medium text-zinc-200 tabular-nums whitespace-nowrap flex-shrink-0">{{ s.fmt(s.model.value) }}</span>
              </div>
              <input type="range" :min="s.min" :max="s.max" :step="s.step" v-model.number="s.model.value" class="w-full accent-blue-400" />
            </div>
          </template>
          <template v-if="activeTab === 'watchlist'">
            <p class="pt-3 pb-1 text-[10px] font-semibold tracking-widest uppercase text-zinc-600">Add Ticker</p>
            <div class="flex gap-2">
              <input type="text" v-model="newTicker" placeholder="e.g. MSFT" @keydown.enter="addTicker" class="flex-1 text-[13px] px-3 py-1.5 rounded-md border border-zinc-700 bg-zinc-900 text-zinc-200 placeholder-zinc-600" />
              <button @click="addTicker" class="text-[12px] px-3 py-1.5 rounded-md border border-zinc-700 bg-zinc-800/60 text-zinc-300 hover:text-zinc-100 transition-colors">Add</button>
            </div>
          </template>
          <div class="pb-6" />
        </div>
      </aside>
    </Teleport>

    <!-- ── Desktop sidebar ────────────────────────────────────── -->
    <aside
      class="hidden lg:flex flex-shrink-0 flex-col overflow-hidden border-r border-zinc-800/60 bg-zinc-950/60 backdrop-blur-sm transition-[width] duration-300 ease-in-out"
      :class="sidebarOpen ? 'lg:w-80 xl:w-96' : 'lg:w-10'"
    >
      <button v-if="!sidebarOpen" @click="toggleSidebar" class="flex items-center justify-center w-10 h-10 mt-24 text-zinc-500 hover:text-zinc-200 transition-colors" title="Expand controls">
        <svg class="w-4 h-4 rotate-180" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" /></svg>
      </button>
      <div v-show="sidebarOpen" ref="sidebarScrollEl" class="flex-1 overflow-y-auto px-5 pt-24 pb-6 space-y-1">
        <template v-for="(group, gi) in currentSliders" :key="group.section">
          <div :class="gi === 0 ? 'flex items-center justify-between' : ''">
            <p class="pt-3 pb-1 text-[10px] font-semibold tracking-widest uppercase text-zinc-600">{{ group.section }}</p>
            <button v-if="gi === 0" @click="toggleSidebar" class="flex items-center gap-1 text-zinc-500 hover:text-zinc-200 transition-colors" title="Collapse controls">
              <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" /></svg>
            </button>
          </div>
          <div v-for="s in group.items" :key="s.label" class="py-1.5">
            <div class="flex items-baseline justify-between mb-1 gap-2">
              <span class="text-[12px] text-zinc-400 leading-tight">{{ s.label }}</span>
              <span class="text-[13px] font-medium text-zinc-200 tabular-nums whitespace-nowrap flex-shrink-0">{{ s.fmt(s.model.value) }}</span>
            </div>
            <input type="range" :min="s.min" :max="s.max" :step="s.step" v-model.number="s.model.value" class="w-full accent-blue-400" tabindex="-1" />
          </div>
        </template>
        <template v-if="activeTab === 'watchlist'">
          <p class="pt-3 pb-1 text-[10px] font-semibold tracking-widest uppercase text-zinc-600">Add Ticker</p>
          <div class="flex gap-2">
            <input type="text" v-model="newTicker" placeholder="e.g. MSFT" @keydown.enter="addTicker" class="flex-1 text-[13px] px-3 py-1.5 rounded-md border border-zinc-700 bg-zinc-900 text-zinc-200 placeholder-zinc-600" />
            <button @click="addTicker" class="text-[12px] px-3 py-1.5 rounded-md border border-zinc-700 bg-zinc-800/60 text-zinc-300 hover:text-zinc-100 transition-colors">Add</button>
          </div>
        </template>
        <div class="pb-6" />
      </div>
    </aside>

    <!-- ── Main panel ─────────────────────────────────────────── -->
    <main class="flex-1 min-w-0 px-6 pt-24 pb-6 space-y-5 overflow-y-auto overflow-x-hidden">

      <!-- Mobile controls toggle -->
      <button @click="toggleSidebar" class="lg:hidden inline-flex items-center gap-2 text-[12px] px-4 py-2 rounded-lg border border-zinc-700 bg-zinc-900/80 text-zinc-300 hover:text-zinc-100 hover:border-zinc-500 transition-all">
        <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M10.5 6h9.75M10.5 6a1.5 1.5 0 11-3 0m3 0a1.5 1.5 0 10-3 0M3.75 6H7.5m3 12h9.75m-9.75 0a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m-3.75 0H7.5m9-6h3.75m-3.75 0a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m-9.75 0h9.75" /></svg>
        Controls
      </button>

      <!-- Tabs -->
      <div class="tabs">
        <button class="tab" :class="{ active: activeTab === 'nvda' }" @click="activeTab = 'nvda'">NVDA</button>
        <button class="tab" :class="{ active: activeTab === 'bx' }" @click="activeTab = 'bx'">BX</button>
        <button class="tab" :class="{ active: activeTab === 'googl' }" @click="activeTab = 'googl'">GOOGL</button>
        <button class="tab" :class="{ active: activeTab === 'watchlist' }" @click="activeTab = 'watchlist'">Watchlist</button>
      </div>

      <!-- Live pill -->
      <div class="live-pill">
        <span class="live-dot" :class="{ paused: livePaused }" />
        <span>{{ statusText }}</span>
        <button type="button" class="live-toggle" @click="toggleLiveStream">{{ livePaused ? 'Resume' : 'Pause' }}</button>
      </div>

      <!-- Shown on every tab -->
      <p class="disclaimer">A personal modelling tool, shown for illustration. Not investment advice. Inputs are updated by hand and can be out of date.</p>

      <!-- ═══════════ NVDA TAB ═══════════ -->
      <div v-show="activeTab === 'nvda'" class="space-y-5">

        <div v-if="staleness.NVDA" class="staleness-note">
          <template v-if="staleness.NVDA.results">Reported results are through {{ staleness.NVDA.formatted }}, {{ staleness.NVDA.days }} days ago.</template><template v-else>Financial inputs last updated {{ staleness.NVDA.formatted }}, {{ staleness.NVDA.days }} days ago.</template> A quarter may have reported since — verify before relying on the current multiple.
        </div>

        <!-- Metric cards -->
        <div class="grid grid-cols-2 xl:grid-cols-4 gap-3">
          <div class="metric-card">
            <p class="mc-label">Current price</p>
            <p class="mc-value" v-if="nPriceReady">{{ dlr(nvdaPrice) }}</p>
            <p class="mc-value price-unavailable" v-else-if="nPriceState === 'error'">unavailable</p>
            <p class="mc-value" v-else><span class="skeleton-line" /></p>
            <p class="mc-sub" v-if="nPriceReady" :class="colCls(nvdaChg)">{{ absDlr(nvdaChg) }} ({{ pct(nvdaChgPct, 2) }})</p>
            <p class="mc-sub" v-else>{{ nPriceState === 'error' ? 'live quote failed' : 'fetching live price…' }}</p>
          </div>
          <div class="metric-card">
            <p class="mc-label">1yr target range</p>
            <p class="mc-value">{{ n1Range }}</p>
            <p class="mc-sub" v-if="nPriceReady">{{ n1RangeSub }}</p>
            <p class="mc-sub" v-else-if="nPriceState === 'error'">price unavailable</p>
            <p class="mc-sub" v-else><span class="skeleton-line skeleton-sm" /></p>
          </div>
          <div class="metric-card">
            <p class="mc-label">2yr target range</p>
            <p class="mc-value">{{ n2Range }}</p>
            <p class="mc-sub" v-if="nPriceReady">{{ n2RangeSub }}</p>
            <p class="mc-sub" v-else-if="nPriceState === 'error'">price unavailable</p>
            <p class="mc-sub" v-else><span class="skeleton-line skeleton-sm" /></p>
          </div>
          <div class="metric-card metric-card-help">
            <div class="mc-head">
              <p class="mc-label">Staged DCF floor</p>
              <button type="button" class="help-dot" aria-label="Explain staged DCF floor">?</button>
              <div class="metric-help" role="tooltip">
                Present value estimate: {{ dlr(nDcfBreakdown.pvEarnings) }} discounted EPS for years 1&ndash;10 + {{ dlr(nDcfBreakdown.pvTerminal) }} discounted value beyond year 10, at {{ nD }}%.
              </div>
            </div>
            <p class="mc-value">{{ dlr(nFloor) }}</p>
            <p class="mc-sub" v-if="nPriceReady" :class="colCls(nVsFloor)">{{ nVsFloor >= 0 ? 'Price BELOW floor' : 'Price above floor' }}</p>
            <p class="mc-sub" v-else-if="nPriceState === 'error'">price unavailable</p>
            <p class="mc-sub" v-else><span class="skeleton-line skeleton-sm" /></p>
          </div>
        </div>

        <!-- ── Conviction signal ──────────────────────────────────── -->
        <div v-if="nConviction" class="conviction-card" :class="[`conviction-${nConviction.color}`, { 'conviction-qualified': nCaveat }]">
          <div class="conviction-signal">{{ nConviction.signal }}<span v-if="nCaveat" class="conviction-qualifier">{{ nCaveat.qualifier }}</span></div>
          <div class="conviction-body">
            <div class="conviction-reason">{{ nConviction.reason }}</div>
            <div class="conviction-context">{{ nConviction.context }}</div>
            <div v-if="nConviction.divergence" class="conviction-divergence">{{ nConviction.divergence }}</div>
          </div>
        </div>

        <!-- What the model cannot see (config: NVDA.caveat) -->
        <div v-if="nCaveat" class="staleness-note model-caveat">
          <strong>{{ nCaveat.title }}.</strong> {{ nCaveat.text }}
          <span class="model-caveat-date">As of {{ nCaveat.formatted }}. See the <NuxtLink to="/apps/ai-complex" class="underline">AI Complex board</NuxtLink> for the signals behind this.</span>
        </div>

        <!-- ── Scenario presets ───────────────────────────────────── -->
        <div class="card">
          <div class="card-title">Scenario presets — reconfigure the model</div>
          <div class="insight">Quick-load predefined scenarios: growth rates, terminal assumptions, and P/E multiples. Each preset applies a complete configuration to the DCF and valuation models. Click to apply; sliders adjust independently afterward. P/E bands were last set {{ nBandsSet.formatted }}, when the stock traded at {{ nBandsSet.pe }}&times; trailing earnings.
            <span v-if="nActiveScenario.active" class="ml-2 text-zinc-400">
              Active: <strong>{{ nScenarioButtonLabel }}</strong>
              <button type="button" @click="applyNVDAScenario(nActiveScenario.active)" class="ml-1 text-blue-400 hover:text-blue-300 underline text-[12px]" v-if="nActiveScenario.isDirty">reset to {{ TICKER_CONFIG.NVDA.scenarios[nActiveScenario.active].label }}</button>
            </span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button v-for="(scenario, key) in TICKER_CONFIG.NVDA.scenarios" :key="key" class="scenario-btn" :class="{ active: nActiveScenario.active === key }" @click="applyNVDAScenario(key)">
              <div class="scenario-label">{{ scenario.label }}</div>
              <div class="scenario-desc">{{ scenario.description }}</div>
            </button>
          </div>
        </div>

        <!-- ── Scenario comparison strip ────────────────────────────── -->
        <div class="card">
          <div class="card-title">Scenario intrinsic floors</div>
          <div class="insight">{{ nScenarioCaption }}</div>

          <!-- Number line ─────────────────────────────────────────── -->
          <div class="scenario-numberline">
            <svg width="100%" height="40" preserveAspectRatio="none">
              <defs>
                <linearGradient id="nl-grad-bear">
                  <stop offset="0%" stop-color="#ef4444" />
                  <stop offset="100%" stop-color="#991b1b" />
                </linearGradient>
                <linearGradient id="nl-grad-base">
                  <stop offset="0%" stop-color="#f59e0b" />
                  <stop offset="100%" stop-color="#b45309" />
                </linearGradient>
                <linearGradient id="nl-grad-bull">
                  <stop offset="0%" stop-color="#10b981" />
                  <stop offset="100%" stop-color="#065f46" />
                </linearGradient>
              </defs>

              <!-- Baseline -->
              <line x1="2%" y1="50%" x2="98%" y2="50%" stroke="rgba(255,255,255,0.2)" stroke-width="1" />

              <!-- Bear marker -->
              <circle :cx="`${nScenarioLinePositions.bear}%`" cy="50%" r="2.5%" fill="url(#nl-grad-bear)" />
              <!-- Base marker -->
              <circle :cx="`${nScenarioLinePositions.base}%`" cy="50%" r="2.5%" fill="url(#nl-grad-base)" />
              <!-- Bull marker -->
              <circle :cx="`${nScenarioLinePositions.bull}%`" cy="50%" r="2.5%" fill="url(#nl-grad-bull)" />
              <!-- Price marker (hollow circle) — only once the live quote resolves -->
              <circle v-if="nPriceReady" :cx="`${nScenarioLinePositions.price}%`" cy="50%" r="2%" fill="none" stroke="#7dd3fc" stroke-width="0.3%" />
            </svg>
          </div>

          <!-- Legend ───────────────────────────────────────────────── -->
          <div class="chart-legend" style="margin-top: 1rem;">
            <span class="legend-item"><span class="legend-dot" style="background:#ef4444" />Bear</span>
            <span class="legend-item"><span class="legend-dot" style="background:#f59e0b" />Base</span>
            <span class="legend-item"><span class="legend-dot" style="background:#10b981" />Bull</span>
            <span class="legend-item"><span class="legend-circle" />Current price</span>
          </div>

          <!-- Comparison table ───────────────────────────────────── -->
          <table style="margin-top: 1.5rem;">
            <thead>
              <tr>
                <th>Scenario</th>
                <th style="text-align: right;">Yr-10 EPS</th>
                <th style="text-align: right;">Implied Revenue</th>
                <th style="text-align: right;">Floor</th>
                <th style="text-align: right;">Spot vs Floor</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(label, key) in { bear: 'Bear', base: 'Base', bull: 'Bull' }" :key="key">
                <td><strong>{{ label }}</strong></td>
                <td style="text-align: right;">${{ nScenarioFloors[key]?.yr10EPS.toFixed(2) }}</td>
                <td style="text-align: right;">${{ (nScenarioImpliedRev[key] / 1000).toFixed(2) }}T</td>
                <td style="text-align: right;">${{ nScenarioFloors[key]?.floor.toFixed(2) }}</td>
                <td style="text-align: right;" :class="nPriceReady ? colCls(nvdaPrice - nScenarioFloors[key]?.floor) : ''">{{ nPriceReady ? pct((nvdaPrice - nScenarioFloors[key]?.floor) / nScenarioFloors[key]?.floor, 1) : '—' }}</td>
              </tr>
            </tbody>
          </table>

          <p class="note">Net margin from the revenue model: {{ nEarningsNote.gm }}% GM × (1 − {{ nEarningsNote.opex }}% opex share of gross profit) × (1 − {{ nEarningsNote.tax }}% tax) = {{ nEarningsNote.netMargin }}%, over {{ nEarningsNote.shares }}B diluted shares. Implied revenue = Yr-10 EPS × shares ÷ net margin.</p>
        </div>

        <!-- ── Historical P/E card ─────────────────────────────── -->
        <div class="card">
          <div class="card-title">Historical TTM P/E &mdash; context for your multiples</div>
          <div class="insight">Historical range: avg P/E plus or minus one sample standard deviation. {{ nHistCaption }} Descriptive context only — where the multiple has been, not where it belongs. The conviction banner grades against the active scenario's band; these stats drive the chart band and the trend estimate below.</div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-1">
            <div class="tcard">
              <div class="tlabel">Avg TTM P/E</div>
              <div class="tprice">{{ nHistStats.avg.toFixed(1) }}&times;</div>
            </div>
            <div class="tcard">
              <div class="tlabel">Typical spread</div>
              <div class="tprice">{{ nHistStats.sigma.toFixed(1) }}</div>
              <div class="tret">1 standard deviation</div>
            </div>
            <div class="tcard hero">
              <div class="tlabel">Low end of normal range</div>
              <div class="tprice">{{ nHistStats.low.toFixed(1) }}&times;</div>
              <div class="tret">current slider: {{ nPeMin.toFixed(1) }}&times;</div>
            </div>
            <div class="tcard hero">
              <div class="tlabel">High end of normal range</div>
              <div class="tprice">{{ nHistStats.high.toFixed(1) }}&times;</div>
              <div class="tret">current slider: {{ nPeMax.toFixed(1) }}&times;</div>
            </div>
          </div>

          <!-- Forward P/E trend estimate -->
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-1" style="margin-top: 4px;">
            <div class="tcard hero">
              <div class="tlabel">P/E trend estimate, Qtr 12</div>
              <div class="tprice" v-if="nPriceReady">{{ nTrendQ12.toFixed(1) }}&times;</div>
              <div class="tprice" v-else-if="nPriceState === 'error'">—</div>
              <div class="tprice" v-else><span class="skeleton-line" /></div>
              <div class="tret">least-squares, 4 quarters forward</div>
            </div>
            <div class="insight sm:col-span-2" style="margin: 0; align-self: center;">Least-squares trend on the last {{ nHistPE.length }} quarters, extrapolated four quarters forward.<template v-if="nCompressionStreak >= 2"> The multiple has compressed in each of the last {{ nCompressionStreak === 3 ? 'three' : nCompressionStreak }} quarters.</template></div>
          </div>

          <div class="chart-wrap" style="height:300px"><canvas ref="nHistPeCanvas" /></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-line" style="background:#378ADD" />TTM P/E</span>
            <span class="legend-item"><span class="legend-dash" style="border-color:#888780" />Avg ({{ nHistStats.avg.toFixed(1) }}&times;)</span>
            <span class="legend-item"><span class="legend-fill" />Historical range (descriptive)</span>
            <span v-if="nPriceReady" class="legend-item"><span class="legend-dash" style="border-color:#f59e0b" />Trend (4Q forward)</span>
          </div>
          <p class="note">Canonical completed-quarter series ({{ NVDA_PE_CANONICAL.length }} quarters); the Current point is live price &divide; TTM normalized EPS. Never overwritten by API data.</p>
        </div>

        <!-- ── P/E Projection card ─────────────────────────────── -->
        <div class="card">
          <div class="card-title">P/E valuation &mdash; price targets &amp; 10-year projection</div>
          <div class="insight">Price target = Forward EPS &times; P/E multiple. Sliders default to the normal historical P/E range. Solid lines = 1yr/2yr targets; dotted = extrapolation.</div>

          <div class="section-label">1-year targets</div>
          <div class="targets">
            <div class="tcard hero"><div class="tlabel">High target</div><div class="tprice" :class="nPriceReady ? colCls(nP1h - nvdaPrice) : ''">{{ dlr(nP1h) }}</div><div class="tret" v-if="nPriceReady">{{ pct((nP1h - nvdaPrice) / nvdaPrice) }} from today</div><div class="tret" v-else-if="nPriceState === 'error'">price unavailable</div><div class="tret" v-else><span class="skeleton-line skeleton-sm" /></div></div>
            <div class="tcard hero"><div class="tlabel">Low target</div><div class="tprice" :class="nPriceReady ? colCls(nP1l - nvdaPrice) : ''">{{ dlr(nP1l) }}</div><div class="tret" v-if="nPriceReady">{{ pct((nP1l - nvdaPrice) / nvdaPrice) }} from today</div><div class="tret" v-else-if="nPriceState === 'error'">price unavailable</div><div class="tret" v-else><span class="skeleton-line skeleton-sm" /></div></div>
          </div>
          <div class="section-label">2-year targets</div>
          <div class="targets">
            <div class="tcard"><div class="tlabel">High target</div><div class="tprice" :class="nPriceReady ? colCls(nP2h - nvdaPrice) : ''">{{ dlr(nP2h) }}</div><div class="tret" v-if="nPriceReady">{{ pct((nP2h - nvdaPrice) / nvdaPrice) }} from today</div><div class="tret" v-else-if="nPriceState === 'error'">price unavailable</div><div class="tret" v-else><span class="skeleton-line skeleton-sm" /></div></div>
            <div class="tcard"><div class="tlabel">Low target</div><div class="tprice" :class="nPriceReady ? colCls(nP2l - nvdaPrice) : ''">{{ dlr(nP2l) }}</div><div class="tret" v-if="nPriceReady">{{ pct((nP2l - nvdaPrice) / nvdaPrice) }} from today</div><div class="tret" v-else-if="nPriceState === 'error'">price unavailable</div><div class="tret" v-else><span class="skeleton-line skeleton-sm" /></div></div>
          </div>

          <!-- Tension flag: trend estimate vs active scenario band floor -->
          <div v-if="nTrendTension" class="insight rev-sanity-warning">
            The trend estimate ({{ nTrendTension.trend.toFixed(1) }}&times;) is below the active scenario's multiple band floor ({{ nTrendTension.min.toFixed(1) }}&times;). The targets above assume the compression trend does not continue.
          </div>

          <div class="chart-toolbar">
            <button class="zoom-btn" :class="{ active: nProjZoomed }" @click="nProjZoomed = !nProjZoomed">{{ nProjZoomed ? '\u21a9 Full 10yr' : '\uD83D\uDD0D Zoom 1\u20132yr' }}</button>
          </div>
          <div class="chart-wrap"><canvas ref="nProjCanvas" /></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-line" style="background:#888780" />Today</span>
            <span class="legend-item"><span class="legend-line" style="background:#378ADD" />High (solid = targets)</span>
            <span v-if="!nProjZoomed" class="legend-item"><span class="legend-dash" style="border-color:#378ADD" />High (extrapolated)</span>
            <span class="legend-item"><span class="legend-line" style="background:#1D9E75" />Low (solid = targets)</span>
            <span v-if="!nProjZoomed" class="legend-item"><span class="legend-dash" style="border-color:#1D9E75" />Low (extrapolated)</span>
          </div>
          <p class="note">Dotted lines extrapolate using projection growth g and the same P/E range &mdash; not a forecast.</p>
        </div>

        <!-- ── Staged DCF card ──────────────────────────────────── -->
        <div class="card">
          <div class="card-title">Staged DCF &mdash; intrinsic floor</div>
          <div class="insight">This is a present-value estimate, not a price target. It takes consensus EPS for 2 years, applies staged growth rates for 8 more, then values everything after year 10 as a {{ nTerminal.years }}-year fade at {{ +(nTerminal.growth * 100).toFixed(1) }}% (Rx formula) followed by growth of {{ +((nTerminal.perpetualGrowth ?? 0) * 100).toFixed(1) }}% a year in perpetuity &mdash; all discounted back at {{ nD }}%.</div>
          <div class="insight">Current breakdown: {{ dlr(nDcfBreakdown.pvEarnings) }} from discounted year 1&ndash;10 EPS + {{ dlr(nDcfBreakdown.pvFade) }} from the fade years + {{ dlr(nDcfBreakdown.pvPerpetual) }} from the perpetuity = {{ dlr(nDcfBreakdown.floor) }}.</div>
          <div class="insight" :class="nDcfImpliedRev.flagged ? 'rev-sanity-warning' : ''">
            <strong>Yr-10 implied revenue:</strong> {{ dlr(nDcfImpliedRev.value / 1e12) }}T
            <span v-if="nDcfImpliedRev.flagged" class="rev-sanity-flag" title="This growth path implies annual revenue larger than the entire current global semiconductor industry. Confirm this is intended.">
              ⚠️ Exceeds sanity ceiling ($1.5T)
            </span>
          </div>

          <!-- ── Model inputs ─────────────────────────────────────── -->
          <div class="section-label">Model inputs</div>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">

            <!-- Base value -->
            <div class="mi-block">
              <div class="mi-title">Base value</div>
              <div class="mi-value">${{ nBaseEPS.toFixed(2) }}</div>
              <div class="mi-note">{{ TICKER_CONFIG.NVDA.baseValueLabel }}</div>
              <div class="mi-note">Seed years override the base in the staged path.</div>
            </div>

            <!-- CAPM -->
            <div class="mi-block">
              <div class="mi-title">CAPM discount rate</div>
              <div class="mi-row"><label>Risk-free rf</label><input type="number" step="0.01" min="0" max="10" v-model.number="nCapmRf" class="mi-input" /><span>%</span></div>
              <div class="mi-row"><label>Equity risk premium</label><input type="number" step="0.1" min="0" max="12" v-model.number="nCapmErp" class="mi-input" /><span>%</span></div>
              <div class="mi-row"><label>Beta</label><input type="number" step="0.01" min="0" max="4" v-model.number="nCapmBeta" class="mi-input" /><span>&nbsp;</span></div>
              <div class="mi-note">d = rf + beta &times; erp = <strong>{{ nD }}%</strong></div>
            </div>

            <!-- Terminal -->
            <div class="mi-block">
              <div class="mi-title">Terminal value</div>
              <div class="mi-row"><label>Terminal growth</label><input type="number" step="0.5" min="0" max="30" :value="+(nTerminal.growth * 100).toFixed(1)" @change="e => nSetTerminalGrowth(e.target.value)" class="mi-input" /><span>%</span></div>
              <div class="mi-row"><label>Terminal years</label><input type="number" step="1" min="1" max="50" :value="nTerminal.years" @change="e => nSetTerminalYears(e.target.value)" class="mi-input" /><span>&nbsp;</span></div>
              <div class="mi-row"><label>Then, in perpetuity</label><input type="number" step="0.5" min="0" max="10" :value="+((nTerminal.perpetualGrowth ?? 0) * 100).toFixed(1)" @change="e => nSetPerpetualGrowth(e.target.value)" class="mi-input" /><span>%</span></div>
              <div class="mi-note">Rx {{ nDcfBreakdown.Rx.toFixed(5) }} &middot; derived multiple {{ nDcfBreakdown.mult.toFixed(3) }} &middot; beyond year 10 is {{ (nTerminalPercent * 100).toFixed(0) }}% of intrinsic</div>
              <div v-if="nTerminalDiverges" class="mi-note mi-warn">⚠️ Terminal growth ≥ discount rate — terminal value grows with each added year. Confirm this is intended.</div>
              <div v-if="nDcfBreakdown.perpetualDiverges" class="mi-note mi-warn">⚠️ Perpetual growth ≥ discount rate — the perpetuity has no finite value and is left out.</div>
            </div>
          </div>

          <!-- ── Staged growth editor ─────────────────────────────── -->
          <div class="mi-block mb-3">
            <div class="mi-title">Growth stages <span class="mi-note" style="display:inline">(applied after {{ nSeedValues.length }} consensus seed year{{ nSeedValues.length === 1 ? '' : 's' }})</span></div>
            <div v-for="(stage, i) in nGrowthStages" :key="i" class="mi-row stage-row">
              <label>Stage {{ i + 1 }}</label>
              <input type="number" step="1" min="1" max="20" :value="stage.years" @change="e => nSetStageYears(stage, e.target.value)" class="mi-input" /><span>yr at</span>
              <input type="number" step="0.5" :value="+(stage.rate * 100).toFixed(1)" @change="e => nSetStageRate(stage, e.target.value)" class="mi-input" /><span>%</span>
              <button type="button" class="stage-btn" :disabled="nGrowthStages.length <= 1" @click="nRemoveGrowthStage(i)" aria-label="Remove stage">&minus;</button>
            </div>
            <button type="button" class="stage-btn stage-add" @click="nAddGrowthStage()">+ add stage</button>
          </div>

          <!-- ── Value path table (seed vs derived) ───────────────── -->
          <div class="mi-block mb-3" style="overflow-x: auto;">
            <div class="mi-title">Value path</div>
            <table class="vp-table">
              <thead>
                <tr><th>Year</th><th style="text-align:right">EPS</th><th>Source</th></tr>
              </thead>
              <tbody>
                <tr v-for="row in nValuePath" :key="row.year">
                  <td>Yr {{ row.year }}</td>
                  <td style="text-align:right">${{ row.value.toFixed(2) }}</td>
                  <td><span class="vp-tag" :class="row.consensus ? 'vp-seed' : 'vp-derived'">{{ row.consensus ? 'consensus' : 'derived' }}</span></td>
                </tr>
              </tbody>
            </table>
            <p class="mi-note">Consensus rows are analyst inputs, not model output; derived rows come from the staged growth rates above.</p>
          </div>

          <div class="targets">
            <div class="tcard">
              <div class="tlabel">Intrinsic floor</div>
              <div class="tprice">{{ dlr(nFloor) }}</div>
              <div class="tret">{{ nGrowthStages.map(s => `${s.years}y@${(s.rate * 100).toFixed(0)}%`).join(' → ') }} → d {{ nD }}%</div>
            </div>
            <div class="tcard">
              <div class="tlabel">Price vs floor</div>
              <div class="tprice" :class="colCls(nVsFloor)">{{ pct(nVsFloor) }}</div>
              <div class="tret">{{ nVsFloor >= 0 ? 'Stock below DCF floor' : 'Stock above DCF floor' }}</div>
            </div>
            <div class="tcard">
              <div class="tlabel">Yr-5 EPS</div>
              <div class="tprice">{{ dlr(nDcfBreakdown.yr5EPS) }}</div>
              <div class="tret">from ${{ nBaseEPS.toFixed(2) }} base</div>
            </div>
            <div class="tcard">
              <div class="tlabel">Yr-10 EPS</div>
              <div class="tprice">{{ dlr(nDcfBreakdown.yr10EPS) }}</div>
              <div class="tret">final staged year</div>
            </div>
          </div>
          <div class="chart-wrap"><canvas ref="nDcfCanvas" /></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-line" style="background:#378ADD" />Consensus EPS (seed years)</span>
            <span class="legend-item"><span class="legend-line" style="background:#1D9E75" />Derived EPS (staged growth)</span>
            <span class="legend-item"><span class="legend-dash" style="border-color:#f59e0b" />PV at d% (filled below)</span>
          </div>
          <p class="note">The amber fill shows each year&apos;s EPS discounted to present value at rate d. The gap between the EPS line and the fill widens with higher d &mdash; that compression is what sets the intrinsic floor.</p>
        </div>

        <!-- Revenue model -->
        <div class="card">
          <div class="card-title">FY2027 revenue model</div>
          <div class="targets">
            <div class="tcard"><div class="tlabel">FY2027 revenue</div><div class="tprice" :class="nRevHit1T ? 'pos' : ''">${{ nRevTotal.toFixed(0) }}B</div><div class="tret">{{ nRevHit1T ? 'Meets $1T' : `$${(1000 - nRevTotal).toFixed(0)}B short` }}</div></div>
            <div class="tcard"><div class="tlabel">FY2027 EPS (est.)</div><div class="tprice">{{ dlr(nRevEPSTotal) }}</div></div>
            <div class="tcard"><div class="tlabel">Implied P/E today</div><div class="tprice">{{ (nvdaPrice / nRevEPSTotal).toFixed(1) }}&times;</div></div>
            <div class="tcard"><div class="tlabel">QoQ avg growth</div><div class="tprice">{{ nRevQoQ.toFixed(1) }}%</div></div>
          </div>
          <div class="chart-wrap"><canvas ref="nRevCanvas" /></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-line" style="background:#378ADD" />Revenue ($B)</span>
            <span class="legend-item"><span class="legend-line" style="background:#BA7517" />Quarterly EPS (right axis)</span>
          </div>
          <p class="note">{{ nEarningsNote.gm }}% gross margin &middot; opex {{ nEarningsNote.opex }}% of gross profit &middot; {{ nEarningsNote.tax }}% tax &middot; {{ nEarningsNote.shares }}B diluted shares (non-GAAP, nine months to Oct 25, 2026). Q1&ndash;Q3 are reported; Q4 is the midpoint of guidance.</p>
        </div>

        <!-- ── EPS drives price card ───────────────────────────── -->
        <div class="card">
          <div class="card-title">EPS / normalized EPS drives price &mdash; historical evidence (FY2017&ndash;FY2026)</div>
          <div class="insight">Over the {{ nGainLink.years }} years shown, EPS and the share price compounded at about the same rate ({{ nGainLink.epsCagr }}% and {{ nGainLink.priceCagr }}% a year). Year to year the link is much looser: the correlation of annual changes is {{ nGainLink.correlation }}, and in FY2023 and FY2026 the two moved in opposite directions. Figures are computed from the table charted below.</div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-1">
            <div class="tcard hero">
              <div class="tlabel">EPS / Price correlation</div>
              <div class="tprice">{{ nGainLink.correlation }}</div>
              <div class="tret">annual changes, FY2017–present</div>
            </div>
            <div class="tcard hero">
              <div class="tlabel">Price beta to EPS</div>
              <div class="tprice">{{ nGainLink.slope }}&times;</div>
              <div class="tret">price points per 1 point of EPS growth</div>
            </div>
            <div class="tcard">
              <div class="tlabel">EPS CAGR ({{ nGainLink.years }}yr)</div>
              <div class="tprice">~{{ nGainLink.epsCagr }}%</div>
            </div>
            <div class="tcard">
              <div class="tlabel">Price CAGR ({{ nGainLink.years }}yr)</div>
              <div class="tprice">~{{ nGainLink.priceCagr }}%</div>
            </div>
          </div>

          <div class="chart-wrap" style="height:220px"><canvas ref="nEpsGainCanvas" /></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-line" style="background:#378ADD" />EPS gain %</span>
            <span class="legend-item"><span class="legend-line" style="background:#1D9E75" />Capital gain %</span>
            <span class="legend-item"><span class="legend-line" style="background:#7dd3fc" />Projected EPS gain %</span>
            <span class="legend-item"><span class="legend-line" style="background:#86efac" />Projected capital gain %</span>
          </div>
          <p class="note">FY2019 shows the negative-correlation test: EPS fell &minus;48%, stock fell &minus;31%. Even in drawdowns, price tracks EPS direction.</p>
          <p class="note">FY2023 exception: GAAP EPS fell again (down-cycle continued), yet the stock surged +239% as the market priced the AI inflection ahead of earnings &mdash; price led EPS by ~12 months. FY2026 is a partial year (YTD through December 15).</p>
          <p class="note">Projected years use Yahoo normalized consensus EPS seeds as slider defaults, with capital gain based on midpoint target prices from the current P/E range.</p>
        </div>

        <!-- NVDA Glossary -->
        <button class="glossary-toggle" @click="nvdaGlossaryOpen = !nvdaGlossaryOpen">
          <span>Key terms &mdash; NVDA analyzer</span>
          <span class="toggle-arrow" :class="{ open: nvdaGlossaryOpen }">&blacktriangledown;</span>
        </button>
        <div class="glossary-body" :class="{ open: nvdaGlossaryOpen }">
          <div class="gterm"><span class="gterm-name">EPS</span><span class="gterm-def">Earnings per share &mdash; the company's net profit divided by total shares.</span></div>
          <div class="gterm"><span class="gterm-name">Forward EPS</span><span class="gterm-def">An analyst's estimate of EPS over the next 12 months &mdash; projected, not yet reported.</span></div>
          <div class="gterm"><span class="gterm-name">TTM P/E</span><span class="gterm-def">Price divided by trailing-twelve-month EPS &mdash; the live multiple plotted as the &ldquo;Current&rdquo; point on the historical chart.</span></div>
          <div class="gterm"><span class="gterm-name">P/E multiple</span><span class="gterm-def">Price-to-earnings &mdash; how much investors pay per $1 of earnings. The target sliders default to the active scenario's multiple band.</span></div>
          <div class="gterm"><span class="gterm-name">Staged DCF</span><span class="gterm-def">A discounted cash flow model that starts from consensus seed years, applies editable staged growth rates after them, discounts at the CAPM-derived rate, and adds an Rx-derived terminal value.</span></div>
          <div class="gterm"><span class="gterm-name">CAPM</span><span class="gterm-def">Capital Asset Pricing Model &mdash; sets the discount rate from market inputs: d = risk-free rate + beta &times; equity risk premium (currently {{ nD }}%). Edit rf, erp, and beta in the model inputs.</span></div>
          <div class="gterm"><span class="gterm-name">Scenario preset</span><span class="gterm-def">A complete model configuration &mdash; seed years, growth stages, terminal assumptions, and multiple band. Bear, Base, and Bull; the conviction banner grades the live multiple against the active scenario's band.</span></div>
          <div class="gterm"><span class="gterm-name">Intrinsic floor</span><span class="gterm-def">The minimum a stock should be worth based on DCF. A margin-of-safety check, not a price target.</span></div>
          <div class="gterm"><span class="gterm-name">Terminal value</span><span class="gterm-def">The business's value beyond the 10 projection years, in two parts. First a fade period from the Rx formula: Rx = (1 + terminal growth) &divide; (1 + d); multiple = Rx &times; (Rx<sup>years</sup> &minus; 1) &divide; (Rx &minus; 1). Then a perpetuity: the last fade-year EPS &times; (1 + perpetual growth) &divide; (d &minus; perpetual growth), discounted to today. Not a fixed exit multiple.</span></div>
          <div class="gterm"><span class="gterm-name">Discount rate</span><span class="gterm-def">CAPM: rf + beta &times; equity risk premium. Beta is Blume-adjusted (0.67 &times; raw {{ nCapmNote.raw }} + 0.33 = {{ nCapmNote.beta }}), the standard correction for raw betas drifting toward 1.</span></div>
        </div>
      </div>

      <!-- ═══════════ BX TAB ═══════════ -->
      <div v-show="activeTab === 'bx'" class="space-y-5">

        <div v-if="staleness.BX" class="staleness-note">
          <template v-if="staleness.BX.results">Reported results are through {{ staleness.BX.formatted }}, {{ staleness.BX.days }} days ago.</template><template v-else>Financial inputs last updated {{ staleness.BX.formatted }}, {{ staleness.BX.days }} days ago.</template> A quarter may have reported since — verify before relying on the current multiple.
        </div>

        <div class="grid grid-cols-2 xl:grid-cols-4 gap-3">
          <div class="metric-card">
            <p class="mc-label">Current price</p>
            <p class="mc-value" v-if="bPriceReady">{{ dlr(bxPrice) }}</p>
            <p class="mc-value price-unavailable" v-else-if="bPriceState === 'error'">unavailable</p>
            <p class="mc-value" v-else><span class="skeleton-line" /></p>
            <p class="mc-sub" v-if="bPriceReady" :class="colCls(bxChg)">{{ absDlr(bxChg) }} ({{ pct(bxChgPct, 2) }})</p>
            <p class="mc-sub" v-else>{{ bPriceState === 'error' ? 'live quote failed' : 'fetching live price…' }}</p>
          </div>
          <div class="metric-card">
            <p class="mc-label">1yr target range</p>
            <p class="mc-value">{{ b1Range }}</p>
            <p class="mc-sub" v-if="bPriceReady">{{ b1RangeSub }}</p>
            <p class="mc-sub" v-else-if="bPriceState === 'error'">price unavailable</p>
            <p class="mc-sub" v-else><span class="skeleton-line skeleton-sm" /></p>
          </div>
          <div class="metric-card">
            <p class="mc-label">2yr target range</p>
            <p class="mc-value">{{ b2Range }}</p>
            <p class="mc-sub" v-if="bPriceReady">{{ b2RangeSub }}</p>
            <p class="mc-sub" v-else-if="bPriceState === 'error'">price unavailable</p>
            <p class="mc-sub" v-else><span class="skeleton-line skeleton-sm" /></p>
          </div>
          <div class="metric-card">
            <p class="mc-label">Staged DCF floor</p>
            <p class="mc-value">{{ dlr(bFloor) }}</p>
            <p class="mc-sub" v-if="bPriceReady" :class="colCls(bVsFloor)">{{ bVsFloor >= 0 ? 'Price BELOW floor' : 'Price above floor' }}</p>
            <p class="mc-sub" v-else-if="bPriceState === 'error'">price unavailable</p>
            <p class="mc-sub" v-else><span class="skeleton-line skeleton-sm" /></p>
          </div>
        </div>

        <!-- ── Conviction signal ──────────────────────────────────── -->
        <div v-if="bConviction" class="conviction-card" :class="`conviction-${bConviction.color}`">
          <div class="conviction-signal">{{ bConviction.signal }}</div>
          <div class="conviction-body">
            <div class="conviction-reason">{{ bConviction.reason }}</div>
            <div class="conviction-context">{{ bConviction.context }}</div>
          </div>
        </div>

        <!-- ── Historical P/DE card ────────────────────────────── -->
        <div class="card">
          <div class="card-title">Historical Non-GAAP TTM P/DE &mdash; {{ bxQuarterCount }} quarters + live</div>
          <div class="insight">Full BX P/DE history from Q4 2014, plus a live current point using Finnhub price / latest reported {{ BX_LATEST_DE_SOURCE.label }} DE per share. Amber segments = below 20&times;. Blue band = 22&ndash;29&times; fair range.</div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-1">
            <div class="tcard">
              <div class="tlabel">All-time avg P/DE</div>
              <div class="tprice">{{ bxHistAvg.toFixed(1) }}&times;</div>
              <div class="tret">across {{ bxQuarterCount }} quarters</div>
            </div>
            <div class="tcard">
              <div class="tlabel">Live P/DE</div>
              <div class="tprice" v-if="bPriceReady" :class="bxCurrentPde < 20 ? 'amber' : ''">{{ bxCurrentPde.toFixed(2) }}&times;</div>
              <div class="tprice price-unavailable" v-else-if="bPriceState === 'error'">unavailable</div>
              <div class="tprice" v-else><span class="skeleton-line" /></div>
              <div class="tret">{{ BX_LATEST_DE_SOURCE.label }} DE/share {{ dlr(BX_LATEST_DE_SOURCE.dePerShare) }}</div>
            </div>
            <div class="tcard hero">
              <div class="tlabel">Fair range</div>
              <div class="tprice">22&ndash;29&times;</div>
              <div class="tret">sourced from historical analysis</div>
            </div>
            <div class="tcard hero">
              <div class="tlabel">Buy-zone touches</div>
              <div class="tprice">{{ bxHistBelowBuyZone }}&thinsp;/&thinsp;{{ bxQuarterCount }}</div>
              <div class="tret">{{ bPriceReady && bxCurrentBelowBuyZone ? 'live point also below 20×' : 'historical quarters below 20×' }}</div>
            </div>
          </div>

          <div class="bx-hist-note">
            P/DE has touched below 20&times; in {{ bxHistBelowBuyZone }} of {{ bxQuarterCount }} completed quarters &mdash; historically a strong re-entry signal. Live reading: <strong v-if="bPriceReady">{{ bxCurrentPde.toFixed(2) }}&times;</strong><span v-else>{{ bPriceState === 'error' ? 'unavailable' : 'pending…' }}</span>.
          </div>

          <div class="chart-wrap" style="height:340px"><canvas ref="bHistPdeCanvas" /></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-line" style="background:#378ADD" />P/DE (above 20&times;)</span>
            <span class="legend-item"><span class="legend-line" style="background:#f59e0b" />P/DE (below 20&times; — buy zone)</span>
            <span class="legend-item"><span class="legend-line" style="background:#378ADD" />Current = live price / DE</span>
            <span class="legend-item"><span class="legend-dash" style="border-color:#f59e0b" />20&times; threshold</span>
            <span class="legend-item"><span class="legend-fill" />22&ndash;29&times; fair range</span>
            <span class="legend-item"><span class="legend-dash" style="border-color:#888780" />All-time avg ({{ bxHistAvg.toFixed(1) }}&times;)</span>
          </div>
          <p class="note">Latest DE checked against the {{ BX_LATEST_DE_SOURCE.source }}: DE was {{ dlr(BX_LATEST_DE_SOURCE.quarter.dePerShare) }}/share in {{ BX_LATEST_DE_SOURCE.quarter.label }} and {{ dlr(BX_LATEST_DE_SOURCE.dePerShare) }}/share over the LTM. Q4 2025 uses FY2025 DE/share of $5.57 and year-end price. 22&times;&ndash;29&times; range sourced from 10-year DE growth analysis.</p>
        </div>

        <!-- P/DE Projection -->
        <div class="card">
          <div class="card-title">P/DE valuation &mdash; price targets &amp; 10-year projection</div>
          <div class="insight">P/DE works like P/E but uses Distributable Earnings (DE) &mdash; a truer measure of BX cash generation than GAAP earnings. Total return = price appreciation + yield from distributions.</div>

          <div class="section-label">1-year targets</div>
          <div class="targets">
            <div class="tcard hero"><div class="tlabel">High target</div><div class="tprice" :class="bPriceReady ? colCls(bP1h - bxPrice) : ''">{{ dlr(bP1h) }}</div><template v-if="bPriceReady"><div class="tret">{{ pct((bP1h - bxPrice) / bxPrice) }} from today</div><div class="tyield">+ {{ pct(bYld1) }} yield = {{ pct((bP1h - bxPrice) / bxPrice + bYld1) }} total return</div></template><div class="tret" v-else-if="bPriceState === 'error'">price unavailable</div><div class="tret" v-else><span class="skeleton-line skeleton-sm" /></div></div>
            <div class="tcard hero"><div class="tlabel">Low target</div><div class="tprice" :class="bPriceReady ? colCls(bP1l - bxPrice) : ''">{{ dlr(bP1l) }}</div><template v-if="bPriceReady"><div class="tret">{{ pct((bP1l - bxPrice) / bxPrice) }} from today</div><div class="tyield">+ {{ pct(bYld1) }} yield = {{ pct((bP1l - bxPrice) / bxPrice + bYld1) }} total return</div></template><div class="tret" v-else-if="bPriceState === 'error'">price unavailable</div><div class="tret" v-else><span class="skeleton-line skeleton-sm" /></div></div>
          </div>
          <div class="section-label">2-year targets</div>
          <div class="targets">
            <div class="tcard"><div class="tlabel">High target</div><div class="tprice" :class="bPriceReady ? colCls(bP2h - bxPrice) : ''">{{ dlr(bP2h) }}</div><template v-if="bPriceReady"><div class="tret">{{ pct((bP2h - bxPrice) / bxPrice) }} from today</div><div class="tyield">+ {{ pct(bYld2) }} yield = {{ pct((bP2h - bxPrice) / bxPrice + bYld2) }} total return</div></template><div class="tret" v-else-if="bPriceState === 'error'">price unavailable</div><div class="tret" v-else><span class="skeleton-line skeleton-sm" /></div></div>
            <div class="tcard"><div class="tlabel">Low target</div><div class="tprice" :class="bPriceReady ? colCls(bP2l - bxPrice) : ''">{{ dlr(bP2l) }}</div><template v-if="bPriceReady"><div class="tret">{{ pct((bP2l - bxPrice) / bxPrice) }} from today</div><div class="tyield">+ {{ pct(bYld2) }} yield = {{ pct((bP2l - bxPrice) / bxPrice + bYld2) }} total return</div></template><div class="tret" v-else-if="bPriceState === 'error'">price unavailable</div><div class="tret" v-else><span class="skeleton-line skeleton-sm" /></div></div>
          </div>

          <div class="chart-toolbar">
            <button class="zoom-btn" :class="{ active: bProjZoomed }" @click="bProjZoomed = !bProjZoomed">{{ bProjZoomed ? '\u21a9 Full 10yr' : '\uD83D\uDD0D Zoom 1\u20132yr' }}</button>
          </div>
          <div class="chart-wrap"><canvas ref="bProjCanvas" /></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-line" style="background:#888780" />Today</span>
            <span class="legend-item"><span class="legend-line" style="background:#378ADD" />High (solid = targets)</span>
            <span v-if="!bProjZoomed" class="legend-item"><span class="legend-dash" style="border-color:#378ADD" />High (extrapolated)</span>
            <span class="legend-item"><span class="legend-line" style="background:#1D9E75" />Low (solid = targets)</span>
            <span v-if="!bProjZoomed" class="legend-item"><span class="legend-dash" style="border-color:#1D9E75" />Low (extrapolated)</span>
          </div>
          <p class="note">Dotted lines extrapolate using growth rate g and the same P/DE range &mdash; not a forecast.</p>
        </div>

        <!-- BX DCF -->
        <div class="card">
          <div class="card-title">Staged DCF (DpS-based) &mdash; intrinsic floor</div>
          <div class="insight">This uses Distributions per Share (not DE): two years of DpS at the payout ratio applied to consensus DE, {{ TICKER_CONFIG.BX.growthStages.map(s => `${s.years} years at ${+(s.rate * 100).toFixed(1)}%`).join(', then ') }}, then a {{ TICKER_CONFIG.BX.terminal.years }}-year fade at {{ +(TICKER_CONFIG.BX.terminal.growth * 100).toFixed(1) }}% (Rx formula) followed by growth of {{ +(TICKER_CONFIG.BX.terminal.perpetualGrowth * 100).toFixed(1) }}% a year in perpetuity &mdash; all discounted back at {{ bD }}%.</div>
          <div class="insight">Current breakdown: {{ dlr(bDcfFull.intrinsic - bDcfFull.pvTerminal) }} from discounted year 1&ndash;10 DpS + {{ dlr(bDcfFull.pvFade) }} from the fade years + {{ dlr(bDcfFull.pvPerpetual) }} from the perpetuity = {{ dlr(bFloor) }}. Value beyond year 10 is {{ (bTerminalPercent * 100).toFixed(0) }}% of the floor.</div>
          <div v-if="bTerminalDiverges" class="insight" style="background: #fef3c7; border-left: 4px solid #f59e0b; color: #92400e;">
            <strong>⚠️ Divergent terminal:</strong> Fade growth ({{ +(TICKER_CONFIG.BX.terminal.growth * 100).toFixed(1) }}%) is at or above the discount rate ({{ bD }}%), so each added fade year adds value. The fade length is a material assumption; lower beta or rf to see this.
          </div>

          <!-- CAPM inputs -->
          <div class="mi-block mb-3">
            <div class="mi-title">CAPM discount rate</div>
            <div class="mi-row"><label>Risk-free rf</label><input type="number" step="0.01" min="0" max="10" v-model.number="bCapmRf" class="mi-input" /><span>%</span></div>
            <div class="mi-row"><label>Equity risk premium</label><input type="number" step="0.1" min="0" max="12" v-model.number="bCapmErp" class="mi-input" /><span>%</span></div>
            <div class="mi-row"><label>Beta</label><input type="number" step="0.01" min="0" max="4" v-model.number="bCapmBeta" class="mi-input" /><span>&nbsp;</span></div>
            <div class="mi-note">d = rf + beta &times; erp = <strong>{{ bD }}%</strong> — recomputes the floor live.</div>
          </div>

          <div class="targets">
            <div class="tcard"><div class="tlabel">Intrinsic floor</div><div class="tprice">{{ dlr(bFloor) }}</div><div class="tret">DpS discounted to today</div></div>
            <div class="tcard"><div class="tlabel">Price vs floor</div><div class="tprice" :class="colCls(bVsFloor)">{{ pct(bVsFloor) }}</div><div class="tret">{{ bVsFloor >= 0 ? 'Appears undervalued vs floor' : 'Trades above DCF floor' }}</div></div>
          </div>
        </div>

        <!-- BX DE growth -->
        <div class="card">
          <div class="card-title">DE growth projection &mdash; 3-year outlook</div>
          <div class="targets">
            <div class="tcard"><div class="tlabel">Yr 3 DE/share</div><div class="tprice">{{ dlr(bDeYears[3]) }}</div><div class="tret">{{ pct(Math.pow(1 + bG / 100, 3) - 1) }} cumulative growth</div></div>
            <div class="tcard"><div class="tlabel">Yr 3 distribution</div><div class="tprice">{{ dlr(bDistYears[3]) }}</div><div class="tret" v-if="bPriceReady">{{ bYr3Yield.toFixed(1) }}% yield on today's price</div><div class="tret" v-else-if="bPriceState === 'error'">price unavailable</div><div class="tret" v-else><span class="skeleton-line skeleton-sm" /></div></div>
            <div class="tcard"><div class="tlabel">Yr 1 yield</div><div class="tprice" v-if="bPriceReady">{{ (bYld1 * 100).toFixed(2) }}%</div><div class="tprice" v-else-if="bPriceState === 'error'">—</div><div class="tprice" v-else><span class="skeleton-line" /></div><div class="tret">{{ dlr(bPay / 100 * bDe1) }}/share</div></div>
            <div class="tcard"><div class="tlabel">DCF intrinsic floor</div><div class="tprice">{{ dlr(bFloor) }}</div></div>
          </div>
          <div class="chart-wrap"><canvas ref="bDeCanvas" /></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-line" style="background:#378ADD" />DE per share</span>
            <span class="legend-item"><span class="legend-line" style="background:#1D9E75" />Distribution per share (right axis)</span>
          </div>
        </div>

        <!-- BX DE drives price -->
        <div class="card">
          <div class="card-title">DE drives price &mdash; historical evidence (2021&ndash;2025)</div>
          <div class="insight">BX is better analyzed with non-GAAP Distributable Earnings than GAAP EPS. This chart mirrors the NVDA/GOOGL EPS chart, but swaps EPS for DE/share and keeps capital gain separate from distributions.</div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-1">
            <div class="tcard hero">
              <div class="tlabel">Latest LTM DE/share</div>
              <div class="tprice">{{ dlr(BX_LATEST_DE_SOURCE.dePerShare) }}</div>
              <div class="tret">{{ BX_LATEST_DE_SOURCE.label }}</div>
            </div>
            <div class="tcard hero">
              <div class="tlabel">2026E DE/share</div>
              <div class="tprice">{{ dlr(bDe1) }}</div>
              <div class="tret">{{ pct(bDe1 / BX_LATEST_DE_SOURCE.dePerShare - 1) }} vs LTM</div>
            </div>
            <div class="tcard">
              <div class="tlabel">2027E DE/share</div>
              <div class="tprice">{{ dlr(bDe2) }}</div>
              <div class="tret">{{ pct(bDe2 / bDe1 - 1) }} vs 2026E</div>
            </div>
            <div class="tcard">
              <div class="tlabel">Projected yield</div>
              <div class="tprice" v-if="bPriceReady">{{ (bYld1 * 100).toFixed(1) }}%</div>
              <div class="tprice" v-else-if="bPriceState === 'error'">—</div>
              <div class="tprice" v-else><span class="skeleton-line" /></div>
              <div class="tret">based on payout slider</div>
            </div>
          </div>

          <div class="chart-wrap" style="height:240px"><canvas ref="bDeGainCanvas" /></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-line" style="background:#378ADD" />DE/share gain %</span>
            <span class="legend-item"><span class="legend-line" style="background:#1D9E75" />Capital gain %</span>
            <span class="legend-item"><span class="legend-line" style="background:#7dd3fc" />Projected DE/share gain %</span>
            <span class="legend-item"><span class="legend-line" style="background:#86efac" />Projected capital gain %</span>
          </div>
          <p class="note">Historical DE/share uses Blackstone non-GAAP DE per common share. Capital gain excludes dividends, which are a major part of BX total return.</p>
          <p class="note">Projected years use explicit DE/share seeds in the sliders, not Yahoo normalized EPS. Tooltip shows DE/share, implied price, and distribution yield.</p>
        </div>

        <!-- BX Glossary -->
        <button class="glossary-toggle" @click="bxGlossaryOpen = !bxGlossaryOpen">
          <span>Key terms &mdash; BX analyzer</span>
          <span class="toggle-arrow" :class="{ open: bxGlossaryOpen }">&blacktriangledown;</span>
        </button>
        <div class="glossary-body" :class="{ open: bxGlossaryOpen }">
          <div class="gterm"><span class="gterm-name">DE (distributable earnings)</span><span class="gterm-def">The cash BX actually generates and can pay out. All Wall Street analysts use DE when valuing Blackstone.</span></div>
          <div class="gterm"><span class="gterm-name">DpS (distributions per share)</span><span class="gterm-def">The cash Blackstone actually pays out to shareholders, per share. Equal to DE &times; payout ratio &mdash; DE is what it earns; DpS is what it pays. The staged DCF discounts DpS, not DE.</span></div>
          <div class="gterm"><span class="gterm-name">P/DE multiple</span><span class="gterm-def">Price-to-distributable-earnings &mdash; BX's equivalent of a P/E ratio.</span></div>
          <div class="gterm"><span class="gterm-name">CAPM</span><span class="gterm-def">Capital Asset Pricing Model &mdash; sets the discount rate from market inputs: d = risk-free rate + beta &times; equity risk premium (currently {{ bD }}%). Beta is Blume-adjusted (0.67 &times; raw {{ bCapmNote.raw }} + 0.33 = {{ bCapmNote.beta }}). Edit rf, erp, and beta in the DCF card.</span></div>
          <div class="gterm"><span class="gterm-name">Payout ratio</span><span class="gterm-def">The percentage of DE paid out to shareholders as cash distributions. BX historically pays ~85%.</span></div>
          <div class="gterm"><span class="gterm-name">Distribution</span><span class="gterm-def">Cash paid regularly to shareholders. Equal to DE &times; payout ratio. The yield component of total return.</span></div>
          <div class="gterm"><span class="gterm-name">Total return</span><span class="gterm-def">Price appreciation plus yield (distributions received). For BX, yield is a meaningful part of the investment case.</span></div>
          <div class="gterm"><span class="gterm-name">Buy zone (&lt;20&times;)</span><span class="gterm-def">Historically, P/DE below 20&times; has been a reliable re-entry signal. It has occurred in {{ bxHistBelowBuyZone }} of {{ bxQuarterCount }} completed quarters.</span></div>
          <div class="gterm"><span class="gterm-name">DCF intrinsic floor</span><span class="gterm-def">The minimum BX should be worth based on future distributions per share (DpS) discounted to today's dollars: 10 projected years, a fade period, then a perpetuity.</span></div>
        </div>
      </div>

      <!-- ═══════════ GOOGL TAB ═══════════ -->
      <div v-show="activeTab === 'googl'" class="space-y-5">

        <div v-if="staleness.GOOGL" class="staleness-note">
          <template v-if="staleness.GOOGL.results">Reported results are through {{ staleness.GOOGL.formatted }}, {{ staleness.GOOGL.days }} days ago.</template><template v-else>Financial inputs last updated {{ staleness.GOOGL.formatted }}, {{ staleness.GOOGL.days }} days ago.</template> A quarter may have reported since — verify before relying on the current multiple.
        </div>

        <div class="grid grid-cols-2 xl:grid-cols-4 gap-3">
          <div class="metric-card">
            <p class="mc-label">Current price</p>
            <p class="mc-value" v-if="gPriceReady">{{ dlr(googlPrice) }}</p>
            <p class="mc-value price-unavailable" v-else-if="gPriceState === 'error'">unavailable</p>
            <p class="mc-value" v-else><span class="skeleton-line" /></p>
            <p class="mc-sub" v-if="gPriceReady" :class="colCls(googlChg)">{{ absDlr(googlChg) }} ({{ pct(googlChgPct, 2) }})</p>
            <p class="mc-sub" v-else>{{ gPriceState === 'error' ? 'live quote failed' : 'fetching live price…' }}</p>
          </div>
          <div class="metric-card">
            <p class="mc-label">1yr target range</p>
            <p class="mc-value">{{ g1Range }}</p>
            <p class="mc-sub" v-if="gPriceReady">{{ g1RangeSub }}</p>
            <p class="mc-sub" v-else-if="gPriceState === 'error'">price unavailable</p>
            <p class="mc-sub" v-else><span class="skeleton-line skeleton-sm" /></p>
          </div>
          <div class="metric-card">
            <p class="mc-label">2yr target range</p>
            <p class="mc-value">{{ g2Range }}</p>
            <p class="mc-sub" v-if="gPriceReady">{{ g2RangeSub }}</p>
            <p class="mc-sub" v-else-if="gPriceState === 'error'">price unavailable</p>
            <p class="mc-sub" v-else><span class="skeleton-line skeleton-sm" /></p>
          </div>
          <div class="metric-card metric-card-help">
            <div class="mc-head">
              <p class="mc-label">Staged DCF floor</p>
              <button type="button" class="help-dot" aria-label="Explain staged DCF floor">?</button>
              <div class="metric-help" role="tooltip">
                Present value estimate: {{ dlr(gDcfBreakdown.pvEarnings) }} discounted EPS for years 1&ndash;10 + {{ dlr(gDcfBreakdown.pvTerminal) }} discounted value beyond year 10, at {{ gD }}%.
              </div>
            </div>
            <p class="mc-value">{{ dlr(gFloor) }}</p>
            <p class="mc-sub" v-if="gPriceReady" :class="colCls(gVsFloor)">{{ gVsFloor >= 0 ? 'Price BELOW floor' : 'Price above floor' }}</p>
            <p class="mc-sub" v-else-if="gPriceState === 'error'">price unavailable</p>
            <p class="mc-sub" v-else><span class="skeleton-line skeleton-sm" /></p>
          </div>
        </div>

        <!-- ── Conviction signal ──────────────────────────────────── -->
        <div v-if="gConviction" class="conviction-card" :class="`conviction-${gConviction.color}`">
          <div class="conviction-signal">{{ gConviction.signal }}</div>
          <div class="conviction-body">
            <div class="conviction-reason">{{ gConviction.reason }}</div>
            <div class="conviction-context">{{ gConviction.context }}</div>
          </div>
        </div>

        <!-- ── Historical P/E card ─────────────────────────────── -->
        <div class="card">
          <div class="card-title">Historical TTM P/E &mdash; context for your multiples</div>
          <div class="insight">Historical range: avg P/E plus or minus one sample standard deviation. {{ gHistCaption }} Descriptive context only — where the multiple has been, not where it belongs; GOOGL has no scenario bands yet, so conviction grades against this range. Canonical series — never overwritten by API data; the Current point is live price &divide; TTM EPS.</div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-1">
            <div class="tcard">
              <div class="tlabel">Avg TTM P/E</div>
              <div class="tprice">{{ gHistStats.avg.toFixed(1) }}&times;</div>
            </div>
            <div class="tcard">
              <div class="tlabel">Typical spread</div>
              <div class="tprice">{{ gHistStats.sigma.toFixed(1) }}</div>
              <div class="tret">1 standard deviation</div>
            </div>
            <div class="tcard hero">
              <div class="tlabel">Low end of normal range</div>
              <div class="tprice">{{ gHistStats.low.toFixed(1) }}&times;</div>
              <div class="tret">current slider: {{ gPeMin.toFixed(1) }}&times;</div>
            </div>
            <div class="tcard hero">
              <div class="tlabel">High end of normal range</div>
              <div class="tprice">{{ gHistStats.high.toFixed(1) }}&times;</div>
              <div class="tret">current slider: {{ gPeMax.toFixed(1) }}&times;</div>
            </div>
          </div>

          <div class="chart-wrap" style="height:300px"><canvas ref="gHistPeCanvas" /></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-line" style="background:#378ADD" />TTM P/E</span>
            <span class="legend-item"><span class="legend-dash" style="border-color:#888780" />Avg ({{ gHistStats.avg.toFixed(1) }}&times;)</span>
            <span class="legend-item"><span class="legend-fill" />Normal range</span>
          </div>
          <p class="note">GOOGL fiscal year = calendar year. P/E has been more stable than NVDA &mdash; 20&ndash;35&times; for most of the post-2017 period, briefly dipping below 20&times; in 2022.</p>
        </div>

        <!-- ── P/E Projection card ─────────────────────────────── -->
        <div class="card">
          <div class="card-title">P/E valuation &mdash; price targets &amp; 10-year projection</div>
          <div class="insight">Price target = Forward EPS &times; P/E multiple. Sliders default to the normal historical P/E range. Solid lines = 1yr/2yr targets; dotted = extrapolation.</div>

          <div class="section-label">1-year targets</div>
          <div class="targets">
            <div class="tcard hero"><div class="tlabel">High target</div><div class="tprice" :class="gPriceReady ? colCls(gP1h - googlPrice) : ''">{{ dlr(gP1h) }}</div><div class="tret" v-if="gPriceReady">{{ pct((gP1h - googlPrice) / googlPrice) }} from today</div><div class="tret" v-else-if="gPriceState === 'error'">price unavailable</div><div class="tret" v-else><span class="skeleton-line skeleton-sm" /></div></div>
            <div class="tcard hero"><div class="tlabel">Low target</div><div class="tprice" :class="gPriceReady ? colCls(gP1l - googlPrice) : ''">{{ dlr(gP1l) }}</div><div class="tret" v-if="gPriceReady">{{ pct((gP1l - googlPrice) / googlPrice) }} from today</div><div class="tret" v-else-if="gPriceState === 'error'">price unavailable</div><div class="tret" v-else><span class="skeleton-line skeleton-sm" /></div></div>
          </div>
          <div class="section-label">2-year targets</div>
          <div class="targets">
            <div class="tcard"><div class="tlabel">High target</div><div class="tprice" :class="gPriceReady ? colCls(gP2h - googlPrice) : ''">{{ dlr(gP2h) }}</div><div class="tret" v-if="gPriceReady">{{ pct((gP2h - googlPrice) / googlPrice) }} from today</div><div class="tret" v-else-if="gPriceState === 'error'">price unavailable</div><div class="tret" v-else><span class="skeleton-line skeleton-sm" /></div></div>
            <div class="tcard"><div class="tlabel">Low target</div><div class="tprice" :class="gPriceReady ? colCls(gP2l - googlPrice) : ''">{{ dlr(gP2l) }}</div><div class="tret" v-if="gPriceReady">{{ pct((gP2l - googlPrice) / googlPrice) }} from today</div><div class="tret" v-else-if="gPriceState === 'error'">price unavailable</div><div class="tret" v-else><span class="skeleton-line skeleton-sm" /></div></div>
          </div>

          <div class="chart-toolbar">
            <button class="zoom-btn" :class="{ active: gProjZoomed }" @click="gProjZoomed = !gProjZoomed">{{ gProjZoomed ? '\u21a9 Full 10yr' : '\uD83D\uDD0D Zoom 1\u20132yr' }}</button>
          </div>
          <div class="chart-wrap"><canvas ref="gProjCanvas" /></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-line" style="background:#888780" />Today</span>
            <span class="legend-item"><span class="legend-line" style="background:#378ADD" />High (solid = targets)</span>
            <span v-if="!gProjZoomed" class="legend-item"><span class="legend-dash" style="border-color:#378ADD" />High (extrapolated)</span>
            <span class="legend-item"><span class="legend-line" style="background:#1D9E75" />Low (solid = targets)</span>
            <span v-if="!gProjZoomed" class="legend-item"><span class="legend-dash" style="border-color:#1D9E75" />Low (extrapolated)</span>
          </div>
          <p class="note">Dotted lines extrapolate using projection growth g and the same P/E range &mdash; not a forecast.</p>
        </div>

        <!-- ── Staged DCF card ─────────────────────────────── -->
        <div class="card">
          <div class="card-title">Staged DCF &mdash; intrinsic floor</div>
          <div class="insight">This is a present-value estimate, not a price target. It grows EPS in two stages (20% for 5 years, then 12% for 5 years), then values everything after year 10 as a {{ TICKER_CONFIG.GOOGL.terminal.years }}-year fade at {{ +(TICKER_CONFIG.GOOGL.terminal.growth * 100).toFixed(1) }}% (Rx formula) followed by growth of {{ +(TICKER_CONFIG.GOOGL.terminal.perpetualGrowth * 100).toFixed(1) }}% a year in perpetuity &mdash; all discounted back at {{ gD }}%.</div>
          <div class="insight">Discount rate: <strong>{{ gD }}%</strong> from CAPM &mdash; {{ (TICKER_CONFIG.GOOGL.capm.rf * 100).toFixed(2) }}% risk-free + beta {{ TICKER_CONFIG.GOOGL.capm.beta.toFixed(2) }} &times; {{ (TICKER_CONFIG.GOOGL.capm.erp * 100).toFixed(1) }}% equity risk premium. Beta is Blume-adjusted from a raw 5-year beta of {{ gCapmNote.raw }}. Growth inputs are provisional estimates and have not yet been through a full analysis.</div>
          <div v-if="gTerminalDiverges" class="insight" style="background: #fef3c7; border-left: 4px solid #f59e0b; color: #92400e;">
            <strong>⚠️ Divergent terminal:</strong> Terminal growth ({{ (TICKER_CONFIG.GOOGL.terminal.growth * 100).toFixed(1) }}%) exceeds discount rate ({{ gD }}%), so terminal value grows with each additional year. Terminal value represents ~{{ (gTerminalPercent * 100).toFixed(0) }}% of intrinsic floor.
          </div>
          <div class="insight">Current breakdown: {{ dlr(gDcfBreakdown.pvEarnings) }} from discounted year 1&ndash;10 EPS + {{ dlr(gDcfBreakdown.pvFade) }} from the fade years + {{ dlr(gDcfBreakdown.pvPerpetual) }} from the perpetuity = {{ dlr(gDcfBreakdown.floor) }}.</div>
          <div class="targets">
            <div class="tcard">
              <div class="tlabel">Intrinsic floor</div>
              <div class="tprice">{{ dlr(gFloor) }}</div>
              <div class="tret">g5 {{ gG5 }}% &rarr; h5 {{ gH5 }}% &rarr; d {{ gD }}%</div>
            </div>
            <div class="tcard">
              <div class="tlabel">Price vs floor</div>
              <div class="tprice" :class="colCls(gVsFloor)">{{ pct(gVsFloor) }}</div>
              <div class="tret">{{ gVsFloor >= 0 ? 'Stock below DCF floor' : 'Stock above DCF floor' }}</div>
            </div>
            <div class="tcard">
              <div class="tlabel">Yr-5 EPS (g5)</div>
              <div class="tprice">{{ dlr(gDcfBreakdown.yr5EPS) }}</div>
              <div class="tret">from ${{ gBaseEPS.toFixed(2) }} base</div>
            </div>
            <div class="tcard">
              <div class="tlabel">Yr-10 EPS (h5)</div>
              <div class="tprice">{{ dlr(gDcfBreakdown.yr10EPS) }}</div>
              <div class="tret">terminal &times; 10</div>
            </div>
          </div>
          <div class="chart-wrap"><canvas ref="gDcfCanvas" /></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-line" style="background:#378ADD" />Phase 1 EPS &mdash; g5 (yr 0&ndash;5)</span>
            <span class="legend-item"><span class="legend-line" style="background:#1D9E75" />Phase 2 EPS &mdash; h5 (yr 5&ndash;10)</span>
            <span class="legend-item"><span class="legend-dash" style="border-color:#f59e0b" />PV at d% (filled below)</span>
          </div>
          <p class="note">The amber fill shows each year&apos;s EPS discounted to present value at rate d. The gap between the EPS line and the fill widens with higher d &mdash; that compression is what sets the intrinsic floor.</p>
        </div>

        <!-- Revenue model -->
        <div class="card">
          <div class="card-title">FY2026 revenue model</div>
          <div class="targets">
            <div class="tcard"><div class="tlabel">FY2026 revenue</div><div class="tprice">${{ gRevTotal.toFixed(0) }}B</div><div class="tret">calendar year 2026</div></div>
            <div class="tcard"><div class="tlabel">FY2026 EPS (est.)</div><div class="tprice">{{ dlr(gRevEPSTotal) }}</div></div>
            <div class="tcard"><div class="tlabel">Implied P/E today</div><div class="tprice">{{ (googlPrice / gRevEPSTotal).toFixed(1) }}&times;</div></div>
            <div class="tcard"><div class="tlabel">QoQ avg growth</div><div class="tprice">{{ gRevQoQ.toFixed(1) }}%</div></div>
          </div>
          <div class="chart-wrap"><canvas ref="gRevCanvas" /></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-line" style="background:#378ADD" />Revenue ($B)</span>
            <span class="legend-item"><span class="legend-line" style="background:#BA7517" />Quarterly EPS (right axis)</span>
          </div>
          <p class="note">58% gross margin &middot; 44.9% opex/gross &middot; 14% tax &middot; 12.3B diluted shares. These ratios are fixed, not refit each quarter. Q1&ndash;Q3 revenue is reported; Q4 is analyst consensus. With the revenue shown, the model gives {{ dlr(gRevEPSTotal) }} for 2026 against a consensus of {{ dlr(G_FORWARD.y1) }} excluding gains and losses on equity securities.</p>
        </div>

        <!-- ── EPS drives price card ───────────────────────────── -->
        <div class="card">
          <div class="card-title">EPS / normalized EPS drives price &mdash; historical evidence (2017&ndash;2025)</div>
          <div class="insight">GOOGL's EPS and share price have moved together more closely than NVDA's: the correlation of annual changes is {{ gGainLink.correlation }} (NVDA {{ nGainLink.correlation }}), and price moved {{ gGainLink.slope }} points per point of EPS growth (NVDA {{ nGainLink.slope }}). Fiscal year = calendar year, so no lag between EPS reporting period and price return. Figures are computed from the table charted below.</div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-1">
            <div class="tcard hero">
              <div class="tlabel">2022 test</div>
              <div class="tprice neg">&minus;21% / &minus;39%</div>
              <div class="tret">EPS fell, stock overcorrected</div>
            </div>
            <div class="tcard hero">
              <div class="tlabel">2021 divergence</div>
              <div class="tprice">+91% / +65%</div>
              <div class="tret">EPS led stock &mdash; mkt pre-priced</div>
            </div>
            <div class="tcard">
              <div class="tlabel">2025 re-rate</div>
              <div class="tprice pos">+65%</div>
              <div class="tret">AI momentum + EPS +34%</div>
            </div>
            <div class="tcard">
              <div class="tlabel">Fiscal year end</div>
              <div class="tprice" style="font-size:15px">December</div>
              <div class="tret">calendar year &mdash; no offset</div>
            </div>
          </div>

          <div class="chart-wrap" style="height:220px"><canvas ref="gEpsGainCanvas" /></div>
          <div class="chart-legend">
            <span class="legend-item"><span class="legend-line" style="background:#378ADD" />EPS gain %</span>
            <span class="legend-item"><span class="legend-line" style="background:#1D9E75" />Capital gain %</span>
            <span class="legend-item"><span class="legend-line" style="background:#7dd3fc" />Projected EPS gain %</span>
            <span class="legend-item"><span class="legend-line" style="background:#86efac" />Projected capital gain %</span>
          </div>
          <p class="note">2022: EPS fell &minus;21%, stock fell &minus;39% &mdash; market overcorrected, setting up the +58% rebound in 2023 on +27% EPS growth.</p>
          <p class="note">2021: EPS surged +91% but stock gained only +65% &mdash; the market had already priced in growth ahead of earnings, mirror image of NVDA&apos;s 2023.</p>
          <p class="note">Consensus, excluding gains and losses on equity securities, steps from ${{ gConsensusStep.y1 }} in 2026 to ${{ gConsensusStep.y2 }} in 2027, about +{{ gConsensusStep.growth }}%. Reported 2026 EPS will look very different because it includes those gains and losses.</p>
          <p class="note">Projected years use Yahoo normalized consensus EPS seeds as slider defaults, with capital gain based on midpoint target prices from the current P/E range.</p>
        </div>

        <!-- GOOGL Glossary -->
        <button class="glossary-toggle" @click="googlGlossaryOpen = !googlGlossaryOpen">
          <span>Key terms &mdash; GOOGL analyzer</span>
          <span class="toggle-arrow" :class="{ open: googlGlossaryOpen }">&blacktriangledown;</span>
        </button>
        <div class="glossary-body" :class="{ open: googlGlossaryOpen }">
          <div class="gterm"><span class="gterm-name">EPS</span><span class="gterm-def">Earnings per share &mdash; net profit divided by shares outstanding.</span></div>
          <div class="gterm"><span class="gterm-name">Forward EPS</span><span class="gterm-def">Analyst consensus estimate of EPS over the next 12 months.</span></div>
          <div class="gterm"><span class="gterm-name">P/E multiple</span><span class="gterm-def">Price-to-earnings &mdash; how much investors pay per $1 of earnings. GOOGL's range is more stable than NVDA's (20&ndash;35&times; for most of the post-2017 period).</span></div>
          <div class="gterm"><span class="gterm-name">Staged DCF</span><span class="gterm-def">A discounted cash flow model with two staged growth phases (20% for 5 years, then 12% for 5 years), discounted at rate d, with an Rx-derived terminal value rather than a fixed exit multiple.</span></div>
          <div class="gterm"><span class="gterm-name">Discount rate d</span><span class="gterm-def">{{ gD }}% from CAPM: rf + beta &times; equity risk premium. Beta is Blume-adjusted (0.67 &times; raw {{ gCapmNote.raw }} + 0.33 = {{ gCapmNote.beta }}), the standard correction for raw betas drifting toward 1. Read-only here.</span></div>
          <div class="gterm"><span class="gterm-name">TTM P/E</span><span class="gterm-def">Price divided by trailing-twelve-month EPS (excluding gains and losses on equity stakes) &mdash; the live &ldquo;Current&rdquo; point on the historical chart.</span></div>
          <div class="gterm"><span class="gterm-name">Fiscal year end</span><span class="gterm-def">December 31 &mdash; unlike NVDA (late January), GOOGL's fiscal year aligns with the calendar year. No offset needed between EPS period and stock return period.</span></div>
          <div class="gterm"><span class="gterm-name">Intrinsic floor</span><span class="gterm-def">The minimum GOOGL should be worth based on future EPS discounted to today's dollars. A margin-of-safety check, not a price target.</span></div>
        </div>
      </div>

      <!-- ═══════════ WATCHLIST TAB ═══════════ -->
      <div v-show="activeTab === 'watchlist'" class="space-y-4">
        <div class="lg:hidden add-row">
          <input type="text" v-model="newTicker" placeholder="Add ticker (e.g. MSFT)" @keydown.enter="addTicker" />
          <button @click="addTicker">Add</button>
        </div>
        <div class="wl-scroll">
          <table class="wl-table">
            <thead>
              <tr>
                <th style="width:19%">Ticker</th>
                <th class="num" style="width:9%">Price</th>
                <th class="num" style="width:8%">Day chg</th>
                <th class="num" style="width:7%">Day %</th>
                <th class="num" style="width:8%">Open</th>
                <th class="num" style="width:8%">High</th>
                <th class="num" style="width:8%">Low</th>
                <th class="num" style="width:8%">Mkt cap</th>
                <th class="num" style="width:8%" title="Average daily volume, last 3 months">Avg vol</th>
                <th class="num" style="width:12%" title="Where today's price sits between the 52-week low and high">52-wk range</th>
                <th style="width:5%"><span class="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody v-for="g in watchlistGroups" :key="g.key">
              <tr class="wl-group">
                <th colspan="11" scope="rowgroup">{{ g.label }} <span class="wl-group-count">{{ g.rows.length }}</span></th>
              </tr>
              <tr v-for="row in g.rows" :key="row.ticker" class="wl-row">
                <td>
                  <span class="badge">{{ row.ticker }}</span>
                  <span v-if="row.name" class="wl-name" :title="row.name">{{ row.name }}</span>
                </td>
                <td class="num" style="font-weight:500">{{ row.price > 0 ? usd(row.price) : '\u2014' }}</td>
                <td class="num" :class="row.price > 0 ? colCls(row.change) : ''">{{ row.price > 0 ? absDlr(row.change) : '\u2014' }}</td>
                <td class="num" :class="row.price > 0 ? colCls(row.changePct) : ''">{{ row.price > 0 ? pct(row.changePct, 2) : '\u2014' }}</td>
                <td class="num wl-dim">{{ row.open ? usd(row.open) : '\u2014' }}</td>
                <td class="num wl-dim">{{ row.high ? usd(row.high) : '\u2014' }}</td>
                <td class="num wl-dim">{{ row.low ? usd(row.low) : '\u2014' }}</td>
                <td class="num wl-dim">{{ row.mcap ?? '\u2014' }}</td>
                <td class="num wl-dim">{{ row.avgVol ?? '\u2014' }}</td>
                <td class="num">
                  <span v-if="row.pos52 !== null" class="wl-range" role="img"
                    :title="`52-wk low ${usd(row.lo52)} · high ${usd(row.hi52)}`"
                    :aria-label="`52-week range ${usd(row.lo52)} to ${usd(row.hi52)}; now ${Math.round(row.pos52 * 100)}% of the way up`">
                    <span class="wl-range-dot" :style="{ left: `${row.pos52 * 100}%` }" />
                  </span>
                  <span v-else class="wl-dim">&mdash;</span>
                </td>
                <td><button class="remove-btn" :aria-label="`Remove ${row.ticker}`" @click="removeTicker(row.ticker)">&times;</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="note">
          Quotes from Finnhub, refreshed every minute on this tab. Market cap, average volume and the 52-week range update daily;
          a dash means Finnhub doesn't publish that figure (ETFs have no market cap) or doesn't report it in US dollars for that listing.
          <button v-if="!watchlistIsDefault" type="button" class="wl-reset" @click="resetWatchlist">Reset to the default list</button>
        </p>
      </div>

    </main>
  </div>
</template>

<style scoped>
.sa-root {
  --c-bg: #09090b;
  --c-bg2: #18181b;
  --c-border: rgba(255,255,255,0.08);
  --c-border2: rgba(255,255,255,0.13);
  --c-text: #f4f4f5;
  --c-text2: #a1a1aa;
  --c-text3: #71717a;
  --c-pos: #4ade80;
  --c-neg: #f87171;
  --c-amber: #f59e0b;
  --c-info-text: #7dd3fc;
  --c-info-bg: rgba(56,189,248,0.08);
  --r-md: 6px;
  --r-lg: 12px;
}

/* ─── Tabs ───────────────────────────────────────────────────── */
.tabs { display: flex; gap: 2px; border-bottom: 0.5px solid var(--c-border); }
.tab { padding: 8px 18px; font-size: 14px; cursor: pointer; border: none; background: none; color: var(--c-text2); border-bottom: 2px solid transparent; margin-bottom: -0.5px; font-family: inherit; transition: color 0.15s; }
.tab.active { color: var(--c-text); border-bottom-color: var(--c-text); font-weight: 500; }
.tab:hover:not(.active) { color: var(--c-text); }

/* ─── Metric cards ───────────────────────────────────────────── */
.metric-card { background: var(--c-bg2); border-radius: var(--r-md); padding: 12px 14px; border: 0.5px solid var(--c-border); }
.metric-card-help { position: relative; }
.mc-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 5px; }
.mc-label { font-size: 11px; color: var(--c-text2); margin-bottom: 5px; text-transform: uppercase; letter-spacing: 0.04em; }
.mc-head .mc-label { margin-bottom: 0; }
.mc-value { font-size: 22px; font-weight: 500; color: var(--c-text); line-height: 1.2; }
.mc-sub { font-size: 12px; margin-top: 3px; color: var(--c-text2); }
.help-dot {
  width: 17px;
  height: 17px;
  border-radius: 999px;
  border: 0.5px solid var(--c-border2);
  background: var(--c-bg);
  color: var(--c-info-text);
  font-size: 11px;
  line-height: 1;
  cursor: help;
  font-family: inherit;
  flex-shrink: 0;
}
.metric-help {
  position: absolute;
  top: 36px;
  right: 10px;
  z-index: 20;
  width: min(280px, calc(100vw - 48px));
  padding: 10px 12px;
  border-radius: var(--r-md);
  border: 0.5px solid rgba(125,211,252,0.35);
  background: rgba(9,9,11,0.96);
  color: var(--c-info-text);
  font-size: 12px;
  line-height: 1.45;
  box-shadow: 0 14px 30px rgba(0,0,0,0.35);
  opacity: 0;
  pointer-events: none;
  transform: translateY(-4px);
  transition: opacity 0.15s ease, transform 0.15s ease;
}
.help-dot:hover + .metric-help,
.help-dot:focus-visible + .metric-help,
.metric-help:hover {
  opacity: 1;
  pointer-events: auto;
  transform: translateY(0);
}

.pos   { color: var(--c-pos)   !important; }
.neg   { color: var(--c-neg)   !important; }
.amber { color: var(--c-amber) !important; }

/* ─── Cards ──────────────────────────────────────────────────── */
.card { background: var(--c-bg); border: 0.5px solid var(--c-border); border-radius: var(--r-lg); padding: 1.25rem; }
.card-title { font-size: 11px; font-weight: 500; color: var(--c-text2); margin-bottom: 1rem; text-transform: uppercase; letter-spacing: 0.05em; }

/* ─── Target cards ───────────────────────────────────────────── */
.targets { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; margin-top: 1rem; }
.tcard { background: var(--c-bg2); border-radius: var(--r-md); padding: 12px; }
.tcard.hero { background: var(--c-bg); border: 0.5px solid var(--c-border2); }
.tlabel { font-size: 11px; color: var(--c-text3); margin-bottom: 3px; text-transform: uppercase; letter-spacing: 0.04em; }
.tprice { font-size: 22px; font-weight: 500; line-height: 1.2; color: var(--c-text); }
.tret { font-size: 12px; margin-top: 3px; color: var(--c-text2); }
.tyield { font-size: 11px; margin-top: 2px; color: var(--c-text2); }

/* ─── Charts ─────────────────────────────────────────────────── */
.chart-toolbar { display: flex; justify-content: flex-end; margin-top: 1.25rem; }
.zoom-btn { font-size: 11px; padding: 4px 10px; border: 0.5px solid var(--c-border2); border-radius: var(--r-md); background: var(--c-bg); color: var(--c-text2); cursor: pointer; font-family: inherit; transition: background 0.15s, color 0.15s; }
.zoom-btn:hover { background: var(--c-bg2); color: var(--c-text); }
.zoom-btn.active { background: var(--c-bg2); color: var(--c-text); border-color: var(--c-text2); }
.chart-wrap { position: relative; width: 100%; height: 260px; margin-top: 0.5rem; }
.chart-legend { display: flex; gap: 16px; margin-top: 10px; font-size: 12px; color: var(--c-text2); flex-wrap: wrap; }
.legend-item { display: flex; align-items: center; gap: 5px; }
.legend-line { width: 18px; height: 2px; display: inline-block; }
.legend-dash { width: 18px; height: 0; border-top: 2px dashed; display: inline-block; }
.legend-fill { width: 18px; height: 10px; display: inline-block; background: rgba(55,138,221,0.15); border: 0.5px solid rgba(55,138,221,0.3); border-radius: 2px; }
.legend-dot { width: 10px; height: 10px; display: inline-block; border-radius: 50%; }
.legend-circle { width: 10px; height: 10px; display: inline-block; border-radius: 50%; border: 2px solid #7dd3fc; background: transparent; }

/* ─── Scenario comparison ──────────────────────────────────── */
.scenario-numberline { margin: 1rem 0; }
.scenario-numberline svg { display: block; width: 100%; }

/* ─── Table ──────────────────────────────────────────────────── */
table { width: 100%; border-collapse: collapse; font-size: 13px; table-layout: fixed; }
th { text-align: left; font-size: 11px; font-weight: 500; color: var(--c-text2); padding: 6px 8px; text-transform: uppercase; letter-spacing: 0.04em; border-bottom: 0.5px solid var(--c-border); }
td { padding: 9px 8px; border-bottom: 0.5px solid var(--c-border); color: var(--c-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
tr:last-child td { border-bottom: none; }
tr:hover td { background: var(--c-bg2); }
.num { text-align: right; font-variant-numeric: tabular-nums; }

/* ─── Watchlist ──────────────────────────────────────────────── */
.wl-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; }
.wl-table { min-width: 960px; }
.wl-table thead th:first-child,
.wl-table .wl-row td:first-child { position: sticky; left: 0; z-index: 1; background: var(--c-bg); }
.wl-table .wl-row:hover td:first-child { background: var(--c-bg2); }
.wl-group th { padding: 18px 8px 6px; font-size: 11px; font-weight: 600; letter-spacing: 0.08em; color: var(--c-text); border-bottom: 1px solid var(--c-border2); text-align: left; }
.wl-group:hover th { background: transparent; }
.wl-group-count { margin-left: 6px; font-weight: 500; color: var(--c-text3); }
.wl-name { display: block; margin-top: 3px; font-size: 11px; color: var(--c-text3); overflow: hidden; text-overflow: ellipsis; }
.wl-dim { color: var(--c-text2); }
.wl-range { position: relative; display: inline-block; width: 72px; height: 4px; border-radius: 2px; background: #3f3f46; vertical-align: middle; }
.wl-range-dot { position: absolute; top: 50%; width: 9px; height: 9px; border-radius: 50%; background: #e4e4e7; border: 2px solid var(--c-bg); transform: translate(-50%, -50%); }
.wl-reset { margin-left: 4px; color: var(--c-text); text-decoration: underline; text-underline-offset: 2px; background: none; border: none; padding: 0; cursor: pointer; font: inherit; }
.wl-reset:hover { color: #fff; }

/* ─── Misc ───────────────────────────────────────────────────── */
.badge { font-size: 11px; font-weight: 500; background: var(--c-bg2); padding: 2px 8px; border-radius: 4px; color: var(--c-text2); }
.live-pill { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 11px; color: var(--c-text2); background: var(--c-bg2); padding: 4px 10px 4px 12px; border-radius: 20px; }
.live-dot { width: 6px; height: 6px; border-radius: 50%; background: #22c55e; animation: pulse 2s infinite; flex-shrink: 0; }
.live-dot.paused { animation: none; background: var(--c-text3); }
@keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.35; } }
.live-toggle { font-size: 11px; padding: 3px 10px; margin-left: 2px; border: 0.5px solid var(--c-border2); border-radius: var(--r-md); background: var(--c-bg); color: var(--c-text); cursor: pointer; font-family: inherit; transition: background 0.15s; }
.live-toggle:hover { background: var(--c-bg2); }

.add-row { display: flex; gap: 8px; }
.add-row input[type=text] { flex: 1; font-size: 13px; padding: 6px 10px; border: 0.5px solid var(--c-border2); border-radius: var(--r-md); background: var(--c-bg); color: var(--c-text); font-family: inherit; }
.add-row input[type=text]::placeholder { color: var(--c-text3); }
.add-row button { font-size: 13px; padding: 6px 14px; border: 0.5px solid var(--c-border2); border-radius: var(--r-md); background: var(--c-bg); cursor: pointer; color: var(--c-text); font-family: inherit; transition: background 0.15s; }
.add-row button:hover { background: var(--c-bg2); }
.remove-btn { font-size: 11px; color: var(--c-neg); padding: 3px 8px; border: none; background: transparent; cursor: pointer; }
.remove-btn:hover { opacity: 0.7; }

.insight { background: var(--c-info-bg); border-radius: var(--r-md); padding: 10px 14px; font-size: 12px; color: var(--c-info-text); margin-bottom: 1rem; line-height: 1.6; }
.note { font-size: 12px; color: var(--c-text2); margin-top: 8px; line-height: 1.5; }
.section-label { font-size: 11px; font-weight: 500; color: var(--c-text2); text-transform: uppercase; letter-spacing: 0.05em; margin: 1.25rem 0 0.75rem; }
.bx-hist-note { background: rgba(245,158,11,0.08); border-radius: var(--r-md); padding: 10px 14px; font-size: 12px; color: #fbbf24; margin-bottom: 0.75rem; line-height: 1.6; }
.bx-hist-note strong { font-weight: 600; }

/* ─── Conviction signal ──────────────────────────────────────── */
.conviction-card { display: flex; align-items: center; gap: 1rem; padding: 14px 18px; border-radius: var(--r-md); border: 1px solid; }
.conviction-card.conviction-emerald { background: rgba(16,185,129,0.08); border-color: rgba(16,185,129,0.35); }
.conviction-card.conviction-green   { background: rgba(34,197,94,0.08);  border-color: rgba(34,197,94,0.35); }
.conviction-card.conviction-yellow  { background: rgba(234,179,8,0.08);  border-color: rgba(234,179,8,0.35); }
.conviction-card.conviction-red     { background: rgba(239,68,68,0.08);  border-color: rgba(239,68,68,0.35); }
.conviction-signal { font-size: 17px; font-weight: 700; letter-spacing: 0.04em; white-space: nowrap; }
.conviction-emerald .conviction-signal { color: #34d399; }
.conviction-green   .conviction-signal { color: #4ade80; }
.conviction-yellow  .conviction-signal { color: #facc15; }
.conviction-red     .conviction-signal { color: #f87171; }
.conviction-body { flex: 1; min-width: 0; }
/* A ticker with a caveat note: the verdict keeps its word but reads as
   qualified, in the note's amber, so the label and the note are one message. */
.conviction-card.conviction-qualified { background: rgba(217,119,6,0.06); border-color: rgba(217,119,6,0.45); }
.conviction-card.conviction-qualified .conviction-signal { color: var(--c-amber); }
.conviction-qualifier { display: block; margin-top: 2px; font-size: 11px; font-weight: 500; letter-spacing: 0.02em; }
.disclaimer { font-size: 11.5px; color: var(--c-text2); line-height: 1.5; margin: 0; }
.conviction-reason  { font-size: 13px; font-weight: 500; color: var(--c-text); line-height: 1.4; }
.conviction-context { font-size: 11.5px; color: var(--c-text2); margin-top: 3px; line-height: 1.4; }

/* ─── Glossary ───────────────────────────────────────────────── */
.glossary-toggle { width: 100%; display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; background: var(--c-bg2); border: none; border-radius: var(--r-md); cursor: pointer; font-family: inherit; font-size: 13px; font-weight: 500; color: var(--c-text2); transition: background 0.15s; }
.glossary-toggle:hover { background: var(--c-bg); border: 0.5px solid var(--c-border2); }
.toggle-arrow { font-size: 11px; transition: transform 0.2s; display: inline-block; }
.toggle-arrow.open { transform: rotate(180deg); }
.glossary-body { display: none; background: var(--c-bg2); border-radius: var(--r-md); padding: 0 1rem; overflow: hidden; }
.glossary-body.open { display: block; padding: 0.5rem 1rem 1rem; }
.gterm { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,2fr); gap: 8px 16px; padding: 8px 0; border-bottom: 0.5px solid var(--c-border); align-items: baseline; }
.gterm:last-child { border-bottom: none; }
.gterm-name { font-size: 13px; font-weight: 500; color: var(--c-text); }
.gterm-def { font-size: 13px; color: var(--c-text2); line-height: 1.5; }

/* ─── Scenario buttons ───────────────────────────────────────── */
.scenario-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 14px 16px;
  background: var(--c-bg2);
  border: 0.5px solid var(--c-border2);
  border-radius: var(--r-md);
  cursor: pointer;
  font-family: inherit;
  transition: all 0.15s;
  text-align: left;
}
.scenario-btn:hover {
  background: var(--c-bg);
  border-color: var(--c-border);
}
.scenario-btn.active {
  background: rgba(59, 130, 246, 0.1);
  border-color: rgb(59, 130, 246);
  box-shadow: inset 0 0 0 0.5px rgb(59, 130, 246);
}
.scenario-label {
  font-size: 14px;
  font-weight: 500;
  color: var(--c-text);
}
.scenario-desc {
  font-size: 11px;
  color: var(--c-text2);
  line-height: 1.4;
}

/* ─── Revenue sanity check ───────────────────────────────────────── */
.rev-sanity-warning {
  border-left: 2px solid var(--c-amber);
  padding-left: 12px;
  background: rgba(217, 119, 6, 0.05);
}
.rev-sanity-flag {
  color: var(--c-amber);
  font-size: 12px;
  font-weight: 500;
  margin-left: 6px;
  cursor: help;
}

/* ── Price-resolution skeletons ─────────────────────────────── */
.skeleton-line {
  display: inline-block;
  width: 84px;
  height: 1em;
  border-radius: 4px;
  vertical-align: middle;
  background: linear-gradient(90deg, rgba(255,255,255,0.05), rgba(255,255,255,0.12), rgba(255,255,255,0.05));
  background-size: 200% 100%;
  animation: skeleton-shimmer 1.4s ease-in-out infinite;
}
.skeleton-sm { width: 64px; height: 0.8em; }
@keyframes skeleton-shimmer {
  0%   { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
.price-unavailable {
  color: #71717a;
  font-style: italic;
  font-size: 15px;
}

/* ── Model inputs (staged DCF editor) ────────────────────────── */
.mi-block {
  background: rgba(255,255,255,0.03);
  border: 1px solid rgba(255,255,255,0.07);
  border-radius: 8px;
  padding: 12px 14px;
}
.mi-title { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: #a1a1aa; margin-bottom: 8px; }
.mi-value { font-size: 20px; font-weight: 500; color: var(--c-text); }
.mi-row { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; font-size: 13px; }
.mi-row label { flex: 1; color: #a1a1aa; }
.mi-input {
  width: 72px;
  background: rgba(255,255,255,0.05);
  border: 1px solid rgba(255,255,255,0.12);
  border-radius: 5px;
  color: var(--c-text);
  font-size: 13px;
  padding: 3px 7px;
  text-align: right;
}
.mi-input:focus { outline: none; border-color: rgb(59,130,246); }
.mi-note { font-size: 12px; color: #71717a; margin-top: 6px; line-height: 1.45; }
.mi-warn { color: var(--c-amber); }
.stage-row label { flex: 0 0 64px; }
.stage-btn {
  background: rgba(255,255,255,0.06);
  border: 1px solid rgba(255,255,255,0.12);
  border-radius: 5px;
  color: var(--c-text);
  font-size: 13px;
  line-height: 1;
  padding: 4px 9px;
  cursor: pointer;
}
.stage-btn:hover:not(:disabled) { border-color: rgb(59,130,246); }
.stage-btn:disabled { opacity: 0.35; cursor: not-allowed; }
.stage-add { margin-top: 4px; font-size: 12px; }
.vp-table { width: 100%; font-size: 12px; border-collapse: collapse; }
.vp-table th { text-align: left; color: #a1a1aa; font-weight: 500; padding: 4px 8px; border-bottom: 1px solid rgba(255,255,255,0.1); }
.vp-table td { padding: 3px 8px; border-bottom: 1px solid rgba(255,255,255,0.05); }
.vp-tag { font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; border-radius: 4px; padding: 1px 6px; }
.vp-seed { background: rgba(55,138,221,0.15); color: #7cb8ec; }
.vp-derived { background: rgba(29,158,117,0.15); color: #4ecca3; }

.conviction-divergence {
  margin-top: 6px;
  font-size: 12px;
  color: var(--c-amber);
  font-style: italic;
}

/* ── Staleness note (informational, not an error) ────────────── */
.staleness-note {
  border-left: 2px solid var(--c-amber);
  background: rgba(217, 119, 6, 0.06);
  color: var(--c-amber);
  font-size: 13px;
  line-height: 1.5;
  padding: 10px 14px;
  border-radius: 6px;
}
.model-caveat strong { font-weight: 600; }
.model-caveat-date {
  display: block;
  margin-top: 6px;
  font-size: 12px;
  opacity: 0.8;
}
</style>
