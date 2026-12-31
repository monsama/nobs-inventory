import { attachedIds } from '../public/js/follow-host.js';
import { historyLens, noteChanges } from './sync-changes.js';
import crypto from 'node:crypto';
import { isPlaceholderSerial } from '../public/js/serials.js';
import { putSoftware } from './software-changes.js';
import { HOST_KINDS, NET_GEAR, PORT_KINDS, relationProblem } from '../public/js/relations.js';
import { LS_FIELDS, LS_FILL, fieldOrder } from '../public/js/sync-map.js';
import { HttpError } from './errors.js';
import { KNOWN_TYPES, intakeOf, normalizeVirtual, newDevices } from './state.js';

/* Lansweeper merge rules, shared by the file import and the API sync.
   Name and serial number are match keys. A field moves only where the policy allows it, and a field the object
   overrides by hand stays as it was set. */
import { checkAddress } from './validate.js';
import { gatewayFits } from '../public/js/net.js';
import { loginCore, mergeSamePeople } from '../public/js/people-match.js';
import { lsWrites, mappedRoom, markSource, noteValue, pickOf, priceOf } from './fill.js';
import { parseCsv } from '../public/js/csv.js';
import { printerDevice, printerIndex, realPrinters } from '../public/js/printers.js';
import { TWIN_COMPUTERS, dnsHost, hostLike, sameNameTwin } from '../public/js/name-twin.js';
export { parseCsv };
import { ipLocationOf, prefixOf, roomForIpLocation, suggestNets } from './lsnet.js';
import { typeByRules, isServerModel } from '../public/js/type-rules.js';

/* The fields Lansweeper writes: one list with Settings → Data sources (public/js/sync-map.js). */
const FEED_FIELDS = LS_FIELDS;
/* A change to one of these by a sync is written to the device's history, with the old and the new value. Others change silently. */
const LOG_FIELDS = { ip: 'IP', mac: 'MAC', model: 'Model', os: 'Operating system', domain: 'Domain', warranty: 'Warranty end' };
import { stamp, stampTime } from '../public/js/dates.js';
import { settleWaiting } from './settle.js';
import { stockToInUse } from './stock-auto.js';
export { stamp };


/* A CSV export becomes records with the same fields the API gives. */
export function recordsFromCsv(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new HttpError(400, 'The export needs a header row and at least one asset.');
  const head = rows[0].map(h => h.trim().toLowerCase());
  const col = k => head.findIndex(h => h === k || h.replace(/\s/g, '') === k);
  if (col('assetname') < 0 && col('name') < 0 && col('serial') < 0) throw new HttpError(400, 'The export needs an AssetName or Serial column.');
  const pick = (r, k) => { const i = col(k); return i >= 0 ? (r[i] || '').trim() : ''; };
  return rows.slice(1).map(r => ({
    name: pick(r, 'assetname') || pick(r, 'name'),
    serial: pick(r, 'serial'),
    ip: pick(r, 'ipaddress') || pick(r, 'ip'),
    mac: pick(r, 'mac'),
    os: pick(r, 'os'),
    model: pick(r, 'model'),
    location: pick(r, 'location'),
    assetType: pick(r, 'assettype'),
    ref: pick(r, 'assetid') || pick(r, 'id')
  }));
}

/* Lansweeper's own days for an asset: the last scan that worked (scanned), the last one it tried (tried) and when it first
   found it (firstSeen). Only those it sent are set, so an older push script that sends none keeps what is there. */
const scanDays = r => Object.fromEntries(['scanned', 'tried', 'firstSeen'].filter(k => r[k]).map(k => [k, r[k]]));
const FEED_TEXT = ['name', 'serial', 'ip', 'ip6', 'mac', 'os', 'model', 'location', 'assetType', 'ref', 'cpu', 'ram', 'user', 'fw', 'boot', 'disk', 'patch', 'av', 'domain',
  'mask', 'gateway', 'dns', 'dhcp', 'purchased', 'warranty', 'role', 'chassis', 'nicName', 'userDept', 'userName', 'scanned', 'tried', 'firstSeen', 'price', 'supplier', 'invoice', 'portCount', 'sfpCount'];
/* Lists joined with "; " (every antivirus product, every drive) are longer than one value. */
const LONG_TEXT = ['av', 'disk'];
/* Records pushed as JSON (scripts/Lansweeper-Push.ps1) keep only the known fields, as short text. */
export function recordsFromJson(list) {
  return list.map(raw => {
    const r = {};
    /* A field that is not text or a number (an object, a list) is left empty, not stored as "[object Object]". */
    for (const k of FEED_TEXT) r[k] = raw && raw[k] != null && typeof raw[k] !== 'object' ? String(raw[k]).trim().slice(0, LONG_TEXT.includes(k) ? 1000 : 200) : '';
    /* A link joins this object to another one: by the other object's Lansweeper ref (or its name), with a port. Two
       kinds come: attached (a monitor on its computer), hosted (a virtual machine on its host) and connected (a device
       on the switch port a switch scan sees it on alone). */
    r.links = Array.isArray(raw && raw.links) ? raw.links.filter(l => l && (l.kind === 'attached' || l.kind === 'hosted' || l.kind === 'connected')).slice(0, 50).map(l => ({
      ref: String(l && l.ref != null ? l.ref : '').trim().slice(0, 200),
      name: String(l && l.name != null ? l.name : '').trim().slice(0, 200),
      kind: l.kind,
      /* keep: the push could not tell this link this time; the one there is stays (applyLinks). */
      ...(l.keep === true ? { keep: true } : {}),
      port: String(l && l.port != null ? l.port : '').trim().slice(0, 100)
    })) : [];
    /* Installed software: null when the push did not send it, so the software already on the object stays. */
    r.software = Array.isArray(raw && raw.software) ? raw.software.slice(0, 1000).map(x => ({
      name: String(x && x.name != null ? x.name : '').trim().slice(0, 200),
      version: String(x && x.version != null ? x.version : '').trim().slice(0, 100)
    })).filter(x => x.name) : null;
    /* The printers set up on a computer, only the real ones (by USB, on the network, shared; no PDF, XPS or Fax):
       null when the push did not send them, so those already on the device stay. */
    r.printers = Array.isArray(raw && raw.printers) ? realPrinters(raw.printers) : null;
    /* The device's other network adapters (Wi-Fi next to the cable, a second network): null when not sent. */
    r.nics = Array.isArray(raw && raw.nics) ? raw.nics.slice(0, 16).map(x => {
      const t = k => String(x && x[k] != null ? x[k] : '').trim().slice(0, 120);
      return { name: t('name'), ip: t('ip'), mac: t('mac'), mask: t('mask'), gateway: t('gateway'), dhcp: t('dhcp') };
    }) : null;
    return r;
  });
}
/* The other adapters with valid addresses only, each address once, never the device's own address. */
export function cleanNics(list, mainIp) {
  const seen = new Set(mainIp ? [mainIp] : []), out = [];
  for (const n of Array.isArray(list) ? list : []) {
    const ip = checkAddress('ip', n.ip), mac = checkAddress('mac', n.mac), gw = checkAddress('ip', n.gateway);
    if (!ip.ok || !ip.value || seen.has(ip.value)) continue;
    seen.add(ip.value);
    out.push({ name: n.name || '', ip: ip.value, ...(mac.ok && mac.value ? { mac: mac.value } : {}), ...(prefixOf(n.mask) !== null ? { mask: n.mask } : {}),
      ...(gw.ok && gw.value ? { gateway: gw.value } : {}), ...(['dhcp', 'static'].includes(n.dhcp) ? { dhcp: n.dhcp } : {}) });
  }
  return out;
}

/* A date as YYYY-MM-DD, from what Lansweeper writes (2027-03-31, 2027-03-31T00:00:00, 31.03.2027); anything else is no date. */
export const dayOf = v => {
  const t = String(v || '').trim();
  /** @type {(string|null)[] | null} */
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (!m) { const d = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(t); if (d) m = [null, d[3], d[2].padStart(2, '0'), d[1].padStart(2, '0')]; }
  if (!m || +m[1] < 1990 || +m[1] > 2100 || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31) return '';
  return `${m[1]}-${m[2]}-${m[3]}`;
};

/* The person behind a device's user, from the directory Lansweeper reads. Lansweeper names the user by their login
   (tblAssets.Username, the sAMAccountName); the full name and department come from its AD users. The person is found
   by login (or, for one kept before 0.9.28, by a name that is that login), else made when a device names them. A
   person from the directory (LDAP) keeps what the directory says; one from Lansweeper gets the full name and
   department, each only while it is empty (the name while it is still the login): a name or department changed by hand
   on the page is kept, so a later change in AD reaches the person through the LDAP sync, not through Lansweeper. A
   user that is not a login (a report file can give a full name) makes a person without a login, found by name.
   The same login in two trusted domains is one person: Lansweeper's user domain is not sent. A login another account
   already has is not given twice. The devices that name the person by login are
   bound to them (uid), so the page shows the person's name and a rename moves the devices with them.
   A login is letters (umlauts too), digits and . _ @ ' -, as Active Directory allows them. */
export const LOGIN_RE = /^[\p{L}\p{N}_.@'-]{1,64}$/u;
/* Does what is said above for the records of one push or import, changing s in place. Returns how many changes it made:
   none when the feed is off or does not bring departments (policy.dept). */
function applyDepartments(s, records) {
  let n = 0;
  if (s.feedOn === false || (s.policy && s.policy.dept === false)) return n;
  const low = v => String(v || '').toLowerCase();
  if (!records.some(r => r.user && (r.userDept || r.userName))) return n;
  s.users ??= [];
  /* Lookups instead of a pass over every person and device per record; kept up to date as people are added. */
  const byLogin = new Map(), byName = new Map(), byUser = new Map();
  /* Names and logins a merge left as aliases find the person too, so a merged person is not made again. */
  /* byName: everyone, for a record that names its user by a full name. byLsName: a Lansweeper record from before logins,
     whose name is the login; the only one a login finds by name, so nobody gets another's devices by naming themself
     after a login. */
  const byLsName = new Map();
  const indexPerson = u => { if (u.login && !byLogin.has(loginCore(u.login))) byLogin.set(loginCore(u.login), u); if (!byName.has(low(u.name))) byName.set(low(u.name), u);
    if (u.source === 'lansweeper' && !u.login && !byLsName.has(low(u.name))) byLsName.set(low(u.name), u);
    if (u.entra && u.entra.upn && !byLogin.has(loginCore(u.entra.upn))) byLogin.set(loginCore(u.entra.upn), u);
    for (const a of u.aliases || []) { if (!byLogin.has(loginCore(a))) byLogin.set(loginCore(a), u); if (!byName.has(low(a))) byName.set(low(a), u); } };
  s.users.forEach(indexPerson);
  for (const o of s.objs) if (o.user) { const k = low(o.user); byUser.set(k, [...(byUser.get(k) || []), o]); }
  for (const r of records) {
    if (!r.user || (!r.userDept && !r.userName)) continue;
    const login = low(r.user), named = byUser.has(login);
    /* A user that comes with a full name is a login; one without, that is not a login (a full name, as a report file
       may give it), is a name, as before. */
    const isLogin = !!r.userName || LOGIN_RE.test(r.user);
    let p = byLogin.get(isLogin ? loginCore(r.user) : login) || (isLogin ? byLsName.get(login) || byLsName.get(loginCore(r.user)) : byName.get(login));
    if (!p && named) {
      p = { id: 'u' + crypto.randomBytes(4).toString('hex'), login: isLogin ? r.user : '', name: r.userName || r.user, dept: '', role: 'none', groups: [], source: 'lansweeper', active: true };
      s.users.push(p); indexPerson(p); n++;
    }
    if (!p) continue;
    if (p.source === 'lansweeper') {
      if (!p.login && isLogin && !byLogin.has(loginCore(r.user))) { p.login = r.user; byLogin.set(loginCore(r.user), p); n++; }
      if (r.userName && p.name !== r.userName.slice(0, 120) && low(p.name) === low(p.login || r.user)) { p.name = r.userName.slice(0, 120); n++; }
      /* Lansweeper's department goes before one Entra gave (deptFrom), never before one set in the directory or by hand. */
      if (r.userDept && (!p.dept || (p.deptFrom === 'entra' && p.dept !== r.userDept.slice(0, 120)))) { p.dept = r.userDept.slice(0, 120); delete p.deptFrom; n++; }
    }
    for (const o of byUser.get(login) || []) if (!o.uid && !o.hotdesk && low(o.user) === login) { o.uid = p.id; o.user = p.name; n++; }
  }
  return n;
}

/* Where a printer is, as its queue on a print server says (the server's printers as Lansweeper scans them, with the
   location set there): kept on the printer (o.lsQueue) and offered in Settings → Locations. Its room is Lansweeper's
   location of the printer when Lansweeper's own location of it names none, and fills the location as that would. */
function queueLocations(s, at) {
  const found = new Map(), ix = printerIndex(s.objs, s.rels || [], s.adPrintQueues);
  for (const pc of s.objs) {
    if (pc.status === 'retired' || !Array.isArray(pc.lsPrinters)) continue;
    /* A print server's queues only (a server, or a server system): a workstation's printer, with whatever location it
       was given there, does not place the printer. */
    if (pc.type !== 'server' && !/server/i.test(String(pc.os || ''))) continue;
    for (const p of pc.lsPrinters) {
      if (!p || !p.location) continue;
      const d = printerDevice(p, pc, s.objs, s.rels || [], ix);
      if (d && !found.has(d)) found.set(d, { name: p.name, server: pc.name, location: p.location });
    }
  }
  const attached = attachedIds(s.rels || []);
  let n = 0;
  for (const o of s.objs) {
    if (o.type !== 'printer' || o.status === 'retired') continue;
    const q = found.get(o) || null;
    if (JSON.stringify(q) !== JSON.stringify(o.lsQueue || null)) { if (q) o.lsQueue = q; else delete o.lsQueue; n++; }
    if (mappedRoom(s, o.feed && o.feed.location)) continue;   /* Lansweeper's own location of the printer comes first */
    const room = q ? mappedRoom(s, q.location) : '';
    if (room || !(o.feed && o.feed.location)) noteValue(o, 'loc', 'ls', room, at);
    if (!room || o.loc === room || o.excluded || o.detached || attached.has(o.id) || !lsWrites(s, o, 'loc')) continue;
    (s.history[o.id] ??= []).unshift({ t: at, msg: `Lansweeper: Location ${o.loc ? `changed from ${o.loc} to` : 'filled in:'} ${room} (its queue ${q.name} on ${q.server})` });
    o.loc = room; markSource(o, 'loc', 'ls'); n++;
  }
  return n;
}
/* The printers a push sends for a computer replace the list Lansweeper sent before (they are Lansweeper's alone: the
   page shows them, nobody types them in). A device the sync leaves alone keeps its list. */
function applyPrinters(s, pairs) {
  let n = 0;
  if (s.feedOn === false) return n;
  for (const { r, obj, linksOnly } of pairs) {
    if (linksOnly || !Array.isArray(r.printers)) continue;
    const next = r.printers;
    if (JSON.stringify(next) === JSON.stringify(obj.lsPrinters || [])) continue;
    if (next.length) obj.lsPrinters = next; else delete obj.lsPrinters;
    n++;
  }
  return n;
}

/* The software a push sends replaces what came from Lansweeper before (and Intune's); software typed in by hand is kept. */
function applySoftware(s, pairs, at, now) {
  let n = 0;
  if (s.feedOn === false) return n;
  for (const { r, obj, linksOnly } of pairs) {
    if (linksOnly) continue;
    const owned = lsWrites(s, obj, 'software');
    if (!Array.isArray(r.software) || !owned) continue;
    /* Software from Intune goes once Lansweeper sends some: one source per device, so nothing is there twice. */
    const manual = (obj.software || []).filter(x => x.src !== 'Lansweeper' && !(x.src === 'Intune' && r.software.length));
    /* Counted only when the software really changed, so an unchanged push saves nothing; what changed goes in the history. */
    if (putSoftware(s, obj, 'Lansweeper', r.software.map(x => ({ name: x.name, version: x.version })), manual, at, now)) n++;
  }
  return n;
}

/* Makes the links of the records that were merged match what Lansweeper reports: new links are added, changed ports
   are updated, and links Lansweeper no longer reports are removed. Links made by hand are never touched. */
/* What a dock's record says hangs on it, kept short: the monitors by their Lansweeper ref or name. */
const linksOf = list => list.slice(0, 50).map(l => ({ ...(l.ref != null ? { ref: String(l.ref).slice(0, 60) } : {}), ...(l.name ? { name: String(l.name).slice(0, 200) } : {}), kind: String(l.kind || '').slice(0, 30), ...(l.port ? { port: String(l.port).slice(0, 30) } : {}), ...(l.keep === true ? { keep: true } : {}) }));
const DOCK_LINKS_DAYS = 30;
/* Records waiting in Pending devices at most: more are not added until some are accepted or ignored. */
export const REVIEW_MAX = 5000;
/* Does the link matching said above for the merged pairs ({ r, obj, linksOnly }), changing s.rels in place. seen is the
   run's time stamp; a port already taken is counted in counts.portConflict. Returns how many links changed. */
function applyLinks(s, pairs, counts, seen) {
  let n = 0;
  if (s.feedOn === false) return n;
  /* The devices by Lansweeper ref and by name, once; and the links each merged device should have, removed in one pass. */
  /* A record merged into a device (a dock's DNS-named one), and a dock kept as an attachment, stand for that device:
     a monitor Lansweeper sees on the dock hangs on the device. */
  const byRef = new Map(), byName = new Map(), ids = new Map(s.objs.map(o => [o.id, o]));
  const standsFor = o => { const t = o.excluded && o.review && o.review.merged && ids.get(o.review.merged); return t && t.status !== 'retired' && !t.excluded ? t : o; };
  for (const o of s.objs) {
    const d = standsFor(o);
    if (o.feed && o.feed.ref != null && !byRef.has(String(o.feed.ref))) byRef.set(String(o.feed.ref), d);
    const k = o.name.toLowerCase(); byName.set(k, byName.has(k) && byName.get(k) !== d ? null : d);   /* null: the name is used twice */
  }
  for (const o of s.objs) for (const a of o.accessories || []) {
    if (a.ref != null && !byRef.has(String(a.ref))) byRef.set(String(a.ref), o);
    if (a.seenAs && !byName.has(a.seenAs.toLowerCase())) byName.set(a.seenAs.toLowerCase(), o);
  }
  /* A device and the dock merged into it report their links apart: the device has all of them. What the dock last
     reported is kept with it (its merged record, or its attachment), so a push that brings the device without the dock
     does not take the dock's links away. */
  /* A dock not seen for DOCK_LINKS_DAYS (the laptop undocked for good) no longer keeps its links, so they are removed
     and their ports are free again. Links kept before the day was noted count from the first push that sees them. */
  const mergedLinks = new Map();
  /* The times are written dd.mm.yyyy hh:mm (stamp): read with stampTime. One that cannot be read counts as now. */
  const fresh = at => !at || !stampTime(at) || stampTime(seen) - stampTime(at) <= DOCK_LINKS_DAYS * 864e5;
  const addMerged = (id, list, at) => { if (Array.isArray(list) && list.length && fresh(at)) mergedLinks.set(id, [...(mergedLinks.get(id) || []), ...list]); };
  for (const o of s.objs) {
    if (o.excluded && o.review && o.review.merged && o.feed) { if (o.feed.links && !o.feed.linksAt) o.feed.linksAt = seen; addMerged(o.review.merged, o.feed.links, o.feed.linksAt); }
    for (const a of o.accessories || []) { if (a.links && !a.linksAt) a.linksAt = seen; addMerged(o.id, a.links, a.linksAt); }
  }
  const wantedOf = new Map(), own = new Set();
  /* One switch port per device and push: the one its own record brings wins over a dock's (a laptop that left its dock
     plugged in at another desk); docks that disagree give none. So the link does not swap back and forth each push. */
  const ownPlug = new Set(pairs.filter(x => !x.linksOnly && Array.isArray(x.r.links) && x.r.links.some(l => l && l.kind === 'connected')).map(x => x.obj.id));
  const plugKey = l => `${l.ref || l.name}|${l.port}`;
  /* The switch port each pair brings, chosen as said above. */
  const plugOf = (r, obj, linksOnly) => {
    const list = linksOnly ? r.links : [...r.links, ...(mergedLinks.get(obj.id) || [])], plugs = list.filter(l => l && l.kind === 'connected');
    if (!plugs.length) return null;
    const mine = linksOnly ? [] : r.links.filter(l => l && l.kind === 'connected');
    return mine.length ? mine[0] : ownPlug.has(obj.id) || new Set(plugs.map(plugKey)).size > 1 ? null : plugs[0];
  };
  /* Before any port is checked: a switch port Lansweeper linked before that this push no longer brings (the device
     replaced, moved, two devices swapping ports) is let go, so the port is free for the device on it now. Only when
     the push carries switch ports at all (the switch scan worked) and the device's own record came; one kept by hand
     is never touched. What Lansweeper sees goes with the device (Sources), and goes with the link. */
  if (pairs.some(x => Array.isArray(x.r.links) && x.r.links.some(l => l && l.kind === 'connected'))) {
    const plugFor = new Map();
    for (const { r, obj, linksOnly } of pairs) {
      if (!Array.isArray(r.links) || !lsWrites(s, obj, 'links')) continue;
      const l = plugOf(r, obj, linksOnly);
      if (!linksOnly) plugFor.set(obj.id, l || plugFor.get(obj.id) || null); else if (l && !plugFor.get(obj.id)) plugFor.set(obj.id, l);
    }
    for (const [id, l] of plugFor) {
      const to = l && ((l.ref && byRef.get(String(l.ref))) || (l.name && byName.get(l.name.toLowerCase())));
      const port = l && /^\d{1,4}$/.test(l.port || '') ? +l.port : null;
      for (const x of s.rels.filter(x => x.from === id && x.kind === 'connected' && x.src === 'Lansweeper' && !(to && x.to === to.id && x.port === port))) { s.rels.splice(s.rels.indexOf(x), 1); n++; }
      const o = ids.get(id);
      if (!l && o && o.feed && o.feed.plug) { delete o.feed.plug; n++; }
    }
  }
  for (const { r, obj, linksOnly } of pairs) {
    const owned = lsWrites(s, obj, 'links');
    if (!Array.isArray(r.links) || !owned) continue;
    if (!linksOnly) own.add(obj.id);
    const wanted = wantedOf.get(obj.id) || new Set();
    wantedOf.set(obj.id, wanted);
    let list = linksOnly ? r.links : [...r.links, ...(mergedLinks.get(obj.id) || [])];
    const plugs = list.filter(l => l && l.kind === 'connected');
    if (plugs.length) {
      const mine = linksOnly ? [] : r.links.filter(l => l && l.kind === 'connected');
      const keep = mine.length ? mine.slice(0, 1) : ownPlug.has(obj.id) || new Set(plugs.map(plugKey)).size > 1 ? [] : plugs.slice(0, 1);
      list = [...list.filter(l => !(l && l.kind === 'connected')), ...keep];
    }
    for (const l of list) {
      /* keep: the push could not tell this time (a guest two hosts list, the host step failed): the links of that kind
         Lansweeper made stay as they are, and none is made. */
      if (l && l.keep) { for (const x of s.rels) if (x.from === obj.id && x.kind === l.kind && x.src === 'Lansweeper') wanted.add(x.to + '|' + x.kind); continue; }
      const to = (l.ref && byRef.get(String(l.ref))) || (l.name && byName.get(l.name.toLowerCase())) || null;
      if (!to || to === obj || to.status === 'retired' || obj.status === 'retired') continue;
      /* A switch port is a number, as one picked by hand. */
      const port = l.kind === 'connected' && /^\d{1,4}$/.test(l.port || '') ? +l.port : l.port || null;
      wanted.add(to.id + '|' + l.kind);
      /* A switch port: what Lansweeper sees is kept with the device (Sources). A device plugged in by hand stays as it
         is; a port the switch does not have is passed over; one Lansweeper made to another port or switch moves. */
      if (l.kind === 'connected') {
        const plug = { to: to.id, port: port || '' };
        if (obj.feed && JSON.stringify(obj.feed.plug || null) !== JSON.stringify(plug)) { obj.feed.plug = plug; n++; }
        if (typeof port !== 'number' || port < 1) continue;
        /* Network gear is the other end of an uplink (kept by hand), not plugged into the switch above it. */
        if ([...NET_GEAR, 'accesspoint'].includes(obj.type)) continue;
        if (s.rels.some(x => x.from === obj.id && PORT_KINDS.includes(x.kind) && x.src !== 'Lansweeper')) { counts.plugHand = (counts.plugHand || 0) + 1; continue; }
        if (to.ports > 0 && +port > to.ports + (+to.sfp || 0)) { counts.plugNoPort = (counts.plugNoPort || 0) + 1; continue; }
      }
      /* A port that another device already uses is not taken: the link is left out and counted, and the push goes on. */
      if (port != null && port !== '' && s.rels.some(x => x.to === to.id && String(x.port) === String(port) && x.from !== obj.id)){
        counts.portConflict = (counts.portConflict || 0) + 1; continue;
      }
      const existing = s.rels.find(x => x.from === obj.id && x.to === to.id && x.kind === l.kind);
      /* A link made by hand is left as it is; only links Lansweeper made get a new port. */
      if (existing) {
        if (existing.src === 'Lansweeper' && port && existing.port !== port) { existing.port = port; n++; }
        continue;
      }
      /* The same rule as for a link made by hand (relations.js): a monitor on one computer, types that fit. Lansweeper
         moving a monitor it made to another computer moves it; one attached by hand stays and the new link is counted. */
      /* A server a host scan lists as its guest is a virtual machine, when nothing said what it is yet. */
      /* Set only once the link is made (checked as the virtual machine it would then be). */
      const asGuest = l.kind === 'hosted' && obj.type === 'server' && !obj.kind && to.type === 'server' && to.kind !== 'vm';
      /* The check first, against the links without the ones Lansweeper made from it before: a host that does not fit
         leaves the old link as it is. */
      const mine = HOST_KINDS.includes(l.kind) ? s.rels.filter(x => x.from === obj.id && HOST_KINDS.includes(x.kind) && x.src === 'Lansweeper') : [];
      if (relationProblem(l.kind, asGuest ? { ...obj, kind: 'vm' } : obj, to, s.rels.filter(x => !mine.includes(x)))) { counts.linkRefused = (counts.linkRefused || 0) + 1; for (const x of mine) wanted.add(x.to + '|' + x.kind); continue; }
      if (asGuest) { obj.kind = 'vm'; ((s.history ??= {})[obj.id] ??= []).unshift({ t: seen, msg: `Lansweeper: Kind set to Virtual machine (it runs on ${to.name})` }); }
      for (const x of mine) { s.rels.splice(s.rels.indexOf(x), 1); n++; }
      /* Plugged in elsewhere now: the link Lansweeper made before goes (one link per device; none made by hand). */
      if (l.kind === 'connected') for (const x of s.rels.filter(x => x.from === obj.id && x.kind === 'connected' && x.src === 'Lansweeper')) { s.rels.splice(s.rels.indexOf(x), 1); n++; }
      s.rels.push({ id: 'r' + crypto.randomUUID(), from: obj.id, to: to.id, kind: l.kind, port, vlan: null, src: 'Lansweeper' });
      n++;
    }
  }
  if (!wantedOf.size) return n;
  const before = s.rels.length;
  /* Monitor and host links are managed: one Lansweeper made that its record no longer brings (a virtual machine
     deleted, a host retired) goes. A connection of another kind that Lansweeper made earlier is left alone (it keeps
     its Lansweeper mark, but nothing changes or removes it any more). */
  /* Only for a device whose own record came: a dock's record alone adds its links, and takes none away. */
  s.rels = s.rels.filter(x => !(x.src === 'Lansweeper' && HOST_KINDS.includes(x.kind) && own.has(x.from) && !wantedOf.get(x.from).has(x.to + '|' + x.kind)));
  n += before - s.rels.length;
  return n;
}

/* The port count a switch scan gives (copper ports, then SFP+ ports) fills a switch, router or firewall that has none
   yet; ports set by hand are never changed. Returns whether it filled them. */
const PORT_GEAR = ['switch', 'router', 'firewall'];
function fillPorts(s, o, r, seen){
  const n = /^\d{1,3}$/.test(r.portCount || '') ? +r.portCount : 0, sfp = /^\d{1,3}$/.test(r.sfpCount || '') ? +r.sfpCount : 0;
  /* Once per device: ports a person cleared afterwards stay cleared. Not while the feed is off, nor over a count set by hand. */
  if (s.feedOn === false || (o.feed && o.feed.portsFilled) || pickOf(o, 'ports') === 'hand') return false;
  if (!PORT_GEAR.includes(o.type) || n + sfp < 1 || n + sfp > 200 || o.ports > 0 || o.sfp > 0) return false;
  o.ports = n; if (sfp) o.sfp = sfp; else delete o.sfp;
  if (o.feed) o.feed.portsFilled = true;
  if (o.id) ((s.history ??= {})[o.id] ??= []).unshift({ t: seen, msg: `Lansweeper: ${n} ports${sfp ? ` and ${sfp} SFP+ ports` : ''}, from the switch scan` });
  return true;
}
/* A model from Lansweeper is the model the user gave it, when there is a rename for it; otherwise it is kept as it comes. */
export function modelFor(s, name) {
  const text = String(name || '');
  const own = s.modelMap && Object.keys(s.modelMap).find(k => k.toLowerCase() === text.toLowerCase());
  return own && s.modelMap[own] ? s.modelMap[own] : text;
}
/* The app type for a Lansweeper type name: a type mapping set in Settings (the name, without case) wins; then the type
   rules, in their order (the ones shipped, or the list edited in Settings → Feed). */
/* A type chosen by hand on the page (or one the history says was changed by a person) is never changed by the rules. */
/* A message of the type rules has "by the type rules" where a person's has their name; a model in the message ("… (X by
   Y)") does not make it a person's. */
/* A reset from sync gives the type back to the rules: only changes after the newest reset count. */
const sinceReset = list => { const i = list.findIndex(h => /^Reset from sync by /.test((h && h.msg) || '')); return i < 0 ? list : list.slice(0, i); };
export const typeSetByHand = (s, o) => pickOf(o, 'type') === 'hand' || sinceReset((s.history || {})[o.id] || []).some(h => /^Type changed from .+ by /.test(h.msg || '') && !/^Type changed from .+? by the type rules\b/.test(h.msg || ''));
/* A Windows server's operating system ("Windows Server 2022 Standard", Intune's "Windows Server (10.0.20348)"). */
export const serverOs = os => /windows\s*server|\b(?:win(?:dows)?|server)\s*(?:200[3-9]|20[1-3]\d)\b/i.test(String(os || ''));
/* The role Windows gives, or else a server's operating system: a server Lansweeper sent without its role (a domain
   controller, say) is still one. */
export const roleOf = (role, os) => role || (serverOs(os) ? 'server' : '');
/* The type a device's operating system says, whichever source filled it in after the device was added (AD fills it
   after Lansweeper added a domain controller with no role and no system):
   - a PC whose system is Windows Server is a server (unless Windows itself calls it a workstation);
   - a device filed as Other whose system is Windows is a PC or a server, iOS or iPadOS an iPhone or iPad, Android an
     Android device.
   Never a type a person chose. Returns how many changed. */
/** The type device o's operating system makes of type t (a PC or Other), or '' when it says nothing more. */
export function osType(o, t, s = null){
  const os = String((o && o.os) || '');
  if (!os) return '';
  /* A type the mapping gives Lansweeper's type name (Settings → Feed) is what it is. */
  const at = o.feed && o.feed.assetType ? String(o.feed.assetType).toLowerCase() : '';
  if (at && s && s.typeMap && Object.keys(s.typeMap).some(k => k.toLowerCase() === at)) return '';
  /* A dock kept as a desk's (Resolve) is no computer. */
  if (o.purpose === 'Docking station') return '';
  if (t === 'pc') return serverOs(os) && !(o.feed && o.feed.role === 'workstation') ? 'server' : '';
  if (t !== 'other') return '';
  /* Windows on a computer; not the embedded kinds a panel, a scanner or a headset runs. */
  if (/\b(iot|embedded|ce|holographic|mobile|phone)\b/i.test(os)) return '';
  return /^(?:microsoft\s+)?win(?:dows)?\b/i.test(os) ? (serverOs(os) ? 'server' : 'pc') : /^(ios|ipados)\b/i.test(os) ? 'ios' : /^android\b/i.test(os) ? 'android' : '';
}
export function typesByOs(s, at) {
  let n = 0;
  for (const o of s.objs || []) {
    if (!o || !o.os || o.status === 'retired' || o.excluded || o.detached || o.review || !['pc', 'other'].includes(o.type)) continue;
    const os = String(o.os), to = osType(o, o.type, s);
    if (!to || to === o.type || !(KNOWN_TYPES.includes(to) || (s.types || {})[to]) || typeSetByHand(s, o)) continue;
    ((s.history ??= {})[o.id] ??= []).unshift({ t: at, msg: `Type changed from ${o.type} to ${to} by the type rules (operating system ${os.slice(0, 80)})` });
    o.type = to; n++;
  }
  return n;
}
/* Returns the type for a device from Lansweeper: name is Lansweeper's type name; model, devName and chassis go to the
   type rules too. role (workstation, server or dc, from Windows) moves a PC to server and back. */
export function typeFor(s, name, model, role, devName = '', chassis = '') {
  const text = String(name || '');
  const own = s.typeMap && Object.keys(s.typeMap).find(k => k.toLowerCase() === text.toLowerCase());
  /* A mapping to a type that is not there (deleted since) is passed over: the rules decide, instead of the whole push failing. */
  /* Virtual (the rules' or a mapping's target vm): a server, whose Kind says virtual (state.js normalizeVirtual); a
     Windows workstation stays a PC (a virtual desktop). */
  const virt = t => t === 'vm' ? (role === 'workstation' ? 'pc' : 'server') : t;
  if (own && s.typeMap[own] && (KNOWN_TYPES.includes(s.typeMap[own]) || (s.types || {})[s.typeMap[own]])) return virt(s.typeMap[own]);
  const byRules = virt(typeByRules(s.typeRules, { type: text, model, name: devName, chassis }).type);
  /* Windows says whether it is a workstation, a server or a domain controller, which is surer than the type's name:
     it moves a computer between PC and server. */
  /* A time clock by its name or maker that Windows calls a server or a workstation is a computer that runs the time
     clocks' software (SRV-ZEITERFASSUNG). */
  if ((role === 'server' || role === 'dc' || isServerModel(model)) && ['pc', 'notebook', 'other', 'timeclock'].includes(byRules)) return 'server';
  if (role === 'workstation' && (byRules === 'server' || byRules === 'timeclock') && !isServerModel(model)) return 'pc';
  return byRules;
}

/* A feed run that created, updated, linked or added something. A run that changes nothing saves nothing and takes no backup. */
/* scans: a newer scan day, or a dock's links seen again (they are kept for DOCK_LINKS_DAYS from then): saved too. */
export const feedChanged = counts => ['created', 'updated', 'linked', 'links', 'software', 'printers', 'people', 'networks', 'scans', 'settled', 'present', 'inUse', 'retyped', 'takenOver'].some(k => counts[k] > 0);

/* ipLocations: Lansweeper's named address ranges, when the push sent them; the ones kept from the last push otherwise. */
/* byHand: an export an admin uploaded: its new devices go straight in (IP-only ones still wait), as the person chose the file. */
export function mergeRecords(s, records, now = new Date(), ipLocations = null, { byHand = false, pushedRefs = null } = {}) {
  /* Lansweeper keeps its locations (Default location, the sites of its maps) as assets of the type Location: no device. */
  records = records.filter(r => !(r && /^location$/i.test(String(r.assetType || '').trim())));
  const lens = historyLens(s);
  const before = { ipLocations: s.lsIpLocations || [] };
  if (ipLocations) s.lsIpLocations = ipLocations; else ipLocations = s.lsIpLocations || [];
  for (const r of records) if (r.model) r.model = modelFor(s, r.model);
  const policy = s.policy || {};
  /* Devices attached to another: their location is the host's (follow-host.js). */
  const attached = attachedIds(s.rels);
  const seen = stamp(now);
  const counts = { created: 0, updated: 0, linked: 0, unchanged: 0 };
  /* A virtual machine Lansweeper has twice: its own asset from the Windows or Linux scan, and the asset the hypervisor's
     scan (vCenter) makes of it, of Lansweeper's type "Virtual Machine" (the push calls the machine's own asset of a VM
     "Virtual machine"). The hypervisor's one, of a name the push also brings as the machine's own asset, is no device of
     its own: it is left out, and a device made of it before waits in Pending devices, to be merged (below). */
  const shortName = n => String(n || '').trim().toLowerCase().split('.')[0];
  const isGuest = r => !!r && (String(r.assetType || '').trim() === 'Virtual Machine' || /^(?:vmware|hyper-v) guest$/i.test(String(r.assetType || '').trim()));
  const ownNames = new Set(records.filter(r => r && r.name && !isGuest(r)).map(r => shortName(r.name)).filter(Boolean));
  const guests = records.filter(r => isGuest(r) && ownNames.has(shortName(r.name)));
  if (guests.length) { records = records.filter(r => !guests.includes(r)); counts.vmGuests = guests.length; }
  const idsBefore = new Set(s.objs.map(o => o.id));
  const pairs = [];
  /* The devices this push has updated so far (a second record merged into one of them is then left alone). */
  const matched = new Set();
  /* The devices this push updated or created, however they were found (asset id, serial number, name): Lansweeper still
     lists them, for Gone from a source below. */
  const inPush = new Set();
  const locs = s.locs || [];
  let taken = null;   /* codes and ids in use, read when the first new device is made */
  /* How many wait in Pending devices: a push cannot add more than REVIEW_MAX there (a wrong or stolen token would fill the inventory). */
  let waiting = null;
  /* A field that is not a valid address is left out of the record, so it is never stored. */
  const clean = raw => {
    const r = { ...raw };
    for (const k of ['ip', 'ip6', 'mac']) { const c = checkAddress(k, r[k]); r[k] = c.ok ? c.value : ''; }
    const ip = v => { const c = checkAddress('ip', v); return c.ok ? c.value : ''; };
    r.gateway = ip(r.gateway);
    /* A gateway outside the network of the device's address is another adapter's (a VPN, a second network): left out,
       so the device takes its subnet's gateway, and one stored that way before is cleared (gwOff). */
    if (r.gateway && !gatewayFits(r.ip, r.gateway, r.mask, s.subnets)) { r.gateway = ''; r.gwOff = true; }
    r.mask = prefixOf(r.mask) === null ? '' : r.mask;
    r.dns = String(r.dns || '').split(/[,;\s]+/).map(ip).filter(Boolean).slice(0, 4).join(', ');
    r.dhcp = /^(1|true|yes|dhcp)$/i.test(r.dhcp || '') ? 'dhcp' : /^(0|false|no|static)$/i.test(r.dhcp || '') ? 'static' : '';
    for (const k of ['purchased', 'warranty', 'scanned', 'tried', 'firstSeen']) r[k] = dayOf(r[k]);
    /* A maker's placeholder serial ("To be filled by O.E.M.") is shared by many machines: it is no serial at all, so two
       of them are never folded into one device by it. */
    if (isPlaceholderSerial(r.serial)) r.serial = '';
    if (Array.isArray(r.nics)) r.nics = cleanNics(r.nics, r.ip);
    r.role = ['workstation', 'server', 'dc'].includes(r.role) ? r.role : '';
    /* A user written with its domain (CORP\amuster, as a report file may give it) is the login amuster, as the push sends it. */
    if (r.user && r.user.includes('\\')) r.user = r.user.slice(r.user.lastIndexOf('\\') + 1).trim();
    return r;
  };
  /* The room a device's address puts it in, by Lansweeper's IP locations, when the location it reports is not one. */
  const roomByIp = r => { const l = ipLocationOf(ipLocations, r.ip); return l ? roomForIpLocation(locs, l.name) : null; };
  /* Lookups by serial number (the first device that has it) and by name, kept up to date as devices are added, so a
     push of thousands does not go through every device for every record. */
  const lc = v => String(v || '').toLowerCase();
  const bySerial = new Map(), byName = new Map(), byAsset = new Map(), byShort = new Map();
  const index = o => {
    if (o.serial){ const k = lc(o.serial); bySerial.set(k, [...(bySerial.get(k) || []), o]); }
    const k = lc(o.name); byName.set(k, [...(byName.get(k) || []), o]);
    /* A device named by a DNS name (srv02.corp.example), also by its first part, for a record of its short name. */
    const sk = dnsHost(k); if (sk) byShort.set(sk, [...(byShort.get(sk) || []), o]);
    /* Lansweeper's asset id: the same asset whatever its name or serial number says today. */
    const ref = o.feed && o.feed.ref != null && String(o.feed.ref).trim();
    if (ref && !byAsset.has(ref)) byAsset.set(ref, o);
  };
  s.objs.forEach(index);
  /* The names this push brings, so a DNS-named record is known as a second record also when it comes before the device
     it stands for (after Clear inventory, both are new). */
  /* A device and a record merged into it as the same device (a reinstall) can both still come from Lansweeper: of the two,
     only the one scanned last updates the device (the merged one on the same day), so they never overwrite each other's
     values in turn. superseded holds the asset ids left alone in this push. */
  const superseded = new Set();
  const pushRefs = new Set(records.map(r => r && r.ref != null ? String(r.ref).trim() : '').filter(Boolean));
  /* How many records of this push carry each name: a name many share is a model's, never a second record (name-twin.js). */
  const pushNames = new Map(); for (const r of records) if (r && r.name) { const k = String(r.name).trim().toLowerCase(); pushNames.set(k, [...(pushNames.get(k) || []), r.ref != null ? String(r.ref).trim() : '']); }
  {
    const refOf = r => r && r.ref != null ? String(r.ref).trim() : '';
    const scanOf = new Map(records.map(r => [refOf(r), dayOf(r && r.scanned) || ''])).set('', '');
    const best = new Map();
    for (const r of records) {
      const ref = refOf(r), o = ref && byAsset.get(ref);
      if (!o) continue;
      /* A part merged in by hand (one of a firewall's interfaces) is no second record of the device: it never updates it. */
      if (o.excluded && o.review && o.review.part) continue;
      const t = o.excluded && o.review && o.review.merged ? s.objs.find(x => x.id === o.review.merged) : o;
      if (!t || t.excluded || t.detached || (o !== t && (t.accessories || []).some(a => lc(a.seenAs) === lc(o.name)))) continue;
      const cand = { ref, day: scanOf.get(ref), merged: o !== t }, had = best.get(t.id);
      /* The same asset twice in one push (a repeated row): not two records of one device, it updates it as before. */
      if (!had || had.ref === ref) { if (!had) best.set(t.id, cand); continue; }
      const wins = cand.day > had.day || (cand.day === had.day && cand.merged && !had.merged);
      superseded.add(wins ? had.ref : ref);
      if (wins) best.set(t.id, cand);
    }
  }
  const pushed = new Set(records.map(r => lc(r.name)).filter(n => n && !(byName.get(n) || []).some(o => o.status === 'retired' || o.excluded)));
  /* DNS-named records come last, so with mergeTwins on the device they stand for is already here, also when both are new. */
  const dnsNamed = r => (!r.serial || isPlaceholderSerial(r.serial)) && /^[^.\s]+\.[^.\s]+/.test(r.name || '') && !/^\d{1,3}(\.\d{1,3}){3}$/.test(r.name);
  const cleaned = [];
  /* Records with a serial number first, then those without, then the DNS-named ones: a dock's or a second record of a
     device always finds the device already here, whatever order Lansweeper lists two assets of one name in. */
  const realSerialOf = r => !!(r && r.serial && !isPlaceholderSerial(r.serial));
  for (const raw of [...records.filter(r => !dnsNamed(r) && realSerialOf(r)), ...records.filter(r => !dnsNamed(r) && !realSerialOf(r)), ...records.filter(dnsNamed)]) {
    const r = clean(raw);
    cleaned.push(r);
    if (!r.name && !r.serial) continue;
    /* With "IP-only devices to review" on, a device named only by its IP address (no serial number) is never added
       straight away: it waits in Pending devices, like every new device does unless Settings adds them directly. */
    const ipOnly = !!s.skipIpOnly && /^\d{1,3}(\.\d{1,3}){3}$/.test(r.name) && !r.serial;
    /* A device named by a DNS name (pc-nb35.corp.example) with no serial number, whose first part is the name of a device
       here (PC-NB35), is most likely a second record of that device, left by a docking station's or a USB network adapter:
       it is never added straight away, whatever Settings says, so a person decides in Pending devices. */
    const twin = !r.serial && /^[^.\s]+\.[^.\s]+/.test(r.name || '') && !/^\d{1,3}(\.\d{1,3}){3}$/.test(r.name) && ((byName.get(lc(r.name).split('.')[0]) || []).some(o => o.status !== 'retired') || pushed.has(lc(r.name).split('.')[0]));
    /* Matched by serial number. Without one, by name, but only when that name belongs to a single object: with two
       objects of the same name the record is left alone, so it cannot be merged into the wrong one. */
    /* A name only matches an object that has no other serial number: two devices can share a name, not a serial. */
    /* A retired device never blocks one in use: a name or serial number used again after a machine was retired is the
       active one's. Two in use with the same serial number are told apart by the name. */
    const inUse = list => { const a = list.filter(o => o.status !== 'retired'); return a.length ? a : list; };
    const one = list => list.length === 1 ? list[0] : null;
    /* A name that is only an IP address, with no serial number, says nothing about which device it is: an address is
       given out again. Such a record never goes to a retired device by its name (the same Lansweeper asset still does, by
       its asset id), so a device retired as "named only by an IP address" does not hide a later one at that address. */
    const ipName = !r.serial && /^\d{1,3}(\.\d{1,3}){3}$/.test(String(r.name || '').trim());
    const ref = r.ref != null && String(r.ref).trim();
    /* Nor an object that is already another Lansweeper asset (its asset id): many devices of one kind share a name (18
       access points all "Instant On - Hewlett Packard Enterprise", without a serial number), and each is its own. */
    /* A name never matches a device that is another asset this push brings (or an earlier part of it did): eighteen access
       points of one name stay eighteen. A device whose asset id Lansweeper no longer sends (re-scanned under a new id,
       or the API's ids before the push) is matched by name as before. */
    const otherAsset = o => { const k = o.feed && o.feed.ref != null ? String(o.feed.ref).trim() : '';
      /* The asset a device was made of before another took it over (feed.second): its second record, never the device. */
      return (!!ref && !!k && k !== ref && (pushRefs.has(k) || !!(pushedRefs && pushedRefs.has(k)))) || (!!ref && !!o.feed && String(o.feed.second || '') === ref); };
    /* The hypervisor's record of a virtual machine is never the machine's own asset by its name: it waits as its second record. */
    const ownAsset = o => isGuest(r) && !!ref && !!o.feed && o.feed.ref != null && String(o.feed.ref).trim() !== ref && !isGuest(o.feed);
    const sameName = inUse(r.name ? (byName.get(lc(r.name)) || []).filter(o => !(r.serial && o.serial && lc(o.serial) !== lc(r.serial)) && !(ipName && o.status === 'retired') && !otherAsset(o) && !ownAsset(o)) : []);
    const sameSerial = inUse(r.serial ? bySerial.get(lc(r.serial)) || [] : []);
    let found = (ref && byAsset.get(ref)) || one(sameSerial) || one(sameSerial.filter(o => lc(o.name) === lc(r.name))) || (!sameSerial.length ? one(sameName) : null);
    /* A record with a serial number, of the host name of one device here without one: that device. One a second record made
       first (a dock's, the hypervisor's of a virtual machine, in an earlier part of the push or on an earlier day), or one
       another source added under the other form of the name (SRV02 and srv02.corp.example). The record it was made of
       becomes its second record, and waits in Pending devices when Lansweeper brings it again. */
    if (!found && realSerialOf(r) && !ipName && !/^\d{1,3}(\.\d{1,3}){3}$/.test(String(r.name || '').trim()) && r.name && !sameSerial.length && (hostLike(r.name) || dnsHost(r.name))) {
      /* Its own name; a short name's DNS names; a DNS name's short name (not a DNS name of another domain). */
      const k = lc(r.name), dh = dnsHost(r.name), sk = dh || k;
      const exact = byName.get(k) || [], other = dh ? byName.get(dh) || [] : byShort.get(k) || [];
      const near = [...new Set([...exact, ...other])]
        .filter(o => o.status !== 'retired' && !o.review && !matched.has(o.id));
      const bare = near.filter(o => !o.serial || isPlaceholderSerial(o.serial));
      /* Each asset of these names once: more than two is a model's name many devices share, never a second record. */
      const refs = new Set([...near.map(o => (o.feed && o.feed.ref != null ? String(o.feed.ref).trim() : o.id)), ...[k, sk].flatMap(n => pushNames.get(n) || []).filter(Boolean), ref].filter(Boolean));
      const c = bare.length === 1 && near.length === 1 && refs.size <= 2 && !bare[0].excluded && !bare[0].detached && pickOf(bare[0], 'serial') !== 'hand' ? bare[0] : null;
      /* A dock's record has its own MAC address: for a computer of the same name that is no reason against it. Under the
         other form of its name, the MAC address must agree (or one be unknown). */
      const macOk = c && (() => { const a = lc(c.mac).replace(/[^0-9a-f]/g, ''), b = lc(r.mac).replace(/[^0-9a-f]/g, '');
        if (!a || !b || a === b || !c.feed) return true;
        return lc(c.name) === k && TWIN_COMPUTERS.includes(typeFor(s, r.assetType, r.model, roleOf(r.role, r.os), r.name, r.chassis)) && TWIN_COMPUTERS.includes(c.type); })();
      if (c && macOk) {
        const old = c.feed && c.feed.ref != null ? String(c.feed.ref).trim() : '';
        if (old && ref && old !== ref) { byAsset.delete(old); c.feed.ref = r.ref; c.feed.second = old; }
        if (ref) byAsset.set(ref, c);
        c.serial = r.serial; markSource(c, 'serial', 'ls'); bySerial.set(lc(r.serial), [...(bySerial.get(lc(r.serial)) || []), c]);
        ((s.history ??= {})[c.id] ??= []).unshift({ t: seen, msg: old && ref && old !== ref
          ? `Lansweeper: asset ${ref} (serial number ${r.serial}) is this device; asset ${old}, without a serial number, that it was made of is its second record`
          : `Lansweeper: ${r.name} (serial number ${r.serial}) is this device` });
        counts.takenOver = (counts.takenOver || 0) + 1;
        found = c;
      }
    }
    if (!found && (sameName.length > 1 || sameSerial.length > 1)) { counts.ambiguous = (counts.ambiguous || 0) + 1; continue; }
    /* Another asset of exactly the name of a device here that has a serial number, itself without one: most likely the
       same notebook, found again through a dock's or a USB network adapter (its model that adapter's maker). It is a
       second record as one named by a DNS name is: never added straight away. Devices of one name without serial numbers
       (access points of one kind) stay each their own. */
    const nameTwin = !found && !r.serial && !ipName && r.name ? (() => {
      const live = (byName.get(lc(r.name)) || []).filter(o => o.status !== 'retired');
      /* Counted as the page counts (01-core.js twinOf): a record ignored or merged in no longer stands for a device. */
      const counted = live.filter(o => !(o.review && o.review.ignored));
      const d = counted.find(o => !o.review && o.serial && !isPlaceholderSerial(o.serial));
      /* The devices of this name: those here, and those of the push that are none of them (by asset id). */
      const refs = new Set(live.map(o => o.feed && o.feed.ref != null ? String(o.feed.ref).trim() : '').filter(Boolean));
      /* Each asset once: a row the push repeats is one record. */
      const sent = pushNames.get(String(r.name).trim().toLowerCase()) || [''];
      const more = new Set(sent.filter(k => k && !refs.has(k))).size + sent.filter(k => !k).length;
      return d && sameNameTwin(r, d, counted.length + more) ? d : null;
    })() : null;
    /* A record merged into a device as the same device (a reinstall or a new mainboard: its serial number or name changed)
       is that device: it is updated, so it does not go quiet. One merged as a docking station stays the dock's (below). */
    if (found && found.excluded && found.review && found.review.merged && !found.review.part) {
      const t = s.objs.find(o => o.id === found.review.merged);
      /* By the record it was (its asset id) where the attachment keeps one: a second record of the same name always has the
         device's own name. */
      const fref = found.feed && found.feed.ref != null ? String(found.feed.ref).slice(0, 60) : '';
      const asDock = t && (t.accessories || []).some(a => lc(a.seenAs) === lc(found.name) && (!a.ref || !fref || a.ref === fref));
      if (t && !asDock && !t.excluded && !t.detached && !(ref && superseded.has(ref)) && !matched.has(t.id)) found = t;
    }
    /* The device's own record when a record merged into it was scanned later (above): the later one updates it. */
    if (found && !found.excluded && ref && superseded.has(ref)) { counts.superseded = (counts.superseded || 0) + 1; continue; }
    /* A retired device is kept for the record: no sync changes it. */
    if (found && found.status === 'retired') { counts.retired = (counts.retired || 0) + 1; continue; }
    /* An object excluded from sync, or detached from it, is left as it is. */
    /* A record merged into a device (a dock's DNS-named one) still says what it is linked to (the switch port the dock is
       plugged into): those links are the device's. */
    if (found && found.excluded) {
      const t = found.review && found.review.merged && s.objs.find(o => o.id === found.review.merged && o.status !== 'retired' && !o.excluded && !o.detached);
      /* Saved only when its links changed, not on every push. */
      if (t && Array.isArray(r.links) && JSON.stringify(linksOf(r.links)) !== JSON.stringify((found.feed || {}).links || [])) { found.feed = { ...(found.feed || { sys: 'Lansweeper' }), links: linksOf(r.links), linksAt: seen }; counts.scans = (counts.scans || 0) + 1; }
      if (t && Array.isArray(r.links)) pairs.push({ r: { links: r.links }, obj: t, linksOnly: true });
      /* A part merged in by hand (an interface of a firewall) whose address changed: its interface on the device follows. */
      const nip = t && found.review.part && typeof r.ip === 'string' ? r.ip.trim() : '';
      if (nip && nip !== found.ip && !(t.nics || []).some(n => n.ip === nip) && t.ip !== nip) {
        const n = (t.nics || []).find(x => x.merged === found.name && x.ip === found.ip);
        if (n) { ((s.history ??= {})[t.id] ??= []).unshift({ t: seen, msg: `Lansweeper: interface ${n.ip} (${found.name}) is now ${nip}` }); n.ip = nip; n.name = 'Interface ' + nip; counts.updated++; }
        found.ip = nip;
      }
      counts.excluded = (counts.excluded || 0) + 1; continue;
    }
    if (found && found.detached) { counts.detached = (counts.detached || 0) + 1; continue; }
    /* With "Merge second records" on, such a record is no device of its own: it is the docking station of the device it
       stands for, an attachment of it, and nothing waits in Pending devices. A device the sync leaves alone (excluded,
       detached) is not changed. */
    /* A printer's (any non-computer's) second record that 0.9.253 to 0.9.256 made its "docking station": that attachment
       goes, as the record waits in Pending devices now (a printer has no dock). */
    if (nameTwin && !TWIN_COMPUTERS.includes(nameTwin.type) && ref && (nameTwin.accessories || []).some(a => lc(a.seenAs) === lc(r.name) && a.ref === ref.slice(0, 60))) {
      nameTwin.accessories = nameTwin.accessories.filter(a => !(lc(a.seenAs) === lc(r.name) && a.ref === ref.slice(0, 60)));
      if (!nameTwin.accessories.length) delete nameTwin.accessories;
      ((s.history ??= {})[nameTwin.id] ??= []).unshift({ t: seen, msg: `Lansweeper: ${r.name} (asset ${ref.slice(0, 60)}) is no docking station of a ${nameTwin.type}: the attachment is removed, the record waits in Pending devices` });
      counts.updated++;
    }
    const into = !found && s.mergeTwins ? (twin ? (byName.get(lc(r.name).split('.')[0]) || []).find(o => o.status !== 'retired' && !o.excluded && !o.detached)
      : nameTwin && !nameTwin.excluded && !nameTwin.detached && TWIN_COMPUTERS.includes(nameTwin.type) ? nameTwin : null) : null;
    if (into) {
      /* The dock is an attachment of the device, kept by what stays the same: its MAC address (not its changing address). */
      const accs = into.accessories || [], had = accs.find(a => lc(a.seenAs) === lc(r.name));
      const dock = { name: had ? had.name : 'Docking station', kind: had && had.kind ? had.kind : 'Dock', ...(had && had.serial ? { serial: had.serial } : {}), ...(r.mac ? { mac: r.mac } : had && had.mac ? { mac: had.mac } : {}), seenAs: String(r.name).slice(0, 120), ...(r.ref != null ? { ref: String(r.ref).slice(0, 60) } : {}) };
      /* A dock merged in as an adapter before this (0.9.61) moves to the attachments: it is not kept twice. */
      if ((into.nics || []).some(n => n.merged === r.name)){ into.nics = into.nics.filter(n => n.merged !== r.name); if (!into.nics.length) delete into.nics; counts.updated++; }
      if (had ? (r.mac && had.mac !== r.mac) || (r.ref != null && had.ref !== String(r.ref).slice(0, 60)) : accs.length < 100) {
        into.accessories = had ? accs.map(a => a === had ? dock : a) : [...accs, dock]; counts.updated++;
        ((s.history ??= {})[into.id] ??= []).unshift({ t: seen, msg: had ? `Lansweeper: docking station ${r.name} has the MAC address ${r.mac}` : `Lansweeper: ${r.name} merged in as a docking station${r.mac ? ` (MAC ${r.mac})` : ''}` });
      }
      const acc = Array.isArray(r.links) && (into.accessories || []).find(a => lc(a.seenAs) === lc(r.name));
      if (acc) { acc.links = linksOf(r.links); acc.linksAt = seen; pairs.push({ r: { links: r.links }, obj: into, linksOnly: true }); counts.scans = (counts.scans || 0) + 1; }
      counts.merged = (counts.merged || 0) + 1;
      continue;
    }
    if (!found) {
      if (!r.name) continue;
      /* Another serial number under the host name of one device here (a new mainboard, a replacement machine named as the
         old one): a person decides in Pending devices whether it is that device or another one. */
      const replaces = realSerialOf(r) && hostLike(r.name) && (byName.get(lc(r.name)) || []).filter(o => o.status !== 'retired' && !o.review && o.serial && !isPlaceholderSerial(o.serial) && lc(o.serial) !== lc(r.serial)).length === 1;
      const toReview = !!(ipOnly || twin || nameTwin || replaces || (!byHand && intakeOf(s, 'lansweeper') === 'review'));
      if (toReview) {
        waiting ??= s.objs.filter(o => o.review && !o.review.ignored).length;
        if (waiting >= REVIEW_MAX) { counts.reviewFull = (counts.reviewFull || 0) + 1; continue; }
        waiting++;
      } else {
        /* Straight into the inventory, no more than REVIEW_MAX in one push either: a wrong or stolen token cannot fill it. */
        if ((counts.created - (counts.review || 0)) >= REVIEW_MAX) { counts.newFull = (counts.newFull || 0) + 1; continue; }
      }
      const type = typeFor(s, r.assetType, r.model, roleOf(r.role, r.os), r.name, r.chassis);
      /* The next free code and id: one taken by hand (or restored from an older backup) is passed over. */
      taken ??= { codes: new Set(s.objs.map(o => o.code)), ids: new Set(s.objs.map(o => o.id)) };
      do { s.codeN = (s.codeN || 0) + 1; } while (taken.codes.has('INV-' + String(s.codeN).padStart(4, '0')));
      do { s.seq = (s.seq || 100) + 1; } while (taken.ids.has('o' + s.seq));
      taken.codes.add('INV-' + String(s.codeN).padStart(4, '0')); taken.ids.add('o' + s.seq);
      const obj = {
        id: 'o' + s.seq, code: 'INV-' + String(s.codeN).padStart(4, '0'), type, name: r.name, serial: r.serial, status: 'active',
        feed: { sys: 'Lansweeper', ref: r.ref, seen, created: seen, assetType: r.assetType || '', ...(r.role ? { role: r.role } : {}), ...(r.chassis ? { chassis: r.chassis } : {}), ...scanDays(r), ...(r.location ? { location: r.location } : {}) }, loc: mappedRoom(s, r.location) || roomByIp(r) || '',
        ...Object.fromEntries(FEED_FIELDS.map(k => [k, r[k]]).filter(([, v]) => v)),
        ...(r.user ? { user: r.user } : {}),
        ...(r.nics && r.nics.length ? { nics: r.nics } : {}),
        ...(Array.isArray(r.nics) && r.nicName ? { nicName: r.nicName } : {}),
        ...Object.fromEntries(Object.keys(LS_FILL).filter(k => fieldOrder(s, k).includes('ls')).map(k => [k, k === 'price' ? priceOf(r[k]) : String(r[k] || '').trim()]).filter(([, v]) => v !== null && v !== '')),
        ...(toReview ? { review: { src: 'lansweeper', at: seen } } : { added: new Date().toISOString() })
      };
      /* Every value it came with is Lansweeper's. */
      for (const k of [...FEED_FIELDS, 'user', 'loc']) if (obj[k]) markSource(obj, k, 'ls');
      for (const k of FEED_FIELDS) noteValue(obj, k, 'ls', obj[k], r.scanned || seen);
      fillPorts(s, obj, r, seen);
      s.objs.push(obj); index(obj); inPush.add(obj);
      pairs.push({ r, obj });
      counts.created++;
      if (obj.review) counts.review = (counts.review || 0) + 1;
      continue;
    }
    pairs.push({ r, obj: found }); matched.add(found.id); inPush.add(found);
    const wasLinked = !!found.feed;
    /* linked: when this inventory's device was first matched to the Lansweeper asset. */
    if (!found.feed) found.feed = { sys: 'Lansweeper', ref: r.ref, seen, linked: seen, assetType: r.assetType || '' };
    else if (!found.feed.ref) found.feed.ref = r.ref;
    if (found.feed && r.assetType) found.feed.assetType = r.assetType;   /* the type name is kept, so a type mapping can apply to it later */
    /* Windows' role and the chassis are kept with the feed's data, for the type rules (Apply to existing devices). */
    if (found.feed && r.role) found.feed.role = r.role;
    if (found.feed && r.chassis) found.feed.chassis = r.chassis;
    /* The day Lansweeper last scanned it: a device not scanned for months is flagged for a check by hand. It is not a
       change of the device, so it does not count as an update; but it is saved (counts.scans), or a device whose data
       stays the same would look unscanned after a while. */
    if (found.feed){ const days = scanDays(r); if (Object.entries(days).some(([k, v]) => found.feed[k] !== v)){ Object.assign(found.feed, days); counts.scans = (counts.scans || 0) + 1; } }
    let changed = false;
    /* The serial number Lansweeper scanned, on a device without one (another source added it by its name): Autopilot,
       Intune and the duplicate checks find the device by it. Never one another device has, nor over one typed by hand. */
    if ((!found.serial || isPlaceholderSerial(found.serial)) && realSerialOf(r) && pickOf(found, 'serial') !== 'hand'
      && !(bySerial.get(lc(r.serial)) || []).some(o => o !== found && o.status !== 'retired')) {
      found.serial = r.serial; markSource(found, 'serial', 'ls'); bySerial.set(lc(r.serial), [...(bySerial.get(lc(r.serial)) || []), found]);
      ((s.history ??= {})[found.id] ??= []).unshift({ t: seen, msg: `Lansweeper: Serial number filled in: ${r.serial}` });
      changed = true;
    }
    /* A device still filed as Other gets the type the rules now find (new rules, a better model name), unless a person
       chose its type; a device that has a type keeps it (Settings → Feed → Apply to existing devices changes those). */
    if (found.type === 'other' && s.feedOn !== false && !typeSetByHand(s, found)) {
      const to = typeFor(s, r.assetType || found.feed.assetType, r.model || found.model, roleOf(r.role, r.os || found.os), r.name || found.name, r.chassis);
      if (to !== 'other' && (KNOWN_TYPES.includes(to) || (s.types || {})[to])) {
        ((s.history ??= {})[found.id] ??= []).unshift({ t: seen, msg: `Type changed from other to ${to} by the type rules (Lansweeper)` });
        found.type = to; changed = true;
      }
    }
    for (const k of FEED_FIELDS) {
      const incoming = r[k];
      /* What Lansweeper says of each field, as of its last scan, beside the field (o.vals), to pick from on the page. */
      noteValue(found, k, 'ls', incoming, r.scanned || seen);
      if (k === 'gateway' && r.gwOff && found.gateway && (found.src || {}).gateway === 'ls' && lsWrites(s, found, k)) {
        ((s.history ??= {})[found.id] ??= []).unshift({ t: seen, msg: `Lansweeper: gateway ${found.gateway} cleared, it is not on the network of ${r.ip}` });
        delete found.gateway; delete found.src.gateway; changed = true;
      }
      if (!incoming) continue;
      /* A source a person picked for the field decides it: Lansweeper writes it only when it is the one picked. */
      const owns = lsWrites(s, found, k);
      /* What Lansweeper sets is Lansweeper's: noted as its source, over a directory's fill (fill.js). */
      if (owns) markSource(found, k, 'ls');
      if (found[k] === incoming) continue;
      if (owns){
        /* An address given by DHCP changes all the time: that is no news, and a line each time filled the history. */
        const dynamic = k === 'ip' && (r.dhcp || found.dhcp) === 'dhcp';
        if (LOG_FIELDS[k] && found[k] && !dynamic) (s.history[found.id] ??= []).unshift({ t: seen, msg: `Lansweeper: ${LOG_FIELDS[k]} changed from ${found[k]} to ${incoming}` });
        found[k] = incoming; changed = true;
      }
    }
    /* The other adapters go with the address: kept from Lansweeper while it fills in the IP address. */
    const nicsOwned = lsWrites(s, found, 'ip');
    /* An adapter merged in from a second record (merged) is kept: Lansweeper has it on that record, not on this one. */
    const keep = (found.nics || []).filter(n => n.merged), nics = Array.isArray(r.nics) ? [...r.nics.filter(n => !keep.some(k => k.ip === n.ip)), ...keep] : null;
    if (nicsOwned && nics && JSON.stringify(nics) !== JSON.stringify(found.nics || [])) {
      if (nics.length) found.nics = nics; else delete found.nics;
      changed = true;
    }
    /* The main adapter's name goes with the adapters: sent only when they could be read. */
    if (nicsOwned && Array.isArray(r.nics) && (r.nicName || '') !== (found.nicName || '')) {
      if (r.nicName) found.nicName = r.nicName; else delete found.nicName;
      changed = true;
    }
    if (fillPorts(s, found, r, seen)) changed = true;
    /* The last user fills in an object that has nobody assigned yet; a person chosen by hand is never replaced. */
    const userOwned = lsWrites(s, found, 'user');
    if (r.user && userOwned && !found.uid && !found.user && !found.hotdesk) { found.user = r.user; markSource(found, 'user', 'ls'); changed = true; }
    /* Its location as Lansweeper writes it (building / location) is kept, to be used as a room in Settings → Locations. */
    if (found.feed && (r.location || '') !== (found.feed.location || '')) { if (r.location) found.feed.location = r.location; else delete found.feed.location; changed = true; }
    const lsRoom = mappedRoom(s, r.location);
    noteValue(found, 'loc', 'ls', lsRoom, r.scanned || seen);
    /* Location: the room Lansweeper's location names or is mapped to, when the policy lets the feed set it. */
    /* A device attached to another is where that one is (follow-host.js): Lansweeper does not move it. Attached already,
       or by a link this push brings. */
    const attachedNow = attached.has(found.id) || (Array.isArray(r.links) && r.links.some(l => l && l.kind === 'attached'));
    const locPick = pickOf(found, 'loc'), locOwned = lsWrites(s, found, 'loc') && !attachedNow;
    if (locOwned && lsRoom && found.loc !== lsRoom) {
      if (found.loc) (s.history[found.id] ??= []).unshift({ t: seen, msg: `Lansweeper: Location changed from ${found.loc} to ${lsRoom}` });
      found.loc = lsRoom; markSource(found, 'loc', 'ls'); changed = true;
    }
    /* Purchase data (price, supplier, order number) fills empty fields only, while its order has Lansweeper: what a person typed always stays. */
    for (const k of Object.keys(LS_FILL)) {
      const v = k === 'price' ? priceOf(r[k]) : String(r[k] || '').trim();
      if (v === null || v === '' || (found[k] !== undefined && found[k] !== '') || !lsWrites(s, found, k)) continue;
      found[k] = v; changed = true;
      (s.history[found.id] ??= []).unshift({ t: seen, msg: `Lansweeper: ${LS_FILL[k]} filled in: ${v}` });
    }
    /* A device with no location gets the room its address is in (Room from IP location); one held by the device stays. */
    if (!found.loc && !attachedNow && s.feedOn !== false && policy.ipRoom !== false && (!locPick || locPick === 'ls')) { const room = roomByIp(r); if (room) { found.loc = room; markSource(found, 'loc', 'ls'); changed = true; } }
    if (wasLinked && changed) { found.feed.seen = seen; counts.updated++; }
    else if (!wasLinked) counts.linked++;
    else { found.feed.seen = seen; counts.unchanged++; }
  }
  /* A device made before of the hypervisor's record of a virtual machine, beside the device of its own asset: it waits in
     Pending devices, said as a second record of that device, to be merged once (Resolve). */
  for (const g of guests) {
    const ref = g.ref != null ? String(g.ref).trim() : '';
    const own = ref && byAsset.get(ref);
    if (!own || own.review || own.excluded || own.detached || own.status === 'retired' || !own.feed || String(own.feed.ref).trim() !== ref) continue;
    const twin = (byName.get(lc(own.name)) || []).find(o => o !== own && !o.review && o.status !== 'retired' && inPush.has(o));
    if (!twin) continue;
    own.review = { src: 'lansweeper', at: seen, vm: twin.id };
    ((s.history ??= {})[own.id] ??= []).unshift({ t: seen, msg: `Lansweeper: the hypervisor's record of ${twin.name} (${twin.code}), as Lansweeper keeps a virtual machine twice: it waits in Pending devices, to be merged` });
    counts.vmGuestsPending = (counts.vmGuestsPending || 0) + 1;
  }
  /* Which devices Lansweeper still lists. A push sends every active asset, in batches, each day: a device gets the day it
     was last in one (feed.inPush, written once a day), and the day counts how many devices it brought (n). A day is
     judged once the next one starts: brought at least half as many as the last full day, it is a full day (full), and
     the page compares each device with it, so a device Lansweeper no longer sends shows as gone; far fewer (a query that
     failed, a filter set too tight) and it is set aside (short), said under Health, and nothing is found gone by it.
     A file uploaded by hand is not the whole list and says nothing about what is gone. since: the day this started. */
  if (!byHand && records.length) {
    const day = now.toISOString().slice(0, 10);
    let present = 0;
    /* A record merged into a device (a reinstall) updated that device above, so it is among them; a dock's record is not. */
    for (const o of inPush) if (o.feed && o.feed.inPush !== day) { o.feed.inPush = day; present++; }
    const was = s.lsPresence || {};
    let next = was;
    if (was.day !== day) {
      /* The last 14 days judged, newest first, so the page can show how steady the push is. */
      const days = was.day && typeof was.n === 'number' ? [{ day: was.day, n: was.n }, ...(was.days || [])].slice(0, 14) : (was.days || []);
      next = { day, n: 0, since: was.since || day, ...(was.full ? { full: was.full } : {}), ...(was.short ? { short: was.short } : {}), ...(days.length ? { days } : {}) };
      if (was.day && typeof was.n === 'number') {
        /* A week of short days in a row, of about the same size, is the new size (assets really retired, a site moved
           elsewhere), not a broken push: taken as full, so tracking goes on instead of holding forever. Not when it is
           under a quarter of the old size: that is a query or filter that broke, and stays set aside (Health says so). */
        const lastWeek = days.slice(0, 7), ns = lastWeek.map(d => d.n);
        const steady = !!was.full && lastWeek.length === 7 && ns.every(n => n < was.full.n / 2) && Math.min(...ns) >= Math.max(...ns) / 2 && Math.min(...ns) >= was.full.n / 4;
        if (!was.full || was.n >= was.full.n / 2 || steady) { next.full = { day: was.day, n: was.n }; delete next.short; }
        else next.short = { day: was.day, n: was.n, of: was.full.n };
      }
    }
    if (present || next !== was) s.lsPresence = { ...next, n: (next.n || 0) + present };
    if (present || next !== was) counts.present = present || 1;
  }
  counts.people = applyDepartments(s, cleaned);
  /* A person Lansweeper made who is someone else's login too (the directory's, Entra's): one record again. */
  const merged = mergeSamePeople(s, seen);
  if (merged) { counts.merged = merged; counts.people += merged; }
  /* Subnets to suggest, from the masks the devices' adapters report. Worked out from the whole inventory, as a push comes
     in batches; kept from the last push when this one sent no masks. */
  const netsBefore = JSON.stringify([s.lsNets || [], before.ipLocations]);
  if (cleaned.some(r => r.mask)) s.lsNets = suggestNets(s.objs.filter(o => o.status !== 'retired'), s.subnets, ipLocations);
  counts.networks = JSON.stringify([s.lsNets || [], s.lsIpLocations || []]) === netsBefore ? 0 : 1;
  /* Servers Lansweeper shows as virtual (its type, their model): Kind Virtual machine, before the links (a monitor is
     not attached to a virtual machine) and before the changes are noted. */
  normalizeVirtual(s, { rules: true });
  counts.links = applyLinks(s, pairs, counts, seen);
  counts.software = applySoftware(s, pairs, seen, now);
  counts.printers = applyPrinters(s, pairs);
  counts.printers += queueLocations(s, seen);
  /* Waiting devices whose question went away (seen again, or waiting from before new devices went straight in). */
  { const used = stockToInUse(s, seen); if (used) counts.inUse = used; }
  { const settled = settleWaiting(s, seen, now); if (settled) counts.settled = settled; }
  { const sv = typesByOs(s, seen); if (sv) counts.retyped = (counts.retyped || 0) + sv; }
  noteChanges(s, 'ls', lens, now);
  { const nw = newDevices(s, idsBefore); if (nw.length) counts.newDevices = nw; }
  return counts;
}

export function mergeFeed(s, text, now = new Date(), opts = {}) {
  return mergeRecords(s, recordsFromCsv(text), now, null, opts);
}
