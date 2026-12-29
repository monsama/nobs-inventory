/* A copy button on each section of a device's page (Properties, Software, Contracts …): it copies what the section
   shows as plain text, to paste into a ticket, a mail or a spreadsheet. A table is copied as rows of tab-separated cells
   (a spreadsheet takes it as columns), fields as "Label: value", anything else as its text. Nothing hidden is copied. */
import { toast } from './01-core.js';

export const COPY_ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>';
const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
const visible = el => !!(el.offsetParent || el.getClientRects().length);

/* What a field shows: the option picked, the text typed, yes or no for a tick. */
function fieldValue(c){
  if (!c) return '';
  if (c instanceof HTMLSelectElement) return clean(c.selectedOptions[0] ? c.selectedOptions[0].textContent : '');
  if (c instanceof HTMLInputElement) return c.type === 'checkbox' || c.type === 'radio' ? (c.checked ? 'yes' : 'no') : clean(c.value);
  if (c instanceof HTMLTextAreaElement) return c.value.trim();
  return clean(c.textContent);
}
function tableText(t){
  return [...t.rows].filter(visible).map(r => [...r.cells].filter(c => !c.classList.contains('selcol')).map(c => clean(c.innerText)).join('\t')).filter(l => l.replace(/\t/g, '').trim()).join('\n');
}
/* A form: each label with its field (by its for, else the next element). */
function formText(f){
  return [...f.querySelectorAll('label')].filter(visible).map(l => {
    const c = l.htmlFor ? document.getElementById(l.htmlFor) : l.nextElementSibling;
    const v = c && !l.contains(c) ? fieldValue(c.matches('input,select,textarea') ? c : c.querySelector('input,select,textarea') || c) : '';
    return v ? `${clean(l.textContent)}: ${v}` : '';
  }).filter(Boolean).join('\n');
}
/** The text of a section: everything after its heading. @param {HTMLElement} panel @param {HTMLElement} head */
export function sectionText(panel, head){
  const out = [];
  for (const el of /** @type {HTMLElement[]} */ ([...panel.children])) {
    if (el === head || !visible(el)) continue;
    const tables = el.matches('table') ? [el] : [...el.querySelectorAll('table')];
    if (tables.length) { out.push(...tables.filter(visible).map(tableText)); continue; }
    if (el.matches('.form') || el.querySelector('.form label')) { out.push(formText(el.matches('.form') ? el : el.querySelector('.form'))); continue; }
    out.push(el.innerText.split('\n').map(clean).filter(Boolean).join('\n'));
  }
  return out.filter(Boolean).join('\n\n').trim();
}
export async function copy(text){
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    /* Without the clipboard API (a page served over plain http): the old way. */
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.append(ta); ta.select();
    let ok; try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove(); return ok;
  }
}
/** Puts the copy button in a section heading of a device's page (once), when the section has something to copy. @param {HTMLElement} head */
export function addCopyButton(head){
  const panel = /** @type {HTMLElement|null} */ (head.parentElement);
  /* Not in the heading (it is a button that folds the section): beside it, over its right end. An empty panel (its ×
     puts it back to Add) has nothing to copy. */
  if (!panel || panel.querySelector(':scope > .sec-copy') || head.querySelector('.xhide')) return;
  if (!sectionText(panel, head) || panel.querySelector(':scope > .empty, :scope > p.muted:only-of-type')) return;
  const title = clean(head.childNodes[0] ? head.childNodes[0].textContent : head.textContent) || 'this section';
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'icon ghost sec-copy'; b.innerHTML = COPY_ICON;
  b.title = `Copy ${title}`; b.setAttribute('aria-label', `Copy ${title}`);
  b.addEventListener('click', async e => {
    e.stopPropagation();
    /* A folded section is copied all the same: what it holds is in the page. */
    const was = panel.classList.contains('collapsed'); if (was) panel.classList.remove('collapsed');
    const text = sectionText(panel, head);
    if (was) panel.classList.add('collapsed');
    toast(text && await copy(text) ? `${title} copied` : 'Nothing to copy here.');
  });
  head.after(b); panel.classList.add('has-copy');
}
