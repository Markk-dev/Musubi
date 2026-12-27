# Live Codex comparison after three compactions

**Memory alone added 6.35% to the measured token total.** Filtering repetitive test output before sending it saved 57.5% relative to plain Codex. Using filtered logs and a local handoff in place of each model summary saved 80.4% on the revised run. The best result required both steps and a fix prompted by a failed pilot.

These are token counts from one synthetic JavaScript task. The results do not predict bills, subscription limits or reliability across projects. The [1.6% estimate](usage-audit.md) comes from a different workload and metric.

## Fully counted model calls

All rows used GPT-6 Luna with low reasoning effort, 100,000 configured tokens and a reported effective window of 95,000. Four coding turns had three scheduled boundaries. Each model-summary run made seven calls, including three explicit summary requests. A fresh thread received the resulting summary after each boundary. Local handoffs required just the four coding calls. The next input includes any handoff text.

| Workflow | Input | Cached subset | Output | Total | Of which summary calls | Final code | Warning IDs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Plain Codex, model summaries | 32,815 | 13,643 | 2,697 | 35,512 | 15,838 | 27/27 | 4/4 |
| Musubi, model summaries | 35,080 | 14,518 | 2,687 | 37,767 | 16,736 | 27/27 | 4/4 |
| Musubi with filtered logs, model summaries | 12,431 | 4,793 | 2,660 | 15,091 | 6,984 | 27/27 | 4/4 |
| Musubi, local handoffs | 18,583 | 0 | 1,346 | 19,929 | 0 | 27/27 | 2/4 |
| Musubi with filtered logs, local handoffs | 5,711 | 0 | 1,252 | 6,963 | 0 | 27/27 | 4/4 |

Total equals input plus output. Cached input is already in input, and reasoning output is already in output. Summary calls include their input and output. The counters are differences in cumulative `thread/tokenUsage/updated` totals, reset at thread start. Local commands use no model tokens. Other costs such as local CPU, extra retries, file reads and account-specific charging are outside the comparison.

The plain model summaries already got every graded answer right. The filtered runs matched that quality with less input. The raw-log local handoff missed the first two warning IDs. Inspect the original evidence when IDs or details matter.

## Native Codex compaction

The harness also ran three real `thread/compact/start` operations per variant. Codex confirmed each operation with a completed `contextCompaction` item. Its cumulative usage did not increase at those events. The table covers the four coding turns only. The cost of the three native compactions is unknown.

| Workflow | Input | Cached subset | Output | Reported subtotal | Final code | Warning IDs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Plain Codex | 30,832 | 0 | 1,388 | 32,220 | 27/27 | 3/4 |
| Musubi | 33,030 | 0 | 1,361 | 34,391 | 27/27 | 3/4 |
| Musubi with filtered logs | 10,418 | 0 | 1,291 | 11,709 | 27/27 | 4/4 |

Both unfiltered runs omitted the first warning, `LQ-713`. All runs applied the late fallback-bin correction. Native compactions were forced at matching milestones. The task did not fill 95,000 tokens before each reset. This tests repeated loss of history, leaving quality near the full limit unmeasured.

## Pilot and correction

The first local runs used the same workload and grading criteria. With raw logs the model used 20,280 tokens, passed 27/27 final cases and recalled two IDs. With filtered logs it used 7,191 tokens and recalled all four IDs but passed only **14/27** final cases. The original request excerpt lacked important field specifications. Additional diagnostic references competed with repeated instructions in the handoff.

The revised local handoff reuses rules already included in full and common sentence endings from longer requests when expanding excerpts within budget. A regression test replays the failed pilot's intermediate answers and checks for the original field definitions, later changes and diagnostic references. Both local variants were run again. The revised result is a development measurement on the same task. It needs independent replication.

## How it was tested

- The [task and tests](../bench/ledger.mjs) define a warehouse ledger in four stages. The model writes a parser, an inventory accumulator, a report formatter and finally the entire module with a corrected default. Each stage includes a synthetic test log with 180 passing lines and a warning near the middle. The same four prompts and four raw logs were hashed for every run.
- The [live harness](../bench/paired.mjs) uses the signed-in Codex app server, CLI 0.180.0-alpha.5.1 and Node 22.16.0. It creates isolated ephemeral conversations without project instructions, tools or private files. The raw or filtered logs are supplied as untrusted context. No expected answers or grading cases are sent.
- Plain runs receive no Musubi context. Memory runs invoke the Codex hook handlers directly in a temporary project and pass returned context into the model. The harness controls the integration. It does not test installation of hooks in the desktop app. Filtered runs additionally pipe the raw logs through the real `fold --session` command before sending them. Local mode supplies only the CLI handoff for past history on subsequent turns to avoid duplicate replay.
- A [QuickJS WebAssembly grader](../bench/grade-ledger.mjs) runs each generated function with bounded memory and time, without host access. It checks values and whether inputs changed. All ten runs passed the first 22 cases across the first three stages. The 27 final checks include parsing, caps, debt, ordering, correction and composition. Warning recall is scored separately by checking IDs in order in the generated source. This measures functional behavior and specific recall. It cannot establish general code quality or perfect retention.
- Each variant was sampled once, plus the two local pilots. There was no fixed generation seed. Log-heavy input favors filtering. A task dominated by unique source code, screenshots or short outputs could save little or add cost. No private repository work or additional agents were included.

The [saved results](../bench/paired-results.json) contain synthetic prompts in excerpts, generated programs, handoffs, usage deltas and all grades. The ten recorded runs total 221,053 reported tokens. A separate connectivity and counter check used 235 reported tokens. These totals exclude unreported native compaction usage and the work of developing the benchmark.

## Revisiting the original simulation

Run `node bench/session.mjs --sensitivity`. The same generated million-token session, 100K window and weighted assumptions produce these estimates relative to 100K alone. The simulation gives summaries no credit for remembering facts. It measures whether a record appears in full before a request.

| Variation | Weighted change | Full records | Resets |
| --- | ---: | ---: | ---: |
| Default 2,000-token startup budget | +1.64% | 148/155 | 28 |
| 800-token startup budget | +1.08% | 142/155 | 27 |
| No startup records | −0.07% | 139/155 | 27 |
| Local handoff, warm system cache | −4.79% | 149/155 | 27 |
| Local handoff, cold system cache | +0.42% | 149/155 | 27 |

The default stays unchanged because removing startup records lost nine full records. The two local scenarios replace each model summary with a fixed 1,000-token allowance and still charge the normal anchor, replay and 8,000 tokens of rereads. The cold variant charges all 20,000 system tokens as fresh at each reset. The simulated work and file reads are held constant. Extra recovery work could erase any savings. The simulator has no actual log content to filter.

## Reproduce

Check the saved counters, task hash and boundaries offline with `node bench/paired-report.mjs`. Neither the normal tests nor the normal benchmarks make live model calls.

To rerun the saved answers, install the optional grader in a development checkout. It is unnecessary for the Musubi runtime.

```sh
npm install --no-save --package-lock=false --ignore-scripts quickjs-emscripten@0.32.0
node bench/paired-report.mjs --regrade
```

**Running the following commands consumes live account usage.** They require a signed-in Codex CLI with the tested protocol and model. Choose new output filenames. Each run refuses to overwrite an existing file.

```sh
node bench/paired.mjs plain metered plain.json
node bench/paired.mjs memory metered memory.json
node bench/paired.mjs filtered metered filtered.json
node bench/paired-report.mjs --regrade plain.json memory.json filtered.json
```

Replace `metered` with `native` for the host compaction experiment. Use `local` with `memory` or `filtered` for the local alternative. See the [guide](guide.md) for using the filter and handoff outside the benchmark.
