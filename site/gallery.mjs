import { icon } from './icons.mjs';

const cards = [
  ['Write', 'Keep project rules and decisions in a local file you can inspect.', 'docs.html#save-a-record'],
  ['Select', 'Bring back the few records that match your next request.', '#playground'],
  ['Compress', 'Shorten a noisy test log and keep a link to the full output.', 'docs.html#shorten-a-successful-test-log'],
  ['Isolate', 'Give a side task its own brief without the rest of the chat.', 'docs.html#start-a-fresh-chat'],
  ['Verify', 'Flag a decision when the code behind it has changed.', '#how'],
];

// Orthographic projections of five small mechanisms. SVG keeps the hairlines
// sharp when the gallery moves and at any device pixel ratio.
function plate(index) {
  const group = (shape, y, hot = false, x = 0) => `<g transform="translate(${x} ${y})"><g class="${hot ? 'active-plane' : 'plane'}">${shape}</g></g>`;
  const square = (w, d = 1, detail = '') => `<g transform="scale(${w} ${w*d})">
    <path d="M-109 0 0 55 109 0V8L0 63 -109 8Z"/><path d="M-109 0 0 -55 109 0 0 55Z"/>
    <g transform="matrix(.88 .44 -.88 .44 0 0)">${detail}</g></g>`;
  const stack = (n, f) => Array.from({ length:n }, (_, i) => f(i)).join('');
  const lines = stack(5,i => `<path d="M-42 ${i*15-28} H${i === 4 ? 5 : 40}" />`);
  const ring = `<circle r="36"/><circle r="26"/><path d="M-52 0H52 M0 -52V52"/>`;
  const wire = `<path class="wire" d="M-109 -58V65 M109 -58V65 M0 -115V119"/>`;
  const create = [
    () => wire + stack(4,i=>group(square(1,1,i===3?lines:''), 46-i*30, i===2)),
    () => stack(9,i=> {
      const u = i % 3 - 1, v = Math.floor(i / 3) - 1;
      return group(square(.33,1,i===4?ring:''),(u+v)*21 + (i===4?-38:13),i===4,(u-v)*42);
    }),
    () => wire + stack(5,i=>group(square(i*.14+.41,1,i===4?lines:''),60-i*25,i===0||i===1)),
    () => group(square(.78,1,ring),38) + `<path class="wire" d="M0 38V14L-71 -21V-44 M0 14 71 -21V-44"/>` +
      group(square(.52,1,lines),-42,false,-71)+group(square(.52,1,lines),-42,true,71),
    () => group(square(1,1,lines),24) + group(`<g transform="translate(0,-18)"><ellipse rx="76" ry="38"/><ellipse rx="63" ry="30"/><path d="M-25 -1 -4 11 28 -10" class="tick"/></g>`,-7,true),
  ];
  return `<svg viewBox="-170 -106 340 212" class="diagram" aria-hidden="true">${create[index]()}</svg>`;
}

export function gallery() {
  return `<section class="gallery ruled" id="features" aria-labelledby="features-h">
    <div class="wrap section-intro">
      <h2 id="features-h">Keep the context.<br><em>Cut the noise.</em></h2>
      <div class="roller">
        <button type="button" data-move="-1" aria-label="Previous feature">${icon('left')}</button>
        <button type="button" class="roll-pause" aria-label="Pause the feature carousel" aria-pressed="false"></button>
        <button type="button" data-move="1" aria-label="Next feature">${icon('right')}</button>
      </div>
    </div>
    <div class="track" role="region" aria-label="Musubi features"><div class="belt">
      ${cards.map(([name, text, href], i)=>`<a class="mechanism" href="${href}">
        <h3>${name} ${icon('right')}</h3><p>${text}</p>${plate(i)}</a>`).join('')}
    </div></div></section>`;
}
