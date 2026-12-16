<!-- components/SiteMark.vue -->
<!-- Philip's personal mark, "Wire": two nodes joined by one wire — the edge from a
     node canvas, and the job of connecting design to engineering. Inherits
     currentColor. To try another mark, swap the three shapes below (the
     alternatives are on the "logo mark and nav concepts" design canvas) and
     public/favicon.svg, which repeats them. -->
<script setup>
defineProps({
  size: { type: [Number, String], default: 28 },
  // Draw the wire once when the mark first appears (skipped under reduced motion).
  animate: { type: Boolean, default: false },
})
</script>

<template>
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" :width="size" :height="size"
    fill="none" aria-hidden="true" :class="{ 'site-mark--animate': animate }">
    <circle cx="8" cy="23" r="3.4" fill="currentColor" />
    <path class="site-mark__wire" d="M11.4 23C19.5 23 12.5 9 20.6 9" pathLength="1"
      stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
    <circle class="site-mark__end" cx="24" cy="9" r="3.4" stroke="currentColor" stroke-width="2.4" />
  </svg>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .site-mark--animate .site-mark__wire {
    stroke-dasharray: 1;
    stroke-dashoffset: 1;
    animation: site-mark-draw 0.9s cubic-bezier(0.16, 1, 0.3, 1) 0.5s forwards;
  }
  .site-mark--animate .site-mark__end {
    opacity: 0;
    animation: site-mark-land 0.35s ease-out 1.25s forwards;
  }
}
@keyframes site-mark-draw {
  to { stroke-dashoffset: 0; }
}
@keyframes site-mark-land {
  to { opacity: 1; }
}
</style>
