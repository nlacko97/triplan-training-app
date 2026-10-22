import { reactive, readonly } from 'vue'

/**
 * Promise-based replacement for `window.confirm()`, rendered by the single
 * <UiConfirmDialog /> mounted in app.vue (accessible: role=alertdialog,
 * focus trap, Escape cancels, focus returns to the trigger).
 *
 *   const { confirm } = useConfirm()
 *   if (!(await confirm({ title: 'Delete race?', tone: 'danger' }))) return
 */
export type ConfirmOptions = {
  title: string
  message?: string
  confirmLabel?: string
  cancelLabel?: string
  /** `danger` styles the confirm button as destructive. */
  tone?: 'default' | 'danger'
}

type ConfirmState = {
  open: boolean
  options: ConfirmOptions
  resolve: ((ok: boolean) => void) | null
}

// Client-only interaction state — module scope is fine because confirm() is
// only ever invoked from user events in the browser.
const state = reactive<ConfirmState>({
  open: false,
  options: { title: '' },
  resolve: null,
})

function settle(ok: boolean) {
  const resolve = state.resolve
  state.open = false
  state.resolve = null
  resolve?.(ok)
}

function confirm(options: ConfirmOptions | string): Promise<boolean> {
  // A second request while one is open cancels the first.
  if (state.resolve) settle(false)
  state.options = typeof options === 'string' ? { title: options } : options
  state.open = true
  return new Promise<boolean>((resolve) => {
    state.resolve = resolve
  })
}

export function useConfirm() {
  return {
    confirm,
    state: readonly(state),
    accept: () => settle(true),
    cancel: () => settle(false),
  }
}
