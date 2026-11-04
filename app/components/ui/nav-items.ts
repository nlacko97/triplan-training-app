import { h, type Component } from 'vue'

/**
 * Single source of truth for the navigation items. Used by both <NavBottom>
 * (mobile) and <NavRail> (desktop) so the IA stays in sync.
 */

export type NavItem = {
  to: string
  label: string
  icon: Component
}

const Icon = (path: string) =>
  ({
    setup() {
      return () =>
        h(
          'svg',
          {
            viewBox: '0 0 24 24',
            fill: 'none',
            stroke: 'currentColor',
            'stroke-width': 1.8,
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
            'aria-hidden': 'true',
            focusable: 'false',
          },
          [h('path', { d: path })],
        )
    },
  }) as unknown as Component

const HomeIcon = Icon('m3 12 9-9 9 9M5 10v10h14V10')
const PlanIcon = Icon('M5 4h14v16H5zM5 9h14M9 4v16M14 13l2 2 4-4')
const CoachIcon = Icon('M4 5h16v10H7l-3 4z')
const CalendarIcon = Icon('M3 4h18v18H3zM16 2v4M8 2v4M3 10h18')
const StatsIcon = Icon('M3 3v18h18M7 16V9M12 16v-4M17 16v-7')
const ActivitiesIcon = Icon('M3 12h4l3-8 4 16 3-8h4')
const HealthIcon = Icon(
  'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 1 0-7.78 7.78L12 21l8.84-8.61a5.5 5.5 0 0 0 0-7.78z',
)
const TechniqueIcon = Icon('M4 18c3-9 5-9 8 0s5 9 8 0M4 6h16')
const WorkoutsIcon = Icon('M3 20h3v-6H3zM8 20h3V9H8zM13 20h3v-9h-3zM18 20h3V4h-3z')
const RecordsIcon = Icon('M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3')
const FriendsIcon = Icon('M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 3.2a4 4 0 0 1 0 7.6M22 21a7 7 0 0 0-5-6.7')
const SeasonIcon = Icon('M3 20h18M4 20l6-10 3 5 2-3 5 8M15 4h5v3h-5z')
const RacesIcon = Icon('M5 21V4M5 4h11l-2 4 2 4H5')
const SettingsIcon = Icon(
  'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm8.94 4a8 8 0 0 0-.1-1.3l2-1.5-2-3.5-2.3.9a8 8 0 0 0-2.2-1.3L16 3h-4l-.3 2.3a8 8 0 0 0-2.2 1.3l-2.3-.9-2 3.5 2 1.5a8 8 0 0 0 0 2.6l-2 1.5 2 3.5 2.3-.9a8 8 0 0 0 2.2 1.3L12 21h4l.3-2.3a8 8 0 0 0 2.2-1.3l2.3.9 2-3.5-2-1.5a8 8 0 0 0 .1-1.3z',
)
const AnalysesIcon = Icon('M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5')
const IdeasIcon = Icon('M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z')
const UsageIcon = Icon('M3 3v18h18M7 16V9M12 16v-4M17 16v-7')
export const MoreIcon = Icon('M5 12h.01M12 12h.01M19 12h.01')

/** Always visible: the mobile bottom bar's five slots, top of the desktop rail. */
export const primaryNavItems: NavItem[] = [
  { to: '/', label: 'Home', icon: HomeIcon },
  { to: '/plan', label: 'Plan', icon: PlanIcon },
  { to: '/coach', label: 'Coach', icon: CoachIcon },
  { to: '/calendar', label: 'Calendar', icon: CalendarIcon },
  { to: '/fitness', label: 'Fitness', icon: StatsIcon },
]

/** Behind "More" on mobile; listed below the primary items on desktop. */
export const secondaryNavItems: NavItem[] = [
  { to: '/activities', label: 'Activities', icon: ActivitiesIcon },
  { to: '/workouts', label: 'Workouts', icon: WorkoutsIcon },
  { to: '/friends', label: 'Friends', icon: FriendsIcon },
  { to: '/health', label: 'Health', icon: HealthIcon },
  { to: '/technique', label: 'Technique', icon: TechniqueIcon },
  { to: '/season', label: 'Season', icon: SeasonIcon },
  { to: '/races', label: 'Races', icon: RacesIcon },
  { to: '/records', label: 'Records', icon: RecordsIcon },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
]

export const adminNavItems: NavItem[] = [
  { to: '/admin/analyses', label: 'Analyses', icon: AnalysesIcon },
  { to: '/admin/ai-usage', label: 'AI usage', icon: UsageIcon },
  { to: '/admin/features', label: 'Feature wall', icon: IdeasIcon },
]

/** Every non-admin destination, in display order. */
export const navItems: NavItem[] = [...primaryNavItems, ...secondaryNavItems]

export function isNavActive(path: string, to: string): boolean {
  if (to === '/') return path === '/'
  return path === to || path.startsWith(`${to}/`)
}
