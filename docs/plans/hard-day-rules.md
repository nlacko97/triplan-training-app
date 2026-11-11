# Hard days back to back: how big is the problem?

Status: problem write-up for a later session. Nothing has been changed yet. Data as of 2026-11-04.

## In one paragraph

The app has one blunt rule: **never hard sessions on consecutive days, never two on one day, at most 3 hard days a week.** It's enforced in five places, with two different ways of deciding what "hard" means. The in-app week fill (gpt-5-mini) breaks the rule in **every week it has drafted (4 of 4)**, even after its one automatic retry. Yet the athletes break it all the time on purpose: Laszlo trained hard on back-to-back days in **15 of the last 26 weeks**. So the rule fails as a guard (the model can't follow it) and fails as advice (it forbids patterns that are normal and fine). The fix is to make it smarter, not stricter.

## Where the rule lives today

| Place | What happens on a violation | How "hard" is decided |
|---|---|---|
| Week fill (`server/services/plan/weekFill.ts` + `weekCheck.ts`) | One retry with the problems listed, then **saved anyway**, with the issues on the draft | Measured: the author's label, upgraded to hard when the workout has ≥ 5 min at or above threshold (`measuredIntensity`) |
| Week board drag (`shared/planRules.ts` `evaluateMove`, `move.put.ts`) | **Blocked**: the card snaps back, the server returns 422 | Words: a regex on title/description (`interval\|threshold\|tempo\|vo2\|hard…`) |
| Coach plan-change cards (`server/services/coach/policy.ts`) | **Rejected** as a violation | Words (same regex) |
| Coach `propose_week` tool (`coachTools/tools/proposals.ts`) | Reported; the coach is told to fix it "unless the athlete asked" | The author's label, plus words for "moderate" |
| Prompts (`weekFill.ts`, `coachAgent/prompt.ts`) | "Never hard sessions on consecutive days" | (the model's own judgement) |
| Friends shared sessions (`friends/sharedSessions.ts`) | Warning only | Measured |

The same session can be "hard" in one place and "easy" in another.

## The numbers

**Drafts** (`plan_week_drafts`, all of plan 6):

| Draft | By | Hard-rule issues left after the retry |
|---|---|---|
| 1 (wk 3) | in-app fill | Tue swim HARD + bike HARD (same day); Tue→Wed consecutive |
| 2 (wk 3) | in-app fill | Tue swim HARD + bike HARD (same day) |
| 4 (wk 3, still pending) | in-app fill | Sat run HARD → Sun 245' ride HARD (consecutive) |
| 17 (wk 4, Sunday re-plan test) | in-app fill | Tue swim + bike same day; Tue→Wed consecutive |
| 7–16 (wk 2) | Claude via MCP | none |

All 4 in-app drafts fail; all 6 Claude drafts pass. The repeat offenders:
- **Swim + bike on Tuesday, both "hard".** A CSS swim set holds ≥ 5 min at threshold *by definition*, so almost any real swim main set counts as hard.
- **A long Sunday ride flagged hard** because it has ≥ 5 min of tempo somewhere in 4 hours.

**What the athletes actually do.** Last 26 weeks, intervals.icu zone times; a day is hard when one bike or run session has ≥ N min in zone 4+. Swims aren't counted, since pool HR is unreliable.

| Definition of a hard session | Laszlo: hard days/wk | Laszlo: weeks with back-to-back hard | Emma: hard days/wk | Emma: weeks with back-to-back hard |
|---|---|---|---|---|
| ≥ 5 min at threshold (the fill's rule) | 3.8 | 22 / 26 | 2.0 | 14 / 26 |
| ≥ 10 min | 3.2 | 15 / 26 | 1.7 | 12 / 26 |
| ≥ 20 min | 1.8 | 8 / 26 | 1.3 | 6 / 26 |

Laszlo's most common pairs are **run → bike** and **bike → bike**: a track session followed by a ride, and Saturday intervals followed by the Sunday long ride. Emma's are **bike → bike**, the weekend group rides. These are deliberate "block" days, not mistakes.

**Word classifier false positives.** In weeks 1–3 of plan 6, 2 of 21 sessions are classed hard by words. One is a real threshold ride; the other is "Run with Emma 70' (cap HR 160)", matched on "tempo" in its description. Those two are on consecutive days (3 and 4 Nov), so dragging a session onto either neighbour is blocked.

## Why "never back to back" is too blunt

- **Sport matters.** A hard run then a hard swim the next day costs little; the swim has no eccentric load. A hard run, then a hard run, is what hurts. Run → bike sits in between.
- **Doubling up is a valid choice.** "Hard days hard, easy days easy" often means swim intervals in the morning and bike intervals at night, which keeps the other days genuinely easy. The same-day rule forbids exactly that.
- **Block weekends are a staple of long-course training.** Saturday quality plus a long Sunday is standard for an Ironman build (Laszlo's whole Block B template).
- **"Hard" should mean dose, not a binary.** 5 minutes at threshold inside a 4-hour ride isn't a hard day. 3×12' at threshold is.
- **It should be the athlete's call within limits.** Laszlo's notebook already says when he likes his key sessions; the rules ignore it.

## Options

1. **Grade intensity instead of flagging it.** Replace "≥ 5 min at threshold" with a dose: time at or above threshold as a share of the session, plus load, giving easy / moderate / key. One shared classifier in `shared/planRules.ts`, used by all five places, with the word regex only as a fallback for sessions without a workout.
2. **Make the rule sport-aware.** A pair cost table, e.g. run→run high, run→bike medium, bike→bike medium, anything→swim low, swim→anything low. Flag only high-cost pairs, or 3 key days in a row.
3. **Allow the patterns people actually use**, when deliberate:
   - "key day" doubling (two key sessions on one day, the next day easy);
   - a block weekend (key Saturday plus a long Sunday).
   Both are flagged as allowed patterns.
4. **Make the severities fit the place.**
   - Drag: a warning, not a block (the athlete is choosing).
   - Coach cards: a warning with an explanation, not a rejection.
   - Fill: still a retry, but only for the high-cost pairs.
5. **Personal preferences.** A notebook kind or setting, e.g. "I like block weekends", "track Tuesday + bike Wednesday is fine", that the rules and prompts read.

## Recommendation for the next session

Do 1 + 2 + 4 first: one classifier, sport-aware pairs, and softer severities. That alone should make the fill pass on its own without lowering the bar. Then 3, and 5 if needed.

**Done when:**
- Re-checking drafts 1, 2, 4 and 17 under the new rules flags only what a coach would also flag. Write down per draft what's flagged and why.
- The fill passes, or fails only for real reasons, on 3 fresh weeks for Laszlo (`week-fill.ts --fill N`, discard afterwards).
- The 26-week replay of real training flags far fewer weeks than today, and every flagged one is defensible (e.g. a hard run two days in a row).
- Dragging next to "Run with Emma" works; drags that create a run→run key pair still warn.
- Existing `planRules` tests are updated, and new tests cover the pair table and the two allowed patterns.

## Open questions for Laszlo

- Same-day doubling (swim AM + bike PM, both key): allowed by default, or only when asked?
- Should Emma's bike→bike weekend (group ride + long ride) count as an allowed block?
- Is a drag ever worth blocking, or always just a warning?
- What's the maximum number of key days a week for you right now: 3 or 4?
