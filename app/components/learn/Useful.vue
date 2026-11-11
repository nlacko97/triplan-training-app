<script setup lang="ts">
/**
 * "Was this useful?" The answer shows back to the same reader (their own
 * progress, see useLearnRead); for signed-in readers it is stored in
 * learn_feedback (latest answer wins), so it follows them across devices and
 * never shows to another account on the same browser.
 */
const props = defineProps<{ slug: string }>()
const { usefulOf, setUseful } = useLearnRead()
const editing = ref(false)
const answer = computed<'yes' | 'no' | null>(() => {
  if (editing.value) return null
  const v = usefulOf(props.slug)
  return v === null ? null : v ? 'yes' : 'no'
})

function pick(v: 'yes' | 'no') {
  editing.value = false
  setUseful(props.slug, v === 'yes')
  learnSendFeedback(props.slug, v === 'yes')
}
</script>

<template>
  <section class="mt-10 flex flex-wrap items-center gap-3 rounded-card-tight border border-line bg-card px-4 py-3.5" aria-labelledby="useful-q">
    <h2 id="useful-q" class="text-[13.5px] font-semibold text-ink">Was this useful?</h2>
    <div v-if="!answer" class="flex gap-2">
      <button type="button" class="rounded-full border border-line px-3.5 py-1.5 text-[11px] font-mono uppercase tracking-mono text-ink hover:border-ink/40 focus-coral" @click="pick('yes')">Yes</button>
      <button type="button" class="rounded-full border border-line px-3.5 py-1.5 text-[11px] font-mono uppercase tracking-mono text-ink hover:border-ink/40 focus-coral" @click="pick('no')">Not really</button>
    </div>
    <p v-else class="text-[13px] text-mute" role="status">
      {{ answer === 'yes' ? 'Thanks. Good to know.' : 'Thanks. We\'ll keep working on it.' }}
      <button type="button" class="ml-1 underline underline-offset-2 hover:text-ink" @click="editing = true">Change</button>
    </p>
  </section>
</template>
