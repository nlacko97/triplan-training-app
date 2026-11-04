<script setup lang="ts">
import { namesList } from './format'
import type { ApiKudosGivers } from '~~/shared/friends'

/** "👏 Emma and 2 others" on your own activity page. Renders nothing without kudos. */
const props = defineProps<{ externalId: string }>()
const api = useApi()
const { data } = useAsyncData(
  () => `kudos-${props.externalId}`,
  () => api<ApiKudosGivers>('/api/friends/activity-kudos', { query: { externalId: props.externalId } }).catch(() => null),
  { server: false, watch: [() => props.externalId] },
)
const label = computed(() => (data.value?.count ? namesList(data.value.names) : ''))
</script>

<template>
  <p v-if="data?.count" class="text-[13.5px] text-ink-2">
    <span aria-hidden="true">👏</span>
    {{ label }}
    <span class="text-mute">gave you kudos</span>
  </p>
</template>
