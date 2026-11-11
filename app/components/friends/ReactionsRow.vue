<script setup lang="ts">
import { namesList } from './format'
import { REACTION_KINDS, type ApiReactionGivers } from '~~/shared/friends'

/** "[icons] Emma and 2 others reacted to this" on your own activity page. Renders nothing without reactions. */
const props = defineProps<{ externalId: string }>()
const api = useApi()
const { data } = useAsyncData(
  () => `reactions-${props.externalId}`,
  () => api<ApiReactionGivers>('/api/friends/activity-reactions', { query: { externalId: props.externalId } }).catch(() => null),
  { server: false, watch: [() => props.externalId] },
)
const label = computed(() => (data.value?.total ? namesList(data.value.names) : ''))
const kinds = computed(() => REACTION_KINDS.filter((k) => (data.value?.byKind[k] ?? 0) > 0))
</script>

<template>
  <p v-if="data?.total" class="inline-flex flex-wrap items-center gap-2 text-[13.5px] text-ink-2">
    <span class="flex items-center -space-x-0.5">
      <FriendsReactionGlyph v-for="k in kinds" :key="k" :kind="k" :size="17" />
    </span>
    {{ label }}
    <span class="text-mute">reacted to this</span>
  </p>
</template>
