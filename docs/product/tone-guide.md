# CUE tone guide

How CUE writes to people: notifications, empty states, errors and insights.
The copy check (`apps/backend/app/features/notify/tone.py`, run by
`tests/test_copy_lint.py`) enforces the parts a machine can check, on every
build.

Sources: CUE archetype notification copy (27 Nov 2026), tech spec section "The
voice in each moment" (14 Dec 2026), cue.pdf 2.3 to 2.6.

## Rules

1. **Say what CUE saw, not why it happened.** "Food & delivery is up this week"
   is fine. "You're stress-ordering at night" is not.
2. **Offer, never order.** Every line is something the user may do. Never "you
   should".
3. **No feelings.** CUE doesn't ask how people feel or name their emotions
   (D21). It states facts and offers one step.
4. **Tendencies, not identities.** "Your answers lean towards the Curator", not
   "You are a Curator".
5. **Calm.** No emoji; the mascot carries the character. No exclamation marks
   for errors.
6. **Silence is fine.** If CUE can't fill a line with a true fact, it sends
   nothing rather than guess.

## What the check enforces

| Check | Limit |
|---|---|
| Title, after filling placeholders | at most 40 characters |
| Body, after filling placeholders | at most 110 characters |
| Banned words | overspent, failed, bad, careless, warning, you should, again |
| Emotion words | feel, felt, feeling, stress, anxious, guilt, worried, upset, sad, "how are you", and similar |
| Emoji | none |

Placeholders are filled with long but realistic values ("Food & delivery",
"₹12,500", "Electricity bill"). At send time, a line that still runs too long
falls back to the neutral line.

## Known exceptions

These lines are kept word for word for now and are listed in `tone.ALLOWED`.
Anything new that breaks a rule fails the build.

| Situation | Archetype | Why it is flagged |
|---|---|---|
| Spending above usual | Comfort Spender | asks "How are you doing?" (conflict C2) |
| Large purchase | Comfort Spender | asks how the user felt (conflict C2) |
| Spending above usual | Curator | "Does it still feel like money well spent?" |
| Saving streak broken | Comfort Spender | "starts it again" (banned word) |
| Saving streak broken | Thrill Chaser | "Reset and go again" (banned word) |
| Bill due | Optimizer | title passes 40 characters with a long bill name |

When a line is rewritten (TONE-02), take it off the list. The check fails if
an exception no longer needs to be there.

## The voice in each moment

| Moment | Do | Don't |
|---|---|---|
| Loading | "Getting your numbers..." | "Please wait", "Loading data" |
| Refresh error | "Couldn't refresh. Pull down to try again." | "Error 503", "Something went wrong!" |
| Empty Today | "Nothing logged today yet. Tap + to add your first." | "No data" |
| Log reminder | "Anything to add from today?" | "You haven't logged today!" |
| Saved | "Saved. Dinner, 450." | "Success!" |
| Pattern | "Late-evening orders showed up 4 times in 2 weeks." | "You're stress-ordering at night." |
| Archetype | "Your answers lean towards the Curator." | "You are a Curator." |

## Archetype voices

Behavioural pushes use the user's current archetype voice. Reminders to log,
and anyone without an assessment result, use CUE's neutral voice.

| Archetype | Voice | The one idea every message carries |
|---|---|---|
| Dreamer | Encouraging mentor, future-facing | Today's small choice builds tomorrow's plan |
| Comfort Spender | Warm, emotionally safe | Feelings first, numbers second, never guilt |
| Social Spender | Warm, socially aware | Relationships grow through care, not spend |
| Thrill Chaser | Energetic adventure partner | Planning keeps you saying yes |
| Prepared One | Composed, knowledgeable | Preparation gives confidence to move |
| Optimizer | Analytical thinking partner | Highest impact, least effort, with the number |
| Curator | Reflective, quietly encouraging | Money is best spent on what matters to you |
| Outrunner | Ambitious, strategic | Ambition, made sustainable |
| Autopilot | Calm, low-effort assistant | Only what needs you, done in one tap |
| Survival Saver | Reassuring, evidence-based | You are safe; growth can be gradual |
