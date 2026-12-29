<!-- pages/dimensional-neri.vue -->
<!-- Feature page for Dimensional Neri, the film series and browser game at
     dimensionalneri.synthemo.com. It wears the series' look (Newsreader, a dark
     reef palette), and keeps the series' two colour rules: orange belongs to Neri
     alone, in the pictures, and aqua marks only the way into the water. -->
<script setup>
import {
  NERI_MAKING, NERI_PLAY, NERI_SITE, neriClip, neriCount, neriStill,
} from '~/config/dimensionalNeri.mjs'

definePageMeta({ bleed: true })

const Count = neriCount[0].toUpperCase() + neriCount.slice(1)

useSeoMeta({
  title: 'Dimensional Neri: a film series you can swim into',
  description: `${Count} short AI-made films about a diver whose sea breaks a different law each time, and a browser game where you swim as her. How the films, the crossing and the 20,000-fish sea work.`,
  ogTitle: 'Dimensional Neri: a film series you can swim into',
  ogDescription: `${Count} short films, one sea, and a browser game where you swim as the diver in them.`,
  ogImage: neriStill('hero-wide', 1200).replace('f_auto', 'f_jpg'),
  ogType: 'website',
  twitterCard: 'summary_large_image',
})

// Each checked against the site's own code or a running copy of the game.
const workings = [
  { title: 'The shoal', text: 'The fish are simulated in WebAssembly, split across worker threads that share memory, at a steady 30 steps a second. The picture glides between steps and never waits for one.' },
  { title: 'The ink', text: 'three.js draws the reef in 3D. A chain of shader passes then simplifies it into flat washes, finds the edges and inks them, so the film’s sea becomes a drawing you can move through.' },
  { title: 'The crossing', text: 'On the site, scrolling moves the playhead of the ring shot. On its last frame the game’s sea appears inside the ring, and the ring opens over the whole page.' },
  { title: 'The first screen', text: 'The opening film runs through a WebGL shader. Rings spread where your pointer passes, and the colours part at their edges. Without WebGL, the plain film plays.' },
  { title: 'The sound', text: 'Layers rise and fall with her depth, her speed and how still she is. The sea sounds different from behind her than it does from inside her mask.' },
  { title: 'The frame rate', text: 'If frames start to run late, the game draws fewer pixels, and adds them back when there is room. A phone gets the films and none of the game’s 18 MB.' },
]
</script>

<template>
  <div class="neri bg-neri-deep text-neri-silver">

    <!-- ── Opening ───────────────────────────────────────────── -->
    <section class="relative isolate flex h-[100svh] min-h-[600px] max-h-[1100px] items-end overflow-hidden">
      <AmbientVideo class="-z-10" eager media-class="object-[46%_40%]"
        :src="neriClip('hero-wide', 1920)" :poster="neriStill('hero-wide', 1920)"
        :tall-src="neriClip('hero-tall', 720)" :tall-poster="neriStill('hero-tall', 720)"
        alt="Neri drifts beside a limestone ledge, with her reflection moving in its own time" />
      <div aria-hidden="true" class="hero-shade absolute inset-0 -z-10" />
      <div class="wrap pb-12 sm:pb-16">
        <h1 class="title font-serif font-extralight text-white">Dimensional<br>Neri</h1>
        <p class="mt-6 max-w-md text-lg leading-relaxed text-white/90">
          {{ Count }} short films about a diver whose sea won’t obey its own laws, and a game where you swim as her.
        </p>
        <div class="mt-7 flex flex-wrap gap-3">
          <a :href="NERI_PLAY" target="_blank" rel="noopener" class="neri-btn neri-btn-dive desk">Dive in</a>
          <a href="#films" class="neri-btn neri-btn-quiet">Watch the films</a>
        </div>
      </div>
    </section>

    <!-- ── The idea, and the ring ────────────────────────────── -->
    <section class="reef-to-deep py-20 sm:py-32">
      <div class="wrap">
        <div class="mb-10 sm:mb-14 grid gap-6 lg:grid-cols-12 lg:gap-14 lg:items-end">
          <h2 class="heading lg:col-span-7">One moment, filmed and drawn.</h2>
          <div class="lg:col-span-5 space-y-4 text-neri-soft leading-relaxed">
            <p>
              Dimensional Neri is a series you can step into. The films look photographed; the game is drawn in ink.
              They meet in Episode 5, where Neri swims up to a ring of light.
            </p>
            <p>She holds the same place in both pictures, so only her world changes. Move the ring to look through it.</p>
          </div>
        </div>
        <NeriLens />
      </div>
    </section>

    <!-- ── The films ─────────────────────────────────────────── -->
    <section id="films" class="scroll-mt-16 pb-20 sm:pb-28">
      <div class="wrap mb-10 grid gap-6 lg:grid-cols-12 lg:gap-14 lg:items-end">
        <h2 class="heading lg:col-span-7">In every film, the sea breaks a different law.</h2>
        <p class="lg:col-span-5 text-neri-soft leading-relaxed">
          Light gains weight. A bubble refuses to rise. Neri says one line in each, and what an episode leaves behind,
          the next one picks up. Most run under a minute.
        </p>
      </div>
      <NeriFilms />
    </section>

    <!-- ── The game ──────────────────────────────────────────── -->
    <section class="relative isolate flex min-h-[min(100svh,60rem)] items-end overflow-hidden bg-[#010508]">
      <AmbientVideo class="-z-10" :src="neriClip('giant', 1600)" :poster="neriStill('giant', 1600)"
        alt="From the game: a huge gold and crimson creature unfolds its ribbons around Neri in black water" />
      <div aria-hidden="true" class="wide-shade absolute inset-0 -z-10" />
      <div class="wrap grid gap-6 pb-14 pt-[46vh] sm:pb-20 lg:grid-cols-12 lg:gap-14 lg:items-end">
        <h2 class="heading heading-xl text-white lg:col-span-7">Hold still, and it comes to her.</h2>
        <p class="lg:col-span-5 text-[#d2e3e6] leading-relaxed">
          The game turns on one idea: whatever Neri chases slips away, and whatever she waits for comes. Let go of the
          keys and the fish close in, a shell lifts out of the sand into her hand, and past the ledge a giant folds
          around her without ever taking hold. One hard kick and it’s gone.
        </p>
      </div>
    </section>

    <section class="above py-20 sm:py-32">
      <div class="wrap"><NeriSurface /></div>
    </section>

    <!-- ── How it works ──────────────────────────────────────── -->
    <section class="bg-neri-reef pb-20 sm:pb-28">
      <div class="relative isolate flex min-h-[70svh] items-end overflow-hidden">
        <AmbientVideo class="-z-10" :src="neriClip('reef', 1600)" :poster="neriStill('reef', 1600)"
          alt="From the game: Neri, drawn in blue ink, swims over the reef beneath thousands of silver fish" />
        <div aria-hidden="true" class="reef-shade absolute inset-0 -z-10" />
        <div class="wrap pb-10">
          <h2 class="heading heading-xl text-white">20,000 fish, in a browser tab.</h2>
        </div>
      </div>
      <div class="wrap">
        <dl class="grid gap-x-14 gap-y-10 pt-6 sm:grid-cols-2 lg:grid-cols-3">
          <div v-for="w in workings" :key="w.title">
            <dt class="font-serif font-light text-[1.7rem] leading-tight">{{ w.title }}</dt>
            <dd class="mt-2 text-[15px] leading-relaxed text-neri-soft">{{ w.text }}</dd>
          </div>
        </dl>
      </div>
    </section>

    <!-- ── How the films are made, and the way in ────────────── -->
    <section class="bg-gradient-to-b from-neri-reef to-neri-deep pb-24 sm:pb-36">
      <div class="wrap grid gap-14 pt-8 sm:pt-12 lg:grid-cols-2">
        <div>
          <h2 class="heading">The films are made in Fluxion.</h2>
          <p class="mt-6 max-w-lg text-neri-soft leading-relaxed">
            Fluxion is the AI video studio I built. It keeps Neri, her reef and the rules of the series in one record,
            so she stays herself from film to film. Episodes 1 to 4 were written by hand; Episode 5 was the first
            written with its series agent. The films, voices and music are made with AI.
          </p>
          <a :href="NERI_MAKING" target="_blank" rel="noopener" class="neri-btn neri-btn-quiet mt-7">See how an episode is made</a>
        </div>
        <div>
          <h2 class="heading">Now swim as her.</h2>
          <p class="desk mt-6 max-w-lg text-neri-soft leading-relaxed">
            Nothing to install. You’ll need a computer with a keyboard and mouse. Sound on.
          </p>
          <p class="phone mt-6 max-w-lg text-neri-soft leading-relaxed">
            The game needs a computer with a keyboard and mouse, so open this page there when you can. The series’ own
            site works here.
          </p>
          <div class="mt-7 flex flex-wrap gap-3">
            <a :href="NERI_PLAY" target="_blank" rel="noopener" class="neri-btn neri-btn-dive desk">Dive in</a>
            <a :href="NERI_SITE" target="_blank" rel="noopener" class="neri-btn neri-btn-quiet">Visit the site</a>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.wrap { width: 100%; max-width: 80rem; margin-inline: auto; padding-inline: 1.5rem; }
.title {
  font-size: clamp(3.6rem, 10vw, 9.25rem);
  line-height: 0.86;
  letter-spacing: -0.035em;
  /* the series' title: its colours a little out of step */
  text-shadow: 0.022em 0 0.01em #ff5a6a66, -0.022em 0 0.01em #3fa9ff88, 0 0 0.5em #02101866;
}
.heading {
  font-family: Newsreader, Georgia, serif;
  font-weight: 300;
  font-size: clamp(2.25rem, 4.6vw, 4rem);
  line-height: 1.04;
  letter-spacing: -0.015em;
  text-wrap: balance;
}
.heading-xl { font-weight: 200; font-size: clamp(2.6rem, 6.2vw, 5.6rem); }
.hero-shade {
  background:
    linear-gradient(#02101899, transparent 18%),
    linear-gradient(transparent 55%, #06253099 84%, #062530),
    linear-gradient(75deg, #021018b3, transparent 50%);
}
.reef-to-deep { background: linear-gradient(#062530, #02070c); }
.wide-shade { background: linear-gradient(#02070c, transparent 24%), linear-gradient(transparent 40%, #010508e0 85%, #010508); }
.above { background: linear-gradient(#010508, #0b0a2c 45%, #0b0a2c 65%, #062530); }
.reef-shade { background: linear-gradient(#062530, transparent 26%), linear-gradient(transparent 45%, #062530); }
@media (max-width: 1023px) {
  .wide-shade { background: linear-gradient(#02070c, transparent 20%), linear-gradient(transparent 25%, #010508d9 55%, #010508); }
}
/* The game needs a keyboard and mouse, so a touch screen isn't sent to it. */
.phone { display: none; }
@media (hover: none) and (pointer: coarse) {
  .phone { display: block; }
  .desk { display: none; }
}
</style>
