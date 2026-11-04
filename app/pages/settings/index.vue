<script setup lang="ts">
definePageMeta({ middleware: 'auth' })

const links = [
  { to: '/settings/profile', label: 'Profile', hint: 'Demographics + context' },
  { to: '/settings/metrics', label: 'Metrics & zones', hint: 'FTP, threshold pace, HR — derived zones' },
  { to: '/settings/coach-notes', label: 'What my coach knows', hint: 'Tests, injuries, constraints, agreed plans' },
  { to: '/races', label: 'Races', hint: 'Goal events on your calendar' },
  { to: '/settings/integrations', label: 'Integrations', hint: 'Garmin Connect and intervals.icu: activities + wellness', logos: true },
]

const { preference, setTheme } = useTheme()
const themeOptions: Array<{ value: ThemePreference; label: string }> = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

// Arrow-key navigation for the radiogroup (roving tabindex).
function onThemeKey(e: KeyboardEvent, idx: number) {
  const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
  if (!dir) return
  e.preventDefault()
  const next = themeOptions[(idx + dir + themeOptions.length) % themeOptions.length]!
  setTheme(next.value)
  const group = (e.currentTarget as HTMLElement).parentElement
  nextTick(() => group?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus())
}
</script>

<template>
  <SettingsHeader title="Settings" :back="false" />

  <ul class="space-y-2">
    <li v-for="l in links" :key="l.to">
      <NuxtLink
        :to="l.to"
        class="block rounded-card-tight border border-line bg-card hover:border-ink px-4 py-3.5 transition"
      >
        <div class="flex items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="text-[14px] font-medium">{{ l.label }}</div>
            <div class="text-[12px] text-mute mt-0.5">{{ l.hint }}</div>
          </div>
          <span v-if="l.logos" class="ml-auto mr-1 flex items-center gap-1.5 shrink-0">
            <SettingsSourceLogo source="garmin" :size="26" />
            <SettingsSourceLogo source="intervals" :size="26" />
          </span>
          <span class="text-mute">→</span>
        </div>
      </NuxtLink>
    </li>
  </ul>

  <SettingsNotificationPrefs />

  <section class="mt-6 rounded-card-tight border border-line bg-card px-4 py-3.5" aria-labelledby="appearance-heading">
    <div class="flex items-center justify-between gap-3 flex-wrap">
      <div>
        <h2 id="appearance-heading" class="text-[14px] font-medium">Appearance</h2>
        <p class="text-[12px] text-mute mt-0.5">Saved on this device</p>
      </div>
      <div role="radiogroup" aria-labelledby="appearance-heading" class="inline-flex rounded-full border border-line bg-bg p-0.5">
        <button
          v-for="(opt, i) in themeOptions"
          :key="opt.value"
          type="button"
          role="radio"
          :aria-checked="preference === opt.value"
          :tabindex="preference === opt.value ? 0 : -1"
          class="px-3.5 py-1.5 rounded-full text-[12px] font-mono uppercase tracking-mono transition"
          :class="preference === opt.value ? 'bg-ink text-bg' : 'text-mute hover:text-ink'"
          @click="setTheme(opt.value)"
          @keydown="onThemeKey($event, i)"
        >
          {{ opt.label }}
        </button>
      </div>
    </div>
  </section>
</template>
