<script setup lang="ts">
/** A phone shell around app screens: status bar, the app's bottom tab bar. */
withDefaults(defineProps<{ time?: string; tab?: 'home' | 'plan' | 'coach' | 'calendar' | 'stats' | null; width?: number }>(), {
  time: '6:40',
  tab: 'home',
  width: 340,
})
const TABS = [
  { key: 'home', label: 'Home', d: 'M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z' },
  { key: 'plan', label: 'Plan', d: 'M5 4h14v16H5zM9 4v16M5 9h14' },
  { key: 'coach', label: 'Coach', d: 'M4 5h16v11H9l-5 4z' },
  { key: 'calendar', label: 'Calendar', d: 'M4 6h16v14H4zM4 10h16M8 3v4m8-4v4' },
  { key: 'stats', label: 'Stats', d: 'M5 20V10m5 10V4m5 16v-7m5 7v-4' },
] as const
</script>

<template>
  <div class="ap-ph" :style="{ width: `${width}px` }">
    <div class="ap-ph-screen">
      <div class="ap-ph-status"><b>{{ time }}</b><i class="isl" /><span>●●● ▮</span></div>
      <div class="ap-ph-body"><slot /></div>
      <nav v-if="tab" class="ap-ph-tabs">
        <span v-for="t in TABS" :key="t.key" :class="{ on: tab === t.key }">
          <svg viewBox="0 0 24 24"><path :d="t.d" /></svg>{{ t.label }}
        </span>
      </nav>
    </div>
  </div>
</template>

<style scoped>
.ap-ph {
  max-width: 100%;
  padding: 11px;
  border-radius: 52px;
  background: #1b1a17;
  box-shadow:
    0 0 0 1px rgba(255, 255, 255, 0.1) inset,
    0 50px 100px -40px rgba(0, 0, 0, 0.7);
}
.ap-ph-screen {
  position: relative;
  aspect-ratio: 9 / 19.2;
  border-radius: 42px;
  background: var(--ap-bg);
  color: var(--ap-ink);
  overflow: hidden;
  font-family: 'Sora', system-ui, sans-serif;
  text-align: left;
}
.ap-ph-status {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 26px 6px;
  font-size: 13px;
}
.ap-ph-status span {
  font-size: 9px;
  letter-spacing: 1px;
}
.isl {
  width: 92px;
  height: 26px;
  border-radius: 99px;
  background: #000;
}
.ap-ph-body {
  position: absolute;
  inset: 48px 0 0;
  overflow: hidden;
}
.ap-ph-tabs {
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: 12px;
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  padding: 6px;
  border-radius: 26px;
  background: color-mix(in srgb, var(--ap-card) 92%, transparent);
  border: 1px solid var(--ap-line);
  backdrop-filter: blur(10px);
  font-size: 9px;
  color: var(--ap-mute);
}
.ap-ph-tabs span {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 6px 0;
  border-radius: 18px;
}
.ap-ph-tabs span.on {
  background: var(--ap-accent);
  color: #fff;
}
.ap-ph-tabs svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linejoin: round;
}
</style>
