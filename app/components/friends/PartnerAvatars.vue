<script setup lang="ts">
import type { ApiSharedSession } from '~~/shared/friends'

/** The other people on a shared session, as small avatars on a plan session card. */
const props = defineProps<{ sharedSessionId: number }>()
const api = useApi()
const me = useCurrentUser()
const { data } = useAsyncData(
  () => `shared-session-${props.sharedSessionId}`,
  () => api<{ session: ApiSharedSession }>(`/api/friends/sessions/${props.sharedSessionId}`).catch(() => null),
  { server: false, watch: [() => props.sharedSessionId] },
)
const partners = computed(() =>
  (data.value?.session.participants ?? []).filter((p) => p.id !== me.value?.id && p.status !== 'declined'),
)
</script>

<template>
  <span
    v-if="partners.length"
    class="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-mono text-positive"
    :title="`With ${partners.map((p) => p.name).join(', ')}`"
  >
    <span class="flex -space-x-1.5" aria-hidden="true">
      <UiUserAvatar v-for="p in partners.slice(0, 3)" :key="p.id" :size="20" :name="p.name" :image="p.image" class="ring-2 !ring-surface" />
    </span>
    With {{ partners.map((p) => p.name.split(/\s+/)[0]).join(', ') }}
  </span>
</template>
