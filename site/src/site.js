// Copy buttons and the small-screen menu.
const say = document.body.appendChild(Object.assign(document.createElement('p'), { className: 'vh', role: 'status' }));
document.addEventListener('click', async (e) => {
  const b = e.target.closest('.copy');
  if (b) {
    let done = true;
    try {
      await navigator.clipboard.writeText(b.dataset.copy);
    } catch {
      // No clipboard access: select the text, so a key press copies it.
      done = false;
      const range = document.createRange();
      range.selectNodeContents(b.parentElement.querySelector('code'));
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    }
    b.dataset.done = done ? 'Copied' : 'Selected';
    const label = b.querySelector('[data-idle]');
    if (label) label.textContent = b.dataset.done;
    say.textContent = b.dataset.done;
    clearTimeout(b.timer);
    b.timer = setTimeout(() => {
      delete b.dataset.done;
      if (label) label.textContent = label.dataset.idle;
    }, 1600);
  }
});
// The menu of small screens fills the page. It rolls up again before it closes.
{
  const menu = document.querySelector('.menu');
  const button = menu.querySelector('summary');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const shut = () => {
    if (!menu.open || menu.classList.contains('shut')) return;
    const end = () => ((menu.open = false), menu.classList.remove('shut'));
    if (still.matches) return end();
    menu.classList.add('shut');
    Promise.allSettled(menu.querySelector('nav').getAnimations().map((a) => a.finished)).then(() => menu.classList.contains('shut') && end());
  };
  button.addEventListener('click', (e) => {
    if (menu.open) (e.preventDefault(), shut());
  });
  menu.addEventListener('toggle', () => {
    button.setAttribute('aria-label', menu.open ? 'Close the menu' : 'Menu');
    // Behind the open menu nothing can be reached.
    for (const x of document.querySelectorAll('main, footer')) x.inert = menu.open;
  });
  document.addEventListener('click', (e) => {
    if (menu.open && (!menu.contains(e.target) || e.target.closest('a'))) shut();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu.open) (shut(), button.focus());
  });
  matchMedia('(min-width: 861px)').addEventListener('change', (e) => e.matches && shut());
}
// Long pages: mark the part that is being read.
{
  const contents = document.querySelector('.contents');
  if (contents) {
    document.addEventListener('click', e => {
      if (!contents.contains(e.target) || e.target.closest('a')) contents.open = false;
    });
    contents.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        contents.open = false;
        contents.querySelector('summary').focus();
      }
    });
    contents.addEventListener('focusout', e => {
      if (e.relatedTarget && !contents.contains(e.relatedTarget)) contents.open = false;
    });
  }
  const links = new Map([...document.querySelectorAll('.doc aside a')].map((a) => [a.hash.slice(1), a]));
  const heads = [...document.querySelectorAll('.prose h2, .prose h3')];
  const mark = () => {
    const length = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    document.documentElement.style.setProperty('--read', Math.min(1, scrollY / length));
    const now = heads.filter((h) => h.getBoundingClientRect().top < 140).at(-1);
    links.forEach((a, id) => a.classList.toggle('here', id === now?.id));
  };
  if (links.size) (addEventListener('scroll', mark, { passive: true }), mark());
}
// Questions, tables and notes open and close smoothly.
for (const d of document.querySelectorAll('.faq details, .data, .prose details')) {
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const body = d.querySelector(':scope > div');
  let move = null;
  if (d.matches('.data')) d.open = false;
  d.querySelector('summary').addEventListener('click', (e) => {
    e.preventDefault();
    const closing = d.open && !d.classList.contains('down');
    const from = d.open ? body.offsetHeight : 0;
    move?.cancel();
    if (still.matches) return (d.open = !closing);
    d.open = true;
    d.classList.toggle('down', closing);
    const to = closing ? 0 : body.scrollHeight;
    move = body.animate([{ height: `${from}px`, opacity: closing ? 1 : from ? 1 : 0 }, { height: `${to}px`, opacity: closing ? 0 : 1 }], { duration: 420, easing: 'cubic-bezier(.3, .7, .1, 1)' });
    move.onfinish = () => {
      if (closing) (d.open = false), d.classList.remove('down');
    };
  });
}
// Wide tables keep their first column. A line marks it once the rest has moved, and
// the note below says that there is more. Its knot shows how far the table has moved.
for (const t of document.querySelectorAll('.table')) {
  const note = t.nextElementSibling;
  const words = note.querySelector('span');
  const over = () => t.scrollWidth - t.clientWidth;
  const read = () => {
    const at = over() > 1 ? Math.min(1, t.scrollLeft / over()) : 0;
    note.hidden = over() <= 1;
    note.style.setProperty('--at', at.toFixed(3));
    words.textContent = at > 0.98 ? 'Scroll right to go back' : 'Scroll left to see more';
    t.classList.toggle('moved', t.scrollLeft > 1);
  };
  note.addEventListener('click', () => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    t.scrollTo({ left: t.scrollLeft / over() > 0.98 ? 0 : t.scrollLeft + t.clientWidth * 0.6, behavior: still ? 'auto' : 'smooth' });
  });
  t.addEventListener('scroll', read, { passive: true });
  new ResizeObserver(read).observe(t);
}

// Desktop dropdowns use native summaries so the links also work without JS.
{
  const options = [...document.querySelectorAll('.drop')];
  const close = except => options.forEach(el => { if (el !== except) el.open = false; });
  for (const el of options) {
    let timer, preview = false;
    const summary = el.querySelector('summary');
    el.addEventListener('toggle', () => {
      if (el.open) close(el);
      else preview = false;
      summary.setAttribute('aria-expanded', String(el.open));
    });
    el.addEventListener('pointerenter', e => {
      clearTimeout(timer);
      if (e.pointerType === 'mouse' && !options.some(d => d.contains(document.activeElement))) {
        timer = setTimeout(() => { if (!el.open) preview = el.open = true; }, 130);
      }
    });
    el.addEventListener('pointerleave', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (!el.matches(':focus-within')) el.open = false; }, 180);
    });
    summary.addEventListener('click', e => {
      clearTimeout(timer);
      if (preview && e.detail && el.open) e.preventDefault();
      preview = false;
    });
    el.addEventListener('keydown', e => {
      if (e.key === 'Escape') { el.open = false; summary.focus(); }
      if (e.key === 'ArrowDown' && e.target === summary) {
        e.preventDefault();
        el.open = true;
        el.querySelector('a').focus();
      }
    });
  }
  document.addEventListener('click', e => { if (!e.target.closest('.drop summary')) close(); });
  document.addEventListener('focusin', e => close(e.target.closest('.drop')));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  const end = document.querySelector('.signature');
  if (end && !matchMedia('(prefers-reduced-motion:reduce)').matches) {
    end.onpointermove = e => end.style.setProperty('--x', (40 + 20*e.clientX/innerWidth)+'%');
  }
}
