<script setup lang="ts">
/**
 * A Learn article's five sections. Markdown arrives as server-rendered,
 * escape-first HTML (shared/learn/render.ts). "In your data" is handed to
 * <LearnYourData>, which shows the owner's numbers, a sign-in prompt, or
 * nothing. Clicking a citation number emits `cite` so the page can open the
 * sources list at that source.
 */
import type { ApiLearnSection } from '~~/shared/learn/schema'

defineProps<{ sections: ApiLearnSection[] }>()
const emit = defineEmits<{ cite: [key: string] }>()

function onClick(e: MouseEvent) {
  const a = (e.target as HTMLElement | null)?.closest?.('a.learn-cite') as HTMLAnchorElement | null
  if (!a?.dataset.src) return
  e.preventDefault()
  emit('cite', a.dataset.src)
}
</script>

<template>
  <div class="learn-article" @click="onClick">
    <template v-for="s in sections" :key="s.id">
      <LearnYourData v-if="s.id === 'in-your-data'" :section="s" />
      <section v-else :aria-labelledby="`h-${s.id}`" class="mt-9 first:mt-0">
        <h2 :id="`h-${s.id}`" class="learn-h2">{{ s.title }}</h2>
        <template v-for="(seg, i) in s.segments" :key="i">
          <!-- eslint-disable-next-line vue/no-v-html -- server-rendered by shared/learn/render.ts (escape-first) -->
          <div v-if="seg.type === 'html'" class="learn-prose" v-html="seg.html" />
          <LearnMedicalNote v-else-if="seg.name === 'medical-note'" :html="seg.html" />
          <LearnMyth v-else-if="seg.name === 'myth'" :verdict="seg.props.verdict" :html="seg.html" />
        </template>
      </section>
    </template>
  </div>
</template>

<style>
.learn-h2 {
  font-family: 'Anybody', system-ui, sans-serif;
  font-weight: 800;
  font-size: 1.3rem;
  letter-spacing: -0.015em;
  line-height: 1.15;
  color: var(--ink);
  margin: 0 0 0.6rem;
}
.learn-prose {
  font-size: 16px;
  line-height: 1.68;
  color: var(--ink-2);
  overflow-wrap: anywhere;
}
.learn-prose > :first-child {
  margin-top: 0;
}
.learn-prose > :last-child {
  margin-bottom: 0;
}
.learn-prose p {
  margin: 0.8rem 0;
}
.learn-prose strong {
  color: var(--ink);
  font-weight: 600;
}
.learn-prose em {
  font-style: italic;
}
.learn-prose ul,
.learn-prose ol {
  padding-left: 1.25rem;
  margin: 0.7rem 0 0.9rem;
}
.learn-prose ul {
  list-style: disc;
}
.learn-prose ol {
  list-style: decimal;
}
.learn-prose li {
  margin: 0.35rem 0;
  padding-left: 0.15rem;
}
.learn-prose li::marker {
  color: var(--mute-2);
}
.learn-prose a {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 2px;
}
.learn-prose .learn-cites {
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 0.68em;
  line-height: 0;
  margin-left: 0.1em;
  white-space: nowrap;
}
.learn-prose .learn-cites a {
  text-decoration: none;
  padding: 0 0.12em;
  border-radius: 3px;
  font-weight: 600;
}
.learn-prose .learn-cites a:hover {
  text-decoration: underline;
}
.learn-prose .learn-claim-grade {
  display: inline-block;
  margin-left: 0.25em;
  padding: 0.05em 0.45em;
  border-radius: 999px;
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 0.66em;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  vertical-align: 0.15em;
  background: rgb(var(--c-warn-soft));
  color: var(--warn);
  cursor: help;
}
.learn-prose .learn-claim-grade[data-grade='A'] {
  background: rgb(var(--c-positive-soft));
  color: var(--positive);
}
.learn-prose .learn-claim-grade[data-grade='B'] {
  background: var(--line);
  color: var(--ink);
}
.learn-prose .learn-claim-grade[data-grade='debated'] {
  background: var(--accent-soft);
  color: var(--accent);
}
.learn-prose--note {
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--ink);
}
.learn-prose--note p {
  margin: 0;
}
</style>
