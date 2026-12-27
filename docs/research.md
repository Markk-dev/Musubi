# Research and design

What was read before Musubi was built, what it showed, and which part of the design came out of it. Read in December 2026.

## 1. The cost is the window, not the reply

An agent sends its whole window with every request: system prompt, conversation, tool output. A session makes hundreds of requests, so one token added early is sent hundreds of times.

- In 662 Claude Code sessions measured by an outside user, output was 0.3% of all tokens. The figure is quoted in Caveman's own [honest numbers](https://github.com/JuliusBrussee/caveman/blob/main/docs/HONEST-NUMBERS.md).
- Prompt caching makes re-sent tokens cheap, not free. In Claude Code a cached token costs a tenth of a fresh one, and writing to the cache costs 1.25 times a fresh one ([docs](https://code.claude.com/docs/en/prompt-caching)).
- Long windows also make answers worse. [Context Rot](https://research.trychroma.com/context-rot) found that models get less reliable as input grows. [Lost in the Middle](https://arxiv.org/abs/2307.03172) found that facts in the middle of a long input are used less.

So the target is a small window. What makes people avoid one is that compaction forgets things. Musubi is built for that problem.

## 2. What Caveman does

[Caveman](https://github.com/JuliusBrussee/caveman) began as a skill that shortens replies. The current version, 5.1, does more than most descriptions of it say:

- The reply style alone saves no input tokens, and saves about 3% of output next to a plain "answer concisely". Its authors publish this themselves.
- A separate proxy trims what the agent reads. The project reports sessions 42.9% cheaper.
- It has its own memory add-on.

A study from Adobe ([arXiv 2606.24083](https://arxiv.org/abs/2606.24083)) found that short output cuts cost, while squeezing the prompt into caveman language raises it, by about 15% in their tests.

**Taken from it:** answer first, keep code, numbers and warnings whole, publish the numbers that do not flatter. **Left out:** broken grammar, and any rewriting of the prompt.

## 3. What DeepSeek and others do

DeepSeek, Qwen and MiniMax work on the same problem inside or next to the model.

| Work | Idea |
| --- | --- |
| [V2](https://arxiv.org/abs/2405.04434), 2024 | Multi-head latent attention: store a compressed form of each token's keys and values. |
| [NSA](https://arxiv.org/abs/2502.11089), [V3.2](https://arxiv.org/abs/2512.02556), 2025 | Sparse attention: score everything cheaply, then read only the best matches in full. |
| [Engram](https://arxiv.org/abs/2601.07372), 2026 | Look up fixed knowledge by exact key instead of computing it again. |
| [V4](https://arxiv.org/abs/2606.19348), 2026 | Two paths. One reads a heavily compressed view of everything. The other picks the top matches and reads them closely. At 1M tokens it needs 10% of the cache V3.2 needs. |
| [V4.1 Flash](https://arxiv.org/abs/2609.19969), 2026 | Reuses the chosen matches from layer to layer. After a break it replays only the last window of tokens, not the whole input. |
| [QwenLong-CPRS](https://arxiv.org/abs/2505.18092), 2025 | A second model reads the question first and keeps only the parts of the context that answer it. The paper reports 21.59 times less context when used in front of several large models. |
| [MiniMax Sparse Attention](https://arxiv.org/abs/2606.13392), 2026 | A small index branch scores blocks, and the main branch reads only the chosen ones. 28.4 times less attention compute per token at 1M tokens. |
| [Context caching](https://api-docs.deepseek.com/guides/kv_cache) | A request that starts with the same bytes as an earlier one is far cheaper. One changed byte at the start loses all of it. |

These figures measure work and memory inside a model. None of them means that a conversation gets that much shorter.

## 4. How each idea became a part of Musubi

These models compress numbers inside themselves. Musubi moves text in and out of a window. The parts below follow the same plan. They are not the same mechanism, and Musubi does not change any model.

| In the models | In Musubi |
| --- | --- |
| Near text in detail, far text compressed (V4) | **Depths.** One record at four sizes: index, line, record, source. The smaller ones lead back to the full text. |
| The question decides what is kept (QwenLong-CPRS) | **Task.** Work gets records. A question about the past also gets sentences from the message behind them. A question about a topic gets all of it. |
| Score blocks first, read the best ones after (NSA, MiniMax) | **Order.** Exact names first, then topic, then record, then sentence. |
| A compressed view of everything, always read | **Anchor.** Up to 2,000 estimated tokens with rules and open tasks prioritized. Large logs can retain only counts or a lookup hint for the rest. |
| Top matches, read closely | **Pull.** The full text of up to five matching records joins the request. |
| Chosen matches are reused, not found again | **Ledger.** Tracks full records already shown. A distant record may get a reminder. |
| Lookup by exact key | File names, routes, error codes and identifiers find their record directly, before any scoring. |
| Replay only the last stretch | **Replay.** After compaction, select recent request excerpts, relevant files, the last known unresolved command failure and the latest reply within 700 estimated tokens. |
| Same bytes first | The anchor is written once per window. New text is only added after what is there. |
| Summary carries only what the cache does not | **Brief.** Claude Code receives a short instruction to preserve active work and unsaved decisions. Echoing the entire list proved expensive. |

## 5. From the Neural Link Tree idea

The first sketch for this project described a latent context graph: small typed nodes with links, on top of a log that is never edited. These parts were built as described:

- **The log is the record, the graph is an index.** `log.jsonl` is append only. The graph is rebuilt from it on every read.
- **Typed records with links.** Six types and four links: replaces, needs, because, about.
- **Life cycle.** A record is live, replaced or archived. A match on a replaced record leads to the one that holds now. [Zep](https://arxiv.org/abs/2501.13956) does this with validity dates.
- **Scoring.** `S(n) = R + 0.6 D + 0.12 I + 0.05 F + 0.08 C`.
- **Rules have priority.** They do not depend on similarity and can overflow the budget.

Two parts were changed after testing:

- **Importance never brings a record in.** With the plain sum, an important and recent record was added to every request, whatever it said. Now a record has to match, or be linked to a match. The other three terms only set the order.
- **Small projects skip selection.** 105 test records come to about 2,300 tokens. When everything fits, nothing can be missed, so nothing is selected.

From the later proposal for a memory with several resolutions, version 0.2.0 took these parts:

- **Source tracking.** When available, a record stores a checksum of its redacted message excerpt. The source file stores up to 8,000 characters. Long chat turns are also searchable in the local archive.
- **The task picks the size.** Simple word patterns read the request. On the test questions they were enough.
- **Checks when a record is used.** Section 6 says how. Questions that find nothing are kept in a list.

A model that scores each token, as in QwenLong-CPRS, was left out. It would need a download and a graphics card, and choosing whole sentences by their words found 15 of 16 details in the test.

Musubi uses local lexical matching and graph links. Short lines sometimes help with vocabulary mismatches. Records outside the starting text can still be missed.

## 6. False memories

A memory can make an agent more certain and less right. Six findings decided how the checks work.

| Finding | What Musubi does |
| --- | --- |
| Models guess because tests reward a guess over "I don't know" ([OpenAI](https://openai.com/index/why-language-models-hallucinate/)). Reasoning models hold back even less ([AbstentionBench](https://arxiv.org/abs/2506.09038)). | Says when no record covers a question. |
| Some context can be worse than none: with too little to go on, one model's wrong answers rose from 10.2% to 66.1% ([Google](https://research.google/blog/deeper-insights-into-retrieval-augmented-generation-the-role-of-sufficient-context/)). | Leaves weak matches out. |
| One outdated statement cut a model's accuracy from 100% to 44.6% ([Obsolete Facts](https://arxiv.org/abs/2610.36308)). Models rarely question an old premise ([STALE](https://arxiv.org/abs/2605.06527)). | Shows only the newest version, and names what changed. |
| Copilot stores each memory with the code that proves it and looks at that code before use. Merged pull requests rose from 83% to 90% ([GitHub](https://github.blog/ai-and-ml/github-copilot/building-an-agentic-memory-system-for-github-copilot/)). | Keeps a proof for each record and reads it again. |
| Memory systems invent facts while saving, and these spread into later answers ([HaluMem](https://arxiv.org/abs/2511.03506)). | Marks names and numbers that no source holds. |
| Dropping a true memory hurts more than keeping a doubtful one ([study](https://arxiv.org/abs/2611.17338)). Plain rules for replacing old facts work better than asking a model ([MemStrata](https://arxiv.org/abs/2606.26511)). | Never deletes. Adds a remark, and only plain code decides. |

Long windows make all of this worse. Text that resembles the answer distracts more as the window grows ([Context Rot](https://research.trychroma.com/context-rot)), and models that take a wrong turn early in a conversation rarely recover ([Lost in Conversation](https://arxiv.org/abs/2505.06120)). A small window with checked records works against both.

## 7. Other work that shaped it

- [Factory's comparison of compression methods](https://factory.ai/news/evaluating-compression): a summary that is kept and extended beats one that is written again each time. Lists of touched files were the weakest point of every method, so the replay includes them. It also argues for counting tokens per task, not per request.
- [HippoRAG](https://arxiv.org/abs/2405.14831): spread a match along links to find what belongs with it.
- [MemGPT](https://arxiv.org/abs/2310.08560): small fast memory in the window, large slow memory outside it.
- [Anthropic on context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents): aim for the smallest set of high-signal tokens.
- [Claude Code hooks](https://code.claude.com/docs/en/hooks), [Codex hooks](https://developers.openai.com/codex/hooks), [Gemini CLI hooks](https://geminicli.com/docs/hooks/), [Cursor hooks](https://cursor.com/docs/hooks): what each agent allows.

## 8. What is not known yet

- A [live coding comparison](https://github.com/Markk-dev/musubi/blob/main/docs/live-benchmark.md) scored generated programs and warning recall on one synthetic task. Results on unfamiliar repositories and naturally exhausted windows remain unknown.
- The test records and all questions were written by one author, which flatters the matching.
- How often an agent remembers to write a save line has not been measured.
- The live Codex harness supplied hook output directly. Native hook registration in Codex, Gemini CLI and Cursor still needs integration testing.
