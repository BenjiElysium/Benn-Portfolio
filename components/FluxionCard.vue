<!-- components/FluxionCard.vue -->
<!-- Featured card for Fluxion (app.synthemo.com). Like NorthlineCard it carries
     the product's own brand (near-black, Newsreader serif, aqua accent) rather
     than the site's indigo. The right panel walks the agent's path from one line
     to a posted episode, beside a real episode it wrote. -->
<script setup>
const props = defineProps({
  // Heading level for the headline, so the card fits each page's outline.
  headingTag: { type: String, default: 'h3' },
})

const SITE = 'https://app.synthemo.com'

// A real episode from Fluxion's public series pages (src/lib/series-showcase.ts
// in Synthemo-app): proposed and written by the series agent, frames and clips
// rendered and picked by hand. Figures are the credits charged; keep them in
// step with that file rather than rounding or inventing.
const episode = {
  series: 'Calico Labyrinth',
  n: 4,
  title: 'Selene, The City That Keeps Its Shadows Underneath',
  href: `${SITE}/series/calico-labyrinth#ep-4`,
  poster: 'https://res.cloudinary.com/doj03xgr2/video/upload/so_20,f_auto,q_auto,w_360/synthemo-web/series/calico-ep4-selene.jpg',
  agentCredits: '3,090',
  agentUsd: '$0.31',
  cutCredits: '43,860',
  cutUsd: '$4.39',
}

// What the agent does at each stage, in the app's own labels, each with a
// detail from the episode above.
const stages = [
  {
    key: 'story', label: 'Story',
    does: 'Type one line or paste a script and press Plan it. The storyboard fills in shot by shot: a cast, a look and a shot list from a premise.',
    from: 'Premise: an emperor who owns every city, and a traveler who describes them.',
  },
  {
    key: 'series', label: 'Series',
    does: 'A series locks its cast, places, look and rules, so every episode is made from the same record instead of a fresh prompt.',
    from: 'Rule, Always: “Always use handheld camera shots and avoid push-ins.”',
  },
  {
    key: 'episode', label: 'Episodes',
    does: 'The agent proposes the next episode as a treatment, writes it, and checks it against the series. Fix a shot from a note, with Undo.',
    from: 'Line: “In Selene the ground is only what the shadows have set down, and they are all waiting underneath.”',
  },
  {
    key: 'edit', label: 'Edits',
    does: 'It suggests how each shot joins the next and where the music goes, then applies the cut. Music is priced first: nothing is charged until you press Go.',
    from: 'The cut: 8 clips and 4 music tracks, 46 seconds.',
  },
  {
    key: 'posts', label: 'Posts',
    does: 'Once the episode is exported it writes a post for each platform, with the series’ credit line and hashtags. Nothing is posted for you.',
    from: 'Credit line: “Inspired by Italo Calvino’s Invisible Cities.”',
  },
]

const pipeline = [
  { stage: 'Writing', tech: 'Claude + GPT' },
  { stage: 'Pictures', tech: 'Replicate + LTX on Modal' },
  { stage: 'Sound', tech: 'ElevenLabs Music' },
]

const activeIndex = ref(0)
const active = computed(() => stages[activeIndex.value])

// ── Auto-rotation ───────────────────────────────────────────────
// Steps through the stages while the card is on screen. Pauses on hover/focus
// and stops for good once the visitor picks one, so it never fights them.
const root = ref(null)
const hovering = ref(false)
const inView = ref(false)
const userPicked = ref(false)
let timer = null
let observer = null

function pick(i) {
  userPicked.value = true
  activeIndex.value = i
}

onMounted(() => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  observer = new IntersectionObserver(([entry]) => { inView.value = entry.isIntersecting }, { threshold: 0.3 })
  if (root.value) observer.observe(root.value)
  timer = setInterval(() => {
    if (hovering.value || userPicked.value || !inView.value) return
    activeIndex.value = (activeIndex.value + 1) % stages.length
  }, 5000)
})
onUnmounted(() => {
  clearInterval(timer)
  observer?.disconnect()
})
</script>

<template>
  <article
    ref="root"
    class="group relative overflow-hidden rounded-2xl border border-zinc-800 hover:border-zinc-700 bg-[#0a0a0c] transition-colors duration-300"
    @mouseenter="hovering = true"
    @mouseleave="hovering = false"
    @focusin="hovering = true"
    @focusout="hovering = false">

    <!-- Cool glow, Fluxion's accent -->
    <div aria-hidden="true"
      class="pointer-events-none absolute -top-32 -right-24 h-96 w-96 rounded-full bg-fluxion/10 blur-3xl transition-opacity duration-500 opacity-70 group-hover:opacity-100" />

    <div class="relative grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 p-5 sm:p-8 lg:p-10">

      <!-- ── Left: pitch ─────────────────────────────────────── -->
      <div class="lg:col-span-7 flex flex-col">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2 mb-6">
          <span class="text-sm font-semibold tracking-tight text-zinc-100">Fluxion</span>
          <span class="text-xs text-zinc-500">by Synthemo</span>
          <span class="text-[11px] px-2 py-0.5 rounded-full bg-fluxion/10 text-fluxion-hover border border-fluxion/25">
            Live
          </span>
        </div>

        <component :is="props.headingTag"
          class="font-serif font-normal text-3xl sm:text-4xl leading-[1.1] text-zinc-100">
          It plans, checks and cuts.<br>
          <em class="text-fluxion-hover">You make the pictures.</em>
        </component>

        <p class="mt-5 text-sm sm:text-[15px] text-zinc-400 leading-relaxed max-w-lg">
          An AI image and video studio with an agent built in. From one line it plans a story or a series,
          writes each episode against the series’ own cast and rules, suggests the cut and the music, and
          writes the posts. It shows you the price before anything is spent, and it never renders a frame:
          picking takes stays with you.
        </p>

        <!-- What runs underneath -->
        <ol class="mt-7 grid grid-cols-3 gap-3 max-w-lg" aria-label="What Fluxion runs on">
          <li v-for="(step, i) in pipeline" :key="step.stage" class="relative">
            <div class="h-px mb-3 bg-gradient-to-r"
              :class="i === 0 ? 'from-fluxion/80 to-zinc-800' : 'from-zinc-700 to-zinc-800'" />
            <p class="text-[10px] uppercase tracking-widest text-zinc-500 mb-1">{{ step.stage }}</p>
            <p class="text-xs text-zinc-300 leading-snug">{{ step.tech }}</p>
          </li>
        </ol>

        <div class="mt-8 lg:mt-auto lg:pt-8 flex flex-wrap items-center gap-3">
          <a :href="SITE" target="_blank" rel="noopener noreferrer"
            class="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-md bg-fluxion hover:bg-fluxion-hover text-zinc-950 text-sm font-semibold transition-colors">
            Open Fluxion
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="7" y1="17" x2="17" y2="7" /><polyline points="7 7 17 7 17 17" />
            </svg>
          </a>
          <a :href="`${SITE}/agents`" target="_blank" rel="noopener noreferrer"
            class="inline-flex items-center px-5 py-2.5 rounded-md border border-zinc-700 hover:border-zinc-500 text-zinc-200 hover:text-white text-sm font-semibold transition-colors">
            Use it from Claude or ChatGPT
          </a>
        </div>
      </div>

      <!-- ── Right: one line to a posted episode ─────────────── -->
      <div class="lg:col-span-5">
        <div class="h-full rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 sm:p-5 flex flex-col">
          <div class="flex items-baseline justify-between mb-4">
            <p class="text-[10px] uppercase tracking-widest text-zinc-400">One line to a posted episode</p>
            <p class="text-[10px] uppercase tracking-widest text-zinc-500">The agent</p>
          </div>

          <!-- Stage picker: five equal columns so the row never wraps -->
          <div class="grid grid-cols-5 gap-1.5 mb-5" role="group" aria-label="What the agent does at each stage">
            <button
              v-for="(s, i) in stages"
              :key="s.key"
              type="button"
              :aria-pressed="i === activeIndex"
              class="group/stage pt-2 pb-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-fluxion-hover rounded-sm"
              @click="pick(i)">
              <span class="block h-0.5 rounded-full mb-2 transition-colors duration-300"
                :class="i <= activeIndex ? 'bg-fluxion' : 'bg-zinc-800 group-hover/stage:bg-zinc-600'" />
              <span class="block text-[10px] sm:text-[11px] tracking-tight transition-colors duration-200"
                :class="i === activeIndex ? 'text-zinc-100 font-medium' : 'text-zinc-500 group-hover/stage:text-zinc-300'">
                {{ s.label }}
              </span>
            </button>
          </div>

          <div class="flex-1 flex gap-4">
            <!-- The episode's film: opens it on Fluxion's public series page -->
            <a :href="episode.href" target="_blank" rel="noopener noreferrer"
              :aria-label="`Watch ${episode.series}, episode ${episode.n}, on Fluxion`"
              class="group/film relative shrink-0 w-24 sm:w-28 self-start overflow-hidden rounded-lg border border-zinc-800 hover:border-zinc-600 transition-colors">
              <img :src="episode.poster" alt="" width="112" height="199" loading="lazy"
                class="block w-full aspect-[9/16] object-cover" />
              <span class="absolute inset-0 flex items-center justify-center bg-black/20 group-hover/film:bg-black/0 transition-colors">
                <span class="flex h-8 w-8 items-center justify-center rounded-full bg-black/55 backdrop-blur-sm text-white">
                  <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <polygon points="6 4 20 12 6 20 6 4" />
                  </svg>
                </span>
              </span>
            </a>

            <div class="min-w-0 flex-1 flex flex-col">
              <Transition name="fx-fade" mode="out-in">
                <div :key="active.key" class="min-h-[10.5rem] sm:min-h-[9.5rem]">
                  <p class="font-serif text-xl text-zinc-100 mb-1.5">{{ active.label }}</p>
                  <p class="text-[13px] text-zinc-300 leading-relaxed">{{ active.does }}</p>
                  <p class="mt-2.5 text-xs text-zinc-500 leading-relaxed">{{ active.from }}</p>
                </div>
              </Transition>
            </div>
          </div>

          <!-- What the episode cost, as charged -->
          <div class="mt-5 pt-4 border-t border-zinc-800">
            <p class="text-xs text-zinc-400 leading-relaxed">
              <span class="text-zinc-200">{{ episode.series }}, episode {{ episode.n }}.</span>
              The agent proposed and wrote it for {{ episode.agentCredits }} credits ({{ episode.agentUsd }}).
              The finished cut cost {{ episode.cutCredits }} credits ({{ episode.cutUsd }}) as charged,
              every frame and clip rendered and picked by hand.
            </p>
          </div>
        </div>
      </div>

    </div>
  </article>
</template>

<style scoped>
.fx-fade-enter-active,
.fx-fade-leave-active {
  transition: opacity 0.25s ease, transform 0.25s ease;
}
.fx-fade-enter-from {
  opacity: 0;
  transform: translateY(4px);
}
.fx-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
@media (prefers-reduced-motion: reduce) {
  .fx-fade-enter-active,
  .fx-fade-leave-active {
    transition: none;
  }
}
</style>
