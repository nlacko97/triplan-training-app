/**
 * The full feature catalogue for the feature pages: every athlete-facing
 * feature TriPlan ships, with what you get out of it, who it's for, what it
 * needs and where it lives in the app. Keep it honest: only list features
 * that exist, and say what they need.
 */

export type FeatureArea = 'plan' | 'adapt' | 'coach' | 'recovery' | 'analysis' | 'watch' | 'progress' | 'race' | 'friends' | 'season' | 'data'
export type FeatureSport = 'run' | 'ride' | 'tri'
/** Live demo component to show for this feature, if there is one. */
export type FeatureDemo =
  | 'race' | 'week' | 'month' | 'sunday' | 'chat' | 'today' | 'proposal' | 'notebook' | 'ring' | 'hrv' | 'sleep'
  | 'debrief' | 'telemetry' | 'planactual' | 'zones' | 'ghost' | 'builder' | 'watch' | 'fitness' | 'record' | 'form'
  | 'raceplan' | 'friends' | 'shared' | 'pulse' | 'wrapped'

export type Feature = {
  id: string
  area: FeatureArea
  title: string
  /** The outcome, in the athlete's words. */
  get: string
  /** What it actually does. */
  what: string
  sports: FeatureSport[]
  /** What you need for it to work. */
  needs: string
  where: string
  demo?: FeatureDemo
  key?: boolean
}

export const AREAS: { key: FeatureArea; label: string; line: string }[] = [
  { key: 'plan', label: 'Planning', line: 'A plan built around your race and your hours.' },
  { key: 'adapt', label: 'Re-planning', line: 'A week that moves when life does.' },
  { key: 'coach', label: 'AI coach', line: 'Ask anything. It answers with your data.' },
  { key: 'recovery', label: 'Recovery', line: 'A morning check against your own normal.' },
  { key: 'analysis', label: 'Session analysis', line: 'Every session read back to you.' },
  { key: 'watch', label: 'Workouts & watch', line: 'Structured workouts on your wrist.' },
  { key: 'progress', label: 'Progress', line: 'Proof the work is working.' },
  { key: 'race', label: 'Race day', line: 'Paced, predicted and fuelled.' },
  { key: 'friends', label: 'Friends', line: 'Train together without oversharing.' },
  { key: 'season', label: 'Season Wrapped', line: 'Your year, as a story to share.' },
  { key: 'data', label: 'Data & privacy', line: 'Your history in, everything out.' },
]

const ALL: FeatureSport[] = ['run', 'ride', 'tri']

export const FEATURES: Feature[] = [
  // planning
  { id: 'season', area: 'plan', key: true, title: 'Season plan to your A-race', get: 'You always know what today is for.', what: 'An outline from today to race day: base, build, peak and taper, with deload weeks built in.', sports: ALL, needs: 'A race date and your weekly hours', where: 'Plan', demo: 'race' },
  { id: 'rolling', area: 'plan', key: true, title: 'Weeks drafted from what you did', get: 'The plan never runs ahead of you.', what: 'Each week is written from the one you actually trained, your notes and your recovery, not from a fixed PDF.', sports: ALL, needs: 'Synced activities', where: 'Plan', demo: 'week' },
  { id: 'rules', area: 'plan', title: 'A good coach’s rules, built in', get: 'No accidental back-to-back hard days.', what: 'Hard days never stack, weekly load is capped, quality comes before volume. The same rules check every change.', sports: ALL, needs: 'Nothing', where: 'Everywhere the plan changes' },
  { id: 'board', area: 'plan', title: 'Drag-and-drop week board', get: 'Move things yourself, safely.', what: 'Drag a session to another day. The board warns before you stack hard days.', sports: ALL, needs: 'Nothing', where: 'Plan', demo: 'week' },
  { id: 'tests', area: 'plan', title: 'Tests when a number is missing', get: 'Targets that fit you from week one.', what: 'No threshold for a sport yet? The first week schedules the test it needs.', sports: ALL, needs: 'Nothing', where: 'Onboarding, Plan' },
  { id: 'custom', area: 'plan', title: 'Your own sessions', get: 'The club ride counts too.', what: 'Add a session of your own; it joins the plan and the rules see it.', sports: ALL, needs: 'Nothing', where: 'Plan' },
  { id: 'calendar', area: 'plan', title: 'Training calendar', get: 'Where the hours went, at a glance.', what: 'Month view with sport marks, weekly hours, sport balance and your weekly rhythm.', sports: ALL, needs: 'Synced activities', where: 'Calendar', demo: 'month' },
  // adapting
  { id: 'sunday', area: 'adapt', key: true, title: 'Sunday re-plan', get: 'Next week is ready before you ask.', what: 'Sunday evening: last week reviewed, next week drafted with a line on why. Email optional. Nothing changes until you accept.', sports: ALL, needs: 'A rolling plan', where: 'Plan, email', demo: 'sunday' },
  { id: 'life', area: 'adapt', key: true, title: 'Re-plan when life happens', get: 'Travel and busy days stop wrecking the week.', what: 'Tell the coach what changed. It redrafts the week by the rules and shows you the diff.', sports: ALL, needs: 'Nothing', where: 'Coach, Plan', demo: 'chat' },
  { id: 'soften', area: 'adapt', title: 'Bad night, easier day', get: 'Fewer sessions that dig a hole.', what: 'When recovery sags, today’s hard session swaps for an easy one and moves on. With your OK.', sports: ALL, needs: 'A watch that records HRV and sleep', where: 'Home, Plan', demo: 'today' },
  { id: 'reflow', area: 'adapt', title: 'Missed-session reflow', get: 'A missed key session finds a new home.', what: 'Missed a key session mid-week? It proposes where it can go and previews the change.', sports: ALL, needs: 'Nothing', where: 'Plan' },
  { id: 'checkin', area: 'adapt', title: 'Weekly check-in', get: 'Your week, in your words, shapes the next.', what: 'Note what stood out: niggles, wins, context for next week.', sports: ALL, needs: 'Nothing', where: 'Plan' },
  // coach
  { id: 'chat', area: 'coach', key: true, title: 'Coach chat on your data', get: 'Real answers at 6 a.m.', what: 'Ask about any session, your recovery or your plan. It reads your data through tools, never guesses.', sports: ALL, needs: 'Nothing', where: 'Coach', demo: 'proposal' },
  { id: 'cards', area: 'coach', title: 'Changes as cards, with undo', get: 'Nothing changes behind your back.', what: 'Plan edits, notes and threshold updates arrive as cards. Apply them, or undo later.', sports: ALL, needs: 'Nothing', where: 'Coach', demo: 'proposal' },
  { id: 'notebook', area: 'coach', key: true, title: 'A notebook you can read', get: 'It remembers your knee, so you don’t have to.', what: 'Injuries, tests, preferences and constraints the coach keeps on you. Edit or archive any note.', sports: ALL, needs: 'Nothing', where: 'Settings → What my coach knows', demo: 'notebook' },
  { id: 'checked', area: 'coach', title: 'Numbers checked against your data', get: 'Answers you can trust.', what: 'If a reply quotes a pace, heart rate or power that isn’t in your data, it’s sent back and rewritten.', sports: ALL, needs: 'Nothing', where: 'Coach' },
  { id: 'mcp', area: 'coach', title: 'Bring your own AI', get: 'Use Claude or ChatGPT if you prefer.', what: 'Connect your own assistant over MCP; it gets the same read and draft tools.', sports: ALL, needs: 'An MCP-capable assistant', where: 'MCP endpoint' },
  // recovery
  { id: 'ready', area: 'recovery', key: true, title: 'Morning readiness', get: 'Go hard when you’re ready.', what: 'HRV, sleep, resting heart rate, Body Battery and form, read into one call: go, or soften.', sports: ALL, needs: 'A watch that records HRV and sleep', where: 'Home, Health', demo: 'ring' },
  { id: 'baseline', area: 'recovery', title: 'HRV against your own normal', get: 'Compared with you, not an average.', what: '7-day HRV against your 60-day baseline band, and a warning when data goes stale.', sports: ALL, needs: 'Overnight HRV', where: 'Health', demo: 'hrv' },
  { id: 'sleep', area: 'recovery', title: 'Sleep, night by night', get: 'See what last night really was.', what: 'Stages, duration and score against what you need.', sports: ALL, needs: 'A watch that tracks sleep', where: 'Health', demo: 'sleep' },
  { id: 'recload', area: 'recovery', title: 'Recovery vs load', get: 'See if recovery keeps up with training.', what: 'Fatigue plotted against readiness, so a dip that doesn’t rebound stands out.', sports: ALL, needs: 'HRV and synced activities', where: 'Health' },
  // analysis
  { id: 'debrief', area: 'analysis', key: true, title: 'Debrief after every session', get: 'Know if it worked, in two lines.', what: 'After each sync the coach writes a short read. You rate the effort and add a line; it’s remembered.', sports: ALL, needs: 'Synced activities', where: 'Home, Activity', demo: 'debrief' },
  { id: 'reps', area: 'analysis', title: 'Reps found automatically', get: 'Every interval, measured.', what: 'Work intervals found from the workout or your laps (never km splits), with power, pace and heart rate per rep.', sports: ALL, needs: 'Synced activities', where: 'Activity', demo: 'telemetry' },
  { id: 'planactual', area: 'analysis', title: 'Plan vs actual', get: 'Did you hit the targets?', what: 'Each planned step against what you did: inside the band, outside, or a touch quick.', sports: ALL, needs: 'A planned structured session', where: 'Activity', demo: 'planactual' },
  { id: 'zones', area: 'analysis', title: 'Zones and heart-rate drift', get: 'Was easy actually easy?', what: 'Time in zone, plus decoupling with a flag when it isn’t reliable.', sports: ALL, needs: 'Heart rate; power or pace', where: 'Activity', demo: 'zones' },
  { id: 'swim', area: 'analysis', title: 'Swim sets, 100 m by 100 m', get: 'Pool sessions that make sense.', what: 'Sets rebuilt from your lengths, split per 100 m, rest steps recognised.', sports: ['tri'], needs: 'Pool swims from your watch', where: 'Activity' },
  { id: 'ghost', area: 'analysis', title: 'Ghost replay', get: 'Race your past self on the same loop.', what: 'Replay a session with a ghost of the same route or a recent one, the gap read out as you scrub.', sports: ['run', 'ride', 'tri'], needs: 'GPS activities', where: 'Activity', demo: 'ghost' },
  // workouts & watch
  { id: 'builder', area: 'watch', key: true, title: 'Workout builder', get: 'Write a workout like a text message.', what: 'Plain-text workouts (the intervals.icu syntax), with the structure drawn as you type.', sports: ALL, needs: 'Nothing', where: 'Workouts', demo: 'builder' },
  { id: 'send', area: 'watch', key: true, title: 'Send to your watch', get: 'Targets on your wrist, not in your head.', what: 'Every planned session, with steps and targets in pace, watts or heart rate, sent to Garmin.', sports: ALL, needs: 'A Garmin watch', where: 'Plan, Workouts', demo: 'watch' },
  { id: 'stale', area: 'watch', title: 'Watch copy kept honest', get: 'Never run an old version.', what: 'Change a session after sending it and the app flags the watch copy as out of date.', sports: ALL, needs: 'A Garmin watch', where: 'Plan' },
  { id: 'library', area: 'watch', title: 'Workout library', get: 'Your favourite sessions, ready to reuse.', what: 'Save builder workouts, filter by sport, open and schedule them again.', sports: ALL, needs: 'Nothing', where: 'Workouts' },
  // progress
  { id: 'fitness', area: 'progress', key: true, title: 'Fitness, fatigue and form', get: 'Watch the engine build.', what: 'Fitness (CTL), fatigue (ATL) and form across the season.', sports: ALL, needs: 'Synced activities', where: 'Fitness', demo: 'fitness' },
  { id: 'records', area: 'progress', key: true, title: 'Records that find themselves', get: 'Every PR, without logging a thing.', what: 'Power, run and swim bests found in your files, all-time and this season.', sports: ALL, needs: 'Synced activities', where: 'Records', demo: 'record' },
  { id: 'form', area: 'progress', title: 'Run form at your usual pace', get: 'Know what to fix in your stride.', what: 'Cadence, bounce, ground contact and balance, judged with pace taken out, each with something to try.', sports: ['run', 'tri'], needs: 'A watch with running dynamics', where: 'Technique', demo: 'form' },
  { id: 'swimeff', area: 'progress', title: 'Swim efficiency', get: 'See your stroke get longer.', what: 'Distance per stroke against stroke rate, with SWOLF as a trend.', sports: ['tri'], needs: 'Pool swims', where: 'Technique' },
  { id: 'durability', area: 'progress', title: 'Durability', get: 'How well you hold up late.', what: 'Heart-rate drift against duration, and power fresh vs after 1,000s of kJ.', sports: ['ride', 'tri'], needs: 'Long sessions with power or HR', where: 'Stats' },
  { id: 'streaks', area: 'progress', title: 'Consistency and streaks', get: 'Small wins, counted.', what: 'Current and longest streaks, days trained per week.', sports: ALL, needs: 'Synced activities', where: 'Stats' },
  { id: 'thresholds', area: 'progress', title: 'New thresholds, spotted', get: 'Zones that keep up with you.', what: 'Detects when your efforts say a threshold moved, and asks before changing it.', sports: ALL, needs: 'Hard efforts in your data', where: 'Settings → Metrics, coach cards' },
  { id: 'river', area: 'progress', title: 'Season timeline', get: 'The whole season on one line.', what: 'A zoomable timeline from plan start to race day, with load or time per day.', sports: ALL, needs: 'A plan', where: 'Season' },
  // race
  { id: 'raceplan', area: 'race', key: true, title: 'Race plan from your course', get: 'Every climb, paced.', what: 'Upload the course GPX; power or pace targets come per segment over the profile.', sports: ['tri', 'ride', 'run'], needs: 'The course GPX', where: 'Races', demo: 'raceplan' },
  { id: 'splits', area: 'race', title: 'Predicted splits, checked', get: 'A finish time you can believe.', what: 'Swim, T1, bike, T2 and run predicted, and the model checked against your past races.', sports: ['tri'], needs: 'Past races help', where: 'Races' },
  { id: 'whatif', area: 'race', title: 'Race what-if', get: 'Know what an extra 10 W costs you.', what: 'Change the inputs (power, wetsuit and more) and see the splits move.', sports: ['tri'], needs: 'A race plan', where: 'Races', demo: 'raceplan' },
  { id: 'fuel', area: 'race', title: 'Hour-by-hour fuel plan', get: 'No guessing gels at km 60.', what: 'Carbs, fluid and sodium per hour, by where you are in the race.', sports: ['tri', 'ride', 'run'], needs: 'A race plan', where: 'Races' },
  // friends
  { id: 'timeline', area: 'friends', key: true, title: 'Friends timeline', get: 'See the people you train with.', what: 'Friends’ sessions with highlights (longest run since…, day 5 in a row) and five reactions: Nod, Fire, Quick, Grit, Flow.', sports: ALL, needs: 'A friend on TriPlan', where: 'Friends', demo: 'friends' },
  { id: 'privacy', area: 'friends', title: 'Privacy by design', get: 'Share the session, not your body.', what: 'Per friend: nothing, sessions, or sessions with load. Never heart rate, HRV, sleep, maps, plan or notes.', sports: ALL, needs: 'Nothing', where: 'Friends' },
  { id: 'together', area: 'friends', title: 'Trained together', get: 'Shared sessions, told as one story.', what: 'Sessions done side by side are detected and shown as one card.', sports: ALL, needs: 'GPS, or confirm by hand', where: 'Friends, Activity' },
  { id: 'trainwith', area: 'friends', title: 'Train with…', get: 'Same session, your own paces.', what: 'Invite a friend to a session; relative targets resolve to each athlete. Clashes show as warnings.', sports: ALL, needs: 'A friend on TriPlan', where: 'Plan, Friends', demo: 'shared' },
  { id: 'pulse', area: 'friends', title: 'Squad pulse', get: 'The group’s week in one glance.', what: 'Combined hours, the week as a heartbeat, and each friend’s sport mix.', sports: ALL, needs: 'Friends', where: 'Friends', demo: 'pulse' },
  { id: 'invites', area: 'friends', title: 'Invite links', get: 'Bring your training partner in.', what: 'Single-use invite links, or search and send a request.', sports: ALL, needs: 'Nothing', where: 'Friends' },
  // season
  { id: 'wrapped', area: 'season', key: true, title: 'Season Wrapped', get: 'A year worth sharing.', what: 'Your hours, longest week, records and consistency as a swipeable story, saved as images.', sports: ALL, needs: 'A season of data', where: 'Wrapped', demo: 'wrapped' },
  { id: 'wshare', area: 'season', title: 'Share what you choose', get: 'Show off, on your terms.', what: 'Share by link with only the sections you pick. Never health data or notes.', sports: ALL, needs: 'Nothing', where: 'Wrapped' },
  // data
  { id: 'garmin', area: 'data', key: true, title: 'Garmin, direct', get: 'Set it and forget it.', what: 'Activities, sleep, HRV and Body Battery sync straight from Garmin.', sports: ALL, needs: 'A Garmin account', where: 'Settings → Integrations' },
  { id: 'intervals', area: 'data', title: 'intervals.icu', get: 'Bring your zones and history as they are.', what: 'Connect intervals.icu and its history, zones and fitness come along. Works with most watches and bike computers.', sports: ALL, needs: 'An intervals.icu account', where: 'Settings → Integrations' },
  { id: 'zip', area: 'data', title: 'Garmin export backfill', get: 'Years of history on day one.', what: 'Drop in your Garmin data export zip and backfill everything at once.', sports: ALL, needs: 'A Garmin data export', where: 'Settings → Integrations' },
  { id: 'export', area: 'data', title: 'Export or delete everything', get: 'Your data stays yours.', what: 'Download all of it, or delete your account and data, any time.', sports: ALL, needs: 'Nothing', where: 'Settings' },
  { id: 'notify', area: 'data', title: 'Email, only what you want', get: 'No noise.', what: 'Choose which emails you get: the Sunday re-plan, friend activity and more.', sports: ALL, needs: 'Nothing', where: 'Settings' },
  { id: 'themes', area: 'data', title: 'Phone-first, light and dark', get: 'Feels like an app on your phone.', what: 'Built for the phone first, with a dark mode that follows your system.', sports: ALL, needs: 'Nothing', where: 'Everywhere' },
]

export const FEATURE_SPORT_LABEL: Record<FeatureSport, string> = { run: 'Running', ride: 'Cycling', tri: 'Triathlon' }
