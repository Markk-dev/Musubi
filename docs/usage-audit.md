# Does Musubi reduce usage?

**It reduces some kinds of input.** The largest saving in the original benchmark comes from asking the host to compact earlier. With the same 100K window, Musubi costs an estimated 1.6% extra and makes many more required records available. The largest direct saving measured here came from shortening a repetitive tool result.

The [live Codex comparison](live-benchmark.md) measures model-reported usage on a different workload. With all three summary calls counted, Musubi alone added 6.35% and enabling the stdin log filter saved 57.5% relative to plain Codex. The original 1.6% is a weighted simulation result.

## What changed at compaction

The same generated conversation ran through the hooks at revision `8afd73a` and through the revised hooks. It used 105 active records, four requests, a long paste, 25 edited paths, a command failure, and a long reply. Counts below use tiktoken 0.14.0 with `o200k_base` on each emitted text field. These are reproducible counts for that encoding. The host may use a different tokenizer, add wrappers or truncate text.

| Measured text or condition | Original | Revised |
| --- | ---: | ---: |
| Claude Code instructions to the summarizer | 1,490 | 42 |
| Claude Code replay alone | 390 | 131 |
| Claude Code added to the new window, including replay | 1,982 | 1,689 |
| Claude Code total across both sides of compaction | 3,472 | 1,731 |
| Codex added to the new window | 1,961 | 1,689 |
| Local handoff, run separately without a model | unavailable | 588 |
| Required details present in the Claude Code handoff | 3/7 | 7/7 |
| Required details present in the Codex handoff | 1/7 | 7/7 |
| Unrelated paths replayed on either host | 14 | 0 |
| TypeError visible in folded Claude Code output | no | yes |

The seven string checks cover the original compatibility constraint, current component, timeout, relevant path, failing command, error and next action. The local handoff passed the same checks. Both formats use the same scenario. These checks were used during development and cannot establish general recall or answer quality.

The **50.1% decrease** on Claude Code combines the pre-compaction instruction with the next window's added text. The reduction in the new window alone was **14.8%**. The host still reads its conversation to generate its own summary. The new brief asks for 300 words or fewer. The host decides how much to write. Neither the host summary nor that read is included in the 50.1% figure. The optional local handoff extracts a separate, smaller view from saved state. It can omit useful details.

## When a tool saves tokens

The fixture also runs a successful Bash command with a 700-line test log. One line in the middle contains a TypeError. The original replacement hid the error. The revised one includes it plus nearby lines and a retrieval command. Both copies of the original log were recoverable.

| Direct text changes in this fixture | Claude Code | Codex |
| --- | ---: | ---: |
| Startup, prompt notes, compaction and new window | +3,570 | +3,528 |
| Original stdout | 6,996 | 6,996 |
| Returned stdout including the notice | 427 | 6,996 |
| **Net text added with this one log** | **−2,999** | **+3,528** |

Without a foldable log, both hosts gained text. This calculation counts each change once, excludes the optional local handoff and ignores repeated sends, caching and model output. The benchmark tests the Bash replacement on Claude Code only. It makes no claim that every diagnostic will match. Check the original when evidence is missing.

## Long session and speed

The [session simulation](benchmarks.md) holds summary length, file rereads and the amount of work constant. It uses a token estimator. It assumes all intended decisions were saved and gives the host's summary no credit for remembering them. Its record scores are a measure of availability immediately before each request, independent of whether the model uses the facts correctly.

| 100K window in the main run | Without Musubi | Original Musubi | Revised Musubi |
| --- | ---: | ---: | ---: |
| Direct Musubi text, including summary instructions | 0 | 83,670 | 49,576 |
| All input sent across calls | 85,257,305 | 86,259,055 | 86,217,643 |
| Required records in full | 18/155 | 148/155 | 148/155 |
| Compactions | 27 | 28 | 28 |

The original publication omitted the summary instructions. Replaying the old code with corrected accounting adds 29,227 tokens of instructions. The revised code adds 1,120. Direct Musubi text fell 40.7%, while all simulated input fell only 0.05% from the corrected original. The 400K comparison totals 329,074,260 input tokens. Its 74% reduction at 100K with Musubi is mainly a window-size effect.

Across 12 additional random schedules the 100K setup with Musubi cost 1.3% to 2.7% more than 100K alone. In the 60-question regression set, full-record availability held at 52/60 and unnecessary notes fell from 8/20 to 3/20 on the separate unrelated prompts. The 63 scripted false-memory cases passed with checks on. Earlier claims about first attempts are historical and cannot be independently reconstructed from these runs.

The 10,000-entry hook median on this Windows machine went from 673 ms to 416 ms using Node 22.16.0. Another revised run measured 364 ms. The script measures one repeated history question across nine processes, including startup, and benefits from early matches. Absent names and other workloads can take longer. The smallest fixture contains 113 entries despite originally being labelled 100.

## Engineering scope

- **Write.** Redacted chat text and searchable long-message copies stay local. Tool text capture is optional. The shared log holds explicit records. Review it before committing.
- **Select.** Word matching, exact identifiers, links and recent requests select notes and paths. Recent edits are a fallback when nothing matches. Open the actual file before acting.
- **Compress.** The replay keeps labelled excerpts with references to long originals. Use `handoff --session ID` to assemble a local summary or `find` and `show` to recover evidence. No supported mode guarantees every fact is in the prompt.
- **Isolate.** `brief "task"` prepares a separate agent's input without parent history. The host or user must initiate delegation. Recognized child events and sidechain messages are excluded from parent capture. This filters hook data. It does not restrict operating system access. Extra agents may cost more.

The design follows published [context engineering practices](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) and uses [Claude Code hooks](https://code.claude.com/docs/en/hooks) and [Codex hooks](https://developers.openai.com/codex/hooks/). Musubi selects external text. [Native Sparse Attention](https://arxiv.org/abs/2502.11089) changes computation inside the model. Its efficiency figures cannot transfer to this CLI. [Lost in the Middle](https://arxiv.org/abs/2307.03172) explains why position matters. Presence checks cannot establish that a model uses the information reliably.

Claude Code 2.1.358 passed all 11 integration checks against a local stand-in. These verified the requests through compaction, output folding, saved records, replay and retrieval. Codex, Cursor and Gemini CLI were checked with event fixtures. This offline audit used no billed model or private conversation. The separate live comparison used synthetic data. There was no independent testimonial dataset to validate. A controlled evaluation would compare completed tasks on unseen projects with the same model, settings, and tool access, measuring successful tasks, missed constraints, rereads, total input, output, cache usage and all subagent usage.

## Reproduce

Run these commands in the repository. The optional Python check requires tiktoken (tested with 0.14.0) and may download the vocabulary once. The integration check needs a Claude Code executable and runs against a local HTTP stand-in. The runtime itself remains dependency-free.

```sh
npm test
npm run bench
node bench/speed.mjs
node bench/claude-code.mjs <path-to-claude>
python bench/token_counts.py
```

For the before measurement, copy `bench/handoff.mjs` and `bench/token_counts.py` to the original revision in a separate folder and run `python bench/token_counts.py --legacy` there. To compare session estimates, run the revised `bench/session.mjs` against the original skill in that folder. Leave `--write` off to keep the original results file.
