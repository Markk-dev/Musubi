# Benchmarks

The session is a simulation. The tests estimate tokens and check which text reaches the window. They do not score model answers or measure a bill.

## One session, five windows

The same 240 requests and 1,000,000 tokens of work, with five window settings.

| Window | Tokens sent | Cost | Average | Compactions | Records kept |
| --- | --- | --- | --- | --- | --- |
| 1M | 806M | 234% | 470K | 1 | 91.6% |
| 400K | 329M | 100% | 192K | 2 | 41.9% |
| 200K | 165M | 54% | 96K | 7 | 16.8% |
| 100K | 85M | 34% | 48K | 27 | 11.6% |
| 100K + Musubi | 86M | 34% | 49K | 28 | 95.5% |

At 100K, Musubi costs 1.6% more than the same window alone. It puts 148 of 155 required records in full view, up from 18. The smaller window accounts for the saving against 400K.

<details><summary>What the numbers mean</summary>

- Cost: the 400K window is 100%.
- Records kept: how often a needed record was in the window, word for word. With Musubi the rest were there as a short line.
- The simulator gives summaries no credit for remembering a record. This favors Musubi. The generated workload assumes every save succeeds.
- The model would see 49,576 extra tokens of Musubi text before counting repeats, including 1,120 for summary instructions. The simulation gives no credit for folding or reducing summary size and rereads.
- In twelve other random sessions the cost was 34% to 35% and 94% to 98% of the records were kept.

</details>

<details><summary>Assumptions</summary>

| | |
| --- | --- |
| Simulated calls at 400K | 1,715 |
| System prompt and tools | 20,000 tokens |
| Compaction starts | 33,000 tokens below the setting in this simulation |
| Summary | 3,000 tokens |
| Files opened again afterwards | 8,000 tokens |
| Cached, new and output tokens | 0.1, 1.25 and 5 times the price of input |
| Cache | always warm, which favours large windows |

</details>

## Compaction and tool output

Run `node bench/handoff.mjs` for the actual strings emitted by both hook formats on a generated transcript. It checks the original constraint, current component, timeout, edited path, failing command, diagnostic and next action. It also checks for a hidden error in a long test log. The [usage audit](https://github.com/Markk-dev/musubi/blob/main/docs/usage-audit.md) includes independent tokenizer counts and limitations.

## Wrong memories

63 scripted cases run in temporary projects with checks off and on. A case passes when its expected strings and warning conditions match.

| What goes wrong | Checks off | Checks on |
| --- | --- | --- |
| The code changed after the record was saved | 4 of 12 | 12 of 12 |
| Asked about something nobody decided | 8 of 16 | 16 of 16 |
| The agent saves something nothing supports | 5 of 10 | 10 of 10 |
| Two records disagree | 2 of 8 | 8 of 8 |
| The question is about an outdated decision | 4 of 4 | 4 of 4 |
| The agent changes what a record says | 2 of 4 | 4 of 4 |
| The record was last seen far back in the window | 2 of 4 | 4 of 4 |
| Wrong text in a summary, a file or a paste | 4 of 5 | 5 of 5 |
| **All cases** | 31 of 63 | 63 of 63 |

The project originally reported 61 passes before fixes. These cases are now regression tests. The notes were 65 tokens long on average without the checks and 65 with them.

## Finding the right record

105 records, and questions the way a developer types them.

| | Tuning questions | Regression questions |
| --- | --- | --- |
| Questions | 95 | 60 |
| Record in full | 93% | 87% |
| At least a short line | 100% | 100% |
| Reason found when asked why | 15 of 16 | 15 of 16 |
| Small talk that got a note | 2 of 40 | 3 of 20 |
| Estimated tokens per work request, including headers | 79 | 75 |

<details><summary>Questions that missed</summary>

- return a proper 404 body from this route
- regenerate the swagger spec
- add a login page
- hide the new feature from most users for now
- can guests attach a word document
- translate the settings page into french
- recurring bookings shift after daylight saving
- add lodash and chart.js to the front page
- how did we repair the bookings after the daylight saving bug

They share no word with their record, or only an everyday one.

</details>

## Long projects

| Records | In full | Short line | Reasons found | Start text |
| --- | --- | --- | --- | --- |
| 105 | 87% | 100% | 15 of 16 | 1,372 tokens |
| 1,105 | 90% | 92% | 15 of 16 | 1,795 tokens |
| 3,105 | 87% | 87% | 15 of 16 | 1,848 tokens |

The same history question took 106 ms with 113 log entries, 139 ms with 1,000 log entries, 416 ms with 10,000 log entries. Each figure is the median of nine hook invocations in one session on Windows with Node 22.16.0. Bare Node startup took 46 ms.

## Limits

- A separate [live comparison](https://github.com/Markk-dev/musubi/blob/main/docs/live-benchmark.md) grades one synthetic coding task after three resets. Results on real repositories may differ.
- The fixture sets were inspected during development. Independent projects and unseen questions may produce different results.
- Claude Code 2.1.358 was tested as a running program. The live Codex harness invoked Musubi hooks directly. Gemini CLI and Cursor used event fixtures.

## Run it yourself

```sh
node bench/truth.mjs final --misses
node bench/recall.mjs final --misses
node bench/depth.mjs final --misses
node bench/session.mjs --sensitivity
node bench/paired-report.mjs
node bench/handoff.mjs
node bench/speed.mjs
node bench/claude-code.mjs <path to claude>
```
