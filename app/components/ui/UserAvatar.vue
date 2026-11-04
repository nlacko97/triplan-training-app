<script setup lang="ts">
/**
 * Profile picture, or initials on an accent-tinted disc when there is none.
 * Reads the current user unless `name` / `image` are given.
 */
const props = withDefaults(
  defineProps<{ size?: number; name?: string | null; image?: string | null }>(),
  { size: 40, name: undefined, image: undefined },
)

const user = useCurrentUser()
const shownName = computed(() => props.name ?? user.value?.name ?? '')
const shownImage = computed(() => (props.image !== undefined ? props.image : (user.value?.image ?? null)))
const initials = computed(
  () =>
    shownName.value
      .split(/\s+/)
      .map((w) => w[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase() || '·',
)
const failed = ref(false)
watch(shownImage, () => (failed.value = false))
</script>

<template>
  <span
    class="relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent-soft text-accent ring-1 ring-accent/30 font-display font-bold select-none"
    :style="{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.38)}px` }"
    role="img"
    :aria-label="shownName || 'Profile'"
  >
    <img
      v-if="shownImage && !failed"
      :src="shownImage"
      alt=""
      class="h-full w-full object-cover"
      draggable="false"
      @error="failed = true"
    />
    <template v-else>{{ initials }}</template>
  </span>
</template>
