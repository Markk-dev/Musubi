// Questions a one-line record cannot answer, because the answer is a detail in
// the message the record came from. Written before the code that reads those
// messages. "dev" was used while that code was written, "final" only at the end.

// key of the record -> the message it came from
export const SOURCES = {
  sse: 'I looked at both options for the assistant replies. The WebSocket version worked on my machine. On staging it died after a minute, and the proxy log shows why: haproxy has `timeout tunnel 60s` and the platform team will not raise it for one service. SSE reconnects by itself with Last-Event-ID, so a cut connection costs nothing. I left the socket code on the branch `spike/ws` in case we ever move off that proxy. The chat page is unchanged apart from the new hook.',
  ssebuf: 'Found it. The events left the server on time but arrived in bursts of about 16 kB. nginx collects small chunks before it passes them on. Setting the header on the route turns that off for this route only. I first tried a padding comment of 2 kB in every event, which also worked but doubled the traffic. The test in `stream.test.ts` now checks that the first event arrives within 200 ms.',
  gql: 'The gateway is gone. It took us from 40 ms to 1.3 seconds on the bookings page, because every room resolved its own venue. Marta spent two days adding dataloaders and it still missed cases. The mobile team only used three queries, and those are plain REST calls now. If someone wants to try again, the last commit with it is a41c9e2.',
  ratel: 'Per IP does not work for us, because the three largest hotels send everyone through one address. They hit the old limit every morning around nine. Per key is fair. I picked 120 because the busiest key peaks at 85 a minute. Responses over the limit get a 429 with a Retry-After header. The counter sits in Redis under `rl:{key}:{minute}`.',
  sess: 'The logouts were never random. The worker clock ran 9 seconds ahead of the token issuer, so fresh tokens looked as if they came from the future. The VM image had no time sync after the last upgrade. I widened the allowed skew and opened a ticket with the platform team to turn chrony on. Users in the logs were all on the Fly machines, none on Vercel.',
  magic: 'We are dropping magic links. Two customers with Outlook Safe Links had every link opened by the scanner before the person saw the mail, so it was already used. We measured 31% failed sign-ins for those two companies. A code to type in would work, but Clerk does not offer it on our plan. Password and Google sign-in stay.',
  hook: 'Stripe sends the same event again when we answer slower than ten seconds, and our handler took up to fourteen because it rendered the invoice inline. Eleven customers were charged twice in one week. All of them have been refunded. The insert into the table now happens first, and the unique index makes the second delivery a no-op. Rendering moved to a job.',
  trial: 'Asking for a card at sign-up cost us most of the trials. In the test in May, 212 of 1,000 visitors started without a card and 64 with one. Paying customers after a month were almost the same: 21 against 19. Fourteen days is enough because most people decide in the first week. The banner starts counting down three days before the end.',
  invoicepdf: 'Ten years is the legal minimum in Germany for invoices, so the bucket has object lock switched on and nobody can delete them, not even us. Rendering happens in the worker because Chromium does not fit into a Vercel function. One PDF takes about 700 ms. The file name is the invoice number, never the customer name.',
  drizzle: 'I swapped the ORM on a branch and measured. Prisma loads a 14 MB engine on every cold start. Drizzle is only TypeScript. The schema moved over in a day with `drizzle-kit pull`. The one thing we lose is nested writes, which we used in two places, and both are plain transactions now. Queries look closer to SQL, which Jonas likes and Ines does not.',
  overlap: 'Checking for a clash in code and then inserting leaves a gap, and last Saturday two guests got the same boat in that gap. The constraint is `EXCLUDE USING gist (room_id WITH =, during WITH &&)` and needs the btree_gist extension. Postgres raises 23P01 when it triggers, and the API turns that into a 409. Back-to-back bookings are fine because the range excludes its end.',
  mongo: 'We talked about a separate store for events. Mongo would take the write load, but every report joins events with bookings and rooms. The numbers do not call for it either: we write 40 events a second at peak and Postgres handles thousands. Let us look again if we pass 2,000 a second. A second database also means a second backup to test.',
  calendar: 'The grid had 7 days times 48 slots times six rooms, and Chrome spent 38 ms on every scroll frame just on layout. Canvas draws the same week in 4 ms. The price is that we had to write our own hit testing and a hidden table for screen readers. That table is in `CalendarA11y.tsx` and has to change whenever the grid changes.',
  darkm: 'Dark mode comes up every month. The app itself would be a day of work. The calendar is the problem: it takes its colours from constants in `paint.ts`, 23 of them, and each needs a dark twin that still passes contrast. Lena wants to do it together with the new theme in the spring. Until then the answer to customers is that it is planned.',
  friday: 'Never again on a Friday. The release on the 14th went out at 16:40, the worker crashed on the new queue format, and nobody saw it until Monday. 1,900 reminders were not sent. From now on nothing goes to production on Friday after 14:00. A fix for something that is down is the one exception, and then two people stay online for an hour.',
  stuck: 'The jobs that hung in "active" all started within a few seconds before a deploy. Fly sends SIGTERM, waits, and then kills the machine. Our process ignored the signal, so the lock stayed until it ran out after 30 minutes. Now the worker stops taking jobs and waits up to 25 seconds. Fly gives us 30, set as `kill_timeout` in fly.toml. The longest job today takes 11 seconds.',
  temporal: 'I ran Temporal for two weeks next to BullMQ. The replay feature is lovely. It also needs four services and its own database, and the upgrade broke once in those two weeks. Hosted would be 200 dollars a month before any traffic. Only the payout flow would profit from it. That flow has five steps and works with a status column.',
  dkim: 'Gmail put our mail into spam because the signature did not verify. The key is 2048 bits, and our DNS provider cuts TXT values at 255 characters without a warning. Split into two strings, it passes. I checked with the show original view in Gmail and with mail-tester, which went from 4.1 to 9.8. The old key from SendGrid is still in the zone and can go in January.',
  r2: 'Sending files through our own server hit the 4.5 MB body limit on Vercel, so anything larger failed with a 413. With presigned URLs the browser talks to the bucket directly. I chose R2 over S3 because it has no egress fee, and guests download far more than they upload. The key contains the workspace id, and the URL is only signed after the permission check.',
  algolia: 'Algolia was the fastest to set up and the results were good. Then the quote came in. We have 1.1 million bookings and they bill per record and per search. Postgres with trigram answers in 45 ms on the same data, which nobody can tell apart from 10. The one thing we miss is synonyms, and support can live without them.',
  accents: 'Support reported that José Álvarez could not be found by typing jose. The index stored the accents and the search box did not. I added the `unaccent` extension, but it is not immutable, so it cannot be used in an index as it is. The wrapper function `f_unaccent` solves that. The index had to be built again, which took six minutes on production with CONCURRENTLY.',
  flaky: 'It failed only between midnight and one in the morning. The test creates a booking for today and the runner is in Virginia, so today was still yesterday there. Setting the zone in CI makes it stable. I also found three other tests that call `new Date()` without an argument. They pass, but they should use the fixed clock from `test/clock.ts`.',
  keyb: 'On a Pixel 7 the notes field sat right behind the keyboard. The default mode resizes the window, and our sheet does not listen to that. Pan moves the whole screen up. The setting lives in app.json under android, so it needs a new build and cannot go out over the air. iOS was fine because we use KeyboardAvoidingView there.',
  dst: 'The Monday yoga class in Lisbon moved from 9 to 10 after the clocks changed. We expanded the series in UTC, where the offset is fixed. Now each repeat is worked out in the zone of the venue and converted afterwards. I repaired 340 bookings with `scripts/fix-dst.ts`. The script is safe to run twice. Autumn has the opposite case, and there is a test for the hour that happens twice.',
  region: 'Two hotel groups asked for it in writing: guest data may not leave the EU. Our contract with them names Frankfurt. That rules out the US region of Sentry, so the project was moved to their EU host. Logs already stay in Frankfurt. The only thing outside is the status page, which holds no customer data. Legal wants to be told before we add any new vendor.',
  cdn: 'A guest saw the booking page of another guest. The CDN stored the page because the response had no Cache-Control header, and it does not look at cookies. It was visible for four minutes, on two pages, and we informed both guests. All routes under /manage now answer with private. I added a check to the smoke test that fails when the header is missing.',
  n1: 'The dashboard asked for the next booking of each room in its own query. A customer with 310 rooms waited nine seconds. One lateral join brings it down to 60 ms. The ORM hid it well, since the code looked like a single call inside a map. I turned on query counting in tests, and any page above 15 queries now fails.',
  moment: 'Moment added 72 kB to the first load and we used five functions. date-fns covers all of them at 6 kB. Time zones needed a second package, `@date-fns/tz`. The codemod did most of the work. Watch out for one difference: startOfWeek begins on Sunday by default, so always pass the locale.',
  widget: 'We tried a web component first. Styles from the host page leaked in on two customer sites, one of them with `* { font-size: 12px !important }`. An iframe is not pretty, but nothing gets in or out. The loader is 1.8 kB and reports its height with postMessage. Allowed sites are set per workspace, and an empty list means every site.',
  cancelp: 'Marketing wanted free cancellation until the last minute. We looked at the numbers: 60% of cancellations inside a day are never rebooked. With 24 hours the venues agreed. Boat rentals asked for 48, so the venue can raise it, but nobody can go lower than 24. The deadline is counted in the zone of the venue.',
  offline: 'The marina has no reception on the pier, and that is where the staff stand with the list. Seven days fit into about 400 kB. The copy is read only. Changes made without a connection would need conflict rules, and we do not want to build those this year. The list shows the time of the last sync at the top so nobody trusts old data.',
  cachek: 'The availability call was 70% of all database load, from people clicking through the days. Thirty seconds is short enough that a taken slot shows up quickly, and the exclusion constraint catches the rest. When a booking is made we delete the key for that day. Hit rate after a week is 83%.',
};

// A real reply also says what was run, changed and planned. These sentences go
// around each message, so the detail has to be found in a longer text.
const TALK = [
  'I read the files you named and the two that import them.', 'Then I ran the type check, which passed.', 'All 412 tests are green.',
  'I changed three files and added one.', 'The diff is small, about 60 lines.', 'Nothing else in the repo calls this function.',
  'I kept the public types as they were.', 'You can see it in the preview once the build finishes.', 'The lint warnings in that folder are older and I left them alone.',
  'Next I would update the docs page, if you want that.', 'I did not touch the lock file.', 'The names follow the rest of the module.',
  'One comment was out of date, so I corrected it.', 'I ran the build twice to be sure.', 'The change is on its own branch.',
  'There is a short note in the pull request.', 'I removed an unused import on the way.', 'Please have a look at the wording of the message.',
  'The old helper is still there because two scripts use it.', 'It took about 20 minutes in total.', 'Let me know if you want it split into two commits.',
];
export function message(key) {
  if (!SOURCES[key]) return undefined;
  const n = Object.keys(SOURCES).indexOf(key);
  const pick = (from, count) => Array.from({ length: count }, (_, i) => TALK[(from + i * 5) % TALK.length]).join(' ');
  return `${pick(n, 6)}\n\n${SOURCES[key]}\n\n${pick(n + 2, 7)}`;
}

// [question, record, words that have to be in the window, exactly as said]
export const DETAIL = {
  dev: [
    ['why did we go with SSE for the assistant replies?', 'sse', 'timeout tunnel 60s'],
    ['where is the old websocket code', 'sse', 'spike/ws'],
    ['why did we remove the GraphQL gateway', 'gql', '1.3 seconds'],
    ['why is the rate limit per key and not per IP?', 'ratel', 'one address'],
    ['what caused the random logouts', 'sess', '9 seconds ahead'],
    ['why did magic links go away', 'magic', 'opened by the scanner'],
    ['how many customers were charged twice', 'hook', 'Eleven customers'],
    ['why do trials not need a card, what did the test show', 'trial', '212 of 1,000'],
    ['why do we keep invoices for ten years', 'invoicepdf', 'legal minimum'],
    ['why did we leave Prisma', 'drizzle', '14 MB engine'],
    ['how does the double booking constraint work', 'overlap', 'EXCLUDE USING gist'],
    ['why did we not use mongo for events', 'mongo', 'joins events with bookings'],
    ['why is the week grid on a canvas', 'calendar', '38 ms'],
    ['what is blocking dark mode', 'darkm', 'paint.ts'],
    ['why can we not deploy on friday', 'friday', '1,900 reminders'],
    ['jobs hang in active again after the deploy, what was it last time', 'stuck', 'the lock stayed'],
  ],
  final: [
    ['remind me why we said no to temporal', 'temporal', 'four services'],
    ['mail is in spam again, how did we find the DKIM problem', 'dkim', '255 characters'],
    ['why do uploads skip our server', 'r2', '4.5 MB'],
    ['why did we turn down algolia', 'algolia', 'bill per record'],
    ['how was the search for José fixed, the index is broken again', 'accents', 'f_unaccent'],
    ['the calendar test is flaky again, what was the reason', 'flaky', 'Virginia'],
    ['android keyboard covers the notes field again, what fixed it', 'keyb', 'app.json'],
    ['how did we repair the bookings after the daylight saving bug', 'dst', 'fix-dst.ts'],
    ['why does customer data have to stay in the EU', 'region', 'hotel groups'],
    ['what happened when the CDN cached a booking page', 'cdn', 'four minutes'],
    ['the dashboard is slow again, what was the cause back then', 'n1', 'lateral join'],
    ['why did we throw out moment', 'moment', '72 kB'],
    ['why is the embed an iframe', 'widget', 'leaked in'],
    ['who decided on 24 hours for cancelling and why', 'cancelp', 'never rebooked'],
    ['why does the phone app keep a week of bookings', 'offline', 'no reception'],
    ['why is availability cached for only 30 seconds', 'cachek', 'taken slot'],
  ],
};

// Broad questions. The answer is a whole topic, not one record.
export const BROAD = {
  dev: [
    ['give me an overview of everything we decided about billing', 'billing'],
    ['what are the rules for auth', 'auth'],
    ['summarise our deploy setup', 'deploy'],
    ['what do we know about jobs', 'jobs'],
    ['walk me through the search decisions', 'search'],
    ['list all database decisions', 'db'],
  ],
  final: [
    ['what have we agreed on for email so far', 'email'],
    ['I am new here, explain how the mobile app is set up', 'mobile'],
    ['show me all decisions about files', 'files'],
    ['which conventions do we have for tests', 'test'],
    ['overview of the infra please', 'infra'],
    ['everything about performance that we settled', 'perf'],
  ],
};

// Records of other, unrelated teams, to see what happens in a long-lived project.
const PART = ['checkout', 'pricing', 'roster', 'ledger export', 'fleet map', 'loyalty', 'kiosk', 'press kit', 'warehouse', 'survey', 'referral', 'menu board', 'print queue', 'ticket desk', 'charger', 'garden', 'archive room', 'door lock', 'parcel', 'studio'];
const WHAT = ['colour picker', 'sync window', 'label printer', 'badge reader', 'price tag', 'floor plan', 'shift swap', 'voucher', 'gift card', 'sensor', 'packing slip', 'score board', 'speaker list', 'seat map', 'driver note', 'tariff', 'import wizard', 'photo wall', 'opening hours', 'stock count'];
const SAY = [
  ['decision', (p, w, n) => `The ${w} in ${p} refreshes every ${n} seconds`],
  ['decision', (p, w, n) => `${p[0].toUpperCase() + p.slice(1)} shows at most ${n} entries in the ${w}`],
  ['fact', (p, w, n) => `The ${w} for ${p} was bought from a supplier in ${1990 + (n % 34)}`],
  ['fix', (p, w, n) => `The ${w} in ${p} froze at item ${n} because a counter was never reset`],
  ['rejected', (p, w) => `A spoken version of the ${w} for ${p} was tried and nobody used it`],
  ['rule', (p, w) => `The ${w} in ${p} must be checked by a second person`],
];
export function others(count) {
  let x = 11;
  const r = (n) => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0), (x >>> 8) % n);
  return Array.from({ length: count }, () => {
    const p = PART[r(PART.length)];
    // Rules are always loaded, so they stay rare, as in a real project.
    const [type, say] = SAY[r(60) === 0 ? 5 : r(5)];
    return [type, p.replace(/ /g, '-'), say(p, WHAT[r(WHAT.length)], 2 + r(240))];
  });
}
