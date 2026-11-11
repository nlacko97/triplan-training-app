<script setup lang="ts">
import { REACTION_KINDS, REACTION_META, type ReactionKind } from '~~/shared/friends'

/**
 * React to a friend's activity. The button opens the reaction tray; picking
 * one sets it, picking your current one again takes it back. Optimism lives
 * in the parent; this only emits what the athlete picked (null = remove).
 */
const props = withDefaults(defineProps<{ mine: ReactionKind | null; ownerName: string; compact?: boolean; align?: 'left' | 'right' }>(), {
  compact: false,
  align: 'left',
})
const emit = defineEmits<{ react: [kind: ReactionKind | null] }>()

const open = ref(false)
const anim = ref(0)
const burst = ref<{ id: number; kind: ReactionKind } | null>(null)
const root = ref<HTMLElement | null>(null)

function pick(k: ReactionKind) {
  open.value = false
  const kind = props.mine === k ? null : k
  if (kind) {
    anim.value++
    burst.value = { id: Date.now(), kind }
    setTimeout(() => (burst.value = null), 900)
  }
  emit('react', kind)
}

function onDoc(e: MouseEvent) {
  if (open.value && root.value && !root.value.contains(e.target as Node)) open.value = false
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value) open.value = false
}
onMounted(() => {
  document.addEventListener('click', onDoc)
  document.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', onDoc)
  document.removeEventListener('keydown', onKey)
})

// Particle spread for the burst, fixed so SSR and client agree.
const SPARKS = [
  { x: -26, y: -34, r: -18 },
  { x: -8, y: -46, r: 8 },
  { x: 12, y: -40, r: -6 },
  { x: 28, y: -28, r: 16 },
  { x: 2, y: -58, r: 0 },
]
</script>

<template>
  <div ref="root" class="relative inline-flex">
    <button
      type="button"
      class="inline-flex items-center gap-1.5 rounded-full border text-[13px] font-medium transition-colors focus-coral"
      :class="[mine ? 'border-accent bg-accent-soft text-accent' : 'border-line text-ink-2 hover:border-ink', compact ? 'h-8 w-8 justify-center' : 'pl-3 pr-3.5 py-1.5']"
      :aria-expanded="open"
      aria-haspopup="true"
      :aria-label="mine ? `Your reaction to ${ownerName}: ${REACTION_META[mine].label}. Change it` : `React to ${ownerName}`"
      @click.stop="open = !open"
    >
      <FriendsReactionGlyph v-if="mine" :key="anim" :kind="mine" :size="17" :animate="anim > 0" />
      <svg v-else viewBox="0 0 24 24" class="h-[17px] w-[17px]" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M20.5 11.5A8.5 8.5 0 1 1 12.5 3.5" />
        <path d="M8.5 14.5c.9 1.2 2.1 1.8 3.5 1.8s2.6-.6 3.5-1.8M9 9.5h.01M15 9.5h.01M19 2v6M16 5h6" />
      </svg>
      <span v-if="!compact">{{ mine ? REACTION_META[mine].label : 'React' }}</span>
    </button>

    <!-- Reaction tray -->
    <Transition name="tray">
      <div
        v-if="open"
        class="absolute bottom-full mb-2 z-20 flex gap-0.5 rounded-full border border-line bg-surface p-1 shadow-lg"
        :class="align === 'right' ? 'right-0' : 'left-0'"
        role="group"
        :aria-label="`Reactions for ${ownerName}`"
      >
        <button
          v-for="(k, i) in REACTION_KINDS"
          :key="k"
          type="button"
          class="tray-item group relative flex h-10 w-10 items-center justify-center rounded-full transition focus-coral"
          :class="mine === k ? 'bg-accent-soft text-accent' : 'text-ink hover:bg-bg'"
          :style="{ animationDelay: `${i * 35}ms` }"
          :aria-pressed="mine === k"
          :aria-label="`${REACTION_META[k].label}: ${REACTION_META[k].hint}`"
          :title="mine === k ? `${REACTION_META[k].label} · tap to take it back` : `${REACTION_META[k].label} · ${REACTION_META[k].hint}`"
          @click="pick(k)"
        >
          <span class="transition-transform group-hover:scale-125 group-hover:-translate-y-0.5">
            <FriendsReactionGlyph :kind="k" :size="22" />
          </span>
        </button>
      </div>
    </Transition>

    <!-- Burst -->
    <span v-if="burst" :key="burst.id" class="pointer-events-none absolute left-5 top-1/2" aria-hidden="true">
      <span
        v-for="(s, i) in SPARKS"
        :key="i"
        class="spark absolute text-accent"
        :style="{ '--x': `${s.x}px`, '--y': `${s.y}px`, '--r': `${s.r}deg`, animationDelay: `${i * 25}ms` }"
      >
        <FriendsReactionGlyph :kind="burst.kind" :size="14" />
      </span>
    </span>
  </div>
</template>

<style scoped>
.tray-enter-active,
.tray-leave-active {
  transition: opacity 0.16s ease, transform 0.2s cubic-bezier(0.2, 1.4, 0.4, 1);
  transform-origin: 20px 100%;
}
.tray-enter-from,
.tray-leave-to {
  opacity: 0;
  transform: translateY(6px) scale(0.9);
}
.tray-enter-active .tray-item {
  animation: tray-pop 0.3s cubic-bezier(0.2, 1.6, 0.4, 1) both;
}
@keyframes tray-pop {
  from { transform: translateY(8px) scale(0.6); opacity: 0; }
  to { transform: none; opacity: 1; }
}
.spark {
  opacity: 0;
  transform: translate(-50%, -50%);
  animation: spark 0.8s cubic-bezier(0.15, 0.7, 0.3, 1) forwards;
}
@keyframes spark {
  0% { opacity: 0; transform: translate(-50%, -50%) scale(0.4); }
  20% { opacity: 1; }
  100% { opacity: 0; transform: translate(calc(-50% + var(--x)), calc(-50% + var(--y))) rotate(var(--r)) scale(1.1); }
}
@media (prefers-reduced-motion: reduce) {
  .spark { display: none; }
  .tray-enter-active .tray-item { animation: none; }
}
</style>
