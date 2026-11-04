<script setup lang="ts">
import { renderSafeMarkdown } from '~/utils/markdown'

/**
 * Chat-sized markdown (coach replies, debriefs): paragraphs, lists, tables,
 * code. Rendered through renderSafeMarkdown (escaped HTML, URL allowlist), so
 * v-html is safe here. Tables scroll inside the bubble instead of widening it.
 */
const props = defineProps<{ source: string }>()
const html = computed(() => renderSafeMarkdown(props.source))
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -- sanitised by renderSafeMarkdown -->
  <div class="chat-md" v-html="html" />
</template>

<style scoped>
.chat-md {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--ink-2);
}
.chat-md :deep(> :first-child) {
  margin-top: 0;
}
.chat-md :deep(> :last-child) {
  margin-bottom: 0;
}
.chat-md :deep(p) {
  margin: 0.55rem 0;
}
.chat-md :deep(strong) {
  color: var(--ink);
  font-weight: 600;
}
.chat-md :deep(h1),
.chat-md :deep(h2),
.chat-md :deep(h3),
.chat-md :deep(h4) {
  font-family: 'Anybody', system-ui, sans-serif;
  font-weight: 700;
  color: var(--ink);
  letter-spacing: -0.01em;
  line-height: 1.25;
  margin: 1rem 0 0.35rem;
}
.chat-md :deep(h1) {
  font-size: 1.15rem;
}
.chat-md :deep(h2) {
  font-size: 1.05rem;
}
.chat-md :deep(h3),
.chat-md :deep(h4) {
  font-size: 0.95rem;
}
.chat-md :deep(ul),
.chat-md :deep(ol) {
  padding-left: 1.2rem;
  margin: 0.45rem 0 0.65rem;
}
.chat-md :deep(ul) {
  list-style: disc;
}
.chat-md :deep(ol) {
  list-style: decimal;
}
.chat-md :deep(li) {
  margin: 0.15rem 0;
}
.chat-md :deep(li::marker) {
  color: var(--mute-2);
}
.chat-md :deep(code) {
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-size: 0.84em;
  background: var(--bg);
  padding: 0.05em 0.35em;
  border-radius: 4px;
  border: 1px solid var(--line);
}
.chat-md :deep(pre) {
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 0.75rem 0.9rem;
  overflow-x: auto;
  font-size: 0.8rem;
  line-height: 1.5;
  margin: 0.6rem 0;
}
.chat-md :deep(pre code) {
  background: transparent;
  border: 0;
  padding: 0;
  font-size: inherit;
}
.chat-md :deep(.md-table) {
  max-width: 100%;
  overflow-x: auto;
  margin: 0.75rem 0;
  border: 1px solid var(--line);
  border-radius: 12px;
}
.chat-md :deep(table) {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
}
.chat-md :deep(thead) {
  background: var(--bg);
}
.chat-md :deep(th) {
  text-align: left;
  font-family: 'JetBrains Mono', ui-monospace, monospace;
  font-weight: 500;
  font-size: 0.68rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--mute);
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid var(--line);
  white-space: nowrap;
}
.chat-md :deep(td) {
  padding: 0.45rem 0.75rem;
  border-bottom: 1px solid var(--line);
  vertical-align: top;
}
.chat-md :deep(td:first-child) {
  color: var(--ink);
  font-weight: 500;
}
.chat-md :deep(tbody tr:nth-child(even)) {
  background: color-mix(in srgb, var(--bg) 55%, transparent);
}
.chat-md :deep(tbody tr:last-child td) {
  border-bottom: 0;
}
.chat-md :deep(blockquote) {
  border-left: 3px solid var(--accent);
  padding: 0.15rem 0 0.15rem 0.8rem;
  margin: 0.6rem 0;
  color: var(--mute);
}
.chat-md :deep(hr) {
  border: 0;
  border-top: 1px solid var(--line);
  margin: 1rem 0;
}
.chat-md :deep(a) {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 2px;
}
</style>
