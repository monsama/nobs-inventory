/* Editing a field in its cell of the Table, for admins: a double-click on a cell (Enter or F2 on a cell with the focus,
   a long press on a touch screen) opens the field's own control there, as the device's page has it: a list for the
   status, the rooms for the location, the models and suppliers to pick from, a date field for a day, a number for the
   price. Enter saves, Esc puts the value back, Tab and Shift+Tab save and go on to the next or the previous field of
   the row. Saved as on the device page: checked first (a day, an amount, an address, an address or serial number
   another device has), an edit by hand with a line in the device's history and Undo, and kept from the syncs where one
   fills the field (the cell says so before). The user opens Hand out, Retired the Retire dialog, In stock with somebody
   Take back, as from the List's pencil. A single click on a cell still opens the device, a moment later (as long as a double-click may take). */
import { attachedIds } from './follow-host.js';
import { $, MODELS, STATUS, byId, esc, st, feedLinked, feedOwns, fieldFixed, hist, markHand, now, objs, pickHand, rels, restoreSnapshot, setByHand, snapshot, toastUndo } from './01-core.js';
import { isAdmin, rackLocFollow, who } from './04-settings.js';
import { queueServerSave } from './07-render.js';
import { money, num } from './09-costs.js';
import { fieldCtl, ipClash, typeFieldsOf } from './17-fields.js';
import { openObj } from './02-views.js';
import { retireModal } from './03-object-modals.js';
import { handOutModal, takeBackModal } from './27-handout.js';
import { syncOwned } from './28-restore.js';
import { checkAddress } from './addr.js';
import { parseDay } from './datefield.js';
import { editText, fieldNote } from './restore.js';
import { isPlaceholderSerial } from './serials.js';
import { SOURCE_LABEL } from './sync-map.js';
import { html, rawHtml } from './html.js';

/* The Table's columns that are a device's field and edited in the cell. */
export const CELL_FIELDS = ['model', 'loc', 'user', 'status', 'ip', 'mac', 'serial', 'warranty', 'purchased', 'price', 'supplier', 'invoice', 'purpose'];
const SHOWN_DAY = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? `${v.slice(8, 10)}.${v.slice(5, 7)}.${v.slice(0, 4)}` : v;
/* The field k of device o as its page has it ([key, label, kind]), or null when it has none or it is not edited here. */
export function cellField(o, k){
  if (!o || !CELL_FIELDS.includes(k) || o.review) return null;
  const f = typeFieldsOf(o.type).find(x => x[0] === k);
  if (!f) return null;
  /* A device attached to another is where that one is: its location is not picked. */
  if (k === 'loc' && attachedIds(rels).has(o.id)) return null;
  return f;
}
/* The source that writes field k of o now ('ls', 'graph', 'ad') or '': a value typed here is then kept from it. */
const ownerOf = (o, k) => {
  if (!syncOwned(o, k)) return '';
  const fixed = fieldFixed(o, k);
  return fixed && fixed !== 'hand' ? fixed : feedOwns(o, k) ? 'ls' : 'graph';
};
/* The cell's HTML with what makes it editable for an admin: its field and a place in the keys (not in the Tab order). */
export const editableCell = (o, k, cellHtml) => {
  const h = String(cellHtml);
  if (!isAdmin() || !cellField(o, k)) return h;
  const tip = /^<td\b[^>]*\btitle=/.test(h) ? '' : ' title="Double-click to edit"';
  return h.replace(/^<td\b/, `<td data-ek="${k}" tabindex="-1"${tip}`);
};

let editing = null;       /* { td, o, k, f } while a cell is edited */
let clickTimer = 0;       /* a click on a cell opens the device a moment later, unless a second one comes */
let pressed = false;      /* a long press opened the editor: the click after it opens nothing */
let redraw = () => {};

const cellOf = (id, k) => /** @type {HTMLElement|null} */ (document.querySelector(`#view tr[data-open="${CSS.escape(id)}"] td[data-ek="${k}"]`));
const cellsInRow = td => /** @type {HTMLElement[]} */ ([...td.closest('tr').querySelectorAll('td[data-ek]')]);
const close = (focusId = null, focusK = null) => {
  editing = null;
  /* Only while the Table is shown: one left meanwhile (a device opened, another view) is not drawn over. */
  if (st.tab !== 'table') return;
  redraw();
  const c = focusId && cellOf(focusId, focusK); if (c) c.focus({ preventScroll: true });
};
const say = (td, msg) => {
  const m = /** @type {HTMLElement|null} */ (td.querySelector('.te-msg'));
  if (!m) return;
  m.textContent = msg; m.hidden = !msg; m.classList.remove('up');
  /* Under the cell, or above it when the table ends below it (the last rows). */
  const wrap = td.closest('.gridwrap'), r = m.getBoundingClientRect();
  if (msg && wrap && r.bottom > wrap.getBoundingClientRect().bottom) m.classList.add('up');
};

/* Scrolls the table so the cell is in full view: not under the pinned columns on the left, not past the right edge. */
function intoView(td){
  const wrap = /** @type {HTMLElement|null} */ (td.closest('.gridwrap'));
  if (!wrap) return;
  const r = td.getBoundingClientRect(), w = wrap.getBoundingClientRect();
  const pinned = Math.max(w.left, ...[...td.closest('tr').querySelectorAll('td.pinned, td.selcol, td[data-pinned]')].map(x => x.getBoundingClientRect().right), ...[...wrap.querySelectorAll('thead th[data-pin]')].map(x => x.getBoundingClientRect().right));
  if (r.left < pinned) wrap.scrollLeft -= pinned - r.left + 4;
  else if (r.right > w.right) wrap.scrollLeft += Math.min(r.right - w.right + 4, r.left - pinned - 4);
}
/* The editor in the cell. */
function startEdit(td){
  const o = byId(td.closest('tr').dataset.open), k = td.dataset.ek, f = cellField(o, k);
  if (!o || !f || !isAdmin()) return;
  if (editing) return;
  clearTimeout(clickTimer);
  if (k === 'user'){ handOutModal([o.id]); return; }
  editing = { td, o, k, f };
  intoView(td);
  const owner = ownerOf(o, k);
  /* A function as the replacement: a name with $` or $& in it is taken as written, not as a pattern. */
  const ctl = fieldCtl(o, f, 'te_').replace(/<(input|select) /, (_, tag) => `<${tag} aria-label="${esc(`${f[1]} of ${o.name}`)}" `);
  td.classList.add('te-on');
  td.innerHTML = String(html`<div class="te-box">${rawHtml(ctl)}${owner ? html`<span class="te-note">${SOURCE_LABEL[owner] || owner} fills this: a value set here is kept from it</span>` : ''}<span class="te-msg" role="alert" hidden></span></div>`);
  const c = /** @type {HTMLInputElement|HTMLSelectElement} */ (td.querySelector('input:not(.df-native):not([type="hidden"]), select'));
  if (c){ c.focus(); if (c instanceof HTMLInputElement && c.type !== 'date') c.select(); }
}
/* What the control holds, checked as the device page checks it: { ok, value } or { ok: false, msg }. */
function readValue(o, k, f, raw){
  const t = String(raw ?? '').trim();
  if (f[2] === 'date'){ if (!t) return { ok: true, value: '' }; const d = parseDay(t); return d ? { ok: true, value: d } : { ok: false, msg: `${t} is not a day: write it as dd.mm.yyyy.` }; }
  if (f[2] === 'money'){ if (!t) return { ok: true, value: undefined }; const n = num(t); return n === undefined ? { ok: false, msg: 'The price is a number up to 1 000 000 000, e.g. 1290 or 99.50.' } : { ok: true, value: n }; }
  if (k === 'ip' || k === 'mac'){
    const a = checkAddress(k, t); if (!a.ok) return { ok: false, msg: a.msg };
    if (k === 'ip' && a.value){ const c = ipClash(o, a.value); if (c && c.level === 'warn') return { ok: false, msg: c.text }; }
    if (k === 'mac' && a.value){ const other = objs.find(x => x !== o && x.status !== 'retired' && !x.review && String(x.mac || '').toLowerCase() === a.value); if (other) return { ok: false, msg: `${other.name} has this MAC address.` }; }
    return { ok: true, value: a.value };
  }
  if (k === 'serial' && t && !isPlaceholderSerial(t)){
    const other = objs.find(x => x !== o && x.status !== 'retired' && !x.review && String(x.serial || '').trim().toLowerCase() === t.toLowerCase());
    if (other) return { ok: false, msg: `${other.name} has this serial number.` };
  }
  return t.length > 500 ? { ok: false, msg: 'Up to 500 characters.' } : { ok: true, value: t };
}
/* Saves the cell's value; then = 'next' or 'prev' goes on to that field of the row. Returns false when it is not saved
   (a value that is wrong: the cell says why and stays open). */
function commit(then = ''){
  if (!editing) return true;
  const { td, o, k, f } = editing;
  const c = /** @type {HTMLInputElement|HTMLSelectElement} */ (td.querySelector('input:not(.df-native):not([type="hidden"]), select'));
  const go = () => {
    const cells = cellsInRow(td).filter(x => x === td || x.dataset.ek !== 'user'), i = cells.indexOf(td), to = then === 'next' ? cells[i + 1] : then === 'prev' ? cells[i - 1] : null, tk = to && to.dataset.ek;
    close(o.id, tk || k);
    if (tk){ const again = cellOf(o.id, tk); if (again) startEdit(again); }
  };
  if (!c){ go(); return true; }
  if (k === 'status'){
    const to = c.value;
    if (to === o.status){ go(); return true; }
    editing = null;
    if (to === 'retired'){ redraw(); retireModal(o); return true; }
    /* Into stock with somebody: the same take-back as on the device page. */
    if (to === 'stock' && (o.uid || o.user || o.hotdesk)){ redraw(); takeBackModal([o]); return true; }
    save(o, k, f, to, () => { o.status = to; delete o.stockAuto; });
    go(); return true;
  }
  const r = readValue(o, k, f, c.value);
  if (!r.ok){ say(td, r.msg); c.focus(); return false; }
  const from = o[k];
  if (String(from ?? '') === String(r.value ?? '')){ go(); return true; }
  save(o, k, f, r.value, () => {
    if (k === 'loc'){ if (feedLinked(o) || (o.graph && o.graph.added)) pickHand(o, 'loc'); o.loc = r.value; markHand(o, 'loc'); if (o.type === 'rack') rackLocFollow(o); return; }
    if (k === 'price'){ if (r.value === undefined) delete o.price; else o.price = r.value; return; }
    o[k] = r.value;
    if (k === 'model' && r.value && !MODELS.includes(r.value)) MODELS.push(r.value);
  });
  go(); return true;
}
/* As the device page saves a field: kept from the sync that fills it, one history line with both values, Undo. */
function save(o, k, f, to, apply){
  /* A rack moved takes its devices along (rackLocFollow): Undo puts them back too. */
  const snap = snapshot(k === 'loc' && o.type === 'rack' ? [o, ...objs.filter(x => x.rack === o.id)] : [o]), from = o[k], kept = !!ownerOf(o, k);
  if (k !== 'status') setByHand(o, k, to);
  apply();
  o.handAt = new Date().toISOString();
  const shown = v => k === 'status' && STATUS[v] ? STATUS[v].label : k === 'price' && typeof v === 'number' ? money(v).replace(/&nbsp;|&#160;/g, ' ') : SHOWN_DAY(v);
  const msg = editText(f[1], shown(from), shown(o[k]));
  hist(o, now(), `${msg} by ${who()} (Table)${kept ? ' · kept from the syncs' : ''}`, fieldNote(k, from, o[k]));
  queueServerSave();
  toastUndo(`${o.name}: ${msg}`, () => { restoreSnapshot(snap, `${msg} undone by ${who()}`); queueServerSave(); redraw(); });
}

/* Binds the Table drawn by draw (the Table's own render, which keeps the scroll). Called each time it is drawn. */
export function bindTableEdit(draw){
  redraw = draw;
  if (editing && !editing.td.isConnected) editing = null;
  const table = $('#view table.grid');
  if (!table || !isAdmin()) return;
  table.addEventListener('dblclick', e => {
    const td = /** @type {HTMLElement} */ (e.target).closest('td[data-ek]');
    if (!td || td.classList.contains('te-on') || /** @type {HTMLElement} */ (e.target).closest('a, button, input, select, .fsrc, [role="button"]')) return;
    e.preventDefault(); clearTimeout(clickTimer); startEdit(td);
  });
  table.addEventListener('keydown', e => {
    const t = /** @type {HTMLElement} */ (e.target), td = /** @type {HTMLElement|null} */ (t.closest('td[data-ek]'));
    /* From a row's name (a stop of the Tab key), the arrow to the right goes into its cells. */
    if (!td && e.key === 'ArrowRight' && t.matches('a.rowopen')){ const first = /** @type {HTMLElement|null} */ (t.closest('tr').querySelector('td[data-ek]')); if (first){ e.preventDefault(); first.focus(); } return; }
    if (!td) return;
    if (td.classList.contains('te-on')){
      /* In the editor: Enter saves (also from a list), Esc puts it back, Tab goes on. A date's or a combo's own popup
         keeps its keys while it is open. */
      const list = td.querySelector('.combo-list:not([hidden])');
      if (t.closest('[popover]:popover-open, .combo-list') || (list && (e.key === 'Escape' || (e.key === 'Enter' && list.querySelector('li.active'))))) return;
      if (e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); const o = editing && editing.o, k = editing && editing.k; close(o && o.id, k); }
      else if (e.key === 'Enter'){ e.preventDefault(); e.stopPropagation(); commit(); }
      else if (e.key === 'Tab'){ e.preventDefault(); commit(e.shiftKey ? 'prev' : 'next'); }
      return;
    }
    /* On a cell: Enter or F2 edits it; the arrows go to the cell next to it. */
    if (e.key === 'Enter' || e.key === 'F2'){ e.preventDefault(); startEdit(td); return; }
    const move = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (!move) return;
    e.preventDefault();
    const row = td.closest('tr'), cells = cellsInRow(td);
    /** @type {HTMLElement|null} */ let to = null;
    if (move[1]) to = cells[cells.indexOf(td) + move[1]] || (move[1] < 0 ? /** @type {HTMLElement|null} */ (row.querySelector('a.rowopen')) : null);
    else { let r = move[0] > 0 ? row.nextElementSibling : row.previousElementSibling; while (r && !to){ to = /** @type {HTMLElement|null} */ (r.querySelector(`td[data-ek="${td.dataset.ek}"]`)); if (!to) r = move[0] > 0 ? r.nextElementSibling : r.previousElementSibling; } }
    if (to) to.focus();
  });
  /* Leaving the cell (a click elsewhere) saves it; not while the focus is in a popup of its control (a date picker, a list). */
  table.addEventListener('focusout', e => {
    if (!editing) return;
    const td = editing.td;
    if (!td.contains(/** @type {Node} */ (e.target))) return;
    setTimeout(() => {
      if (!editing || editing.td !== td) return;
      /* The cell was drawn away meanwhile (the Table drawn again, another view): the edit is dropped, not saved half typed. */
      if (!td.isConnected){ editing = null; return; }
      const a = document.activeElement;
      if (a && (td.contains(a) || a.closest('[popover], .combo-list, .df-pop'))) return;
      commit();
    }, 120);
  });
  /* A long press on a touch screen edits the cell. */
  /** @type {number} */ let press = 0;
  table.addEventListener('pointerdown', e => {
    pressed = false;
    if (e.pointerType !== 'touch') return;
    const td = /** @type {HTMLElement} */ (e.target).closest('td[data-ek]');
    if (!td || td.classList.contains('te-on')) return;
    clearTimeout(press);
    press = window.setTimeout(() => { pressed = true; startEdit(td); }, 550);
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointermove']) table.addEventListener(ev, e => { if (ev !== 'pointermove' || Math.abs(/** @type {PointerEvent} */ (e).movementX) + Math.abs(/** @type {PointerEvent} */ (e).movementY) > 6) clearTimeout(press); });
}
/* A click on an editable cell (or in its editor) does not open the device at once: a second click may follow (a
   double-click edits). A single one opens it a moment later, as before; one in an open editor never does. */
document.addEventListener('click', e => {
  const t = /** @type {HTMLElement} */ (e.target), td = /** @type {HTMLElement|null} */ (t && t.closest && t.closest('#view table.grid td[data-ek]'));
  if (!td || !isAdmin()) return;
  /* The click that ends a long press (which opened the editor) does nothing more. */
  if (pressed){ pressed = false; return; }
  /* In the editor: its own controls (a list's entries, the date's calendar) take the click; the device is not opened
     (06-topbar.js leaves an open editor alone). */
  if (td.classList.contains('te-on')) return;
  /* What is in the cell besides its value keeps its own click: a link, a button, the source mark that opens its picker. */
  if (t.closest('a[href], a.link, button, input, select, .fsrc, [role="button"]')) return;
  e.stopImmediatePropagation();
  td.focus({ preventScroll: true });
  clearTimeout(clickTimer);
  const id = td.closest('tr').dataset.open;
  if (e.detail > 1) return;
  clickTimer = window.setTimeout(() => { if (!editing) openObj(id); }, 450);
}, true);
