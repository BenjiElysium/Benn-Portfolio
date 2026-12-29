<!-- components/NeriLens.vue -->
<!-- The same moment twice: the last frame of the ring shot in Episode 5, and the
     game's ink version of it, seen through a ring that follows the pointer. Both
     pictures hold Neri in the same place, so she changes and doesn't move. At rest
     the ring sits exactly on the ring in the film, as it does on the series' site. -->
<script setup>
import { neriClip, neriStill } from '~/config/dimensionalNeri.mjs'

// Where the film's ring is on that frame, as fractions of the film's height
// (measured on the site: x is from the middle, y from the top, r is the radius).
const RING = { x: -0.018, y: 0.339, r: 0.246 }
const LAST_FRAME = 4.83

const stage = ref(null)
const ink = ref(null)
const open = ref(false)
// Until the script has measured the stage, the CSS below places the ring.
const ring = ref(null)

let at = null, to = null, home = null, reach = 0
let raf = 0, observer = null, resizer = null, calm = false

function measure() {
  const el = stage.value
  if (!el) return
  const w = el.clientWidth, h = el.clientHeight
  const film = Math.max(h, (w * 9) / 16) // object-cover: the film's height on the stage
  home = { x: w / 2 + RING.x * film, y: h / 2 + (RING.y - 0.5) * film, r: RING.r * film }
  reach = Math.hypot(w, h)
  to = open.value ? { ...home, r: reach } : { ...home }
  at = { ...to }
  ring.value = { ...at }
}
function step() {
  raf = 0
  const k = calm ? 1 : 0.16
  for (const key of ['x', 'y', 'r']) at[key] += (to[key] - at[key]) * k
  ring.value = { ...at }
  if (Math.abs(to.x - at.x) + Math.abs(to.y - at.y) + Math.abs(to.r - at.r) > 0.5) raf = requestAnimationFrame(step)
}
const move = next => {
  if (!at) return
  to = { ...to, ...next }
  if (!raf) raf = requestAnimationFrame(step)
}

function follow(e) {
  if (open.value || !home) return
  const box = stage.value.getBoundingClientRect()
  move({ x: e.clientX - box.left, y: e.clientY - box.top })
}
const rest = () => { if (!open.value && home) move(home) }
function toggle() {
  open.value = !open.value
  move(open.value ? { r: reach } : home)
}

const clip = computed(() => ring.value
  ? { clipPath: `circle(${ring.value.r}px at ${ring.value.x}px ${ring.value.y}px)` }
  : null)
const rim = computed(() => ring.value
  ? { width: `${ring.value.r * 2.08}px`, height: `${ring.value.r * 2.08}px`, transform: `translate(${ring.value.x}px, ${ring.value.y}px) translate(-50%, -50%)`, opacity: open.value ? 0 : 1 }
  : { opacity: 0 })

onMounted(() => {
  calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  measure()
  resizer = new ResizeObserver(measure)
  resizer.observe(stage.value)
  if (calm) return
  const el = ink.value
  el.muted = true
  observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return el.pause()
    if (!el.src) el.src = neriClip('ink-wide', 1600)
    el.play().catch(() => {})
  }, { rootMargin: '15% 0px' })
  observer.observe(stage.value)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  observer?.disconnect()
  resizer?.disconnect()
})
</script>

<template>
  <div>
    <div ref="stage" class="lens relative overflow-hidden rounded bg-neri-deep aspect-[4/5] sm:aspect-video cursor-crosshair"
      @pointermove="follow" @pointerdown="follow" @pointerleave="rest">
      <img :src="neriStill('ring-wide', 1600, LAST_FRAME)" loading="lazy" draggable="false"
        alt="A film still: Neri, a bald diver in a blue suit, floats in front of a ring of light"
        class="absolute inset-0 h-full w-full object-cover">
      <div class="ink absolute inset-0" :style="clip">
        <video ref="ink" loop playsinline preload="none" :poster="neriStill('ink-wide', 1600)"
          aria-label="The same moment in the game, drawn in ink: Neri over the reef among silver fish"
          class="absolute inset-0 h-full w-full object-cover" />
      </div>
      <i aria-hidden="true" class="rim" :style="rim" />
    </div>
    <div class="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <p class="text-sm text-neri-soft">Outside the ring, Episode 5. Inside it, the game.</p>
      <button type="button" :aria-pressed="open" class="neri-btn neri-btn-quiet" @click="toggle">
        {{ open ? 'Back to the film' : 'Open the ring' }}
      </button>
    </div>
  </div>
</template>

<style scoped>
/* Sideways drags move the ring; up and down still scrolls the page. */
.lens { touch-action: pan-y; }
.ink { clip-path: circle(27.2% at 47.75% 33.9%); }
@media (min-width: 640px) { .ink { clip-path: circle(17.1% at 49% 33.9%); } }
.rim {
  position: absolute;
  left: 0;
  top: 0;
  border-radius: 9999px;
  pointer-events: none;
  transition: opacity 0.4s;
  background: radial-gradient(closest-side, transparent 88%, #9fe9e055 93%, #fffffff2 96.4%, #c9d8ff99 97.4%, #ffd9e866 98.2%, transparent);
}
</style>
