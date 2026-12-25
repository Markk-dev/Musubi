// Writes docs/benchmarks.md from bench/results.json. node bench/report.mjs
import fs from 'node:fs';
import { DEFAULTS, estimateTokens, live, renderKnot } from '../skills/musubi/scripts/core.mjs';
import { loadGraph } from './load.mjs';
const r = JSON.parse(fs.readFileSync(new URL('./results.json', import.meta.url)));
const speed = JSON.parse(fs.readFileSync(new URL('./speed.json', import.meta.url)));
const by = Object.fromEntries(r.setups.map((s) => [s.id, s]));
const p = (n, d = 0) => `${(n * 100).toFixed(d)}%`;
const mil = (n) => `${Math.round(n / 1e6)}M`;
const int = (n) => n.toLocaleString('en-US');
const { final } = r.recall;
const deep = r.depth.final;
const tuned = r.depth.dev;
// How many of the test records fit in the start text before it has to be shortened.
const { graph } = loadGraph();
let used = 30;
let whole = 0;
for (const k of live(graph)) if ((used += estimateTokens(renderKnot(k)) + 1) <= DEFAULTS.anchorTokens) whole++;
export const facts = {
  fewer: p(1 - by.musubi.sent / by.default.sent), cheaper: p(1 - by.musubi.cost / by.default.cost), over: p(by.musubi.cost / by.small.cost - 1, 1),
  sentDefault: mil(by.default.sent), sentMusubi: mil(by.musubi.sent), full: p(by.musubi.full / by.musubi.need, 1), fullDefault: p(by.default.full / by.default.need, 1), fullSmall: p(by.small.full / by.small.need, 1),
  found: deep.found, details: deep.details, sent: Object.fromEntries(r.setups.map((s) => [s.id, mil(s.sent)])),
  finalFull: p(final.fullText), whole: Math.round(whole / 5) * 5, anchor: int(final.anchorTokens),
};
const f = facts;
const NAMES = { million: '1M', default: '400K', medium: '200K', small: '100K', musubi: '100K + Musubi' };
const rows = r.setups.map((s) => `| ${NAMES[s.id]} | ${mil(s.sent)} | ${p(s.cost / by.default.cost)} | ${Math.round(s.average / 1000)}K | ${s.compactions} | ${p(s.full / s.need, 1)} |`).join('\n');
const span = (k, d = 0) => `${p(r.ranges[k][0], d)} to ${p(r.ranges[k][1], d)}`;
const A = r.assume;
const T = r.truth.final;
// The score of the 63 new cases when they ran for the first time, before the two fixes that followed.
const FIRST = 61;
const more = (title, body) => `<details><summary>${title}</summary>\n\n${body}\n\n</details>`;
Object.assign(facts, { truth: `${T.on} of ${T.cases}`, truthOff: `${T.off} of ${T.cases}`, truthFirst: FIRST });
export const text = `# Benchmarks

No model runs in these tests. They count tokens and check what is in the window.

## One session, five windows

The same ${A.requests} requests and ${int(A.work)} tokens of work, with five window settings.

| Window | Tokens sent | Cost | Average | Compactions | Records kept |
| --- | --- | --- | --- | --- | --- |
${rows}

The small window saves the money. Musubi adds ${f.over} to it and keeps the memory.

${more('What the numbers mean', `- Cost: the 400K window is 100%.
- Records kept: how often a needed record was in the window, word for word. With Musubi the rest were there as a short line.
- Without Musubi, a summary may keep more than this test can see.
- In twelve other random sessions the cost was ${span('cost')} and ${span('full')} of the records were kept.`)}

${more('Assumptions', `| | |
| --- | --- |
| Calls to the model | ${int(by.default.calls)} |
| System prompt and tools | ${int(A.system)} tokens |
| Compaction starts | ${int(A.margin)} tokens below the setting, as in Claude Code |
| Summary | ${int(A.summary)} tokens |
| Files opened again afterwards | ${int(A.reread)} tokens |
| Cached, new and output tokens | ${A.read}, ${A.write} and ${A.output} times the price of input |
| Cache | always warm, which favours large windows |`)}

## Wrong memories

${T.cases} new cases, each one in a real project folder, with Musubi's checks off and on. A case passes when the agent gets the true text and no false one.

| What goes wrong | Checks off | Checks on |
| --- | --- | --- |
${T.groups.map((g) => `| ${g.title} | ${g.off} of ${g.cases} | ${g.on} of ${g.cases} |`).join('\n')}
| **All cases** | ${T.off} of ${T.cases} | ${T.on} of ${T.cases} |

The first run passed ${FIRST}. Two general fixes did the rest. The notes were ${T.tokensOff} tokens long on average without the checks and ${T.tokensOn} with them.

## Finding the right record

105 records, and questions the way a developer types them.

| | Tuning questions | New questions |
| --- | --- | --- |
| Questions | ${r.recall.tune.probes} | ${final.probes} |
| Record in full | ${p(r.recall.tune.fullText)} | ${p(final.fullText)} |
| At least a short line | ${p(r.recall.tune.atLeastHeadline)} | ${p(final.atLeastHeadline)} |
| Reason found when asked why | ${tuned.found} of ${tuned.details} | ${deep.found} of ${deep.details} |
| Small talk that got a note | ${r.recall.tune.quietWithNotes} of ${r.recall.tune.quietPrompts} | ${final.quietWithNotes} of ${final.quietPrompts} |
| Tokens added to a request | ${Math.round(r.recall.tune.tokensPerPrompt)} | ${Math.round(final.tokensPerPrompt)} |

${more('New questions that missed', `${[...r.recall.missed, ...r.depth.missed].map((q) => `- ${q}`).join('\n')}

They share no word with their record, or only an everyday one.`)}

## Long projects

| Records | In full | Short line | Reasons found | Start text |
| --- | --- | --- | --- | --- |
${r.scale.map((s) => `| ${int(s.records)} | ${p(s.full)} | ${p(s.line)} | ${s.found} of ${s.details} | ${int(s.anchor)} tokens |`).join('\n')}

A request takes ${speed.rows.map(([n, ms]) => `${ms} ms with ${int(n)} records`).join(', ')}. That is the median of nine runs on a Windows laptop, and Node itself needs ${speed.bare} ms of it.

## Limits

- Nobody has measured yet whether an agent finishes real tasks better.
- One author wrote the records and the questions. Your project will differ.
- Claude Code 2.1.358 was tested as a running program. Codex, Gemini CLI and Cursor were tested with the input from their documentation.

## Run it yourself

\`\`\`sh
node bench/truth.mjs final --misses
node bench/recall.mjs final --misses
node bench/depth.mjs final --misses
node bench/session.mjs
node bench/speed.mjs
node bench/claude-code.mjs <path to claude>
\`\`\`
`;
if (process.argv[1]?.endsWith('report.mjs')) {
  fs.writeFileSync(new URL('../docs/benchmarks.md', import.meta.url), text);
  console.log(facts);
}

// The README shows part of the table, so it is filled in from the same numbers.
export const readmeTable = `| Window | Tokens sent | Cost | Records kept |\n| --- | --- | --- | --- |\n${r.setups.map((s) => `| ${NAMES[s.id]} | ${mil(s.sent)} | ${p(s.cost / by.default.cost)} | ${p(s.full / s.need, 1)} |`).join('\n')}`;
