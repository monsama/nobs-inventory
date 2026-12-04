/* Contacts: the company's own IT people and the people at its IT partners who look after the devices. The Contacts tab
   lists them, the company's own first, then each partner company; a device names one internal and one external
   responsible, on its page or for many devices at once in the table. */
import { REVIEW, TYPES, $$, deleteButton, toastUndo, editButton, CONTACTS, COMPANY, COSTS, $, contactOf, hist, now, objs, st, toast , byId, menuHtml, noMatchHtml } from './01-core.js';
import { CONTACT_KINDS, CONTACT_MAX, contactLabel, contactProblem } from './contacts.js';
import { COMBO_SOURCES, comboHtml } from './17-fields.js';
import { closeModal, confirmModal, modal } from './19-modal.js';
import { USERS, isAdmin, who } from './04-settings.js';
import { queueServerSave, render, view } from './07-render.js';
import { resetFilters } from './02-views.js';
import { applyImport, contactsCsv, decodeText, IMPORT_FIELDS, planImport, readContactFile } from './contacts-import.js';
import { html, rawHtml } from './html.js';
import { bindUsedBy } from './used-by.js';
import { bindListViews, listViewsMenuHtml } from './views-saved.js';
import { bindViewSearch, markHtml, matchWords, qWords, viewSearchHtml } from './view-search.js';
import { EXPORT_ICON } from './print-view.js';

const newId = () => 'k' + Math.random().toString(36).slice(2, 10);
export const RESP_KEYS = { internal: 'respIn', external: 'respEx' };
/* The devices a contact is responsible for, retired ones left out. */
export const devicesOf = c => objs.filter(o => o.status !== 'retired' && (o.respIn === c.id || o.respEx === c.id));
const initials = name => String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
/* How to reach someone: each way a link that opens the mail program or dials, so it works on a phone too. */
const reach = c => [
  c.email && html`<a class="cn-way" href="mailto:${c.email}" title="Write to ${c.email}">${c.email}</a>`,
  c.phone && html`<a class="cn-way mono" href="tel:${c.phone.replace(/[^\d+]/g, '')}" title="Call ${c.phone}">${c.phone}</a>`,
  c.mobile && html`<a class="cn-way mono" href="tel:${c.mobile.replace(/[^\d+]/g, '')}" title="Call the mobile ${c.mobile}">${c.mobile} <span class="muted">mobile</span></a>`,
].filter(Boolean);
/* The companies already named, for the company field's suggestions (and the contracts' supplier). */
export const contactCompanies = () => [...new Set(CONTACTS.list.filter(c => c.kind === 'external' && c.company).map(c => c.company))].sort((a, b) => a.localeCompare(b));
/* The company field of a contact offers the companies there are, in the app's own list (as Model and Supplier do). */
COMBO_SOURCES.company = () => contactCompanies();

/* Deleting a contact: gone at once, with Undo, from its card or its dialog. The devices it was
   responsible for lose it as their responsible, and get it back with Undo. */
function deleteContact(c){
  const devs = objs.filter(o => o.respIn === c.id || o.respEx === c.id);
  {
    const was = devs.map(o => [o, o.respIn, o.respEx]), i = CONTACTS.list.indexOf(c);
    for (const o of devs){ for (const k of ['respIn', 'respEx']) if (o[k] === c.id) delete o[k]; hist(o, now(), `Responsible ${c.name} removed (contact deleted) by ${who()}`); }
    CONTACTS.list = CONTACTS.list.filter(x => x !== c);
    if (st.resp === c.id) st.resp = null;
    queueServerSave(); render();
    toastUndo(`Contact ${c.name} deleted`, () => {
      if (!CONTACTS.list.some(x => x.id === c.id)) CONTACTS.list.splice(Math.min(i, CONTACTS.list.length), 0, c);
      /* Found again by id: a reload in between gave the page new records. */
      for (const [d, a, b] of was){ const o = byId(d.id); if (!o) continue; if (a) o.respIn = a; if (b) o.respEx = b; hist(o, now(), `Responsible ${c.name} back (delete undone) by ${who()}`); }
      queueServerSave(); render();
    }, { anyEpoch: true });
  }
}
/* One contact's card as HTML: name and role, what to ask them about, how to reach them, the note, and their devices.
   Delete only for admins. */
/* The words of the search in force, marked in the names on the cards. */
let curWords = /** @type {string[]} */ ([]);
function contactCard(c){
  const n = devicesOf(c).length, k = (COSTS.contracts || []).filter(x => (x.contacts || []).includes(c.id)).length;
  const ways = reach(c);
  return html`<div class="cn-card ${c.kind}">
    <div class="cn-head">${isAdmin() ? html`<input type="checkbox" class="cn-sel" data-cnsel="${c.id}" aria-label="${`Select ${c.name}`}" ${(st.cnSel || new Set()).has(c.id) ? 'checked' : ''}>` : ''}<span class="cn-avatar" aria-hidden="true">${initials(c.name)}</span>
      <div class="cn-who"><b>${markHtml(c.name, curWords)}</b><span class="muted">${[c.role, c.kind === 'external' ? '' : c.company].filter(Boolean).join(' · ') || CONTACT_KINDS[c.kind]}</span></div>
      <span class="rowacts">${rawHtml(editButton(String(html`data-cnedit="${c.id}"`), c.name, isAdmin()))}${isAdmin() ? rawHtml(deleteButton(String(html`data-cndel="${c.id}"`), c.name)) : ''}</span></div>
    ${c.area ? html`<div class="cn-area" title="Ask about">${c.area}</div>` : ''}
    <div class="cn-ways">${ways.length ? ways : html`<span class="muted">No e-mail or phone yet</span>`}</div>
    ${c.note ? html`<p class="cn-note">${c.note}</p>` : ''}
    <div class="cn-foot">${n || !k ? html`<button class="link" data-cndevs="${c.id}" ${n ? html`data-usedby="${c.id}"` : 'disabled'}>${n ? `Responsible for ${n} ${n === 1 ? 'device' : 'devices'}` : 'No devices yet'}</button>` : ''}${k ? html`<button class="link" data-cnctr="${c.id}" title="Open Contracts">Contact for ${k} ${k === 1 ? 'contract' : 'contracts'}</button>` : ''}</div>
  </div>`;
}

/* The Contacts tab: a toolbar (internal or external, Export CSV, and for admins From directory, Import and New), then the
   cards the search leaves, own people first, then each partner company. */
export function renderContacts(){
  const kind = st.cnKind || '', words = qWords(st.q || '');
  curWords = words;
  const all = CONTACTS.list;
  /* Every word in the contact (name, company, what to ask about, role, e-mail, phones, note), or in the devices they are
     responsible for or the contracts they are on: a search for a device finds who looks after it. Phone numbers match
     without their spaces too, and +41 31 … as 031 …. */
  const hit = c => (!kind || c.kind === kind) && matchWords([c.name, c.company, c.area, c.role, c.email, c.phone, c.mobile, c.note,
    ...[c.phone, c.mobile].flatMap(v => { const d = String(v || '').replace(/[\s/().-]/g, ''); return [d, d.replace(/^\+\d{2}/, '0')]; }), CONTACT_KINDS[c.kind],
    ...devicesOf(c).flatMap(o => [o.name, o.code]), ...(COSTS.contracts || []).filter(x => (x.contacts || []).includes(c.id)).map(x => x.name)], words);
  const shown = all.filter(hit);
  $('#toolbar').innerHTML = html`<span class="muted">${shown.length === all.length ? `${all.length} ${all.length === 1 ? 'contact' : 'contacts'}` : `${shown.length} of ${all.length}`}</span>${all.length ? viewSearchHtml('Name, company, phone or device', 'Search the contacts') : ''}${all.length ? rawHtml(listViewsMenuHtml('contacts')) : ''}<span class="tbsep"></span><select id="cnKind" aria-label="Show"><option value="">Internal and external</option><option value="internal" ${kind === 'internal' ? 'selected' : ''}>Internal only</option><option value="external" ${kind === 'external' ? 'selected' : ''}>External only</option></select>
    <div class="grow"></div>
    ${all.length ? rawHtml(menuHtml(EXPORT_ICON + 'Export', String(html`<button type="button" id="cnExport">CSV<span class="muted">, all contacts, for Excel or to import again</span></button>`), { id: 'cnExportMenu' })) : ''}
    ${isAdmin() ? html`${dirPeople().length ? html`<button id="cnDir" title="People from Active Directory or Entra, as internal contacts linked to them">From directory…</button>` : ''}<button id="cnImport" title="Contacts from a CSV file (Excel, Outlook, SharePoint) or vCards">Import…</button><button id="cnNew" class="primary">New contact</button>` : ''}`;
  const nb = $('#cnNew'); if (nb) nb.onclick = () => contactModal(null);
  const ib = $('#cnImport'); if (ib) ib.onclick = () => importModal();
  const db = $('#cnDir'); if (db) db.onclick = () => directoryModal();
  const eb = $('#cnExport'); if (eb) eb.onclick = () => {
    const box = /** @type {HTMLElement|null} */ ($('#cnExportMenu .menubox')); if (box) try { box.hidePopover(); } catch { /* not open */ }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([contactsCsv(CONTACTS.list)], { type: 'text/csv;charset=utf-8' })), download: 'contacts.csv' });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('#cnKind').onchange = e => { st.cnKind = e.target.value; renderContacts(); };
  bindViewSearch(renderContacts); bindListViews();
  if (!all.length){
    $('#view').innerHTML = `<div class="empty">No contacts yet: your own IT people and the people at your IT partners. Add them, or import a CSV or vCards.</div>`;
    return;
  }
  /* The company's own people first, then each partner company in order, those without a company last. */
  const own = shown.filter(c => c.kind === 'internal');
  const byCompany = new Map();
  for (const c of shown.filter(c => c.kind === 'external')) { const k = c.company || ''; byCompany.set(k, [...(byCompany.get(k) || []), c]); }
  const companies = [...byCompany.keys()].sort((a, b) => !a ? 1 : !b ? -1 : a.localeCompare(b));
  const byName = (a, b) => a.name.localeCompare(b.name);
  const group = (title, sub, list) => html`<section class="cn-group"><div class="hdr">${title} <span class="cnt">${list.length}</span>${sub ? html`<span class="cn-sub">${sub}</span>` : ''}</div><div class="cn-grid">${list.sort(byName).map(contactCard)}</div></section>`;
  /* Admins tick contacts to remove several, or move them to a company, at once (one Undo); ticks hold for contacts listed. */
  const sel = st.cnSel = new Set([...(st.cnSel || [])].filter(id => shown.some(c => c.id === id)));
  const selBar = isAdmin() && sel.size ? html`<div class="selbar" role="region" aria-label="Selected contacts"><b>${sel.size} selected</b><button type="button" data-cnbulk="move">Move to company…</button><button type="button" data-cnbulk="del" class="danger-text">Delete ${sel.size}…</button><button type="button" data-cnbulk="all">Select all ${shown.length}</button><button type="button" data-cnbulk="clear">Clear</button></div>` : '';
  $('#view').innerHTML = html`${selBar}<div class="cn${sel.size ? ' picking' : ''}">${own.length ? group(COMPANY.name ? `Internal · ${COMPANY.name}` : 'Internal', '', own) : ''}
    ${companies.map(k => group(k || 'External, no company', 'External', byCompany.get(k)))}
    ${shown.length ? '' : html`<div class="empty">${rawHtml(noMatchHtml())}</div>`}</div>`;
  const v = $('#view');
  v.querySelectorAll('[data-cnedit]').forEach(b => b.onclick = () => contactModal(contactOf(b.dataset.cnedit)));
  v.querySelectorAll('[data-cndel]').forEach(b => b.onclick = () => { const c = contactOf(b.dataset.cndel); if (c) deleteContact(c); });
  /* Responsible for N devices: the devices in a card (with type and room); a click shows them in the Table, as before. */
  bindUsedBy(v, b => {
    const c = contactOf(/** @type {HTMLElement} */ (b).dataset.usedby); if (!c) return null;
    const list = devicesOf(c).sort((a, x) => a.name.localeCompare(x.name));
    return { title: `${c.name}: responsible for ${list.length} ${list.length === 1 ? 'device' : 'devices'}`,
      items: list.map(o => ({ o, how: [TYPES[o.type] ? TYPES[o.type].label : o.type, (o.loc || '').replace(' / ', ' · ')].filter(Boolean).join(' · ') })),
      foot: { label: 'Show them in the Table', run: () => showDevicesOfContact(c.id) } };
  }, { clickRuns: true });
  v.querySelectorAll('[data-cnctr]').forEach(b => b.onclick = () => { st.tab = 'contracts'; view(); });
  v.querySelectorAll('[data-cnsel]').forEach(b => b.onchange = () => { const id = /** @type {HTMLElement} */ (b).dataset.cnsel; if (sel.has(id)) sel.delete(id); else sel.add(id); renderContacts(); /** @type {HTMLElement|null} */ ($(`#view [data-cnsel="${CSS.escape(id)}"]`))?.focus(); });
  v.querySelectorAll('[data-cnbulk]').forEach(b => b.onclick = () => {
    const what = /** @type {HTMLElement} */ (b).dataset.cnbulk, list = CONTACTS.list.filter(c => sel.has(c.id));
    if (what === 'clear'){ sel.clear(); renderContacts(); return; }
    if (what === 'all'){ shown.forEach(c => sel.add(c.id)); renderContacts(); return; }
    if (what === 'del') removeContacts(list);
    if (what === 'move') moveContactsModal(list);
  });
}
/* Several contacts taken out at once, as one contact is: the devices they were responsible for lose them, with a history
   line each, and one Undo brings back the contacts and those responsibles. */
function removeContacts(list){
  const ids = new Set(list.map(c => c.id)), devs = objs.filter(o => ids.has(o.respIn) || ids.has(o.respEx));
  confirmModal(`Delete ${list.length} ${list.length === 1 ? 'contact' : 'contacts'}`, html`Delete ${list.map(c => c.name).slice(0, 6).join(', ')}${list.length > 6 ? ` and ${list.length - 6} more` : ''}?${devs.length ? ` ${devs.length} ${devs.length === 1 ? 'device loses its' : 'devices lose their'} responsible.` : ''} One Undo brings them back.`, 'Delete', () => {
    const was = [...CONTACTS.list], resp = devs.map(o => [o.id, o.respIn, o.respEx]);
    for (const o of devs) for (const k of ['respIn', 'respEx']) if (ids.has(o[k])) { const c = list.find(x => x.id === o[k]); o[k] = undefined; Reflect.deleteProperty(o, k); hist(o, now(), `Responsible ${c ? c.name : ''} removed (contact deleted) by ${who()}`); }
    CONTACTS.list = CONTACTS.list.filter(c => !ids.has(c.id));
    if (ids.has(st.resp)) st.resp = null;
    (st.cnSel || new Set()).clear(); queueServerSave(); render();
    toastUndo(`${list.length} ${list.length === 1 ? 'contact' : 'contacts'} deleted`, () => {
      const cur = CONTACTS.list;
      CONTACTS.list = [...was.map(c => cur.find(x => x.id === c.id) || (ids.has(c.id) ? c : null)).filter(Boolean), ...cur.filter(x => !was.some(c => c.id === x.id))];
      for (const [id, a, b] of resp){ const o = byId(id); if (!o) continue; if (a && ids.has(a)) o.respIn = a; if (b && ids.has(b)) o.respEx = b; hist(o, now(), `Responsible back (delete undone) by ${who()}`); }
      queueServerSave(); render();
    }, { anyEpoch: true });
  });
}
/* Several contacts moved to one company (a partner company there is, or a new name): they become external contacts of
   it. One Undo puts back their kind and company. */
function moveContactsModal(list){
  const cos = contactCompanies();
  modal(html`<div class="mh">Move ${list.length} ${list.length === 1 ? 'contact' : 'contacts'} to a company</div>
    <div class="mb"><div class="form"><label for="mvCo">Company</label><input id="mvCo" maxlength="120" autocomplete="off" placeholder="${cos[0] ? `e.g. ${cos[0]}` : 'Name of the IT partner'}"></div>
      ${cos.length ? html`<div class="mv-cos">${cos.map(n => html`<button type="button" class="chip-btn" data-mvco="${n}">${n}</button>`)}</div>` : ''}
      <p class="note">They become external contacts of that company.</p></div>
    <div class="mf"><button id="mvNo">Cancel</button><button id="mvOk" class="primary">Move</button></div>`, 'sm');
  const box = /** @type {HTMLInputElement} */ ($('#mvCo'));
  $$('[data-mvco]').forEach(b => b.onclick = () => { box.value = /** @type {HTMLElement} */ (b).dataset.mvco || ''; box.focus(); });
  $('#mvNo').onclick = closeModal;
  const go = () => {
    const co = box.value.trim(); if (!co){ toast('Give the company a name.'); box.focus(); return; }
    const was = list.map(c => [c.id, c.kind, c.company]);
    /* An internal contact moved out is no longer anyone's internal responsible: those devices lose them, as when one
       contact changes kind, with a history line each; Undo gives it back. */
    const leaving = new Set(list.filter(c => c.kind === 'internal').map(c => c.id));
    const resp = [...objs, ...REVIEW].filter(o => leaving.has(o.respIn)).map(o => [o.id, o.respIn]);
    const find = id => byId(id) || REVIEW.find(x => x.id === id);
    for (const [id, cid] of resp){ const o = find(id), c = contactOf(cid); if (!o) continue; Reflect.deleteProperty(o, 'respIn'); hist(o, now(), `Responsible ${c ? c.name : ''} removed (now external, ${co}) by ${who()}`); }
    for (const c of list) Object.assign(c, { kind: 'external', company: co });
    closeModal(); (st.cnSel || new Set()).clear(); queueServerSave(); render();
    toastUndo(`${list.length} moved to ${co}`, () => {
      for (const [id, kind, company] of was){ const c = contactOf(id); if (!c) continue; c.kind = kind; if (company) c.company = company; else Reflect.deleteProperty(c, 'company'); }
      for (const [id, cid] of resp){ const o = find(id); if (o && !o.respIn && contactOf(cid)){ o.respIn = cid; hist(o, now(), `Responsible back (move undone) by ${who()}`); } }
      queueServerSave(); render(); }, { anyEpoch: true });
  };
  $('#mvOk').onclick = go;
  box.onkeydown = e => { if (e.key === 'Enter'){ e.preventDefault(); go(); } };
  box.focus();
}
/* From the directory: the people AD or Entra brought in, picked one by one or by department, become internal contacts
   linked to them (userId), with their name, title, e-mail and phones. A value the contact rules refuse (a phone in a
   form they do not take) is left out rather than stopping the import. */
const dirPeople = () => USERS.filter(u => (u.source === 'ldap' || u.source === 'entra') && u.active !== false && u.name);
export function contactFromUser(u, id){
  const p = u.profile || {};
  const c = { id, kind: 'internal', name: String(u.name).replace(/\s+/g, ' ').trim().slice(0, CONTACT_MAX.name), userId: u.id };
  const role = [p.title, u.dept].filter(Boolean).join(' · ').slice(0, CONTACT_MAX.role); if (role) c.role = role;
  for (const [k, v] of [['email', p.mail], ['phone', p.phone], ['mobile', p.mobile]]) if (v) c[k] = String(v).trim().slice(0, CONTACT_MAX[k]);
  if (p.office) c.note = `Office: ${p.office}`.slice(0, CONTACT_MAX.note);
  for (const k of ['email', 'phone', 'mobile']) if (c[k] && contactProblem(c)) delete c[k];
  return contactProblem(c) ? null : c;
}
/* The From directory dialog: pick AD or Entra people, by search or department, to add as linked internal contacts.
   People already linked are listed but cannot be picked. Saved at once, with Undo. */
function directoryModal(){
  const people = dirPeople().sort((a, b) => a.name.localeCompare(b.name));
  const linked = new Set(CONTACTS.list.map(c => c.userId).filter(Boolean));
  const depts = [...new Set(people.map(u => u.dept).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const picked = new Set();
  modal(html`<div class="mh">Contacts from the directory</div>
    <div class="mb"><p class="note">People from ${[...new Set(people.map(u => u.source === 'ldap' ? 'Active Directory' : 'Entra'))].join(' and ')}. Each becomes an internal contact linked to the person, with the name, title, e-mail and phones the directory has.</p>
      <div class="dir-bar"><input id="dirQ" type="search" placeholder="Find a person, title or department…" aria-label="Find a person"><select id="dirDept" aria-label="Department"><option value="">All departments</option>${depts.map(d => html`<option>${d}</option>`)}</select></div>
      <div class="dir-list" id="dirList" role="listbox" aria-multiselectable="true"></div></div>
    <div class="mf"><label class="pchk dir-all"><input type="checkbox" id="dirAll"> All shown</label><div class="grow"></div><button id="dirCancel">Cancel</button><button id="dirOk" class="primary" disabled>Add contacts</button></div>`);
  const shown = () => { const q = $('#dirQ').value.trim().toLowerCase(), d = $('#dirDept').value;
    return people.filter(u => (!d || u.dept === d) && (!q || [u.name, u.login, u.dept, u.profile && u.profile.title, u.profile && u.profile.mail].some(v => String(v || '').toLowerCase().includes(q)))); };
  const line = u => { const p = u.profile || {}, on = linked.has(u.id);
    return html`<label class="dir-row${on ? ' done' : ''}"><input type="checkbox" data-dir="${u.id}" ${on ? 'disabled' : picked.has(u.id) ? 'checked' : ''}>
      <span class="dir-who"><b>${u.name}</b><span class="muted">${[p.title, u.dept].filter(Boolean).join(' · ') || (u.source === 'ldap' ? 'Active Directory' : 'Entra')}</span></span>
      <span class="dir-how muted">${on ? html`<span class="chip ok">Already a contact</span>` : [p.mail, p.phone || p.mobile].filter(Boolean).join(' · ')}</span></label>`; };
  const draw = () => {
    const list = shown(), free = list.filter(u => !linked.has(u.id));
    $('#dirList').innerHTML = list.length ? html`${list.map(line)}` : '<p class="note">Nobody matches.</p>';
    $('#dirList').querySelectorAll('[data-dir]').forEach(c => c.onchange = () => { c.checked ? picked.add(c.dataset.dir) : picked.delete(c.dataset.dir); count(); });
    $('#dirAll').checked = free.length > 0 && free.every(u => picked.has(u.id)); $('#dirAll').disabled = !free.length;
    count();
  };
  const count = () => { const n = picked.size; $('#dirOk').disabled = !n; $('#dirOk').textContent = n ? `Add ${n} ${n === 1 ? 'contact' : 'contacts'}` : 'Add contacts'; };
  $('#dirQ').oninput = draw; $('#dirDept').onchange = draw;
  $('#dirAll').onchange = () => { const free = shown().filter(u => !linked.has(u.id)); free.forEach(u => $('#dirAll').checked ? picked.add(u.id) : picked.delete(u.id)); draw(); };
  $('#dirCancel').onclick = closeModal;
  $('#dirOk').onclick = () => {
    const before = CONTACTS.list;
    const add = [...picked].map(id => USERS.find(u => u.id === id)).filter(Boolean).map(u => contactFromUser(u, newId())).filter(Boolean);
    if (CONTACTS.list.length + add.length > 2000){ toast('At most 2000 contacts.'); return; }
    CONTACTS.list = [...CONTACTS.list, ...add];
    queueServerSave(); closeModal(); render();
    toastUndo(`${add.length} ${add.length === 1 ? 'contact' : 'contacts'} added from the directory`, () => { CONTACTS.list = before; queueServerSave(); render(); });
  };
  draw(); $('#dirQ').focus();
}
/* The devices of a contact, in the table: the filter shows in the sidebar, with a way out. */
export function showDevicesOfContact(id){ resetFilters(); st.resp = id; st.live = true; st.tab = 'table'; render(); }

/* Making or changing a contact. assignTo: a device that gets the new contact as its responsible of that kind. */
export function contactModal(c, { kind = 'internal', assignTo = null } = {}){
  const isNew = !c, edit = isAdmin();
  const cur = c || { id: newId(), kind, name: '' };
  const users = USERS.filter(u => u.active !== false).sort((a, b) => a.name.localeCompare(b.name));
  const ro = edit ? '' : 'disabled';
  /* extra: attributes written here, never from data. */
  const field = (k, label, extra = '') => html`<label for="cn_${k}">${label}</label><input id="cn_${k}" maxlength="${CONTACT_MAX[k]}" value="${cur[k] || ''}" ${rawHtml(extra)} ${ro}>`;
  modal(html`<div class="mh">${isNew ? 'New contact' : cur.name}</div>
    <div class="mb"><div class="form" style="padding:0">
      <label>Kind</label><div class="ctlrow cn-kinds" role="radiogroup" aria-label="Kind">${Object.entries(CONTACT_KINDS).map(([k, l]) => html`<label class="pchk"><input type="radio" name="cnKindPick" value="${k}" ${cur.kind === k ? 'checked' : ''} ${ro}> ${l}${k === 'internal' ? html` <span class="muted">(your own staff)</span>` : html` <span class="muted">(an IT partner)</span>`}</label>`)}</div>
      <label for="cn_user" class="cn-in">Is the user</label><div class="cn-in"><select id="cn_user" ${ro}><option value="">Not linked to a user</option>${users.map(u => html`<option value="${u.id}" ${cur.userId === u.id ? 'selected' : ''}>${u.name}${u.dept ? ' · ' + u.dept : ''}</option>`)}</select></div>
      ${field('name', 'Name', 'placeholder="First and last name, or a team (Service desk)"')}
      <label for="cn_company">Company</label>${rawHtml(comboHtml(String(html`<input id="cn_company" data-combo="company" maxlength="${CONTACT_MAX.company}" value="${cur.company || ''}" placeholder="Type or pick a company" ${ro}>`), 'cn_company'))}
      ${field('area', 'Area', 'placeholder="What to ask them about, e.g. Sage200 interface, Firewall"')}
      ${field('role', 'Role', 'placeholder="e.g. Network, Field service, Account manager"')}
      ${field('email', 'E-mail', 'type="email" autocomplete="off"')}
      ${field('phone', 'Phone', 'inputmode="tel" autocomplete="off"')}
      ${field('mobile', 'Mobile', 'inputmode="tel" autocomplete="off"')}
      <label for="cn_note">Note</label><textarea id="cn_note" rows="2" maxlength="${CONTACT_MAX.note}" placeholder="Support hours, contract number, how to open a ticket…" ${ro}>${cur.note || ''}</textarea>
    </div>${isNew ? '' : html`<p class="note">Responsible for ${devicesOf(cur).length} ${devicesOf(cur).length === 1 ? 'device' : 'devices'}.</p>`}<p class="note" id="cnErr" role="status"></p></div>
    <div class="mf">${isNew || !edit ? '' : html`<button id="cnDel" class="danger-text">Delete</button>`}<div class="grow"></div><button id="cnCancel">${edit ? 'Cancel' : 'Close'}</button>${edit ? html`<button id="cnOk" class="primary">Save</button>` : ''}</div>`, 'sm');
  /* Only an internal contact can be one of the users; picking one fills in the name the first time. */
  const kindNow = () => ($('[name=cnKindPick]:checked') || {}).value || 'internal';
  const fit = () => $$('.cn-in').forEach(el => { el.hidden = kindNow() !== 'internal'; });
  fit(); $$('[name=cnKindPick]').forEach(r => r.onchange = fit);
  $('#cn_user').onchange = e => { const u = USERS.find(x => x.id === e.target.value); if (u && !$('#cn_name').value.trim()) $('#cn_name').value = u.name; };
  $('#cnCancel').onclick = closeModal;
  if (!edit) return;
  if (!isNew) $('#cnDel').onclick = () => { closeModal(); deleteContact(cur); };
  $('#cnOk').onclick = () => {
    const k = kindNow(), val = id => $('#cn_' + id).value.trim();
    const next = { id: cur.id, kind: k, name: val('name').replace(/\s+/g, ' ') };
    for (const f of ['company', 'area', 'role', 'email', 'phone', 'mobile']) if (val(f)) next[f] = val(f);
    const note = $('#cn_note').value.trim(); if (note) next.note = note;
    if (k === 'internal' && $('#cn_user').value) next.userId = $('#cn_user').value;
    const p = contactProblem(next);
    if (p){ $('#cnErr').textContent = p; return; }
    /* A contact that changes kind leaves the devices where it was responsible as the other kind. */
    if (!isNew && cur.kind !== k) for (const o of objs) if (o[RESP_KEYS[cur.kind]] === cur.id){ delete o[RESP_KEYS[cur.kind]]; hist(o, now(), `Responsible ${cur.name} removed (now ${CONTACT_KINDS[k].toLowerCase()}) by ${who()}`); }
    CONTACTS.list = isNew ? [...CONTACTS.list, next] : CONTACTS.list.map(x => x.id === cur.id ? next : x);
    if (assignTo) setResponsible(assignTo, k, next.id);
    queueServerSave(); closeModal(); toast(isNew ? 'Contact added' : 'Contact saved'); render();
  };
  $('#cn_name').focus();
}

/* Sets (or clears, with '') a device's responsible of a kind, with a line in its history. */
export function setResponsible(o, kind, id){
  const k = RESP_KEYS[kind], was = contactOf(o[k]), next = contactOf(id);
  if ((o[k] || '') === (id || '')) return false;
  if (next) o[k] = next.id; else delete o[k];
  hist(o, now(), next ? `${CONTACT_KINDS[kind]} responsible set to ${next.name}${was ? ` (was ${was.name})` : ''} by ${who()}` : `${CONTACT_KINDS[kind]} responsible ${was ? was.name + ' ' : ''}removed by ${who()}`);
  return true;
}

/* On a device page: who is responsible for it, internally and externally, with how to reach them. */
export function deviceRespPanel(o){
  const edit = isAdmin();
  const row = kind => {
    const c = contactOf(o[RESP_KEYS[kind]]), list = CONTACTS.list.filter(x => x.kind === kind).sort((a, b) => contactLabel(a).localeCompare(contactLabel(b)));
    return html`<div class="resp-row"><span class="k">${CONTACT_KINDS[kind]}</span>
      <div class="resp-pick">${edit ? html`<select data-resp="${kind}" aria-label="${CONTACT_KINDS[kind]} responsible for ${o.name}"><option value="">No one</option>${list.map(x => html`<option value="${x.id}" ${c && c.id === x.id ? 'selected' : ''}>${contactLabel(x)}</option>`)}<option value="+">New ${kind} contact…</option></select>`
        : html`<b>${c ? contactLabel(c) : html`<span class="muted">nobody</span>`}</b>`}
      ${c ? html`<div class="cn-ways">${c.role ? html`<span class="muted">${c.role}</span>` : ''}${reach(c)}</div>` : ''}</div></div>`;
  };
  return String(html`<div class="panelbox"><div class="hdr">Responsible <span class="cnt">${['respIn', 'respEx'].filter(k => contactOf(o[k])).length || 'none'}</span></div>
    <div class="resp">${row('internal')}${row('external')}</div></div>`);
}
export function bindDeviceResp(o){
  $('#view').querySelectorAll('[data-resp]').forEach(sel => sel.onchange = () => {
    const kind = sel.dataset.resp;
    if (sel.value === '+'){ sel.value = o[RESP_KEYS[kind]] || ''; contactModal(null, { kind, assignTo: o }); return; }
    if (setResponsible(o, kind, sel.value)){ queueServerSave(); toast(sel.value ? 'Responsible set' : 'Responsible removed'); render(); }
  });
}
/* The table's column: the two names, internal first. */
export const respText = o => [contactOf(o.respIn), contactOf(o.respEx)].filter(Boolean).map(c => c.name).join(' · ');

/* Contacts from a file, shown before anything changes. The columns are matched to the fields by their headings
   (German, English, Outlook, SharePoint) and can be changed; each row says whether it adds a contact, updates one,
   changes nothing, repeats an earlier row or cannot be read, and why. Rows can be left out. A backup is taken first. */
const IMPORT_MAX_BYTES = 2 * 1024 * 1024;
const ACTION = { new: ['ok', 'New'], update: ['info', 'Update'], same: ['kept', 'Unchanged'], duplicate: ['warn', 'Twice in file'], error: ['bad', 'Not imported'] };
/* The Import contacts dialog described above. Import takes a backup on the server first, then saves the rows picked. */
export function importModal(){
  let file = null, kind = 'external', plan = [], skip = new Set();
  modal(html`<div class="mh">Import contacts</div>
    <div class="mb imp">
      <div class="imp-pick">
        <label class="imp-drop" id="impDrop"><input type="file" id="impFile" accept=".csv,.txt,.vcf,text/csv,text/vcard"><span><b>Choose a file</b><span class="imp-or"> or drop it here</span></span>
          <span class="muted">CSV from Excel, Outlook or a SharePoint list (semicolon, comma or tab; UTF-8 or Windows), or vCards (.vcf)</span></label>
        <div class="imp-kind"><label for="impKind">Rows that do not say internal or external are</label>
          <select id="impKind"><option value="external">External (IT partner)</option><option value="internal">Internal (own staff)</option></select></div>
      </div>
      <div id="impBody"></div>
    </div>
    <div class="mf"><span class="muted" id="impSum">A backup is taken before the import.</span><div class="grow"></div><button id="impCancel">Cancel</button><button id="impOk" class="primary" disabled>Import</button></div>`, 'wide');
  $('#impCancel').onclick = closeModal;
  const draw = () => {
    if (!file) { $('#impBody').innerHTML = ''; return; }
    plan = planImport(CONTACTS.list, file.rows, file.mapping, kind);
    const n = a => plan.filter(p => p.action === a).length;
    const picked = plan.filter((p, i) => (p.action === 'new' || p.action === 'update') && !skip.has(i));
    const sample = i => (file.rows.find(r => String(r[i] || '').trim()) || [])[i] || '';
    const opts = sel => html`<option value="">Not imported</option>${Object.entries(IMPORT_FIELDS).map(([k, f]) => html`<option value="${k}" ${sel === k ? 'selected' : ''}>${f.label}</option>`)}`;
    const cell = v => html`<td title="${v || ''}">${v || ''}</td>`;
    $('#impBody').innerHTML = html`
      <section class="imp-sec"><div class="imp-h">Columns <span class="muted">${file.name} · ${file.rows.length} ${file.rows.length === 1 ? 'row' : 'rows'}</span></div>
        <div class="imp-map">${file.headers.map((h, i) => html`<label class="imp-col"><span class="imp-head" title="${h}">${h || `Column ${i + 1}`}</span>
          <select data-impcol="${i}" aria-label="Field for the column ${h}">${opts(file.mapping[i])}</select><span class="muted imp-sample" title="${sample(i)}">${sample(i) || '-'}</span></label>`)}</div></section>
      <section class="imp-sec"><div class="imp-h">What happens</div>
        <div class="chip-row imp-counts">${Object.entries(ACTION).map(([a, [cls, label]]) => html`<span class="chip ${cls}">${n(a)} ${label.toLowerCase()}</span>`)}</div>
        <div class="imp-table"><table class="grid mini"><thead><tr><th aria-label="Import"></th><th>Line</th><th>What</th><th>Name</th><th>Company</th><th>Area</th><th>Role</th><th>E-mail</th><th>Phone</th><th>Details</th></tr></thead><tbody>
        ${plan.map((p, i) => { const [cls, label] = ACTION[p.action], can = p.action === 'new' || p.action === 'update', c = p.contact;
          return html`<tr class="imp-${p.action}"><td>${can ? html`<input type="checkbox" data-improw="${i}" ${skip.has(i) ? '' : 'checked'} aria-label="Import line ${p.line}">` : ''}</td><td class="mono">${p.line}</td>
            <td><span class="chip ${cls}">${label}</span></td>${cell(c.name)}${cell(c.company)}${cell(c.area)}${cell(c.role)}${cell(c.email)}${cell(c.phone || c.mobile)}
            <td class="${p.problem ? 'imp-why' : 'muted'}" title="${p.problem || ''}">${p.problem || (p.changes ? 'Changes ' + p.changes.map(f => (IMPORT_FIELDS[f] || { label: f }).label.toLowerCase()).join(', ') : '')}</td></tr>`; })}
        </tbody></table></div></section>`;
    $('#impOk').disabled = !picked.length;
    $('#impOk').textContent = picked.length ? `Import ${picked.length} ${picked.length === 1 ? 'contact' : 'contacts'}` : 'Import';
    $('#impSum').textContent = `${n('new') - plan.filter((p, i) => p.action === 'new' && skip.has(i)).length} new, ${n('update') - plan.filter((p, i) => p.action === 'update' && skip.has(i)).length} updated. A backup is taken first.`;
    $$('[data-impcol]').forEach(s => s.onchange = () => {
      const i = +s.dataset.impcol, f = s.value;
      /* A field comes from one column: picking it for this one takes it from the other. */
      file.mapping = file.mapping.map((m, j) => j === i ? f : m === f ? '' : m);
      skip = new Set(); draw();
    });
    $$('[data-improw]').forEach(b => b.onchange = () => { const i = +b.dataset.improw; if (b.checked) skip.delete(i); else skip.add(i); draw(); });
  };
  const load = async f => {
    if (!f) return;
    if (f.size > IMPORT_MAX_BYTES) { toast('The file is larger than 2 MB. Is it the right one?'); return; }
    const read = readContactFile(decodeText(await f.arrayBuffer()), f.name);
    if (!read.rows.length) { toast('No contacts in this file: it needs a heading line and at least one row.'); return; }
    file = { name: f.name, ...read }; skip = new Set();
    $('#impDrop b').textContent = f.name; $('#impDrop .imp-or').textContent = ' · choose another file or drop it here';
    draw();
  };
  $('#impFile').onchange = e => load(e.target.files[0]);
  const drop = $('#impDrop');
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); load(e.dataTransfer.files[0]); };
  $('#impKind').onchange = e => { kind = e.target.value; draw(); };
  $('#impOk').onclick = async () => {
    const pick = it => (it.action === 'new' || it.action === 'update') && !skip.has(plan.indexOf(it));
    const { list, added, updated } = applyImport(CONTACTS.list, plan, newId, pick);
    if (list.length > 2000) { toast(`At most 2000 contacts: this import would make ${list.length}.`); return; }
    $('#impOk').disabled = true; $('#impOk').textContent = 'Importing…';
    try { await fetch('api/backups', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: 'before a contact import' }) }); }
    catch { /* no backup is no reason to stop: the import can be undone by hand, and the change is shown before */ }
    CONTACTS.list = list;
    queueServerSave(); closeModal();
    toast(`Imported: ${added} new, ${updated} updated`); render();
  };
}
