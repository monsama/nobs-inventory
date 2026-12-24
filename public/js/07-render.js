/* Drawing: the open tab, the status bar, back and forward, keyboard shortcuts. Saving, loading and signing in live in
   server-save.js, server-load.js and signin.js; their names are exported from here too, so importers need not change. */
import { renderBell } from './06-topbar.js';
import { evEl, $$, lsLive, LS_USED, SYNC, daysSince, withDrawCache, TYPE_KINDS, TYPES, tcol } from './01-core.js';
import { updateSync, bindFullTextOnHover, fullTextTooltips, $, byId, objs, st, retiredHidden } from './01-core.js';
import { html } from './html.js';
import { applyRole, isAdmin, ownOnly } from './04-settings.js';
import { renderContracts } from './09-costs.js';
import { renderContacts } from './11-contacts.js';
import { renderOverview } from './10-overview.js';
import { renderMine, renderStocktake } from './22-stocktake.js';
import { renderIps } from './views-ips.js';
import { renderQueues } from './printer-queues.js';
import { FIXED_TABS, tableIsList, placeSide, closeObjTab, enterCheck, tabAllowed, renderCards, renderFilterBar, renderMap, renderPorts, renderSide, renderTable, renderTabs, viewSwitch } from './02-views.js';
import { renderObj, renderRack, renderSoftware } from './03-object-modals.js';
import { closeModal, modal } from './19-modal.js';
import { newObjModal } from './05-new-object.js';
import { renderPlans } from './20-plans.js';
import { syncSearchBox } from './14-global-search.js';
import { SERVER, saveData } from './server-save.js';
export * from './server-save.js';
export * from './server-load.js';
export * from './signin.js';
/* ---------- render ---------- */
/* Draws the open tab, the sidebar and the status bar. A redraw after a change also checks what is unsaved and sends it
   (saveData); a redraw that only shows something else (a filter, a search, another tab) skips that check, which goes
   through every record. */
/* The tabs without the left bar: it is there only where its filters act on what is shown (the device lists, the floor
   plans, the IP addresses), so a bar that changes nothing is never shown; Racks, Ports and Printers have their own
   pickers. Shown or not, its open or folded state is one for the whole app. */
const NO_SIDE = ['mine', 'overview', 'contracts', 'contacts', 'stocktake', 'sw', 'net', 'rack', 'queues'];
let lastSbw = -1;
/* save: false only redraws, without looking for unsaved changes. The tab picks the view; any other tab is a device. */
/* A redraw asked for while one runs (a field left as the page is drawn again fires its own save and redraw) waits for it
   to end: drawing into the page while it is being replaced fails, and the second redraw would show nothing new. */
let drawing = false, drawAgain = null;
export function render(opts = {}){
  if (drawing){ drawAgain = { save: (drawAgain ? drawAgain.save : false) || opts.save !== false }; return; }
  drawing = true;
  /* Network → Printers is gone (0.9.209): a link or a saved view to it shows the printers in Devices. */
  if (st.tab === 'prn'){ st.tab = 'cards'; st.type = 'printer'; }
  try { withDrawCache(() => renderNow(opts)); }
  finally { drawing = false; }
  if (drawAgain){ const again = drawAgain; drawAgain = null; render(again); }
}
/* A plain message is about the view it was said in (toast() in 01-core.js notes which): changing view closes it. One
   with Undo, or an error, stays its time. */
const closeToastOnViewChange = () => {
  const t = document.getElementById('toast');
  if (!t || t.classList.contains('off') || t.dataset.fresh || t.dataset.tab === undefined || t.dataset.tab === String(st.tab)) return;
  if (!t.querySelector('.t-undo') && !t.classList.contains('err')) t.classList.add('off');
};
function renderNow({ save = true } = {}){
  closeToastOnViewChange();
  /* Print queues opened from a card with a search of its own: the list's search comes back when it is left. */
  if (st.qBack && st.tab !== 'queues'){ st.q = st.qBack.q || ''; delete st.qBack; }
  if (st.qOnly && st.tab !== 'queues') delete st.qOnly;
  /* A card over a count (used-by.js) belongs to the view drawn before. */
  document.dispatchEvent(new Event('ni:redraw'));
  /* Pending devices is no view of its own: it shows the waiting devices in Cards (or the Table) instead of the inventory. */
  /* A view this person does not get (My devices, or the others for someone who sees only their own devices). */
  if (!tabAllowed(st.tab)) st.tab = ownOnly() ? 'mine' : 'cards';
  /* The List, asked for on a wide screen (a link, a saved view, a button): the Table shows the devices there. */
  if (st.tab === 'cards' && tableIsList()) st.tab = 'table';
  if (st.tab === 'review'){ enterCheck(); st.tab = 'cards'; }
  /* The sidebar filters the inventory: the views that are no list of devices (Overview, Contracts, …) and Pending devices, a
     list of its own with its filters over it, are shown without it. */
  const noSide = NO_SIDE.includes(st.tab) || !!st.scope;
  document.body.classList.toggle('noside', noSide); placeSide();
  { const sb = /** @type {HTMLButtonElement | null} */ (document.getElementById('sideBtn')); if (sb){ sb.disabled = noSide; sb.title = noSide ? 'No filters in this view' : 'Filters'; if (noSide) sb.setAttribute('aria-label', 'No filters in this view'); } }
  if (noSide) document.body.classList.remove('side-open');
  updateSync(); renderSide(); renderTabs();
  if (st.tab === 'cards') renderCards();
  else if (st.tab === 'table') renderTable();
  else if (st.tab === 'map') renderMap();
  else if (st.tab === 'plans') renderPlans();
  else if (st.tab === 'net') renderPorts();
  else if (st.tab === 'ips') renderIps();
  else if (st.tab === 'queues') renderQueues();
  else if (st.tab === 'rack') renderRack();
  else if (st.tab === 'sw') renderSoftware();
  else if (st.tab === 'contracts') renderContracts();
  else if (st.tab === 'contacts') renderContacts();
  else if (st.tab === 'overview') renderOverview();
  else if (st.tab === 'stocktake') renderStocktake();
  else if (st.tab === 'mine') renderMine();
  else renderObj(byId(st.tab));
  viewSwitch(); syncSearchBox();
  renderFilterBar();
  fullTextTooltips();
  bindFullTextOnHover();
  { const ret = objs.filter(o => o.status === 'retired').length, n = objs.length - ret;
    $('#stObjs').textContent = `${n} ${n === 1 ? 'device' : 'devices'}${st.scope ? ' in the inventory' : ''}${ret ? `, plus ${ret} retired` : ''}`; }
  renderStatus();
  /* The scrollbar's width (the view keeps room for it): the bars above and below end where the view's content ends. */
  const vw = $('#view'), sbw = vw ? vw.offsetWidth - vw.clientWidth : 0;
  if (sbw !== lastSbw){ lastSbw = sbw; document.documentElement.style.setProperty('--sbw', sbw + 'px'); }
  renderBell(save);
  applyRole();
  noteNav();
  followAddress();
  if (save) saveData();
}
/* Back and forward (the browser's buttons, a mouse's side buttons, Alt+arrows) move between the views seen: the open tab
   and the sidebar filters. Each view drawn that differs from the last one is a step in the browser's history; a change of
   the search text only updates the current step, so typing does not make a step of every letter. The address stays. */
const NAV_KEYS = ['tab', 'scope', 'rvSrc', 'rvKnown', 'rvOld', 'type', 'srvKind', 'loc', 'status', 'warranty', 'seen', 'gone', 'scanOld', 'twins', 'intune', 'osFam', 'live', 'resp', 'person', 'adGroup', 'quality', 'ids', 'handField', 'where', 'ctDue', 'cnKind'];
const navOf = () => ({ nobs: 1, ...Object.fromEntries(NAV_KEYS.map(k => [k, st[k] ?? null])), q: st.q || '' });
/* What the list shows (the view, its filters and search), as text: Show all holds for that list only, so a list of
   thousands is not drawn whole again on every later change. */
export const viewSig = () => JSON.stringify({ ...navOf(), retired: !retiredHidden() });
let navRestoring = false;
function noteNav(){
  if (navRestoring || typeof history === 'undefined') return;
  const now_ = navOf(), was = history.state && history.state.nobs ? history.state : null;
  if (!was) { history.replaceState(now_, ''); return; }
  if (NAV_KEYS.some(k => (was[k] ?? null) !== now_[k])) history.pushState(now_, '');
  else if (was.q !== now_.q) history.replaceState(now_, '');
}
/* The address names what is open, so it can be copied, bookmarked or reloaded: ?o=INV-0001 for a device (its page
   opens), ?v=table for a view other than the first one; a page of Settings keeps its #settings/… after it. Only the
   current step of the history is changed. */
function followAddress(){
  if (typeof history === 'undefined' || !st.meId) return;
  const o = st.tab in FIXED_TABS ? null : byId(st.tab), home = ownOnly() ? 'mine' : 'cards';
  const want = o ? '?o=' + encodeURIComponent(o.code || o.id) : st.tab && st.tab !== home && st.tab in FIXED_TABS ? '?v=' + encodeURIComponent(st.tab) : '';
  if (location.search !== want) try { history.replaceState(history.state, '', location.pathname + want + location.hash); } catch { /* not kept */ }
}
/* After an Undo the view is drawn again from the data, so nothing shows the state that was undone. */
document.addEventListener('ni:undone', () => view());
window.addEventListener('popstate', e => {
  const to = e.state; if (!to || !to.nobs) return;
  /* An open dialog closes first, as Escape would; the view behind it stays. A dialog that must be answered stays open. */
  if ($('#mdl') && !$('#mdl.minimized')){
    history.pushState(navOf(), '');
    followAddress();   /* the browser moved the address to the step before: it names the view still shown again */
    if (!$('#mdl .locked')) closeModal();
    return;
  }
  for (const k of NAV_KEYS) st[k] = to[k] ?? (typeof st[k] === 'boolean' ? false : null);
  st.q = to.q || '';
  /* A device's page that was closed since opens again; one that is gone (deleted) gives way to the cards. */
  if (!(st.tab in FIXED_TABS)){
    if (byId(st.tab)){ if (!st.open.includes(st.tab)){ st.open.push(st.tab); st.tabIds.push(st.tab); } }
    else st.tab = 'cards';
  }
  navRestoring = true;
  try { view(); } finally { navRestoring = false; }
  const v = $('#view'); if (v) v.scrollTop = 0;
});
/* A redraw that changes nothing: another tab, filter or search. */
export const view = () => render({ save: false });
/* Lansweeper is late when nothing came for two days: the push normally runs every night. */
const SYNC_LATE_DAYS = 2;
/* The status bar: whether changes reached the server, and when Lansweeper last sent data. */
export function renderStatus(){
  const save = $('#stSave'), sync = $('#stSync'); if (!save || !sync) return;
  let S = {
    saved: ['', 'All changes saved', 'Every change is stored on the server.'],
    saving: ['', 'Saving…', 'Changes are being sent to the server.'],
    failed: ['bad', 'Not saved', 'The last change was refused. It is kept here and sent again with the next change.'],
    offline: ['bad', 'No connection', 'Your changes are kept on this device and sent when the server answers again, also after the page is closed and opened again.'],
  }[SERVER.save] || ['', '', ''];
  /* The device page open has edits not saved yet: said here too, not "All changes saved" beside "Not saved yet". */
  if (SERVER.save === 'saved' && $('#objSaved.dirty')) S = ['warn', 'Device not saved yet', 'The device page has changes that are not saved: use Save on the page.'];
  /* A change not saved is a red chip, so it is not read past like the usual "All changes saved". */
  /* All saved: nothing said (a quiet bar); saving, not saved, no connection or a device page not saved are said. */
  if (SERVER.save === 'saved' && S[0] === '') S = ['', '', ''];
  save.innerHTML = !S[1] ? '' : S[0] === 'bad' ? html`<span class="chip bad">${S[1]}</span>` : S[0] === 'warn' ? html`<span class="chip warn">${S[1]}</span>` : html`<span class="dot ${S[0]}"></span>${S[1]}`; save.title = S[2];
  /* On a phone the status bar is short: a save that failed is shown there anyway. */
  save.classList.toggle('hide-n', !S[0]);
  /* Someone who only reads saves nothing: the line would only be noise to them. */
  save.hidden = !isAdmin();
  if (!lsLive()){ sync.innerHTML = '<span class="dot off"></span>Lansweeper off'; sync.title = 'The Lansweeper sync is turned off in Settings.'; return; }
  updateSync();
  const last = SYNC.run ? {at: SYNC.run, days: daysSince(SYNC.run)} : null;
  /* Never set up and nothing sent yet: nothing to say about Lansweeper. */
  if (!last && !LS_USED()){ sync.innerHTML = ''; sync.title = ''; return; }
  if (!last){ sync.innerHTML = '<span class="dot off"></span>Lansweeper: no sync yet'; sync.title = 'No data has come from Lansweeper yet.'; return; }
  const late = last.days >= SYNC_LATE_DAYS;
  sync.innerHTML = html`<span class="dot ${late ? 'warn' : ''}"></span>Lansweeper ${last.at}`;
  sync.title = late ? `Lansweeper has not sent data for ${Math.floor(last.days)} days. Check the push on the Lansweeper server.` : 'The last time Lansweeper sent data.';
}
/* Keyboard: N new object, / search, C T M R switch views, ? the list. Not while typing or in a dialog. */
const SHORTCUTS = [['N','New device'],['Click','On a device in the list: open it (its tick, Ctrl + click beside its name or Shift + click select)'],['↑ ↓','In the list: move between devices'],['Ctrl + A','Select every device shown'],['Ctrl + K','Search everything: devices, people, contacts, contracts, rooms'],['/','The search: a list\'s own search field (Software, Contracts, Contacts), else the one at the top (on a list it filters the list too)'],['↑ ↓ Enter','In the search: pick a hit and open it'],['C','List'],['T','Table'],['V','Next view of the tab: List ↔ Table, Ports ↔ IP addresses, Contracts → Software → Contacts'],['M','Relations map'],['R','Racks'],['Enter','In a dialog: its main button (Create, Save …)'],['Esc','Close a dialog, or the open device'],['Ctrl + A','List and Table: select every device shown (Esc clears)'],['Ctrl + click','On a device\'s name, a view or a page of Settings: open it in a new browser tab (also the middle button). Beside a name in the list: select it; Shift + click a range'],['Ctrl + wheel','Zoom the floor plan or the relations map'],['?','This list']];
/* What the colours of states mean: the same everywhere (badges, dots, chips, bars). */
const COLOURS = [['', 'Green', 'There and fine: in AD, joined to Entra, compliant, Defender active, in use, synced'],
  ['warn', 'Amber', 'Needs a look: only registered in Entra, grace period, inactive, medium risk, ending soon'],
  ['bad', 'Red', 'A problem: not compliant, high risk, ended, failed'],
  ['off', 'Grey ring', 'Not there or off: not joined, not managed, not onboarded, in stock, a source turned off'],
  ['gone', 'Grey', 'Done: retired']];
const coloursTable = () => html`<table class="grid mini colours keys" style="min-width:0"><tbody>${COLOURS.map(([c, l, t]) => html`<tr><td><span class="dot ${c}"></span> <b>${l}</b></td><td>${t}</td></tr>`)}</tbody></table>
  <p class="note">Blue marks links, the selection and actions, never a state.</p>
  <div class="hdr" style="margin-top:12px">Device types</div>
  <p class="note">The colour of a type says its kind. A colour picked under Settings → Device types is shown as picked.</p>
  <table class="grid mini colours" style="min-width:0"><tbody>${TYPE_KINDS.map(([kind, , list]) => html`<tr><td><b>${kind}</b></td><td class="tk-list">${list.filter(t => TYPES[t]).map(t => html`<span class="tk"><i style="background:${tcol(t)}"></i>${TYPES[t].label}</span>`)}</td></tr>`)}</tbody></table>`;
export function coloursModal(){
  modal(html`<div class="mh">What the colours mean</div><div class="mb">${coloursTable()}</div>
    <div class="mf"><button id="clClose" class="primary">Done</button></div>`, 'sm');
  $('#clClose').onclick = closeModal;
}
function shortcutsModal(){
  modal(html`<div class="mh">Keyboard shortcuts</div><div class="mb"><table class="grid mini keys" style="min-width:0"><tbody>
    ${SHORTCUTS.map(([k, t]) => html`<tr><td class="mono"><b>${k}</b></td><td>${t}</td></tr>`)}</tbody></table>
    <div class="hdr" style="margin-top:14px">Colours</div>${coloursTable()}</div>
    <div class="mf"><button id="scClose" class="primary">Done</button></div>`, 'sm');
  $('#scClose').onclick = closeModal;
}
{ const kb = $('#keysBtn'); if (kb) kb.onclick = shortcutsModal; }
document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (evEl(e).closest('input, textarea, select') || $('#mdl')) return;
  const key = e.key.toLowerCase();
  /* Esc on an open device closes its tab, as its × does. A menu, popover or source note open over it closes first. */
  if (e.key === 'Escape'){
    if (!e.defaultPrevented && st.open.includes(st.tab) && !document.querySelector(':popover-open, #fsrcPop')){ e.preventDefault(); closeObjTab(st.tab); }
    return;
  }
  if (e.key === '?'){ e.preventDefault(); shortcutsModal(); return; }
  /* / goes to the search, which also filters the list open. */
  /* A list with a search field of its own (Software, Contracts, Contacts): / goes there; elsewhere to the one at the top. */
  if (e.key === '/'){ e.preventDefault(); const own = /** @type {HTMLInputElement|null} */ ($('#vq')); if (own){ own.focus(); own.select(); } else $('#search').focus(); return; }
  if (key === 'n' && isAdmin()){ e.preventDefault(); newObjModal(); return; }
  /* V: the next view of a tab that has a switch (Devices: Cards ↔ Table; Contracts: Contracts → Software → Contacts). */
  if (key === 'v'){ const b = [...$$('[data-vsw]')], i = b.findIndex(x => x.dataset.vsw === st.tab); if (b.length > 1 && i >= 0){ e.preventDefault(); b[(i + 1) % b.length].click(); } return; }
  const tab = {c: 'cards', t: 'table', m: 'map', r: 'rack'}[key];
  if (tab){ if (tab === 'map' && st.open.includes(st.tab)) st.mapFocus = st.tab; st.tab = tab; render(); }
});
