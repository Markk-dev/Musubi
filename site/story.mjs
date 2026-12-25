// The five scenes on the home page: one session in Claude Code, inside an
// editor that shows the file Musubi keeps. The lines of that file, the white
// notes and the warning come from Musubi's own code. The talk is written by hand.
//   Editor   colours from VS Code's own Dark Modern theme
import { estimateTokens, live, recall, renderAnchor } from '../skills/musubi/scripts/core.mjs';
import { checkProof, findProof } from '../skills/musubi/scripts/check.mjs';
import { box, lights, note, row } from './demo.mjs';
import { icon } from './icons.mjs';
import { esc } from './markdown.mjs';

const plain = (t) => t.replaceAll('`', '');

/* ------------------------------------------------------------ the editor */

// One record as the editor colours it. Ids can be lit later.
function json(text) {
  let depth = 0;
  return text.replace(/"(?:[^"\\]|\\.)*"(\s*:)?|[[\]{}]|[,:]/g, (m, colon) => {
    if (m[0] === '"') {
      const word = esc(colon ? m.slice(0, -1) : m);
      if (colon) return `<i>${word}</i>:`;
      return /^"k[0-9a-z]{4}"$/.test(m) ? `<s>"<em data-id="${m.slice(1, 6)}">${m.slice(1, 6)}</em>"</s>` : `<s>${word}</s>`;
    }
    if ('[{'.includes(m)) return `<b class="d${depth++ % 3}">${m}</b>`;
    if (']}'.includes(m)) return `<b class="d${--depth % 3}">${m}</b>`;
    return m;
  });
}
const line = (n, code, cls = '', extra = '') => `<div class="ln-row ${cls}" data-line="${n}"><div><span class="nr">${n}</span><code>${code}</code>${extra}</div></div>`;

// The proxy's settings, before and after somebody changed them.
const PROXY = { file: 'infra/proxy.yaml', rows: ['# The proxy in front of the app', 'listeners:', '  - name: web', '    port: 443', '    stream_idle_timeout: 60s', '    routes:', '      - match: /api', '        cluster: app'], was: '60s', now: '3600s' };
const yaml = (t) => (t.startsWith('#') ? `<u>${esc(t)}</u>` : t.replace(/^(\s*(?:- )?)([\w]+):(?: (.+))?$/, (_, a, k, v) => `${a}<i class="k">${k}</i>:${v ? ` ${v === PROXY.was ? `<s class="val" data-was="${v}" data-now="${PROXY.now}">${v}</s>` : /^\d+$/.test(v) ? `<b class="n">${v}</b>` : `<s>${v}</s>`}` : ''}`));

const BAR = {
  files: 'M9 3.5h7.2L20.5 8v9.5H9zM16 3.5V8h4.5M9 7H4v13.5h11.5v-3',
  find: 'M14.5 16a6 6 0 100-12 6 6 0 000 12zM10 14.6L4 20.5',
  tree: 'M7 8.4a2.4 2.4 0 100-4.8 2.4 2.4 0 000 4.8zM7 20.4a2.4 2.4 0 100-4.8 2.4 2.4 0 000 4.8zM17 11.4a2.4 2.4 0 100-4.8 2.4 2.4 0 000 4.8zM7 8.4v7.2M17 11.4c0 3-3.5 2.6-6.5 3-1.8.2-3.5.7-3.5 1.4',
  play: 'M8 4.5v15l12-7.5z',
  parts: 'M4 10.5h9.5V20H4zM4 10.5V4.5h5.5v6M13.5 14.5h6V20h-6M14.5 3.5h6v6h-6z',
  gear: 'M12 15.200a3.2 3.2 0 100-6.4 3.2 3.2 0 000 6.4zM12 3.5v2.600M12 17.9v2.600M3.5 12h2.600M17.9 12h2.600M6 6l1.9 1.9M16.1 16.100L18 18M18 6l-1.9 1.9M7.9 16.100L6 18',
};
const big = (id) => `<svg viewBox="0 0 24 24"><path d="${BAR[id]}"/></svg>`;

/* ------------------------------------------------------------- the scenes */

const BEATS = [
  ['save', 'Save', 'The agent writes a decision down in one line.'],
  ['link', 'Link', 'A new decision replaces the old one.'],
  ['recall', 'Recall', 'Your request brings back what matches it.'],
  ['check', 'Check', 'A record that no longer fits the code says so.'],
  ['hold', 'Hold', 'A compaction clears the chat. The records stay.'],
];

export function story({ graph, events, ids }) {
  const now = graph.knots.get(ids.sse);
  const at = (id) => events.findIndex((e) => e.id === id);
  const [first, last] = [at(now.links[0][1]), at(now.id)];
  const old = graph.knots.get(events[first].id);
  const anchor = renderAnchor(graph);
  const every = live(graph).length - anchor.left; // records with at least a line in the window
  const rule = graph.knots.get(ids.idem);
  if (!anchor.ids.includes(rule.id)) throw new Error('The rule of the last scene is not in the window');

  // Musubi's own checks, run on the two versions of the file.
  const hits = PROXY.rows.map((text) => ({ file: PROXY.file, text }));
  const [proof] = findProof(now.text, hits);
  const stale = checkProof(proof, () => PROXY.rows.join('\n').replace(PROXY.was, PROXY.now), () => []);
  const pull = (ask, look) => {
    const r = recall(graph, ask, { seen: anchor.ids, look });
    if (r.chosen[0]?.knot.id !== now.id) throw new Error(`"${ask}" gives ${r.chosen[0]?.knot.id}`);
    return r.text;
  };
  const ASK = { recall: 'switch the replies to websockets', check: 'can we use websockets now?' };
  pull(ASK.recall);
  const warned = pull(ASK.check, (k) => (k.id === now.id ? { stale: [stale], lost: [] } : { stale: [], lost: [] })).match(/check first: .*/)[0];

  const saved = (k, link = '') => `musubi: ${k.type}(${k.cord}) ${k.text}${link}`;
  const slot = (html) => `<div class="r slot" data-k="slot">${html}</div>`;
  const kept = (text) => `<p class="r say kept" data-k="line"><span class="tx">${esc(text)}</span></p>`;
  const T = (kind, ...x) => row('claude', [kind, ...x]);

  const TALKS = {
    save: [T('ask', 'stream the assistant replies'),
      T('edit', 'app/api/chat/route.ts', 2, 1, [[9, '-', '  return Response.json(await reply(messages))'], [9, '+', '  const { socket, response } = upgrade(req)'], [10, '+', '  stream(messages).pipeTo(socket)']]),
      T('say', 'Replies now stream over a WebSocket.'), kept(saved(old)), T('took', '21s')],
    link: [T('ask', 'replies stop after a minute'), T('run', 'cat infra/proxy.yaml'),
      T('say', 'The proxy closes idle sockets after 60 seconds. Replies now use SSE.'), kept(saved(now, ` [replaces ${old.id}]`)), T('took', '48s')],
    recall: [T('ask', ASK.recall), slot(note(now)), T('say', 'We left WebSocket because the proxy drops idle sockets after 60 seconds. Keep SSE?')],
    check: [T('ask', ASK.check), slot(note(now, { more: warned })), T('say', 'Yes. The limit was 60 seconds then. It is an hour now.')],
    hold: ['<p class="r cmdline" data-k="ask">/compact</p>', '<p class="r arm" data-k="packed">Compacted (ctrl+o to see full summary)</p>',
      slot(note(rule, { small: `, and ${every - 1} more records in ${estimateTokens(anchor.text).toLocaleString('en')} tokens` })), T('ask', 'add a booking endpoint'), T('say', 'Done. It takes an `Idempotency-Key`, as your rule says.')],
  };

  const { menu, input, work, foot } = box('claude');
  const tab = (id, sign, name) => `<p class="tb" data-tab="${id}"><i>${sign}</i>${name}<span>×</span></p>`;
  return `<section class="story" id="how" aria-labelledby="story-h" style="--n:${BEATS.length}"><div class="pin"><h2 id="story-h" class="vh">How it works</h2>
<ol class="beats">${BEATS.map(([id, h, p], i) => `<li data-beat="${id}"${i ? '' : ' class="now"'}><h3><button type="button">${h}</button></h3><div><p>${p}</p></div></li>`).join('')}</ol>
<div class="scene" aria-hidden="true"><div class="ide">
<div class="tbar">${lights}<span>${icon('find')}harbor</span></div>
<div class="abar">${['files', 'find', 'tree', 'play', 'parts'].map((k, i) => `<i${i ? '' : ' class="on"'}>${big(k)}</i>`).join('')}<i>${big('gear')}</i></div>
<div class="tabs2">${tab('log', '{}', 'log.jsonl')}${tab('proxy', '!', 'proxy.yaml')}</div>
<p class="crumb"><span data-of="log">.musubi${icon('shut')}log.jsonl</span><span data-of="proxy">infra${icon('shut')}proxy.yaml</span></p>
<div class="ed"><div class="file" data-of="log">${line(1, '', 'blank')}${line(first + 1, json(JSON.stringify(events[first])), 'one')}${line(first + 2, `${json(JSON.stringify(events[first + 1]))}<b class="fold">⋯</b>`, 'two')}${line(last + 1, json(JSON.stringify(events[last])), 'nine')}</div>
<div class="file" data-of="proxy">${PROXY.rows.map((t, i) => line(i + 1, yaml(t), t.includes(PROXY.was) ? 'edited' : '', t.includes(PROXY.was) ? '<small>Kim, 2 days ago · Keep idle streams for an hour</small>' : '')).join('')}</div></div>
<div class="phead"><span>Problems</span><span>Output</span><span>Debug Console</span><span class="on">Terminal</span><span>Ports</span><b>${icon('shut')}claude</b>${icon('plus')}${icon('panel')}</div>
<div class="claude"><div class="win"><div class="feed"><div class="in">${BEATS.map(([id]) => `<div class="talk" data-talk="${id}">${TALKS[id].join('')}</div>`).join('')}</div></div><div class="base">${work}${menu}${input}<div class="under">${foot}<p class="left"><b>4</b>% until auto-compact</p></div></div></div></div>
<div class="sbar"><b>${icon('right')}</b><span>${icon('pull')}main*</span><i></i><span data-of="log" class="at">Ln ${last + 1}, Col 1</span><span data-of="proxy">Ln 5, Col 30</span><span>UTF-8</span><span data-of="log">JSON Lines</span><span data-of="proxy">YAML</span></div>
<div class="fly" data-fly="save">${note(old)}</div><div class="fly" data-fly="link">${note(now)}</div>
</div></div></div></section>`;
}
