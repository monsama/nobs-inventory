/* Print queues: Devices → Print queues lists every queue (on a print server, or set up on a computer alone), the
   printer it stands for, where it is and its comment as the print server has them, and the computers that print to it.
   A queue no printer here is found for is linked to its printer by hand there, or added as a device. Above the list of
   printers, a line says how many are not linked and leads there. On a printer's page, its print queues: where its
   location comes from, the queues linked to it by hand (with Unlink), and a queue to link. A link is kept on the
   printer (o.queues, by server and queue name) and found by the list, the AD sync and Lansweeper's push
   (printers.js printerMatch), after the port's own address. */
import { $, O, hist, now, objs, rels, st, tico, toastUndo, noMatchHtml } from './01-core.js';
import { queueServerSave, render } from './07-render.js';
import { isAdmin, who } from './04-settings.js';
import { deleteObject } from './03-object-modals.js';
import { adQueueOf, linksQueue, printerUse, queueRows, rowKeys } from './printers.js';
import { addPrinterDevice } from './printers-panel.js';
import { bindUsedBy, howText } from './used-by.js';
import { html, rawHtml } from './html.js';

const HOW = { usb: 'USB', ip: 'Network', share: 'Shared', net: 'Network' };
const where = p => p.kind === 'ip' ? p.ip : p.kind === 'share' ? (p.port || `\\\\${p.host}\\${p.share}`) : p.port || '';
/* A row's address or port: a share's as AD names it on the server, else its own. */
const whereOf = r => r.port || where(r.p);
const printers = () => objs.filter(o => o.type === 'printer' && o.status !== 'retired').sort((a, b) => a.name.localeCompare(b.name));
const nComputers = n => `${n} ${n === 1 ? 'computer' : 'computers'}`;
/* What found the printer of a queue, as the list says it. */
const FOUND = { address: 'by its address', server: 'by its queue on the print server', host: 'by its host name', cable: 'by cable on the computer', link: 'linked by hand', share: 'by the shared name', name: 'by its name', model: 'by its driver (the model)' };
/* Every print queue, sorted by name. */
const allQueues = () => queueRows(objs, rels, st.adPrintQueues).sort((a, b) => a.name.localeCompare(b.name));
/* The print queues no printer of the inventory stands for. */
export const unlinked = () => allQueues().filter(r => !r.d);
/* Whether any print queue is known: Devices → Print queues is offered only then. */
export const queuesKnown = () => objs.some(o => Array.isArray(o.lsPrinters) && o.lsPrinters.length && o.status !== 'retired') || (Array.isArray(st.adPrintQueues) && st.adPrintQueues.length > 0);
/* Devices → Print queues, showing those not linked to a printer (from the Overview, or the line above the printers). */
export const openUnlinked = () => { st.qShow = 'open'; st.qWhere = ''; st.tab = 'queues'; render({ save: false }); };

/* A queue row linked to printer d by hand. */
export function linkQueue(r, d){
  const keys = rowKeys(r), name = r.name, before = d.queues ? [...d.queues] : undefined;
  if (!keys.length) return;
  d.queues = [...new Set([...(d.queues || []), ...keys])].slice(-50);
  hist(d, now(), `Linked by hand to the print queue ${name}: its location on the print server comes with the next sync`);
  queueServerSave(); render();
  toastUndo(`${name} is linked to ${d.name}`, () => { if (before) d.queues = before; else delete d.queues; queueServerSave(); render(); });
}
/* The link k (or the links, a list) on printer d undone. */
export function unlinkQueue(k, d, name){
  const ks = Array.isArray(k) ? k : [k];
  if (!Array.isArray(d.queues) || !ks.some(x => d.queues.includes(x))) return;
  const before = [...d.queues];
  d.queues = d.queues.filter(x => !ks.includes(x)); if (!d.queues.length) delete d.queues;
  hist(d, now(), `No longer linked to the print queue ${name}`);
  queueServerSave(); render();
  toastUndo(`${name} is no longer linked to ${d.name}`, () => { d.queues = before; queueServerSave(); render(); });
}
/* A queue no computer uses (in AD only) added as a printer: on the network at the port's address, not placed. */
function addQueueDevice(p){
  const name = (p.kind === 'share' ? p.share : p.name).trim() || p.name;
  const d = O('printer', name, { model: p.driver || '', status: 'active', ...(p.kind === 'ip' ? { ip: p.ip } : {}) });
  objs.push(d);
  hist(d, now(), `Added by ${who()} from the print queue ${name}${p.server ? ` on ${p.server}` : ''}`);
  return d;
}
/* A queue added as a printer device: by cable on its computer, at its address, else linked to it (so it is found for sure). */
function addFromQueue(r){
  const pc = r.users.length ? r.users[0].pc : r.serverPc || null;
  const d = pc && r.p.kind !== 'share' ? addPrinterDevice(r.p, pc) : addQueueDevice(r.p);
  if (r.name && d.name !== r.name) d.name = r.name;   /* the queue's name, never a share's path */
  if (r.p.kind !== 'ip' && r.p.kind !== 'usb'){ const keys = rowKeys(r); if (keys.length) d.queues = keys; }
  queueServerSave(); render();
  toastUndo(r.p.kind === 'usb' && pc ? `${d.name} added, attached to ${pc.name}` : `${d.name} added`, () => { deleteObject(d.id); queueServerSave(); render(); });
}
/* Choose the printer, then Link: a closed choice changes with the arrow keys, and must not link on its own. */
const linkPick = (i, label, list) => html`<span class="prn-pick"><select class="prn-link" data-qpick="${i}" aria-label="${label}"><option value="">Choose printer …</option>${list.map(d => html`<option value="${d.id}">${d.name}${d.ip ? ` · ${d.ip}` : ''}</option>`)}</select><button type="button" data-qlink="${i}" disabled>Link</button></span>`;

/* Above the list of printers: one line with how many queues are not linked to a printer, leading to them; '' when none. */
export function printerNoticeHtml(){
  const n = unlinked().length;
  if (!n) return '';
  return html`<div class="prn-notice" id="prnNotice" role="note"><span><b>${n} print ${n === 1 ? 'queue' : 'queues'}</b> not linked to a printer: ${isAdmin() ? 'link each to its printer, or add it as one, so its location on the print server becomes the printer\'s.' : 'an admin links them to their printers.'}</span><button type="button" class="link" id="prnNoticeGo">Show the print queues</button></div>`;
}
export function bindPrinterNotice(){
  const b = $('#prnNoticeGo'); if (b) b.onclick = openUnlinked;
}

/* The computers of a queue, for the card over its Used by. */
const usedByCard = r => ({ title: r.users.length ? `${r.name}: used by ${nComputers(r.users.length)}` : `${r.name}: no computer uses it`, items: r.users.map(u => ({ pc: u.pc, how: howText(u.p) })),
  foot: r.users.length ? { label: 'Show them in the Table', run: async () => { (await import('./02-views.js')).resetFilters(); st.ids = { label: `Computers using the print queue ${r.name}`, ids: r.users.map(u => u.pc.id) }; st.scope = null; st.tab = 'table'; render(); } } : undefined });

/* Devices → Print queues. */
export function renderQueues(){
  const edit = isAdmin(), q = (st.q || '').trim().toLowerCase();
  const all = allQueues(), prs = edit ? printers() : [];
  if (!['open', 'linked', ''].includes(st.qShow)) st.qShow = all.some(r => !r.d) ? 'open' : '';
  if (!['server', 'pc', ''].includes(st.qWhere)) st.qWhere = '';
  const nOpen = all.filter(r => !r.d).length, nLinked = all.length - nOpen;
  $('#toolbar').innerHTML = html`<span class="muted" id="qCount"></span><span class="tbsep"></span>
    <label class="muted" for="qShow">Show</label><select id="qShow"><option value="open" ${st.qShow === 'open' ? 'selected' : ''}>Not linked to a printer (${nOpen})</option><option value="linked" ${st.qShow === 'linked' ? 'selected' : ''}>Linked to a printer (${nLinked})</option><option value="" ${st.qShow === '' ? 'selected' : ''}>All queues (${all.length})</option></select>
    <label class="muted" for="qWhere">Where</label><select id="qWhere"><option value="">Anywhere</option><option value="server" ${st.qWhere === 'server' ? 'selected' : ''}>On a print server</option><option value="pc" ${st.qWhere === 'pc' ? 'selected' : ''}>Set up on a computer</option></select>
    ${st.qOnly && Array.isArray(st.qOnly.keys) ? html`<span class="tbsep"></span><span class="chip info q-only">${st.qOnly.label}<button type="button" class="icon ghost" id="qOnlyClear" aria-label="${`Show every print queue, not only ${st.qOnly.label}`}" title="Show every print queue">×</button></span>` : ''}
    <div class="grow"></div>`;
  const text = r => [r.name, r.p.driver, where(r.p), r.p.location, r.p.comment, r.server, r.d && r.d.name, ...r.users.map(u => u.pc.name)].filter(Boolean).join(' ').toLowerCase();
  let rows = all;
  /* Opened from a printer's card: just the queues it listed (by their keys, not a search, which finds more). */
  if (st.qOnly && Array.isArray(st.qOnly.keys)) { const ks = new Set(st.qOnly.keys); rows = rows.filter(r => ks.has(r.key)); }
  if (st.qWhere) rows = rows.filter(r => st.qWhere === 'server' ? !!r.server : !r.server);
  if (q) rows = rows.filter(r => text(r).includes(q));
  const before = rows.length;
  if (st.qShow) rows = rows.filter(r => st.qShow === 'open' ? !r.d : !!r.d);
  $('#qCount').textContent = `${rows.length} of ${all.length} print ${all.length === 1 ? 'queue' : 'queues'}`;
  const acts = edit && rows.some(r => !r.d || r.by === 'link');
  const empty = !all.length ? 'No print queues yet. They come from Lansweeper (the printers set up on each computer) and from AD (the printers a print server publishes).'
    : st.qShow === 'linked' && before && !q && !st.qWhere ? 'No print queue is linked to a printer yet.'
    : st.qShow === 'open' && before && !q && !st.qWhere ? 'Every print queue is linked to a printer.' : '';
  const sv = r => r.server ? html`<div class="prn-sub muted">on ${r.server}</div>` : r.users.length === 1 ? html`<div class="prn-sub muted">on ${r.users[0].pc.name}</div>` : '';
  const head = html`<thead><tr><th>Print queue</th><th>Printer</th><th>Connection</th><th>Address or port</th><th>Location</th><th>Comment</th><th>Used by</th>${acts ? html`<th></th>` : ''}</tr></thead>`;
  const body = rows.length ? rows.map((r, i) => html`<tr data-qrow="${r.key}">
      <td data-label="Print queue"><div><span class="mono">${r.name}</span>${r.p.driver ? html`<div class="muted prn-sub">${r.p.driver}</div>` : ''}</div></td>
      <td data-label="Printer">${r.d ? html`<div><span class="q-dev">${rawHtml(tico(r.d.type, 'tico sm'))}<a class="link mono" data-open="${r.d.id}" title="${`Open ${r.d.name}`}">${r.d.name}</a></span><div class="prn-sub muted">${FOUND[r.by] || ''}</div></div>` : html`<span class="muted">Not linked</span>`}</td>
      <td data-label="Connection"><div><span class="chip prn-${r.p.kind}">${HOW[r.p.kind] || r.p.kind}</span>${sv(r)}</div></td>
      <td data-label="Address or port" class="mono">${whereOf(r)}</td>
      <td data-label="Location">${r.p.location || html`<span class="muted">-</span>`}</td>
      <td data-label="Comment" class="q-comment">${r.p.comment || html`<span class="muted">-</span>`}</td>
      <td data-label="Used by">${r.users.length ? html`<button type="button" class="chip chip-go" data-usedby="${i}">${nComputers(r.users.length)}</button>` : html`<span class="muted">${r.src.has('ad') ? 'No computer (AD only)' : 'No computer'}</span>`}</td>
      ${acts ? html`<td data-label="">${!r.d ? html`<div class="prn-acts"><button type="button" class="link" data-qadd="${i}">Add as device</button>${prs.length && r.p.kind !== 'usb' ? linkPick(i, `The printer ${r.name} is`, prs) : ''}</div>` : r.by === 'link' ? html`<button type="button" class="link" data-qunlink="${i}">Unlink</button>` : ''}</td>` : ''}</tr>`)
    : html`<tr><td colspan="${acts ? 8 : 7}" class="muted" style="padding:14px">${empty || rawHtml(noMatchHtml())}</td></tr>`;
  $('#view').innerHTML = html`<div class="q-page"><p class="note q-intro">${edit ? 'All print queues from Lansweeper and AD, with the printer each one prints to. Where no printer was found, choose it and click Link, or click Add as device: the printer then takes the queue\'s location from the print server.' : 'All print queues from Lansweeper and AD, with the printer each one prints to.'}</p>
    <div class="gridwrap" style="height:auto"><table class="grid prn-qtable q-table stack" data-tb="own">${head}<tbody>${body}</tbody></table></div></div>`;

  const v = $('#view');
  bindUsedBy(v, b => { const r = rows[+(/** @type {HTMLElement} */ (b).dataset.usedby)]; return r ? usedByCard(r) : null; }, { clickRuns: true });
  v.querySelectorAll('[data-qpick]').forEach(sel => sel.addEventListener('change', () => {
    const b = /** @type {HTMLButtonElement} */ (v.querySelector(`[data-qlink="${/** @type {HTMLElement} */ (sel).dataset.qpick}"]`));
    if (b) b.disabled = !/** @type {HTMLSelectElement} */ (sel).value;
  }));
  v.querySelectorAll('[data-qlink]').forEach(b => b.addEventListener('click', () => {
    const i = /** @type {HTMLElement} */ (b).dataset.qlink, r = rows[+i];
    const sel = /** @type {HTMLSelectElement} */ (v.querySelector(`[data-qpick="${i}"]`)), d = sel && objs.find(o => o.id === sel.value);
    if (r && d) linkQueue(r, d);
  }));
  v.querySelectorAll('[data-qadd]').forEach(b => b.addEventListener('click', () => { const r = rows[+(/** @type {HTMLElement} */ (b).dataset.qadd)]; if (r) addFromQueue(r); }));
  v.querySelectorAll('[data-qunlink]').forEach(b => b.addEventListener('click', () => {
    const r = rows[+(/** @type {HTMLElement} */ (b).dataset.qunlink)]; if (!r || !r.d) return;
    const mine = rowKeys(r), ks = (r.d.queues || []).filter(x => mine.some(k => linksQueue([x], k)));
    if (ks.length) unlinkQueue(ks, r.d, r.name);
  }));
  const set = (k, val) => { st[k] = val; renderQueues(); };
  $('#qShow').onchange = e => set('qShow', /** @type {HTMLSelectElement} */ (e.target).value);
  $('#qWhere').onchange = e => set('qWhere', /** @type {HTMLSelectElement} */ (e.target).value);
  const oc = $('#qOnlyClear'); if (oc) oc.onclick = () => { delete st.qOnly; renderQueues(); const s = $('#qShow'); if (s) s.focus(); };
}

/* On a printer's page: its print queues (on the print server, or shared to the computers), each matched by its address
   or linked by hand (with Unlink), where its location comes from, and a queue to link. '' on any other device. */
export function printerQueuesPanel(o){
  if (o.type !== 'printer') return '';
  const u = printerUse(objs, rels, st.adPrintQueues).get(o.id), queues = u ? u.queues : [];
  const keys = o.queues || [], edit = isAdmin() && o.status !== 'retired' && !o.review;
  /* Links kept for a queue no computer and no AD lists now: still shown, to unlink. */
  const qkeys = q => q.keys || [q.key];
  const gone = keys.filter(k => !queues.some(q => qkeys(q).some(x => x === k || linksQueue([k], x))));
  const free = edit ? unlinked().filter(r => r.p.kind !== 'usb') : [];
  shownHere = free;
  const aq = adQueueOf(o, st.adPrintQueues);
  const from = [aq && aq.location && ['AD', aq], o.lsQueue && o.lsQueue.location && ['Lansweeper', o.lsQueue]].filter(Boolean);
  if (!queues.length && !gone.length && !from.length && !free.length) return '';
  const linkOf = q => keys.find(k => qkeys(q).some(x => x === k || linksQueue([k], x)));
  const anyLink = edit && (gone.length || queues.some(linkOf));
  const anyComment = queues.some(q => q.comment);
  return String(html`<div class="panelbox" id="prnQueues"><div class="hdr">Print queues <span class="cnt">${queues.length ? `${queues.length} ${queues.length === 1 ? 'queue' : 'queues'}` : 'none found'}</span></div>
    ${queues.length || gone.length ? html`<div style="overflow-x:auto"><table class="grid mini prn-qtable" style="min-width:0"><thead><tr><th>Print queue</th>${anyComment ? html`<th>Comment</th>` : ''}<th>Found by</th>${anyLink ? html`<th></th>` : ''}</tr></thead><tbody>
      ${queues.map(q => { const k = linkOf(q); return html`<tr><td class="mono">${q.name}</td>${anyComment ? html`<td>${q.comment || html`<span class="muted">-</span>`}</td>` : ''}<td>${k ? 'Linked by hand' : 'Matched by address'}</td>${anyLink ? html`<td>${k ? html`<button type="button" class="link" data-qunlink="${k}" data-qname="${q.name}">Unlink</button>` : ''}</td>` : ''}</tr>`; })}
      ${gone.map(k => html`<tr><td class="mono muted">${k}</td>${anyComment ? html`<td></td>` : ''}<td class="muted">Linked by hand, not seen now</td>${anyLink ? html`<td><button type="button" class="link" data-qunlink="${k}" data-qname="${k}">Unlink</button></td>` : ''}</tr>`)}
    </tbody></table></div>` : ''}
    ${from.length ? html`<p class="note" style="padding:8px 12px">Location on the print server: ${from.map(([src, q], i) => html`${i ? ' · ' : ''}<b>${q.location}</b> <span class="muted">(${src}, ${q.name}${q.server ? ` on ${q.server}` : ''})</span>`)}</p>` : ''}
    ${free.length ? html`<div class="addrel" style="padding:8px 12px"><label class="muted" for="qLinkHere">Link a print queue</label><select id="qLinkHere"><option value="">Pick a queue …</option>${free.map((r, i) => html`<option value="${i}">${r.name}${r.server ? ` on ${r.server}` : r.pc ? ` on ${r.pc.name}` : ''}${r.p.location ? ` · ${r.p.location}` : ''}</option>`)}</select><button type="button" id="qLinkHereGo" disabled>Link</button></div>` : ''}
  </div>`);
}
/* The queues the panel offered, for its Link button. */
let shownHere = [];
export function bindPrinterQueues(o){
  const box = $('#prnQueues');
  if (!box) return;
  box.querySelectorAll('[data-qunlink]').forEach(b => b.addEventListener('click', () => unlinkQueue(/** @type {HTMLElement} */ (b).dataset.qunlink, o, /** @type {HTMLElement} */ (b).dataset.qname)));
  const sel = /** @type {HTMLSelectElement} */ ($('#qLinkHere')), go = /** @type {HTMLButtonElement} */ ($('#qLinkHereGo')), free = shownHere;
  if (!sel || !go) return;
  sel.addEventListener('change', () => { go.disabled = sel.value === ''; });
  go.addEventListener('click', () => { const r = free[+sel.value]; if (sel.value !== '' && r) linkQueue(r, o); });
}
