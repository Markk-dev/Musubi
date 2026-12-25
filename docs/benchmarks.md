# Benchmarks

No model runs in these tests. They count tokens and check what is in the window.

## One session, five windows

The same 240 requests and 1,000,000 tokens of work, with five window settings.

| Window | Tokens sent | Cost | Average | Compactions | Records kept |
| --- | --- | --- | --- | --- | --- |
| 1M | 806M | 234% | 470K | 1 | 91.6% |
| 400K | 329M | 100% | 192K | 2 | 41.9% |
| 200K | 165M | 54% | 96K | 7 | 16.8% |
| 100K | 85M | 34% | 48K | 27 | 11.6% |
| 100K + Musubi | 86M | 34% | 49K | 28 | 95.5% |

The small window saves the money. Musubi adds 1.7% to it and keeps the memory.

<details><summary>What the numbers mean</summary>

- Cost: the 400K window is 100%.
- Records kept: how often a needed record was in the window, word for word. With Musubi the rest were there as a short line.
- Without Musubi, a summary may keep more than this test can see.
- In twelve other random sessions the cost was 34% to 35% and 94% to 98% of the records were kept.

</details>

<details><summary>Assumptions</summary>

| | |
| --- | --- |
| Calls to the model | 1,715 |
| System prompt and tools | 20,000 tokens |
| Compaction starts | 33,000 tokens below the setting, as in Claude Code |
| Summary | 3,000 tokens |
| Files opened again afterwards | 8,000 tokens |
| Cached, new and output tokens | 0.1, 1.25 and 5 times the price of input |
| Cache | always warm, which favours large windows |

</details>

## Wrong memories

63 new cases, each one in a real project folder, with Musubi's checks off and on. A case passes when the agent gets the true text and no false one.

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

The first run passed 61. Two general fixes did the rest. The notes were 64 tokens long on average without the checks and 64 with them.

## Finding the right record

105 records, and questions the way a developer types them.

| | Tuning questions | New questions |
| --- | --- | --- |
| Questions | 95 | 60 |
| Record in full | 92% | 87% |
| At least a short line | 100% | 100% |
| Reason found when asked why | 15 of 16 | 15 of 16 |
| Small talk that got a note | 5 of 40 | 8 of 20 |
| Tokens added to a request | 69 | 69 |

<details><summary>New questions that missed</summary>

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
| 1,105 | 88% | 90% | 15 of 16 | 1,795 tokens |
| 3,105 | 85% | 85% | 15 of 16 | 1,848 tokens |

A request takes 133 ms with 100 records, 207 ms with 1,000 records, 802 ms with 10,000 records. That is the median of nine runs on a Windows laptop, and Node itself needs 58 ms of it.

## Limits

- Nobody has measured yet whether an agent finishes real tasks better.
- One author wrote the records and the questions. Your project will differ.
- Claude Code 2.1.358 was tested as a running program. Codex, Gemini CLI and Cursor were tested with the input from their documentation.

## Run it yourself

```sh
node bench/truth.mjs final --misses
node bench/recall.mjs final --misses
node bench/depth.mjs final --misses
node bench/session.mjs
node bench/speed.mjs
node bench/claude-code.mjs <path to claude>
```
