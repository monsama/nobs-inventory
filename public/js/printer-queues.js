/* Print queues and the printers they stand for, where the printers are: in Devices. Above the list of printers, the
   print queues the computers use (and the queues AD has) that no printer here stands for: each linked to its printer by
   hand, or added as a device. On a printer's page, its print queues: where its location comes from, the queues linked
   to it by hand (with Unlink), and a queue to link. A link is kept on the printer (o.queues, by server and queue name)
   and found by the list, the AD sync and Lansweeper's push (printers.js printerMatch), after the port's own address. */
import { $, O, hist, now, objs, rels, st, toastUndo } from './01-core.js';
import { queueServerSave, render } from './07-render.js';
import { isAdmin, who } from './04-settings.js';
import { deleteObject } from './03-object-modals.js';
import { adQueueOf, linksQueue, printerIndex, printerRows, printerUse, queueKey } from './printers.js';
import { addPrinterDevice } from './printers-panel.js';
import { html } from './html.js';

const HOW = { usb: 'USB', ip: 'Network', share: 'Shared', net: 'Network' };
const where = p => p.kind === 'ip' ? p.ip : p.kind === 'share' ? `\\\\${p.host}\\${p.share}` : p.port || '';
const nameOf = r => r.p.kind === 'share' ? r.p.share : r.p.name;
const printers = () => objs.filter(o => o.type === 'printer' && o.status !== 'retired').sort((a, b) => a.name.localeCompare(b.name));
const nComputers = n => `${n} ${n === 1 ? 'computer' : 'computers'}`;
/* The print queues the computers use, and the queues in AD, that no printer of the inventory stands for. */
export const unlinked = () => printerRows(objs, rels, st.adPrintQueues).filter(r => !r.d && r.p);
/* Whether the notice's list is open: kept while the page is open, closed at first; opened when asked for (Overview). */
let open = false;
export const openPrinterNotice = () => { open = true; };
/* The list the notice was drawn from, for its buttons. */
let shown = [];

/* A queue linked to printer d by hand; pc: the computer it was seen on (its print server when not shared). */
export function linkQueue(p, d, name, pc = null){
  const k = queueKey(p, pc), before = d.queues ? [...d.queues] : undefined;
  if (!k) return;
  d.queues = [...new Set([...(d.queues || []), k])].slice(-50);
  hist(d, now(), `Linked by hand to the print queue ${name}: its location on the print server comes with the next sync`);
  queueServerSave(); render();
  toastUndo(`${name} is linked to ${d.name}`, () => { if (before) d.queues = before; else delete d.queues; queueServerSave(); render(); });
}
/* The link k on printer d undone. */
export function unlinkQueue(k, d, name){
  if (!Array.isArray(d.queues) || !d.queues.includes(k)) return;
  const before = [...d.queues];
  d.queues = d.queues.filter(x => x !== k); if (!d.queues.length) delete d.queues;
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
/* Choose the printer, then Link: a closed choice changes with the arrow keys, and must not link on its own. */
const linkPick = (i, label, list) => html`<span class="prn-pick"><select class="prn-link" data-qpick="${i}" aria-label="${label}"><option value="">Same printer as …</option>${list.map(d => html`<option value="${d.id}">${d.name}${d.ip ? ` · ${d.ip}` : ''}</option>`)}</select><button type="button" data-qlink="${i}" disabled>Link</button></span>`;

/* Above the list of printers: the queues no printer here stands for, folded, or '' when there are none. */
export function printerNoticeHtml(){
  /* Open or folded as it is now (read here: its toggle event may not have come yet when the list is drawn again). */
  const cur = /** @type {HTMLDetailsElement} */ (document.getElementById('prnNotice'));
  if (cur) open = cur.open;
  shown = unlinked();
  if (!shown.length) return '';
  const edit = isAdmin(), prs = printers(), n = shown.length;
  return html`<details class="panelbox prn-notice" id="prnNotice"${open ? ' open' : ''}><summary class="hdr"><span>${n} print ${n === 1 ? 'queue' : 'queues'} not linked to a printer</span><span class="cnt">${edit ? 'link each to its printer, or add it as one' : 'an admin links them'}</span></summary>
    <p class="note" style="padding:8px 12px;margin:0">Computers print to them, or AD lists them, and no printer here is found for them by address or host name. Linked to its printer, a queue's location on the print server becomes the printer's.</p>
    <div style="overflow-x:auto"><table class="grid mini prn-qtable prn-unlinked stack" style="min-width:0"><thead><tr><th>Print queue</th><th>Connection</th><th>Address or port</th><th>Location on the print server</th><th>Used by</th>${edit ? html`<th></th>` : ''}</tr></thead><tbody>
    ${shown.map((r, i) => html`<tr>
      <td data-label="Print queue"><div><span class="mono">${nameOf(r)}</span>${r.p.driver ? html`<div class="muted prn-sub">${r.p.driver}</div>` : ''}</div></td>
      <td data-label="Connection"><div><span class="chip prn-${r.p.kind}">${HOW[r.p.kind] || r.p.kind}</span>${r.via ? html`<div class="prn-sub">via ${r.via.name}</div>` : r.p.server ? html`<div class="prn-sub">on ${r.p.server}</div>` : ''}</div></td>
      <td data-label="Address or port" class="mono">${where(r.p)}</td>
      <td data-label="Location">${r.p.location || html`<span class="muted">-</span>`}</td>
      <td data-label="Used by">${r.users.length ? nComputers(r.users.length) : html`<span class="muted">No computer</span>`}</td>
      ${edit ? html`<td data-label=""><div class="prn-acts"><button type="button" class="link" data-qadd="${i}">Add as device</button>${prs.length ? linkPick(i, `The printer ${nameOf(r)} is`, prs) : ''}</div></td>` : ''}</tr>`)}
    </tbody></table></div></details>`;
}
export function bindPrinterNotice(){
  const box = /** @type {HTMLDetailsElement} */ ($('#prnNotice'));
  if (!box) return;
  const list = shown;
  box.addEventListener('toggle', () => { open = box.open; });
  box.querySelectorAll('[data-qpick]').forEach(sel => sel.addEventListener('change', () => {
    const b = /** @type {HTMLButtonElement} */ (box.querySelector(`[data-qlink="${/** @type {HTMLElement} */ (sel).dataset.qpick}"]`));
    if (b) b.disabled = !/** @type {HTMLSelectElement} */ (sel).value;
  }));
  box.querySelectorAll('[data-qlink]').forEach(b => b.addEventListener('click', () => {
    const i = /** @type {HTMLElement} */ (b).dataset.qlink, r = list[+i];
    const sel = /** @type {HTMLSelectElement} */ (box.querySelector(`[data-qpick="${i}"]`)), d = sel && objs.find(o => o.id === sel.value);
    if (r && d) linkQueue(r.p, d, nameOf(r), r.pc || (r.users[0] && r.users[0].pc) || null);
  }));
  box.querySelectorAll('[data-qadd]').forEach(b => b.addEventListener('click', () => {
    const r = list[+(/** @type {HTMLElement} */ (b).dataset.qadd)];
    if (!r) return;
    const pc = r.users.length ? r.users[0].pc : null, d = pc ? addPrinterDevice(r.p, pc) : addQueueDevice(r.p);
    queueServerSave(); render();
    toastUndo(r.p.kind === 'usb' && pc ? `${d.name} added, attached to ${pc.name}` : `${d.name} added`, () => { deleteObject(d.id); queueServerSave(); render(); });
  }));
}

/* On a printer's page: its print queues (on the print server, or shared to the computers), each matched by its address
   or linked by hand (with Unlink), where its location comes from, and a queue to link. '' on any other device. */
export function printerQueuesPanel(o){
  if (o.type !== 'printer') return '';
  const u = printerUse(objs, rels, st.adPrintQueues, printerIndex(objs, rels)).get(o.id), queues = u ? u.queues : [];
  const keys = o.queues || [], edit = isAdmin() && o.status !== 'retired' && !o.review;
  /* Links kept for a queue no computer and no AD lists now: still shown, to unlink. */
  const gone = keys.filter(k => !queues.some(q => q.key === k || linksQueue([k], q.key)));
  const free = edit ? unlinked() : [];
  shownHere = free;
  const aq = adQueueOf(o, st.adPrintQueues);
  const from = [aq && aq.location && ['AD', aq], o.lsQueue && o.lsQueue.location && ['Lansweeper', o.lsQueue]].filter(Boolean);
  if (!queues.length && !gone.length && !from.length && !free.length) return '';
  const linkOf = q => keys.find(k => k === q.key || linksQueue([k], q.key));
  const anyLink = edit && (gone.length || queues.some(linkOf));
  return String(html`<div class="panelbox" id="prnQueues"><div class="hdr">Print queues <span class="cnt">${queues.length ? `${queues.length} ${queues.length === 1 ? 'queue' : 'queues'}` : 'none found'}</span></div>
    ${queues.length || gone.length ? html`<div style="overflow-x:auto"><table class="grid mini prn-qtable" style="min-width:0"><thead><tr><th>Print queue</th><th>Found by</th>${anyLink ? html`<th></th>` : ''}</tr></thead><tbody>
      ${queues.map(q => { const k = linkOf(q); return html`<tr><td class="mono">${q.name}</td><td>${k ? 'Linked by hand' : 'Matched by address'}</td>${anyLink ? html`<td>${k ? html`<button type="button" class="link" data-qunlink="${k}" data-qname="${q.name}">Unlink</button>` : ''}</td>` : ''}</tr>`; })}
      ${gone.map(k => html`<tr><td class="mono muted">${k}</td><td class="muted">Linked by hand, not seen now</td>${anyLink ? html`<td><button type="button" class="link" data-qunlink="${k}" data-qname="${k}">Unlink</button></td>` : ''}</tr>`)}
    </tbody></table></div>` : ''}
    ${from.length ? html`<p class="note" style="padding:8px 12px">Location on the print server: ${from.map(([src, q], i) => html`${i ? ' · ' : ''}<b>${q.location}</b> <span class="muted">(${src}, ${q.name}${q.server ? ` on ${q.server}` : ''})</span>`)}</p>` : ''}
    ${free.length ? html`<div class="addrel" style="padding:8px 12px"><label class="muted" for="qLinkHere">Link a print queue</label><select id="qLinkHere"><option value="">Pick a queue …</option>${free.map((r, i) => html`<option value="${i}">${nameOf(r)}${r.p.server ? ` on ${r.p.server}` : r.pc ? ` on ${r.pc.name}` : ''}${r.p.location ? ` · ${r.p.location}` : ''}</option>`)}</select><button type="button" id="qLinkHereGo" disabled>Link</button></div>` : ''}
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
  go.addEventListener('click', () => { const r = free[+sel.value]; if (sel.value !== '' && r) linkQueue(r.p, o, nameOf(r), r.pc || (r.users[0] && r.users[0].pc) || null); });
}
