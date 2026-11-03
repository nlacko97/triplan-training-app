import type { WorkoutSport } from './types'

/**
 * Starting points for the builder. Each is unit-tested to parse with no
 * warnings and is part of the intervals golden corpus.
 *
 * Easy running is prescribed by HR (`Z1-Z2 HR`), since HR zones track the
 * athlete better than a pace band on hills and in heat. Quality running is by
 * % of threshold pace, so it scales when the threshold changes. Bike work is
 * by % FTP.
 */

export type WorkoutTemplate = {
  id: string
  name: string
  /** One line: what it's for. */
  blurb: string
  text: string
}

const RUN: WorkoutTemplate[] = [
  {
    id: 'run-easy',
    name: 'Easy aerobic',
    blurb: 'Steady Z1–Z2 by heart rate',
    text: '- Easy 45m Z1-Z2 HR',
  },
  {
    id: 'run-strides',
    name: 'Easy + strides',
    blurb: 'Aerobic run with 6 relaxed fast strides',
    text: 'Warmup\n- 20m Z1-Z2 HR\n\nStrides 6x\n- Stride 20s Z5 Pace\n- Walk back 40s Z1 HR\n\nCooldown\n- 10m Z1-Z2 HR',
  },
  {
    id: 'run-threshold',
    name: 'Threshold intervals',
    blurb: '4 × 8 min at threshold pace',
    text: 'Warmup\n- 15m Z1-Z2 HR\n\nThreshold 4x\n- 8m 97-100% Pace\n- Jog 2m Z1 HR\n\nCooldown\n- 10m Z1 HR',
  },
  {
    id: 'run-vo2',
    name: 'VO2 max 5×3′',
    blurb: 'Hard 3-minute reps, equal-ish recovery',
    text: 'Warmup\n- 15m Z1-Z2 HR\n\nVO2 5x\n- 3m 105-108% Pace\n- Jog 2m30s Z1 HR\n\nCooldown\n- 10m Z1 HR',
  },
  {
    id: 'run-track',
    name: 'Track 6×800',
    blurb: 'Distance reps on the track',
    text: 'Warmup\n- 2km Z1-Z2 HR\n\nTrack 6x\n- 800mtr 103-106% Pace\n- Jog 400mtr Z1 HR\n\nCooldown\n- 1.5km Z1 HR',
  },
  {
    id: 'run-long',
    name: 'Long run, fast finish',
    blurb: 'Easy long run, last 15 min near threshold',
    text: '- Long run 75m Z1-Z2 HR\n- Fast finish 15m 90-95% Pace\n- Cooldown 5m Z1 HR',
  },
  {
    id: 'run-brick',
    name: 'Brick run',
    blurb: 'Off the bike: settle, then race effort',
    text: '- Settle 5m Z2 HR\n- Race effort 20m 88-92% Pace\n- Cooldown 5m Z1 HR',
  },
  {
    id: 'run-tt',
    name: '30-min time trial',
    blurb: 'Even-paced TT to set threshold pace and LTHR',
    text: 'Warmup\n- 15m Z1-Z2 HR\n\nStrides 3x\n- Stride 20s Z5 Pace\n- 40s Z1 HR\n\n- Easy 3m Z1 HR\n- Time trial 30m 98-102% Pace press lap\n- Cooldown 10m Z1 HR',
  },
]

const BIKE: WorkoutTemplate[] = [
  {
    id: 'bike-endurance',
    name: 'Endurance',
    blurb: 'Steady Z2 with a cadence target',
    text: '- Endurance 90m Z2 85-95rpm',
  },
  {
    id: 'bike-sweetspot',
    name: 'Sweet spot 3×12′',
    blurb: 'Big aerobic gains for the time',
    text: 'Warmup\n- 15m ramp 50-75%\n\nSweet spot 3x\n- 12m 88-94% 85-95rpm\n- 4m 55%\n\nCooldown\n- 10m 50%',
  },
  {
    id: 'bike-threshold',
    name: 'Threshold 2×20′',
    blurb: 'Classic FTP builder',
    text: 'Warmup\n- 15m ramp 50-75%\n\nThreshold 2x\n- 20m 95-100% 85-95rpm\n- 5m 55%\n\nCooldown\n- 10m 50%',
  },
  {
    id: 'bike-vo2',
    name: 'VO2 max 5×4′',
    blurb: 'Hard 4-minute efforts',
    text: 'Warmup\n- 15m ramp 50-75%\n\nVO2 5x\n- 4m 110-118%\n- 4m 50%\n\nCooldown\n- 10m 50%',
  },
  {
    id: 'bike-overunder',
    name: 'Over-unders',
    blurb: 'Surges above FTP inside threshold blocks',
    text: 'Warmup\n- 15m ramp 50-75%\n\nOver-under 3x\n- Under 2m 92%\n- Over 1m 108%\n- Under 2m 92%\n- Over 1m 108%\n- Easy 4m 55%\n\nCooldown\n- 10m 50%',
  },
  {
    id: 'bike-sprints',
    name: 'Sprints',
    blurb: 'Neuromuscular: short all-out efforts',
    text: 'Warmup\n- 15m ramp 50-75%\n\nSprints 6x\n- Sprint 10s maxeffort\n- 4m50s 50%\n\nCooldown\n- 10m 50%',
  },
  {
    id: 'bike-ftp',
    name: 'FTP test (20 min)',
    blurb: 'Warm up, blow-out effort, then 20 min all out',
    text: 'Warmup\n- 10m ramp 50-75%\n- 5m 105%\n- 5m 50%\n\n- Test 20m freeride press lap\n- Cooldown 10m 50%',
  },
  {
    id: 'bike-cadence',
    name: 'Cadence drills',
    blurb: 'Spin-ups at easy power',
    text: 'Warmup\n- 10m 55%\n\nSpin-ups 6x\n- Spin up 1m 60% 110-120rpm\n- 2m 55% 85-90rpm\n\nCooldown\n- 10m 50%',
  },
]

export function workoutTemplates(sport: WorkoutSport): WorkoutTemplate[] {
  return sport === 'run' ? RUN : sport === 'bike' ? BIKE : []
}
