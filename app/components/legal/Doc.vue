<script setup lang="ts">
/** Typography wrapper for the legal pages: title, updated date, prose body. */
defineProps<{ title: string; updated?: string }>()
</script>

<template>
  <article class="legal-doc">
    <h1 class="font-display font-bold text-4xl sm:text-5xl tracking-tight">{{ title }}</h1>
    <p v-if="updated" class="mt-3 font-mono text-[11px] uppercase tracking-mono text-mute">Last updated {{ updated }}</p>
    <div class="mt-8">
      <slot />
    </div>
  </article>
</template>

<style scoped>
.legal-doc :deep(h2) {
  font-family: theme('fontFamily.display');
  font-weight: 700;
  font-size: 1.35rem;
  letter-spacing: -0.01em;
  margin: 2.2rem 0 0.7rem;
}
.legal-doc :deep(p),
.legal-doc :deep(li) {
  font-size: 15px;
  line-height: 1.7;
  color: rgb(var(--c-ink-2));
}
.legal-doc :deep(p + p) {
  margin-top: 0.8rem;
}
.legal-doc :deep(ul) {
  list-style: disc;
  padding-left: 1.3rem;
  margin: 0.6rem 0;
}
.legal-doc :deep(li + li) {
  margin-top: 0.35rem;
}
.legal-doc :deep(a) {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.legal-doc :deep(table) {
  width: 100%;
  font-size: 14px;
  border-collapse: collapse;
  margin: 0.8rem 0;
}
.legal-doc :deep(th),
.legal-doc :deep(td) {
  text-align: left;
  vertical-align: top;
  padding: 0.6rem 0.75rem 0.6rem 0;
  border-bottom: 1px solid rgb(var(--c-line));
}
.legal-doc :deep(th) {
  font-family: theme('fontFamily.mono');
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: rgb(var(--c-mute));
  font-weight: 500;
}
</style>
