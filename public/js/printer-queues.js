/* Print queues and the printers they stand for, where the printers are: in Devices. Above the list of printers, the
   queues and printers the computers use (and the queues AD has) that are no printer here yet: each linked to its
   printer by hand, or added as a device. On a printer's page, its print queues: where its location comes from, the
   queues linked to it by hand (with Unlink), and a queue to link. A link is kept on the printer (o.queues) and found
   first by the list, the AD sync and Lansweeper's push (printers.js printerMatch). */
import { $, hist, now, objs, rels, st, toastUndo } from './01-core.js';
import { queueServerSave, render } from './07-render.js';
import { isAdmin } from './04-settings.js';
import { deleteObject } from './03-object-modals.js';
import { adQueueOf, printerRows, printerUse, queueKey } from './printers.js';
import { addPrinterDevice } from './printers-panel.js';
import { html } from './html.js';

const HOW = { usb: 'USB', ip: 'Network', share: 'Shared', net: 'Network' };
const where = p => p.kind === 'ip' ? p.ip : p.kind === 'share' ? `\\\\${p.host}\\${p.share}` : p.port || '';
const nameOf = r => r.p.kind === 'share' ? r.p.share : r.p.name;
const printers = () => objs.filter(o => o.type === 'printer' && o.status !== 'retired').sort((a, b) => a.name.localeCompare(b.name));
/* The queues and printers the computers use, and the queues in AD, that are no printer of the inventory. */
export const unlinked = () => printerRows(objs, rels, st.adPrintQueues).filter(r => !r.d && r.p);
/* Whether the notice's list is open: kept while the page is open, closed at first. */
let open = false;

/* A queue linked to printer d by hand. */
export function linkQueue(p, d, name){
  const k = queueKey(p), before = d.queues ? [...d.queues] : undefined;
  if (!k) return;
  d.queues = [...new Set([...(d.queues || []), k])].slice(-50);
  hist(d, now(), `Linked by hand to the print queue ${name}: its location on the print server comes with the next sync`);
  queueServerSave(); render();
  toastUndo(`${name} is linked to ${d.name}`, () => { if (before) d.queues = before; else delete d.queues; queueServerSave(); render(); });
}
/* The link of queue key k on printer d undone. */
export function unlinkQueue(k, d, name){
  if (!Array.isArray(d.queues) || !d.queues.includes(k)) return;
  const before = [...d.queues];
  d.queues = d.queues.filter(x => x !== k); if (!d.queues.length) delete d.queues;
  hist(d, now(), `No longer linked to the print queue ${name}`);
  queueServerSave(); render();
  toastUndo(`${name} is no longer linked to ${d.name}`, () => { d.queues = before; queueServerSave(); render(); });
}
const linkSelect = (attr, i, label, list) => html`<select class="prn-link" ${attr}="${i}" aria-label="${label}"><option value="">Same printer as …</option>${list.map(d => html`<option value="${d.id}">${d.name}${d.ip ? ` · ${d.ip}` : ''}</option>`)}</select>`;

/* Above the list of printers: the queues and printers that are no printer here yet, folded, or '' when there are none. */
export function printerNoticeHtml(){
  /* Open or folded as it is now (read here: its toggle event may not have come yet when the list is drawn again). */
  const cur = /** @type {HTMLDetailsElement} */ (document.getElementById('prnNotice'));
  if (cur) open = cur.open;
  const list = unlinked();
  if (!list.length) return '';
  const edit = isAdmin(), prs = printers(), n = list.length;
  return html`<details class="panelbox prn-notice" id="prnNotice"${open ? ' open' : ''}><summary class="hdr"><span>${n} ${n === 1 ? 'print queue or printer is' : 'print queues or printers are'} not linked to a printer here</span><span class="cnt">${edit ? 'link each to its printer, or add it' : 'an admin links them'}</span></summary>
    <div style="overflow-x:auto"><table class="grid mini prn-qtable prn-unlinked" style="min-width:0"><thead><tr><th>Queue or printer</th><th>Connection</th><th>Address or port</th><th>Location on the print server</th><th>Used by</th>${edit ? html`<th></th>` : ''}</tr></thead><tbody>
    ${list.map((r, i) => html`<tr>
      <td><span class="mono">${nameOf(r)}</span>${r.p.driver ? html`<div class="muted prn-sub">${r.p.driver}</div>` : ''}</td>
      <td><span class="chip prn-${r.p.kind}">${HOW[r.p.kind] || r.p.kind}</span>${r.via ? html`<div class="prn-sub">via ${r.via.name}</div>` : ''}</td>
      <td class="mono">${where(r.p)}</td>
      <td>${r.p.location || html`<span class="muted">-</span>`}</td>
      <td>${r.users.length ? `${r.users.length} ${r.users.length === 1 ? 'computer' : 'computers'}` : html`<span class="muted">None</span>`}</td>
      ${edit ? html`<td><div class="prn-acts">${r.users.length ? html`<button type="button" class="link" data-qadd="${i}">Add as device</button>` : ''}${prs.length ? linkSelect('data-qlink', i, `The printer ${nameOf(r)} is`, prs) : ''}</div></td>` : ''}</tr>`)}
    </tbody></table></div></details>`;
}
export function bindPrinterNotice(){
  const box = /** @type {HTMLDetailsElement} */ ($('#prnNotice'));
  if (!box) return;
  box.addEventListener('toggle', () => { open = box.open; });
  const list = unlinked();
  box.querySelectorAll('[data-qlink]').forEach(sel => sel.addEventListener('change', () => {
    const r = list[+(/** @type {HTMLElement} */ (sel).dataset.qlink)], d = objs.find(o => o.id === /** @type {HTMLSelectElement} */ (sel).value);
    if (r && d) linkQueue(r.p, d, nameOf(r));
  }));
  box.querySelectorAll('[data-qadd]').forEach(b => b.addEventListener('click', () => {
    const r = list[+(/** @type {HTMLElement} */ (b).dataset.qadd)];
    if (!r || !r.users.length) return;
    const pc = r.users[0].pc, d = addPrinterDevice(r.p, pc);
    queueServerSave(); render();
    toastUndo(r.p.kind === 'usb' ? `${d.name} added, attached to ${pc.name}` : `${d.name} added`, () => { deleteObject(d.id); queueServerSave(); render(); });
  }));
}

/* On a printer's page: its print queues (on the print server, or shared to the computers), each linked by its port or
   by hand (with Unlink), where its location comes from, and a queue to link. '' on any other device. */
export function printerQueuesPanel(o){
  if (o.type !== 'printer') return '';
  const u = printerUse(objs, rels, st.adPrintQueues).get(o.id), names = u ? u.queues : [];
  const linked = new Set(o.queues || []), edit = isAdmin() && o.status !== 'retired' && !o.review;
  /* Links kept for a queue no computer and no AD lists now: still shown, to unlink. */
  const gone = [...linked].filter(k => !names.some(n => queueKey({ name: n }) === k));
  const free = edit ? unlinked() : [];
  const aq = adQueueOf(o, st.adPrintQueues);
  const from = [aq && aq.location && ['AD', aq], o.lsQueue && o.lsQueue.location && ['Lansweeper', o.lsQueue]].filter(Boolean);
  if (!names.length && !gone.length && !from.length && !free.length) return '';
  return String(html`<div class="panelbox" id="prnQueues"><div class="hdr">Print queues <span class="cnt">${names.length ? `${names.length} ${names.length === 1 ? 'queue' : 'queues'}` : 'none found'}</span></div>
    ${names.length || gone.length ? html`<div style="overflow-x:auto"><table class="grid mini prn-qtable" style="min-width:0"><thead><tr><th>Queue</th><th>Found by</th>${edit ? html`<th></th>` : ''}</tr></thead><tbody>
      ${names.map(n => { const k = queueKey({ name: n }), byHand = linked.has(k); return html`<tr><td class="mono">${n}</td><td>${byHand ? 'Linked by hand' : 'Its port (address or host name)'}</td>${edit ? html`<td>${byHand ? html`<button type="button" class="link" data-qunlink="${k}" data-qname="${n}">Unlink</button>` : ''}</td>` : ''}</tr>`; })}
      ${gone.map(k => html`<tr><td class="mono muted">${k}</td><td class="muted">Linked by hand, not seen now</td>${edit ? html`<td><button type="button" class="link" data-qunlink="${k}" data-qname="${k}">Unlink</button></td>` : ''}</tr>`)}
    </tbody></table></div>` : ''}
    ${from.length ? html`<p class="note" style="padding:8px 12px">Location on the print server: ${from.map(([src, q], i) => html`${i ? ' · ' : ''}<b>${q.location}</b> <span class="muted">(${src}, ${q.name}${q.server ? ` on ${q.server}` : ''})</span>`)}</p>` : ''}
    ${free.length ? html`<div class="addrel" style="padding:8px 12px"><label class="muted" for="qLinkHere">A queue that is this printer</label><select id="qLinkHere"><option value="">Pick a queue …</option>${free.map((r, i) => html`<option value="${i}">${nameOf(r)}${r.p.location ? ` · ${r.p.location}` : ''}</option>`)}</select></div>` : ''}
  </div>`);
}
export function bindPrinterQueues(o){
  const box = $('#prnQueues');
  if (!box) return;
  box.querySelectorAll('[data-qunlink]').forEach(b => b.addEventListener('click', () => unlinkQueue(/** @type {HTMLElement} */ (b).dataset.qunlink, o, /** @type {HTMLElement} */ (b).dataset.qname)));
  const sel = /** @type {HTMLSelectElement} */ ($('#qLinkHere'));
  if (sel) { const free = unlinked(); sel.addEventListener('change', () => { const r = free[+sel.value]; if (sel.value !== '' && r) linkQueue(r.p, o, nameOf(r)); }); }
}
