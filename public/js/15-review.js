/* Pending devices: the devices a sync found (Lansweeper, AD, Entra or Intune) that wait for someone to say whether they belong
   in the inventory. Cards and Table show them (st.scope, 01-core.js); Accept makes one an ordinary device, Ignore keeps it
   out of every sync from then on, so it does not come back. Ignored devices can be brought back from their own list. */
import { TWIN_COMPUTERS, hostKey, shortAndDns } from './name-twin.js';
import { evEl, $, $$, byId, PERSONAL, TYPES, REVIEW, REVIEW_SRC, REVIEW_STALE_DAYS, dayText, hist, lastSeenOf, now, objs, rels, setWhyOf, st, toastUndo, twinOf, twinWhy } from './01-core.js';
import { closeModal, confirmModal, modal } from './19-modal.js';
import { html } from './html.js';
import { unplace } from './03-object-modals.js';
import { isAdmin, me } from './04-settings.js';
import { flushSave, reloadFromServer, render, queueServerSave } from './07-render.js';
import { movePhotos } from './23-photos.js';
import { graphSeen } from './intune.js';
import { isIntuneTempName, isPlaceholderSerial } from './serials.js';

export { reviewStale } from './01-core.js';
const who = () => (me() && (me().name || me().login)) || 'an admin';

/* Accept: out of Pending devices into the inventory, as an ordinary device. */
function accept(list){
  for (const o of list){
    const i = REVIEW.indexOf(o); if (i < 0) continue;
    REVIEW.splice(i, 1);
    const src = REVIEW_SRC[o.review.src] || o.review.src;
    delete o.review; delete o.excluded; o.added = new Date().toISOString();
    /* A computer or phone nobody has is in stock, not in use: it does not show up as "in use without a user". */
    if (PERSONAL.includes(o.type) && o.status === 'active' && !o.uid && !o.user && !o.hotdesk){ o.status = 'stock'; o.stockAuto = true; }
    objs.push(o);
    hist(o, now(), `Accepted into the inventory by ${who()} (found by ${src})${o.status === 'stock' ? ', in stock: nobody has it yet' : ''}`);
  }
}
/* Ignore: stays here as ignored and is excluded from the syncs, so none of them brings it back or changes it. */
function ignore(list){
  for (const o of list){ o.review = { ...o.review, ignored: now() }; o.excluded = true; hist(o, now(), `Ignored in Pending devices by ${who()}`); }
}
/* Back from the ignored ones into Pending devices. A merged record leaves its device as Unmerge does, dock and adapter too. */
function restore(list){
  for (const o of list){
    if (o.review.merged){ unmerge([o]); continue; }
    o.review = { src: o.review.src, at: o.review.at }; delete o.excluded; hist(o, now(), `Back in Pending devices (${who()})`);
  }
}
/* The inventory device a record most likely is too: one with its serial number, else one of its name, else (a record
   named by a DNS name, a docking station's) the one named by the first part. Only devices in the inventory count. */
const lc = v => String(v || '').toLowerCase();
const byIdOf = id => byId(id);
/* The inventory's devices (and the open waiting records) by serial number and by name, built once per task: the Pending devices
   view asks for each card several times, and filtering 5000 devices each time made it slow. A placeholder serial number
   ("To be filled by O.E.M.") is no serial number. */
let idx = null;
const realSerial = v => v && !isPlaceholderSerial(v) ? lc(v) : '';
function indexes(){
  const key = objs.length + ':' + REVIEW.length;
  if (idx && idx.key === key) return idx;
  const add = (m, k, x) => { if (k){ const a = m.get(k); if (a) a.push(x); else m.set(k, [x]); } };
  const inv = { serial: new Map(), name: new Map(), short: new Map() }, wait = { serial: new Map(), name: new Map() };
  for (const x of objs) if (x.status !== 'retired'){ add(inv.serial, realSerial(x.serial), x); add(inv.name, lc(x.name), x); add(inv.short, hostKey(x.name), x); }
  for (const x of REVIEW) if (!x.review.ignored && !x.review.merged){ add(wait.serial, realSerial(x.serial), x); add(wait.name, lc(x.name), x); }
  idx = { key, inv, wait, why: new WeakMap() };
  queueMicrotask(() => { idx = null; });
  return idx;
}
const other = (list, o) => (list || []).find(x => x !== o) || null;
export function mergeTarget(o){
  if (!o) return null;
  /* A person said it is a device of its own ("Not a duplicate"): it is not flagged again, as server/settle.js adds it. */
  if (!o || o.notTwin) return null;
  const { inv } = indexes(), tw = twinOf(o);
  /* By the host name too, unless the two have different serial numbers (two machines) or a person kept both. */
  const byShort = (inv.short.get(hostKey(o.name)) || []).find(x => x !== o && shortAndDns(x.name, o.name) && !x.review && !x.notTwin && !(realSerial(o.serial) && realSerial(x.serial) && realSerial(o.serial) !== realSerial(x.serial))) || null;
  return (realSerial(o.serial) && other(inv.serial.get(realSerial(o.serial)), o)) || other(inv.name.get(lc(o.name)), o) || byShort
    || (tw && tw.status !== 'retired' && objs.includes(tw) ? tw : null);
}
/* Why a device waits in Pending devices, in a few words, the reason that matters most first. clear: nothing about it needs a
   decision (it only waits because of a setting, or because it came before new devices went straight in), so it can be
   added with others of its kind at once. */
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
export function waitReason(o){
  if (!o || !o.review || o.review.ignored) return { text: '', clear: false, kind: '' };
  const { why } = indexes();
  let r = why.get(o);
  if (!r){ r = reasonOf(o); why.set(o, r); }
  return r;
}
/* The same rules as the server's (server/settle.js), which adds the clear ones at the next sync. */
function reasonOf(o){
  if (o.excluded || o.detached) return { text: 'Left out of the syncs: add or ignore it by hand', clear: false, kind: '' };
  /* Intune's placeholder name: the next syncs name it, then it is matched or added (server/graph.js). */
  if (isIntuneTempName(o.name)) return { text: 'Not named by Intune yet: waits for its next sync', clear: false, kind: '' };
  const t = mergeTarget(o);
  /* The hypervisor's record of a virtual machine Lansweeper has twice (server/feed.js). */
  if (o.review.vm && t) return { text: `Possible duplicate: the hypervisor's record of ${t.name}`, clear: false, kind: 'dup' };
  /* A docking station's DNS-named record: its name is not the device's, only the first part of it. */
  if (t && t === twinOf(o) && lc(t.name) !== lc(o.name) && !(o.serial && lc(o.serial) === lc(t.serial))) return { text: `Possible duplicate: probably a second record of ${t.name}`, clear: false, kind: 'dup' };
  if (t) return { text: o.serial && lc(o.serial) === lc(t.serial) ? `Possible duplicate: same serial number as ${t.name}` : `Possible duplicate: same name as ${t.name}`, clear: false, kind: 'dup' };
  const tw = twinOf(o);
  if (tw) return { text: `Possible duplicate: probably a second record of ${tw.name}`, clear: false, kind: 'dup' };
  /* Two waiting records of one device: adding both would make it twice. */
  const { wait } = indexes(), w = (realSerial(o.serial) && other(wait.serial.get(realSerial(o.serial)), o)) || other(wait.name.get(lc(o.name)), o);
  if (w) return { text: `Possible duplicate: ${w.name} waits here too, with the same ${realSerial(o.serial) && lc(w.serial) === realSerial(o.serial) ? 'serial number' : 'name'}`, clear: false, kind: 'dup' };
  if (IPV4.test(o.name || '') && !o.serial) return { text: 'Only an IP address: no name or serial number', clear: false, kind: 'ip' };
  /* Seen long ago: likely gone. Never scanned at all (Lansweeper lists it, no scan yet) is no reason to wait. */
  const seen = lastSeenOf(o);
  if (seen && seen.days > REVIEW_STALE_DAYS) return { text: `Not seen by any source for ${REVIEW_STALE_DAYS} days or more`, clear: false, kind: 'old' };
  if ((st.intake || {})[o.review.src] === 'review') return { text: `Nothing unclear: new devices from ${REVIEW_SRC[o.review.src] || o.review.src} wait (Settings)`, clear: true, kind: 'clear' };
  return { text: 'Nothing unclear: the next sync adds it to the inventory', clear: true, kind: 'clear' };
}
setWhyOf(waitReason);
/* Merge: the record is folded into that device and kept as ignored, so no sync brings it back. A dock's DNS-named record
   becomes an attachment of the device (its MAC address); a record of the same name or serial number fills the fields the
   device has empty and keeps its address as an adapter. Its relations (monitors attached to it) go to the device. */
function merge(pairs, how = ''){
  for (const [o, t] of pairs){
    /* Its photos go to the device, which is what is shown from now on. */
    movePhotos(o.id, t.id);
    const dock = how ? how === 'dock' : !!twinOf(o) && lc(o.name) !== lc(t.name);
    /* A dock is an attachment of the device, by what stays the same: its MAC address, and the record Lansweeper sees it as. */
    if (dock){
      const accs = t.accessories || [], had = accs.find(a => lc(a.seenAs) === lc(o.name));
      /* One already there keeps its name, kind and serial as typed; a device holds up to 100 attachments. */
      const acc = { name: had ? had.name : 'Docking station', kind: had && had.kind ? had.kind : 'Dock', ...(had && had.serial ? { serial: had.serial } : o.serial ? { serial: o.serial } : {}), ...(o.mac ? { mac: o.mac } : had && had.mac ? { mac: had.mac } : {}), seenAs: String(o.name).slice(0, 120) };
      if (had) t.accessories = accs.map(a => a === had ? acc : a); else if (accs.length < 100) t.accessories = [...accs, acc];
    } else if (how === 'hand'){
      /* Merged by hand (several records of one device, as a firewall's interfaces each found at its own address): each
         of its addresses becomes an interface of the device, so a search for any of them finds it. */
      const ips = [...new Set([o.ip, ...(o.nics || []).map(n => n && n.ip)].filter(ip => ip && ip !== t.ip))];
      const nics = ips.map((ip, i) => ({ name: 'Interface ' + ip, ip, ...(i === 0 && o.mac ? { mac: o.mac } : {}), merged: o.name }));
      if (nics.length) t.nics = [...(t.nics || []).filter(n => !ips.includes(n.ip) && n.merged !== o.name), ...nics];
    } else if (o.ip && o.ip !== t.ip){
      const nic = { name: 'Second record', ip: o.ip, ...(o.mac ? { mac: o.mac } : {}), merged: o.name };
      t.nics = [...(t.nics || []).filter(n => n.ip !== o.ip && n.merged !== o.name), nic];
    }
    /* Print queues linked to it by hand are the device's now (a printer recorded twice). */
    let queuesMoved = '';
    if (!dock && Array.isArray(o.queues) && o.queues.length){
      const had = new Set(Array.isArray(t.queues) ? t.queues : []), add = o.queues.filter(k => !had.has(k)).slice(0, Math.max(0, 50 - had.size));
      if (add.length) t.queues = [...had, ...add];
      /* Moved, not copied: a queue linked to two printers links to neither. Unmerge gives back those it added. */
      queuesMoved = add.join('\n').slice(0, 4000); delete o.queues;
    }
    const filled = [];
    if (!dock) for (const k of ['serial', 'model', 'os', 'domain', 'mac', 'user', 'adGuid']) if (o[k] && !t[k]){ t[k] = o[k]; filled.push(k); if (o.src && o.src[k]) (t.src ??= {})[k] = o.src[k]; }
    /* Only the relations moved here are checked: one that now links the device to itself, or one the device already has
       (same ends, kind, port and LAG), goes. Parallel links elsewhere are left alone. */
    const moved = rels.filter(r => r.from === o.id || r.to === o.id);
    /* Noted with the record (which end was its), so Unmerge can give them back. */
    const movedIds = moved.map(r => `${r.id}:${r.from === o.id ? 'f' : ''}${r.to === o.id ? 't' : ''}`);
    for (const r of moved){ if (r.from === o.id) r.from = t.id; if (r.to === o.id) r.to = t.id; }
    const same = (a, b) => a.from === b.from && a.to === b.to && a.kind === b.kind && String(a.port) === String(b.port) && a.lag === b.lag && a.fromLag === b.fromLag;
    for (const r of moved) if (r.from === r.to || rels.some(x => x !== r && !moved.includes(x) && same(x, r))) rels.splice(rels.indexOf(r), 1);
    const i = objs.indexOf(o); if (i >= 0) objs.splice(i, 1);
    if (!REVIEW.includes(o)) REVIEW.push(o);
    const src = (o.review && o.review.src) || (o.feed ? 'lansweeper' : o.inAd ? 'ad' : o.graph ? 'graph' : 'lansweeper');
    const kept = movedIds.filter(m => rels.some(r => `${r.id}:` === m.slice(0, m.lastIndexOf(':') + 1))).join(',');
    o.review = { src, at: (o.review && o.review.at) || now(), ignored: now(), merged: t.id, ...(how === 'hand' ? { part: '1' } : {}), ...(filled.length ? { filled: filled.join(',') } : {}), ...(queuesMoved ? { queues: queuesMoved } : {}), ...(kept && kept.length <= 4000 ? { moved: kept } : {}) }; o.excluded = true;
    hist(o, now(), `Merged into ${t.name} by ${who()}: kept as ignored, so no sync brings it back`);
    hist(t, now(), dock ? `${o.name} merged into this device as a docking station by ${who()}` : `${o.name} merged into this device by ${who()}${o.ip && o.ip !== t.ip ? ` (its address ${o.ip} kept as ${how === 'hand' ? 'an interface' : 'an adapter'})` : ''}`);
  }
}
/* Merge... on picked devices (admin only): several records of one device (a firewall found once per interface, at each
   VLAN's .1) become one. The one kept is picked; the others go into it as merge does: their addresses as interfaces,
   their empty fields filled in, their connections moved, kept as ignored so no sync brings them back. Undo, and
   Unignore under Pending devices -> Ignored (Unmerge), give them back. */
const IP_NAME = /^\d{1,3}(\.\d{1,3}){3}$/;
const keepScore = o => (o.status === 'retired' ? -100 : 0) + (IP_NAME.test(String(o.name || '').trim()) ? -10 : 0)
  + ['serial', 'model', 'purpose', 'loc', 'mac'].filter(k => o[k]).length + rels.filter(r => r.from === o.id || r.to === o.id).length;
export function mergePickedModal(ids, after = () => {}){
  const list = ids.map(byId).filter(o => o && objs.includes(o) && !o.review);
  if (!isAdmin() || list.length < 2) return;
  let keep = [...list].sort((a, b) => keepScore(b) - keepScore(a))[0];
  const srcOf = o => o.feed ? 'Lansweeper' : o.inAd ? 'AD' : o.graph ? 'Intune' : 'by hand';
  const rows = list.map(o => html`<label class="mg-row"><input type="radio" name="mgKeep" value="${o.id}"${o === keep ? html` checked` : ''}><span class="mg-name"><b>${o.name}</b><small>${[TYPES[o.type] ? TYPES[o.type].label : o.type, o.ip, srcOf(o)].filter(Boolean).join(' · ')}</small></span></label>`);
  modal(html`<div class="mh">Merge ${list.length} devices into one</div><div class="mb">
    <p class="note">For records of one device, as a firewall found once per network at each .1 address. Pick the one to keep:</p>
    <div class="mg-list" role="radiogroup" aria-label="The device to keep">${rows}</div>
    <p class="note">The others go into it: their addresses become its interfaces, their empty fields fill its own, their connections move to it. They are kept under Pending devices → Ignored, so no sync brings them back; Unignore there takes one out again.</p>
    </div><div class="mf"><button id="mgCancel">Cancel</button><button id="mgOk" class="primary"></button></div>`, 'sm');
  const label = () => { $('#mgOk').textContent = `Merge into ${keep.name}`; };
  label();
  $$('input[name="mgKeep"]').forEach(r => { r.onchange = () => { keep = list.find(o => o.id === /** @type {HTMLInputElement} */ (r).value) || keep; label(); }; });
  $('#mgCancel').onclick = closeModal;
  $('#mgOk').onclick = () => {
    const t = keep, others = list.filter(o => o !== t);
    closeModal();
    withUndo([t, ...others], `${others.length === 1 ? others[0].name : others.length + ' devices'} merged into ${t.name}`, () => merge(others.map(o => [o, t]), 'hand'));
    queueServerSave(); after();
  };
}
/* Undo puts every device touched back as it was: its fields, and in which list it sits; and the relations a merge moved. */
function withUndo(list, msg, change, { reload = false } = {}){
  /* The user is read from uid (bindUser): writing its name back would look the person up again, or make one. */
  const was = list.map(o => { const b = JSON.parse(JSON.stringify(o)); delete b.user; return [o.id, b, objs.includes(o)]; });
  const relsWas = new Map(rels.map(r => [String(r.id), JSON.stringify(r)]));
  change(list);
  /* Only the relations this change touched are put back on Undo; those others made meanwhile (a reload brings them) stay. */
  const relsNow = new Map(rels.map(r => [String(r.id), JSON.stringify(r)]));
  const relsUndo = [...new Set([...relsWas.keys(), ...relsNow.keys()])].filter(id => relsWas.get(id) !== relsNow.get(id)).map(id => [id, relsWas.get(id)]);
  render();
  /* Devices taken into the inventory: saved at once and the page loaded again from the server, so codes, counts and
     what others changed meanwhile are current. Undo then finds the records again by id. */
  if (reload) flushSave().then(() => reloadFromServer());
  toastUndo(msg, () => {
    for (const [id, before, inObjs] of was){
      const o = objs.find(x => x.id === id) || REVIEW.find(x => x.id === id); if (!o) continue;
      for (const k of Object.keys(o)) if (k !== 'user' && k !== 'software' && !(k in before)) delete o[k];   /* software: read later, see restoreSnapshot */
      Object.assign(o, before);
      for (const a of [objs, REVIEW]){ const i = a.indexOf(o); if (i >= 0) a.splice(i, 1); }
      (inObjs ? objs : REVIEW).push(o);
      hist(o, now(), `Undone: ${msg}`);
    }
    for (const [id, before] of relsUndo){
      const i = rels.findIndex(r => String(r.id) === id);
      if (before === undefined){ if (i >= 0) rels.splice(i, 1); }
      else if (i >= 0) rels[i] = JSON.parse(before); else rels.push(JSON.parse(before));
    }
    render(); queueServerSave();
  }, { anyEpoch: reload });
}
/* Does a Pending devices action (kind) on the records in list: accept, ignore, merge, restore, or one of the RESOLVE ways.
   Accepting a record the inventory seems to have already asks first, offering Merge instead. Each can be undone. */
export function reviewDo(kind, list, { asked = false } = {}){
  if (!list.length) return;
  const n = list.length, what = n === 1 ? list[0].name : `${n} devices`;
  if (kind === 'merge'){
    const pairs = list.map(o => [o, mergeTarget(o)]).filter(([, t]) => t);
    if (!pairs.length) return;
    const m = pairs.length === 1 ? `${pairs[0][0].name} merged into ${pairs[0][1].name}` : `${pairs.length} records merged into their devices`;
    withUndo([...new Set(pairs.flat())], m, () => merge(pairs));
    return;
  }
  if (['dock', 'desk', 'same', 'obsolete', 'notdup'].includes(kind)){ resolve(kind, list); return; }
  /* Accepting a device the inventory already has (by name, serial number or as a dock's record) makes a second one: asked
     first, with Merge as the other way. */
  const known = kind === 'accept' && !asked ? list.filter(o => mergeTarget(o)) : [];
  if (known.length){
    const names = html`${known.slice(0, 5).map((o, i) => html`${i ? html`<br>` : ''}<b>${o.name}</b> → ${mergeTarget(o).name}`)}${known.length > 5 ? html`<br>and ${known.length - 5} more` : ''}`;
    confirmModal('Already in the inventory?', html`${known.length === 1 ? 'This record looks like' : `${known.length} of these look like`} a device the inventory has:<br>${names}<br>Accepting adds ${known.length === 1 ? 'it' : 'them'} as ${known.length === 1 ? 'a second device' : 'second devices'}. Merge folds ${known.length === 1 ? 'it' : 'them'} into that device instead.`,
      'Accept anyway', () => reviewDo(kind, list, { asked: true }));
    const ok = document.getElementById('cfOk');
    if (ok){ const mg = document.createElement('button'); mg.id = 'cfMerge'; mg.className = 'primary'; mg.textContent = 'Merge'; ok.before(mg);
      mg.onclick = () => {
        document.getElementById('cfCancel').click();
        /* Merged and accepted in one step, so one Undo takes back both. */
        const pairs = known.map(o => [o, mergeTarget(o)]).filter(([, t]) => t), rest = list.filter(o => !known.includes(o));
        withUndo([...new Set([...pairs.flat(), ...rest])], `${pairs.length} merged${rest.length ? `, ${rest.length} accepted` : ''}`, () => { merge(pairs); accept(rest); }, { reload: true });
      }; }
    return;
  }
  if (kind === 'accept') withUndo(list, `${what} accepted into the inventory`, accept, { reload: true });
  else if (kind === 'ignore') withUndo(list, `${what} ignored: no sync brings ${n === 1 ? 'it' : 'them'} back`, ignore);
  else withUndo([...new Set([...list, ...list.map(o => o.review.merged && byId(o.review.merged)).filter(Boolean)])], `${what} back in Pending devices`, () => restore(list));
}
/* Unmerge: a merged record leaves its device again: it waits in Pending devices, and the adapter it brought goes. */
function unmerge(list){
  for (const o of list){
    const t = byId(o.review.merged);
    if (t && t.nics){ t.nics = t.nics.filter(n => n.merged !== o.name); if (!t.nics.length) delete t.nics; }
    if (t && t.accessories){ t.accessories = t.accessories.filter(a => lc(a.seenAs) !== lc(o.name)); if (!t.accessories.length) delete t.accessories; }
    /* What the merge gave the device goes back: the fields it filled, while they still have the record's value, and the
       relations it moved, while they still end at the device. */
    if (t) for (const k of String(o.review.filled || '').split(',').filter(Boolean)) if (t[k] === o[k]){
      /* The user is the person by id (uid) behind a getter: it is cleared there, the getter stays. */
      if (k === 'user') t.uid = null; else delete t[k];
      if (t.src && o.src && t.src[k] === o.src[k]) delete t.src[k];
    }
    if (t) for (const m of String(o.review.moved || '').split(',').filter(Boolean)){
      const i = m.lastIndexOf(':'), r = rels.find(x => String(x.id) === m.slice(0, i)), ends = m.slice(i + 1);
      if (!r) continue;
      if (ends.includes('f') && r.from === t.id) r.from = o.id;
      if (ends.includes('t') && r.to === t.id) r.to = o.id;
    }
    /* The print queues the merge moved to the device come back. */
    const qs = String(o.review.queues || '').split('\n').filter(Boolean);
    if (t && qs.length && Array.isArray(t.queues)){ t.queues = t.queues.filter(k => !qs.includes(k)); if (!t.queues.length) delete t.queues; o.queues = qs; }
    o.review = { src: o.review.src, at: o.review.at }; delete o.excluded;
    hist(o, now(), `Unmerged from ${t ? t.name : 'its device'} by ${who()}: pending`);
    if (t) hist(t, now(), `${o.name} unmerged from this device by ${who()}`);
  }
}
document.addEventListener('click', e => {
  const b = evEl(e).closest && evEl(e).closest('[data-unmerge]'); if (!b) return;
  const o = REVIEW.find(x => x.id === b.dataset.unmerge); if (!o || !o.review || !o.review.merged) return;
  const t = byId(o.review.merged);
  withUndo([o, ...(t ? [t] : [])], `${o.name} unmerged: pending`, () => unmerge([o]));
});
/* Resolving a probable duplicate: the record and the device it most likely is, side by side, and what it is.
   - dock: a docking station's or USB adapter's record: an attachment of the device, by its MAC address (Merge)
   - desk: a shared dock at a desk: a device of its own, not flagged again
   - same: the same device, renamed or set up again: it fills the device's empty fields (Merge)
   - obsolete: gone: retired and excluded from the syncs (ignored, when it still waits in Pending devices)
   - notdup: a device of its own: never flagged as a duplicate again (notTwin; Check again on its page undoes it) */
const RESOLVE = [
  ['dock', 'Docking station or USB adapter of this device', 'Added to the attachments of the device with its MAC address; the record is kept as ignored, so no sync brings it back.'],
  ['desk', 'Docking station at a desk, shared', 'Kept as a device of its own (Other, described as a docking station), so it can have a location; not flagged again.'],
  ['same', 'The same device, renamed or set up again', 'It fills the fields the device has empty and is kept as ignored.'],
  ['obsolete', 'Obsolete, gone', 'Retired and excluded from the syncs, with this in its history.'],
  ['notdup', 'Not a duplicate', 'A device of its own: it is not flagged again.'],
];
/* The device a record stands for: by serial number or name in the inventory, else the device of its DNS name's first
   part, also while that one still waits in Pending devices. */
export const dupOf = o => mergeTarget(o) || twinOf(o);
/* Does the RESOLVE way kind for each record and the device it most likely is (dupOf): merges it, keeps it as a shared
   dock, marks it as no duplicate, or makes it obsolete (retired and excluded, or ignored while still in Pending devices). */
function resolve(kind, list){
  /* Two inventory devices that point at each other are one pair: the second of them is the device kept, not merged too. */
  const pairs = [], from = new Set(), into = new Set();
  for (const o of list){ const t = dupOf(o); if (!t || into.has(o) || from.has(t)) continue; pairs.push([o, t]); from.add(o); into.add(t); }
  if (!pairs.length) return;
  const n = pairs.length, what = n === 1 ? pairs[0][0].name : `${n} records`;
  if (kind === 'dock' || kind === 'same'){ withUndo([...new Set(pairs.flat())], `${what} merged into ${n === 1 ? pairs[0][1].name : 'their devices'}`, () => merge(pairs, kind)); return; }
  /* A shared dock at a desk: a device of its own, in the inventory, described as a docking station. */
  if (kind === 'desk'){
    const os = pairs.map(([o]) => o);
    withUndo(os, `${what} kept as ${n === 1 ? 'a docking station' : 'docking stations'}`, () => {
      for (const [o, t] of pairs){
        o.notTwin = true; o.type = 'other'; if (!o.purpose) o.purpose = 'Docking station';
        if (o.review && !o.review.ignored) accept([o]);
        hist(o, now(), `Kept as a shared docking station, not a second record of ${t.name}, by ${who()}`);
      }
    });
    return;
  }
  if (kind === 'notdup'){
    withUndo(pairs.map(([o]) => o), `${what} marked as no duplicate`, () => { for (const [o, t] of pairs){ o.notTwin = true; hist(o, now(), `Marked as not a duplicate of ${t.name} by ${who()}`); } });
    return;
  }
  /* Devices stacked on one that leaves its rack come out with it (unplace): they are put back by Undo too. */
  const onTop = objs.filter(x => pairs.some(([o]) => x.ontop === o.id));
  withUndo([...pairs.map(([o]) => o), ...onTop], `${what} ${n === 1 ? 'is' : 'are'} obsolete: ${objs.includes(pairs[0][0]) ? 'retired and excluded' : 'ignored'}`, () => {
    for (const [o, t] of pairs){
      if (o.review){ o.review = { ...o.review, ignored: now() }; o.excluded = true; }
      else { if (o.rack) unplace(o); o.status = 'retired'; o.excluded = true; }
      hist(o, now(), `Obsolete, a second record of ${t.name}: ${o.review ? 'ignored' : 'retired and excluded from the syncs'} by ${who()}`);
    }
  });
}
/* Where each source last saw a device, for the comparison. */
const seenBy = o => {
  return [['Lansweeper', o.feed && (o.feed.scanned || o.feed.seen)], ['AD', o.ad && o.ad.logon], ...graphSeen(o.graph), ['Defender', o.defender && o.defender.lastSeen]]
    .filter(([, v]) => v).map(([k, v]) => `${k} ${dayText(String(v).slice(0, 10))}`).join(' · ');
};
/* The Resolve dialog for probable duplicates (admin only): one record beside its device with the differing fields
   marked, or a list for several, and the RESOLVE ways to pick from. Resolve passes the choice to reviewDo. */
export function resolveModal(list){
  list = list.filter(o => dupOf(o));
  if (!list.length || !isAdmin()) return;
  const one = list.length === 1, o = list[0], t = dupOf(o);
  /* A dock's record: named by a DNS name, or a computer's of its own name (its dock or USB adapter, name-twin.js). */
  const dns = list.every(x => !(x.review && x.review.vm) && twinOf(x) && (lc(x.name) !== lc(dupOf(x).name) || TWIN_COMPUTERS.includes(dupOf(x).type)));
  /** @type {[string, (x: any) => any][]} */
  const rows = [['Name', x => x.name], ['Serial number', x => x.serial], ['Model', x => x.model], ['IP address', x => x.ip], ['MAC address', x => x.mac], ['User', x => x.user],
    ['Operating system', x => x.os], ['Seen by', seenBy], ['Where', x => x.review ? (x.review.ignored ? 'Ignored' : 'Pending') : x.status === 'retired' ? 'Retired' : 'Inventory']];
  const table = one ? html`<table class="dup-cmp"><thead><tr><th></th><th>This record</th><th>Most likely the device</th></tr></thead><tbody>${rows.map(([l, f]) => {
    const a = String(f(o) || ''), b = String(f(t) || '');
    return html`<tr${l !== 'Where' && l !== 'Seen by' && a && b && a.toLowerCase() !== b.toLowerCase() ? html` class="dup-diff"` : ''}><th>${l}</th><td>${a || '-'}</td><td>${b || '-'}</td></tr>`;
  })}</tbody></table>`
    : html`<ul class="dup-list">${list.slice(0, 12).map(x => html`<li><b>${x.name}</b> → ${dupOf(x).name}</li>`)}${list.length > 12 ? html`<li>and ${list.length - 12} more</li>` : ''}</ul>`;
  const def = dns ? 'dock' : 'same';
  modal(html`<div class="mh">${one ? `Resolve ${o.name}` : `Resolve ${list.length} duplicates`}</div><div class="mb">
    <p class="note">${one ? html`Most likely a second record of <b>${t.name}</b>. What is it?` : 'Each is most likely a second record of the device after the arrow. What are they?'}</p>${table}
    <div class="dup-ways" role="radiogroup" aria-label="What it is">${RESOLVE.map(([k, l, d]) => html`<label class="dup-way"><input type="radio" name="dupWay" value="${k}" ${k === def ? 'checked' : ''}><span><b>${l}</b><span class="muted">${d}</span></span></label>`)}</div></div>
    <div class="mf"><button id="dupCancel">Cancel</button><button id="dupOk" class="primary">Resolve</button></div>`);
  document.getElementById('dupCancel').onclick = closeModal;
  /* The button says what the choice does. */
  const okText = k => ({ dock: 'Add as attachment', desk: 'Keep as dock', same: 'Merge', obsolete: list.every(x => x.review) ? 'Ignore' : 'Retire', notdup: 'Keep both' })[k];
  const ok = document.getElementById('dupOk');
  const label = () => { ok.textContent = okText($('[name=dupWay]:checked').value); };
  $$('[name=dupWay]').forEach(r => r.onchange = label); label();
  ok.onclick = () => { const k = $('[name=dupWay]:checked').value; closeModal(); reviewDo(k, list); };
}
/* A waiting record that is most likely a second record of a device here: the device (its page says it in one banner,
   with Merge as the way to go, instead of a Pending banner and a duplicate banner side by side). */
export function pendingDupOf(o){
  if (!o || !o.review || o.review.ignored) return null;
  const t = mergeTarget(o), tw = twinOf(o);
  return t && (!tw || tw === t) ? t : null;
}
/* What the record and the device have in common: same name, IP and MAC address, no serial number. */
function sameFacts(o, t){
  const same = [lc(o.name) === lc(t.name) ? 'name' : '', o.ip && o.ip === t.ip ? 'IP' : '', o.mac && lc(o.mac) === lc(t.mac) ? 'MAC address' : ''].filter(Boolean);
  const s = same.length > 1 ? `${same.slice(0, -1).join(', ')} and ${same[same.length - 1]}` : same[0] || '';
  const serial = realSerial(o.serial) ? (realSerial(t.serial) === realSerial(o.serial) ? 'same serial number' : '') : 'no serial number';
  return [s && `same ${s === 'IP' ? 'IP address' : s}`, serial].filter(Boolean).join(', ');
}
function dupBanner(o, t, edit){
  const tw = twinOf(o), facts = sameFacts(o, t), reason = waitReason(o).text, cut = reason.indexOf(': ');
  const why = o.review.vm ? `the hypervisor's record of it, as Lansweeper lists a virtual machine twice${facts ? ` (${facts})` : ''}`
    : tw === t ? twinWhy(o) : facts || (cut >= 0 ? reason.slice(cut + 2) : reason);
  return html`<div class="rv-banner warn"><span><b>Probably a second record of ${t.name} (${t.code})</b>: ${why}. It waits in Pending devices, not in the inventory.</span><button type="button" data-rvpage="open">Open ${t.name}</button>${edit ? html`<button type="button" data-rvpage="resolve" title="Keep both, add as a docking station, or make it obsolete">Other ways…</button><button type="button" class="primary" data-rvpage="merge" title="Folds it into ${t.name}; it is kept as ignored, so no sync brings it back">Merge into ${t.name}</button>` : ''}</div>`;
}
/* The device page of a device waiting for review says so, with the same two buttons. */
export function reviewBanner(o){
  if (!o || !o.review) return '';
  const edit = isAdmin(), src = REVIEW_SRC[o.review.src] || o.review.src;
  const dup = pendingDupOf(o);
  if (dup) return String(dupBanner(o, dup, edit));
  return String(o.review.ignored
    ? html`<div class="rv-banner off"><span>${o.review.merged && byIdOf(o.review.merged) ? html`Merged into <b>${byIdOf(o.review.merged).name}</b> and` : `Ignored: found by ${src},`} kept out of the inventory and every sync.</span>${edit ? html`<button type="button" data-rvpage="restore" title="Take it off the ignored list: it waits in Pending devices again${o.review.merged ? ', and leaves the device it was merged into' : ''}">${o.review.merged ? '↩ Unmerge' : '↩ Unignore'}</button>${o.review.merged ? '' : html`<button type="button" class="rv-yes" data-rvpage="accept" title="Unignore and take it into the inventory">✓ Accept</button>`}` : ''}</div>`
    : html`<div class="rv-banner"><span>Pending: found by ${src}, not in any list, count or cost yet. <b>${waitReason(o).text}${waitReason(o).clear ? ': it can be added' : ''}.</b></span>${edit ? html`<button type="button" class="rv-no" data-rvpage="ignore">✕ Ignore</button>${mergeTarget(o) ? html`<button type="button" data-rvpage="merge" title="Fold it into the device the inventory has; it is kept as ignored">Merge into ${mergeTarget(o).name} (${mergeTarget(o).code})</button>` : ''}<button type="button" class="rv-yes" data-rvpage="accept">✓ Accept</button>` : ''}</div>`);
}
/* Wires the buttons of the review banner on device o's page. After an accept, ignore or merge that went through, the
   next record waiting opens in the same tab. */
export function bindReviewBanner(o){
  $$('[data-rvpage]').forEach(b => b.onclick = () => {
    const k = b.dataset.rvpage;
    if (k === 'open'){ const t = pendingDupOf(o); if (t) import('./02-views.js').then(v => v.openObj(t.id)); return; }
    if (k === 'resolve'){ resolveModal([o]); return; }
    /* The next one waiting, taken before this one leaves the list: opened once this one is done, so a record after
       record is worked through without going back to the list. */
    const waiting = REVIEW.filter(x => x.review && !x.review.ignored);
    const next = ['accept', 'ignore', 'merge'].includes(k) ? waiting[waiting.indexOf(o) + 1] || waiting.find(x => x !== o) : null;
    const tab = st.tab;
    reviewDo(k, [o]);
    /* Only when it was done: a question asked first (Already in the inventory?) leaves the record where it is. */
    const done = !o.review || o.review.ignored || o.review.merged || !REVIEW.includes(o);
    if (next && done && tab === o.id) setTimeout(() => openNext(next.id), 0);
  });
}
/* Opens the next waiting record in the tab of the one just done. */
function openNext(id){
  const next = REVIEW.find(x => x.id === id);
  if (!next || !next.review || next.review.ignored) return;
  const i = st.open.indexOf(st.tab);
  if (i >= 0) st.open[i] = next.id; else st.open.push(next.id);
  const j = st.tabIds.indexOf(st.tab); if (j >= 0) st.tabIds[j] = next.id; else st.tabIds.push(next.id);
  st.tab = next.id; render();
}
/* Settings: where a source's new devices go. Straight into the inventory is the default, as in asset tools: only what
   needs a decision waits in Pending devices (a second record, an address without a name, a device not seen for long). A source
   can be set to make every new device wait. */
export function intakeRowHtml(src){
  const v = (st.intake || {})[src] === 'review' ? 'review' : 'direct';
  return String(html`<div class="lpanel-add intake-row"><label for="intake_${src}">New devices from ${REVIEW_SRC[src]}</label><select id="intake_${src}" data-intake="${src}" ${isAdmin() ? '' : 'disabled'}>
    <option value="direct" ${v === 'direct' ? 'selected' : ''}>Add to the inventory (recommended)</option><option value="review" ${v === 'review' ? 'selected' : ''}>Wait in Pending devices until someone adds them</option></select>
    <span class="muted intake-note">${v === 'direct' ? 'Only unclear ones wait: a possible duplicate, an address without a name, or one not seen for 90 days.' : 'Every new device waits in Pending devices.'}</span></div>`);
}
export function bindIntakeRows(root){
  root.querySelectorAll('[data-intake]').forEach(sel => sel.onchange = () => {
    const next = { ...(st.intake || {}) };
    if (sel.value === 'review') next[sel.dataset.intake] = 'review'; else delete next[sel.dataset.intake];
    st.intake = next; queueServerSave();
    const note = sel.parentElement && sel.parentElement.querySelector('.intake-note');
    if (note) note.textContent = sel.value === 'review' ? 'Every new device waits in Pending devices.' : 'Only unclear ones wait: a possible duplicate, an address without a name, or one not seen for 90 days.';
  });
}
