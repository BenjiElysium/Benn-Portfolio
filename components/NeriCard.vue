<!-- components/NeriCard.vue -->
<!-- Featured card for Dimensional Neri, the film series and browser game. The
     other featured cards pair a pitch with a panel; this one is a picture, so it
     is one: the series' opening film, with the way to its site and the way into
     the game. Carries the series' look rather than the site's indigo. The copy
     gives no episode count, because a new film goes out most weeks. -->
<script setup>
const SITE = 'https://dimensionalneri.synthemo.com'

// The site's opening film, mirrored to Cloudinary
const CLOUD = 'https://res.cloudinary.com/doj03xgr2/video/upload'
const clip = (name, width) => `${CLOUD}/q_auto,w_${width}/Dimensional-Neri/${name}.mp4`
const still = (name, width) => `${CLOUD}/so_0,f_auto,q_auto,w_${width}/Dimensional-Neri/${name}.jpg`

const props = defineProps({
  // Heading level for the headline, so the card fits each page's outline.
  headingTag: { type: String, default: 'h3' },
})
</script>

<template>
  <article class="relative isolate flex min-h-[34rem] sm:min-h-[30rem] items-end overflow-hidden rounded-2xl border border-zinc-800 hover:border-zinc-700 bg-neri-deep transition-colors duration-300">
    <AmbientVideo class="-z-10" media-class="object-[46%_30%]"
      :src="clip('hero-wide', 1280)" :poster="still('hero-wide', 1280)"
      :tall-src="clip('hero-tall', 720)" :tall-poster="still('hero-tall', 720)" />
    <div aria-hidden="true" class="shade absolute inset-0 -z-10" />

    <div class="p-5 sm:p-8 lg:p-10">
      <p class="flex flex-wrap items-center gap-x-3 gap-y-2 mb-4 text-sm">
        <span class="font-semibold tracking-tight text-white">Dimensional Neri</span>
        <span class="text-xs text-neri-soft">by Synthemo</span>
      </p>
      <component :is="props.headingTag"
        class="font-serif font-light text-4xl sm:text-5xl leading-[1.04] tracking-tight text-white max-w-lg">
        Watch the series. Then swim into it.
      </component>
      <p class="mt-4 max-w-md text-sm sm:text-[15px] leading-relaxed text-[#d2e3e6]">
        Short AI-made films about a diver whose sea keeps changing its laws, and a 3D game, drawn in ink, where you are
        the diver. Thousands of fish, simulated live in your browser.
      </p>
      <div class="mt-6 flex flex-wrap items-center gap-3">
        <a :href="SITE" target="_blank" rel="noopener noreferrer"
          class="inline-flex items-center px-5 py-2.5 rounded-md bg-white hover:bg-zinc-200 text-zinc-950 text-sm font-semibold transition-colors">
          Watch the series
        </a>
        <a :href="`${SITE}/play/`" target="_blank" rel="noopener noreferrer"
          class="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-md bg-neri hover:bg-neri-hover text-zinc-950 text-sm font-semibold transition-colors">
          Dive in
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <line x1="7" y1="17" x2="17" y2="7" /><polyline points="7 7 17 7 17 17" />
          </svg>
        </a>
      </div>
    </div>
  </article>
</template>

<style scoped>
.shade {
  background:
    linear-gradient(transparent 30%, #02070ccc 85%, #02070ce6),
    linear-gradient(75deg, #02070ccc, transparent 60%);
}
</style>
