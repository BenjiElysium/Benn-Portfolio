// composables/useAiComplex.js
// Pure functions for the AI Complex signal board — no Vue reactivity.
// Input is the public payload from /api/ai-complex/signals.

// ── Status & direction vocab ───────────────────────────────────
// Status colors are the fixed status palette. Green↔red fails CVD separation,
// so every status also carries a distinct shape and a text label.
export const STATUS = {
  Green:             { key: 'green', label: 'Holding',   color: '#0ca30c', shape: 'circle' },
  Amber:             { key: 'amber', label: 'Watch',     color: '#fab219', shape: 'diamond' },
  Red:               { key: 'red',   label: 'Breach',    color: '#d03b3b', shape: 'square' },
  'Not yet tracked': { key: 'none',  label: 'Untracked', color: '#71717a', shape: 'ring' },
}
export const statusOf = s => STATUS[s] ?? STATUS['Not yet tracked']

export const DIRECTION = {
  Improving:      { glyph: '↑', label: 'Improving' },
  Stable:         { glyph: '→', label: 'Stable' },
  Deteriorating:  { glyph: '↓', label: 'Deteriorating' },
  'Not yet read': { glyph: '·', label: 'Not yet read' },
}
export const directionOf = d => DIRECTION[d] ?? DIRECTION['Not yet read']

// Categorical series slots (dark steps), validated all-pairs on the card surface.
export const SERIES_COLORS = ['#3987e5', '#d95926', '#199e70']
// Readings that belong to no series: neutral, so they never read as a fourth line.
export const SCATTER_COLOR = '#a1a1aa'

// How long a reading stays current, by the signal's cadence.
const FRESH_DAYS = { Daily: 7, Weekly: 21, Monthly: 60, Quarterly: 150, Annual: 400 }

// ── Formatting ─────────────────────────────────────────────────
// Notion's "% change" option is used for plain percentage levels too.
export function unitSuffix(unit) {
  if (!unit) return ''
  if (unit === '% change' || unit === '% yield') return '%'
  if (unit === 'x (multiple)' || unit === 'ratio') return 'x'
  if (unit === '$/GW ($B)') return 'B/GW'
  return unit
}

export function formatValue(v, unit) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  const n = Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)
  const clean = n.replace(/\.0+$|(\.\d*[1-9])0+$/, '$1')
  switch (unit) {
    case 'USD': return `$${clean}`
    case '$B': return `$${clean}B`
    case '$/GW ($B)': return `$${clean}B/GW`
    case 'bp': return `${clean}bp`
    case 'GW': return `${clean} GW`
    case '% yield':
    case '% change': return `${clean}%`
    case 'ratio':
    case 'x (multiple)': return `${clean}x`
    default: return clean
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function formatDate(iso, { short = false } = {}) {
  const [y, m, d] = iso.split('-').map(Number)
  return short ? `${MONTHS[m - 1]} ’${String(y).slice(2)}` : `${MONTHS[m - 1]} ${d}, ${y}`
}

export function leadLabel(months) {
  if (months === null || months === undefined) return 'Lead time unknown'
  if (months === 0) return 'Confirming · in reported revenue'
  return `Leads NVDA revenue by ~${months} mo`
}

// ── Board-level summaries ──────────────────────────────────────
export function statusCounts(signals) {
  const counts = { Green: 0, Amber: 0, Red: 0, 'Not yet tracked': 0 }
  for (const s of signals) counts[STATUS[s.status] ? s.status : 'Not yet tracked']++
  return counts
}

// Categories holding amber/red signals, most-flagged first — drives the summary line.
export function pressureCategories(signals) {
  const tally = new Map()
  for (const s of signals) {
    if (s.status !== 'Amber' && s.status !== 'Red') continue
    tally.set(s.category, (tally.get(s.category) ?? 0) + 1)
  }
  return [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c]) => c)
}

export const actualReadings = s => s.readings.filter(r => !r.guidance)

// A signal's charted series (e.g. Anthropic + OpenAI run-rates); >1 means no
// single reading can stand in as the headline.
export function seriesCount(signal) {
  return new Set(signal.readings.filter(r => r.unit !== 'count' && !r.scattered).map(r => `${r.unit}|${r.series}`)).size
}

export function latestReading(signal) {
  const actual = actualReadings(signal)
  return actual.length ? actual[actual.length - 1] : null
}

export function latestDate(signals) {
  let max = null
  for (const s of signals) {
    const r = latestReading(s)
    if (r && (!max || r.date > max)) max = r.date
  }
  return max
}

export function daysBetween(isoA, isoB) {
  return Math.round((Date.parse(isoB) - Date.parse(isoA)) / 86_400_000)
}

// Stale = last actual reading is older than the signal's own cadence allows.
export function staleness(signal, todayIso) {
  const r = latestReading(signal)
  if (!r) return { stale: false, days: null }
  const days = daysBetween(r.date, todayIso)
  const limit = FRESH_DAYS[signal.frequency]
  return { stale: limit !== undefined && days > limit, days }
}

// ── Series assignment (server-side, from reading titles) ───────
// A reading's series is what its points connect to on a chart. The tracker
// writes titles two ways: "NVDA 5Y CDS — 2026-08-19" (series, then period) and
// headline style, "NVDA 5Y CDS 144.5bp (Nov 12, ICE)". Taking the text before
// the dash as the series turns every headline into a one-point series, so the
// name is worked out here instead. Titles themselves are never published:
// a reading that fits no series ships under OTHER_SERIES, flagged `scattered`
// (drawn as a lone point, never joined by a line or used as a headline).
export const OTHER_SERIES = 'Other readings'

const SERIES_SEP = /\s[—–]\s/
const PERIOD_TOKEN = /^(?:f?q[1-4]|[fc]y\d{2,4}|h[12]|(?:19|20)\d{2})$/i // Q3, FQ2, FY27, 2027
const TENOR_TOKEN = /^\d{1,2}[ym]$/i                                      // 5Y, 10Y, 3M
const STEM_STOPWORDS = new Set(['to', 'at', 'in', 'of', 'the', 'a', 'an', 'vs', 'and', 'on', 'for', 'from'])
const trimToken = tok => tok.replace(/^[("'‘“]+|[)"'’”,;:.]+$/g, '')

// Numbers a title token states. Names (H100, B200, Q3, SOFR+300), tenors and
// years state none: they identify a series, they are not its value.
function tokenNumbers(tok) {
  const t = trimToken(tok)
  if (!t || PERIOD_TOKEN.test(t) || TENOR_TOKEN.test(t)) return []
  if (!/^[~≈<>+\-−$]*\d/.test(t)) return []
  return (t.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map(n => parseFloat(n.replace(/,/g, '')))
}

// "~1.5-1.8x" states 1.67; "147.3bp" states 147.27.
function tokenStates(tok, value) {
  const nums = tokenNumbers(tok)
  const v = Math.abs(value)
  if (nums.some(n => Math.abs(n - v) <= Math.max(v * 0.002, 0.006))) return true
  return nums.length === 2 && /\d\s*[-–]\s*[$~]?\d/.test(tok) && nums[0] <= v && v <= nums[1]
}

const seriesWords = name => name.toLowerCase().split(/\s+/).map(trimToken).filter(w => w && !PERIOD_TOKEN.test(w))
const hasValueToken = text => text.split(/[\s→]+/).some(tok => tokenNumbers(tok).length > 0)

// "Series — period" names its series outright. A short title with no value
// and no clause break ("NVIDIA residual-value backstop") is itself the name.
function explicitSeries(title) {
  if (SERIES_SEP.test(title)) {
    const prefix = title.split(SERIES_SEP)[0].trim()
    return prefix && !hasValueToken(prefix) ? prefix : null
  }
  return !hasValueToken(title) && !/[;:,]/.test(title) && title.split(/\s+/).length <= 7 ? title : null
}

// Headline titles put the series name right before the value they report:
// "Oct 30 selloff: 10Y 4.94%, Dec hike odds ~76%" with value 4.94 → "10Y".
function valueStem(title, value) {
  const toks = title.split(/[\s→]+/)
  const at = toks.findIndex(tok => tokenStates(tok, value))
  if (at < 1) return null
  const words = []
  for (let j = at - 1; j >= 0; j--) {
    if (/[;:,]$/.test(toks[j]) || toks[j].includes(')') || tokenNumbers(toks[j]).length) break
    words.unshift(trimToken(toks[j]))
  }
  const kept = words.filter(w => w && !PERIOD_TOKEN.test(w))
  while (kept.length && STEM_STOPWORDS.has(kept[0].toLowerCase())) kept.shift()
  while (kept.length && STEM_STOPWORDS.has(kept[kept.length - 1].toLowerCase())) kept.pop()
  return kept.length ? kept.join(' ') : null
}

const sameWords = (a, b) => a.length === b.length && a.every(w => b.includes(w))
const related = (a, b) => a.every(w => b.includes(w)) || b.every(w => a.includes(w))

/**
 * Series for each of one signal's readings.
 * @param readings  [{ title, date, value, unit, guidance, seriesHint? }]
 * @param signal    { unit, amberLevel, redLevel } — the signal's chart unit and lines
 * @returns         [{ series, scattered }] in the same order
 *
 * 1. `seriesHint` (an explicit Series field), else a "Series — period" title.
 * 2. Headline titles: the words before the reported value, grouped per unit.
 *    A group of two or more joins the one series it shares its words with
 *    ("10Y" → "US 10Y yield", "CRWV CDS" → "CRWV 5Y CDS").
 * 3. In the signal's chart unit, one headline group that starts after the one
 *    named series ends is that series carried on under a new title style.
 * 4. A signal with amber/red lines measures one thing in its chart unit, so
 *    with a single series there, leftover readings in that unit belong to it.
 * 5. Anything else — and any headline group of one — is scattered.
 */
export function assignSeries(readings, signal = {}) {
  const named = new Map()  // `${unit}|${name}` → { unit, name, words, idx }
  const stems = []         // { unit, words, names: Map<name, count>, idx }
  const add = (unit, name, i) => {
    const key = `${unit}|${name}`
    if (!named.has(key)) named.set(key, { unit, name, words: seriesWords(name), idx: [] })
    named.get(key).idx.push(i)
  }

  readings.forEach((r, i) => {
    const name = (r.seriesHint || '').trim() || explicitSeries(r.title)
    if (name) return add(r.unit, name, i)
    if (r.unit === 'count') return
    const stem = valueStem(r.title, r.value)
    if (!stem) return
    const words = seriesWords(stem)
    let group = stems.find(g => g.unit === r.unit && sameWords(g.words, words))
    if (!group) stems.push(group = { unit: r.unit, words, names: new Map(), idx: [] })
    group.names.set(stem, (group.names.get(stem) ?? 0) + 1)
    group.idx.push(i)
  })

  // 2. Fold headline groups into the series they name, largest first.
  const kept = []
  for (const g of [...stems].sort((a, b) => b.idx.length - a.idx.length)) {
    const inUnit = [...named.values()].filter(s => s.unit === g.unit)
    // A partial match needs two readings behind it: one stray "capex" is not
    // the combined-capex series.
    const loose = g.idx.length > 1
    const exact = inUnit.filter(s => sameWords(s.words, g.words))
    const near = exact.length ? exact : loose ? inUnit.filter(s => related(s.words, g.words)) : []
    if (near.length === 1) { near[0].idx.push(...g.idx); continue }
    const peer = near.length || !loose ? [] : kept.filter(k => k.unit === g.unit && related(k.words, g.words))
    if (peer.length === 1) {
      peer[0].idx.push(...g.idx)
      for (const [n, c] of g.names) peer[0].names.set(n, (peer[0].names.get(n) ?? 0) + c)
      continue
    }
    kept.push(g)
  }
  let groups = kept.filter(g => g.idx.length > 1)

  const unit = signal.unit ?? null
  const namedIn = u => [...named.values()].filter(s => s.unit === u)
  // 3. Continuation under a new title style.
  if (unit) {
    const own = namedIn(unit)
    const mine = groups.filter(g => g.unit === unit)
    if (own.length === 1 && mine.length === 1) {
      const ended = own[0].idx.filter(i => !readings[i].guidance).map(i => readings[i].date).sort().at(-1)
      const starts = mine[0].idx.map(i => readings[i].date).sort()[0]
      if (ended && starts > ended) {
        own[0].idx.push(...mine[0].idx)
        groups = groups.filter(g => g !== mine[0])
      }
    }
  }

  const out = readings.map(() => null)
  const place = (idx, series, scattered = false) => idx.forEach(i => { out[i] = { series, scattered } })
  for (const s of named.values()) place(s.idx, s.name)
  for (const g of groups) {
    // Most-used wording names the series; the longer one breaks a tie.
    const [name] = [...g.names.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0]
    place(g.idx, name)
  }

  // 4. One thresholded series in the chart unit takes that unit's leftovers.
  const hasLine = (signal.amberLevel ?? signal.redLevel ?? null) !== null
  if (unit && hasLine) {
    const names = new Set(out.filter((o, i) => o && readings[i].unit === unit).map(o => o.series))
    if (names.size === 1) {
      const [only] = names
      readings.forEach((r, i) => { if (!out[i] && r.unit === unit) out[i] = { series: only, scattered: false } })
    }
  }

  return out.map(o => o ?? { series: OTHER_SERIES, scattered: true })
}

// The value text shown beside a reading. Notion's Display Value sometimes
// carries a sentence of working notes after the figure; only the first clause
// is published.
export function shortDisplay(text, max = 80) {
  let first = (text ?? '').split(/;\s|\.\s+(?=[A-Z])/)[0].trim()
  let clipped = false
  if (first.length > max) {
    const cut = first.slice(0, max)
    first = cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 20))
    clipped = true
  }
  // Never stop inside a bracket: drop the aside that was cut open.
  const open = first.lastIndexOf('(')
  if (open > 0 && open > first.lastIndexOf(')')) first = first.slice(0, open)
  first = first.replace(/[\s,:(]+$/, '')
  return clipped ? `${first}…` : first
}

// The reading that stands for a signal: the latest of its focus series when
// it has one (the tracked metric, not a one-off print filed under the same
// signal), otherwise simply the latest reading.
export function headlineReading(signal) {
  return focusRun(signal)?.last ?? latestReading(signal)
}

// What a card or headline shows for a reading: its display text when that is
// short, otherwise the formatted number (qualitative 'count' readings keep
// their text).
export function headlineText(reading, max = 22) {
  if (!reading) return ''
  const display = reading.display || ''
  if (display && (display.length <= max || reading.unit === 'count')) return display
  return formatValue(reading.value, reading.unit)
}

// ── Arrival (latest reading + lead time) ───────────────────────
// When a signal's latest reading should surface in NVIDIA's reported revenue.
// Only as precise as the lead-time estimate; the UI says so.
export function addMonths(iso, months) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, 28))).toISOString().slice(0, 10)
}

export function arrivalDate(signal) {
  const r = latestReading(signal)
  if (!r || signal.leadMonths === null || signal.leadMonths === undefined) return null
  return addMonths(r.date, signal.leadMonths)
}

// Earliest and latest arrival still ahead of today among watch-list signals,
// for the summary line. Lead-0 signals are already in reported revenue.
export function watchArrivalWindow(signals, todayIso) {
  const dates = signals
    .filter(s => s.status === 'Amber' || s.status === 'Red')
    .map(arrivalDate).filter(d => d && d >= todayIso).sort()
  return dates.length ? { from: dates[0], to: dates[dates.length - 1], count: dates.length } : null
}

// Half-year boundaries (Jan 1 / Jul 1) bracketing a date.
const halfStart = iso => { const [y, m] = iso.split('-').map(Number); return `${y}-${m < 7 ? '01' : '07'}-01` }
const halfAfter = iso => { const [y, m] = iso.split('-').map(Number); return m < 7 ? `${y}-07-01` : `${y + 1}-01-01` }

// ── Lanes ──────────────────────────────────────────────────────
// One lane per category, ordered upstream → downstream by average lead, so the
// board reads left-to-right as the order signals arrive before chip revenue.
// mode 'lead':    x = months ahead of revenue (24 → 0).
// mode 'arrival': x = calendar date the latest reading should reach revenue;
//                 signals with no reading get x = null (the UI fades them out).
// Lane order and y never change between modes, so dots animate along x only.
// `labelBand` reserves space above each lane's dots for its label (narrow screens).
export function laneLayout(signals, {
  width, mode = 'lead', todayIso = null,
  laneHeight = 48, labelBand = 0, margin = { top: 12, right: 24, bottom: 40, left: 168 },
}) {
  const groups = new Map()
  for (const s of signals) {
    if (!groups.has(s.category)) groups.set(s.category, [])
    groups.get(s.category).push(s)
  }
  const avgLead = list => list.reduce((a, s) => a + (s.leadMonths ?? 0), 0) / list.length
  const lanes = [...groups.entries()]
    .map(([category, list]) => ({ category, list, avg: avgLead(list) }))
    .sort((a, b) => b.avg - a.avg || a.category.localeCompare(b.category))

  const plotW = Math.max(120, width - margin.left - margin.right)
  const maxLead = Math.max(24, ...signals.map(s => s.leadMonths ?? 0))
  const xLead = lead => margin.left + (1 - (lead ?? 0) / maxLead) * plotW

  let xOf, ticks, xOfDate = null, domain = null
  if (mode === 'arrival') {
    const arrivals = new Map(signals.map(s => [s.id, arrivalDate(s)]))
    const dates = [...arrivals.values()].filter(Boolean).concat(todayIso ? [todayIso] : []).sort()
    const t0 = dates.length ? halfStart(dates[0]) : todayIso
    const t1 = dates.length ? halfAfter(dates[dates.length - 1]) : todayIso
    const T0 = Date.parse(t0), T1 = Date.parse(t1)
    xOfDate = iso => margin.left + ((Date.parse(iso) - T0) / (T1 - T0 || 1)) * plotW
    xOf = s => (arrivals.get(s.id) ? xOfDate(arrivals.get(s.id)) : null)
    ticks = []
    for (let d = t0; d <= t1; d = halfAfter(d)) ticks.push({ value: d, label: formatDate(d, { short: true }), x: xOfDate(d) })
    domain = { t0, t1 }
  } else {
    xOf = s => xLead(s.leadMonths)
    ticks = [24, 18, 12, 9, 6, 3, 0].filter(t => t <= maxLead).map(t => ({ value: t, label: String(t), x: xLead(t) }))
  }

  const dots = []
  lanes.forEach((lane, i) => {
    const top = margin.top + i * laneHeight
    const cy = top + labelBand + (laneHeight - labelBand) / 2
    // Signals sharing an x in one lane fan out vertically instead of overlapping.
    const byX = new Map()
    // Key signals sort first within a shared x, so they take the centre spot.
    const ordered = [...lane.list].sort((a, b) =>
      (b.leadMonths ?? 0) - (a.leadMonths ?? 0) || TIER_ORDER[tierOf(a)] - TIER_ORDER[tierOf(b)])
    for (const s of ordered) {
      const x = xOf(s)
      // Unplaced (arrival mode, no reading): hold the lead-time spot while faded out.
      const cx = x ?? xLead(s.leadMonths)
      let offset = 0
      if (x !== null) {
        const key = Math.round(cx / 14)
        const n = byX.get(key) ?? 0
        byX.set(key, n + 1)
        offset = n === 0 ? 0 : (n % 2 ? -1 : 1) * Math.ceil(n / 2) * 17
      }
      dots.push({ signal: s, cx, cy: cy + offset, lane: i, placed: x !== null, r: DOT_RADIUS[tierOf(s)] })
    }
    lane.y = cy
    lane.top = top
  })

  const height = margin.top + lanes.length * laneHeight + margin.bottom
  return { mode, lanes, dots, ticks, height, margin, plotLeft: margin.left, plotRight: margin.left + plotW, xOfDate, domain }
}

// SVG path for a status shape centered at (cx, cy) with radius r.
export function shapePath(shape, cx, cy, r) {
  if (shape === 'diamond') {
    const d = r * 1.3
    return `M${cx},${cy - d}L${cx + d},${cy}L${cx},${cy + d}L${cx - d},${cy}Z`
  }
  if (shape === 'square') {
    const s = r * 0.9
    return `M${cx - s},${cy - s}h${2 * s}v${2 * s}h${-2 * s}Z`
  }
  // circle / ring
  return `M${cx - r},${cy}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`
}

// ── Tier, gauge and move ───────────────────────────────────────
// Tier is editorial weight from Notion: Key signals draw larger everywhere.
export const TIER_ORDER = { Key: 0, Standard: 1, Context: 2 }
export const tierOf = s => (s.tier in TIER_ORDER ? s.tier : 'Standard')
export const DOT_RADIUS = { Key: 9.5, Standard: 6, Context: 4 }

// Actual readings in the signal's chart unit, grouped by series, with the
// latest and the one before it.
function seriesRuns(signal) {
  const by = new Map()
  for (const r of actualReadings(signal)) {
    if (r.unit === 'count' || r.scattered || (signal.unit && r.unit !== signal.unit)) continue
    if (!by.has(r.series)) by.set(r.series, [])
    by.get(r.series).push(r)
  }
  return [...by.values()].map(list => ({ list, last: list[list.length - 1], prev: list.length > 1 ? list[list.length - 2] : null }))
}

const cautionLine = s => s.amberLevel ?? s.redLevel ?? null

// Relative room between a value and the signal's first caution line; negative once past it.
export function roomToLine(signal, value) {
  const line = cautionLine(signal)
  if (line === null || !signal.dangerDirection || value === undefined) return null
  return (signal.dangerDirection === 'Rises above' ? line - value : value - line) / Math.abs(line || 1)
}

// The series that speaks for the signal: with thresholds, the one closest to
// its caution line (e.g. H100 rather than B200 debt coverage); otherwise the
// only series, or the only one with a history (a tracked spread beside
// one-off deal prints).
export function focusRun(signal) {
  const runs = seriesRuns(signal)
  if (!runs.length) return null
  if (cautionLine(signal) === null || !signal.dangerDirection) {
    if (runs.length === 1) return runs[0]
    const tracked = runs.filter(r => r.prev)
    return tracked.length === 1 ? tracked[0] : null
  }
  return runs.reduce((a, b) => (roomToLine(signal, b.last.value) < roomToLine(signal, a.last.value) ? b : a))
}

// 'better' | 'worse' | 'flat' | null. Judged against the side the signal
// cares about, not raw up/down: a rising CDS spread is worse, a rising
// pre-leasing rate is better. Moves under 0.5% count as flat.
export function moveOf(signal, run = focusRun(signal)) {
  if (!run?.prev || !signal.dangerDirection) return null
  const d = run.last.value - run.prev.value
  if (Math.abs(d) <= Math.abs(run.prev.value) * 0.005) return 'flat'
  const worse = signal.dangerDirection === 'Rises above' ? d > 0 : d < 0
  return worse ? 'worse' : 'better'
}
export const risingOf = (run = null) => (run?.prev ? run.last.value > run.prev.value : null)

// Threshold gauge in percentages (0–100) so it renders at any width: zones
// from the signal's own amber/red levels, the latest value and the prior one.
export function gaugeModel(signal) {
  const run = focusRun(signal)
  const a = signal.amberLevel ?? null
  const r = signal.redLevel ?? null
  if (!run || (a === null && r === null) || !signal.dangerDirection) return null
  const vals = [run.last.value, ...(run.prev ? [run.prev.value] : []), ...[a, r].filter(v => v !== null)]
  let lo = Math.min(...vals)
  let hi = Math.max(...vals)
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.2
  lo = Math.min(...vals) >= 0 ? Math.max(0, lo - pad) : lo - pad
  hi += pad
  const pct = v => Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100))
  const up = signal.dangerDirection === 'Rises above'
  const zones = up
    ? [{ tone: 'green', from: lo, to: a ?? r }, a !== null && { tone: 'amber', from: a, to: r ?? hi }, r !== null && { tone: 'red', from: r, to: hi }]
    : [r !== null && { tone: 'red', from: lo, to: r }, a !== null && { tone: 'amber', from: r ?? lo, to: a }, { tone: 'green', from: a ?? r, to: hi }]
  return {
    series: run.last.series,
    zones: zones.filter(Boolean).map(z => ({ tone: z.tone, left: pct(z.from), width: pct(z.to) - pct(z.from) })),
    now: pct(run.last.value),
    prev: run.prev ? pct(run.prev.value) : null,
    move: moveOf(signal, run),
    last: run.last,
    prior: run.prev,
  }
}

// Latest actual reading of each charted series, largest first — for cards
// where no single reading can stand for a multi-series signal.
export function latestBySeries(signal) {
  const by = new Map()
  for (const r of actualReadings(signal)) if (r.unit !== 'count' && !r.scattered) by.set(`${r.unit}|${r.series}`, r)
  return [...by.values()].sort((a, b) => b.value - a.value)
}

// Sparkline for the focus series, in a 100 × 24 box.
export function sparkModel(signal) {
  const run = focusRun(signal) ?? seriesRuns(signal)[0]
  if (!run || run.list.length < 2) return null
  const vs = run.list.map(r => r.value)
  const min = Math.min(...vs)
  const span = Math.max(...vs) - min || 1
  const pts = vs.map((v, i) => [(i / (vs.length - 1)) * 100, 22 - ((v - min) / span) * 20])
  return { d: pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(''), end: pts[pts.length - 1] }
}

// ── Readings charts ────────────────────────────────────────────
// Readings of one signal split into charts by unit (never two scales on one
// plot); within a chart, one line per series. 'count' readings are
// qualitative (e.g. "No cuts") and render as notes, not points.
export function readingGroups(signal) {
  const byUnit = new Map()
  const notes = []
  for (const r of signal.readings) {
    if (r.unit === 'count') { notes.push(r); continue }
    if (!byUnit.has(r.unit)) byUnit.set(r.unit, new Map())
    const series = byUnit.get(r.unit)
    const key = r.scattered ? OTHER_SERIES : r.series
    if (!series.has(key)) series.set(key, { name: key, scattered: !!r.scattered, points: [] })
    series.get(key).points.push(r)
  }
  const groups = [...byUnit.entries()].map(([unit, series]) => {
    // Named series take the categorical slots; scattered points sit behind in neutral.
    const lines = [...series.values()].filter(s => !s.scattered)
    const loose = [...series.values()].filter(s => s.scattered)
    return {
      unit,
      // Thresholds are defined in the signal's chart unit only.
      thresholds: unit === signal.unit ? thresholdsOf(signal) : [],
      series: [
        ...lines.map((s, i) => ({ ...s, color: SERIES_COLORS[i % SERIES_COLORS.length] })),
        ...loose.map(s => ({ ...s, color: SCATTER_COLOR })),
      ],
    }
  })
  // Largest group first so the headline series leads.
  groups.sort((a, b) => b.series.reduce((n, s) => n + s.points.length, 0) - a.series.reduce((n, s) => n + s.points.length, 0))
  return { groups, notes }
}

export function thresholdsOf(signal) {
  const out = []
  if (signal.amberLevel !== null && signal.amberLevel !== undefined) out.push({ level: 'Amber', value: signal.amberLevel, color: STATUS.Amber.color })
  if (signal.redLevel !== null && signal.redLevel !== undefined) out.push({ level: 'Red', value: signal.redLevel, color: STATUS.Red.color })
  return out
}

export function niceTicks(min, max, count = 4) {
  if (min === max) { const pad = Math.abs(min) * 0.1 || 1; min -= pad; max += pad }
  const raw = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw)
  const lo = Math.floor(min / step) * step
  const hi = Math.ceil(max / step) * step
  const ticks = []
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(10))
  return { ticks, lo, hi }
}

export function readingChartModel(group, { width, height = 168, margin = { top: 14, right: 64, bottom: 26, left: 44 } }) {
  const points = group.series.flatMap(s => s.points)
  const values = [...points.map(p => p.value), ...group.thresholds.map(t => t.value)]
  const zeroBased = values.every(v => v >= 0) && Math.min(...values) < Math.max(...values) * 0.35
  const { ticks, lo, hi } = niceTicks(zeroBased ? 0 : Math.min(...values), Math.max(...values))

  const times = points.map(p => Date.parse(p.date))
  let t0 = Math.min(...times)
  let t1 = Math.max(...times)
  if (t0 === t1) { t0 -= 45 * 86_400_000; t1 += 45 * 86_400_000 } // single date: center it

  const plotW = Math.max(60, width - margin.left - margin.right)
  const plotH = height - margin.top - margin.bottom
  const x = iso => margin.left + ((Date.parse(iso) - t0) / (t1 - t0)) * plotW
  const y = v => margin.top + (1 - (v - lo) / (hi - lo)) * plotH

  const series = group.series.map(s => {
    const pts = s.points.map(p => ({ ...p, cx: x(p.date), cy: y(p.value) }))
    const actual = pts.filter(p => !p.guidance)
    const lastActual = actual[actual.length - 1]
    const guided = pts.filter(p => p.guidance)
    return {
      ...s,
      pts,
      line: !s.scattered && actual.length > 1 ? actual.map((p, i) => `${i ? 'L' : 'M'}${p.cx},${p.cy}`).join('') : null,
      // Guided/projected points connect with a dashed leg from the last actual.
      guideLine: !s.scattered && lastActual && guided.length ? [lastActual, ...guided].map((p, i) => `${i ? 'L' : 'M'}${p.cx},${p.cy}`).join('') : null,
      end: pts[pts.length - 1],
    }
  })

  // Label dates left-to-right, skipping any closer than ~56px to the last kept
  // one; the final date always wins its slot so the range end is labeled.
  const dates = [...new Set(points.map(p => p.date))].sort()
  const xTicks = []
  // Ticks read "Oct ’26", so weekly readings must not label one month twice.
  const label = d => formatDate(d, { short: true })
  for (const d of dates) {
    const last = xTicks[xTicks.length - 1]
    if (!xTicks.length || (x(d) - x(last) >= 56 && label(d) !== label(last))) xTicks.push(d)
  }
  const lastDate = dates[dates.length - 1]
  if (xTicks[xTicks.length - 1] !== lastDate) {
    if (xTicks.length > 1) xTicks.pop()
    xTicks.push(lastDate)
  }
  if (xTicks.length > 2 && label(xTicks[xTicks.length - 1]) === label(xTicks[xTicks.length - 2])) xTicks.splice(-2, 1)

  return {
    width, height, margin,
    series,
    yTicks: ticks.map(v => ({ v, y: y(v) })),
    xTicks: xTicks.map(d => ({ d, x: x(d) })),
    thresholds: group.thresholds.filter(t => t.value >= lo && t.value <= hi).map(t => ({ ...t, y: y(t.value) })),
    plotLeft: margin.left,
    plotRight: margin.left + plotW,
    plotBottom: margin.top + plotH,
  }
}
