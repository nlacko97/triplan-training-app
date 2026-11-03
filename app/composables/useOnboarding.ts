import type { OnboardingState } from '~~/shared/schemas/onboarding'
import { refreshCurrentUser } from './useCurrentUser'

/**
 * Shared client-side hook for the onboarding state. Used by every wizard step
 * and the dashboard banner; backed by /api/onboarding/state.
 */
export function useOnboardingState() {
  return useState<OnboardingState | null>('onboarding-state', () => null)
}

export async function refreshOnboardingState() {
  const state = useOnboardingState()
  const headers = import.meta.server ? useRequestHeaders(['cookie']) : undefined
  state.value = await $fetch<OnboardingState>('/api/onboarding/state', { headers })
  return state.value
}

export type StepId = 'connect' | 'profile' | 'metrics' | 'races'

export const stepOrder: StepId[] = ['connect', 'profile', 'metrics', 'races']

export const stepLabels: Record<StepId, string> = {
  connect: 'Data',
  profile: 'Profile',
  metrics: 'Metrics',
  races: 'Races',
}

export function isStepDone(state: OnboardingState | null, step: StepId): boolean {
  if (!state) return false
  if (step === 'connect') return state.sources.garmin || state.sources.intervals
  if (step === 'profile') return state.profile.saved
  if (step === 'metrics') return state.metrics.saved
  return state.races.count > 0
}

export async function completeOnboarding() {
  // Client-side only — called from a button click.
  await $fetch('/api/onboarding/complete', { method: 'POST' })
  await refreshCurrentUser()
}
