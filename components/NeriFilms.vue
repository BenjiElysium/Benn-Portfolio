<!-- components/NeriFilms.vue -->
<!-- Every Dimensional Neri film as a strip of posters, each opening in a player. -->
<script setup>
import { neriEpisodes, neriFilm, neriImage, neriTime } from '~/config/dimensionalNeri.mjs'

const dialog = ref(null)
const film = ref(null)
const index = ref(0)
const current = computed(() => neriEpisodes[index.value])
const hasNext = computed(() => index.value < neriEpisodes.length - 1)

function show(i) {
  index.value = i
  if (!dialog.value.open) dialog.value.showModal()
  // Set here, inside the click, so the browser lets it play with sound.
  film.value.poster = neriImage(`ep${i + 1}`, 720)
  film.value.src = neriFilm(i + 1)
  film.value.play().catch(() => {})
}
function stop() {
  film.value.pause()
  film.value.removeAttribute('src')
  film.value.load()
}
</script>

<template>
  <div>
    <ol class="strip">
      <li v-for="(ep, i) in neriEpisodes" :key="ep.n" class="shrink-0 snap-start w-[62vw] max-w-[16rem] sm:w-60">
        <button type="button" class="group block w-full text-left focus:outline-none" @click="show(i)">
          <span class="relative block aspect-[9/16] overflow-hidden rounded bg-neri-deep group-focus-visible:ring-2 group-focus-visible:ring-white group-focus-visible:ring-offset-4 group-focus-visible:ring-offset-neri-deep">
            <img :src="neriImage(`ep${ep.n}`, 520)" alt="" width="520" height="924" loading="lazy"
              class="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04] motion-reduce:transition-none motion-reduce:transform-none">
            <span aria-hidden="true" class="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-[#020c14]/90 to-transparent" />
            <span class="absolute inset-x-4 bottom-4 font-serif italic font-light text-2xl leading-[1.15] text-white">“{{ ep.line }}”</span>
          </span>
          <span class="mt-4 block text-sm text-neri-soft"><span class="sr-only">Watch </span>Episode {{ ep.n }}, {{ neriTime(ep.seconds) }}</span>
          <span class="mt-1 block font-serif font-light text-2xl leading-tight text-neri-silver">{{ ep.title }}</span>
          <span class="mt-2 block text-sm leading-relaxed text-neri-soft">{{ ep.about }}</span>
        </button>
      </li>
    </ol>

    <dialog ref="dialog" class="player" aria-labelledby="neri-film-title" @close="stop" @click.self="dialog.close()">
      <div class="player-body">
        <video ref="film" controls playsinline preload="none" class="player-film" @ended="hasNext && show(index + 1)" />
        <div class="player-words">
          <p class="text-sm text-neri-soft">Episode {{ current.n }} of {{ neriEpisodes.length }}, {{ neriTime(current.seconds) }}</p>
          <h3 id="neri-film-title" class="mt-1 font-serif font-light text-3xl sm:text-5xl leading-[1.05] text-white">{{ current.title }}</h3>
          <p class="mt-4 max-w-sm text-[15px] leading-relaxed text-neri-soft max-sm:hidden">{{ current.about }}</p>
          <div class="mt-5 sm:mt-7 flex flex-wrap gap-3">
            <button type="button" class="neri-btn neri-btn-quiet" :disabled="index === 0" @click="show(index - 1)">Previous</button>
            <button type="button" class="neri-btn neri-btn-quiet" :disabled="!hasNext" @click="show(index + 1)">Next</button>
            <button type="button" class="neri-btn neri-btn-quiet" @click="dialog.close()">Close</button>
          </div>
        </div>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
/* The strip runs off both edges of the screen but starts on the page's margin. */
.strip {
  --gut: max(1.5rem, calc((100vw - 80rem) / 2 + 1.5rem));
  display: flex;
  gap: 1.25rem;
  overflow-x: auto;
  scroll-snap-type: x proximity;
  scroll-padding-inline: var(--gut);
  padding: 0.5rem var(--gut) 1.5rem;
  scrollbar-width: thin;
  scrollbar-color: #dcebec55 transparent;
}
.player {
  width: 100vw;
  height: 100dvh;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: #010508;
  color: #dcebec;
  overflow: auto;
}
.player-body {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: clamp(1.5rem, 5vw, 5rem);
  min-height: 100%;
  padding: 1.25rem;
  pointer-events: none; /* so a click beside the film closes the player */
}
.player-body > * { pointer-events: auto; }
.player-film {
  height: calc(100dvh - 2.5rem);
  max-width: 100%;
  aspect-ratio: 9 / 16;
  background: #000;
  border-radius: 4px;
}
.player-words { flex: 0 1 26rem; }
@media (max-width: 767px) {
  .player-body { flex-direction: column; }
  .player-film { height: min(64dvh, 150vw); }
  .player-words { flex: none; width: 100%; }
}
</style>
