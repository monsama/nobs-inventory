/* A small copy button that shows when the pointer rests on a value: a device's name, IP, MAC, serial number, user or
   location, in the List, the Table and the key facts of a device's page. A click copies the value alone (no row opens).
   One button for the whole page, laid over the value's end; touch screens (no hover) go without it. */
import { toast } from './01-core.js';
import { COPY_ICON, copy } from './copy-section.js';

const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
/* The Table's columns worth copying (views-table.js keys). */
const TABLE_COLS = new Set(['code', 'name', 'model', 'loc', 'user', 'ip', 'mac', 'serial', 'invoice', 'supplier', 'purpose', 'host', 'dloc']);
/* The key facts of a device's page worth copying. */
const FACTS = new Set(['user', 'location', 'ip', 'network', 'serial number', 'model', 'mac']);
/* The text of el without what is beside the value (a "via host" note, a New mark, a description under the name). */
const textOf = (el, drop = '.via, .mk, small, .n-desc, .sec-copy') => {
  const c = /** @type {HTMLElement} */ (el.cloneNode(true));
  c.querySelectorAll(drop).forEach(x => x.remove());
  return clean(c.textContent);
};
/** What can be copied where the pointer is: the element to put the button at, the value and what it is.
    @param {Element|null} t @returns {{ el: HTMLElement, value: string, what: string } | null} */
export function copyTarget(t){
  if (!t || !t.closest) return null;
  const at = (/** @type {Element|null} */ el, what, value) => el && value && value !== '-' ? { el: /** @type {HTMLElement} */ (el), value, what } : null;
  /* The List. */
  const row = t.closest('.lrow');
  if (row) {
    const nm = t.closest('.c-nl'); if (nm) { const b = nm.querySelector('.nm'); return at(b, 'Name', b && clean(b.textContent)); }
    const ser = t.closest('.c-desc.alt'); if (ser) return at(ser, 'Serial number', clean(ser.textContent).replace(/^Serial number\s*/i, ''));
    for (const [sel, what] of [['.c-ip', 'IP'], ['.c-user', 'User'], ['.c-loc', 'Location']]) { const c = t.closest(sel); if (c) return at(c, what, textOf(c)); }
    return null;
  }
  /* The Table: a cell of a column worth copying (by its heading). */
  const td = t.closest('table.grid[data-data] td');
  if (td) {
    const th = td.closest('table').querySelector(`thead th:nth-child(${/** @type {HTMLTableCellElement} */ (td).cellIndex + 1})`);
    const k = th && /** @type {HTMLElement} */ (th).dataset.ck;
    if (!k || !TABLE_COLS.has(k) || td.querySelector('input,select,textarea')) return null;
    return at(td, clean(th.textContent), k === 'name' ? clean((td.querySelector('.rowopen') || td).textContent) : textOf(td));
  }
  /* A device's page: its name and code in the header, and the key facts under it. */
  const title = t.closest('#toolbar .obj-title, #toolbar .obj-id > .code');
  if (title) return at(title, title.matches('.code') ? 'Code' : 'Name', clean(title.textContent));
  const of = t.closest('.ofacts .of');
  if (of) {
    const what = clean((of.querySelector('small') || {}).textContent);
    const v = of.querySelector(':scope > :not(small)');
    return FACTS.has(what.toLowerCase()) ? at(v, what.charAt(0) + what.slice(1).toLowerCase(), v && textOf(v)) : null;
  }
  return null;
}

let btn = /** @type {HTMLButtonElement|null} */ (null), cur = /** @type {ReturnType<typeof copyTarget>} */ (null);
const hide = () => { if (btn) btn.hidden = true; cur = null; };
function button(){
  if (btn) return btn;
  btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'cv-btn'; btn.innerHTML = COPY_ICON; btn.hidden = true; btn.tabIndex = -1;
  btn.addEventListener('mousedown', e => e.preventDefault());
  btn.addEventListener('click', async e => {
    e.preventDefault(); e.stopPropagation();
    if (!cur) return;
    const { value, what } = cur;
    const ok = await copy(value);
    toast(ok ? `${what} copied: ${value.length > 60 ? value.slice(0, 57) + '…' : value}` : 'Could not copy.');
    if (ok && btn) { btn.classList.add('done'); setTimeout(() => btn && btn.classList.remove('done'), 900); }
  });
  btn.addEventListener('mouseleave', e => { if (!cur || !cur.el.contains(/** @type {Node} */ (e.relatedTarget))) hide(); });
  document.body.append(btn);
  return btn;
}
/* Right after the value's text when it fits in its box, else over the box's right end (on a background, over the
   text it cuts off); in the middle of the line. */
function place(c){
  const b = button();
  /* The room the value has: its cell or column (the name's button is only as wide as the name). */
  const host = c.el.closest('td, .c-nl, .c-desc, .c-ip, .c-user, .c-loc, .of, .obj-id') || c.el, room = host.getBoundingClientRect();
  /* A key fact is as wide as its text: the button goes into the gap to the next one (36px), clear of it. */
  const roomRight = host.matches('.of') ? room.right + 30 : room.right;
  const r = document.createRange(); r.selectNodeContents(c.el);
  const text = r.getBoundingClientRect(), box = c.el.getBoundingClientRect(), size = 22, gap = 4;
  const end = Math.min(text.width ? text.right : box.right, box.right);
  const right = Math.min(roomRight, window.innerWidth - 2);
  const left = end + gap + size <= right ? end + gap : right - size;
  const mid = text.height ? text.top + text.height / 2 : box.top + box.height / 2;
  b.style.left = `${Math.round(left)}px`; b.style.top = `${Math.round(mid - size / 2)}px`;
  b.classList.toggle('over', left < end);
  b.title = `Copy ${c.what.toLowerCase()}`; b.setAttribute('aria-label', `Copy ${c.what.toLowerCase()}: ${c.value}`);
  b.hidden = false;
}
document.addEventListener('mouseover', e => {
  if (document.documentElement.classList.contains('touch')) return;
  const t = /** @type {Element} */ (e.target);
  if (btn && (t === btn || btn.contains(t))) return;
  const c = copyTarget(t);
  if (!c) { hide(); return; }
  if (cur && cur.el === c.el) return;
  cur = c; place(c);
});
/* The page moved or changed under it: gone until the pointer moves again. */
for (const ev of ['scroll', 'wheel', 'keydown', 'resize']) window.addEventListener(ev, hide, { capture: true, passive: true });
