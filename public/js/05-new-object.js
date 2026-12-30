import { feedLinked, markHand, pickHand, listTypes, pfxOf, portRangeError, portValue, lagOfPort, hasPorts, releaseRetiredPort, PERSONAL, PORTED, STATUS, $, LOCS, O, TYPES, byId, hist, now, objs, rackUnits, rels, rid, st, toast, toastUndo, snapshot, restoreSnapshot, VLANS, vlanLabel } from './01-core.js';
import { comboHtml } from './17-fields.js';
import { askBeforeClosing, changedSince, closeModal, modal } from './19-modal.js';
import { isPlaceholderSerial } from './serials.js';
import { RACKABLE, TYPE_U, USERS, bindUser, rackCheck, rackOf, who } from './04-settings.js';
import { SW, flushSave, render } from './07-render.js';
import { openObj } from './02-views.js';
import { HOST_KINDS, NET_GEAR, kindProblem, linkKind, relationProblem } from './relations.js';
import { html, rawHtml } from './html.js';
import { anyOutlets } from './24-patch.js';
import { intoStock } from './27-handout.js';
import { findOutlet, outletLabel } from './cabling.js';
import { locOptions } from './loc-pick.js';
/* The New device and Link device dialogs: type, name, place, what it plugs into (a switch port, a panel port or a
   wall outlet), its person, and the checks before it is saved. */
/* ---------- new object ---------- */
/* Objects that can be plugged in: everything except racks and virtual machines. */
/* A retired device is kept for the record, so it is not offered as something to connect to. */
export const linkCandidates = () => objs.filter(o => o.type !== 'rack' && o.status !== 'retired' && !(o.type === 'server' && o.kind === 'vm'));
/* The device an object is plugged into (its first connection), if any. */
export const plugOf = o => { const r = rels.find(x => x.from === o.id && ['connected','attached'].includes(x.kind)); return r ? byId(r.to) : null; };
/* Examples for the name and model of each type, so the form says what is expected. */
const EXAMPLES = {
  pc: ['PC-0151', 'Mini desktop, 16 GB'], notebook: ['NB-0151', '14" notebook, Gen 5'], server: ['SRV-01', '2U rack server'],
  vm: ['VM-APP01', 'Windows Server 2022'], switch: ['SW-2OG-01', '48-port PoE switch'], router: ['RT-01', 'Branch router'],
  firewall: ['FW-01', 'Next-generation firewall'], accesspoint: ['AP-2OG-01', 'Wi-Fi 6 access point'], printer: ['PRN-2OG-01', 'A4 laser printer'],
  monitor: ['MON-0412', '24" monitor'], sip: ['Phone 2OG-12', 'Desk phone with display'], pbx: ['PBX-01', 'IP phone system'],
  rack: ['RACK-01', '42U server rack'], patch: ['PP-2OG-01', 'Cat6A, 24 ports'], plc: ['Line 3 PLC', 'Modular PLC'], timeclock: ['ZE-EG-01', 'Time clock at the entrance'],
  camera: ['CAM-Entrance', '4 MP dome camera'], bmc: ['SRV-01-BMC', 'Server management board'], storage: ['NAS-01', '8-bay rack NAS'],
  modem: ['MODEM-01', 'Fibre modem'], android: ['Phone A. Muster', 'Android phone'], ios: ['iPhone A. Muster', 'iPhone'], mobile: ['Scanner 3', 'Handheld scanner'],
};
/* How a new object of a type is connected: a monitor is attached to a computer, a virtual machine runs on a server, a rack
   or patch panel is not plugged into anything; everything else is plugged into a switch, patch panel, phone or computer. */
/* What fits is relations.js's rule, the same the Relations panel and the server use. */
export const LINK_OF = type => type === 'monitor' ? {kind: 'attached', label: 'Attached to', port: false, ok: o => !kindProblem('attached', {type}, o)}
  : type === 'vm' ? {kind: 'hosted', label: 'Runs on', port: false, ok: o => !kindProblem('hosted', {type}, o)}
  : ['rack', 'patch'].includes(type) ? null
  : {kind: 'connected', label: 'Plug into', port: true, ok: o => !kindProblem('connected', {type}, o)};
/* The port field: typed, or picked from the free ports of the device chosen in the select named by of (see freePorts).
   A problem with the port is said under the field, not in a message elsewhere. */
const portField = (id, of) => html`<label for="${id}">Port</label>${rawHtml(comboHtml(String(html`<input id="${id}" class="mono" data-combo="port" data-port-of="${of}" placeholder="Type or pick a free port" aria-describedby="${id}Note">`), id))}
      <span class="pnote-gap" hidden></span><p class="fieldnote warn" id="${id}Note" role="alert" hidden></p>`;
const portNote = (id, msg) => { const n = $('#' + id + 'Note'); if (!n) return; n.textContent = msg || ''; n.hidden = !msg; n.previousElementSibling.hidden = !msg; if (msg) $('#' + id).focus(); };
/* A wall outlet picked by its name, instead of a panel and its port (24-patch.js); only when some panel has outlets. */
const outletField = id => anyOutlets() && html`<label for="${id}">Outlet</label>${rawHtml(comboHtml(String(html`<input id="${id}" class="mono" data-combo="outlet" placeholder="Or pick a wall outlet by name" aria-describedby="${id}Note">`), id))}
      <span hidden></span><p class="fieldnote" id="${id}Note" hidden></p>`;
/* The outlet field fills the panel and its port; its note says which. */
const bindOutlet = (id, upId, portId) => {
  const el = $('#' + id); if (!el) return;
  const pick = () => {
    const x = findOutlet(objs, el.value), note = $('#' + id + 'Note');
    if (x && [...$('#' + upId).options].some(o => o.value === x.panel.id)){ $('#' + upId).value = x.panel.id; $('#' + portId).value = x.port; }
    note.textContent = x ? outletLabel(x) + (x.loc ? ' · ' + x.loc : '') : el.value.trim() ? 'No outlet has this name.' : '';
    note.hidden = note.previousElementSibling.hidden = !note.textContent;
  };
  el.addEventListener('combopick', pick); el.addEventListener('change', pick);
};
/* The New device dialog, also Duplicate (pre.copy: the next name, its details, links and a free rack place). pre can
   set the name, type and place, or the switch and port (pre.sw, pre.port). Create saves the device and opens it. */
export function newObjModal(pre={}){
  const c = pre.copy;
  /* Opened on a device's page: that device's place, and it is offered to plug into when it can take the new one. */
  const ctx = byId(st.tab);
  modal(html`<div class="mh">${c ? 'Duplicate ' + c.code : 'New device'}</div>
    <div class="mb"><div class="form" style="padding:0">
      <label for="nType">Type</label><select id="nType">${listTypes().flatMap(/** @returns {[string, {label: string}][]} */ ([k, v]) => k === 'server' ? [[k, v], ['vm', TYPES.vm]] : [[k, v]]).map(([k,v]) => html`<option value="${k}">${v.label}</option>`)}</select>
      <label for="nName">Name</label><input id="nName" class="mono" placeholder="e.g. PC-0151">
      <label for="nLoc">Location</label><select id="nLoc" class="locpick">${rawHtml(locOptions(''))}</select>
      ${!LOCS.length && html`<span></span><p class="fieldnote">No locations yet: add your sites and rooms under Settings → Locations.</p>`}
      <label for="nStatus">Status</label><select id="nStatus">${Object.entries(STATUS).filter(([k]) => k !== 'retired').map(([k, v]) => html`<option value="${k}">${v.label}</option>`)}</select>
      <label for="nUser">User</label><select id="nUser"><option value="">Nobody yet</option>${USERS.filter(u => u.active !== false && !(u.source === 'manual' && u.login === 'admin' && u.role === 'admin')).sort((a, b) => String(a.name).localeCompare(String(b.name))).map(u => html`<option value="${u.id}">${u.name}</option>`)}</select>
      <label for="nUnits" hidden>Height (U)</label><input id="nUnits" type="number" min="1" max="60" value="42" hidden>
    </div><details class="nmore" id="nMore" ${c || pre.sw ? 'open' : ''}><summary>More details <span class="muted">model, serial number, where it is plugged in</span></summary><div class="form" style="padding:0">
      <label for="nModel">Model</label><input id="nModel" placeholder="e.g. Mini desktop, 16 GB">
      <label for="nSerial">Serial number</label><input id="nSerial" class="mono">
      <label for="nUp">Plug into</label><select id="nUp"></select>
      ${portField('nPort', 'nUp')}
      ${VLANS.length ? html`<label for="nVlan">VLAN</label><select id="nVlan"><option value="">None</option>${VLANS.map(v => html`<option value="${v.vid}">${vlanLabel(v.vid)}</option>`)}</select>` : ''}
      ${outletField('nOutlet')}
    </div></details><p class="note">The device gets its own code (INV-…). If a data source (Lansweeper, AD, Intune) later finds the same serial number, it updates this device instead of adding a second one.</p></div>
    <div class="mf"><button id="nCancel">Cancel</button><button id="nOk" class="primary">Create</button></div>`, 'sm');
  if (c){ $('#nType').value = c.type; $('#nName').value = c.name.replace(/\d+$/, m => String(+m + 1).padStart(m.length, '0')); $('#nModel').value = c.model; $('#nLoc').value = c.loc; }
  if (pre.name) $('#nName').value = pre.name;
  if (pre.type && TYPES[pre.type]) $('#nType').value = pre.type;
  /* Opened on a device's page: a device of its kind (a notebook beside a notebook), unless others plug into it
     (a switch, a panel, a rack), where the new one is most likely what goes in. */
  else if (!c && ctx && TYPES[ctx.type] && !hasPorts(ctx) && !['patch', 'rack', 'server'].includes(ctx.type)) $('#nType').value = ctx.type;
  /* From a switch port: where the switch is (the device is plugged in there). */
  const swDev = pre.sw ? byId(pre.sw) : null;
  const loc = pre.loc || (swDev && swDev.loc) || (!c && ctx && ctx.loc) || '';
  if (loc && LOCS.includes(loc)) $('#nLoc').value = loc;
  /* The form follows the type: its examples, how it is connected, and a rack's height. */
  const show = (id, on) => { const el = $('#' + id); el.hidden = !on; if (el.closest('.combo')) el.closest('.combo').hidden = !on; $(`label[for="${id}"]`).hidden = !on; if (!on && id === 'nPort') portNote('nPort', ''); };
  const fitType = () => {
    const type = $('#nType').value, ex = EXAMPLES[type] || ['', ''], link = LINK_OF(type), keep = $('#nUp').value;
    $('#nName').placeholder = ex[0] ? 'e.g. ' + ex[0] : 'A name';
    $('#nModel').placeholder = ex[1] ? 'e.g. ' + ex[1] : 'Model';
    show('nUnits', type === 'rack');
    show('nUp', !!link); show('nPort', !!(link && link.port)); if ($('#nVlan')) show('nVlan', !!(link && link.port));
    if ($('#nOutlet')) show('nOutlet', !!(link && link.kind === 'connected'));
    if (link){
      $('label[for="nUp"]').textContent = link.label;
      $('#nUp').innerHTML = html`<option value="">Nothing yet</option>${objs.filter(o => o.status !== 'retired' && link.ok(o)).map(o => html`<option value="${o.id}">${o.name}${TYPES[o.type] ? ' · ' + TYPES[o.type].short : ''}</option>`)}`;
      if ([...$('#nUp').options].some(x => x.value === keep)) $('#nUp').value = keep;
    } else $('#nUp').value = '';
  };
  fitType();
  bindOutlet('nOutlet', 'nUp', 'nPort');
  if (pre.sw){ $('#nUp').value = pre.sw; $('#nPort').value = pre.port; }
  /* The open device is offered only when plugging into it is likely: one with ports, a patch panel, or the computer a
     new monitor goes on. A notebook open while a new PC is made is not where that PC is plugged in. */
  else if (!c && ctx && [...$('#nUp').options].some(x => x.value === ctx.id) && (LINK_OF($('#nType').value)?.kind !== 'connected' || hasPorts(ctx) || ctx.type === 'patch')) $('#nUp').value = ctx.id;
  /* Plugged in somewhere already (from a free port, or the device open): the details where that shows are open. */
  if ($('#nUp').value) $('#nMore').open = true;
  $('#nUp').addEventListener('change', () => portNote('nPort', ''));
  $('#nPort').addEventListener('input', () => portNote('nPort', ''));
  /* The status follows the user until it is chosen here: a computer or phone nobody has yet is in stock, one given to
     somebody is in use; other devices are in use. */
  let statusTouched = false;
  /* Plugged into a port it is in use; else a personal device with nobody is in stock. */
  const fitStatus = () => { if (!statusTouched) $('#nStatus').value = !pre.sw && PERSONAL.includes($('#nType').value) && !$('#nUser').value ? 'stock' : 'active'; };
  $('#nStatus').onchange = () => { statusTouched = true; };
  $('#nUser').onchange = fitStatus;
  if (c && c.status && c.status !== 'retired'){ $('#nStatus').value = c.status; statusTouched = true; }
  fitStatus();
  $('#nType').onchange = () => { fitType(); fitStatus(); };
  $('#nName').focus();
  /* Typed in and closed by mistake (Esc, a click beside it): it asks first. */
  askBeforeClosing(changedSince());
  $('#nCancel').onclick = closeModal;
  /* A serial number another device has: said once under the field; Create again makes it all the same. */
  let serialOk = '';
  $('#nSerial').addEventListener('input', () => { const n = $('#nSerialNote'); if (n){ n.previousElementSibling.remove(); n.remove(); } });
  $('#nOk').onclick = () => {
    if ($('#nUp').value || $('#nPort').value) $('#nMore').open = true;
    const name = $('#nName').value.trim();
    if (!name){ $('#nName').focus(); $('#nName').placeholder = 'A name is needed, e.g. PC-0151'; return; }
    const upId = $('#nUp').value;
    if (upId && !$('#nPort').hidden && $('#nPort').value.trim()){
      const t = byId(upId), pp = $('#nPort').value.trim();
      const val = portValue(t, pp);
      /* As in Link…: a numbered port must be one the device has, or it would be counted but never shown. */
      if (portRangeError(t, val)){ portNote('nPort', portRangeError(t, val)); return; }
      /* A port held only by retired devices counts as free: it is taken over when the device is made (below), not before,
         so a Create that stops at a later check (the serial number) or Cancel changes nothing. */
      if (rels.some(r => r.to === t.id && String(r.port) === String(val) && !(byId(r.from) && byId(r.from).status === 'retired'))){ portNote('nPort', `Port ${val} on ${t.name} is already taken. Pick a free one from the list.`); return; }
      if (lagOfPort(t, val)){ portNote('nPort', `Port ${val} on ${t.name} is part of the LAG ${lagOfPort(t, val).name}. Link the LAG instead, from the device's Relations.`); return; }
    }
    const serial = $('#nSerial').value.trim(), key = serial.toLowerCase();
    const twin = serial && !isPlaceholderSerial(serial) && objs.find(x => String(x.serial || '').trim().toLowerCase() === key);
    if (twin && serialOk !== key){
      serialOk = key; $('#nMore').open = true;
      const n = document.createElement('p'); n.id = 'nSerialNote'; n.className = 'fieldnote warn'; n.setAttribute('role', 'alert');
      n.textContent = `${twin.code} ${twin.name}${twin.status === 'retired' ? ' (retired)' : ''} has this serial number. Create to add it all the same.`;
      if (!$('#nSerialNote')) $('#nSerial').after(document.createElement('span'), n); $('#nSerial').focus(); return;
    }
    askBeforeClosing(null);
    const picked = $('#nType').value;
    const o = O(picked, name, {model:$('#nModel').value.trim(), serial:$('#nSerial').value, loc:$('#nLoc').value});
    /* Server (virtual): a server whose Kind is Virtual machine, with no ports of its own; it runs on a host (LINK_OF('vm')). */
    if (picked === 'vm'){ o.type = 'server'; o.kind = 'vm'; }
    if (o.type === 'switch') Object.assign(o, {ports:24, sfp:4, pfx:'1/'});
    else if (PORTED.includes(o.type) && picked !== 'vm') o.ports = o.type === 'server' ? 4 : 8;
    if (o.type === 'patch') o.ports = 24;
    if (o.type === 'rack'){ const u = +$('#nUnits').value; if (Number.isInteger(u) && u >= 1 && u <= 60) o.units = u; }
    o.status = $('#nStatus').value || 'active';
    if ($('#nUser').value) o.uid = $('#nUser').value;
    pickHand(o, 'type');   /* the type chosen here: the type rules leave it alone, also once a sync matched it */
    objs.push(o); bindUser(o); hist(o, now(), 'Created manually by ' + who() + (o.uid ? `, for ${o.user}` : ''));
    const up = $('#nUp').value;
    /* The port is saved as it was checked above: a patch panel's port as P04, so it shows on the panel and cannot be taken twice. */
    if (up){ const t = byId(up); let p = portValue(t, $('#nPort').value);
      if (p) releaseRetiredPort(t, p);
      const link = LINK_OF(picked) || {kind: 'connected', port: true};
      /* Network gear put on network gear is its uplink. */
      rels.push({id:'r'+rid(), from:o.id, to:up, kind: link.kind === 'connected' ? linkKind(o, t) : link.kind, port: link.port ? p || null : null, vlan: link.port && $('#nVlan') && $('#nVlan').value !== '' ? Number($('#nVlan').value) : null}); }
    if (c){
      ['kind','os','cpu','ram','fw','ports','sfp','pfx','cap','proto'].forEach(k => { if (c[k] !== undefined && (o[k] === undefined || ['ports','sfp','pfx'].includes(k))) o[k] = c[k]; });
      { const sw = c.software || SW.map.get(c.id); if (sw) o.software = sw.map(({ since, ...x }) => x); }
      /* Where the copy is plugged in, attached or runs is what the dialog says (its field), not the original's links: a
         monitor copied onto another PC would else be on both, and a port or LAG belongs to one device. A patch cord
         starts on a port of the panel copied, so it is not copied either. */
      if (c.rack && rackOf(c.rack) && RACKABLE.includes(o.type)){
        const h = c.h || TYPE_U[o.type] || 1; let placed = false;
        for (let top = rackUnits(rackOf(c.rack)); top >= h && !placed; top--){
          if (!rackCheck(c.rack, top - h + 1, h, o.id)){ Object.assign(o, {rack: c.rack, u: top - h + 1, h}); placed = true; }
        }
        if (!placed) toast('No free U in ' + rackOf(c.rack).name + '. Copied without a rack position.');
      }
      pickHand(o, 'type'); hist(o, now(), 'Duplicated from ' + c.code);
    }
    closeModal(); toast('Created ' + name); flushSave(); openObj(o.id);
  };
}






/* How an existing object is linked: a server that is a virtual machine runs on a server too. */
const linkOf = o => LINK_OF(o.type === 'server' && o.kind === 'vm' ? 'vm' : o.type);
/* Link object: connect an object that already exists. How it is linked follows its type: a monitor is attached to a
   computer, a virtual machine runs on a server, anything else is plugged into a port. Its details are not changed. */
/* The store room of a device's site (Settings → Locations), or ''. */
const storeRoomOf = o => { const r = (st.stockRooms || {})[String(o.loc || '').split(' / ')[0]]; return r && LOCS.includes(r) ? r : ''; };
export function linkObjModal(pre = {}){
  /* From a free port (pre.to, pre.port): only what plugs into a port, and devices not plugged in anywhere yet first. */
  const into = pre.to ? byId(pre.to) : null;
  const list = linkCandidates().concat(objs.filter(o => o.status !== 'retired' && o.type === 'server' && o.kind === 'vm')).filter(o => linkOf(o))
    .filter(o => !into || (o.id !== into.id && linkOf(o).port && linkOf(o).ok(into)));
  if (!list.length){ toast(into ? 'No device here can be plugged in yet: use New device… instead.' : 'There is nothing to link yet. Create a device first.'); return; }
  const where = o => { const p = plugOf(o) || (rels.find(r => r.from === o.id && r.kind === 'hosted') ? byId(rels.find(r => r.from === o.id && r.kind === 'hosted').to) : null); if (!p) return ''; const pr = rels.find(r => r.from === o.id && r.to === p.id); return ' · now on ' + p.name + (pr && pr.port != null ? ' port ' + pfxOf(p) + pr.port : ''); };
  /* From a free port the dialog says which port, and no device is chosen for the person: they pick it. */
  const atPort = into && pre.port != null;
  /* Replace: the device on the port now (its link) gives the port up to the one picked, in the same step, with one Undo. */
  const swap = pre.replace ? rels.find(r => r.id === pre.replace) || null : null, swapped = swap ? byId(swap.from) : null;
  /* From a port: the devices not plugged in anywhere first, then those in the switch's room, then its site; each with
     its room. Find narrows the list by name, type, room or user. */
  const site = l => String(l || '').split(' / ')[0];
  /* Phones and tablets are seldom on a switch port: last. */
  /* In stock of the switch's site before devices in use: a port is most often filled from the store room. */
  const near = o => !into ? 0 : (['mobile', 'ios', 'android'].includes(o.type) ? 16 : 0) + (plugOf(o) ? 8 : 0) + (o.loc && site(o.loc) === site(into.loc) ? 0 : 4) + (o.status === 'stock' ? 0 : 2) + (o.loc && o.loc === into.loc ? 0 : 1);
  /* Network gear and servers keep their other cables: one already on this switch is moved from its port there instead. */
  const onInto = o => into && (NET_GEAR.includes(o.type) || o.type === 'server') && rels.some(r => r.from === o.id && r.to === into.id);
  /* Nor the device this one is itself plugged into (its uplink): that would be a loop. */
  const above = o => into && rels.some(r => r.from === into.id && r.to === o.id);
  const sorted = list.filter(o => (!swapped || o.id !== swapped.id) && !onInto(o) && !above(o)).sort((a, b) => near(a) - near(b) || a.name.localeCompare(b.name));
  const label = o => `${o.name} · ${TYPES[o.type] ? TYPES[o.type].label : o.type}${atPort && o.loc ? ' · ' + o.loc : ''}${atPort && o.user ? ' · ' + o.user : ''}${where(o)}`;
  const objOptions = q => { const w = q.trim().toLowerCase(); const hits = sorted.filter(o => !w || [label(o), o.user].some(v => String(v || '').toLowerCase().includes(w)));
    return String(html`${atPort && html`<option value="">${hits.length ? `Choose a device… (${hits.length})` : 'No device matches'}</option>`}${hits.map(o => html`<option value="${o.id}">${label(o)}</option>`)}`); };
  modal(html`<div class="mh">${swapped ? `Replace ${swapped.name} on ${into.name} · ${pfxOf(into) + pre.port}` : atPort ? `Plug into ${into.name} · ${pfxOf(into) + pre.port}` : 'Link device'}</div>
    <div class="mb"><div class="form" style="padding:0">
      ${atPort ? html`<label for="lkQ">Find</label><input id="lkQ" type="search" placeholder="Name, type, room or user" autocomplete="off">` : ''}<label for="lkObj">${atPort ? 'Device' : 'Object'}</label><select id="lkObj">${rawHtml(objOptions(''))}</select>
      <label for="lkTo">Plug into</label><select id="lkTo"></select>
      ${portField('lkPort', 'lkTo')}
      ${atPort && VLANS.length ? html`<label for="lkVlan">VLAN</label><select id="lkVlan"><option value="">None</option>${VLANS.map(v => html`<option value="${v.vid}" ${swap && swap.vlan === v.vid ? 'selected' : ''}>${vlanLabel(v.vid)}</option>`)}</select>` : ''}
    </div><p class="note" id="lkNote">${swapped ? `${swapped.name} is unplugged and stays in the inventory; the one picked takes its port, VLAN and room, in use${swapped.user ? ` (and goes to ${swapped.user} when ${swapped.name} goes to stock)` : ''}.` : 'Only the link is added; the device\'s details stay as they are.'}</p><p class="fieldnote warn" id="lkWarn" hidden></p>${swapped ? html`<label class="pchk"><input type="checkbox" id="lkStock"> Put ${swapped.name} in stock: nobody has it${storeRoomOf(swapped) ? `, in ${storeRoomOf(swapped)}` : ''}</label>` : ''}</div>
    <div class="mf"><button id="lkCancel">Cancel</button><button id="lkOk" class="primary">${swapped ? 'Replace' : atPort ? 'Plug in' : 'Link'}</button></div>`, 'sm');
  /* Opened on a device's page: that device is the one to link, or, when it cannot be linked itself (a switch), the one to
     link to. */
  const ctx = byId(st.tab), obj = pre.obj || (ctx && list.some(o => o.id === ctx.id) ? ctx.id : null);
  if (obj && list.some(o => o.id === obj)) $('#lkObj').value = obj;
  const fit = () => {
    const o = byId($('#lkObj').value) || list[0], link = linkOf(o), keep = $('#lkTo').value;
    $('label[for="lkTo"]').textContent = link.label;
    const opts = objs.filter(t => t.id !== o.id && t.status !== 'retired' && link.ok(t)).map(t => html`<option value="${t.id}">${t.name}${TYPES[t.type] ? ' · ' + TYPES[t.type].short : ''}</option>`);
    $('#lkTo').innerHTML = opts.length ? html`${opts}` : '<option value="">Nothing to link to</option>';
    if ([...$('#lkTo').options].some(x => x.value === keep)) $('#lkTo').value = keep;
    $('#lkPort').hidden = $('#lkPort').closest('.combo').hidden = $('label[for="lkPort"]').hidden = !link.port;
    portNote('lkPort', '');
    /* From a port: said when the device picked is in another site, or keeps a cable elsewhere (network gear and servers
       can have several; any other device leaves its old port). */
    const w = $('#lkWarn'), picked = byId($('#lkObj').value);
    if (w){
      const other = picked && into && picked.loc && into.loc && site(picked.loc) !== site(into.loc) ? `${picked.name} is in ${site(picked.loc)}, ${into.name} in ${site(into.loc)}.` : '';
      const stays = picked && into && (NET_GEAR.includes(picked.type) || picked.type === 'server') ? rels.filter(r => r.from === picked.id && r.to !== into.id && ['connected', 'uplink'].includes(r.kind) && byId(r.to)) : [];
      const kept = stays.length ? ` It stays plugged into ${stays.map(r => byId(r.to).name + (r.port != null ? ' port ' + pfxOf(byId(r.to)) + r.port : '')).join(', ')} too: unplug it there if it moved.` : '';
      w.textContent = (other + kept).trim(); w.hidden = !w.textContent;
    }
  };
  fit();
  if (ctx && !obj && [...$('#lkTo').options].some(x => x.value === ctx.id)) $('#lkTo').value = ctx.id;
  if (into){
    /* A device that cannot be plugged into (retired since): said, rather than plugging into another one. */
    if (![...$('#lkTo').options].some(x => x.value === into.id)){ closeModal(); toast(`${into.name} takes no new connections${into.status === 'retired' ? ': it is retired' : ''}.`); return; }
    $('#lkTo').value = into.id; if (pre.port != null) $('#lkPort').value = String(pre.port);
    /* Replace is about this port: the switch and port are fixed. */
    if (swapped){ /** @type {HTMLSelectElement} */ ($('#lkTo')).disabled = true; /** @type {HTMLInputElement} */ ($('#lkPort')).disabled = true; }
  }
  $('#lkTo').addEventListener('change', () => portNote('lkPort', ''));
  $('#lkPort').addEventListener('input', () => portNote('lkPort', ''));
  $('#lkObj').onchange = fit;
  const q = /** @type {HTMLInputElement | null} */ ($('#lkQ'));
  if (q){
    q.oninput = () => { const sel = /** @type {HTMLSelectElement} */ ($('#lkObj')), keep = sel.value; sel.innerHTML = objOptions(q.value); if (keep && [...sel.options].some(x => x.value === keep)) sel.value = keep; else if (q.value.trim() && sel.options.length === 2) sel.selectedIndex = 1; fit(); };
    q.onkeydown = e => { if (e.key === 'Enter'){ e.preventDefault(); if ($('#lkObj').value) $('#lkOk').click(); else $('#lkObj').focus(); } };
    q.focus();
  } else $('#lkObj').focus();
  $('#lkCancel').onclick = closeModal;
  $('#lkOk').onclick = () => {
    if (!$('#lkObj').value){ $('#lkObj').focus(); toast('Choose the device to plug in.'); return; }
    const e = byId($('#lkObj').value), link = linkOf(e), t = byId($('#lkTo').value), pp = link.port ? $('#lkPort').value.trim() : '';
    if (!t){ toast('There is nothing it can be linked to yet.'); return; }
    /* Linking moves the device: a monitor or VM has one host, and a device plugged in once (not network gear or a server
       with several cables) leaves its old port. */
    const kind = link.kind === 'connected' ? linkKind(e, t) : link.kind;
    const moving = rels.filter(r => r.from === e.id && (HOST_KINDS.includes(link.kind) ? HOST_KINDS.includes(r.kind) : r.kind === kind && r.lag == null && !NET_GEAR.includes(e.type) && e.type !== 'server'));
    const leave = moving.length === 1 || HOST_KINDS.includes(link.kind) ? moving : [];
    /* Already on it: fine when that link is the one that moves (another port of the same switch); else said. */
    if (rels.some(r => r.from === e.id && r.to === t.id && !leave.includes(r))){ toast(`${e.name} is already linked to ${t.name}${hasPorts(t) ? ': move it to another port from its port there' : ''}.`); return; }
    const why = relationProblem(kind, e, t, rels.filter(r => !leave.includes(r)));
    if (why){ toast(why); return; }
    const val = pp ? portValue(t, pp) : null;
    if (portRangeError(t, val)){ portNote('lkPort', portRangeError(t, val)); return; }
    /* For Undo, before a retired device's link on the port is freed: it comes back too. */
    const freed = val != null ? rels.filter(r => r.to === t.id && String(r.port) === String(val)).map(r => byId(r.from)).filter(Boolean) : [];
    const snap = snapshot([e, t, ...leave.map(r => byId(r.to)).filter(Boolean), ...freed, ...(swapped ? [swapped] : [])]), relsWas = [...rels];
    if (val != null && !swap) releaseRetiredPort(t, val);
    if (val != null && rels.some(r => !(r === swap && swap.to === t.id && String(swap.port) === String(val)) && r.to === t.id && String(r.port) === String(val))){ portNote('lkPort', `Port ${val} on ${t.name} is already taken. Pick a free one from the list.`); return; }
    if (val != null && lagOfPort(t, val)){ portNote('lkPort', `Port ${val} on ${t.name} is part of the LAG ${lagOfPort(t, val).name}. Link the LAG instead, from the device's Relations.`); return; }
    /* The device replaced gives the port up (only once every check passed): it stays in the inventory. */
    if (swap && rels.includes(swap) && swap.to === t.id && String(swap.port) === String(val)){ rels.splice(rels.indexOf(swap), 1); hist(swapped, now(), `Unplugged from ${t.name} port ${swap.port}: replaced by ${e.name}, by ${who()}`); }
    for (const r of leave){ rels.splice(rels.indexOf(r), 1); const was = byId(r.to); if (was) hist(was, now(), `${e.name} moved from here to ${t.name} by ${who()}`); }
    /* A device replacing another on the port takes its VLAN over, as a move keeps it. */
    const took = swap && swap.to === t.id && String(swap.port) === String(val);
    /* The VLAN picked here (a replacement proposes the one of the device it replaces). */
    const vEl = /** @type {HTMLSelectElement | null} */ ($('#lkVlan')), vPick = vEl && vEl.value !== '' ? Number(vEl.value) : null;
    const made = {id: 'r' + rid(), from: e.id, to: t.id, kind, port: val, vlan: vEl ? vPick : took ? swap.vlan ?? null : null};
    rels.push(made);
    /* The device replaced, put in stock when asked: nobody has it, in its site's store room. */
    const toStock = took && /** @type {HTMLInputElement | null} */ ($('#lkStock'))?.checked;
    /* The device that takes the port takes the old one's place: in use, in its room; and when the old one goes to stock,
       its person has the new one. */
    const had = took ? { uid: swapped.uid || null, user: swapped.user, hot: !!swapped.hotdesk, loc: swapped.loc || '' } : null;
    if (toStock){ const room = storeRoomOf(swapped), moved = intoStock(swapped, room); hist(swapped, now(), `Taken back into stock${moved ? ', to ' + room : ''}: replaced on ${t.name}, by ${who()}`); }
    if (took && had){
      if (e.status !== 'active'){ e.status = 'active'; delete e.stockAuto; }
      if (had.loc && e.loc !== had.loc){ if (feedLinked(e) || (e.graph && e.graph.added)) pickHand(e, 'loc'); e.loc = had.loc; markHand(e, 'loc'); }
      if (toStock && (had.uid || had.hot) && !e.uid && !e.hotdesk){ if (had.hot) e.hotdesk = true; else { e.uid = had.uid; e.user = had.user; } if (feedLinked(e) || (e.graph && e.graph.added)) pickHand(e, 'user'); }
      hist(e, now(), `In place of ${swapped.name} on ${t.name} port ${pfxOf(t) + val}${had.loc ? ', in ' + had.loc : ''}${toStock && had.user ? ', for ' + had.user : ''}, by ${who()}`);
    }
    const verb = {attached: 'Attached to', hosted: 'Runs on', connected: 'Plugged into', uplink: 'Uplink to'}[kind];
    const from = leave.length ? byId(leave[0].to) : null;
    hist(e, now(), `${verb} ${t.name}${val != null ? ' port ' + val : ''}${from ? ' (before: ' + from.name + ')' : ''} by ${who()}`);
    closeModal(); render();
    /* One Undo: the link goes, and the one it replaced comes back. */
    toastUndo(took ? `${swapped.name} replaced by ${e.name} on ${t.name} port ${pfxOf(t) + val}` : `${e.name}: ${verb.toLowerCase()} ${t.name}${val != null ? ' port ' + pfxOf(t) + val : ''}`, () => { const i = rels.indexOf(made); if (i >= 0) rels.splice(i, 1); for (const r of relsWas) if (!rels.includes(r)) rels.push(r); restoreSnapshot(snap, 'Link undone by ' + who()); render(); });
  };
}
