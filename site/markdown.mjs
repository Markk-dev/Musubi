// A small Markdown reader for this project's own files.
import { MORE, icon } from './icons.mjs';
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = (s) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/&\w+;/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function inline(s) {
  const code = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => `\0${code.push(`<code>${esc(c)}</code>`) - 1}\0`);
  s = esc(s)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  return s.replace(/\0(\d+)\0/g, (_, i) => code[i]);
}
export const codeBlock = (text) => `<div class="code"><pre tabindex="0"><code>${esc(text)}</code></pre><button type="button" class="copy" data-copy="${esc(text)}" aria-label="Copy the code">${icon('copy')}${icon('done', 'ok')}</button></div>`;

export function markdown(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  const heads = [];
  const used = new Set();
  let html = '';
  let i = 0;
  const cells = (l) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => inline(c.trim()));
  while (i < lines.length) {
    const l = lines[i];
    let m;
    if (!l.trim()) i++;
    else if ((m = l.match(/^```(\w*)/))) {
      const body = [];
      while (++i < lines.length && !lines[i].startsWith('```')) body.push(lines[i]);
      i++;
      html += codeBlock(body.join('\n'));
    } else if ((m = l.match(/^(#{1,4}) (.+)/))) {
      // "[0.1.0]" in a changelog heading is a version, not a link.
      const text = inline(m[2].replace(/^\[([^\]]+)\](?!\()/, '$1'));
      let id = slug(text);
      while (used.has(id)) id += '-2';
      used.add(id);
      heads.push({ level: m[1].length, text, id });
      html += `<h${m[1].length} id="${id}">${text}</h${m[1].length}>`;
      i++;
    } else if (/^\|/.test(l) && /^\|[\s:|-]+$/.test(lines[i + 1] || '')) {
      const head = cells(l);
      i += 2;
      let body = '';
      while (i < lines.length && /^\|/.test(lines[i])) {
        const [first, ...rest] = cells(lines[i++]);
        body += `<tr><th scope="row">${first}</th>${rest.map((c) => `<td>${c}</td>`).join('')}</tr>`;
      }
      html += `<div class="table" tabindex="0"><table>${head.some(Boolean) ? `<thead><tr>${head.map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead>` : ''}<tbody>${body}</tbody></table></div>${MORE}`;
    } else if ((m = l.match(/^<details><summary>(.+)<\/summary>$/))) {
      const from = ++i;
      while (i < lines.length && lines[i] !== '</details>') i++;
      html += `<details><summary>${inline(m[1])}${icon('plus')}</summary><div>${markdown(lines.slice(from, i++).join('\n')).html}</div></details>`;
    } else if (/^(?:- |\d+\. )/.test(l)) {
      const tag = l.startsWith('- ') ? 'ul' : 'ol';
      let items = '';
      while (i < lines.length && /^(?:- |\d+\. )/.test(lines[i])) items += `<li>${inline(lines[i++].replace(/^(?:- |\d+\. )/, ''))}</li>`;
      html += `<${tag}>${items}</${tag}>`;
    } else {
      const p = [];
      while (i < lines.length && lines[i].trim() && !/^(?:```|#{1,4} |\||<details>|- |\d+\. )/.test(lines[i])) p.push(lines[i++]);
      html += `<p>${inline(p.join(' '))}</p>`;
    }
  }
  return { html, heads };
}
