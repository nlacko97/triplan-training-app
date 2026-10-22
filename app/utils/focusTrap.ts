import { nextTick, onBeforeUnmount, watch, type Ref } from 'vue'

const FOCUSABLE = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

export function focusableWithin(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.hasAttribute('inert') && el.getClientRects().length > 0,
  )
}

type Trap = { root: () => HTMLElement | null; onEscape?: () => void }

// Only the top-most open dialog handles Tab / Escape, so a confirm dialog
// stacked on a sheet doesn't close both on one keypress.
const stack: Trap[] = []

function onKeydown(e: KeyboardEvent) {
  const top = stack[stack.length - 1]
  const root = top?.root()
  if (!top || !root) return
  if (e.key === 'Escape') {
    if (top.onEscape) {
      e.preventDefault()
      e.stopPropagation()
      top.onEscape()
    }
    return
  }
  if (e.key !== 'Tab') return
  const items = focusableWithin(root)
  if (items.length === 0) {
    e.preventDefault()
    root.focus()
    return
  }
  const first = items[0]!
  const last = items[items.length - 1]!
  const active = document.activeElement as HTMLElement | null
  if (e.shiftKey && (active === first || !root.contains(active))) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && (active === last || !root.contains(active))) {
    e.preventDefault()
    first.focus()
  }
}

/**
 * Modal focus management: while `active` is true, focus moves into
 * `container` (first `[data-autofocus]`, else first focusable, else the
 * container itself), Tab cycles inside it, Escape calls `onEscape`, and focus
 * returns to the previously focused element on close.
 */
export function useFocusTrap(
  container: Ref<HTMLElement | null>,
  active: Ref<boolean>,
  onEscape?: () => void,
) {
  const trap: Trap = { root: () => container.value, onEscape }
  let restoreTo: HTMLElement | null = null

  function activate() {
    if (typeof document === 'undefined') return
    restoreTo = document.activeElement as HTMLElement | null
    if (stack.length === 0) document.addEventListener('keydown', onKeydown, true)
    stack.push(trap)
    nextTick(() => {
      const root = container.value
      if (!root) return
      const target =
        root.querySelector<HTMLElement>('[data-autofocus]') ?? focusableWithin(root)[0] ?? root
      target.focus({ preventScroll: true })
    })
  }

  function deactivate() {
    const i = stack.indexOf(trap)
    if (i === -1) return
    stack.splice(i, 1)
    if (stack.length === 0) document.removeEventListener('keydown', onKeydown, true)
    const el = restoreTo
    restoreTo = null
    if (el && typeof el.focus === 'function' && document.contains(el)) el.focus({ preventScroll: true })
  }

  watch(
    active,
    (on) => {
      if (on) activate()
      else deactivate()
    },
    { immediate: true, flush: 'post' },
  )
  onBeforeUnmount(deactivate)
}
