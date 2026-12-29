<!-- components/AmbientVideo.vue -->
<!-- A silent looping clip that fills its (positioned) parent. The still is what
     renders on the server and what stays if the video can't play; the clip is
     fetched only when it nears the screen, plays only while on it, and never
     starts for visitors who prefer reduced motion. `tallSrc` / `tallPoster` are
     used instead on an upright phone screen. -->
<script setup>
const props = defineProps({
  src: { type: String, required: true },
  poster: { type: String, required: true },
  tallSrc: { type: String, default: '' },
  tallPoster: { type: String, default: '' },
  // What the clip shows. Leave empty when it is only decoration.
  alt: { type: String, default: '' },
  // The first picture on a page: load its still right away.
  eager: { type: Boolean, default: false },
  mediaClass: { type: String, default: 'object-center' },
})

const TALL = '(orientation: portrait) and (max-width: 860px)'
const video = ref(null)
const playing = ref(false)
let observer = null

onMounted(() => {
  const el = video.value
  if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  el.muted = true // Vue doesn't render the attribute, and autoplay needs it
  observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return el.pause()
    if (!el.src) el.src = props.tallSrc && window.matchMedia(TALL).matches ? props.tallSrc : props.src
    el.play().catch(() => {})
  }, { rootMargin: '15% 0px' })
  observer.observe(el)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div class="absolute inset-0">
    <picture>
      <source v-if="tallPoster" :media="TALL" :srcset="tallPoster">
      <img :src="poster" :alt="alt" :loading="eager ? 'eager' : 'lazy'" :fetchpriority="eager ? 'high' : 'auto'"
        class="absolute inset-0 h-full w-full object-cover" :class="mediaClass">
    </picture>
    <video ref="video" loop playsinline preload="none" aria-hidden="true" tabindex="-1"
      class="absolute inset-0 h-full w-full object-cover transition-opacity duration-500"
      :class="[mediaClass, playing ? 'opacity-100' : 'opacity-0']"
      @playing="playing = true" />
  </div>
</template>
