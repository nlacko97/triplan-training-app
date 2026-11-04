<script setup lang="ts">
import type { ApiPlanSession } from '~~/shared/schemas/plan'

/**
 * "Train with a friend…" for one plan session: opens the new-session sheet
 * prefilled from it, then jumps to the Together tab. Mounted only while open,
 * so plan cards don't load friend data until it's used.
 */
const props = defineProps<{ session: Pick<ApiPlanSession, 'id' | 'type' | 'title' | 'scheduledDate' | 'durationMin'> }>()
const emit = defineEmits<{ close: [] }>()

const prefill = computed(() => ({
  sport: props.session.type as 'run' | 'bike' | 'swim',
  title: props.session.title,
  date: props.session.scheduledDate,
  durationMin: props.session.durationMin,
  planSessionId: props.session.id,
}))
</script>

<template>
  <FriendsNewSessionSheet
    :open="true"
    :prefill="prefill"
    @close="emit('close')"
    @created="(emit('close'), navigateTo('/friends?tab=together'))"
  />
</template>
