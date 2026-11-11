<script setup lang="ts">
/**
 * The claim a Myths-and-debates article tests, with its verdict
 * (::myth{verdict="false"} … ::). The body is the claim in quotes, then one
 * line on what the evidence says.
 */
import { MYTH_VERDICTS, type MythVerdict } from '~~/shared/learn/schema'

const props = defineProps<{ verdict?: string; html: string | null }>()
const v = computed(() => MYTH_VERDICTS[(props.verdict ?? 'debated') as MythVerdict] ?? MYTH_VERDICTS.debated)
const tone = computed(() =>
  props.verdict === 'true' ? 'bg-positive-soft text-positive' : props.verdict === 'false' ? 'bg-danger-soft text-danger' : props.verdict === 'partly' ? 'bg-warn-soft text-warn' : 'bg-accent-soft text-accent',
)
</script>

<template>
  <aside class="mb-6 overflow-hidden rounded-card border border-line bg-card" aria-label="The claim and the verdict">
    <div class="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
      <span class="text-[11px] font-mono uppercase tracking-mono text-mute">The claim</span>
      <span class="chip font-mono" :class="tone">{{ v.label }}</span>
    </div>
    <!-- eslint-disable-next-line vue/no-v-html -- server-rendered by shared/learn/render.ts (escape-first) -->
    <div v-if="html" class="learn-prose learn-prose--myth px-4 py-3.5" v-html="html" />
  </aside>
</template>

<style>
.learn-prose--myth p:first-child {
  font-family: 'Anybody', system-ui, sans-serif;
  font-size: 1.15rem;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -0.01em;
  color: var(--ink);
}
.learn-prose--myth p {
  margin: 0.4rem 0 0;
}
</style>
