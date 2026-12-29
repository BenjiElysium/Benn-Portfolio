<!-- components/NeriSurface.vue -->
<!-- The game's one choice, to try here: what Neri has in her hand when she comes
     up decides which world is above. The shard and the pebble each name a world;
     the shell leaves it to the sea (the game's worlds/index.js). -->
<script setup>
import { neriImage } from '~/config/dimensionalNeri.mjs'

const finds = [
  { id: 'shard', name: 'The mirror shard', world: 'The flooded city', text: 'The windows are dark, but in the reflection the lights are on.' },
  { id: 'pebble', name: 'The mirror pebble', world: 'The night with two moons', text: 'A violet sea, one huge moon and a small pink one.' },
  { id: 'shell', name: 'The spiral shell', world: 'Either one', text: 'The shell doesn’t choose. The sea does, and it never picks the same world twice in a row.' },
]
const held = ref('shard')
// The second picture starts fully clipped, which browsers treat as off screen, so
// lazy loading would leave a gap on the first choice. It follows the first one in.
const city = ref(null)
const ready = ref(false)
onMounted(() => { if (city.value?.complete) ready.value = true })
const current = computed(() => finds.find(f => f.id === held.value))
</script>

<template>
  <div class="grid gap-8 lg:grid-cols-12 lg:gap-x-14 lg:gap-y-7">
    <h2 class="lg:col-span-4 lg:col-start-9 lg:row-start-1 lg:self-end font-serif font-light text-4xl sm:text-5xl leading-[1.04] tracking-tight text-neri-silver">What she carries decides where she surfaces.</h2>
    <div class="lg:col-span-8 lg:col-start-1 lg:row-start-1 lg:row-span-2 relative aspect-[16/10] overflow-hidden rounded bg-neri-deep">
      <img ref="city" :src="neriImage('city', 1400)" @load="ready = true" loading="lazy" alt="Neri in the flooded street of a grey city, facing a stone bridge"
        class="absolute inset-0 h-full w-full object-cover">
      <img v-if="ready" :src="neriImage('moons', 1400)" alt="Neri at the surface of a violet sea under a huge moon and a small pink one"
        class="moons absolute inset-0 h-full w-full object-cover" :class="held">
    </div>
    <div class="lg:col-span-4 lg:col-start-9 lg:row-start-2">
      <fieldset>
        <legend class="mb-2 text-[15px] text-neri-soft">In her hand:</legend>
        <label v-for="f in finds" :key="f.id"
          class="flex min-h-[44px] cursor-pointer items-center gap-3 border-t border-white/15 py-2 font-serif text-xl transition-colors last-of-type:border-b has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-white"
          :class="held === f.id ? 'text-white' : 'text-neri-soft hover:text-neri-silver'">
          <input v-model="held" type="radio" name="neri-find" :value="f.id" class="sr-only">
          <span aria-hidden="true" class="h-2.5 w-2.5 rounded-full border transition-colors"
            :class="held === f.id ? 'border-white bg-white' : 'border-neri-soft'" />
          {{ f.name }}
        </label>
      </fieldset>
      <p aria-live="polite" class="mt-5 min-h-[5rem] text-[15px] leading-relaxed text-neri-soft">
        <span class="text-white">{{ current.world }}.</span> {{ current.text }}
      </p>
    </div>
  </div>
</template>

<style scoped>
/* The second world slides in from the right; the shell leaves it half way. */
.moons { transition: clip-path 0.9s cubic-bezier(0.2, 0.7, 0.2, 1); clip-path: inset(0 0 0 100%); }
.moons.pebble { clip-path: inset(0 0 0 0); }
.moons.shell { clip-path: inset(0 0 0 50%); }
@media (prefers-reduced-motion: reduce) { .moons { transition: none; } }
</style>
