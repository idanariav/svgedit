<!--
  StepPlayer.vue — plays a page's step sequence like a short video: the frames and captions that
  `scripts/docs-screenshots.mjs` writes to `user-tutorials/public/steps/<slug>/` (`steps.json`), cross-fading one step
  at a time. It starts when scrolled into view, loops with a longer pause on the last step, and stops for good once
  the reader steps through by hand (buttons, dots, ← →). With reduced motion it does not play by itself.
-->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { withBase } from 'vitepress'

interface Sequence { width: number, height: number, frames: Array<{ src: string, caption: string }> }

const props = defineProps<{ slug: string }>()

const all = import.meta.glob<Sequence>('../../user-tutorials/public/steps/*/steps.json', { eager: true, import: 'default' })
const seq = computed(() => all[`../../user-tutorials/public/steps/${props.slug}/steps.json`])

const STEP_MS = 3200
const LAST_STEP_MS = 5000

const index = ref(0)
const playing = ref(false)
const root = ref<HTMLElement | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
let observer: IntersectionObserver | undefined
let manual = false

const count = computed(() => seq.value?.frames.length ?? 0)
const src = (file: string) => withBase(`/steps/${props.slug}/${file}`)

const schedule = () => {
  clearTimeout(timer)
  if (!playing.value) return
  timer = setTimeout(() => {
    index.value = (index.value + 1) % count.value
    schedule()
  }, index.value === count.value - 1 ? LAST_STEP_MS : STEP_MS)
}
const play = () => { playing.value = true; schedule() }
const pause = () => { playing.value = false; clearTimeout(timer) }
const toggle = () => {
  manual = false
  if (playing.value) pause()
  else {
    if (index.value === count.value - 1) index.value = 0
    play()
  }
}
const go = (i: number) => {
  manual = true
  pause()
  index.value = (i + count.value) % count.value
}
const onKey = (e: KeyboardEvent) => {
  if (e.key === 'ArrowRight') { e.preventDefault(); go(index.value + 1) }
  if (e.key === 'ArrowLeft') { e.preventDefault(); go(index.value - 1) }
  if (e.key === ' ') { e.preventDefault(); toggle() }
}

onMounted(() => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  observer = new IntersectionObserver(([entry]) => {
    if (manual) return
    if (entry.isIntersecting) play()
    else pause()
  }, { threshold: 0.5 })
  if (root.value) observer.observe(root.value)
})
onBeforeUnmount(() => { clearTimeout(timer); observer?.disconnect() })
</script>

<template>
  <figure v-if="seq" ref="root" class="step-player" tabindex="0" @keydown="onKey">
    <div class="frames" :style="{ aspectRatio: `${seq.width} / ${seq.height}` }" @click="toggle">
      <img
        v-for="(f, i) in seq.frames" :key="f.src" :src="src(f.src)" :alt="f.caption"
        :class="{ shown: i === index }" :loading="i < 2 ? 'eager' : 'lazy'" decoding="async"
      >
      <span v-if="!playing" class="play-badge" aria-hidden="true">▶</span>
    </div>
    <figcaption>
      <div class="caption" aria-live="polite">
        <span class="count">Step {{ index + 1 }} of {{ count }}</span>
        {{ seq.frames[index].caption }}
      </div>
      <div class="controls">
        <button type="button" aria-label="Previous step" @click="go(index - 1)">‹</button>
        <button type="button" :aria-label="playing ? 'Pause' : 'Play'" @click="toggle">{{ playing ? '❚❚' : '▶' }}</button>
        <button type="button" aria-label="Next step" @click="go(index + 1)">›</button>
        <span class="dots">
          <button
            v-for="(f, i) in seq.frames" :key="f.src" type="button" class="dot" :class="{ on: i === index }"
            :aria-label="`Step ${i + 1}`" @click="go(i)"
          />
        </span>
      </div>
    </figcaption>
  </figure>
</template>

<style scoped>
.step-player { margin: 16px 0 24px; border: 1px solid var(--vp-c-divider); border-radius: 12px; overflow: hidden; background: var(--vp-c-bg-soft); outline: none; }
.step-player:focus-visible { box-shadow: 0 0 0 2px var(--vp-c-brand-1); }
.frames { position: relative; width: 100%; cursor: pointer; background: #f6f7f9; }
.frames img { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; transition: opacity 0.35s ease; }
.frames img.shown { opacity: 1; }
.play-badge { position: absolute; right: 12px; bottom: 12px; width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; background: rgba(17, 24, 39, 0.65); color: #fff; font-size: 14px; }
figcaption { padding: 10px 14px 12px; border-top: 1px solid var(--vp-c-divider); }
.caption { min-height: 3em; font-size: 15px; line-height: 1.5; color: var(--vp-c-text-1); }
.count { display: block; font-size: 12px; font-weight: 600; color: var(--vp-c-text-2); text-transform: uppercase; letter-spacing: 0.04em; }
.controls { display: flex; align-items: center; gap: 6px; margin-top: 8px; }
.controls > button { width: 30px; height: 30px; border-radius: 6px; border: 1px solid var(--vp-c-divider); background: var(--vp-c-bg); color: var(--vp-c-text-1); font-size: 13px; line-height: 1; }
.controls > button:hover { border-color: var(--vp-c-brand-1); color: var(--vp-c-brand-1); }
.dots { display: flex; gap: 6px; margin-left: 8px; flex-wrap: wrap; }
.dot { width: 9px; height: 9px; padding: 0; border-radius: 50%; border: none; background: var(--vp-c-divider); }
.dot.on { background: var(--vp-c-brand-1); }
@media (prefers-reduced-motion: reduce) { .frames img { transition: none; } }
</style>
