# Plan and log workouts

Open **Workouts**. For an unplanned session choose **Quick workout → Add exercise**. Search for a movement, check the units, enter what you performed and choose **Complete set**. Use **Add set** for another attempt. **Finish workout** saves the result to **Workout log**.

Training is included in new workspaces on the current source build. For an existing workspace, update every API and worker before installing it from **Settings → Modules → Training**. Preview the seven collections first. RC5 and earlier cannot parse the new property types. Keep a verified pre-upgrade backup; roll back the application and matching database together. Disabling the module keeps the records, revisions and files.

## Build a workout

1. Choose **Workouts → New workout**. Name it, then choose **Add exercise**. Search by name, equipment or primary muscle. **Exercises** also lets you save an editable copy or create your own exercise with a cue or demonstration file.
2. Check the tracking method. Enter external load in kg or lb, time in seconds and distance in meters. Assistance means the weight offset by the machine. Mark per-hand or per-side counts explicitly. Sample loads are placeholders, not personalized recommendations.
3. Set a target, rest in seconds and optional progression. For a range, enter the low end in **Reps** and high end in **Max reps**. Choose **Apply set**. Duplicate for straight sets or edit individual loads for a pyramid or drop sets.
4. Sets run in display order. Give consecutive exercises the same group and choose **Repeat group** for another round. For a superset, set rest to zero between movements and add rest to the last movement. Drag or use the up and down controls. Duration estimates use time targets, or tempo and repetitions, plus rest.
5. Save the workout. Choose **Start workout** to begin now, or select the day and time and choose **Schedule**. A schedule stores its own targets; later template edits do not rewrite scheduled sessions. The log keeps a separate plan and actual sets.

**Import a plan** accepts prescription JSON with a `rows` array, or one line per exercise such as `Bench press 3 x 8 40 kg` and `Push-up 2 x 10`. Use the catalog names. If you choose **Ask AI for a draft**, your configured assistant receives the request. Review the resulting lines and choose **Add to preview** before saving. No model is needed to plan or log workouts.

## Train with a program

Use **Start from a sample program** to copy a program and its workout templates. Review each template. Alternatively, create templates and select **Training programs → New program**. Add training days. Day 1 is the chosen start date, not necessarily Monday. You can repeat weeks, edit days and mark deloads. A run can include up to 99 workouts, subject to credential limits.

Choose a training date and start time, expand the preview, then choose **Start program**. Each enrollment creates an independent schedule in one database transaction. The schedule has a calendar layout. Use **Move workout**, drag to another day in the same week, skip a workout or shift outstanding workouts by seven days from **Program enrollments**. Use the enrollment status to pause or resume. Starting the program again creates another enrollment.

Calendar device sync is optional. Set up a separate [Custom mapping](DEVICE-SYNC.md) for the schedule and review which fields it sends. A program does not grant access to its templates, logs, exercise media or measurements. Share only the records needed by the recipient. A copied cue becomes part of the workout or log, so check it before sharing.

## Follow a workout

Guided mode shows one pending set. **Show all sets** lets you work in any order. Use a previous result or edit the proposed numbers. **Substitute** changes just this set. Use **Jump to a set or undo** to correct a result. A timer counts down from a deadline, including when the tab sleeps. Pausing freezes the countdown. A finished countdown never marks a set complete. Voice, vibration and keeping the display awake depend on device and browser support. Keep the player in the foreground for cues.

Server saves use record versions. If the connection fails without an encrypted copy, keep the player open until it reports **Saved**. A local edit that hasn't been saved can be lost on refresh.

For timed blocks set **Work window** in seconds and group consecutive sets of the same type. EMOM defaults to one minute including recovery. For a timed movement choose **Tabata** to turn the last set into eight 20-second intervals with 10 seconds between them. Start the block in the player. The timer advances independently of your manual results; record a missed result by switching to **Show all sets**.

For a rep-based set, enter a tempo like `3-1-1-0`. Choose **Pace** in the player to see the current rep and phase. This example allows three seconds to lower, one to hold, one to lift and no pause before the next rep. Enter the actual rep count before completing the set.

## Train offline

1. While online, load Studio and choose **Prepare offline** on a workout. This creates a ready session. In the player expand **Save for offline training**, enter a separate passphrase of at least 12 characters and choose **Save encrypted workout**. One session can be stored at a time. Text cues travel with the plan; videos and previous sessions require a connection.
2. Open the saved workout in the player or unlock it on the offline start screen. Begin the session. Wait for **Saved on device** after each change before closing. The encrypted copy is browser-local. Clearing site data or losing the passphrase loses unsynced changes.
3. After reconnecting, sign in with the original account and workspace. Open **Offline collections**, unlock the workout and choose **Sync workout**. Distinct set edits can merge. For conflicting edits, compare the server copy before deciding which values to keep. **Use server copy** discards local changes. Remove the device copy after syncing.

Permissions are rechecked on the server. Revoking access cannot remotely erase an offline copy. A server backup includes acknowledged sessions, not pending browser edits. After a restore check the server session before syncing.

## Compare results

**Workout log** calculates progress for the visible view. Choose an exercise and period. Only completed workouts and completed non-warm-up sets count. Dates are local training dates. History groups the same movement, method and counting convention. Assistance records favor less assistance. External volume is repetitions times external load in kg, doubling explicit per-hand and per-side values. It excludes assistance, unweighted reps and timed carries. An estimated one-rep max uses Epley for loaded sets of 2–10 reps and the actual load for one rep. It is an estimate, not a prescribed attempt.

Progression is optional. Double progression suggests an increment after all comparable working sets reach the top of the range. Assistance decreases instead of increasing. Percentage uses your training maximum and increment. A deload suggests 80% of load, reps or time. Confirm the suggestion to use it. Correct historical sets through their record; edits retain revisions.

Use **Body measurements** for separate records such as Waist or Body weight with a date, amount and unit. Trends group by title and unit. Progress photos belong to these records. With Macro tracking enabled, use **Show daily macros** in the exercise history. No energy expenditure is inferred.

Expand **Weekly training volume** or export the working sets in this view as CSV. Open a completed session and choose **Connect this workout** to link the daily journal, check in for a habit or update a workout-count goal. The goal action replaces its progress with the percentage of the selected target reached by linked, visible completed workouts. To add today's schedule or resumable sessions to Home, choose the corresponding collection in the dashboard layout.

## Customize or automate

Duplicate all seven collections together to remap their relations and destinations. Features resolve mapped fields, not collection names. Use `prescription` for targets, `performance` for results and `cycle` for program days. Each row has a stable UUID; the order in the array defines execution order. A set is not a separate page. Catalog entries are bundled reference data, not sample records.

Use the existing SDK `runModule`, MCP `run_module`, or `POST /api/v1/modules/run`. Supply `action` (`workout`, `training_date` or `program`), `source` (record UUID), `version`, `title`, `date` (`YYYY-MM-DD`) and `request` (a new UUID; reuse for retries). A program can include `start` (`HH:mm`) and `zone` (IANA time zone). The result is the ready workout log or enrollment. A scheduled occurrence resolves to the same session for that owner. Use versioned record updates for actual results. Keep the full mapped fields and existing unrelated data. Standard record search, revision history, export and backup apply.

For a started session, include `date` and an ISO timestamp in `started`. A paused session needs `paused`; on resume remove it and add the pause duration in milliseconds to `elapsed`. Send `timer` and `timer_type` together, or omit both. For `Completed` or `Abandoned`, remove pause and timer fields and supply `finished`. Completion requires at least one `Done` set. Pair each result with its `at` timestamp. An offline replay can send the entire completed snapshot in one update.
