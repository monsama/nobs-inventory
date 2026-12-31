/* What each source brings into the inventory, in one place. The syncs on the server read their field lists from here
   (feed.js, graph.js, ldap-sync.js), and Settings → Data sources draws its page from it, so the page always says what the
   code does. A field added to a sync is added here, and shows on the page with it. No DOM: the server imports it too. */

export const SOURCE_LABEL = { ls: 'Lansweeper', graph: 'Entra & Intune', ad: 'Active Directory', defender: 'Microsoft Defender', autopilot: 'Windows Autopilot' };

/* Device fields Lansweeper writes, each while Settings → Lansweeper → "Feed may overwrite" allows it, or a person picked
   Lansweeper for it on the device. Otherwise its value is only shown beside the field, to pick from. */
export const LS_FIELDS = ['ip', 'ip6', 'patch', 'mac', 'os', 'model', 'cpu', 'ram', 'fw', 'boot', 'disk', 'av', 'domain', 'mask', 'gateway', 'dns', 'dhcp', 'purchased', 'warranty'];

/* Purchase data Lansweeper fills in while the field is empty (what a person typed always stays): its order number, and
   the price and supplier when the push script is told which of Lansweeper's custom fields hold them. */
export const LS_FILL = { price: 'Price', supplier: 'Supplier', invoice: 'Order / invoice no.' };

/* Device fields Intune fills in while they are empty, or replaces where AD filled them (Settings → Entra & Intune →
   "Fill in empty fields"). A device Intune brought in is kept up to date in full. */
export const GRAPH_FILL = { os: 'Operating system', model: 'Model', mac: 'MAC address', ram: 'Memory', disk: 'Disks', av: 'Antivirus' };

/* Device fields the AD computer account fills in while they are empty (Settings → Active Directory → "Fill in empty
   fields"). The location when it names a room here, or a room its text is mapped to in Settings → Locations; with
   "Use the office of the device's user" on there, a device without a location takes its user's office the same way. */
export const AD_FILL = { os: 'Operating system', domain: 'Domain', purpose: 'Description', loc: 'Location' };

/* The names of the fields above, for the server and the page alike. */
export const SYNC_FIELD_LABEL = { ip: 'IP address', ip6: 'IPv6 address', patch: 'Last Windows update', mac: 'MAC address', os: 'Operating system',
  model: 'Model', cpu: 'CPU', ram: 'Memory', fw: 'Firmware', boot: 'Last power event', disk: 'Disks', av: 'Antivirus', domain: 'Domain',
  mask: 'Subnet mask', gateway: 'Gateway', dns: 'DNS servers', dhcp: 'IP assignment', purchased: 'Purchased', warranty: 'Warranty ends',
  purpose: 'Description', loc: 'Location', price: 'Price', supplier: 'Supplier', invoice: 'Order / invoice no.' };

/* The sources that know field k: Lansweeper, Intune ('graph') and AD, in their order by default. */
export const SOURCES_OF = k => [LS_FIELDS.includes(k) || k in LS_FILL || k === 'loc' ? 'ls' : '', k in GRAPH_FILL ? 'graph' : '', k in AD_FILL ? 'ad' : ''].filter(Boolean);
/* The fields whose sources and their order are set in Settings → Data sources (s.fieldOrder). */
export const ORDER_FIELDS = Object.keys(SYNC_FIELD_LABEL).filter(k => SOURCES_OF(k).length);

/* The sources that set field k, first one first (s.fieldOrder[k], set in Settings → Data sources). A source left out
   only shows its value beside the field, to pick on the device. Without a set order: Lansweeper while "Feed may
   overwrite" lets it (its purchase data always), then Intune, then AD, as before the order could be set. Server and page
   both read it, from the settings they have (s or st). */
export function fieldOrder(s, k) {
  const known = SOURCES_OF(k), set = s && s.fieldOrder && s.fieldOrder[k];
  if (Array.isArray(set)) return set.filter(x => known.includes(x));
  return known.filter(x => x !== 'ls' || k in LS_FILL || !!(s && s.policy || {})[k]);
}
/* Whether source src may set field k of device o now. The source a person picked for the field on the device is the only
   one that does ('hand': none). Else a source in the field's order sets it while it is empty, keeps its own value up to
   date, and replaces the value of a source after it in the order, or of one taken out of the order set for it. A value with no source
   noted (typed before the notes) only Lansweeper replaces, as the first source; a value set by hand none. */
/* How a source writes a field (Settings → Data sources), as s.fieldMode[k][src]: 'update' keeps the field in step with
   the source and replaces what sources after it wrote (the default, as before modes); 'fill' writes it only while it is
   empty and never replaces a value. */
export const MODES = { update: 'Updates', fill: 'Only if empty' };
export function fieldMode(s, k, src) {
  const m = s && s.fieldMode && s.fieldMode[k] && s.fieldMode[k][src];
  return m === 'fill' || m === 'update' ? m : 'update';
}
export function fieldModeProblem(v) {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'object' || Array.isArray(v)) return 'How the sources write the fields is a list per field.';
  for (const [k, m] of Object.entries(v)) {
    if (!ORDER_FIELDS.includes(k) || !m || typeof m !== 'object' || Array.isArray(m)) return `${k} is not a field the sources set.`;
    if (Object.entries(m).some(([src, x]) => !SOURCES_OF(k).includes(src) || !(x in MODES))) return `How the sources write ${SYNC_FIELD_LABEL[k]} is Updates or Only if empty.`;
  }
  return '';
}
/* Whether source src may set field k of device o now: the rules in the comment above MODES, with a field's 'fill'
   mode keeping any value already there, and Lansweeper first on a device it reports. */
export function maySet(s, o, k, src) {
  const pick = o.pick && o.pick[k];
  if (pick) return pick === src;
  const order = fieldOrder(s, k), i = order.indexOf(src);
  if (i < 0) return false;
  if (o[k] === undefined || o[k] === null || o[k] === '') return true;
  const had = o.src && o.src[k];
  /* Only if empty: a value already there stays, whoever wrote it (its own earlier value too). */
  if (fieldMode(s, k, src) === 'fill') return false;
  /* Newest value wins (Settings → Data sources): among the sources in the order that update the field, the one whose
     report is newer than all the others' sets it, whatever its place; one that another's newer report outdates leaves
     it. Same day, or a time not known: the order decides, as below. A value set by hand stays. */
  const writes = x => x !== src && fieldMode(s, k, x) !== 'fill' && !(x === 'graph' && s.fillGraph === false) && !(x === 'ad' && s.fillAd === false) && o.vals && o.vals[k] && o.vals[k][x];
  /* The operating system: a higher build is the newer one, with or without Newest value wins and whatever the dates
     say (an upgrade only goes up, and a source's date can lag: AD's last logon is updated every 9 to 14 days). A value
     typed by hand stays. The same build: the dates (Newest value wins) or the order decide, as below. */
  if (k === 'os' && had !== 'hand' && (!had || order.includes(had)) && o.vals && o.vals[k] && o.vals[k][src]) {
    const mineB = osBuild(o.vals[k][src][0]);
    /* Another source that writes it reports a higher build still: that one sets it, not this one on the way. */
    if (order.filter(writes).some(x => buildCmp(osBuild(o.vals[k][x][0]), mineB) > 0)) return false;
    const c = buildCmp(mineB, osBuild(o[k]));
    if (c > 0) return true;
    if (c < 0 && had !== src) return false;
    /* The same build: a name with the edition (AD, Lansweeper: Windows 11 Business) beats one without (Intune writes
       Windows 11), whatever the dates, so the same Windows reads the same on every device. */
    if (c === 0 && mineB.length) {
      const ed = osEdition(o.vals[k][src][0]), now = osEdition(o[k]);
      if (ed && !now) return true;
      if (!ed && now) return false;
    }
  }
  if (newestWins(s, k) && had && had !== 'hand' && order.includes(had)) {
    const mine = asOfDay(o, k, src);
    const others = order.filter(writes).map(x => asOfDay(o, k, x));
    if (mine && others.some(d => d && d > mine)) return false;
    if (mine && others.every(d => d && d < mine)) return had === src || !sameValue(k, o.vals[k][src][0], o[k]);
  }
  /* On a device linked to Lansweeper, a field it comes before src for is left to it once it has a value: its next push
     decides. A value src set itself, while Lansweeper reports none for the field, src keeps up to date. */
  const lsHas = !!(o.vals && o.vals[k] && o.vals[k].ls);
  if (src !== 'ls' && o.feed && order.indexOf('ls') >= 0 && order.indexOf('ls') < i && (had !== src || lsHas)) return false;
  if (had === src) return true;
  if (!had) return src === 'ls' && i === 0;
  if (had === 'hand') return false;
  /* A source left out of an order set here gives way; without a set order, values stay as they were before orders. */
  const j = order.indexOf(had);
  return j < 0 ? !!(s && s.fieldOrder && Array.isArray(s.fieldOrder[k])) : j > i;
}
/* The fields where the newest value wins over the order (s.fieldNewest, a list of fields; Settings → Data sources). Not
   set: the operating system, which the sources update at different times. An empty list: none. */
/* Reset from sync: what each synced field of o becomes when it starts empty and the sources write it in turn, weakest
   first, as maySet lets them (picks and values kept by hand are not looked at). A field no source gives a value for is
   not in the list: a sync would not touch it. Only what changes is returned. */
export function syncedValues(s, o, keys = ORDER_FIELDS){
  const off = src => (src === 'graph' && s.fillGraph === false) || (src === 'ad' && s.fillAd === false);
  const out = [];
  for (const k of keys) {
    const vals = o.vals && o.vals[k]; if (!vals) continue;
    const order = fieldOrder(s, k).filter(src => !off(src) && !(src === 'ls' && !o.feed));
    const cur = { id: o.id, [k]: '', src: {}, feed: o.feed, vals: o.vals };
    for (const src of [...[...order].reverse(), ...order]) {
      const v = vals[src] && vals[src][0];
      if (v && cur[k] !== v && maySet(s, cur, k, src)) { cur[k] = v; cur.src[k] = src; }
    }
    if (cur[k] === '' || cur[k] == null) continue;
    if (String(cur[k]) !== String(o[k] ?? '') || (o.src && o.src[k]) !== cur.src[k]) out.push({ k, from: o[k] ?? '', to: cur[k], src: cur.src[k] });
  }
  return out;
}
export const NEWEST_DEFAULT = ['os'];
export const newestList = s => s && Array.isArray(s.fieldNewest) ? s.fieldNewest : NEWEST_DEFAULT;
export const newestWins = (s, k) => newestList(s).includes(k);
/* The day a source's value of field k is from (o.vals[k][src][1]: Lansweeper's last scan, Intune's last check-in, the
   last AD logon), as YYYY-MM-DD so a day and a time compare; '' when not known. */
export function asOfDay(o, k, src){
  const v = o && o.vals && o.vals[k] && o.vals[k][src];
  const d = v && /^\d{4}-\d{2}-\d{2}/.exec(String(v[1] || ''));
  return d ? d[0] : '';
}
/* Whether two values of field k say the same, so a newer report does not swap one spelling for another at every sync.
   An operating system is the same when its name agrees (a name that only says less agrees: "Windows 11" and "Windows 11
   Pro") and its build too, as far as both give one: "Windows 11 Pro (10.0.26100)" is "Windows 11 (10.0.26100.4652)". */
const osWords = v => v.toLowerCase().replace(/^microsoft\s+/, '').replace(/\([^)]*\)/g, ' ').replace(/\b\d+(\.\d+)+\b/g, ' ').replace(/\s+/g, ' ').trim();
/* The edition in a Windows name (Business, Pro, Enterprise, Server 2022 Standard…): '' when the name has none, as Intune
   writes it (Windows 11 (10.0.26200.10251)). */
export const osEdition = v => { const m = /^\s*(?:microsoft\s+)?windows\s+(?:10|11)(?:\s+([^(]*?))?\s*(?:\(|$)/i.exec(String(v || '')); return m ? (m[1] || '') : (/^\s*windows\s+server\s*\(/i.test(String(v || '')) ? '' : 'x'); };
const osBuild = v => { const m = String(v).match(/\d+(?:\.\d+)+/g); return m ? m[m.length - 1].split('.').map(Number) : []; };
/* Two builds compared as far as both go (10.0.26100 and 10.0.26100.4652 are the same): 1, -1, or 0 (or one not known). */
export function buildCmp(a, b){
  if (!a.length || !b.length) return 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] > b[i] ? 1 : -1;
  return 0;
}
export function sameValue(k, a, b){
  const x = String(a ?? '').trim(), y = String(b ?? '').trim();
  if (x.toLowerCase() === y.toLowerCase()) return true;
  if (k !== 'os' || !x || !y) return false;
  const w1 = osWords(x), w2 = osWords(y);
  if (!(w1 === w2 || w1.startsWith(w2 + ' ') || w2.startsWith(w1 + ' '))) return false;
  const b1 = osBuild(x), b2 = osBuild(y);
  return b1.slice(0, b2.length).join('.') === b2.slice(0, b1.length).join('.');
}
/* What Settings → Data sources may save as s.fieldNewest: fields the sources set, each once. */
export function fieldNewestProblem(v){
  if (v === undefined || v === null) return '';
  if (!Array.isArray(v) || v.length > ORDER_FIELDS.length || new Set(v).size !== v.length || v.some(k => !ORDER_FIELDS.includes(k) || SOURCES_OF(k).length < 2)) return 'Newest value wins is a list of fields that several sources set.';
  return '';
}
/* What Settings → Data sources may save as s.fieldOrder: per field, the sources that set it, each once. */
export function fieldOrderProblem(v) {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'object' || Array.isArray(v)) return 'The field sources are a list per field.';
  for (const [k, list] of Object.entries(v)) {
    if (!ORDER_FIELDS.includes(k)) return `${k} is not a field the sources set.`;
    if (!Array.isArray(list) || list.length > 3 || new Set(list).size !== list.length || list.some(x => !SOURCES_OF(k).includes(x))) return `The sources of ${SYNC_FIELD_LABEL[k]} are ${SOURCES_OF(k).join(', ')}, each once.`;
  }
  return '';
}

/* What else each source keeps on a device or brings in, beyond the fields: [what, how]. */
export const SOURCE_EXTRAS = {
  ls: [
    ['New devices', 'Every asset it scans that the inventory does not have: pending, or added straight away (Settings)'],
    ['Type', 'By the type rules, from its Lansweeper type, model, chassis and Windows role; a type set by hand stays'],
    ['Location', 'Its building and location, as a room here or mapped to one in Settings → Locations; else the room its IP address is in (IP locations), when the device has none'],
    ['Purchase data', 'Order number, and price and supplier from the custom fields the push script is told about; fills empty fields only'],
    ['User', 'The last user, on a device that has nobody assigned yet'],
    ['Network adapters', 'Its further adapters (Wi-Fi, a second network), while Lansweeper writes the IP address'],
    ['Installed software', 'Replaces what it found before; software added by hand stays'],
    ['Attached monitors', 'Monitors it finds on a PC, by their serial numbers'],
    ['Scan status', 'Last scan, last attempt and first seen: "Check by hand" after 3 months without a scan'],
    ['Docking stations', 'With "Merge docking-station records" on: a dock\'s DNS-named record becomes an attachment of its device, by its MAC address'],
  ],
  ad: [
    ['New devices', 'Computer accounts the inventory does not have (disabled ones never): pending, or added straight away'],
    ['Computer account', 'Last logon, created on, managed by, location and description, services from its SPNs'],
    ['Groups', 'The AD groups of the computer account, to filter by'],
    ['In AD', 'Whether the device has a computer account, shown on the card'],
    ['Locations', 'Its location texts are listed in Settings → Locations, to use as a room (existing or new); free text never becomes a location on its own'],
    ['Responsible', '"Managed by" sets the internal responsible, when a contact here has that name and the device has none yet'],
    ['User office', 'With "Use the office of the device\'s user" on (Settings → Locations): a device without a location takes the room its user\'s office names'],
  ],
  graph: [
    ['New devices', 'Devices in Entra or Intune the inventory does not have: pending, or added straight away'],
    ['Join state', 'Entra joined, hybrid joined or registered'],
    ['Intune', 'Managed or not, compliance, encryption, last check-in and last sign-in'],
    ['Phones and tablets', 'IMEI, phone number, ownership and free storage'],
    ['Primary user', 'On a device that has nobody assigned yet'],
    ['Serial number', 'When the device has none'],
    ['IDs', 'Entra device ID, object ID and Intune ID, searchable'],
    ['Installed apps', 'With "Read installed apps" on: the software of a device Lansweeper sends none for; Windows\' own packages left out'],
  ],
  defender: [['Security state', 'Health, onboarding, risk score, exposure level, antivirus state and last seen, matched by Entra device ID or name']],
  autopilot: [['Autopilot', 'Group tag, order number, enrollment state and last contact; a device registered but not set up yet is added by its serial number']],
};

/* People: who comes from where. */
export const PEOPLE_SOURCES = [
  ['Active Directory', 'People with their login, name and department, and their card: title, phones, office, manager and e-mail'],
  ['Entra', 'People and their departments, as a reference beside AD (Settings → Entra & Intune)'],
  ['Lansweeper', 'The departments of the people it sees as users, unless "What Lansweeper writes" turns that off'],
  ['Contacts', 'People from AD or Entra are added as internal contacts only when picked (Contacts → From directory…), with their title, department, e-mail, phones and office'],
];


/* What is never read, and never written. */
export const NEVER = ['LAPS passwords and BitLocker recovery keys are never read from Active Directory.', 'Nothing is written back: every source is read only.', 'Passwords, tokens and keys stay on the server: never on the page, in backups or in the log.'];
