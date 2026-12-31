import { followHosts } from '../public/js/follow-host.js';
import { stamp } from '../public/js/dates.js';
import { HttpError } from './errors.js';
import { checkAddress } from './validate.js';
import { overlapProblem, subnetProblem } from '../public/js/net.js';
import { contractProblem, licenceProblem, listProblem } from '../public/js/costs.js';
import { contactsProblem } from '../public/js/contacts.js';
import { linksProblem } from '../public/js/links.js';
import { maintProblem } from '../public/js/maintenance.js';
import { SVG_ATTRS, SVG_ELEMENTS } from '../public/js/svg-rules.js';
import { graphSettingsProblem } from './graph-keys.js';
import { typeByRules, typeRulesProblem, isServerModel, isHypervisor } from '../public/js/type-rules.js';
import { scheduleProblem } from '../public/js/schedule.js';
import { fieldModeProblem, fieldNewestProblem, fieldOrderProblem } from '../public/js/sync-map.js';
import { groupRolesProblem } from '../public/js/group-roles.js';
import { MERGED } from '../public/js/people-match.js';
import { audit } from './db.js';
import { lifecycleProblem } from '../public/js/lifecycle.js';
import { supportProblem } from '../public/js/support.js';
import { whereDaysProblem } from '../public/js/where.js';
import { stocktakesProblem, verifiedProblem } from '../public/js/stocktake.js';
import { savedViewsProblem } from '../public/js/saved-views.js';
import { liftOvr } from './fill.js';
import { cordProblem, outletClash, outletsProblem } from '../public/js/cabling.js';
import { relationProblem } from '../public/js/relations.js';
import { newLines } from '../public/js/history-merge.js';
/* The inventory as stored: loading and saving the documents, the settings the page may change and how each is
   checked, the changes a page sends (with revisions against lost updates), and the deltas a page asks for. */

/* The settings that live beside the lists. Their names are the keys the page uses. */
export const SETTING_KEYS = ['whereDays', 'stockRooms', 'savedViews', 'syncSchedule', 'typeRules', 'company', 'graph', 'graphUnmatched', 'graphAmbiguous', 'adUnmatched', 'adPrintQueues', 'syncRuns', 'feedRequest', 'testRuns', 'graphFields', 'backupExport', 'backupExportRun', 'restoreTest', 'digest', 'digestRun', 'viewMailRuns', 'smtp', 'ldapCa', 'contracts', 'licences', 'currency', 'contacts', 'graphCerts', 'lsIpLocations', 'lsNets', 'lsPresence', 'adShort', 'autoBackups', 'fieldLayout', 'locs', 'sites', 'vlans', 'domains', 'models', 'subnets', 'typeFields', 'racks', 'policy', 'feedOn', 'feedSync', 'ldap', 'lansweeper', 'mapPos', 'plans', 'typeMap', 'modelMap', 'skipIpOnly', 'backupKeep', 'useLansweeper', 'useAd', 'useGraph', 'lsSource', 'fillGraph', 'fillAd', 'intake', 'mergeTwins', 'adLocMap', 'locMap', 'locFromOffice', 'adLocAuto', 'fieldOrder', 'fieldMode', 'fieldNewest', 'hiddenParts', 'syncChanges', 'stocktakes', 'peopleNotSame', 'groupRoles', 'lifecycle', 'seq', 'codeN', 'rseq', 'support'];
/* Preferences that are saved without a revision: the last save wins. */
export const LAST_WINS = ['mapPos'];
/* The settings a page may change. The counters, the connections' results and the certificates belong to the server. */
/* The syncs that bring in devices of their own: their new devices wait in Pending devices unless Settings says otherwise. */
export const INTAKE_SOURCES = ['lansweeper', 'ad', 'graph'];
/* New devices go straight into the inventory, as asset tools do: only what needs a person's decision waits (a second
   record, an address without a name, a device no source has seen for long). A source set to wait (Settings) waits. */
export const intakeOf = (s, src) => ((s.intake || {})[src] === 'review' ? 'review' : 'direct');
export const PAGE_SETTINGS = ['whereDays', 'stockRooms', 'savedViews', 'syncSchedule', 'typeRules', 'company', 'contracts', 'licences', 'currency', 'contacts', 'autoBackups', 'fieldLayout', 'locs', 'sites', 'vlans', 'domains', 'models', 'subnets', 'typeFields', 'racks', 'policy', 'feedOn', 'feedSync', 'ldap', 'lansweeper', 'mapPos', 'plans', 'typeMap', 'modelMap', 'skipIpOnly', 'backupKeep', 'useLansweeper', 'useAd', 'useGraph', 'lsSource', 'fillGraph', 'fillAd', 'mergeTwins', 'adLocMap', 'locMap', 'locFromOffice', 'adLocAuto', 'fieldOrder', 'fieldMode', 'fieldNewest', 'hiddenParts', 'stocktakes', 'intake', 'peopleNotSame', 'groupRoles', 'lifecycle', 'support'];
const KINDS = ['object', 'rel', 'user', 'type', 'history', 'setting'];
/* The largest inventory stored: generous (5000 devices with their software are about 11 MB), it only guards against a
   runaway import. A page save is limited to 30 MB before it gets here. The devices' history is not counted in it: it
   grows with every sync, and is held short per device instead (HISTORY_KEEP), under a limit of its own. */
export const MAX_BYTES = 100 * 1024 * 1024;
export const HISTORY_MAX_BYTES = 400 * 1024 * 1024;
/* What is stored, in bytes: the inventory without the history, and the history. For the limits and for Health. */
export const storedSizes = db => {
  const r = db.prepare("SELECT COALESCE(SUM(CASE WHEN kind != 'history' THEN LENGTH(data) END), 0) AS inv, COALESCE(SUM(CASE WHEN kind = 'history' THEN LENGTH(data) END), 0) AS hist FROM docs").get();
  return { inventory: r.inv, history: r.hist };
};
const MAX_CHANGES = 5000;
const DEFAULT_POLICY = { ip: true, ip6: true, mac: true, os: true, model: true, cpu: true, ram: true, fw: true, boot: true, disk: false, patch: true, av: false, domain: true, user: false, loc: false,
  software: true, links: true, dept: true, ipRoom: true,
  mask: true, gateway: true, dns: true, dhcp: true, purchased: true, warranty: true };

/* One key per stored record, used for revisions: "object|o101", "setting|locs". */
export const docKey = (kind, id) => kind + '|' + id;

/* A tag that changes with every write: revisions only ever go up (a delete bumps its record's too). Cheap to read,
   so a page that asks whether anything changed is answered without loading the inventory. */
/* One setting, read from its own row: for a job that needs one value, not the whole inventory. */
export const settingOf = (db, id) => { const r = db.prepare("SELECT data FROM docs WHERE kind = 'setting' AND id = ?").get(id); return r ? JSON.parse(r.data) : undefined; };
export const stateTag = db => { const r = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(rev), 0) AS s FROM revs').get(); return `${r.n}.${r.s}`; };
/* The running number of the last write (see db.js), and the records written after since: [{ kind, id, rev, data }]
   with data null for a record deleted. null when there are more than max (the page then loads everything). */
export const stateSeq = db => db.prepare('SELECT COALESCE(MAX(seq), 0) AS n FROM revs').get().n;
export function changesSince(db, since, max = 2000) {
  const rows = db.prepare('SELECT kind, id, rev FROM revs WHERE seq > ? ORDER BY seq LIMIT ?').all(since, max + 1);
  if (rows.length > max) return null;
  const get = db.prepare('SELECT data FROM docs WHERE kind = ? AND id = ?');
  return rows.filter(r => r.kind !== 'setting' || SETTING_KEYS.includes(r.id)).map(r => {
    const d = get.get(r.kind, r.id);
    let data = d ? JSON.parse(d.data) : null;
    if (data && r.kind === 'setting' && r.id === 'policy') data = { ...DEFAULT_POLICY, ...data };   /* as loadState gives it */
    return { kind: r.kind, id: r.id, rev: r.rev, data };
  });
}
export function revsOf(db) {
  const m = {};
  for (const r of db.prepare('SELECT kind, id, rev FROM revs').all()) m[docKey(r.kind, r.id)] = r.rev;
  return m;
}

/* What a new server starts with; a setting that is not stored has this value. */
export const blankState = () => ({ objs: [], rels: [], users: [], types: {}, history: {}, locs: [], sites: [], vlans: [], domains: [], typeFields: {}, racks: [], policy: null, feedOn: true, feedSync: true, ldap: null, mapPos: {}, seq: 100, codeN: 0, rseq: 0 });
/* history: false leaves the devices' history out (most of the inventory's bulk), for a job that does not need it. */
export function loadState(db, { history = true } = {}) {
  const rows = db.prepare(history ? 'SELECT kind, id, data FROM docs' : "SELECT kind, id, data FROM docs WHERE kind != 'history'").all();
  const s = blankState();
  for (const r of rows) {
    const v = JSON.parse(r.data);
    if (r.kind === 'object') s.objs.push(v);
    else if (r.kind === 'rel') s.rels.push(v);
    else if (r.kind === 'user') s.users.push(v);
    else if (r.kind === 'type') s.types[r.id] = v;
    else if (r.kind === 'history') s.history[r.id] = v;
    else if (r.kind === 'setting' && SETTING_KEYS.includes(r.id)) s[r.id] = v;
  }
  s.empty = rows.length === 0;
  /* A new server starts with the same feed policy as the page, so nothing is missing on either side. */
  /* A saved policy gets the fields added since it was saved, with their defaults; what it says stays. */
  s.policy = { ...DEFAULT_POLICY, ...(s.policy || {}) };
  s.revs = revsOf(db);
  return s;
}

/* A record's revision goes up by one with every write, so a page that saves from an older one is told of the conflict. */
const bumpRev = (db, kind, id) => db.prepare('INSERT INTO revs (kind, id, rev) VALUES (?, ?, 1) ON CONFLICT(kind, id) DO UPDATE SET rev = rev + 1').run(kind, String(id));
/* Tables made only once their feature is first used. */
const hasTable = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
/* The connections to other systems, as the app keeps them: the directory and Microsoft Graph settings, Graph's
   certificates with their sealed private keys, the Lansweeper API settings and push token. What the server's
   environment sets (NI_LDAP_*, NI_GRAPH_*, the service passwords) is outside the app and stays. */
/* Settings only an admin's page gets: who the weekly e-mail goes to, the backups and their copy, the restore test, the
   roles from groups. Nobody else's page uses them. */
export const ADMIN_SETTINGS = ['digest', 'digestRun', 'viewMailRuns', 'smtp', 'backupExport', 'backupExportRun', 'restoreTest', 'autoBackups', 'backupKeep', 'groupRoles'];
export const CONNECTION_SETTINGS = ['ldap', 'ldapCa', 'graph', 'graphCerts', 'graphUnmatched', 'graphAmbiguous', 'graphFields', 'adUnmatched', 'adPrintQueues', 'syncRuns', 'feedRequest', 'testRuns', 'lansweeper'];
/* Disconnect: removes the connection settings listed above, the Lansweeper push token, Graph's stored keys and every
   sealed app secret (the passwords saved in Settings), in one transaction. Only an admin's POST /api/connections/clear
   calls it. */
/* The lists about devices that the syncs keep (the changes of each run, the devices Entra or AD could not match):
   emptied when the inventory is cleared, as they are about devices that are gone. The next syncs fill them again. */
export const SYNC_LISTS = ['syncChanges', 'graphUnmatched', 'graphAmbiguous', 'adUnmatched'];
export function clearSyncLists(db) {
  db.exec('BEGIN');
  try {
    for (const id of SYNC_LISTS) if (db.prepare("DELETE FROM docs WHERE kind = 'setting' AND id = ?").run(id).changes) bumpRev(db, 'setting', id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
export function clearConnections(db) {
  db.exec('BEGIN');
  try {
    for (const id of CONNECTION_SETTINGS) {
      /* The revision goes up, never back to 0, so a page still holding the old one cannot save it back. */
      if (db.prepare("DELETE FROM docs WHERE kind = 'setting' AND id = ?").run(id).changes) bumpRev(db, 'setting', id);
    }
    db.exec('DELETE FROM feed_token');
    if (hasTable(db, 'graph_keys')) db.exec('DELETE FROM graph_keys');
    if (hasTable(db, 'app_secrets')) db.exec("DELETE FROM app_secrets WHERE name <> 'ldapLoginHost'");   /* not which directory sign-ins were set up for */
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
/* Factory reset: everything goes but the account asking and its sessions: the inventory, the users, the connections
   with Graph's keys, the entry sheets, and the backups when asked. The audit log is kept and records it. The next load
   starts as a new server does. */
export function factoryReset(db, keepUserId, { backups = false } = {}) {
  const me = loadState(db).users.find(u => String(u.id) === String(keepUserId));
  db.exec('BEGIN');
  try {
    /* Every record goes; its revision goes up instead of away, so a page still open from before cannot save into the new start. */
    for (const r of db.prepare('SELECT kind, id FROM docs').all()) bumpRev(db, r.kind, r.id);
    db.exec('DELETE FROM docs; DELETE FROM plan_images; DELETE FROM feed_token;');
    if (hasTable(db, 'device_images')) db.exec('DELETE FROM device_images');
    if (hasTable(db, 'graph_keys')) db.exec('DELETE FROM graph_keys');
    if (hasTable(db, 'sheets')) db.exec('DELETE FROM sheets');
    if (hasTable(db, 'app_secrets')) db.exec('DELETE FROM app_secrets');
    /* API tokens too: an outside tool must not keep reading what is entered after the reset. */
    if (hasTable(db, 'api_tokens')) db.exec('DELETE FROM api_tokens');
    if (backups) { db.exec('DELETE FROM backups'); if (hasTable(db, 'backup_parts')) db.exec('DELETE FROM backup_parts'); }
    db.prepare('DELETE FROM credentials WHERE user_id != ?').run(keepUserId);
    db.prepare('DELETE FROM sessions WHERE user_id != ?').run(keepUserId);
    if (me) db.prepare('INSERT INTO docs (kind, id, data) VALUES (?, ?, ?)').run('user', String(me.id), JSON.stringify(me));
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/* What a custom icon may hold: the elements and attributes of public/js/svg-rules.js (the page cleans an upload down to
   the same), and no script, entity or markup declaration. */
const SVG_BAD = /javascript:|<!|<\?|&#|\\/i;
/* Comments (an icon set's licence line) carry nothing drawn: they are taken out, not refused. */
export const svgWithoutComments = text => text.replace(/<!--[\s\S]*?-->/g, '');
/* Every element is a shape and every attribute one the page keeps (names checked with the quoted values taken out, so
   "<svg/onload=…>" is caught as well as " onload="). */
/* A tag's attributes run to the first > outside quotes: a > inside a quoted value does not end the tag early, so no
   attribute after it goes unchecked. */
export const svgProblem = text => SVG_BAD.test(text) || [...text.matchAll(/<\s*(\/?)\s*([^\s/>]+)((?:"[^"]*"|'[^']*'|[^'">])*)>?/g)].some(([, , name, attrs]) =>
  !SVG_ELEMENTS.includes(name.toLowerCase())
  || [...attrs.replace(/"[^"]*"|'[^']*'/g, '""').matchAll(/([^\s=/"'>]+)\s*(=|(?=[\s/>]|$))/g)].some(m => !SVG_ATTRS.includes(m[1].toLowerCase())));

/* The types the page knows out of the box, and the statuses. Keep in step with TYPES and STATUS in public/js/01-core.js. */
export const KNOWN_TYPES = ['pc', 'notebook', 'camera', 'bmc', 'server', 'vm', 'accesspoint', 'sip', 'mobile', 'monitor', 'switch', 'printer', 'patch', 'router', 'firewall', 'modem', 'storage', 'android', 'ios', 'rack', 'other', 'pbx', 'plc', 'timeclock'];
/* A device is in use, in stock or retired. Not in use and In repair, from before 0.9.88, are In stock now: a save that
   still sends them (a page not reloaded yet, a backup) is taken as In stock. */
const STATUSES = ['active', 'stock', 'retired'];
export const LEGACY_STATUS = ['unused', 'repair'];
/* patched: a patch cord from a panel port (fromPort) to a switch port. */
const REL_KINDS = ['attached', 'hosted', 'connected', 'uplink', 'patched'];
/* A user id that is free: the directory's ids come from the login, and a login can change after the id was made. */
export const freeUserId = (users, id) => { let n = 1, out = id; while (users.some(u => String(u.id) === out)) out = id + '-' + (++n); return out; };

/* The rules a whole inventory must follow before it is stored. Something not in the expected form (a null where a
   record belongs) is refused like any other wrong value, not answered with a server error. */
/* size: false skips measuring the whole inventory (a page save measures what it adds instead, see applyChanges). */
/* Floor plans as the page keeps them: names, sites, rooms and texts of a sane length, coordinates as numbers, and not
   more of anything than a plan can hold. What else a plan carries is left as it is. */
export function plansProblem(plans) {
  if (plans === undefined) return '';
  const str = (v, n) => v === undefined || v === null || (typeof v === 'string' && v.length <= n);
  const num = v => v === undefined || (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e6);
  const box = r => !!r && typeof r === 'object' && ['x', 'y', 'w', 'h'].every(k => num(r[k]));
  if (!Array.isArray(plans) || plans.length > 200) return 'Floor plans are a list of up to 200.';
  for (const p of plans) {
    if (!p || typeof p !== 'object' || !str(p.id, 40) || !str(p.name, 120) || !str(p.site, 200)) return 'A floor plan has an id, a name and a site.';
    if (p.areas !== undefined && (!Array.isArray(p.areas) || p.areas.length > 500 || !p.areas.every(a => a && typeof a === 'object' && str(a.id, 40) && str(a.name, 120) && str(a.room, 200) && str(a.color, 20) && box(a)
      && (a.rects === undefined || (Array.isArray(a.rects) && a.rects.length <= 50 && a.rects.every(box)))))) return `The areas of the floor plan ${String(p.name).slice(0, 60)} are not as a plan keeps them.`;
    if (p.labels !== undefined && (!Array.isArray(p.labels) || p.labels.length > 500 || !p.labels.every(l => l && typeof l === 'object' && str(l.id, 40) && str(l.text, 200) && l.x !== undefined && l.y !== undefined && num(l.x) && num(l.y)))) return `The texts on the floor plan ${String(p.name).slice(0, 60)} are not as a plan keeps them.`;
  }
  return '';
}
export function checkState(s, { size = true, newRels = null, portRels = null } = {}) {
  for (const o of (s && Array.isArray(s.objs) ? s.objs : [])) if (o && LEGACY_STATUS.includes(o.status)) o.status = 'stock';
  try { checkStateRules(s, size, newRels, portRels); }
  catch (e) { if (e instanceof TypeError) throw new HttpError(400, 'Part of the inventory is not in the expected form.'); throw e; }
}
/* The checks of checkState: throws an HttpError 400 at the first rule broken (413 when the inventory is too large).
   Kept apart so a TypeError from a malformed record is answered as a 400 there. It also tidies a few values in place:
   the old roles and statuses, a missing role or status, addresses in their stored form, comments in icons. */
/* The types that have ports (public/js/01-core.js PORTED). */
const PORTED_T = ['switch', 'router', 'firewall', 'server'];
function checkStateRules(s, size = true, newRels = null, portRels = null) {
  /* The links the port rule is asked of: new ones, and those whose port changed. */
  const portCheck = id => !!((newRels && newRels.has(String(id))) || (portRels && portRels.has(String(id))));
  const bad = msg => { throw new HttpError(400, msg); };
  /* Every list holds records, so a null or a list inside one is refused, not thrown on. */
  for (const [name, list] of [['objects', s.objs], ['relations', s.rels], ['users', s.users]]) if (Array.isArray(list) && !list.every(x => x && typeof x === 'object' && !Array.isArray(x))) bad(`The ${name} must be a list of records.`);
  /* The VLAN list: one entry per VLAN ID (1 to 4094), with a name. */
  if (s.vlans !== undefined) {
    if (!Array.isArray(s.vlans)) bad('The VLAN list must be a list.');
    else {
      const seen = new Set();
      for (const v of s.vlans) {
        if (v.desc !== undefined && (typeof v.desc !== 'string' || v.desc.length > 120)) bad(`VLAN ${v.vid}: the description is text of up to 120 characters.`);
        if (!Number.isInteger(v.vid) || v.vid < 1 || v.vid > 4094) bad(`VLAN ID ${v.vid} is not a number from 1 to 4094.`);
        if (seen.has(v.vid)) bad(`VLAN ${v.vid} is listed twice.`);
        seen.add(v.vid);
        if (typeof v.name !== 'string' || !v.name.trim() || v.name.length > 60) bad(`VLAN ${v.vid} needs a name of up to 60 characters.`);
      }
    }
  }
  if (s.fieldLayout !== undefined) {
    const ok = s.fieldLayout && typeof s.fieldLayout === 'object' && !Array.isArray(s.fieldLayout) && Object.values(s.fieldLayout).every(l => l && typeof l === 'object'
      && (l.order === undefined || (Array.isArray(l.order) && l.order.every(k => typeof k === 'string' && k.length <= 60)))
      && (l.hidden === undefined || (Array.isArray(l.hidden) && l.hidden.every(k => typeof k === 'string' && k.length <= 60)))
      && (l.labels === undefined || (l.labels && typeof l.labels === 'object' && Object.values(l.labels).every(v => typeof v === 'string' && v.length <= 40)))
      && (l.card === undefined || (Array.isArray(l.card) && l.card.length <= 5 && l.card.every(k => typeof k === 'string' && k.length <= 60))));
    if (!ok) bad('The field layout of a type is a list of names, hidden names, new labels and up to four card lines.');
  }
  if (s.subnets !== undefined) {
    if (!Array.isArray(s.subnets)) bad('The subnets must be a list.');
    for (const n of s.subnets) { const problem = subnetProblem(n); if (problem) bad(problem); }
    const overlap = overlapProblem(s.subnets); if (overlap) bad(overlap);
  }
  /* The company the inventory belongs to: its name and logo on entry sheets. The logo is a PNG or JPEG, at most about 400 KB. */
  if (s.company !== undefined) {
    const c = s.company;
    if (!c || typeof c !== 'object' || Array.isArray(c)) bad('The company is a record.');
    if (c.name !== undefined && (typeof c.name !== 'string' || c.name.length > 80)) bad('The company name is text of up to 80 characters.');
    if (c.logo !== undefined && c.logo !== '' && (typeof c.logo !== 'string' || c.logo.length > 560000 || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(c.logo))) bad('The company logo is a PNG or JPEG of up to about 400 KB.');
  }
  if (s.graph !== undefined) { const p = graphSettingsProblem(s.graph); if (p) bad(p); }
  /* AD's location texts mapped to rooms here (Settings → Locations): text → 'Site / Room', each up to 200 characters. */
  /* The store room of each site (Settings → Locations): where taking a device back puts it. */
  if (s.stockRooms !== undefined && (!s.stockRooms || typeof s.stockRooms !== 'object' || Array.isArray(s.stockRooms) || Object.keys(s.stockRooms).length > 200
    || Object.entries(s.stockRooms).some(([k, v]) => k.length > 120 || typeof v !== 'string' || v.length > 240))) bad('The store rooms are one room per site.');
  /* Saved views of the device list (the sidebar's Views), shared by all. */
  { const p = savedViewsProblem(s.savedViews); if (p) bad(p); }
  for (const m of ['adLocMap', 'locMap']) if (s[m] !== undefined && (!s[m] || typeof s[m] !== 'object' || Array.isArray(s[m]) || Object.keys(s[m]).length > 1000
    || Object.entries(s[m]).some(([k, v]) => !k || k.length > 200 || typeof v !== 'string' || !v || v.length > 200))) bad('Location texts map to rooms.');
  /* The sources of each field, in their order (Settings → Data sources). */
  { const p = fieldOrderProblem(s.fieldOrder); if (p) bad(p); }
  { const p = fieldModeProblem(s.fieldMode); if (p) bad(p); }
  { const p = fieldNewestProblem(s.fieldNewest); if (p) bad(p); }
  /* Parts of the app turned off as views (Settings → Company): floor plans, network, racks. */
  if (s.hiddenParts !== undefined && s.hiddenParts !== null && (!Array.isArray(s.hiddenParts) || s.hiddenParts.length > 3 || new Set(s.hiddenParts).size !== s.hiddenParts.length
    || s.hiddenParts.some(x => !['plans', 'network', 'racks'].includes(x)))) bad('The parts of the app turned off are floor plans, network and racks.');
  if (s.groupRoles !== undefined && s.groupRoles !== null) { const p = groupRolesProblem(s.groupRoles); if (p) bad(p); }
  { const p = lifecycleProblem(s.lifecycle); if (p) bad(p); }
  { const p = supportProblem(s.support); if (p) bad(p); }
  { const p = whereDaysProblem(s.whereDays); if (p) bad(p); }
  /* Inventory checks (the Inventory check view): started, finished, what they found. */
  { const p = stocktakesProblem(s.stocktakes); if (p) bad(p); }
  { const p = plansProblem(s.plans); if (p) bad(p); }
  if (s.peopleNotSame !== undefined && (!Array.isArray(s.peopleNotSame) || s.peopleNotSame.length > 5000 || s.peopleNotSame.some(x => typeof x !== 'string' || x.length > 200))) bad('The people marked as not the same are a list of pairs.');
  if (s.adLocAuto !== undefined && (typeof s.adLocAuto !== 'string' || s.adLocAuto.length > 200)) bad('Rooms from AD\'s location are made in a site, named.');
  for (const k of ['fillGraph', 'fillAd', 'mergeTwins', 'locFromOffice', 'useAd', 'useGraph']) if (s[k] !== undefined && typeof s[k] !== 'boolean') bad(`${k} is on or off.`);
  /* Where each source's new devices go: Pending devices (the default) or straight into the inventory. */
  if (s.intake !== undefined && s.intake !== null && (typeof s.intake !== 'object' || Array.isArray(s.intake)
    || Object.entries(s.intake).some(([k, v]) => !INTAKE_SOURCES.includes(k) || !['review', 'direct'].includes(v)))) bad('New devices go to review or straight in, for Lansweeper, AD and Graph.');
  { const p = scheduleProblem(s.syncSchedule); if (p) bad(p); }
  /* The type rules: null for the ones shipped, or the list edited in Settings → Feed. */
  if (s.typeRules !== undefined && s.typeRules !== null) { const p = typeRulesProblem(s.typeRules, new Set([...KNOWN_TYPES, ...Object.keys(s.types || {})])); if (p) bad(p); }
  /* The contacts who look after devices (internal staff and IT partners). */
  if (s.contacts !== undefined) { const p = contactsProblem(s.contacts); if (p) bad(p); }
  /* Contracts and licences, and the currency their costs are in. */
  if (s.contracts !== undefined) { const p = listProblem(s.contracts, contractProblem, 'contracts'); if (p) bad(p); }
  if (s.licences !== undefined) { const p = listProblem(s.licences, licenceProblem, 'licences'); if (p) bad(p); }
  if (s.currency !== undefined && (typeof s.currency !== 'string' || !/^[A-Za-z€$£¥]{1,5}$/.test(s.currency))) bad('The currency is a short code such as CHF or EUR.');
  if (s.models !== undefined && (!Array.isArray(s.models) || !s.models.every(m => typeof m === 'string' && m.trim() && m.length <= 120))) bad('A model name is up to 120 characters.');
  if (s.modelMap !== undefined) {
    const pairs = s.modelMap && typeof s.modelMap === 'object' && !Array.isArray(s.modelMap) ? Object.entries(s.modelMap) : null;
    if (!pairs || !pairs.every(([from, to]) => from.trim() && from.length <= 120 && typeof to === 'string' && to.trim() && to.length <= 120)) bad('A model name is up to 120 characters.');
  }
  if (s.autoBackups !== undefined && typeof s.autoBackups !== 'boolean') bad('Automatic backups is yes or no.');
  if (s.domains !== undefined) {
    const names = Array.isArray(s.domains) ? s.domains.map(d => d && d.name) : null;
    if (!names || !s.domains.every(d => d && typeof d === 'object' && typeof d.name === 'string' && d.name.trim() && d.name.length <= 60 && (d.desc === undefined || (typeof d.desc === 'string' && d.desc.length <= 120))) || new Set(names).size !== names.length)
      bad('Domains must be a list of different names of up to 60 characters, each with an optional description.');
  }
  /* The fields a type has beyond the built-in ones: a key, a label, and text or number. */
  if (s.typeFields !== undefined) {
    if (!s.typeFields || typeof s.typeFields !== 'object' || Array.isArray(s.typeFields)) bad('The fields per type must be an object.');
    else for (const [t, list] of Object.entries(s.typeFields)) {
      if (!Array.isArray(list)) bad(`The fields of ${t} must be a list.`);
      const keys = new Set();
      for (const f of list) {
        if (!f || !/^[a-z][a-z0-9_]{0,30}$/.test(f.key)) bad(`A field of ${t} needs a key of lowercase letters, digits and underscores.`);
        if (keys.has(f.key)) bad(`The field ${f.key} of ${t} is listed twice.`);
        keys.add(f.key);
        if (typeof f.label !== 'string' || !f.label.trim() || f.label.length > 40) bad(`A field of ${t} needs a label of up to 40 characters.`);
        if (!['text', 'number'].includes(f.kind)) bad(`The field ${f.label} of ${t} is text or number.`);
      }
    }
  }
  if (!Array.isArray(s.objs) || !Array.isArray(s.rels) || !Array.isArray(s.users) || !Array.isArray(s.locs)) bad('The inventory must list objects, relations, users and locations.');
  /* Locations and sites are names the page splits and shows: an entry that is not one would leave it blank for everyone. */
  for (const [list, what] of [[s.locs, 'location'], [s.sites, 'site']]) {
    if (list === undefined) continue;
    if (!Array.isArray(list)) bad(`The ${what}s must be a list.`);
    for (const v of list) if (typeof v !== 'string' || !v.trim() || v.length > 200) bad(`Every ${what} is a name of up to 200 characters.`);
  }
  if (s.typeMap !== undefined && s.typeMap !== null && (typeof s.typeMap !== 'object' || Array.isArray(s.typeMap) || Object.values(s.typeMap).some(v => typeof v !== 'string'))) bad('The Lansweeper type mappings are names of types.');
  if (s.racks !== undefined && !Array.isArray(s.racks)) bad('Racks must be a list.');
  if (!s.types || typeof s.types !== 'object' || !s.history || typeof s.history !== 'object') bad('Types and history must be objects.');
  /* A software line's whole list (software-changes.js swOf): { a, r, u } of short string tuples, at most 100 of each. */
  const tup = (x, n) => Array.isArray(x) && x.length === n && x.every((v, i) => typeof v === 'string' && v.length <= (i ? 100 : 200));
  const swOk = sw => !!sw && typeof sw === 'object' && !Array.isArray(sw) && Object.keys(sw).every(k => ['a', 'r', 'u'].includes(k))
    && ['a', 'r', 'u'].every(k => sw[k] === undefined || (Array.isArray(sw[k]) && sw[k].length <= 100 && sw[k].every(x => tup(x, k === 'u' ? 3 : 2))));
  /* A record's history is a list of { t, msg }: the syncs add to it, so anything else there would stop every sync. */
  for (const [k, h] of Object.entries(s.history)) {
    if (!Array.isArray(h) || h.some(e => !e || typeof e !== 'object' || Array.isArray(e) || typeof e.msg !== 'string' || e.msg.length > 5000 || (e.t !== undefined && typeof e.t !== 'string') || (e.sw !== undefined && !swOk(e.sw)))) bad(`The history of ${k} is a list of entries, each a time and a text.`);
  }
  /* A type's name is shown as text everywhere; angle brackets have no place in it. */
  for (const [k, t] of Object.entries(s.types)) for (const f of ['label', 'short']) {
    if (t && t[f] !== undefined && (typeof t[f] !== 'string' || t[f].length > 60 || /[<>]/.test(t[f]))) bad(`The ${f === 'label' ? 'name' : 'short name'} of the type ${k} is text of up to 60 characters, without < or >.`);
  }
  /* A type's colour and icon are drawn into every page: the page cleans an uploaded icon, and the server takes only what
     that cleaning leaves (shapes, no scripts, handlers, styles or links), so a save sent around the page cannot add any. */
  for (const [k, t] of Object.entries(s.types)) {
    if (!t || typeof t !== 'object') bad(`The type ${k} must be a record.`);
    if (typeof t.svgInner === 'string') t.svgInner = svgWithoutComments(t.svgInner);
    if (t.color !== undefined && (typeof t.color !== 'string' || !/^#[0-9a-f]{3,8}$/i.test(t.color))) bad(`The colour of the type ${k} must be a hex colour such as #3a7bd5.`);
    if (t.svgView !== undefined && (typeof t.svgView !== 'string' || !/^-?[\d.]+([\s,]+-?[\d.]+){3}$/.test(t.svgView))) bad(`The icon of the type ${k} has a viewBox that is not four numbers.`);
    if (t.svgInner !== undefined && (typeof t.svgInner !== 'string' || t.svgInner.length > 20000 || svgProblem(t.svgInner))) bad(`The icon of the type ${k} has something besides shapes. Upload it again.`);
  }
  /* The directory settings never name the LAPS password or BitLocker data (server/ldap.js says the same at connect). */
  if (s.ldap && typeof s.ldap === 'object' && /ms-?mcs-?admpwd|mslaps-|msfve-/i.test([s.ldap.loginAttr, s.ldap.userFilter, s.ldap.computerBase].join(' '))) bad('The directory settings name a LAPS or BitLocker attribute. The inventory never reads those.');
  for (const u of s.users) {
    if (!u || typeof u !== 'object' || typeof u.id !== 'string' || !u.id) bad('Every user needs an id.');
    /* A person saved without a role (named as a device's user, imported) has no access until an admin gives one. One
       with a login from an older version, who could sign in as a viewer, keeps that. */
    if (u.role === undefined) u.role = u.login ? 'viewer' : 'none';
    /* none: known to the inventory (it names their devices) but no access to it, until an admin gives a role. */
    /* The editor role of older versions is gone: such a person reads, as a viewer. */
    if (u.role === 'editor') u.role = 'viewer';
    if (!['admin', 'viewer', 'none'].includes(u.role)) bad('A user\'s role must be admin, viewer or none.');
    if (u.active !== undefined && typeof u.active !== 'boolean') bad('Active must be yes or no.');
    if (u.leftAt !== undefined && (typeof u.leftAt !== 'string' || u.leftAt.length > 40 || !Date.parse(u.leftAt))) bad('When a person left must be a date.');
    if (u.leftBy !== undefined && typeof u.leftBy !== 'boolean') bad('When a person left must be a date.');
    if (u.entraOff !== undefined && typeof u.entraOff !== 'boolean') bad('Switched off by Entra is yes or no.');
    if (u.own !== undefined && typeof u.own !== 'boolean') bad('Own devices only is yes or no.');
    if (u.roleBy !== undefined && (typeof u.roleBy !== 'string' || u.roleBy.length > 300)) bad('The group a role came from is a name.');
    if (u.entraGroupsAt !== undefined && (typeof u.entraGroupsAt !== 'string' || !Date.parse(u.entraGroupsAt))) bad('When the Entra groups were read is a date.');
    if (u.groupDns !== undefined && (!Array.isArray(u.groupDns) || u.groupDns.length > 500 || u.groupDns.some(g => typeof g !== 'string' || g.length > 1000))) bad('The directory groups of a person are a list of names.');
    if (u.entraGroups !== undefined && (!Array.isArray(u.entraGroups) || u.entraGroups.length > 500 || u.entraGroups.some(g => typeof g !== 'string' || g.length > 64))) bad('The Entra groups of a person are a list of IDs.');
    if (u.sites !== undefined && (!Array.isArray(u.sites) || u.sites.length > 50 || u.sites.some(x => typeof x !== 'string' || x.length > 120))) bad('The sites a person may see are a list of site names.');
    if (u.aliases !== undefined && (!Array.isArray(u.aliases) || u.aliases.length > 20 || u.aliases.some(a => typeof a !== 'string' || a.length > 120))) bad('Other names of a person are a short list of text.');
    if (u.login !== undefined && (typeof u.login !== 'string' || u.login.length > 200)) bad('A login must be short text.');
    /* Title, phones, office, manager and e-mail, from the directory or Entra (from says which). */
    if (u.profile !== undefined && (!u.profile || typeof u.profile !== 'object' || Array.isArray(u.profile) || Object.values(u.profile).some(v => typeof v !== 'string' || v.length > 200))) bad('What the directory says of a person is an object of short texts.');
  }
  /* A login names one account: sign-in picks the first match, so a second one would lock its owner out. */
  const logins = new Map();
  for (const u of s.users) {
    if (!u.login) continue;
    const key = u.login.toLowerCase();
    if (logins.has(key) && logins.get(key) !== u.id) bad(`The login ${u.login} is already used by another user.`);
    logins.set(key, u.id);
  }
  const ids = s.objs.map(o => o.id);
  if (new Set(ids).size !== ids.length) bad('Two objects have the same id.');
  if (ids.some(id => typeof id !== 'string' || !id)) bad('Every object needs an id.');
  /* The page cannot show an object with an unknown type or status, or a relation to an object that is not there. */
  const types = new Set([...KNOWN_TYPES, ...Object.keys(s.types)]);
  for (const o of s.objs) {
    if (o.status === undefined) o.status = 'active';   /* a hand-written object is in use until it says otherwise */
    if (!types.has(o.type)) bad(`${o.name || o.id} has an unknown type: ${o.type}.`);
    if (!STATUSES.includes(o.status)) bad(`${o.name || o.id} has an unknown status: ${o.status}.`);
    if (typeof o.name !== 'string' || !o.name.trim()) bad('Every device needs a name.');
    /* Its links (web interface, shares): only addresses that cannot run anything in the page (public/js/links.js). */
    if (o.urls !== undefined) { const p = linksProblem(o.urls); if (p) bad(`${o.name}: ${p}`); }
    if (o.maint !== undefined) { const p = maintProblem(o.maint); if (p) bad(`${o.name}: ${p}`); }
    /* Its responsibles name a contact by id. One deleted since is cleared by the page; a dangling id only shows as none. */
    for (const k of ['respIn', 'respEx']) if (o[k] !== undefined && o[k] !== null && (typeof o[k] !== 'string' || o[k].length > 40)) bad(`${o.name}: the ${k === 'respIn' ? 'internal' : 'external'} responsible is not a contact.`);
    /* Addresses are checked and written in their stored form, however the object arrived. */
    for (const k of ['ip', 'ip6', 'mac']) { if (o[k] === undefined) continue; const r = checkAddress(k, o[k]); if (!r.ok) bad(`${o.name}: ${r.msg}`); o[k] = r.value; }
    if (o.price !== undefined && (typeof o.price !== 'number' || !Number.isFinite(o.price) || o.price < 0 || o.price > 1e9)) bad(`${o.name}: the price is a number of 0 or more.`);
    for (const k of ['name', 'purpose', 'model', 'serial', 'user', 'loc', 'os', 'cpu', 'ram', 'fw', 'domain', 'subnet', 'supplier', 'invoice']) if (o[k] !== undefined && (typeof o[k] !== 'string' || o[k].length > 500)) bad(`${o.name}: ${k} is too long or not text.`);
    if (o.custom !== undefined) {
      if (!o.custom || typeof o.custom !== 'object' || Array.isArray(o.custom)) bad(`${o.name}: its own fields must be an object.`);
      else for (const [k, v] of Object.entries(o.custom)) if (v !== null && !(typeof v === 'string' && v.length <= 500) && !(typeof v === 'number' && Number.isFinite(v))) bad(`${o.name}: the value of ${k} is text of up to 500 characters or a number.`);
    }
    if (o.ports !== undefined && (!Number.isInteger(o.ports) || o.ports < 0 || o.ports > 1000)) bad(`${o.name}: the port count must be a whole number from 0 to 1000.`);
    /* A port group names a range of the ports (copper and SFP together), with an optional kind. Groups do not overlap. */
    if (o.portGroups !== undefined) {
      if (!Array.isArray(o.portGroups)) bad(`${o.name}: port groups must be a list.`);
      else {
        const total = (o.ports || 0) + (o.sfp || 0);
        o.portGroups.forEach((g, i) => {
          if (!g || typeof g.name !== 'string' || !g.name.trim() || g.name.length > 60) bad(`${o.name}: a port group needs a name of up to 60 characters.`);
          if (!Number.isInteger(g.from) || !Number.isInteger(g.to) || g.from < 1 || g.to < g.from || g.to > total) bad(`${o.name}: port group ${g && g.name} is not a range of its ports.`);
          if (g.kind !== undefined && (typeof g.kind !== 'string' || g.kind.length > 20)) bad(`${o.name}: the kind of a port group is text of up to 20 characters.`);
          if (g.lag !== undefined && typeof g.lag !== 'boolean') bad(`${o.name}: a port group is marked as a link aggregate or not.`);
          if (o.portGroups.slice(0, i).some(p => g.from <= p.to && g.to >= p.from)) bad(`${o.name}: port groups ${g.name} and another overlap.`);
          /* A LAG link names the LAG, so two LAGs of one device cannot share a name. */
          if (g.lag && o.portGroups.slice(0, i).some(p => p.lag && String(p.name).toLowerCase() === String(g.name).toLowerCase())) bad(`${o.name}: two LAGs are named ${g.name}.`);
        });
      }
    }
    if (o.graph !== undefined && (!o.graph || typeof o.graph !== 'object' || Array.isArray(o.graph))) bad(`${o.name}: the Microsoft Graph data is an object.`);
    /* When it came into the inventory (added by hand, by a sync, or taken from Pending devices). */
    if (o.added !== undefined && (typeof o.added !== 'string' || o.added.length > 40 || !Date.parse(o.added) || Date.parse(o.added) > Date.now() + 864e5)) bad(`${o.name}: the date it was added is not a date.`);
    if (o.reported !== undefined && (!o.reported || typeof o.reported !== 'object' || typeof o.reported.text !== 'string' || o.reported.text.length > 500 || typeof o.reported.by !== 'string' || o.reported.by.length > 120 || !Date.parse(o.reported.at)
      || (o.reported.done !== undefined && (!o.reported.done || typeof o.reported.done !== 'object' || !Date.parse(o.reported.done.at) || typeof o.reported.done.by !== 'string' || o.reported.done.by.length > 120 || (o.reported.done.note !== undefined && (typeof o.reported.done.note !== 'string' || o.reported.done.note.length > 500)))))) bad(`${o.name}: a reported problem has its text, who and when.`);
    /* Which fields a directory filled in (fill.js), and what AD says of the computer account. */
    { const p = verifiedProblem(o.verified); if (p) bad(`${o.name}: ${p}`); }
    if (o.src !== undefined && (!o.src || typeof o.src !== 'object' || Array.isArray(o.src) || Object.values(o.src).some(v => !['hand', 'ls', 'graph', 'ad'].includes(v)))) bad(`${o.name}: the sources of its fields are hand, Lansweeper, Intune or AD.`);
    if (o.defender !== undefined && (!o.defender || typeof o.defender !== 'object' || Array.isArray(o.defender) || Object.values(o.defender).some(v => typeof v !== 'string' || v.length > 60))) bad(`${o.name}: what Defender says is an object of short texts.`);
    if (o.notTwin !== undefined && o.notTwin !== true) bad(`${o.name}: "not a duplicate" is set or left out.`);
    /* A device found by a sync and waiting in Pending devices: which source found it, when, and when it was ignored; part:
       merged into a device by hand as a part of it (a firewall's interface), which no sync takes the device's fields from. */
    if (o.review !== undefined && (!o.review || typeof o.review !== 'object' || Array.isArray(o.review) || !INTAKE_SOURCES.includes(o.review.src)
      || Object.entries(o.review).some(([k, v]) => !['src', 'at', 'ignored', 'merged', 'filled', 'moved', 'part', 'queues', 'vm'].includes(k) || (k === 'part' && v !== '1') || typeof v !== 'string' || v.length > (k === 'moved' || k === 'queues' ? 4000 : k === 'filled' ? 100 : 40)))) bad(`${o.name}: the review mark names its source and when.`);
    if (o.ad !== undefined && (!o.ad || typeof o.ad !== 'object' || Array.isArray(o.ad)
      || Object.values(o.ad).some(v => Array.isArray(v) ? v.length > 30 || v.some(x => typeof x !== 'string' || x.length > 60) : typeof v !== 'string' || v.length > 400))) bad(`${o.name}: the Active Directory data is an object of short texts.`);
    /* What each source says of a field ([value, as of]) and the source a person picked for it. */
    if (o.vals !== undefined && (!o.vals || typeof o.vals !== 'object' || Array.isArray(o.vals) || Object.values(o.vals).some(f => !f || typeof f !== 'object' || Array.isArray(f)
      || Object.entries(f).some(([src, v]) => !['ls', 'graph', 'ad', 'hand'].includes(src) || !Array.isArray(v) || v.length !== 2 || v.some(x => typeof x !== 'string' || x.length > 1000))))) bad(`${o.name}: what the sources say of its fields is not readable.`);
    if (o.pick !== undefined && (!o.pick || typeof o.pick !== 'object' || Array.isArray(o.pick) || Object.values(o.pick).some(v => !['ls', 'graph', 'ad', 'hand'].includes(v)))) bad(`${o.name}: a field follows a source that is not known.`);
    if (o.appsAt !== undefined && (typeof o.appsAt !== 'string' || o.appsAt.length > 30)) bad(`${o.name || o.id}: when its apps were read is a date and time.`);
    /* Where its software's history starts: the source and the day of its first list. */
    if (o.swBase !== undefined && (!o.swBase || typeof o.swBase !== 'object' || Array.isArray(o.swBase) || !['Lansweeper', 'Intune'].includes(o.swBase.src) || !/^\d{4}-\d\d-\d\d$/.test(String(o.swBase.at)) || Object.keys(o.swBase).length !== 2)) bad(`${o.name || o.id}: where its software's history starts is a source and a day.`);
    /* The print queues linked to a printer by hand (their names as compared), and where its queue says it is. */
    if (o.queues !== undefined && (!Array.isArray(o.queues) || o.queues.length > 50 || o.queues.some(k => typeof k !== 'string' || !k || k.length > 200))) bad(`${o.name || o.id}: the print queues linked to it are names.`);
    for (const f of ['adQueue', 'lsQueue']) if (o[f] !== undefined && (!o[f] || typeof o[f] !== 'object' || Array.isArray(o[f]) || Object.values(o[f]).some(v => typeof v !== 'string' || v.length > 200))) bad(`${o.name || o.id}: its print queue is a name, a server and a location.`);
    if (o.autopilot !== undefined && (!o.autopilot || typeof o.autopilot !== 'object' || Array.isArray(o.autopilot) || Object.values(o.autopilot).some(v => typeof v !== 'string' || v.length > 60))) bad(`${o.name}: what Autopilot says is an object of short texts.`);
    if (o.accessories !== undefined) {
      if (!Array.isArray(o.accessories) || o.accessories.length > 100) bad(`${o.name}: attachments must be a list of up to 100 items.`);
      else for (const a of o.accessories) {
        if (!a || typeof a.name !== 'string' || !a.name.trim() || a.name.length > 120) bad(`${o.name}: an attachment needs a name of up to 120 characters.`);
        if (a.kind !== undefined && (typeof a.kind !== 'string' || a.kind.length > 60)) bad(`${o.name}: the kind of an attachment is text of up to 60 characters.`);
        if (a.serial !== undefined && (typeof a.serial !== 'string' || a.serial.length > 60)) bad(`${o.name}: the serial of an attachment is text of up to 60 characters.`);
        /* A docking station merged in: its MAC address and the record Lansweeper sees it as. */
        for (const [k, n] of /** @type {[string, number][]} */ ([['mac', 40], ['seenAs', 120], ['ref', 60], ['linksAt', 40]])) if (a[k] !== undefined && (typeof a[k] !== 'string' || a[k].length > n)) bad(`${o.name}: the ${k} of an attachment is text of up to ${n} characters.`);
      }
    }
    if (o.notes !== undefined && (typeof o.notes !== 'string' || o.notes.length > 20000)) bad(`${o.name}: the notes are text of up to 20000 characters.`);
    if (o.entries !== undefined) {
      if (!Array.isArray(o.entries) || o.entries.length > 200) bad(`${o.name}: notes must be a list of up to 200 entries.`);
      else for (const e of o.entries) {
        if (!e || typeof e.title !== 'string' || !e.title.trim() || e.title.length > 120) bad(`${o.name}: an entry needs a title of up to 120 characters.`);
        if (e.text !== undefined && (typeof e.text !== 'string' || e.text.length > 2000)) bad(`${o.name}: an entry's text is up to 2000 characters.`);
        if (e.link !== undefined && (typeof e.link !== 'string' || e.link.length > 500 || !/^https?:\/\//i.test(e.link))) bad(`${o.name}: an attachment link must start with http:// or https://.`);
      }
    }
    if (o.pfx !== undefined && (typeof o.pfx !== 'string' || o.pfx.length > 20)) bad(`${o.name}: the port naming is text of up to 20 characters.`);
    if (o.portNotes !== undefined) {
      if (!o.portNotes || typeof o.portNotes !== 'object' || Array.isArray(o.portNotes)) bad(`${o.name}: port descriptions must be an object.`);
      else for (const [k, v] of Object.entries(o.portNotes)) if (!/^\d+$/.test(k) || typeof v !== 'string' || v.length > 120) bad(`${o.name}: a port description is text of up to 120 characters for a port number.`);
    }
    if (o.sfp !== undefined && (!Number.isInteger(o.sfp) || o.sfp < 0 || o.sfp > 1000)) bad(`${o.name}: the SFP port count must be a whole number from 0 to 1000.`);
    if (o.h !== undefined && (!Number.isInteger(o.h) || o.h < 1 || o.h > 200)) bad(`${o.name}: the height in U must be a whole number from 1 to 200.`);
    if (o.u != null && (!Number.isInteger(o.u) || o.u < 1 || o.u > 200)) bad(`${o.name}: the rack position must be a U from 1 to 200.`);
    if (o.units !== undefined && o.units !== null && (!Number.isInteger(o.units) || o.units < 1 || o.units > 200)) bad(`${o.name}: a rack is a whole number of 1 to 200 U high.`);
    /* A patch panel's wall outlets (public/js/cabling.js). */
    { const p = outletsProblem(o); if (p) bad(`${o.name}: ${p}`); }
  }
  /* An outlet name is used once across all panels. */
  { const p = outletClash(s.objs); if (p) bad(p); }
  const codes = s.objs.map(o => o.code).filter(Boolean);
  if (new Set(codes).size !== codes.length) bad('Two devices have the same code.');
  if (new Set(s.users.map(u => String(u.id))).size !== s.users.length) bad('Two users have the same id.');
  if (new Set(s.rels.map(r => String(r.id))).size !== s.rels.length) bad('Two relations have the same id.');
  const idSet = new Set(ids);
  const byId = new Map(s.objs.map(o => [o.id, o]));
  for (const r of s.rels) {
    if (!idSet.has(r.from) || !idSet.has(r.to)) bad('A relation points at a device that is not in the inventory.');
    if (r.id === undefined || r.id === null || r.id === '') bad('Every relation needs an id.');
    if (!REL_KINDS.includes(r.kind)) bad(`A relation has an unknown kind: ${r.kind}.`);
    if (r.vlan != null && !(s.vlans || []).some(v => v.vid === r.vlan)) bad(`A connection uses VLAN ${r.vlan}, which is not in the VLAN list.`);
    /* A LAG link joins a LAG on each device: the LAGs have the same members, and no single port is used. A LAG links one other LAG. */
    if (r.lag != null || r.fromLag != null) {
      const to = byId.get(r.to), fr = byId.get(r.from);
      const lagOf = (d, name) => (d && d.portGroups || []).find(g => g.lag && g.name === name);
      const tl = lagOf(to, r.lag), fl = lagOf(fr, r.fromLag);
      if (!tl || !fl) bad(`A LAG link needs a LAG on both devices.`);
      else if (r.port != null) bad(`A LAG link uses no single port.`);
      else if (tl.to - tl.from !== fl.to - fl.from) bad(`The LAGs of ${fr.name} and ${to.name} have different numbers of ports.`);
    } else if (typeof r.port === 'number') {
      const t = byId.get(r.to);
      if (t && t.type !== 'patch' && t.ports > 0 && (!Number.isInteger(r.port) || r.port < 1 || r.port > t.ports + (t.sfp || 0))) bad(`Port ${r.port} is not a port of ${t.name}.`);
      const inLag = (t && t.portGroups || []).find(g => g.lag && r.port >= g.from && r.port <= g.to);
      if (inLag) bad(`Port ${r.port} on ${t.name} is part of the LAG ${inLag.name}. Connect the LAG instead.`);
    }
    if (r.from === r.to) bad('A device cannot be related to itself.');
    /* A link the page adds follows the page's port rule (portRangeError): on a device with ports, a whole number among
       its ports (none before its ports are set up); on a patch panel, P01 up to its port count. */
    if (portCheck(r.id) && r.port != null && r.port !== '' && r.kind !== 'patched' && r.lag == null && r.fromLag == null) {
      const t = byId.get(r.to);
      if (t && t.type === 'patch') { const m = /^P(\d+)$/.exec(String(r.port)); if (!m || +m[1] < 1 || +m[1] > (+t.ports || 24)) bad(`${t.name} has ports P01 to P${String(+t.ports || 24).padStart(2, '0')}.`); }
      else if (t && (PORTED_T.includes(t.type) || t.ports > 0)) {
        const n = (+t.ports || 0) + (+t.sfp || 0);
        if (!n) bad(`${t.name} has no ports yet. Set its port count first.`);
        else if (!Number.isInteger(r.port) || r.port < 1 || r.port > n) bad(`${t.name} has ports 1 to ${n}.`);
      }
    }
    /* A relation the page adds or changes follows the same rule as the page (relations.js): the types fit, and a monitor
       or VM has one host that is not attached itself. Relations already stored are left as they are, so an inventory
       saved before the rule can still be saved. */
    if (newRels && newRels.has(String(r.id)) && r.kind !== 'patched') { const p = relationProblem(r.kind, byId.get(r.from), byId.get(r.to), s.rels, r); if (p) bad(p); }
    /* A patch cord runs from a panel port to a switch port; only a cord names the port it starts on. */
    if (r.kind === 'patched') { const p = cordProblem(r, id => byId.get(id)); if (p) bad(p); }
    else if (r.fromPort != null) bad('Only a patch cord starts on a port.');
  }
  /* A panel port has one patch cord. */
  const cords = new Set();
  for (const r of s.rels) if (r.kind === 'patched') {
    const k = r.from + '|' + r.fromPort;
    if (cords.has(k)) bad(`${byId.get(r.from).name} ${r.fromPort} has two patch cords.`);
    cords.add(k);
  }
  /* One device per port of a switch or patch panel; also on one whose ports are not set up yet, when the page adds the
     second link (two old ones there are left for the admin to sort out, so the inventory can still be saved). */
  const taken = new Map();
  for (const r of s.rels) {
    if (r.port == null || r.port === '') continue;
    const t = byId.get(r.to);
    /* "05" and 5 are one port. */
    const key = r.to + '|' + (/^\d+$/.test(String(r.port)) ? String(+r.port) : String(r.port)), first = taken.get(key);
    if (first != null && (t.type === 'patch' || t.ports > 0 || portCheck(r.id) || portCheck(first))) bad(`Port ${r.port} on ${t.name} is used twice.`);
    if (first == null) taken.set(key, String(r.id));
  }
  /* A LAG links one other LAG: each LAG on a device is used by at most one link. */
  const lagUsed = new Set();
  for (const r of s.rels) {
    if (r.lag != null) { const k = r.to + '|' + r.lag; if (lagUsed.has(k)) bad(`The LAG ${r.lag} is linked twice.`); lagUsed.add(k); }
    if (r.fromLag != null) { const k = r.from + '|' + r.fromLag; if (lagUsed.has(k)) bad(`The LAG ${r.fromLag} is linked twice.`); lagUsed.add(k); }
  }
  /* A device sits in one rack place: the rack exists, the U positions do not overlap, and a device on top of another is in the same rack. */
  const racks = new Set(s.objs.filter(o => o.type === 'rack').map(o => o.id));
  const used = {};
  for (const o of s.objs) {
    if (o.rack == null) continue;
    if (!racks.has(o.rack)) bad(`${o.name}: its rack does not exist.`);
    if (o.type === 'rack') bad(`${o.name}: a rack does not go in a rack.`);
    if (o.ontop != null) {
      const below = byId.get(o.ontop);
      if (o.ontop === o.id || !below || below.rack !== o.rack) bad(`${o.name}: the device it sits on is not in the same rack.`);
      continue;
    }
    /* A retired device is kept for the record and no longer takes up rack units (as the page counts them). */
    if (o.u == null || o.status === 'retired') continue;
    const h = o.h || 1;
    const rk = byId.get(o.rack);
    /* A rack without a height is 42 U, as the page draws it. */
    if (rk && o.u + h - 1 > (rk.units || 42)) bad(`${o.name} is above the top of its rack.`);
    for (let u = o.u; u < o.u + h; u++) {
      const key = o.rack + '|' + u;
      if (used[key]) bad(`${o.name} and ${used[key]} both take U${u} in the same rack.`);
      used[key] = o.name;
    }
  }
  /* Measured as stored: the revisions and the empty flag that loadState adds are not part of it. */
  const { revs: _revs, empty: _empty, history, ...stored } = s;   // eslint-disable-line no-unused-vars
  if (size && JSON.stringify(stored).length > MAX_BYTES) throw new HttpError(413, 'The inventory is too large.');
  if (size && JSON.stringify(history).length > HISTORY_MAX_BYTES) throw new HttpError(413, 'The history of the devices is too large.');
}

function rowsOf(s) {
  const rows = [];
  for (const o of s.objs) rows.push(['object', o.id, o]);
  for (const r of s.rels) rows.push(['rel', String(r.id), r]);
  for (const u of s.users) rows.push(['user', String(u.id), u]);
  for (const [k, t] of Object.entries(s.types)) rows.push(['type', k, t]);
  for (const [k, h] of Object.entries(s.history)) rows.push(['history', k, h]);
  for (const k of SETTING_KEYS) if (s[k] !== undefined) rows.push(['setting', k, s[k]]);
  return rows;
}

/* Writes the records that changed, deletes the ones that are gone, and gives each of them a new revision.
   Only changed records are written, so a small edit to a large inventory is a small write. */
/* Writes what changed and gives each written record a new revision. only: the records a page save touched (their keys);
   then only those are compared and written, not every record of the inventory. */
/* first: runs inside the same transaction, before anything is written (moving merged people's sign-ins), so both
   happen or neither does. */
function writeDocs(db, s, only = null, first = null) {
  let rows = rowsOf(s), current;
  if (only) {
    rows = rows.filter(([kind, id]) => only.has(docKey(kind, id)));
    const get = db.prepare('SELECT data FROM docs WHERE kind = ? AND id = ?');
    current = new Map();
    for (const key of only) { const i = key.indexOf('|'), r = get.get(key.slice(0, i), key.slice(i + 1)); if (r) current.set(key, r.data); }
  } else current = new Map(db.prepare('SELECT kind, id, data FROM docs').all().map(r => [docKey(r.kind, r.id), r.data]));
  const wanted = new Set();
  const bumped = [];
  const bump = (kind, id) => { db.prepare('INSERT INTO revs (kind, id, rev) VALUES (?, ?, 1) ON CONFLICT(kind, id) DO UPDATE SET rev = rev + 1').run(kind, id); bumped.push(docKey(kind, id)); };
  db.exec('BEGIN');
  try {
    if (first) first();
    const put = db.prepare('INSERT INTO docs (kind, id, data) VALUES (?, ?, ?) ON CONFLICT(kind, id) DO UPDATE SET data = excluded.data');
    const del = db.prepare('DELETE FROM docs WHERE kind = ? AND id = ?');
    for (const [kind, id, value] of rows) {
      const key = docKey(kind, id);
      wanted.add(key);
      const json = JSON.stringify(value);
      if (current.get(key) !== json) { put.run(kind, id, json); bump(kind, id); }
    }
    for (const key of current.keys()) {
      if (!wanted.has(key)) {
        const i = key.indexOf('|'); const kind = key.slice(0, i), id = key.slice(i + 1); del.run(kind, id); bump(kind, id);
        /* A user deleted takes their password and sign-ins along, so a backup cannot bring the account back with them. */
        if (kind === 'user') { db.prepare('DELETE FROM credentials WHERE user_id = ?').run(id); db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id); }
      }
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return bumped;
}

/* The history of an object keeps its newest entries; older ones are dropped, so the inventory and its backups stay a
   sane size. Both saveState and the page's saves (applyChanges) trim it, and trimHistory once at start for what was
   kept longer before. */
export const HISTORY_KEEP = 200;
/* History stored longer than HISTORY_KEEP (500 lines were kept before 0.9.129) is cut to it, without a new revision
   (nothing a page shows changes but the oldest lines). Returns how many were cut. */
export function trimHistory(db) {
  const put = db.prepare("UPDATE docs SET data = ? WHERE kind = 'history' AND id = ?");
  let n = 0;
  db.exec('BEGIN');
  try {
    for (const r of db.prepare("SELECT id, data FROM docs WHERE kind = 'history' AND LENGTH(data) > 2000").all()) {
      const h = JSON.parse(r.data);
      if (Array.isArray(h) && h.length > HISTORY_KEEP) { put.run(JSON.stringify(h.slice(0, HISTORY_KEEP)), r.id); n++; }
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return n;
}
/* Replaces the stored inventory with the one sent. Used by the admin's full save and by the server's own jobs
   (feed, directory). Logins and sessions are not touched. */
/* 0.9.160: a virtual machine is a Server whose Kind is Virtual machine, not a type of its own. Whatever still says
   type vm (an older backup, an older page, a CSV, the API) becomes a server (a PC when Windows calls it a workstation,
   a virtual desktop), and a server the type rules know as virtual by its model or Lansweeper type (VMware Virtual
   Platform, Hyper-V's Virtual Machine, KVM…) gets Kind Virtual machine, unless its Kind is set. That guess (rules) is
   made for synced devices only, at start (migrate.js) and after a sync, never on a person's save, so a server entered
   by hand keeps Kind Not known until someone picks. Returns how many changed. */
/* The devices a sync added (ids not in `before`), for its log line: their names, "to review" for those waiting there;
   at most 50 (the count says how many in all). */
export function newDevices(s, before) {
  const list = (Array.isArray(s && s.objs) ? s.objs : []).filter(o => o && !before.has(o.id)).map(o => `${o.name || o.code || o.id}${o.review ? ' (to review)' : ''}`);
  return list.slice(0, 50);
}
export function normalizeVirtual(s, { rules = false } = {}) {
  let n = 0;
  /* The servers virtual machines run on (linked as hosted by Lansweeper's host scan, or by hand). */
  const hosts = new Set((Array.isArray(s && s.rels) ? s.rels : []).filter(r => r && r.kind === 'hosted').map(r => r.to));
  for (const o of Array.isArray(s && s.objs) ? s.objs : []) {
    if (!o || typeof o !== 'object') continue;
    if (virtualType(o)) { n++; continue; }
    if (rules && (o.type === 'server' || o.type === 'pc') && !o.kind && o.feed && virtualByRules(s, o)) {
      o.kind = 'vm'; n++;
      if (s.history && typeof s.history === 'object') (s.history[o.id] ??= []).unshift({ t: stamp(new Date()), msg: `Kind set to Virtual machine (the type rules call it virtual: ${[o.model && `model ${o.model}`, o.feed.assetType && `Lansweeper type ${o.feed.assetType}`, `name ${o.name || '-'}`].filter(Boolean).join(', ')})` });
    } else if (rules && (o.type === 'server' || o.type === 'pc') && o.kind === 'vm' && !o.kindHand && !guestOf(s, o.id)
      && autoVm(s, o) && !virtualByRules(s, o)) {
      /* Kind Virtual machine the type rules set once, that they no longer give (Lansweeper now reports another model or
         type): taken off. Never one a person set, nor one a host runs. */
      delete o.kind; n++;
      if (s.history && typeof s.history === 'object') (s.history[o.id] ??= []).unshift({ t: stamp(new Date()), msg: 'Kind Virtual machine taken off (the type rules no longer call it virtual)' });
    } else if (rules && o.type === 'server' && !o.kind && isServerModel(o.model)) {
      /* A server line's model (ProLiant, PowerEdge) is a physical machine. */
      o.kind = 'physical'; n++;
      if (s.history && typeof s.history === 'object') (s.history[o.id] ??= []).unshift({ t: stamp(new Date()), msg: `Kind set to Physical (a server model: ${o.model})` });
    }
    /* A hypervisor host: a server, not known or physical, that virtual machines run on, or whose system or model says
       hypervisor (ESXi, SimpliVity …). Never over a Kind a person picked, nor over Virtual machine. */
    if (rules && o.type === 'server' && o.feed && (!o.kind || o.kind === 'physical') && !o.kindHand && (hosts.has(o.id) || isHypervisor(o))) {
      const why = hosts.has(o.id) ? 'virtual machines run on it' : 'its system or model is a hypervisor';
      o.kind = 'host'; n++;
      if (s.history && typeof s.history === 'object') (s.history[o.id] ??= []).unshift({ t: stamp(new Date()), msg: `Kind set to Hypervisor host (${why})` });
    }
  }
  return n;
}
/* One device still saying type vm: a server (a PC when Windows calls it a workstation, a virtual desktop) whose Kind
   says virtual. True when it changed. */
export function virtualType(o) {
  if (!o || typeof o !== 'object' || o.type !== 'vm') return false;
  o.type = o.feed && o.feed.role === 'workstation' ? 'pc' : 'server';
  o.kind = 'vm';
  return true;
}
/* A device that runs on a host (linked as hosted). */
const guestOf = (s, id) => (Array.isArray(s && s.rels) ? s.rels : []).some(r => r && r.kind === 'hosted' && r.from === id);
/* Its Kind Virtual machine came from the type rules: the newest history entry about its Kind says so. */
const autoVm = (s, o) => { const e = ((s.history && s.history[o.id]) || []).find(x => x && /\bKind\b/.test(String(x.msg || ''))); return !!e && /^Kind set to Virtual machine \((its model|the type rules)/.test(String(e.msg)); };
/* What the type rules make of a device's model, Lansweeper type, name and chassis: virtual (their target vm). */
export const virtualByRules = (s, o) => typeMapSaysVm(s, o) || typeByRules(s.typeRules, { type: (o.feed && o.feed.assetType) || '', model: o.model || '', name: o.name || '', chassis: (o.feed && o.feed.chassis) || '' }).type === 'vm';
const typeMapSaysVm = (s, o) => { const t = String((o.feed && o.feed.assetType) || '').toLowerCase(), m = s.typeMap || {}; const k = t && Object.keys(m).find(x => x.toLowerCase() === t); return !!k && m[k] === 'vm'; };
/* merged: [{ keep, drop, hadLogin }] people merged by hand, whose entry sheets and sign-in move in the save's transaction. */
export function saveState(db, s, { restore = false, merged = [] } = {}) {
  normalizeVirtual(s);
  /* What is attached to a device is where it is (follow-host.js); a restored backup is taken as it was. */
  if (!restore && s && Array.isArray(s.objs)) { const at = stamp(new Date()); followHosts(s.objs, s.rels, (o, msg) => { if (s.history && typeof s.history === 'object') (s.history[o.id] ??= []).unshift({ t: at, msg }); }); }
  /* A page or backup from before the source picker may still send o.ovr: it becomes picks (fill.js). */
  if (s && Array.isArray(s.objs)) for (const o of s.objs) liftOvr(o, s.policy || {});
  checkState(s);
  /* The counters only go up, so a save that leaves one out cannot make a new code or id repeat an old one. */
  for (const k of ['codeN', 'seq', 'rseq']) s[k] = Math.max(Number(s[k]) || 0, Number(settingOf(db, k)) || 0);
  for (const id of Object.keys(s.history || {})) if (Array.isArray(s.history[id]) && s.history[id].length > HISTORY_KEEP) s.history[id] = s.history[id].slice(0, HISTORY_KEEP);
  /* People a sync merged (people-match.js): their entry sheets and sign-in follow them, as for a merge made by hand.
     Moved first, in the same transaction: writing the docs deletes the password and sign-ins of the person merged away. */
  writeDocs(db, s, null, () => { for (const m of [...(s[MERGED] || []), ...merged]) movePersonRows(db, m.keep, m.drop, m.hadLogin); });
  /* Each written to the log by name, so a merge a sync made can be found and, if wrong, undone from a backup. */
  const SOURCE = { ldap: 'AD', entra: 'Entra', lansweeper: 'Lansweeper', manual: 'by hand' };
  for (const m of s[MERGED] || []) {
    audit(db, null, `people merged by a sync: ${m.dropName} (${SOURCE[m.dropSource] || m.dropSource}) into ${m.keepName} (${SOURCE[m.keepSource] || m.keepSource}), same login`);
  }
  delete s[MERGED];
}
/* What belongs to a person outside the inventory's records, moved to the one kept when two are merged: the entry sheets;
   the dropped one's password goes with its login when the kept one had neither, else it is removed; its sessions end. */
export function movePersonRows(db, keepId, dropId, keepHadLogin) {
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sheets'").get()) db.prepare('UPDATE sheets SET user_id = ? WHERE user_id = ?').run(keepId, dropId);
  const kc = db.prepare('SELECT 1 FROM credentials WHERE user_id = ?').get(keepId);
  if (!keepHadLogin && !kc) db.prepare('UPDATE credentials SET user_id = ? WHERE user_id = ?').run(keepId, dropId);
  db.prepare('DELETE FROM credentials WHERE user_id = ?').run(dropId);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(dropId);
}

/* A line for the log saying what a save from the page changed: the objects added, changed and removed by name, and how
   many relations, users, types and which settings. The history lines that go with an object change are not counted. */
export const SETTING_NAMES = { support: 'support dates', whereDays: 'limits of Where are they?', stockRooms: 'store rooms', savedViews: 'saved views', typeRules: 'type rules', contracts: 'contracts', licences: 'licences', contacts: 'contacts', lifecycle: 'lifetimes and replacement prices', groupRoles: 'roles from groups', company: 'company', locs: 'locations', sites: 'sites',
  vlans: 'VLANs', domains: 'domains', models: 'models', subnets: 'subnets', typeFields: 'type fields', fieldLayout: 'field layout', racks: 'racks',
  policy: 'feed fields', ldap: 'LDAP', plans: 'floor plans', mapPos: 'map layout', typeMap: 'Lansweeper type names', modelMap: 'model renames', fieldOrder: 'field sources', fieldNewest: 'newest value wins', hiddenParts: 'parts of the app turned off', stocktakes: 'stocktakes',
  locMap: 'location texts', adLocMap: 'AD location texts', locFromOffice: 'location from the user\'s office', adLocAuto: 'rooms from AD\'s location', intake: 'new devices from the sources', fillGraph: 'Intune fills fields',
  fillAd: 'AD fills fields', mergeTwins: 'merge docking-station records', skipIpOnly: 'devices named by an IP address', autoBackups: 'automatic backups', backupKeep: 'backups kept',
  feedOn: 'Lansweeper feed', feedSync: 'Lansweeper sync', useLansweeper: 'use Lansweeper', useAd: 'Active Directory sync', useGraph: 'Entra & Intune sync', lsSource: 'Lansweeper source', lansweeper: 'Lansweeper', syncSchedule: 'sync schedule', currency: 'currency' };
/* body is the page's save ({ puts, dels }); before is the inventory before it, for the names of the records deleted.
   Returns the line for the log, "saved: ...", or "saved history notes" when nothing else changed. */
export function describeChanges(body, before) {
  const puts = (body && body.puts) || [], dels = (body && body.dels) || [];
  const names = list => list.length <= 5 ? list.join(', ') : `${list.slice(0, 5).join(', ')} and ${list.length - 5} more`;
  const nameOf = (kind, id) => {
    const p = puts.find(c => c.kind === kind && c.id === id);
    if (p && p.value && typeof p.value === 'object') return p.value.name || p.value.login || id;
    const list = kind === 'object' ? before?.objs : before?.users;
    const o = (list || []).find(x => String(x.id) === id);
    return (o && (o.name || o.login)) || id;
  };
  const parts = [];
  const objs = puts.filter(c => c.kind === 'object');
  const added = objs.filter(c => !c.base).map(c => nameOf('object', c.id)), changed = objs.filter(c => c.base).map(c => nameOf('object', c.id));
  const removed = dels.filter(c => c.kind === 'object').map(c => nameOf('object', c.id));
  if (added.length) parts.push('added ' + names(added));
  if (changed.length) parts.push('changed ' + names(changed));
  if (removed.length) parts.push('removed ' + names(removed));
  const rels = [puts.filter(c => c.kind === 'rel' && !c.base).length, puts.filter(c => c.kind === 'rel' && c.base).length, dels.filter(c => c.kind === 'rel').length];
  const n = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;
  if (rels[0]) parts.push(n(rels[0], 'relation') + ' added');
  if (rels[1]) parts.push(n(rels[1], 'relation') + ' changed');
  if (rels[2]) parts.push(n(rels[2], 'relation') + ' removed');
  const users = [...puts, ...dels].filter(c => c.kind === 'user').map(c => nameOf('user', c.id));
  if (users.length) parts.push('users ' + names(users));
  const types = [...puts, ...dels].filter(c => c.kind === 'type').map(c => c.id);
  if (types.length) parts.push('object types ' + names(types));
  const settings = [...new Set([...puts, ...dels].filter(c => c.kind === 'setting').map(c => SETTING_NAMES[c.id] || c.id))];
  if (settings.length) parts.push('settings: ' + settings.join(', '));
  return parts.length ? 'saved: ' + parts.join('; ') : 'saved history notes';
}

/* The page's saves. Each change says which kind of record it is, its new value (or none, for a delete) and the
   revision it was based on. A change based on an old revision is not applied: someone else changed that record
   first. The other changes are applied. New objects get their code here, so codes stay unique. */
/** @param {(s: any) => void} [guard] */
export function applyChanges(db, body, guard = () => {}) {
  const bad = msg => { throw new HttpError(400, msg); };
  const puts = body && body.puts, dels = body && body.dels;
  if (!Array.isArray(puts) || !Array.isArray(dels)) bad('Changes must list puts and dels.');
  if (puts.length + dels.length > MAX_CHANGES) bad('Too many changes at once. Save in smaller parts.');
  for (const c of [...puts, ...dels]) {
    if (!c || !KINDS.includes(c.kind) || typeof c.id !== 'string' || !c.id) bad('Every change needs a kind and an id.');
    if (c.kind === 'setting' && !PAGE_SETTINGS.includes(c.id)) bad(`${c.id} is not a setting the page can change.`);
  }
  for (const c of puts) if (c.value === undefined || c.value === null || (c.kind !== 'setting' && typeof c.value !== 'object')) bad('Every saved record needs a value.');
  /* A page from before the source picker may still send o.ovr: it becomes picks (fill.js). */
  { const policy = settingOf(db, 'policy') || {}; for (const c of puts) if (c.kind === 'object') { liftOvr(c.value, typeof policy === 'object' ? policy : {}); virtualType(c.value); } }

  /* The revisions of the records this save names, read one by one: not every record's. */
  const revOf = db.prepare('SELECT rev FROM revs WHERE kind = ? AND id = ?');
  const revs = {};
  for (const c of [...puts, ...dels]) { const r = revOf.get(c.kind, c.id); if (r) revs[docKey(c.kind, c.id)] = r.rev; }
  const conflicts = [];
  /* History is only ever added to by a page: its lines are merged with the stored ones (below), so a sync's line written
     meanwhile is never a conflict, and a page that has not read a device's history yet sends only its new lines. */
  const usable = c => {
    if (c.kind === 'history') return true;
    if (c.base === null || c.base === undefined){ if (c.kind === 'setting' && LAST_WINS.includes(c.id)) return true; bad('A change needs the revision it was based on.'); }   /* a preference: the last save wins */
    if (!Number.isInteger(c.base)) bad('A change needs the revision it was based on.');
    const key = docKey(c.kind, c.id);
    if ((revs[key] ?? 0) !== c.base) { conflicts.push(key); return false; }
    return true;
  };
  const okPuts0 = puts.filter(usable), okDels0 = dels.filter(usable);
  /* The history lines a page sends with a change of its device describe that change: when the change is refused as stale,
     its lines are left out too (the page reloads and offers the change again, with them), so the history never tells of a
     change that was not made. */
  const staleDevice = new Set(conflicts.filter(k => k.startsWith('object|')).map(k => k.slice(7)));
  const okPuts = okPuts0.filter(c => c.kind !== 'history' || !staleDevice.has(String(c.id))), okDels = okDels0.filter(c => c.kind !== 'history' || !staleDevice.has(String(c.id)));

  /* The history of the devices is checked entry by entry, never against the rest: only the records this save sends are
     loaded, so a save to a large inventory does not read every device's history. */
  const s = loadState(db, { history: false });
  delete s.revs; delete s.empty;
  /* A device deleted takes its history along, also when the page did not have it to send its removal. */
  const goneHistory = new Set(okDels.filter(c => c.kind === 'object').map(c => String(c.id)));
  const storedHistory = db.prepare("SELECT data FROM docs WHERE kind = 'history' AND id = ?");
  for (const c of okDels) {
    if (c.kind === 'object') s.objs = s.objs.filter(o => o.id !== c.id);
    else if (c.kind === 'rel') s.rels = s.rels.filter(r => String(r.id) !== c.id);
    else if (c.kind === 'user') s.users = s.users.filter(u => String(u.id) !== c.id);
    else if (c.kind === 'type') delete s.types[c.id];
    else if (c.kind === 'history') delete s.history[c.id];
    else if (c.kind === 'setting') delete s[c.id];
  }
  const codes = {}, keptRels = new Set(), portRels = new Set(), keptSoftware = [];
  /* The packages a person removed on the page, by device: each removal leaves a new history line "Software removed: name"
     in the same save. A package gone without one was never seen by that page. */
  const removedHere = new Map();
  for (const c of okPuts) if (c.kind === 'history' && Array.isArray(c.value)) {
    const old = storedHistory.get(String(c.id)), stored = old ? JSON.parse(old.data) : [];
    const names = newLines(c.value, Array.isArray(stored) ? stored : []).map(l => l && typeof l.msg === 'string' && l.msg.startsWith('Software removed: ') ? l.msg.slice(18) : null).filter(Boolean);
    if (names.length) removedHere.set(String(c.id), new Set(names));
  }
  for (const c of okPuts) {
    const v = c.value;
    if (c.kind === 'object') {
      if (v.id !== c.id) bad('A saved object must have the id it is saved under.');
      for (const k of ['ip', 'ip6', 'mac']) { const r = checkAddress(k, v[k]); if (!r.ok) bad(r.msg); if (v[k] !== undefined) v[k] = r.value; }
      if (!v.code) { do { s.codeN = (s.codeN || 0) + 1; } while (s.objs.some(o => o.code === 'INV-' + String(s.codeN).padStart(4, '0'))); v.code = 'INV-' + String(s.codeN).padStart(4, '0'); codes[c.id] = v.code; }
      const i = s.objs.findIndex(o => o.id === c.id);
      /* A page that has not read the software yet (api/software) sends the device without it: the stored list stays. */
      if (i >= 0 && !Object.hasOwn(v, 'software') && Array.isArray(s.objs[i].software)) v.software = s.objs[i].software;
      /* A safety net under the page: on the page software is added or removed one package at a time, so a save that
         would take two or more away at once is a page working from an old or partial list. The stored packages stay
         (with any it added), the log says so and the page loads again. A sync writes software its own way. */
      if (i >= 0 && Array.isArray(v.software) && Array.isArray(s.objs[i].software)) {
        const key = p => (p && typeof p === 'object') ? `${p.name}\u0000${p.version}` : String(p);
        /* Removed here on purpose (a history line says so): those go; only the others count as lost. */
        const meant = removedHere.get(String(c.id)) || new Set();
        const sent = new Set(v.software.map(key)), lost = s.objs[i].software.filter(p => !sent.has(key(p)) && !(p && meant.has(p.name)));
        if (lost.length >= 2) {
          const lostKeys = new Set(lost.map(key));
          v.software = [...s.objs[i].software.filter(p => sent.has(key(p)) || lostKeys.has(key(p))), ...v.software.filter(p => !s.objs[i].software.some(q => key(q) === key(p)))];
          keptSoftware.push({ id: c.id, name: v.name || c.id, n: lost.length });
        }
      }
      if (i >= 0) s.objs[i] = v; else s.objs.push(v);
    } else if (c.kind === 'rel') {
      const rid = String(c.id); const v2 = { ...v, id: rid };
      const i = s.rels.findIndex(r => String(r.id) === rid);
      /* Only its port or VLAN changed: the relation stays what it was, so the rule for new ones is not asked again of it
         (one stored before the rule could otherwise never have its port changed). */
      if (i >= 0 && ['kind', 'from', 'to'].every(k => s.rels[i][k] === v2[k])) keptRels.add(rid);
      /* Its port changed: the port rule is asked of it as of a new link. */
      if (i >= 0 && String(s.rels[i].port ?? '') !== String(v2.port ?? '')) portRels.add(rid);
      if (i >= 0) s.rels[i] = v2; else s.rels.push(v2);
    } else if (c.kind === 'user') {
      const v2 = { ...v, id: c.id };
      const i = s.users.findIndex(u => String(u.id) === c.id);
      /* Switched on or off here by an admin: the admin's doing from now on, so no sync turns it back (Entra's entraOff,
         false meaning an admin's; the directory's syncOff). */
      if (i >= 0 && (s.users[i].active !== false) !== (v2.active !== false)) {
        delete v2.syncOff;
        if (v2.active === false && v2.source === 'entra') v2.entraOff = false; else delete v2.entraOff;
      }
      if (i >= 0) s.users[i] = v2; else s.users.push(v2);
    } else if (c.kind === 'type') s.types[c.id] = v;
    else if (c.kind === 'history') {
      /* The lines the page sends that are not stored yet go on top of the stored ones; none is lost. Kept short, as in
         saveState. */
      const old = storedHistory.get(String(c.id)), stored = old ? JSON.parse(old.data) : [];
      if (!Array.isArray(v) || !Array.isArray(stored)) s.history[c.id] = v;
      else {
        /* The page adds its lines on top: only those before where its list runs alongside the stored one are new
           (history-merge.js). A line further down that is no longer stored was cut off as the oldest, and does not come back. */
        s.history[c.id] = [...newLines(v, stored), ...stored].slice(0, HISTORY_KEEP);
      }
    }
    else if (c.kind === 'setting') s[c.id] = v;
  }
  /* A change refused as stale can be one the rest of the save needs (a connection to an object deleted in the same save).
     Then nothing is saved and every change is answered as a conflict, so the page reloads and offers its edits again,
     instead of a refusal it would send again and again. Without a stale change the save itself is wrong: that is
     refused with the reason, since sending it again would not help. */
  /* The size is what is stored plus what this save sends, read from the database: turning the whole inventory into
     text only to measure it took longer than the rest of the save. */
  /* Each record a save replaces counts once, at its new size; refused (stale) changes do not count. */
  /* The history apart, under its own limit (see MAX_BYTES). */
  const sizes = storedSizes(db);
  const sizeOf = db.prepare('SELECT LENGTH(data) AS n FROM docs WHERE kind = ? AND id = ?');
  const grow = list => list.reduce((t, c) => t + JSON.stringify(c.kind === 'history' ? s.history[c.id] : c.value).length - ((sizeOf.get(c.kind, c.id) || {}).n || 0), 0);
  if (sizes.inventory + grow(okPuts.filter(c => c.kind !== 'history')) > MAX_BYTES) throw new HttpError(413, 'The inventory is too large.');
  if (sizes.history + grow(okPuts.filter(c => c.kind === 'history')) > HISTORY_MAX_BYTES) throw new HttpError(413, 'The history of the devices is too large.');
  try { checkState(s, { size: false, newRels: new Set(okPuts.filter(c => c.kind === 'rel' && !keptRels.has(String(c.id))).map(c => String(c.id))), portRels }); }
  catch (e) {
    if (!conflicts.length) throw e;
    return { revs: {}, codes: {}, conflicts: [...puts, ...dels].map(c => docKey(c.kind, c.id)) };
  }
  guard(s);
  /* Only the records the page sent are written, and the code counter when a new object got its code. */
  /* History belongs to a device: it goes only with the device (a removal sent for a device that stays, its delete refused
     as stale, is not done), and is kept only for a device there is (lines sent for one deleted meanwhile are dropped). */
  const exists = id => s.objs.some(o => String(o.id) === String(id));
  const keepHistory = new Set(okDels.filter(c => c.kind === 'history' && exists(c.id)).map(c => String(c.id)));
  for (const c of okPuts) if (c.kind === 'history' && !exists(c.id)) { delete s.history[c.id]; goneHistory.add(String(c.id)); }
  for (const id of [...goneHistory]) if (exists(id)) goneHistory.delete(id);
  const touched = new Set([...okPuts, ...okDels].filter(c => !(c.kind === 'history' && keepHistory.has(String(c.id)))).map(c => docKey(c.kind, c.id)));
  if (Object.keys(codes).length) touched.add(docKey('setting', 'codeN'));
  for (const id of goneHistory) { delete s.history[id]; touched.add(docKey('history', id)); }
  writeDocs(db, s, touched);
  const applied = {};
  for (const c of [...okPuts, ...okDels]) { const r = revOf.get(c.kind, c.id); applied[docKey(c.kind, c.id)] = r ? r.rev : 0; }
  /* The code counter moved with this save: the page learns its new version, so it does not take it for someone else's change. */
  if (Object.keys(codes).length) { const r = revOf.get('setting', 'codeN'); if (r) applied[docKey('setting', 'codeN')] = r.rev; }
  /* So is the history that went with a deleted device. */
  for (const id of goneHistory) { const r = revOf.get('history', id); if (r) applied[docKey('history', id)] = r.rev; }
  return { revs: applied, codes, conflicts, ...(keptSoftware.length ? { keptSoftware } : {}) };
}
