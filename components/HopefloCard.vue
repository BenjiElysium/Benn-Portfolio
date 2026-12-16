<!-- components/HopefloCard.vue -->
<!-- Featured card for Hopeflo (hopeflo.org). Like the Fluxion and Northline
     cards it carries the product's own brand (Instrument Serif, the sun amber
     and the slider's dusk-to-sun ramp) rather than the site's indigo. The right
     panel is the product's one control, the Hopeflo Slider, working on a real
     week of stories. `compact` is the half-height version for the home page. -->
<script setup>
const props = defineProps({
  // Heading level for the headline, so the card fits each page's outline.
  headingTag: { type: String, default: 'h3' },
  // One-row version: shorter copy, no stack row, one button, shorter histogram.
  compact: { type: Boolean, default: false },
})

const SITE = 'https://hopeflo.org'
// Unique per instance (and stable across server and client), so the label and
// input pair up when the card appears more than once on a page.
const uid = useId()

// A real week on Hopeflo, read from the slider on hopeflo.org on the date
// below: how many of the week's stories scored in each ten-point band, 0-9
// first. Colours are the slider's own. Replace the whole week together; don't
// round or invent counts.
const week = {
  through: 'December 16, 2026',
  buckets: [6, 61, 78, 77, 134, 442, 121, 76, 19, 0],
}
const RAMP = ['#3E4A63', '#4B5A78', '#5E6386', '#776A89', '#93708A', '#B07675', '#C9815A', '#DD9142', '#EBA636', '#F6C35C']
const total = week.buckets.reduce((a, b) => a + b, 0)
const peak = Math.max(...week.buckets)

// Hopeflo's own names for the settings (its slider's labels).
function settingName(v) {
  if (v === 0) return 'The full picture'
  if (v <= 30) return 'Includes the heavy news'
  if (v <= 50) return 'Balanced, leaning hopeful'
  if (v <= 70) return 'Hopeful'
  return 'Most uplifting only'
}

// New visitors start at 40, as on the site.
const level = ref(40)
const step = computed(() => Math.round(level.value / 10))
const showing = computed(() => week.buckets.slice(step.value).reduce((a, b) => a + b, 0))
const label = computed(() => settingName(level.value))
const chipColor = computed(() => RAMP[Math.min(step.value, RAMP.length - 1)])
const valueText = computed(() =>
  level.value === 0 ? 'The full picture: every story' : `${label.value}: stories scored ${level.value} or more`)
const fmt = n => n.toLocaleString('en-US')
// Bar heights as on the site: share of the tallest band, with a visible floor.
const barHeight = n => `${n === 0 ? 2 : Math.max(5, (n / peak) * 100)}%`

const facts = [
  { stage: 'Sources', tech: 'Checked every hour' },
  { stage: 'Scoring', tech: 'AI, 0 to 100 a story' },
  { stage: 'Built on', tech: 'Next.js + Supabase' },
]
</script>

<template>
  <article
    class="group relative overflow-hidden rounded-2xl border border-zinc-800 hover:border-zinc-700 bg-[#0c0b0a] transition-colors duration-300">

    <!-- Warm glow, Hopeflo's sun -->
    <div aria-hidden="true"
      class="pointer-events-none absolute -top-32 -right-24 h-96 w-96 rounded-full bg-hopeflo/10 blur-3xl transition-opacity duration-500 opacity-70 group-hover:opacity-100" />

    <div class="relative grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10"
      :class="compact ? 'p-5 sm:p-7 lg:px-10 lg:py-7 lg:items-center' : 'p-5 sm:p-8 lg:p-10'">

      <!-- ── Left: pitch ─────────────────────────────────────── -->
      <div class="lg:col-span-7 flex flex-col">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2" :class="compact ? 'mb-4' : 'mb-6'">
          <span class="inline-flex items-center gap-1.5 text-sm tracking-tight">
            <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" class="text-hopeflo">
              <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />
              <path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" />
            </svg>
            <span><span class="font-semibold text-zinc-100">hope</span><span class="text-zinc-400">flo</span></span>
          </span>
          <span class="text-xs text-zinc-500">by Synthemo</span>
          <span class="text-[11px] px-2 py-0.5 rounded-full bg-hopeflo/10 text-hopeflo-hover border border-hopeflo/25">
            Live
          </span>
        </div>

        <component :is="props.headingTag"
          class="font-hopeflo font-normal leading-[1.05] text-zinc-100"
          :class="compact ? 'text-3xl sm:text-[2.5rem]' : 'text-4xl sm:text-5xl'">
          All the news,
          <em class="text-hopeflo-hover">as hopeful as you want it.</em>
        </component>

        <p v-if="compact" class="mt-3 text-sm sm:text-[15px] text-zinc-400 leading-relaxed max-w-xl">
          A news reader where you set how much hope your news has. AI scores every story from 0 (heavy) to
          100 (uplifting), and one slider sets the lowest score your feed shows.
        </p>
        <p v-else class="mt-5 text-sm sm:text-[15px] text-zinc-400 leading-relaxed max-w-lg">
          A news reader where you set how much hope your news has. It gathers stories on every topic from
          trusted sources each hour, AI scores each one from 0 (heavy) to 100 (uplifting), and one slider sets
          the lowest score your feed shows. Nothing is gone for good: move the slider back and every story is
          there again.
        </p>

        <ol v-if="!compact" class="mt-7 grid grid-cols-3 gap-3 max-w-lg" aria-label="How Hopeflo works">
          <li v-for="(fact, i) in facts" :key="fact.stage" class="relative">
            <div class="h-px mb-3 bg-gradient-to-r"
              :class="i === 0 ? 'from-hopeflo/80 to-zinc-800' : 'from-zinc-700 to-zinc-800'" />
            <p class="text-[10px] uppercase tracking-widest text-zinc-500 mb-1">{{ fact.stage }}</p>
            <p class="text-xs text-zinc-300 leading-snug">{{ fact.tech }}</p>
          </li>
        </ol>

        <div class="flex flex-wrap items-center gap-3" :class="compact ? 'mt-5' : 'mt-8 lg:mt-auto lg:pt-8'">
          <a :href="SITE" target="_blank" rel="noopener noreferrer"
            class="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-md bg-hopeflo hover:bg-hopeflo-hover text-zinc-950 text-sm font-semibold transition-colors">
            Open Hopeflo
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="7" y1="17" x2="17" y2="7" /><polyline points="7 7 17 7 17 17" />
            </svg>
          </a>
          <a v-if="!compact" :href="`${SITE}/trust`" target="_blank" rel="noopener noreferrer"
            class="inline-flex items-center px-5 py-2.5 rounded-md border border-zinc-700 hover:border-zinc-500 text-zinc-200 hover:text-white text-sm font-semibold transition-colors">
            How scoring works
          </a>
        </div>
      </div>

      <!-- ── Right: the Hopeflo Slider on a real week ────────── -->
      <div class="lg:col-span-5">
        <div class="h-full rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 sm:p-5 flex flex-col"
          role="group" :aria-labelledby="`${uid}-label`">
          <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2" :class="compact ? 'mb-3' : 'mb-4'">
            <label :id="`${uid}-label`" :for="`${uid}-range`"
              class="text-[10px] uppercase tracking-widest text-zinc-400">Hopeflo Slider</label>
            <span class="inline-flex h-6 items-center rounded-full border px-2.5 text-[11px] font-medium text-zinc-200 transition-colors duration-200"
              :style="{ borderColor: chipColor }">{{ label }}</span>
          </div>

          <!-- The week's stories by score: bands below the setting dim out -->
          <div aria-hidden="true" class="flex items-end gap-1 sm:gap-1.5" :class="compact ? 'h-12' : 'flex-1 min-h-[5rem] sm:min-h-[6rem]'">
            <div v-for="(n, i) in week.buckets" :key="i"
              class="flex-1 rounded-t-[4px] rounded-b-[1px] transition-opacity duration-200"
              :class="i >= step ? 'opacity-100' : 'opacity-20'"
              :style="{ height: barHeight(n), backgroundColor: RAMP[i] }" />
          </div>

          <input :id="`${uid}-range`" v-model.number="level" type="range" min="0" max="100" step="10"
            class="hf-range mt-3" :aria-valuetext="valueText" :aria-describedby="`${uid}-effect`">
          <div aria-hidden="true" class="mt-2 flex justify-between text-[11px] font-medium text-zinc-400">
            <span>&larr; Full picture</span>
            <span>Most uplifting &rarr;</span>
          </div>

          <div :class="compact ? 'pt-3' : 'pt-4'">
            <div :class="compact ? '' : 'border-t border-zinc-800 pt-3'">
              <p :id="`${uid}-effect`" aria-live="polite" class="text-[13px] text-zinc-200">
                <template v-if="level === 0">Showing all <span class="tabular-nums">{{ fmt(total) }}</span> stories from the week.</template>
                <template v-else>Showing <strong class="font-semibold tabular-nums">{{ fmt(showing) }}</strong> of
                  <span class="tabular-nums">{{ fmt(total) }}</span> stories from the week.</template>
              </p>
              <p class="mt-1 text-xs text-zinc-500 leading-relaxed">
                A real week on Hopeflo, the seven days to {{ week.through }}.<template v-if="!compact"> Every topic
                  stays in at every setting.</template>
              </p>
            </div>
          </div>
        </div>
      </div>

    </div>
  </article>
</template>

<style scoped>
/* The slider's track is Hopeflo's dusk-to-sun ramp. */
.hf-range {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 22px;
  background: transparent;
  cursor: pointer;
}
.hf-range::-webkit-slider-runnable-track {
  height: 5px;
  border-radius: 9999px;
  background: linear-gradient(90deg, #3E4A63 0%, #93708A 40%, #C9815A 62%, #EBA636 85%, #F6C35C 100%);
}
.hf-range::-moz-range-track {
  height: 5px;
  border-radius: 9999px;
  background: linear-gradient(90deg, #3E4A63 0%, #93708A 40%, #C9815A 62%, #EBA636 85%, #F6C35C 100%);
}
.hf-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 20px;
  height: 20px;
  margin-top: -7.5px;
  border-radius: 9999px;
  background: #17160f;
  border: 4px solid #fafaf9;
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.5), 0 0 14px rgba(235, 166, 54, 0.45);
}
.hf-range::-moz-range-thumb {
  width: 12px;
  height: 12px;
  border-radius: 9999px;
  background: #17160f;
  border: 4px solid #fafaf9;
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.5), 0 0 14px rgba(235, 166, 54, 0.45);
}
.hf-range:focus { outline: none; }
.hf-range:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 3px rgba(246, 195, 92, 0.6); }
.hf-range:focus-visible::-moz-range-thumb { box-shadow: 0 0 0 3px rgba(246, 195, 92, 0.6); }
</style>
