/**
 * Shared replay playhead for the activity detail page.
 *
 * Extends the old `globalHoverFrac` model: the stream charts, route map,
 * transport bar and live readout all read ONE cursor.
 *
 *  - `t`         committed playhead, elapsed seconds (null = replay idle)
 *  - `hoverFrac` transient chart hover (0…1 sample fraction), wins over `t`
 *                while the replay is paused so scrubbing previews instantly
 *  - `cursorFrac`/`cursorT` what every view should draw
 *
 * Playback runs on requestAnimationFrame (`t += dt × speed`), pauses itself
 * when the tab is hidden, and stops at the end. All time↔fraction maths goes
 * through the pure helpers in server/services/replay/align.ts.
 */
import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'
import { fracAtTime, timeAtFrac, trackDuration, type Track } from '~~/server/services/replay/align'

export const REPLAY_SPEEDS = [1, 10, 30, 60] as const
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number]

export function usePlayhead(track: Ref<Track | null>) {
  const t = ref<number | null>(null)
  const hoverFrac = ref<number | null>(null)
  const playing = ref(false)
  const speed = ref<ReplaySpeed>(30)

  const duration = computed(() => (track.value ? trackDuration(track.value) : 0))
  const active = computed(() => t.value !== null)

  const playFrac = computed(() =>
    t.value === null || !track.value ? null : fracAtTime(track.value, t.value),
  )

  /** Hover previews only while paused — during playback the playhead owns the views. */
  const cursorFrac = computed<number | null>(() =>
    !playing.value && hoverFrac.value !== null ? hoverFrac.value : playFrac.value,
  )
  const cursorT = computed<number | null>(() => {
    if (!playing.value && hoverFrac.value !== null && track.value) return timeAtFrac(track.value, hoverFrac.value)
    return t.value
  })

  function clamp(sec: number) {
    return Math.max(0, Math.min(duration.value, sec))
  }

  function seek(sec: number) {
    t.value = clamp(sec)
  }
  function seekFrac(frac: number) {
    if (!track.value) return
    seek(timeAtFrac(track.value, frac))
  }
  function step(deltaSec: number) {
    seek((t.value ?? 0) + deltaSec)
  }

  // ── rAF loop ────────────────────────────────────────────────────────────
  let raf: number | null = null
  let last: number | null = null

  function frame(now: number) {
    raf = null
    if (!playing.value) return
    if (last !== null) {
      // Clamp dt so a stalled frame (tab switch, GC) can't teleport the playhead.
      const dt = Math.min(0.25, (now - last) / 1000)
      const next = (t.value ?? 0) + dt * speed.value
      if (next >= duration.value) {
        t.value = duration.value
        pause()
        return
      }
      t.value = next
    }
    last = now
    raf = requestAnimationFrame(frame)
  }

  function play() {
    if (!track.value || duration.value <= 0) return
    if (t.value === null || t.value >= duration.value - 0.5) t.value = 0
    hoverFrac.value = null
    playing.value = true
    last = null
    if (raf === null && typeof requestAnimationFrame !== 'undefined') raf = requestAnimationFrame(frame)
  }
  function pause() {
    playing.value = false
    last = null
    if (raf !== null) {
      cancelAnimationFrame(raf)
      raf = null
    }
  }
  function toggle() {
    if (playing.value) pause()
    else play()
  }
  function reset() {
    pause()
    t.value = null
  }

  // Stop when the tab is hidden — no point animating an invisible page.
  function onVisibility() {
    if (document.hidden) pause()
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility)
  }

  // A new track (different activity) invalidates the playhead.
  watch(track, () => reset())

  onScopeDispose(() => {
    pause()
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
  })

  return {
    t,
    hoverFrac,
    playing,
    speed,
    duration,
    active,
    playFrac,
    cursorFrac,
    cursorT,
    seek,
    seekFrac,
    step,
    play,
    pause,
    toggle,
    reset,
  }
}

export type Playhead = ReturnType<typeof usePlayhead>
