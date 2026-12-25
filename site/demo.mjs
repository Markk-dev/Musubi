// The moving example at the top of the home page: the same request with and
// without Musubi, in copies of four real apps.
//   Claude Code   recorded from version 2.1.358 in a terminal
//   Codex         from the screen tests and colours in its public source
//   Cursor        measured on the maker's own page
//   Antigravity   measured on the maker's own screenshots
// The agents' lines are written by hand. The cards with a knot are records that
// Musubi's own code picked for the request.
import { live, recall, renderAnchor } from '../skills/musubi/scripts/core.mjs';
import { esc } from './markdown.mjs';
import { LID, agentIcon, icon } from './icons.mjs';
import { shape } from './src/clawd.js';

/* ------------------------------------------------------------- content */

const TALKS = {
  claude: [
    {
      ask: 'switch the assistant replies to websockets', rec: 'kzqs2', took: '9s',
      without: [
        ['edit', 'app/api/chat/route.ts', 3, 1, [[8, ' ', '  const stream = chat(user, messages)'], [9, '-', '  return «sse»(stream)'], [9, '+', '  const { socket, response } = upgrade(req)'], [10, '+', '  stream.pipeTo(socket)'], [11, '+', '  return response'], [12, ' ', '}']]],
        ['run', 'pnpm test', '212 passed'], ['say', 'Done. Replies now go over a WebSocket.']],
      withIt: [['rec'], ['say', 'We left WebSocket because the proxy drops idle sockets after 60 seconds. Keep SSE?'], ['ask', 'yes, keep it'], ['say', 'Kept. Nothing changed.']],
    },
    {
      ask: 'add a dark mode toggle', rec: 'k74z6', took: '7s',
      without: [
        ['edit', 'app/settings/page.tsx', 2, 0, [[21, ' ', '  <Language />'], [22, '+', '  <Switch checked={dark} onChange={setDark} />'], [23, '+', '  <span>Dark mode</span>'], [24, ' ', '</Form>']]],
        ['say', 'Done. The switch is in the settings.']],
      withIt: [['rec'], ['say', 'Dark mode is postponed until the calendar grid has a second palette. Shall I plan that first?'], ['ask', 'not now'], ['say', 'OK. Nothing changed.']],
    },
  ],
  codex: [
    {
      ask: 'the welcome mail goes to spam', rec: 'k240k', took: '14s',
      without: [['read', 'welcome.tsx, send.ts'],
        ['edit', 'emails/welcome.tsx', 1, 2, [[12, '-', '<Heading>Welcome aboard!</Heading>'], [12, '+', '<Heading>Your account</Heading>'], [21, '-', '<Button href={tour}>Tour</Button>']]],
        ['say', 'It read like an advert, so I toned it down.']],
      withIt: [['rec'], ['say', 'This happened before. I will check the DKIM record.'], ['run', 'dig +short TXT resend._domainkey', '"v=DKIM1; k=rsa; p=MIIBIjANBgkq…"'], ['say', 'It is one long string again. Split it in two and the mail arrives.']],
    },
    {
      ask: 'photos show up sideways', rec: 'k5vmy', took: '8s',
      without: [['edit', 'components/photo.tsx', 1, 1, [[9, '-', '<img src={url} />'], [9, '+', '<img src={url} className="rotate-90" />']]], ['say', 'Turned the picture in the component.']],
      withIt: [['rec'], ['edit', 'lib/images.ts', 1, 1, [[31, '-', 'await sharp(file).resize(960)'], [31, '+', 'await sharp(file).rotate().resize(960)']]], ['say', 'Same cause as the avatars. Fixed before the resize.']],
    },
  ],
  cursor: [
    {
      title: 'Refund test', ask: 'mock the database in this unit test', rec: 'kvfc9', rule: true, took: '6s',
      without: [['read', 'refund.test.ts'], ['edit', 'refund.test.ts', 22, 4], ['say', 'The database is mocked now. All 6 tests pass.']],
      withIt: [['rec'], ['read', 'refund.test.ts'], ['edit', 'refund.test.ts', 7, 2], ['say', 'I used the test database and roll back after each test. All 6 pass.']],
    },
    {
      title: 'Cache booking pages', ask: 'cache the booking pages at the CDN', rec: 'k42g2', took: '5s',
      without: [['read', 'next.config.ts'], ['edit', 'next.config.ts', 6, 0], ['say', 'Done. Booking pages stay in the cache for five minutes.']],
      withIt: [['pull', 'cache booking pages CDN'], ['rec'], ['say', 'That showed people old bookings before, because the CDN ignores cookies. I can cache the availability query instead.']],
    },
  ],
  antigravity: [
    {
      title: 'Room search', ask: 'add room search with Algolia', rec: 'ktgy3', took: '21s',
      without: [['run', 'pnpm add algoliasearch'], ['edit', 'search.ts', 64, 0], ['say', 'Search runs on Algolia. Add your API key to `.env`.']],
      withIt: [['pull', 'room search Algolia'], ['rec'], ['edit', 'search.ts', 18, 3], ['say', 'Algolia would cost 480 dollars a month at your volume. I used the Postgres search you already have.']],
    },
    {
      title: 'Flaky calendar test', ask: 'the calendar test is flaky', rec: 'k3wyz', took: '12s',
      without: [['edit', 'calendar.test.ts', 1, 1], ['say', 'I added three retries. It passes now.']],
      withIt: [['pull', 'flaky calendar test'], ['rec'], ['edit', 'ci.yml', 2, 0], ['say', 'It is the time zone again. This job did not set `TZ=UTC`.']],
    },
  ],
};

/* --------------------------------------------------------------- parts */

const plain = (t) => t.replaceAll('`', '');
const text = (t) => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>');
const say = (t) => `<span class="tx">${text(t)}</span>`;

// The colours a terminal gives to code. «» marks the part that changed.
function paint(line) {
  const re = /('[^']*'|"[^"]*")|\b(import|from|export|return|await|async)\b|\b(const|function)\b|([A-Za-z]+)(?=\()|(&lt;\/?)([A-Za-z]+)/g;
  return esc(line).replace(/&quot;/g, '"').replace(re, (m, str, key, kind, fn, open, tag) => (str ? `<s>${str}</s>` : key ? `<b>${key}</b>` : kind ? `<i>${kind}</i>` : fn ? `<u>${fn}</u>` : `${open}<b>${tag}</b>`)).replace(/«/g, '<em>').replace(/»/g, '</em>');
}
const diff = (lines) => `<div class="diff">${lines.map(([n, sign, t]) => `<p class="${sign === '+' ? 'add' : sign === '-' ? 'del' : ''}"><span>${n}</span><span>${sign}</span><code>${paint(t)}</code></p>`).join('')}</div>`;

// Claude Code's mascot at rest. The player moves it.
const mascot = () => {
  const [skin, eyes] = shape();
  return `<svg class="mascot" viewBox="-1 0 18 12" shape-rendering="crispEdges" aria-hidden="true"><path d="${skin}" fill="#d77757"/><path d="${eyes}" fill="#0a0a0a"/><path fill="#a8a8a8"/></svg>`;
};

const sum = (add, del) => `<span class="plus">+${add}</span> <span class="minus">-${del}</span>`;
const n = (v, word) => `<b>${v}</b> ${word}${v === 1 ? '' : 's'}`;
const added = (add, del) => [add && `Added ${n(add, 'line')}`, del && `${add ? 'removed' : 'Removed'} ${n(del, 'line')}`].filter(Boolean).join(', ');

// How each app draws the same step. data-k tells the player what kind it is.
const APPS = {
  claude: {
    name: 'Claude Code', reset: ['/compact', '/clear'], hint: '',
    hello: () => `<div class="hello">${mascot()}<p><b>Claude Code</b> v2.1.358<br>Opus 5.6 · API Usage Billing<br>~/harbor</p></div>`,
    edit: (f, a, d, lines) => `<p class="dot"><b>Update</b>(${f})</p><div class="out"><p class="arm">${added(a, d)}</p>${diff(lines)}</div>`,
    run: (cmd) => `<div class="live-only"><p class="dot">Running <b>1</b> shell command…</p><p class="arm">$ ${esc(cmd)}</p></div><p class="done-only dim">Ran <b>1</b> shell command</p>`,
    took: (t) => `✻ Crunched for ${t} · done 1:12 PM`,
    work: '<span class="star">✻</span> <span class="verb">Cultivating…</span> <span class="dim">(<b class="sec">1</b>s · ↓ <b class="tok">20</b> tokens)</span>',
    packing: '<span class="pack">· Compacting conversation…</span> <span class="dim">(<b class="sec">1</b>s)</span>', packed: '<p class="r cmdline" data-k="sent">/compact</p><p class="arm" data-k="packed">Compacted (ctrl+o to see full summary)</p>',
    menu: { '/compact': ['Free up context by summarizing the', 'conversation so far'], '/clear': ['Start a new session with empty context;', 'loops carry over, and the old one stays i…'] },
    foot: '<p class="foot"><span class="auto">⏵⏵ auto mode on</span> (shift+tab to cycle)<span class="esc"> · esc to interrupt</span></p>',
  },
  codex: {
    name: 'Codex', reset: ['/compact', '/clear'], hint: 'Ask Codex to do anything',
    hello: () => '<div class="hello"><p>&gt;_ <b>OpenAI Codex</b> <span class="dim">(v0.180.0)</span><br><span class="dim">   ~/harbor</span></p></div>',
    read: (f) => `<p class="dot"><b>Explored</b></p><p class="arm out"><span class="cyan">Read</span> ${f}</p>`,
    edit: (f, a, d, lines) => `<p class="dot"><b>Edited</b> ${f} (${sum(a, d)})</p><div class="out">${diff(lines)}</div>`,
    run: (cmd, out) => `<p class="dot"><b class="live-only">Running</b><b class="done-only">Ran</b> ${esc(cmd)}</p><p class="arm out dim">${esc(out)}</p>`,
    took: (t) => `Worked for ${t} • 1:12 PM`,
    work: '<span class="blip">•</span> <span class="shine">Working</span> <span class="dim">(<b class="sec">0</b>s • esc to interrupt)</span>',
    packing: '<span class="blip">•</span> <span class="shine">Compacting context</span> <span class="dim">(<b class="sec">0</b>s • esc to interrupt)</span>', packed: '<p class="dot dim" data-k="packed">Context compacted · 2s</p>',
    menu: { '/compact': ['summarize conversation to prevent hitting the context limit'], '/clear': ['clear the terminal and start a new chat'] },
    foot: '<p class="foot">GPT-6.2-Sol medium · ~/harbor<br><span class="tip-line">? for shortcuts</span></p>',
  },
  cursor: {
    name: 'Cursor', hint: 'Add follow-up...', fresh: 'Plan, search, build anything...', button: 'New Agent',
    read: (f) => `<p class="meta">Read <span>${f}</span></p>`,
    pull: (q) => `<p class="meta">Ran <span>musubi pull ${esc(q)}</span></p>`,
    edit: (f, a, d) => `<p class="chip">${icon('file')}<b>${f}</b> ${d ? sum(a, d) : `<span class="plus">+${a}</span>`}</p>`,
    work: '<span class="shine">Planning next moves</span>',
    foot: `<p class="foot"><span class="mode">${icon('loop')}Agent${icon('down')}</span><span class="model">Grok 4.7${icon('down')}</span><span class="send">${icon('up')}</span></p>`,
  },
  antigravity: {
    name: 'Antigravity', hint: 'Ask anything, @ to mention, / for actions', button: 'New Conversation',
    run: (cmd) => `<p class="meta">Ran <code>${esc(cmd)}</code></p>`,
    pull: (q) => `<p class="meta">Ran <code>musubi pull ${esc(q)}</code></p>`,
    edit: (f, a, d) => `<p class="meta">Edited <code>${f}</code> ${d ? sum(a, d) : `<span class="plus">+${a}</span>`}</p>`,
    worked: (t) => `<span class="live-only shine">Working</span><span class="done-only">Worked for ${t}</span>${icon('down')}`,
    foot: `<p class="foot">${icon('plus')}<span class="model">Gemini 4 Neon <i>Medium</i>${icon('upv')}</span><span class="lock">${icon('lock')}Default${icon('upv')}</span><span class="send">${icon('right')}</span></p>`,
  },
};

// A record, wrapped like a present: the cord runs along its top edge and is tied in the middle.
export const note = (k, { more = '', small = '', attrs = '' } = {}) => `<div class="rec"${attrs}>${LID}<p><span class="vh">From Musubi: </span><span class="words">${esc(plain(k.text))}</span>${more ? `<strong>${esc(more)}</strong>` : ''}<small>${k.type} ${k.id}${small}</small></p></div>`;

export function row(id, [kind, ...x]) {
  if (kind === 'ask') return `<p class="r ask" data-k="ask">${esc(x[0])}</p>`;
  if (kind === 'say') return `<p class="r say" data-k="say">${say(x[0])}</p>`;
  if (kind === 'took') return `<p class="r took" data-k="took">${APPS[id].took(x[0])}</p>`;
  return `<div class="r step ${kind}" data-k="${kind === 'edit' || kind === 'run' ? kind : 'step'}">${APPS[id][kind](...x)}</div>`;
}

function talk(id, t, i, rows, k) {
  const app = APPS[id];
  const all = [['ask', t.ask], ...rows].map((r) => (r[0] === 'rec' ? note(k, { attrs: ' data-k="rec"' }) : row(id, r)));
  // Antigravity says how long it worked above the answer, the terminals below it.
  if (app.worked) all.splice(1, 0, `<p class="r took" data-k="worked">${app.worked(t.took)}</p>`);
  if (app.took) all.push(row(id, ['took', t.took]));
  return `<div class="talk"${i ? ' hidden' : ''}>${all.join('\n')}</div>`;
}

// The box at the bottom: what the app is doing, its commands and the line to type in.
export function box(id) {
  const app = APPS[id];
  return {
    menu: app.menu ? `<div class="menu-pop" hidden>${Object.entries(app.menu).map(([c, l]) => `<p data-cmd="${c}"><b>${c}</b><span>${l.join('<br>')}</span></p>`).join('')}</div>` : '',
    input: `<div class="input"><p class="line"><span class="typed"></span><i class="caret"></i><span class="hint">${app.hint}</span></p>${id === 'claude' ? '' : app.foot}</div>`,
    work: !app.work ? '' : `<p class="work" hidden><span class="doing">${app.work}</span>${app.packing ? `<span class="packing" hidden>${app.packing}</span>` : ''}</p>`,
    foot: app.foot,
  };
}

function pane(id, on, pick) {
  const app = APPS[id];
  const talks = TALKS[id].map((t, i) => talk(id, t, i, on ? t.withIt : t.without, pick(t)));
  if (app.packed) talks.splice(1, 0, `<div class="packed" hidden>${app.packed}</div>`);
  const { menu, input, work } = box(id);
  // Codex keeps its box right under the text, the others keep it at the bottom.
  const flow = id === 'claude' ? [`${app.hello()}${talks.join('')}`, work + menu + input + app.foot] : id === 'codex' ? [`${app.hello()}${talks.join('')}${work}${input}${menu}`, ''] : [`${talks.join('')}${work}`, input];
  const title = id === 'cursor' ? `<p class="title">${TALKS.cursor[0].title}</p>` : id === 'antigravity' ? `<p class="title"><span>harbor</span> / <span class="name">${TALKS.antigravity[0].title}</span>${icon('more', 'dots')}</p>` : '';
  return `<section class="pane ${on ? 'with' : 'without'}" aria-label="${app.name} ${on ? 'with' : 'without'} Musubi">${title}<div class="feed"><div class="in">${flow[0]}</div></div>${flow[1] ? `<div class="base" aria-hidden="true">${flow[1]}</div>` : ''}</section>`;
}

/* ------------------------------------------------------------- windows */

export const lights = '<svg class="lights" viewBox="0 0 52 12" aria-hidden="true"><circle cx="6" cy="6" r="6"/><circle cx="26" cy="6" r="6"/><circle cx="46" cy="6" r="6"/></svg>';
const FRAME = {
  claude: () => `<div class="bar" aria-hidden="true">${lights}<span>harbor — claude — 160×34</span></div>`,
  codex: () => `<div class="bar" aria-hidden="true">${lights}<span>harbor — codex — 160×34</span></div>`,
  cursor: () => `<div class="bar" aria-hidden="true">${lights}<span>Cursor</span></div>
<aside aria-hidden="true"><p class="new">${icon('plus')}New Agent</p><h4>In progress <i>1</i></h4><p class="item now">${icon('ring', 'ring')}<span class="name">${TALKS.cursor[0].title}</span><small class="status">Waiting for review</small></p>
<h4>Ready for review <i>4</i></h4>${[['Send reminders in local time', '10m', '+41', '-12'], ['Speed up the dashboard', '30m', '+18', '-96'], ['Export invoices as PDF', '1h', '+135', '-21'], ['Waiting list for full rooms', '3h', '+204', '-8']].map(([t, w, a, d]) => `<p class="item">${icon('check')}<span>${t}</span><time>${w}</time><small><span class="plus">${a}</span> <span class="minus">${d}</span></small></p>`).join('')}</aside>`,
  antigravity: () => `<div class="bar" aria-hidden="true">${agentIcon('antigravity')}${icon('panel')}${icon('left')}${icon('right')}${icon('find')}</div>
<aside aria-hidden="true"><p class="new">${icon('plus')}New Conversation</p><p class="link">${icon('clock')}Automations</p><p class="link">${icon('box')}Customizations</p><h4>Projects</h4><p class="folder">${icon('folder')}harbor</p>
<p class="item now"><span class="name">${TALKS.antigravity[0].title}</span><time>now</time><small>${icon('pull')}harbor</small></p><p class="item"><span>Export invoices as PDF</span><small>${icon('pull')}harbor</small></p><p class="folder">${icon('folder')}harbor-mobile</p><p class="item"><span>Offline bookings</span><small>${icon('pull')}harbor-mobile</small></p><p class="set">${icon('gear')}Settings</p></aside>`,
};
const pointer = '<svg class="pointer" viewBox="0 0 24 24" aria-hidden="true" hidden><path d="M5 3l14 8.2-6.2 1.4L9.6 18z" fill="#000" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';

export function demo({ graph }) {
  const rules = renderAnchor(graph).ids;
  // The note is the record that Musubi has for this request, or a rule that is in the window already.
  const pick = (t) => {
    const k = t.rule ? live(graph).find((x) => x.id === t.rec && rules.includes(x.id)) : recall(graph, t.ask, { seen: rules }).chosen[0]?.knot;
    if (k?.id !== t.rec) throw new Error(`"${t.ask}" gives ${k?.id}, not ${t.rec}`);
    return k;
  };
  const ids = Object.keys(APPS);
  return {
    tabs: ids.map((id) => [id, `${agentIcon(id)}<span class="nm"><span>${APPS[id].name}</span></span>`]),
    sides: `<div class="sides" role="group" aria-label="Which side to show"><button type="button" data-side="a" aria-pressed="false" disabled>Without Musubi</button><button type="button" data-side="b" aria-pressed="true" disabled>With Musubi</button></div>`,
    html: ids.map((id, i) => `<div class="app ${id}" role="tabpanel" id="p-${id}" aria-labelledby="t-${id}" data-show="b" data-titles="${esc(TALKS[id].map((t) => t.title || '').join('|'))}"${APPS[id].fresh ? ` data-fresh="${APPS[id].fresh}"` : ''}${i ? ' hidden' : ''}>
<div class="win">${FRAME[id]()}<div class="panes">${pane(id, false, pick)}${pane(id, true, pick)}</div>${APPS[id].button ? pointer : ''}</div></div>`).join('\n'),
  };
}
