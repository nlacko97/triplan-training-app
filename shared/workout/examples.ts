import type { WorkoutSport } from './types'

/**
 * Cheat-sheet examples for the builder's syntax help. Each one is
 * unit-tested to parse cleanly (tests/unit/workoutText.test.ts).
 */
export type SyntaxItem = { code: string; note: string }
export type SyntaxSection = { title: string; items: SyntaxItem[] }

export function syntaxExamples(sport: WorkoutSport): SyntaxSection[] {
  const run = sport !== 'bike'
  const common: SyntaxSection[] = [
    {
      title: 'Steps',
      items: [
        { code: '- 10m Z2' + (run ? ' Pace' : ''), note: 'Every step is a line starting with "- "' },
        { code: '- 1h30m15s 65%' + (run ? ' Pace' : ''), note: 'Time: h, m, s (m = minutes)' },
        { code: run ? "- 5' Z2 Pace" : "- 5'30\" 60%", note: "' and \" also work" },
        { code: '- 400mtr Z5' + (run ? ' Pace' : ''), note: 'Metres are mtr; also km, mi, y' },
        { code: run ? '- Strides 20s Z5 Pace' : '- Spin up 1m 60% 110rpm', note: 'Text before the duration is the cue on the watch' },
      ],
    },
    {
      title: 'Repeats & phases',
      items: [
        { code: 'Main set 5x\n- 3m Z4' + (run ? ' Pace' : '') + '\n- 2m Z1' + (run ? ' Pace' : ''), note: 'Lowercase Nx on its own line, steps right below, blank line to end' },
        { code: 'Warmup\n- 15m Z1' + (run ? ' Pace' : ''), note: 'Marks the next step as warmup (same for Cooldown)' },
      ],
    },
  ]
  const targets: SyntaxSection = run
    ? {
        title: 'Run targets',
        items: [
          { code: '- 10m Z2 Pace', note: 'Pace zone (a bare Z2 would be POWER)' },
          { code: '- 5m 4:30/km Pace', note: 'Absolute pace; also /mi /400m /100m' },
          { code: '- 5m 4:30-4:45/km Pace', note: 'Pace range (no spaces around -)' },
          { code: '- 10m 90-95% Pace', note: '% of threshold pace' },
          { code: '- 20m Z2 HR', note: 'HR zone' },
          { code: '- 20m 80-85% LTHR', note: '% of threshold HR (% HR = of max)' },
          { code: '- 10m ramp Z1-Z3 Pace', note: 'Ramp from → to (the watch gets the whole range)' },
          { code: '- Cooldown 10m Z1 Pace press lap', note: 'Step ends on lap press (Garmin)' },
        ],
      }
    : {
        title: 'Ride targets',
        items: [
          { code: '- 10m 75%', note: '% of FTP' },
          { code: '- 10m 88-94%', note: '% FTP range' },
          { code: '- 5m 250w', note: 'Watts; ranges 230-250w' },
          { code: '- 20m Z2', note: 'Power zone; Z2-Z3 range; SS = sweet spot' },
          { code: '- 3m 110% MMP 5m', note: '% of your 5-min best power' },
          { code: '- 10m ramp 50-75%', note: 'Ramp (on Garmin it arrives as one power range)' },
          { code: '- 20m 90% 85-95rpm', note: 'Add a cadence target' },
          { code: '- 30m Z2 HR', note: 'HR target instead of power' },
          { code: '- 20m freeride', note: 'ERG off for this step' },
          { code: '- Sprint 10s maxeffort', note: 'All-out, no target' },
        ],
      }
  return [common[0]!, targets, common[1]!]
}
