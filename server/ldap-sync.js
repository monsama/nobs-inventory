import { historyLens, noteChanges } from './sync-changes.js';
import { AD_FILL } from '../public/js/sync-map.js';
import { autoBackup } from './backup.js';
import { HttpError } from './errors.js';
import { freeUserId, loadState, saveState, intakeOf, newDevices } from './state.js';
import { audit } from './db.js';
import { ldapListComputers, ldapListPrinters, ldapListUsers } from './ldap.js';
import { adQueueEntry, printerDevice, printerIndex } from '../public/js/printers.js';
import { fillField, mappedRoom, noteValue, officeLocations, pickOf } from './fill.js';
import { stamp, typeFor, typesByOs } from './feed.js';
import { settleWaiting } from './settle.js';
import { roomFor } from '../public/js/room-name.js';
import { applyGroupRole, groupsOf } from '../public/js/group-roles.js';
import { exactKeys, loginCore, mergeSamePeople } from '../public/js/people-match.js';

/* AD's other logins (sAMAccountName, UPN) kept as aliases of a directory record, so Lansweeper and Entra find the person by
   either, whatever the sign-in uses. true when that changed u. */
function keepLogins(u, p) {
  const before = JSON.stringify(u.aliases || []);
  const others = [p.sam, p.upn].filter(v => v && loginCore(v) !== loginCore(u.login));
  const list = [...new Set([...(u.aliases || []), ...others])].slice(0, 20);
  if (list.length) u.aliases = list; else delete u.aliases;
  return JSON.stringify(u.aliases || []) !== before;
}
/* Brings the users in line with the directory. Users are added and updated from it, their role follows the
   admin group, and users who are gone from it are deactivated, never deleted, so their devices keep their owner. */
/* dryRun: read and worked out, nothing saved, no backup, no sign-in changed (Preview sync). */
export async function syncLdapUsers(db, config, { dryRun = false } = {}) {
  const people = await ldapListUsers(config);   /* the members of the sign-in group, with admin set for the admin group */
  /* The computers' groups: a directory that will not list computers does not stop the user sync. Everything is read from
     the directory before the inventory is loaded, so a save made on the page meanwhile is not overwritten. */
  let computers = null, computerError = null;
  if (config.computerGroups !== 'off') { try { computers = await ldapListComputers(config); } catch (e) { computerError = e.message; } }
  /* The print queues the print servers published: where each printer is, as set on the server. A directory without
     them (or that refuses them) leaves the printers as they are. */
  let queues = null;
  if (computers) { try { queues = await ldapListPrinters(config); } catch { queues = null; } }
  const s = loadState(db);
  const idsBefore = new Set(s.objs.map(o => o.id));
  /* Nobody at all is most likely a wrong search base or group, or a directory that answered badly: nobody is switched
     off for it, as no computer account at all leaves the devices as they are. */
  if (!people.length && s.users.some(u => u.source === 'ldap' && u.active !== false)) {
    throw new HttpError(502, 'The directory named nobody in the sign-in group, so nobody was switched off. Check the search base and the group.');
  }
  const wanted = new Set(people.map(p => p.login.toLowerCase()));
  const counts = { created: 0, updated: 0, deactivated: 0, people: people.length };
  const linked = [];
  for (const p of people) {
    /* The same person by any of their logins (without a domain): AD's login, sAMAccountName or UPN against a record's
       login, Entra UPN or aliases. A directory account is only found by its own login; one found otherwise is a record a
       sync or a person made. */
    const keys = [p.login, p.sam, p.upn].map(loginCore).filter(Boolean);
    const u = s.users.find(x => x.login && loginCore(x.login) === loginCore(p.login))
      || s.users.find(x => x.source !== 'ldap' && keys.some(k => exactKeys(x).has(k)));
    /* The admin group makes admins. Anyone else has no access (none) until an admin gives them the viewer role, which
       the sync keeps; an admin who left the admin group has none again. */
    const role = p.admin ? 'admin' : u && u.role === 'viewer' ? 'viewer' : 'none';
    if (!u) {
      s.users.push({ id: freeUserId(s.users, 'ldap-' + p.login.toLowerCase()), login: p.login, name: p.name, ...(p.dept ? { dept: p.dept } : {}), groups: p.groups, source: 'ldap', active: true, role, ...profileOf(p) });
      counts.created++;
    } else if (u.source === 'lansweeper' || u.source === 'entra') {
      /* A person Lansweeper (or Entra) named by this login: the same person, now from the directory. Kept as the same record, so
         devices assigned to them stay theirs. One an admin switched off stays off, and a password set for them here is
         removed after the save: from now on the directory checks it. */
      /* A department Lansweeper gave stays while the directory has none, noted as Lansweeper's. */
      const keepDept = !p.dept && u.source === 'lansweeper' && u.dept;
      Object.assign(u, { login: p.login, name: p.name, dept: keepDept ? u.dept : deptOf(u, p), groups: p.groups, role, source: 'ldap' });
      if (keepDept) u.deptFrom = 'lansweeper';
      const pr = profileNext(u, p); if (pr) u.profile = pr; else delete u.profile;
      if (p.dept) delete u.deptFrom;
      linked.push(u.id);
    } else if (u.source === 'ldap') {
      const next = { name: p.name, dept: deptOf(u, p), groups: p.groups, role, profile: profileNext(u, p) };
      if (p.dept) delete u.deptFrom;
      const changed = u.syncOff || Object.keys(next).some(k => JSON.stringify(u[k]) !== JSON.stringify(next[k]));
      Object.assign(u, next);
      if (!u.profile) delete u.profile;
      /* Back in the group: active again, but only when the sync was the one that switched the account off, never an admin. */
      if (u.syncOff) { u.active = true; delete u.syncOff; delete u.leftAt; delete u.leftBy; }
      if (changed) counts.updated++;
    }
    // A local account with the same login is left alone; it is not taken over by the directory.
    const me = s.users.find(x => x.source === 'ldap' && x.login && loginCore(x.login) === loginCore(p.login));
    if (me && keepLogins(me, p)) counts.updated++;
  }
  /* Records a sync made for someone the directory now names by another login (a Lansweeper record by sAMAccountName,
     an Entra one by UPN) are merged into the directory's. */
  const merged = mergeSamePeople(s, stamp(new Date()));
  if (merged) counts.merged = merged;
  /* Roles from groups (public/js/group-roles.js): the directory's groups, and the Entra groups the last Microsoft
     sign-in named, give a role and sites; one a rule gave goes when no rule matches any more. */
  for (const p of people) {
    const u = s.users.find(x => x.source === 'ldap' && x.login && x.login.toLowerCase() === p.login.toLowerCase());
    if (!u) continue;
    if (JSON.stringify(u.groupDns || []) !== JSON.stringify(p.groupDns || [])) { if ((p.groupDns || []).length) u.groupDns = p.groupDns; else delete u.groupDns; }
    if (!p.admin && applyGroupRole(u, s.groupRoles, groupsOf(u, p.groups, p.groupDns))) counts.updated++;
  }
  for (const u of s.users) {
    if (u.source === 'ldap' && u.active !== false && !wanted.has((u.login || '').toLowerCase())) { u.active = false; u.syncOff = true; u.leftAt = new Date().toISOString(); delete u.leftBy; counts.deactivated++; }
  }
  /* No computer account at all is most likely a wrong search base: the groups on the devices are left as they are. */
  if (computerError) counts.computerError = computerError;
  else if (computers && computers.length) {
    const lens = historyLens(s);
    const locsBefore = (s.locs || []).length;
    const shortWas = JSON.stringify(s.adShort ?? null);
    counts.computers = applyComputers(s, computers, new Date(), queues);
    /* A PC Lansweeper added without its role whose system AD names a server is one (typesByOs). */
    { const sv = typesByOs(s, stamp(new Date())); if (sv) counts.retyped = sv; }
    /* A short read is said under Health (and its end too): kept even when nothing else changed. */
    if (JSON.stringify(s.adShort ?? null) !== shortWas) counts.listChanged = true;
    if (s.adShort) counts.adShort = `${s.adShort.n} of ${s.adShort.of}`;
    if ((s.locs || []).length > locsBefore){ counts.rooms = s.locs.length - locsBefore; counts.listChanged = true; }
    noteChanges(s, 'ad', lens);
    /* Devices without a location take their user's office, when Settings → Locations says so. */
    const office = officeLocations(s, stamp(new Date()));
    if (office) { counts.office = office; counts.computers += office; }
    Object.assign(counts, listAdUnmatched(s, computers));
    const added = intakeFromAd(s);
    if (added.review) counts.review = added.review;
    if (added.direct) counts.added = added.direct;
    if (added.review || added.direct) counts.listChanged = true;
  }
  else if (computers) counts.computerError = 'No computer accounts were found in the computers search base.';
  if (!s.users.some(u => u.role === 'admin' && u.active !== false)) {
    throw new HttpError(400, 'The sync would leave no active admin, so nothing was changed. Check the admin group.');
  }
  /* A sync that changes no user saves nothing and takes no backup; one that changes users is backed up first. */
  if (linked.length) counts.linked = linked.length;
  { const settled = settleWaiting(s, stamp(new Date())); if (settled) { counts.settled = settled; counts.listChanged = true; } }
  const listChanged = counts.listChanged; delete counts.listChanged;
  { const nw = newDevices(s, idsBefore); if (nw.length) counts.newDevices = nw; }
  if (dryRun) return counts;
  if (counts.created || counts.updated || counts.linked || counts.merged || counts.deactivated || counts.computers || counts.retyped || listChanged) { autoBackup(db, 'before an LDAP sync', { daily: true }); saveState(db, s); }
  for (const id of linked) db.prepare('DELETE FROM credentials WHERE user_id = ?').run(id);
  audit(db, null, 'ldap sync: ' + JSON.stringify(counts));
  return counts;
}

/* The directory's department; when it has none, the one Entra gave (deptFrom 'entra') stays. */
const deptOf = (u, p) => p.dept || (['entra', 'lansweeper'].includes(u.deptFrom) ? u.dept : '') || '';
/* Title, phones, office, manager and e-mail from the directory: they replace what Entra gave. */
const profileOf = p => p.profile && Object.keys(p.profile).length ? { profile: { ...p.profile, from: 'ldap' } } : {};
/* A directory entry with none of them keeps what Entra gave, so the two syncs do not take it away from each other. */
const profileNext = (u, p) => profileOf(p).profile || (u.profile && u.profile.from === 'entra' ? u.profile : undefined);

/* Each device gets the groups of the computer account of the same name (its name, or the first part of its DNS name, when
   no device has the account's own name) as
   adGroups, and is marked as being in Active Directory (inAd), with the account's last logon and creation day (o.ad).
   Its operating system and domain fill empty fields, as fill.js rules, unless Settings turned that off. A device with no
   account, or whose account is in no group, has no groups. Returns how many devices changed. */
/* queues: the print queues published in AD (ldapListPrinters), or null. A printer device gets the location of its queue
   as AD's location, the same way a computer gets its account's: a room of that name or mapped to one, else offered in
   Settings → Locations. */
export function applyComputers(s, computers, now = new Date(), queues = null) {
  const at = stamp(now);
  /* The location texts AD gives now: a text still given to some account was not renamed (autoRoom). */
  const saidNow = new Set([...computers.map(c => low(c && c.location)), ...(queues || []).map(q => low(q && q.location))].filter(Boolean));
  /* Only a print server's queues count: those a computer account with a server system published. A workstation can
     share and publish a printer too, with any location; it does not place the printers. */
  const servers = new Set(computers.filter(c => c && /server/i.test(c.os || '')).flatMap(c => [low(c.name), low(String(c.dns || '').split('.')[0])]).filter(Boolean));
  if (queues) queues = queues.filter(q => q && servers.has(low(q.server).split('.')[0]));
  const queueOf = queuesOnPrinters(s, queues);
  /* Every queue AD has, for Devices → Print queues (where one no printer was found for is linked to its printer by hand). */
  if (queues) s.adPrintQueues = queues.map(q => ({ name: q.name, server: q.server, port: q.port, ...(q.driver ? { driver: q.driver } : {}), ...(q.location ? { location: q.location } : {}), ...(q.comment ? { comment: q.comment } : {}), ...(q.share && q.share !== q.name ? { share: q.share } : {}) }))
    .sort((a, b) => a.name.localeCompare(b.name)).slice(0, 2000);
  const byName = new Map();
  for (const c of computers) {
    for (const k of [c.name, c.dns, String(c.dns || '').split('.')[0]]) if (k && !byName.has(k.toLowerCase())) byName.set(k.toLowerCase(), c);
  }
  /* A device named as the account is (PC-NB35) is the account's own; another named by its DNS name (pc-nb35.corp.example,
     often a second record a docking station's network adapter left in Lansweeper) is not given it as well. */
  const named = new Set(s.objs.filter(o => o.status !== 'retired' && o.name).map(o => low(o.name)));
  /* A device tied to an account by the account's id (objectGUID, o.adGuid) is found by it whatever either is named now:
     a computer renamed in AD stays one device. An account another device is tied to is that device's, not a namesake's. */
  const byGuid = new Map(computers.filter(c => c && c.guid).map(c => [c.guid, c]));
  const guidTaken = new Set(s.objs.filter(o => o.status !== 'retired' && o.adGuid).map(o => o.adGuid));
  const byNameOf = o => { const key = String(o.name).toLowerCase(); const c = byName.get(key) || byName.get(key.split('.')[0]);
    if (!c || (low(c.name) !== key && named.has(low(c.name)))) return undefined;
    return c.guid && c.guid !== o.adGuid && guidTaken.has(c.guid) ? undefined : c; };
  const accountOf = o => (o.adGuid && byGuid.get(o.adGuid)) || byNameOf(o);
  /* A read that would take the AD mark from more than half of the devices that have it (10 at least) is most likely a
     search that came back short (a base or a filter changed, a page that broke off), not half the computers deleted:
     those devices keep their mark and none is found gone; Health says so (s.adShort). */
  const inAd = s.objs.filter(o => o.status !== 'retired' && o.name && o.inAd);
  const lost = inAd.filter(o => !accountOf(o)).length;
  let short = inAd.length >= 10 && lost > inAd.length / 2;
  if (short) {
    /* Short on 7 days in a row (a week) with about as many accounts each time: that is the directory's size now (a base
       narrowed on purpose, computers really deleted), taken as it is, so the devices no longer there are found gone. */
    const day = now.toISOString().slice(0, 10), was = s.adShort, found = inAd.length - lost;
    const prev = was && Array.isArray(was.ns) ? was.ns : was ? [was.n] : [];
    const ns = was && was.day === day ? [...prev.slice(0, -1), found] : [...prev, found].slice(-7);
    const days = was && was.day === day ? (was.days || 1) : Math.min(7, (was ? (was.days || 1) : 0) + 1);
    if (days >= 7 && ns.length >= 7 && Math.min(...ns) >= Math.max(...ns) / 2 && Math.min(...ns) >= inAd.length / 4) short = false;   /* under a quarter: a base set wrong, stays aside */
    if (short) s.adShort = { day, n: found, of: inAd.length, ns, days }; else delete s.adShort;
  } else delete s.adShort;
  let n = 0;
  for (const o of s.objs) {
    if (o.status === 'retired' || !o.name) continue;
    const c = accountOf(o);
    if (short && !c && o.inAd) continue;
    /* Found by the id it was tied to before, under another name than its own: the computer was renamed in AD. */
    const renamed = !!c && !!o.adGuid && byGuid.get(o.adGuid) === c && ![c.name, c.dns, String(c.dns || '').split('.')[0]].map(low).filter(Boolean)
      .some(k => k === low(o.name) || k === low(o.name).split('.')[0]);
    const groups = c && c.groups.length ? c.groups : null;
    /* Whether the device has a computer account in Active Directory: with Graph, this tells an AD-only device apart. */
    const ad = c ? adOf(c) : null;
    let changed = false;
    if (c && c.guid && o.adGuid !== c.guid) { o.adGuid = c.guid; changed = true; }
    /* The new name, unless a person named the device, it is kept from the syncs, or another device has that name already
       (one the sync added from the renamed account before: it is merged by hand). */
    if (renamed && !o.excluded && !o.detached && pickOf(o, 'name') !== 'hand'
      && !s.objs.some(x => x !== o && x.status !== 'retired' && !(x.review && (x.review.ignored || x.review.merged)) && low(x.name) === low(c.name))) {
      (s.history[o.id] ??= []).unshift({ t: at, msg: `Active Directory: Name changed from ${o.name} to ${c.name}: the computer account was renamed` });
      o.name = c.name; changed = true;
    }
    /* The account's description fills the purpose; its location only a location the inventory knows by that name, so a
       free text never makes a new one. What AD says of each is kept beside the field (o.vals), to pick from on the page. */
    /* A printer: the location of its print queue in AD, when it has no computer account of its own. */
    const q = queueOf.get(o), locText = (c && c.location) || (q && q.location) || '';
    const loc = locText && (adLocation(s, locText) || autoRoom(s, locText, o, saidNow));
    /* The fields AD fills in: one list with Settings → Data sources (public/js/sync-map.js). */
    const from = { os: c && c.os, domain: c && c.domain, purpose: c && c.description, loc: loc || '' };
    const fields = Object.entries(AD_FILL).map(([k, label]) => [k, from[k], label]);
    const valsBefore = JSON.stringify(o.vals || null);
    /* What AD says is dated by the later of the last logon (updated only every 9 to 14 days) and the last change of the
       account (a computer writes its new operating system there after an upgrade), so a fresh value does not look old. */
    const adAsOf = c ? [c.logon, c.changed].filter(Boolean).sort().pop() || '' : '';
    for (const [k, v] of fields) noteValue(o, k, 'ad', v, adAsOf);
    if (JSON.stringify(o.vals || null) !== valsBefore) changed = true;
    /* Detached or excluded from sync, a device keeps its fields; what AD says of the account is still shown. A field a
       person picked AD for is AD's whatever the setting. */
    if ((c || q) && !o.excluded && !o.detached) {
      for (const [k, v, label] of fields) {
        if (s.fillAd === false && pickOf(o, k) !== 'ad') continue;
        if (fillField(s, o, k, v, 'ad', at, label)) changed = true;
      }
      /* "Managed by" names the internal responsible, when a contact here has that name and the device has none yet. */
      const resp = c && c.managedBy && !o.respIn && s.fillAd !== false && (s.contacts || []).find(k => k.kind === 'internal' && low(k.name) === low(c.managedBy));
      if (resp) { o.respIn = resp.id; (s.history[o.id] ??= []).unshift({ t: at, msg: `Internal responsible set to ${resp.name} (managed by, in Active Directory)` }); changed = true; }
    }
    /* The queue is kept on the printer (its name, server and location), to show and to offer its location text. */
    const queue = q ? { name: q.name, ...(q.server ? { server: q.server } : {}), ...(q.location ? { location: q.location } : {}) } : null;
    if (queues && JSON.stringify(queue) !== JSON.stringify(o.adQueue || null)) { if (queue) o.adQueue = queue; else delete o.adQueue; changed = true; }
    if (JSON.stringify(groups) === JSON.stringify(o.adGroups || null) && !!c === !!o.inAd && JSON.stringify(ad) === JSON.stringify(o.ad || null) && !changed) continue;
    if (groups) o.adGroups = groups; else delete o.adGroups;
    /* A device whose computer account is no longer in AD keeps the day it went (adGone), so it can be listed as gone from
       Active Directory; back in AD, the mark goes. */
    if (c && o.adGone) { delete o.adGone; (s.history[o.id] ??= []).unshift({ t: at, msg: 'Back in Active Directory' }); }
    if (!c && o.inAd) { o.adGone = now.toISOString().slice(0, 10); (s.history[o.id] ??= []).unshift({ t: at, msg: 'Gone from Active Directory: its computer account is no longer there' }); }
    if (c) o.inAd = true; else delete o.inAd;
    if (ad) o.ad = ad; else delete o.ad;
    n++;
  }
  return n;
}
const low = v => String(v || '').trim().toLowerCase();
/* The print queues of AD on the printer devices they stand for (printers.js: by the address or host name of the port,
   else by the name), one per printer, a queue with a location before one without. Virtual queues (PDF, XPS) are none. */
export function queuesOnPrinters(s, queues) {
  const out = new Map(), ix = printerIndex(s.objs, s.rels || [], queues);
  for (const q of queues || []) {
    const p = adQueueEntry(q);
    if (!p) continue;
    const d = printerDevice(p, null, s.objs, s.rels || [], ix);
    if (!d) continue;
    const had = out.get(d);
    if (!had || (!had.location && q.location)) out.set(d, q);
  }
  return out;
}
/* What AD says of a computer account, kept on its device: last logon, creation day, who manages it, its location as
   written there and what it runs (from its service principal names). */
/* The room an AD location text stands for: a room of that name, or the room it is mapped to (Settings → Locations).
   A text that names no room here gives none: free text never makes a location. */
export const adLocation = (s, text) => mappedRoom(s, text);
/* With Settings → Locations → "Rooms from AD's location" set to a site, a location text of AD that names no room yet
   becomes a room in that site (and the text is mapped to it), as AD's location is kept by hand there. Lansweeper's free
   text never does. At most 2000 locations in all. */
export function autoRoom(s, text, o = null, saidNow = null){
  const site = s.adLocAuto, key = String(text || '').trim();
  if (!site || !(s.sites || []).includes(site)) return '';
  /* Renamed in AD: the device's old text was mapped to the room it is in, so the new text goes to that room too (no
     second room). Renaming the room after it is offered in Settings → Locations. Only a rename: no account still gives
     the old text (else this device moved), no device elsewhere gave the new one already, and the device follows AD. */
  const was = o && o.ad && o.ad.location;
  const renamed = was && low(was) !== low(key) && o.loc && (s.locs || []).includes(o.loc) && adLocation(s, was) === o.loc
    && !o.excluded && !o.detached && (!saidNow || !saidNow.has(low(was)))
    && !(s.objs || []).some(x => x !== o && x.ad && low(x.ad.location) === low(key) && x.loc && x.loc !== o.loc);
  if (renamed){
    const map = s.locMap || {};
    if (!(key in map) && Object.keys(map).length >= 1000) return '';
    s.locMap = { ...map, [key]: o.loc };
    return o.loc;
  }
  const made = roomFor(site, key);
  if (!made) return '';
  s.locs ??= [];
  /* A room of that name in another case is the same room. */
  const room = s.locs.find(l => l.toLowerCase() === made.toLowerCase()) || made;
  /* Within what a saved inventory may hold: 2000 locations, 1000 mapped texts. */
  const map = s.locMap || {};
  if (!(key in map) && Object.keys(map).length >= 1000) return '';
  if (!s.locs.includes(room)){ if (s.locs.length >= 2000) return ''; s.locs.push(room); }
  s.locMap = { ...map, [key]: room };
  return room;
}
function adOf(c) {
  const ad = { ...(c.logon ? { logon: c.logon } : {}), ...(c.created ? { created: c.created } : {}), ...(c.pwdSet ? { pwdSet: c.pwdSet } : {}), ...(c.managedBy ? { managedBy: c.managedBy } : {}),
    ...(c.location ? { location: c.location } : {}), ...(c.description ? { description: c.description } : {}), ...(c.services && c.services.length ? { services: c.services } : {}) };
  return Object.keys(ad).length ? ad : null;
}
/* The computer accounts no device here stands for (by name, or the first part of the DNS name; retired devices count,
   so they are not offered again), as s.adUnmatched for intakeFromAd. A disabled account is not offered.
   Returns { adUnmatched, adDisabled }. */
export function listAdUnmatched(s, computers) {
  const known = new Set(), guids = new Set(s.objs.map(o => o.adGuid).filter(Boolean));
  for (const o of s.objs) if (o.name) { known.add(low(o.name)); known.add(low(o.name).split('.')[0]); }
  const list = [], seen = new Set();
  let disabled = 0;
  for (const c of computers) {
    const keys = [c.name, c.dns, String(c.dns || '').split('.')[0]].map(low).filter(Boolean);
    /* An account a device is tied to by its id is that device, whatever it is named now. */
    if (keys.some(k => known.has(k)) || (c.guid && guids.has(c.guid)) || seen.has(low(c.name))) continue;
    if (c.disabled) { disabled++; continue; }
    seen.add(low(c.name));
    list.push({ id: low(c.name), name: c.name, ...(c.dns ? { dns: c.dns } : {}), ...(c.os ? { os: c.os } : {}), ...(c.domain ? { domain: c.domain } : {}),
      ...(c.logon ? { logon: c.logon } : {}), ...(c.created ? { created: c.created } : {}), ...(c.pwdSet ? { pwdSet: c.pwdSet } : {}), ...(c.ou ? { ou: c.ou } : {}), ...(c.groups && c.groups.length ? { groups: c.groups } : {}),
      ...Object.fromEntries(['description', 'managedBy', 'location'].filter(k => c[k]).map(k => [k, c[k]])), ...(c.services && c.services.length ? { services: c.services } : {}), ...(c.guid ? { guid: c.guid } : {}) });
  }
  s.adUnmatched = list.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 2000);
  return { adUnmatched: list.length, adDisabled: disabled };
}
/* The type of a computer account: the type rules on its name (NB-… a notebook), a server by its operating system,
   any other Windows computer a PC. */
export function adType(s, d) {
  const server = /server/i.test(d.os || '');
  const t = typeFor(s, '', '', server ? 'server' : d.os ? 'workstation' : '', d.name, '');
  return t === 'other' && /windows/i.test(d.os || '') ? (server ? 'server' : 'pc') : t;
}
/* Adds devices from the list of computer accounts the inventory does not have. Each gets the next code, its type from
   the rules, its operating system and domain (marked as from AD, so Lansweeper and Intune can replace them), and what
   AD says of the account; the sync keeps that up to date from then on. */
/* A computer account with no logon for this many days (or none at all) is likely gone: it always waits in Pending devices. */
export const AD_STALE_DAYS = 90;
const adStale = (d, now) => !d.logon || (now - Date.parse(d.logon + 'T00:00:00Z')) / 864e5 > AD_STALE_DAYS;
/* The computer accounts the sync found and the inventory does not have become devices: pending, or straight
   in when Settings says so (a stale account still waits). The list is used up. */
export function intakeFromAd(s, now = new Date()) {
  const list = s.adUnmatched || [], direct = intakeOf(s, 'ad') === 'direct';
  const live = new Set(list.filter(d => direct && !adStale(d, now)).map(d => d.id));
  const n = addFromAd(s, list.filter(d => live.has(d.id)).map(d => d.id), 'the directory sync', now).length;
  const m = addFromAd(s, 'all', 'the directory sync', now, { review: true }).length;
  s.adUnmatched = [];
  return { direct: n, review: m };
}
/* ids are computer accounts from s.adUnmatched (without case), or 'all'; who is named in the history; review: true puts
   them in Pending devices. A name the inventory has already is skipped. Each gets the next free code and id and leaves the
   list. Returns the ids added. */
export function addFromAd(s, ids, who, now = new Date(), { review = false } = {}) {
  const at = stamp(now), want = ids === 'all' ? null : new Set(ids.map(low));
  const list = (s.adUnmatched || []).filter(d => !want || want.has(d.id));
  const names = new Set(s.objs.map(o => low(o.name)).filter(Boolean)), codes = new Set(s.objs.map(o => o.code)), ids2 = new Set(s.objs.map(o => o.id));
  const added = [];
  for (const d of list) {
    /* The list is from the last sync: a device the inventory got since (from Lansweeper or Graph) is not added twice. */
    if (!d.name || names.has(low(d.name))) continue;
    names.add(low(d.name));
    /* The next free code and id: one taken by hand (or an older counter) is passed over. */
    do { s.codeN = (s.codeN || 0) + 1; } while (codes.has('INV-' + String(s.codeN).padStart(4, '0')));
    do { s.seq = (s.seq || 100) + 1; } while (ids2.has('o' + s.seq));
    codes.add('INV-' + String(s.codeN).padStart(4, '0')); ids2.add('o' + s.seq);
    const src = { name: 'ad', ...(d.os ? { os: 'ad' } : {}), ...(d.domain ? { domain: 'ad' } : {}), ...(d.description ? { purpose: 'ad' } : {}) };
    const o = { id: 'o' + s.seq, code: 'INV-' + String(s.codeN).padStart(4, '0'), type: adType(s, d), name: d.name, serial: '', status: 'active',
      loc: '', feed: null, ...(d.os ? { os: d.os } : {}), ...(d.domain ? { domain: d.domain } : {}), ...(d.description ? { purpose: d.description } : {}), ...(Object.keys(src).length ? { src } : {}),
      inAd: true, ...(adOf(d) ? { ad: adOf(d) } : {}), ...(d.guid ? { adGuid: d.guid } : {}),
      ...(d.groups ? { adGroups: d.groups } : {}), ...(review ? { review: { src: 'ad', at } } : { added: now.toISOString() }) };
    s.objs.push(o);
    (s.history[o.id] ??= []).unshift({ t: at, msg: review ? 'Found in Active Directory: pending' : `Added from Active Directory by ${who}` });
    added.push(o.id);
  }
  const done = new Set(list.map(d => d.id));
  s.adUnmatched = (s.adUnmatched || []).filter(d => !done.has(d.id));
  return added;
}
/* The name the tests and older callers know. */
export const applyComputerGroups = applyComputers;
