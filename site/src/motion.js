import { animate, stagger } from './vendor/anime.esm.min.js';

export function motion(still) {
  const track = document.querySelector('.track');
  const belt = track.querySelector('.belt');
  const items = [...belt.children];
  const gallery = track.closest('.gallery');
  const pause = gallery.querySelector('.roll-pause');
  const controls = gallery.querySelector('.roller');
  let visible = false, hover = false, focus = false, held = false;
  let speed = 0, last = 0, frame, scroll = 0, target, width = 0;
  let drag, resume, ignoreClick = false;
  // One set of focusable links. Wrap each card at the edge without
  // moving focus or reparenting the active link.
  const layout = () => {
    const next = items[1].offsetLeft - items[0].offsetLeft;
    scroll = width ? scroll / width * next : (items.length * next - track.clientWidth - (next - items[0].offsetWidth)) / 2;
    width = next;
    target = null;
    controls.hidden = items.length * width <= track.clientWidth;
    draw();
  };
  const wrap = (x, w) => ((x % w) + w) % w;
  function draw() {
    if (controls.hidden) scroll = 0;
    const n = items.length * width;
    if (!n) return;
    items.forEach((el,i) => {
      const left = i*width;
      el.style.transform = 'translate3d(' + (wrap(left-scroll+width,n)-width-left) + 'px,0,0)';
    });
  }
  function run(t) {
    frame = 0;
    if (!visible || drag || controls.hidden) return;
    const dt = Math.min(50, t - (last || t));
    last = t;
    const goal = (held || hover || focus || still.matches || target != null) ? 0 : 34;
    speed += (goal-speed) * (1 - Math.exp(-dt/165));
    if (target != null) {
      scroll += (target - scroll) * (1 - Math.exp(-dt/112));
      if (still.matches || Math.abs(target-scroll) < .35) {
        scroll = target;
        target = null;
        speed = 0;
        // A touch swipe has no pointerleave event to restart the belt.
        clearTimeout(resume);
        if (!hover && !focus && !held && !still.matches) resume = setTimeout(wake, 2400);
      }
    } else scroll += speed*dt/1000;
    draw();
    if (speed > .1 || goal || target != null) wake();
    else last = 0;
  }
  function wake() { if (!frame && visible && !drag) frame = requestAnimationFrame(run); }
  const offset = () => (items[0].offsetWidth - track.clientWidth) / 2;
  const snap = x => Math.round((x - offset()) / width) * width + offset();
  const seek = x => { target = x; wake(); };
  for (const b of controls.querySelectorAll('[data-move]')) b.onclick = () => {
    const d = Number(b.dataset.move);
    seek(snap(target ?? scroll) + d * width);
  };
  pause.onclick = () => {
    held = !held;
    pause.setAttribute('aria-pressed', held);
    pause.setAttribute('aria-label', (held ? 'Play' : 'Pause') + ' the feature carousel');
    wake();
  };
  gallery.onpointerenter = e => { if (e.pointerType !== 'touch') { hover = true; wake(); } };
  gallery.onpointerleave = () => { hover = false; wake(); };
  gallery.onfocusin = e => {
    focus = e.target.matches(':focus-visible');
    const index = items.indexOf(e.target);
    if (focus && index >= 0) {
      track.scrollLeft = 0;
      const size = items.length * width;
      seek(scroll + wrap(width*index + offset() - scroll + size/2, size) - size/2);
    }
    wake();
  };
  gallery.onfocusout = () => { focus = false; wake(); };
  track.onpointerdown = e => {
    if (e.button !== 0) return;
    clearTimeout(resume);
    target = null;
    drag = { start: e.clientX, scroll };
    ignoreClick = false;
  };
  track.onpointermove = e => {
    if (!drag) return;
    const dist = drag.start - e.clientX;
    if (!ignoreClick && Math.abs(dist) < 6) return;
    ignoreClick = true;
    track.setPointerCapture(e.pointerId);
    scroll = drag.scroll + dist;
    draw();
  };
  const release = () => {
    if (!drag) return;
    drag = null;
    if (ignoreClick) seek(snap(scroll));
    wake();
  };
  track.onpointerleave = e => { if (!track.hasPointerCapture(e.pointerId)) release(); };
  track.onpointerup = track.onpointercancel = release;
  track.addEventListener('click', e => { if (ignoreClick && e.detail) e.preventDefault(); },true);
  track.ondragstart = () => false;
  layout();
  new ResizeObserver(() => { layout(); wake(); }).observe(track);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; wake(); }).observe(gallery);
  still.addEventListener('change', wake);

  // Animate groups in the projected diagrams, leaving the active link still.
  for (const card of items) {
    let tween;
    const parts = card.querySelectorAll('.active-plane,.plane');
    function pose(on) {
      tween?.pause();
      tween = animate(parts, { y: (_,i) => on && !still.matches ? -4*i : 0,
        delay: stagger(still.matches ? 0 : 24), duration: still.matches ? 0 : 690, ease: 'out(4)' });
    }
    card.onmouseenter = card.onfocus = () => pose(true);
    card.onmouseleave = card.onblur = () => pose(false);
  }
  const observer = new IntersectionObserver(entries => entries.forEach(e => {
    if (e.isIntersecting) {
      observer.unobserve(e.target);
      if (!still.matches) animate(e.target, { opacity: [.48,1], y: [24,0], duration: 930, ease: 'out(4)' });
    }
  }), { threshold: .06 });
  document.querySelectorAll('.section-intro,.board,.faq .wrap,.install .wrap,.query .wrap,.foot-grid').forEach(el => observer.observe(el));
}
