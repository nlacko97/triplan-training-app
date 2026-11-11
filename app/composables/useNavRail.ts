/**
 * Desktop rail preferences, kept in cookies so the server renders the same
 * layout the athlete left (no width jump on load).
 *  - `collapsed`: icons only. Unset until the athlete chooses; then the rail
 *    starts collapsed below 1280px and open above.
 *  - `closedGroups`: ids of sections folded shut (labels mode only).
 */
export function useNavRail() {
  const maxAge = 60 * 60 * 24 * 365
  const pref = useCookie<boolean | null>('nav-rail-collapsed', { default: () => null, maxAge, sameSite: 'lax' })
  const closedGroups = useCookie<string[]>('nav-groups-closed', { default: () => [], maxAge, sameSite: 'lax' })

  const collapsed = computed(() => pref.value === true)

  function toggle() {
    pref.value = !collapsed.value
  }
  function toggleGroup(id: string) {
    closedGroups.value = closedGroups.value.includes(id)
      ? closedGroups.value.filter((g) => g !== id)
      : [...closedGroups.value, id]
  }
  const isGroupOpen = (id: string) => !closedGroups.value.includes(id)
  /** Open a section without toggling (used when the current page lives in it). */
  function openGroup(id: string) {
    if (closedGroups.value.includes(id)) closedGroups.value = closedGroups.value.filter((g) => g !== id)
  }
  /** First visit on a narrow desktop window: start collapsed. */
  function applyResponsiveDefault() {
    if (pref.value === null && window.innerWidth < 1280) pref.value = true
  }

  return { collapsed, toggle, isGroupOpen, toggleGroup, openGroup, applyResponsiveDefault }
}
