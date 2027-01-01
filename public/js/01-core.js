import { pad2, stamp, stampTime } from './dates.js';
import { TWIN_COMPUTERS, sameNameTwin } from './name-twin.js';
import { isPlaceholderSerial } from './serials.js';
import { goneAllWith, sourcesOfWith } from './gone.js';
import { html } from './html.js';
import { graphSeen, isIntune, otherManager } from './intune.js';
import { span, SCAN_OLD_DAYS as SCAN_DAYS_DEFAULT, neverScannedWith, scanOldWith, seenDates, whereAreThey, whereCtxOf, whereSign } from './where.js';
import { ORDER_FIELDS, fieldOrder, maySet } from './sync-map.js';
import { STOCKTAKE_DAYS, daysSinceVerified } from './stocktake.js';
import { WARRANTY_SOON_DAYS, warrantyState } from './notices.js';
import { netChain } from './cabling.js';
import { adQueueOf } from './printers.js';
/* The page's shared core: the device types and their icons, the inventory in memory (objs, rels, users, settings in st),
   field labels and rules, the colour chips and badges, toasts with Undo, and small helpers used by every view. */
/* ---------- icons ---------- */
/* One icon by its name, for the picker in Settings. */
export const iconSvg = name => `<svg class="i" viewBox="0 0 24 24">${ICON[name] || ICON.other}</svg>`;
export const ICON = {
  pc:'<path d="M3 4h18v12H3z"/><path d="M8 20h8M12 16v4"/>',
  server:'<rect x="3" y="3" width="18" height="7" rx="1"/><rect x="3" y="14" width="18" height="7" rx="1"/><path d="M7 6.5h.01M7 17.5h.01M11 6.5h6M11 17.5h6"/>',
  pbx:'<rect x="2" y="5" width="20" height="12" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M10 13h.01M14 13h.01M18 13h.01"/><path d="M8 21h8M12 17v4"/>',
  sip:'<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 5h8v5H8z"/><path d="M9 14h.01M12 14h.01M15 14h.01M9 17h.01M12 17h.01M15 17h.01"/>',
  tablet:'<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M11 18h2"/>',
  rack:'<rect x="3" y="2" width="18" height="20" rx="1"/><path d="M3 7h18M3 12h18M3 17h18M7 4.5h.01M7 9.5h.01"/>',
  monitor:'<rect x="2" y="3" width="20" height="13" rx="1"/><path d="M9 21h6M12 16v5"/>',
  switch:'<rect x="2" y="7" width="20" height="10" rx="1"/><path d="M6 11h1M9 11h1M12 11h1M15 11h1M6 14h1M9 14h1M12 14h1M15 14h1M19 12h.01"/>',
  printer:'<path d="M6 9V2h12v7"/><rect x="2" y="9" width="20" height="8" rx="1"/><path d="M6 14h12v8H6z"/>',
  patch:'<rect x="2" y="8" width="20" height="8" rx="1"/><path d="M5 11h.01M8 11h.01M11 11h.01M14 11h.01M17 11h.01M5 14h.01M8 14h.01M11 14h.01M14 14h.01M17 14h.01"/>',
  router:'<rect x="2" y="13" width="20" height="6" rx="1"/><path d="M6 13V7M12 13V4M18 13V9"/><path d="M5 16h.01M8 16h.01"/>',
  firewall:'<path d="M12 2l8 3v6c0 5-3.5 8.5-8 11-4.5-2.5-8-6-8-11V5z"/><path d="M9 12h6"/>',
  nas:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M7 6h.01M7 12h.01M7 18h.01"/>',
  ups:'<rect x="3" y="5" width="16" height="14" rx="2"/><path d="M19 9h2v6h-2M11 8l-2 5h4l-2 4"/>',
  accesspoint:'<path d="M5 12a7 7 0 0 1 14 0"/><path d="M8.5 12a3.5 3.5 0 0 1 7 0"/><circle cx="12" cy="14" r="1.2"/><path d="M12 15.5V21"/>',
  camera:'<rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3"/>',
  bmc:'<rect x="3" y="11" width="18" height="9" rx="1.5"/><path d="M7 15.5h5M16 15.5h1"/><path d="M8.5 7.5a5 5 0 0 1 7 0M10.5 9.5a2 2 0 0 1 3 0"/>',
  laptop:'<rect x="4" y="5" width="16" height="11" rx="1"/><path d="M2 19h20"/>',
  mobile:'<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  scanner:'<rect x="2" y="9" width="20" height="8" rx="1"/><path d="M6 9V4h12v5M6 17v3h12v-3"/>',
  projector:'<rect x="2" y="7" width="16" height="10" rx="2"/><path d="M18 10l4-2v8l-4-2M6 10h.01"/>',
  storage:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  modem:'<rect x="3" y="12" width="18" height="7" rx="1"/><path d="M7 12V5M12 19v2M16 15h.01M19 15h.01"/>',
  timeclock:'<rect x="4" y="2.5" width="16" height="19" rx="2"/><circle cx="12" cy="9.5" r="4"/><path d="M12 7.5v2l1.4 1.2M8 17h8"/>',
  plc:'<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M5 8h14M8.5 12h2M8.5 15.5h2M13.5 12h2M13.5 15.5h2M2 18h3M19 18h3"/>',
  other:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 12h8"/>'
};
export const svg = (t, cls='i') => {
  const T = TYPES[t] || {};
  /* An uploaded icon drawn in white (made for a coloured tile) takes the text colour instead, so it shows on the light
     tile of the calm look too. */
  if (T.icon === 'custom' && T.svgInner) return `<svg class="${cls} cu" viewBox="${VIEWBOX_RE.test(T.svgView || '') ? T.svgView : '0 0 24 24'}">${T.svgInner.replace(/\b(fill|stroke)=(["'])\s*(#fff|#ffffff|white)\s*\2/gi, '$1="currentColor"')}</svg>`;
  return `<svg class="${cls}" viewBox="0 0 24 24">${ICON[T.icon] || ICON.other}</svg>`;
};

/* ---------- reference data ---------- */
/* Object types are data: name, short name, colour and icon. Edited in Settings → Device types. */
export const TYPES = {
  pc:{label:'PC', short:'PC', color:'#2563eb', icon:'pc'},
  notebook:{label:'Notebook', short:'NB', color:'#1d4ed8', icon:'laptop'},
  server:{label:'Server', short:'Server', color:'#6d28d9', icon:'server'},
  /* No type of its own in the lists (0.9.160: a virtual machine is a Server with Kind Virtual machine): only what a type
     rule or a Lansweeper type name can point at, read as a virtual server. */
  vm:{label:'Server (virtual)', short:'VM', color:'#7c3aed', icon:'server'},
  accesspoint:{label:'Access point', short:'AP', color:'#0891b2', icon:'accesspoint'},
  sip:{label:'VoIP phone', short:'VoIP', color:'#16a34a', icon:'sip'},
  pbx:{label:'Telephone system', short:'PBX', color:'#15803d', icon:'pbx'},
  monitor:{label:'Monitor', short:'Monitor', color:'#64748b', icon:'monitor'},
  switch:{label:'Switch', short:'Switch', color:'#0d9488', icon:'switch'},
  printer:{label:'Printer', short:'Printer', color:'#78716c', icon:'printer'},
  patch:{label:'Patch panel', short:'Patch', color:'#0f766e', icon:'patch'},
  router:{label:'Router', short:'Router', color:'#0e7490', icon:'router'},
  firewall:{label:'Firewall', short:'Firewall', color:'#155e75', icon:'firewall'},
  modem:{label:'Modem', short:'Modem', color:'#57534e', icon:'modem'},
  storage:{label:'Storage', short:'Storage', color:'#5b21b6', icon:'storage'},
  android:{label:'Android device', short:'Android', color:'#65a30d', icon:'mobile'},
  ios:{label:'iOS device', short:'iOS', color:'#059669', icon:'mobile'},
  mobile:{label:'Other mobile device', short:'Mobile', color:'#047857', icon:'mobile'},
  plc:{label:'PLC / Controller', short:'PLC', color:'#86198f', icon:'plc'},
  timeclock:{label:'Time clock', short:'Time clock', color:'#b45309', icon:'timeclock'},
  camera:{label:'Camera / Recorder', short:'Camera', color:'#52525b', icon:'camera'},
  bmc:{label:'iLO / iDRAC', short:'iLO', color:'#4f46e5', icon:'bmc'},
  rack:{label:'Rack', short:'Rack', color:'#475569', icon:'rack'},
  other:{label:'Other', short:'Other', color:'#5a6b7d', icon:'other'}
};
/* A copy of the built-in types, used when a server has none saved yet. */
export const DEFAULT_TYPES = JSON.parse(JSON.stringify(TYPES));
/* Types that show a port grid in Ports: a switch, router, firewall or physical server. Patch panels have their own view. */
export const PORTED = ['switch', 'router', 'firewall', 'server'];
/* A device has a port view when it has a port count, whatever its type. Patch panels have their own view. */
export const hasPorts = o => !!o && o.type !== 'patch' && (PORTED.includes(o.type) || o.ports > 0);
/* Why a numbered port cannot be used on a device with ports: it has none set up yet, or the number is not one of them.
   '' when it can. Nothing is plugged into a port before the port exists. */
export const portRangeError = (t, p) => {
  /* A patch panel's ports are P01 up to its port count (24 when none is set), as its table draws them. */
  if (t && t.type === 'patch'){
    if (p == null || p === '') return '';
    const m = /^P(\d+)$/.exec(String(p)), n = t.ports || 24;
    return m && +m[1] >= 1 && +m[1] <= n ? '' : `${t.name} has ports P01 to P${String(n).padStart(2, '0')}.`;
  }
  if (!hasPorts(t) || p == null || p === '') return '';
  const n = (t.ports || 0) + (t.sfp || 0);
  if (!n) return `${t.name} has no ports yet. Set its port count first (Ports, or its details).`;
  /* A device with ports counts them by number: a name that is not one would be a port of its own, never shown. */
  return typeof p === 'number' && Number.isInteger(p) && p >= 1 && p <= n ? '' : `${t.name} has ports 1 to ${n}.`;
};
/* A port as typed, as it is stored: on a device with ports its number, also when typed as its label (1/5 for port 5
   with the naming 1/); on a patch panel P01; text on anything else. */
export const portValue = (t, raw) => {
  const s = String(raw ?? '').trim();
  if (!s || !t) return s;
  if (t.type === 'patch') return patchPortOf(s);
  if (hasPorts(t)){
    const pf = String(t.pfx ?? '').toLowerCase(), body = pf && s.toLowerCase().startsWith(pf) ? s.slice(pf.length) : s;
    if (/^\d+$/.test(body)) return +body;
  }
  return s;
};
const patchPortOf = v => { const m = /^p?(\d+)$/i.exec(v); return m ? 'P' + m[1].padStart(2, '0') : v.toUpperCase(); };
/* Built-in types the rest of the app relies on: they can be renamed and recoloured, not deleted. */
/* Types not offered in the lists (sidebar, type pickers, Settings → Device types): see vm above. */
export const LIST_HIDDEN_TYPES = ['vm'];
/* The types a list offers: [key, type] in their order, without the hidden ones. */
export const listTypes = () => Object.entries(TYPES).filter(([k]) => !LIST_HIDDEN_TYPES.includes(k));
/* A device's type as text: Server, or Server (virtual) for one whose Kind says virtual. */
export const typeText = o => { const l = (TYPES[o && o.type] || {}).label || (o && o.type) || ''; return o && o.kind === 'vm' && (o.type === 'server' || o.type === 'pc') ? `${l} (virtual)` : l; };
/* The type filter: the type, or vm for every virtual machine (a saved view or a view mail from before 0.9.160). */
/* A server's Kind for the filter under Server: vm, physical, or none (not known). */
export const SRV_KINDS = { vm: 'Virtual', host: 'Hypervisor host', physical: 'Physical', none: 'Not known' };
/* The room a location text names or is mapped to (Settings → Locations), as the server's mappedRoom finds it: one Map,
   made again only when the rooms or the mappings change. */
/* While a draw lasts the rooms do not change: the key is made once per draw, not for each device. */
let roomMapKey = '', roomMap = new Map(), roomMapGen = -1;
const roomOfText = text => {
  if (!cacheOn || roomMapGen !== drawGen){
    roomMapGen = cacheOn ? drawGen : -1;
    const key = LOCS.length + '|' + LOCS.join('\n') + '|' + JSON.stringify(st.adLocMap || {}) + JSON.stringify(st.locMap || {});
    if (key !== roomMapKey){
      roomMapKey = key; roomMap = new Map();
      for (const [k, r] of Object.entries({ ...(st.adLocMap || {}), ...(st.locMap || {}) })) if (LOCS.includes(r)) roomMap.set(String(k).trim().toLowerCase(), r);
      for (const l of LOCS) roomMap.set(l.trim().toLowerCase(), l);
    }
  }
  return roomMap.get(String(text).trim().toLowerCase()) || '';
};
/* The location a directory gives a device, as the syncs use it: its computer account's location in AD while AD is a
   source of the location (Settings → Data sources), else, with "Use the office of the device's user" on and no room
   here yet, the office of its user (AD or Entra). What it means here: the room it names or is mapped to, and whether
   that is the device's room ('same'), another room ('diff'), a room the device does not have yet ('fill'), or no room
   ('new'; auto: rooms are made from AD's text at the next sync). null when no directory says anything. */
/* The text of it alone, without looking up the room (the search reads it for every device). */
function dirLocText(o){
  const adText = fieldOrder(st, 'loc').includes('ad') && o.ad && o.ad.location ? String(o.ad.location).trim() : '';
  /* A printer: the location of its queue on the print server (published in AD, or as Lansweeper scans the server). */
  const aq = o.type === 'printer' ? adQueueOf(o, st.adPrintQueues) : null, adQ = aq && aq.location ? String(aq.location).trim() : '';
  const qText = !adText && o.type === 'printer' ? adQ || String((o.lsQueue && o.lsQueue.location) || '').trim() : '';
  const u = !adText && !qText && st.locFromOffice && !o.loc && o.uid && personOf(o.uid), text = adText || qText || String((u && u.profile && u.profile.office) || '').trim();
  return { text, adText, qText, adQ };
}
export function dirLocOf(o){
  const { text, adText, qText, adQ } = dirLocText(o);
  if (!text) return null;
  const room = roomOfText(text);
  return { text, src: adText ? 'AD' : qText ? 'Print queue' : 'Office', room, auto: !room && (!!adText || (!!qText && qText === adQ)) && !!st.adLocAuto,
    state: !room ? 'new' : !o.loc ? 'fill' : room === o.loc ? 'same' : 'diff' };
}
export const SRV_KIND_TEXT = { vm: 'Virtual machine', host: 'Hypervisor host', physical: 'Physical', none: 'Not known' };
/* A server's Kind: a virtual machine, a hypervisor host (a physical server that runs virtual machines: ESXi, Hyper-V,
   SimpliVity …), another physical one, or not known. */
export const kindOf = o => o.type !== 'server' ? '' : o.kind === 'vm' || o.kind === 'host' || o.kind === 'physical' ? o.kind : 'none';
/* Devices only registered in Entra (not joined, not in AD): most often personal (BYOD) ones, not the company's. They are
   kept out of the device types and listed on their own (the sidebar's "Entra registered" under the types). */
export const REGISTERED = 'registered';
export const REGISTERED_LABEL = 'Entra registered';
export const registeredOnly = o => !o.inAd && joinOf(o) === 'Entra registered';
export const ofTypeSel = (o, t) => !t || (t === REGISTERED ? registeredOnly(o) : !registeredOnly(o) && (t === 'vm' ? o.type === 'vm' || o.kind === 'vm' : o.type === t));
/* The label of the type picked on the left: a device type, or the devices only registered in Entra. */
export const typeSelLabel = t => t === REGISTERED ? REGISTERED_LABEL : t && TYPES[t] ? TYPES[t].label : '';
export const BUILTIN = ['pc','notebook','camera','bmc','server','vm','accesspoint','sip','mobile','monitor','switch','printer','patch','other','rack','pbx','plc','timeclock'];
/* Three states: in use (handed out or running), in stock (in the IT store, with nobody) and retired (disposed of, kept
   for the record). */
export const STATUS = {active:{label:'In use',cls:'ok'}, stock:{label:'In stock',cls:''}, retired:{label:'Retired',cls:'gone'}};
export const LOCS = [];
/* The VLANs of the whole inventory, from Settings. A connection picks one of them. */
export const VLANS = [];
/* The IP subnets of the network, each on a VLAN, with its gateway, DNS servers, ranges and the device types that take an address from it. */
export const SUBNETS = [];
/* The hand-entered fields of each type, from Settings: { type: [{key, label, kind}] }. */
export const TYPE_FIELDS = {};
/* The domains devices join, from Settings. An object's domain is picked from this list. */
export const DOMAINS = [];
/* The layout of the built-in fields per type: { type: { order: [keys], hidden: [keys], labels: { key: name } } }. */
export const FIELD_LAYOUT = {};
/* Fields a type starts with hidden, until its layout is changed in Settings: a phone's address changes with every Wi-Fi
   it joins, so of the network fields only its MAC address is shown. */
export const DEFAULT_HIDDEN = Object.fromEntries(['android', 'ios', 'mobile'].map(t => [t, ['ip', 'subnet', 'dhcp', 'gateway', 'dns', 'ip6']]));
export const hiddenOf = type => { const lay = FIELD_LAYOUT[type] || {}; return Array.isArray(lay.hidden) ? lay.hidden : (DEFAULT_HIDDEN[type] || []); };
/* "8 · Users"; a VLAN named only after its number ("VLAN 8") is just "8", so it never reads "VLAN 8 · VLAN 8". */
export const vlanLabel = vid => { if (vid == null || vid === '') return ''; const v = VLANS.find(x => x.vid === vid); return !v ? String(vid) : new RegExp(`^(vlan\\s*)?${v.vid}$`, 'i').test(String(v.name).trim()) ? String(v.vid) : `${v.vid} · ${v.name}`; };
/* Sites are kept as their own list, so a site can exist before it has any rooms. A location is a room within a site. */
export const SITES = [];
/* Racks are objects of type rack. Their height is the units field. */
export const racksList = () => objs.filter(o => o.type === 'rack');
export const rackUnits = r => r.units || 42;
export let PLANS = [];
/* Other modules change the list through this, since an imported name cannot be assigned. */
export const setPlans = v => { PLANS = v; };
/* Whether Lansweeper is used at all (Settings → Feed). When it is not, none of its data or panels are shown. */
export const LS_ON = () => st.useLansweeper !== false;
/* Whether the AD and the Entra & Intune syncs run (Settings → Active Directory, Entra & Intune). Sign-in does not depend on it. */
export const AD_ON = () => st.useAd !== false;
export const GRAPH_ON = () => st.useGraph !== false;
/* Lansweeper in use here: switched on, and set up or having sent something. A new inventory that never had it shows no
   Lansweeper status or filters, however the switch stands. */
export const LS_USED = () => LS_ON() && (!!(st.lansweeper && (st.lansweeper.endpoint || st.lansweeper.site)) || st.lsSource === 'api' || !!(SYNC && (SYNC.run || SYNC.lansweeper)) || objs.some(o => o.feed) || REVIEW.some(o => o.feed));
/* Whether Lansweeper data still comes in. Microsoft Graph being set up is SYNC.graph, from the server. */
export const lsLive = () => LS_ON() && st.feedOn !== false;
/* Fields only a scan fills in, that nobody types: hidden while Lansweeper is off. The values are kept. */
export const SCAN_ONLY = ['boot'];
/* The shortest a new password may be. The server enforces the same rule, and also refuses common passwords. */
export const PW_MIN = 12;
export const FIELD_LABEL = {ip:'IP address', ip6:'IPv6 address', mac:'MAC address', gateway:'Gateway', dns:'DNS servers', dhcp:'IP assignment', os:'Operating system', model:'Model', cpu:'CPU', ram:'Memory', fw:'Firmware', domain:'Domain', boot:'Last power event', disk:'Disks', av:'Antivirus', patch:'Last Windows update', mask:'Subnet mask', purchased:'Purchased', warranty:'Warranty ends', user:'User', loc:'Location'};
/* What else the feed brings, not a field of its own: each has a box in "Feed may overwrite" too. */
export const FEED_EXTRA = {ipRoom:'Room from IP location', software:'Installed software', links:'Monitors attached to PCs', dept:'Departments of people'};
export const FEED_EXTRA_HINT = {ipRoom:'A device without a location gets the room its IP address is in, from Lansweeper\'s IP locations', software:'The software Lansweeper finds replaces what it found before; software added by hand stays', links:'Monitors are attached to the PC Lansweeper scanned them on', dept:'A person named by Lansweeper gets the department from the directory Lansweeper reads, when they have none'};
/* Warranty: soon or ended (public/js/notices.js, shared with the server). */
export { WARRANTY_SOON_DAYS, warrantyState };
/* A device Lansweeper has not scanned for over three months may be gone, or Lansweeper cannot log on to it: it is sent
   all the same, and flagged so someone checks it by hand. */
/* A device Lansweeper tries to scan but has never scanned (it only knows it from Active Directory, or cannot log on):
   none of its details come from a scan. The rules are in where.js, shared with the server's weekly mail. */
export { SCAN_OLD_DAYS, NEVER_SCANNED_GRACE_DAYS } from './where.js';
export const neverScanned = (o, today = new Date()) => neverScannedWith(o, lsLive(), today);
export const scanOld = (o, today = new Date()) => scanOldWith(o, lsLive(), today, (st.whereDays && st.whereDays.scan) || SCAN_DAYS_DEFAULT);
/* The strongest sign that a device in use may be missing (where.js), with this page's newest push day and day limits. */
export const whereCtx = () => whereCtxOf(st, lsLive());
/* How long without a Lansweeper scan counts, in words (3 months, 6 months …), as set. */
export const scanSpan = () => span(whereCtx().scanDays);
export const whereOf = (/** @type {any[]} */ list) => whereAreThey(list, whereCtx());
export const whereSignOf = o => whereSign(o, whereCtx());
export const scanChip = o => !scanOld(o) ? '' : neverScanned(o)
  ? `<span class="chip warn lsst" title="Lansweeper has tried to scan it (last on ${dayText(o.feed.tried)}) but has never scanned it. Check by hand that it is there, and why Lansweeper cannot scan it.">Never scanned</span>`
  : `<span class="chip warn lsst" title="Lansweeper last scanned it on ${dayText(o.feed.scanned)}. Check by hand that it is still there and in use.">Check by hand</span>`;
export const dayText = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : (d || '');
/* A past day said the same way everywhere: today, yesterday, 12 days ago, then the date (from 31 days on). Anything
   that is not a day (a time with a T, or empty) gives dayText's answer. */
export const agoText = d => {
  const day = String(d || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return dayText(d);
  const t = new Date(), days = Math.round((Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) - Date.parse(day + 'T00:00:00Z')) / 864e5);
  return days < 0 ? dayText(day) : days === 0 ? 'today' : days === 1 ? 'yesterday' : days < 31 ? days + ' days ago' : dayText(day);
};
/* The same, with the date itself in the title when the words are relative. */
export const agoHtml = d => { const a = agoText(d), full = dayText(String(d || '').slice(0, 10)); return a === full ? esc(a) : `<span title="${esc(full)}">${esc(a)}</span>`; };
/* A relation always reads from -> to: "MON-0412 attached to ZH-PC-0142". The port belongs to the "to" end. */
/* Five kinds: connected (a device on a switch, router or patch port), uplink (a switch to its upstream switch, router or firewall),
   attached (a monitor or accessory on a computer, server or phone), hosted (a virtual machine on its host, shown as "runs on")
   and patched (a patch cord from a panel port, fromPort, to a switch port; public/js/cabling.js). */
export const KINDS = {
  connected:{fwd:'plugged into', rev:'plugged in here'},
  uplink:{fwd:'uplink to', rev:'uplink from'},
  attached:{fwd:'attached to', rev:'attached here'},
  hosted:{fwd:'runs on', rev:'hosts'},
  patched:{fwd:'patched to', rev:'patched from'}
};
/* Fields get their placeholder as a tooltip, and a select shows its chosen text, so nothing is unreadable on hover. */
export function fullTextTooltips(root = document.body){
  /** @type {NodeListOf<HTMLInputElement>} */ (root.querySelectorAll('input[placeholder], textarea[placeholder]')).forEach(el => { if (!el.title) el.title = el.placeholder; });
  root.querySelectorAll('select').forEach(el => { const o = el.selectedOptions[0]; if (o && !el.title) el.title = o.textContent.trim(); });
}
/* Cut-off text gets its full wording when the pointer reaches it. Only the element under the pointer is measured, so a
   large table is not laid out again on every redraw. */
let fullTextHoverBound = false;
export function bindFullTextOnHover(){
  if (fullTextHoverBound) return;
  fullTextHoverBound = true;
  document.addEventListener('pointerover', e => {
    const el = e.target;
    if (!(el instanceof HTMLElement) || el.title || el.children.length || el.closest('svg')) return;
    const text = el.textContent.trim();
    if (text && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible') el.title = text.replace(/\s+/g, ' ');
  });
}
/* What each kind means, shown as a tooltip in the relation dropdown. */
export const KIND_HINTS = {
  connected:'A device on a port of a switch, router, firewall or patch panel. Give its port number.',
  uplink:'A switch, router or firewall connected to the upstream device above it. Give the port on that upstream device.',
  attached:'A monitor or accessory attached to a computer, a physical server, a phone or a docking station (type Other).',
  hosted:'A virtual machine that runs on this physical server.',
  patched:'A patch cord from a port of this patch panel to a switch port. Set them on the panel\'s Ports table.'
};

/* ---------- ids ----------
   Every object has its own code (INV-0001). A feed reference (the Lansweeper asset ID) is only a link to the feed. */
/* Ids are random so two people creating things at once cannot pick the same one. Object codes are given by the server when the object is first saved. */
export const rid = () => Math.random().toString(36).slice(2, 10);
export const O = (type, name, f) => ({id:'o'+rid(), code:null, type, name, status:'active', feed:null, added: new Date().toISOString(), ...f});

export const objs = [];
/* The models named in the inventory: those typed on a device, and those listed in Settings. Every device offers them to choose from. */
export const MODELS = [];
/* Contracts and licences (Settings keys contracts, licences) and the currency of every amount. Replaced as a whole when changed. */
export const COSTS = {contracts: [], licences: [], currency: 'CHF'};
/* The contacts: internal IT people and those at IT partners (public/js/contacts.js). A device names them by id. */
export const CONTACTS = {list: []};
export const contactOf = id => id ? CONTACTS.list.find(c => c.id === id) || null : null;
/* The company the inventory belongs to (setting company): its name and logo (a PNG data URL) on entry sheets. */
export const COMPANY = {name: '', logo: ''};
export const modelNames = () => [...new Set([...MODELS, ...objs.map(o => o.model)].filter(Boolean))].sort((a, b) => a.localeCompare(b));
/* Sync markers. The last Lansweeper sync is the newest time a device carries from the feed. A device it created is New, and one
   saved by hand after that sync is Edited by hand. updateSync() is run before each render, so the markers match the data. */
export const SYNC = {run: '', time: 0, graph: false, defender: false, lansweeper: false};
export { stampTime };
export const updateSync = () => {
  SYNC.run = ''; SYNC.time = 0; firstAdded = 0;
  for (const o of objs){ const s = o.feed && o.feed.seen, t = stampTime(s); if (t > SYNC.time){ SYNC.time = t; SYNC.run = s; } }
};
/* Edited by hand is a word, not a pencil: a pencil reads as an Edit button. A card shows it in its footer (hand false
   here), so its top right corner is left to the pick box. */
/* Edited: a card on it says what was changed by hand since the last sync (the device's history lines with a name). */
export const handHtml = o => o.handAt && Date.parse(o.handAt) > SYNC.time ? `<span class="mk mk-hand" data-usedby="${esc(o.id)}" data-edited="1" role="button" tabindex="0" title="Edited by hand after the last sync: what changed">Edited</span>` : '';
/* When a device came into the inventory: its added date (by hand, a sync, or taken from Pending devices), else when Lansweeper
   first brought it. 0 when not known. */
export const NEW_DAYS = 7;
export const addedTime = o => Date.parse(o.added || '') || stampTime(o.feed && o.feed.created) || 0;
export const addedRecently = o => { const t = addedTime(o); const age = Date.now() - t; return !!t && age > -864e5 && age < NEW_DAYS * 864e5; };
/* New on a card: added in the last week, after the first import (on the day the inventory was first filled every device
   is new, and saying so says nothing). */
let firstAdded = 0;
export const isNewDevice = o => {
  if (o.review || !addedRecently(o)) return false;
  if (!firstAdded) firstAdded = objs.reduce((m, x) => { const t = addedTime(x); return t && (!m || t < m) ? t : m; }, 0);
  return addedTime(o) > firstAdded + 864e5;
};
/* The New mark is for news: each person sees it on a device until they open it, and for an hour at most after it was
   first shown to them (kept in this browser): 15 minutes. "Added this week" on the left still lists them for the week. */
const NEW_SHOWN_MS = 15 * 60e3;
/* Per device: when New was first shown (a time), or when it was opened (that time, negative). */
let newShown = null, newSave = /** @type {any} */ (0);
/* Browser storage can be switched off (blocked site data): then New shows as the added date says. */
let canStore = false;
try { canStore = typeof localStorage !== 'undefined' && !!localStorage; } catch { canStore = false; }
const shownMap = () => {
  if (!newShown){ try { newShown = JSON.parse(localStorage.getItem('ni-new-shown') || '{}') || {}; } catch { newShown = {}; } }
  return newShown;
};
const keepShown = () => {
  if (newSave) return;
  newSave = setTimeout(() => {
    newSave = 0;
    const m = shownMap(), cut = Date.now() - (NEW_DAYS + 1) * 864e5;
    for (const [k, v] of Object.entries(m)) if (Math.abs(v) < cut) delete m[k];
    try { localStorage.setItem('ni-new-shown', JSON.stringify(m)); } catch { /* not kept */ }
  }, 500);
};
/* Opened: no New on it any more, for this person. */
export const newSeen = id => { if (!canStore) return; const m = shownMap(); if (!(m[id] < 0)){ m[id] = -Date.now(); keepShown(); } };
const showNew = o => {
  if (!isNewDevice(o)) return false;
  const m = shownMap(), at = m[o.id];
  if (at < 0) return false;
  if (!at){ m[o.id] = Date.now(); keepShown(); return true; }
  return Date.now() - at < NEW_SHOWN_MS;
};
export const markHtml = (o, hand = true) => {
  const isNew = canStore ? showNew(o) : isNewDevice(o);
  return (isNew ? '<span class="mk mk-new">New</span>' : '') + (hand ? handHtml(o) : '');
};
/* An object by its id, from an index of where each id sits in objs. A hit is checked against objs itself, so a list that
   was refilled, sorted or spliced is never answered from a stale index: a miss rebuilds it once. */
let ID_AT = new Map();
const idAt = id => { const i = ID_AT.get(id); return i !== undefined && objs[i] && objs[i].id === id ? objs[i] : undefined; };
export const byId = id => {
  const hit = idAt(id);
  if (hit) return hit;
  ID_AT = new Map(objs.map((o, i) => [o.id, i]));
  return idAt(id) || REVIEW.find(o => o.id === id);
};
/* Devices a sync found that wait in Pending devices (o.review): kept apart from objs, so no list, count, plan or cost sees them
   until they are accepted. Ignored ones stay here too (review.ignored), so no sync brings them back. */
export const REVIEW = [];
export const REVIEW_SRC = { lansweeper: 'Lansweeper', ad: 'Active Directory', graph: 'Entra & Intune' };
/* A device waiting in Pending devices that a source saw, but not for this many days, is likely gone: shown grey. */
export const REVIEW_STALE_DAYS = 90;
/* The browser tests look objects up by name; the page itself finds them by id. */
export const byName = n => objs.find(o => o.name === n);

export const rels = [];
export const HISTORY = {};
/* The newest entries come first; the server keeps the same number (HISTORY_KEEP). */
/* extra: what an edit of one field changed (restore.js fieldNote), so the history can set it back. */
export const HISTORY_KEEP = 200;
export const hist = (o, t, msg, extra = null) => { const h = (HISTORY[o.id] ??= []); h.unshift(extra ? {t, msg, ...extra} : {t, msg}); if (h.length > HISTORY_KEEP) h.length = HISTORY_KEEP; };

/* What Lansweeper may overwrite out of the box (Settings → Lansweeper, and the field order's default). */
export const DEFAULT_POLICY = {ip:true, mac:true, os:true, model:true, cpu:true, ram:true, fw:true, boot:true, disk:false, av:false, domain:true, user:false, loc:false, status:false};
/* ---------- state ----------
   What the page shows and remembers while it is open: the sidebar filters (type, loc, status, scanOld, q and the
   others set from the sidebar or the Overview), the open tab and object tabs, the view settings of the Cards, Ports,
   Rack and Map tabs, the Settings tab, and the settings loaded from the server (feedOn, policy, ldap, lansweeper...).
   policy: which fields the feed may overwrite by default. Name and serial number are match keys, never overwritten.
   Each object can override these on its own page: the source picked for a field (o.pick). */
export const st = {swQ:'', objPortNo:{}, portJump:false, scope:null, rvWhy:'', newWeek:false, rvSrc:'', rvKnown:false, rvOld:false, gone:null, type:null, loc:null, status:null, scanOld:false, twins:false, q:'', tab:'cards', open:[], tabIds:['mine','overview','review','cards','table','map','plans','net','ips','prn','rack','sw','contracts','contacts'], portsDevice:null, cardsGroup:'none', portNo:3,
  rackId:null, setTab:'locations', feedOn:true, feedSync:true, mapOnly:true, mapAttached:false, mapLabels:false, mapFocus:null, mapPos:{},
  policy:/** @type {Record<string, boolean>} */ ({ ...DEFAULT_POLICY }),
  ldap:/** @type {Record<string, any>} */ ({url:'', bindDn:'', base:'', filter:'', group:'', nightly:true, disable:true, last:null}), lansweeper:{}};
export let APP_VERSION = '';
export const setAppVersion = v => { APP_VERSION = v; };
/* Retired devices: left out of the device lists, their counts and exports, unless shown (kept in this browser). */
try { st.showRetired = localStorage.getItem('ni-show-retired') === '1'; } catch { st.showRetired = false; }
try { const t = localStorage.getItem('ni-theme'); if (t) document.documentElement.dataset.theme = t; } catch { /* Browser storage can be blocked (a private window): then the choice is simply not kept. */ }

/* Where an object stands with Lansweeper. The card, the table and the Source panel all read this, so they always agree. */
export function syncOf(o){
  if (!LS_ON()) return null;
  if (o.excluded) return {k: 'excluded', label: 'Not synced · excluded', cls: 'kept'};
  if (o.detached) return {k: 'detached', label: 'Not synced · detached', cls: 'warn'};
  if (!o.feed) return {k: 'manual', label: 'Not in Lansweeper', cls: 'kept'};
  if (!o.feed.seen) return {k: 'waiting', label: 'Attached · waiting for sync', cls: 'info'};
  if (daysSince(o.feed.seen) >= 30) return {k: 'stale', label: 'Stale · last seen ' + o.feed.seen, cls: 'warn'};
  return {k: 'synced', label: 'Synced · ' + o.feed.seen, cls: 'ok'};
}
/* Microsoft Graph. The types a managed company device has: these are expected in Entra and Intune. */
export const GRAPH_TYPES = ['pc', 'notebook', 'ios', 'android', 'mobile'];
/* The types with AD, Entra and Defender marks: those Graph covers, and servers (in AD, often hybrid joined, Defender for
   Servers; Intune only when one is managed there). */
export const DIR_TYPES = [...GRAPH_TYPES, 'server'];
/* Intune's last contact with a device, else Entra's last sign-in; a device not heard of for 30 days may be gone. */
export const GRAPH_STALE_DAYS = 30;
export const graphLast = o => (o.graph && (o.graph.lastCheckIn || o.graph.lastSync || o.graph.lastSignIn)) || '';
export const graphStale = (o, today = new Date()) => { const t = Date.parse(graphLast(o)); return !isNaN(t) && (+today - t) / 864e5 > GRAPH_STALE_DAYS; };
/* How Intune names a compliance state, and how it reads here. */
export const COMPLIANCE = { compliant: ['ok', 'Compliant'], noncompliant: ['bad', 'Not compliant'], inGracePeriod: ['warn', 'In grace period'], conflict: ['warn', 'Conflict'],
  error: ['bad', 'Error'], configManager: ['', 'Config Manager'], unknown: ['', 'Unknown'] };
export const complianceChip = c => { const x = COMPLIANCE[c]; return c ? `<span class="chip ${x ? x[0] : ''}">${esc(x ? x[1] : c)}</span>` : ''; };
/* How a device is joined: from Graph (Entra joined, hybrid joined, Entra registered), else from the LDAP sync's
   computer accounts (joined to the on-premises AD only). Older syncs called hybrid "Domain joined". */
export const JOIN_INFO = {
  'Entra joined': 'Joined to Microsoft Entra only (cloud)',
  'Hybrid joined': 'Joined to the on-premises Active Directory and registered in Microsoft Entra',
  'Entra registered': 'Registered in Microsoft Entra, not joined: often a personal (BYOD) device',
  'AD joined': 'Joined to the on-premises Active Directory only: not in Microsoft Entra',
};
/* How a device is joined. A device Graph no longer has is not joined there any more, whatever it was. */
export const joinOf = o => {
  const j = o.graph && !o.graph.gone && o.graph.join;
  if (j) return j === 'Domain joined' ? 'Hybrid joined' : j === 'Registered' ? 'Entra registered' : j;
  return o.inAd ? 'AD joined' : '';
};
/* The filters of the sidebar's Microsoft Graph group. Not in Entra or Intune counts only the types expected there. */
/* A device of the inventory that a Graph record fits together with another one, so Graph put it on neither. */
export const graphAmbiguousOf = o => (st.graphAmbiguous || []).find(a => a.devices.includes(o.id)) || null;
const inGraph = o => !!o.graph && !o.graph.gone && o.status !== 'retired';
/* Each filter: its label, its colour, the test, and whether it is listed only when a device has it. */
/** @type {Record<string, [string, string, (o: any) => boolean, boolean?, boolean?]>} */
export const GRAPH_FILTERS = {
  noncompliant: ['Not compliant', 'bad', o => inGraph(o) && ['noncompliant', 'error'].includes(o.graph.compliance)],
  unencrypted: ['Not encrypted', 'warn', o => inGraph(o) && o.graph.encrypted === 'no'],
  /* Read only when Settings → Entra & Intune asks for it (Intune's health attestation of a Windows device). */
  secureboot: ['Secure Boot off', 'warn', o => inGraph(o) && o.graph.secureBoot === 'off', true],
  stale: [`No contact for ${GRAPH_STALE_DAYS} days`, 'warn', o => inGraph(o) && graphStale(o)],
  missing: ['Not in Entra or Intune', 'off', o => (!o.graph || !!o.graph.gone) && GRAPH_TYPES.includes(o.type) && o.status !== 'retired'],
  /* In Entra already, but not enrolled in Intune yet: of the types expected there. */
  nointune: ['Not in Intune', 'off', o => inGraph(o) && GRAPH_TYPES.includes(o.type) && !isIntune(o.graph.managed)],
  /* Records disabled in Entra are not duplicates to clean up: Entra keeps them switched off before they are deleted. */
  duplicates: ['Duplicates in Entra', 'warn', o => inGraph(o) && (o.graph.others || []).some(x => !x.disabled), true],
  ambiguous: ['Name or serial used twice', 'warn', o => o.status !== 'retired' && !!graphAmbiguousOf(o), true],
  /* By how the device is joined. */
  entra: ['Entra joined', 'join', o => o.status !== 'retired' && joinOf(o) === 'Entra joined'],
  hybrid: ['Hybrid joined', 'join', o => o.status !== 'retired' && joinOf(o) === 'Hybrid joined'],
  adonly: ['AD joined only', 'join', o => o.status !== 'retired' && joinOf(o) === 'AD joined'],
  registered: ['Entra registered', 'join', o => o.status !== 'retired' && joinOf(o) === 'Entra registered'],
  notjoined: ['Not joined', 'join', o => o.status !== 'retired' && GRAPH_TYPES.includes(o.type) && !joinOf(o)],
  /* Opened from the Overview; in the sidebar only while they filter. */
  managed: ['Managed by Intune', 'ok', o => inGraph(o) && isIntune(o.graph.managed), true, true],
  unmanaged: ['In Entra, not managed by Intune', 'off', o => inGraph(o) && !isIntune(o.graph.managed), true, true],
  compliant: ['Compliant', 'ok', o => inGraph(o) && o.graph.compliance === 'compliant', true, true],
  grace: ['In grace period', 'warn', o => inGraph(o) && o.graph.compliance === 'inGracePeriod', true, true],
};
/* The operating system of a device as a family: Windows 11, Windows 10, Windows Server 2022, macOS, iOS, Android, Linux.
   Graph writes Windows by its build (10.0.22631): from build 22000 on it is Windows 11. Lansweeper shortens names
   ("Win 2019", "Win 2012 R2"): a Windows with a year is a server. */
export const osFamily = o => {
  const v = String(o.os || '').trim(), l = v.toLowerCase();
  /* No system reported, or one not known: the name or model may still say (FortiGate_40F, acmeesxi21, jdoe-iphone). */
  if (!v || !knownOs(l)) return osByName(o) || (v ? 'Other' : '');
  const server = l.match(/windows\s*server\s*(\d{4})?(\s*r2)?/) || l.match(/\b(?:win(?:dows)?|server)\s*(200[3-9]|20[1-3]\d)(\s*r2)?\b/);
  if (server) return 'Windows Server' + (server[1] ? ' ' + server[1] + (server[2] ? ' R2' : '') : '');
  const build = l.match(/windows\s*10\.0\.(\d+)/);
  if (build) return +build[1] >= 22000 ? 'Windows 11' : 'Windows 10';
  /* AD names some Windows 11 machines Windows 10 and gives the build: Windows 10 Enterprise (10.0.22631). */
  const adBuild = /windows\s*10\b/.test(l) && l.match(/\b10\.0\.(\d{5})\b/);
  if (adBuild) return +adBuild[1] >= 22000 ? 'Windows 11' : 'Windows 10';
  const win = l.match(/win(?:dows)?\s*(11|10|8\.1|8|7)\b/);
  if (win) return 'Windows ' + win[1];
  return osText(l) || 'Other';
};
/* The families a system's own text names, after Windows (above). Cisco's IOS is not Apple's iOS. */
const osText = l => {
  if (/cisco|\bios[\s-]?x[er]\b/.test(l)) return 'Cisco IOS';
  if (/mac\s*os|macos|\bos x\b/.test(l)) return 'macOS';
  if (/ipados|\bios\b|iphone os/.test(l)) return 'iOS / iPadOS';
  if (/android/.test(l)) return 'Android';
  if (/fortios|fortigate/.test(l)) return 'FortiOS';
  if (/esxi|vmware/.test(l)) return 'VMware ESXi';
  if (/hyper-v server/.test(l)) return 'Hyper-V Server';
  if (/proxmox/.test(l)) return 'Proxmox VE';
  if (/xenserver|xcp-ng|citrix hypervisor/.test(l)) return 'Citrix Hypervisor';
  if (/linux|ubuntu|debian|red hat|rhel|centos|suse|fedora/.test(l)) return 'Linux';
  if (/windows/.test(l)) return 'Windows (other)';
  return '';
};
const knownOs = l => /win|server/.test(l) || !!osText(l);
/* From the device's name and model, when its system says nothing: the few names that tell the system for sure. */
const osByName = o => {
  const t = `${o.name || ''} ${o.model || ''}`.toLowerCase();
  if (/forti(gate|wifi|os)|\bfgt[-_\d]/.test(t)) return 'FortiOS';
  if (/esxi|vmware esx/.test(t)) return 'VMware ESXi';
  if (/iphone|ipad|ipod/.test(t)) return 'iOS / iPadOS';
  return '';
};
/* Systems the maker no longer updates. */
export const OS_ENDED = ['Windows 10', 'Windows 8.1', 'Windows 8', 'Windows 7', 'Windows Server 2003', 'Windows Server 2008', 'Windows Server 2008 R2', 'Windows Server 2012', 'Windows Server 2012 R2'];
/* The Microsoft Graph status of a device on its card: its join type and compliance. Red when it is not compliant. */
export const graphChip = o => {
  if (!SYNC.graph || !o.graph || o.graph.gone || (!o.graph.join && !o.graph.compliance)) return '';
  const c = COMPLIANCE[o.graph.compliance];
  const text = [joinOf(o), c ? c[1] : o.graph.compliance].filter(Boolean).join(' · ');
  return `<span class="chip ${c && c[0] === 'bad' ? 'bad' : c && c[0] === 'warn' ? 'warn' : 'ok'}" title="Microsoft Entra and Intune">${esc(text)}</span>`;
};
/* AD, Entra and Intune on the card of a computer or phone: three marks that read at a glance, each lit when the device
   is there, with the details in its tooltip. Shown when Cards → "AD · Entra · Intune" is ticked; then they stand in for
   the Graph chip. AD: a computer account (the LDAP sync's) or hybrid joined. Entra: joined, hybrid or registered.
   Intune: managed, coloured by compliance. */
export const JOIN_STATE = { 'Entra joined': ['en', 'joined'], 'Hybrid joined': ['hy', 'hybrid'], 'Entra registered': ['reg', 'registered'] };
export const COMPLIANCE_SHORT = { compliant: 'compliant', noncompliant: 'not compliant', inGracePeriod: 'grace', conflict: 'conflict', error: 'error' };
/* The AD, Entra and Intune marks of a device (and Defender, once read) as HTML, as described above. '' for a type
   Graph does not cover. */
const JB_SHORT = { AD: 'AD', Entra: 'EN', Intune: 'IN', Defender: 'DF' };
export const joinBadges = o => {
  if (!DIR_TYPES.includes(o.type)) return '';
  const srv = o.type === 'server';
  /* What Graph said counts only while Graph is set up, as for the Graph chip: an old record is not shown as current. */
  const g = SYNC.graph && o.graph && !o.graph.gone ? o.graph : null, j = g ? joinOf(o) : o.inAd ? 'AD joined' : '';
  const ad = !!o.inAd || j === 'Hybrid joined', en = JOIN_STATE[j], it = !!(g && isIntune(g.managed));
  const c = it ? COMPLIANCE[g.compliance] : null, cls = !c ? 'ok' : c[0] === 'bad' ? 'bad' : c[0] === 'warn' ? 'warn' : c[0] === 'ok' ? 'ok' : 'nc';
  /* data-k: the short mark the List's Directory column shows, in one order (AD, EN Entra, IN Intune, DF Defender); a
     server not in Intune has no IN, and its DF moves up. */
  const seg = (on, kind, label, state, tip) => `<span class="jb ${on ? 'on ' + kind : 'no'}" title="${esc(tip)}"><i aria-hidden="true"></i><b data-k="${JB_SHORT[label]}">${label}</b> <small>${esc(state)}</small></span>`;
  const tips = [
    ad ? (o.inAd ? 'Active Directory: has a computer account' + (j === 'Hybrid joined' ? ', hybrid joined' : '') : 'Active Directory: hybrid joined') : 'Active Directory: no computer account found',
    en ? `Microsoft Entra ID (Azure AD): ${j}. ${JOIN_INFO[j]}` : 'Microsoft Entra ID (Azure AD): not joined or registered',
    it ? `Microsoft Intune: managed${c ? ', ' + c[1].toLowerCase() : ''}` : g ? `Microsoft Intune: not managed${otherManager(g.managed) ? ' (' + otherManager(g.managed) + ')' : ''}` : 'Microsoft Intune: not managed',
  ];
  /* Without Microsoft Graph set up this app cannot know Entra or Intune: those two say so instead of "not joined". */
  const unk = (label, what) => `<span class="jb unk" title="${esc(what)}: not known, Microsoft Graph is not set up"><i aria-hidden="true"></i><b data-k="${JB_SHORT[label]}">${label}</b> <small>not checked</small></span>`;
  if (!SYNC.graph) { tips[1] = 'Microsoft Entra ID (Azure AD): not known, Microsoft Graph is not set up'; tips[2] = 'Microsoft Intune: not known, Microsoft Graph is not set up'; }
  /* Defender for Endpoint, once it has been read (Settings): active and low risk is green, inactive or medium risk amber,
     high risk red. */
  const df = SYNC.defender ? defenderState(o) : null;
  if (df) tips.push(df.tip);
  /* A server not in Intune shows no Intune mark (Intune is not where servers are kept); the marks after it move up, no
     gap is left. Each mark says what it is (AD, EN, IN, DF). */
  const noIn = srv && !it;
  if (noIn) tips.splice(2, 1);
  const n = 1 + 2 - (noIn ? 1 : 0) + (df ? 1 : 0);
  return `<div class="jbar${n === 4 ? ' jbar4' : n === 2 ? ' jbar2' : ''}" role="img" aria-label="${esc(tips.join('. '))}">
    ${seg(ad, 'ad', 'AD', ad ? (j === 'Hybrid joined' ? 'hybrid' : 'joined') : 'not joined', tips[0])} ${SYNC.graph ? `${seg(!!en, en ? en[0] : '', 'Entra', en ? en[1] : 'not joined', tips[1])} ${noIn ? '' : seg(it, cls, 'Intune', it ? (COMPLIANCE_SHORT[g.compliance] || 'managed') : 'not managed', tips[2])}` : unk('Entra', 'Microsoft Entra ID (Azure AD)') + (noIn ? '' : ' ' + unk('Intune', 'Microsoft Intune'))}${df ? ' ' + seg(df.on, df.cls, 'Defender', df.state, df.tip) : ''}
  </div>`;
};
/* What Defender for Endpoint says of a device, for its mark and its page. */
export function defenderState(o){
  const d = o.defender;
  if (!d) return { on: false, cls: '', state: 'not onboarded', tip: 'Microsoft Defender for Endpoint: not onboarded' };
  const health = { Active: 'active', Inactive: 'inactive', ImpairedCommunication: 'impaired', NoSensorData: 'no sensor data', NoSensorDataImpairedCommunication: 'no sensor data' }[d.health] || String(d.health || 'unknown').toLowerCase();
  const risk = String(d.risk || '').toLowerCase(), high = risk === 'high', medium = risk === 'medium';
  const cls = high ? 'bad' : d.health !== 'Active' || medium ? 'warn' : 'ok';
  const last = d.lastSeen ? ', last seen ' + d.lastSeen.slice(0, 10) : '';
  return { on: true, cls, state: high || medium ? `${risk} risk` : health,
    tip: `Microsoft Defender for Endpoint: ${health}${risk && risk !== 'none' ? ', risk ' + risk : ''}${d.exposure ? ', exposure ' + d.exposure.toLowerCase() : ''}${last}` };
}
/* When a device was last seen, by whichever source saw it last: Lansweeper's scan, its AD logon, Intune's check-in,
   its Entra sign-in or Defender. at: the day with its time where the source gives one (Intune, Entra, Defender), for
   the hover; AD and Lansweeper give the day only. */
/* A device waiting in Pending devices that no source has seen for REVIEW_STALE_DAYS (or never) is likely gone: grey, Old,
   and left out of Accept all unless asked. */
/* Seen by a source, but not for REVIEW_STALE_DAYS: likely gone. Never scanned at all is not "gone" (Lansweeper may list a
   computer it has not scanned yet). */
export const reviewStale = o => { const s = lastSeenOf(o); return !!s && s.days > REVIEW_STALE_DAYS; };
/* The latest a source saw the device: {src, day, at, days}, days counted to today. null when no source has a date. */
/* Worked out once per device while the page is drawn: the sidebar counts and the list ask the same of every device.
   Only while drawing (withDrawCache), each draw afresh, so anything asked outside a draw is always worked out anew. */
let drawGen = 0, cacheOn = false;
/** @template T @param {() => T} fn @returns {T} */
export function withDrawCache(fn){ const was = cacheOn; if (!was){ cacheOn = true; drawGen++; } try { return fn(); } finally { if (!was) cacheOn = false; } }
const perDraw = fn => { let gen = -1, map = new WeakMap(); return o => { if (!cacheOn || !o || typeof o !== 'object') return fn(o); if (gen !== drawGen){ gen = drawGen; map = new WeakMap(); } if (map.has(o)) return map.get(o); const v = fn(o); map.set(o, v); return v; }; };
/* One value worked out once per draw (or each time when asked outside one). */
/** @template T @param {() => T} fn @returns {() => T} */
export const oncePerDraw = fn => { let gen = -1, v; return () => { if (!cacheOn) return fn(); if (gen !== drawGen){ gen = drawGen; v = fn(); } return v; }; };
/* Hosts and their virtual machines, from the "runs on" links (hosted), worked out once per draw. */
const hostedMaps = oncePerDraw(() => {
  const host = new Map(), vms = new Map();
  for (const r of rels) if (r.kind === 'hosted'){ host.set(r.from, r.to); const l = vms.get(r.to); if (l) l.push(r.from); else vms.set(r.to, [r.from]); }
  return { host, vms };
});
/* The host a virtual machine runs on, and the virtual machines on a host (not retired ones). */
export const hostOfVm = o => byId(hostedMaps().host.get(o.id));
export const vmsOn = o => (hostedMaps().vms.get(o.id) || []).map(byId).filter(v => v && v.status !== 'retired');
/* Per object, once per draw: exported for other modules' lookups. */
export const perDrawOf = perDraw;
export const lastSeenOf = perDraw(o => lastSeenNow(o));
function lastSeenNow(o){
  /* Intune's date only for a device Intune manages, Entra's for its sign-in (intune.js graphSeen). */
  const all = seenDates(o);
  if (!all.length) return null;
  const when = (/** @type {string[]} */ [, d, raw]) => /T\d{2}:\d{2}/.test(raw) && Date.parse(raw) ? Date.parse(raw) : Date.parse(d + 'T00:00:00Z');
  const best = all.sort((a, b) => when(b) - when(a))[0], [src, day, raw] = best;
  const t = new Date(), today = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
  const timed = /T\d{2}:\d{2}/.test(raw) && Date.parse(raw);
  return { src, day, at: timed ? stamp(new Date(timed)) : dayText(day), days: Math.max(0, Math.round((today - Date.parse(day + 'T00:00:00Z')) / 864e5)) };
}
/* A device only Lansweeper knows, named by an IP address and with no serial number: most often a detection of
   something on the network that was never identified (Sources & quality → Lansweeper → Named only by an IP address). */
export const ipOnlyDevice = o => /^\d{1,3}(\.\d{1,3}){3}$/.test(String(o.name || '').trim()) && !String(o.serial || '').trim() && feedLinked(o) && !o.inAd && !o.graph;
/* Not seen by any source for 30 days, or never seen: what the bar over that list proposes to retire. */
export const unseen30 = o => { const s = lastSeenOf(o); return !s || s.days > 30; };
/* Last seen, under More filters: no source has ever seen it, or none for over 30 or 90 days. [label, test]. */
/** @type {Record<string, [string, (o: any) => boolean]>} */
export const SEEN_FILTERS = {
  never: ['Never seen by a source', o => !lastSeenOf(o)],
  d30: ['Not seen for 30 days', o => { const s = lastSeenOf(o); return !!s && s.days > 30; }],
  d90: ['Not seen for 90 days', o => { const s = lastSeenOf(o); return !!s && s.days > 90; }],
};
/* Gone from a source: the rule is in gone.js, shared with the server; here with the page's newest push day. */
export { SOURCE_NAMES } from './gone.js';
/** @returns {{src: string, name: string, gone: boolean, when: string}[]} */
export const sourcesOf = perDraw(o => sourcesOfWith(o, st.lsPresence));
export const goneFrom = o => o.status === 'retired' ? [] : sourcesOf(o).filter(x => x.gone);
/* Gone from a source, under More filters: from one source in particular, from at least one, or from every source the
   device was in (nothing lists it any more). [label, test]. */
/** @type {Record<string, [string, (o: any) => boolean]>} */
export const GONE_FILTERS = {
  any: ['From any source', o => goneFrom(o).length > 0],
  all: ['From every source it was in', o => goneAllWith(o, st.lsPresence)],
  ls: ['From Lansweeper', o => goneFrom(o).some(x => x.src === 'ls')],
  ad: ['From Active Directory', o => goneFrom(o).some(x => x.src === 'ad')],
  graph: ['From Entra & Intune', o => goneFrom(o).some(x => x.src === 'graph')],
};
/* Data quality: what a device of the inventory lacks, or where its sources disagree. The Overview counts each, and a
   click lists them (st.quality). [name, what it means, test]. A responsible is asked for once there are internal contacts. */
export const PERSONAL = ['pc', 'notebook', 'mobile', 'android', 'ios'];
/* The people by id, for the checks below (the user list lives in Settings, which sets it here). */
let PEOPLE_LIST = [], PEOPLE = new Map();
export const setPeople = list => { PEOPLE_LIST = list || []; PEOPLE = new Map(); };
/* Made again when people were added or removed since. */
const personOf = id => { if (PEOPLE.size !== PEOPLE_LIST.length) PEOPLE = new Map(PEOPLE_LIST.map(u => [u.id, u])); return PEOPLE.get(id); };
/* Whether person p is the primary user Graph names (g.owner, a UPN; g.ownerName, a display name): by UPN, mail or login,
   by name, or (a person from AD) by the login before the @. */
const isOwner = (p, g) => {
  const low = v => String(v || '').trim().toLowerCase(), owner = low(g.owner);
  return [p.entra && p.entra.upn, p.profile && p.profile.mail, p.login].some(v => low(v) === owner) || (!!g.ownerName && low(g.ownerName) === low(p.name))
    || (p.source === 'ldap' && owner.split('@')[0] === low(p.login));
};
/* A device given to someone here whose primary user in Intune is someone else. */
export const ownerDiffers = o => {
  const p = o.uid && personOf(o.uid), g = o.graph;
  return !!p && !!g && !g.gone && !!g.owner && o.status !== 'retired' && !isOwner(p, g);
};
/* The person here Intune names as the primary user of o, or null (nobody here, or not in Intune). */
export const intuneOwnerOf = o => {
  const g = o.graph;
  if (!g || g.gone || !g.owner) return null;
  return PEOPLE_LIST.find(p => p.active !== false && isOwner(p, g)) || null;
};
/* Checks that are a tip, not a gap: listed in Data quality, but left out of its score (a responsible is optional). */
export const QUALITY_TIPS = ['noresp'];
/* A device Data quality counts as not complete: a check that is no tip finds something. */
export const qualityGap = (/** @type {any} */ o) => Object.entries(QUALITY).some(([k, q]) => !QUALITY_TIPS.includes(k) && q[2](o));
/* How many devices not retired have each serial number (placeholders such as "To be filled by O.E.M." left out). */
/* Built once and kept for a moment (a draw, or the bell counting every device outside one): asked per device, it would
   otherwise go through all devices each time. */
/* The serials counted once per draw; outside a draw once per task (a list checked device by device), so a serial changed
   since is never counted from before. */
const countSerials = () => { const m = new Map(); for (const o of objs) if (o.status !== 'retired' && o.serial && !isPlaceholderSerial(o.serial)) { const k = String(o.serial).trim().toLowerCase(); m.set(k, (m.get(k) || 0) + 1); } return m; };
const serialsPerDraw = oncePerDraw(countSerials);
/** @type {Map<string, number>|null} */ let serialMap = null;
const serialCount = () => {
  if (cacheOn) return serialsPerDraw();
  if (!serialMap){ serialMap = countSerials(); queueMicrotask(() => { serialMap = null; }); }
  return serialMap;
};
/** @type {Record<string, [string, string, (o: any) => boolean]>} */
export const QUALITY = {
  /* Devices only registered in Entra (most often personal) are no company assets: left out of the asset checks. */
  noloc: ['No location', 'Where it is is not recorded', o => !o.loc && !registeredOnly(o)],
  noresp: ['No responsible', 'No internal responsible, though there are internal contacts', o => !o.respIn && !registeredOnly(o) && CONTACTS.list.some(c => c.kind === 'internal')],
  noserial: ['No serial number', 'A physical device without its serial number', o => !o.serial && o.kind !== 'vm' && !['vm', 'rack', 'patch'].includes(o.type) && !registeredOnly(o)],
  inusestore: ['In use, but in a store room', 'Handed out or in use, yet its room is a store room (Settings → Locations): set where it is now', o => o.status === 'active' && !!o.loc && Object.values(st.stockRooms || {}).includes(o.loc)],
  dupserial: ['Serial number used twice', 'Another device not retired has the same serial number: one of them is a duplicate, or a serial was typed wrong', o => o.status !== 'retired' && !!o.serial && (serialCount().get(String(o.serial).trim().toLowerCase()) || 0) > 1],
  nomodel: ['No model', 'A physical device without its model', o => !String(o.model || '').trim() && o.kind !== 'vm' && !['vm', 'rack', 'patch'].includes(o.type) && !registeredOnly(o)],
  nouser: ['No user', 'A computer or phone in use that nobody is assigned to', o => PERSONAL.includes(o.type) && o.status === 'active' && !o.uid && !o.user && !o.hotdesk && !registeredOnly(o)],
  unseen: ['Not seen for 90 days', 'No source has seen it for over 90 days: is it still there?', o => { const s = lastSeenOf(o); return !!s && s.days > 90; }],
  unconfirmed: ['Not confirmed on site for 12 months', 'Not found in an inventory check, or confirmed on its page, for over a year', o => { if (registeredOnly(o) || !(st.stocktakes || []).some(t => t.finished)) return false; const d = daysSinceVerified(o); return d === null || d > STOCKTAKE_DAYS; }],
  /* In stock, but someone has it: a user on it, or Intune's primary user is a person here and a source saw it lately. */
  stockused: ['In stock, but someone uses it', 'In stock, though it has a user, or Intune names a person here as its primary user and a source saw it in the last 30 days: hand it out, or, if it really is in stock, change its primary user in Intune', o => {
    if (o.status !== 'stock' || !PERSONAL.includes(o.type)) return false;
    if (o.uid || o.hotdesk || String(o.user || '').trim()) return true;
    const s = intuneOwnerOf(o) && lastSeenOf(o);
    return !!s && s.days <= 30;
  }],
  leaver: ['With someone who left', 'Assigned to a person who is deactivated: search their name, open them and use Take all back, or give the devices to someone else', o => !['retired', 'stock'].includes(o.status) && !!o.uid && !!personOf(o.uid) && personOf(o.uid).active === false],
  addisabled: ['Disabled in AD, marked in use', 'Its computer account is disabled in Active Directory, but here it is in use', o => o.status === 'active' && !!(o.ad && o.ad.disabled)],
  ownerdiff: ['Intune names someone else', 'The primary user in Intune is not the person it is assigned to here', o => ownerDiffers(o)],
  /* Virtual or physical: a server no source could tell about (from AD only, entered by hand). */
  nokind: ['Server, virtual or physical not known', 'Set its Kind on its page, or for many at once with Edit fields (Kind)', o => o.type === 'server' && o.status !== 'retired' && kindOf(o) === 'none'],
  /* A virtual machine whose host is retired or no source knows any more: it has moved, or is gone too. */
  hostgone: ['Runs on a retired or gone host', 'Its host is retired or gone from every source: under Relations on its page, link the host it runs on now, or retire it too', o => { if (o.status === 'retired') return false; const h = hostOfVm(o); return !!h && (h.status === 'retired' || goneAllWith(h, st.lsPresence)); }],
  /* What AD (or the user's office) gives as location, and the rooms here. */
  locnew: ['Location from AD not a room yet', 'AD, the print server or the user\'s office names a place that is no room here: add it, or map it to a room, in Settings → Locations', o => { if (o.status === 'retired') return false; const d = dirLocOf(o); return !!d && d.state === 'new' && !d.auto; }],
  locdiff: ['Room differs from AD', 'AD, the print server or the user\'s office names another room than the one recorded here', o => o.status !== 'retired' && (dirLocOf(o) || {}).state === 'diff'],
  reported: ['Problem reported by its user', 'Its user reported a problem: look at it, then mark it as done on the device', o => !!o.reported && !o.reported.done],
  conflict: ['Sources disagree', 'Lansweeper, Intune or AD give a field different values: compare and pick one', o => !!o.vals && Object.keys(o.vals).some(k => sourcesDisagree(o, k))],
};
/* A rack holds devices; it is none itself: Data quality asks nothing of it. */
for (const q of Object.values(QUALITY)){ const t = q[2]; q[2] = o => !!o && o.type !== 'rack' && t(o); }
/* "Seen today · Intune", "Seen 3 days ago · AD", "Seen 12.08.2026 · Lansweeper": amber after 30 days. */
export const seenChip = o => {
  const s = lastSeenOf(o); if (!s) return '';
  const when = agoText(s.day);
  return `<span class="chip ${s.days > GRAPH_STALE_DAYS ? 'warn' : 'ok'} lsst seen" title="Last seen ${esc(s.at)} by ${esc(s.src)}">Seen ${esc(when)} · ${esc(s.src)}</span>`;
};
export const syncChip = o => { const s = syncOf(o); return s ? `<span class="chip ${s.cls} lsst" data-sync="${s.k}" title="${esc(s.label)}">${esc(s.label)}</span>` : ''; };

/* The feed owns a field when the object is linked, it has not overridden the field, and the default allows it. */
/* An object excluded from the sync, or detached, is not linked to Lansweeper: its fields are its own. */
export const feedLinked = o => !!o.feed && !o.excluded && !o.detached;
/* Where a field's value came from: 'hand', 'ls' (Lansweeper), 'graph' (Intune), 'ad' or 'unknown'; null for an empty
   field. Noted on the device (o.src) since the sources are kept; for older values it is worked out as far as it can be:
   kept by hand (unticked), still filled in by Lansweeper, added from Graph, or a device no sync has, else unknown. */
export function sourceOf(o, k){
  /* Type, status and kind are always set and say nothing of a source: no mark. */
  if (['type', 'status', 'kind'].includes(k)) return null;
  const custom = k.startsWith('custom.'), v = custom ? (o.custom || {})[k.slice(7)] : o[k];
  if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return null;
  if (custom) return 'hand';
  const s = o.src && o.src[k];
  if (s) return s;
  if (o.pick && o.pick[k] === 'hand') return 'hand';
  /* A device a sync added: its name and serial number came from there too, not only the fields it keeps up to date. */
  if (feedLinked(o) && ((FIELD_LABEL[k] && feedOwns(o, k)) || (o.feed && o.feed.created && (FIELD_LABEL[k] || k === 'name' || k === 'serial')))) return 'ls';
  if (o.graph && o.graph.added && ['name', 'model', 'os', 'serial', 'user'].includes(k)) return 'graph';
  if (!o.feed && !(o.graph && o.graph.added)) return 'hand';
  return 'unknown';
}
const SRC_ICON = {
  hand: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  ls: '<circle cx="12" cy="12" r="9"/><path d="M12 7a5 5 0 1 0 5 5"/><path d="M12 12l6.4-6.4"/>',
  graph: '<path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6.1 10.2 4 4 0 0 0 7 18z"/>',
  ad: '<path d="M10 3h4v4h-4zM4 17h4v4H4zM16 17h4v4h-4zM12 7v5M6 17v-5h12v5"/>',
  unknown: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.2a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.5M12 16.8h.01"/>',
};
/* What the source mark says when pointed at. */
export function sourceText(o, k, src = sourceOf(o, k)){
  const keep = ' Typing a value here keeps yours.';
  if (src === 'hand') return 'Set by hand' + (o.handAt ? ` · last edited here ${stamp(new Date(o.handAt))}` : '');
  if (src === 'ls') return 'From Lansweeper' + (o.feed && o.feed.scanned ? ` · last scan ${dayText(o.feed.scanned)}` : '');
  /* Its newest date, named for what it is: a check-in of its manager, or an Entra sign-in (intune.js graphSeen). */
  if (src === 'graph'){ const [w, at] = graphSeen(o.graph)[0] || []; return 'From Microsoft Entra & Intune' + (at && Date.parse(at) ? ` · ${w === 'Entra' ? 'last sign-in' : 'last check-in'} ${stamp(new Date(at))}` : o.graph && o.graph.seen ? ` · read ${o.graph.seen}` : '') + '.' + keep; }
  if (src === 'ad') return 'From the computer account in Active Directory' + (o.ad && o.ad.logon ? ` · last logon ${dayText(o.ad.logon)}` : '') + '.' + keep;
  if (src === 'unknown') return 'Where this value came from is not known: it was set before the sources were noted';
  return '';
}
/* The device a record named by a DNS name most likely stands for: pc-nb35.corp.example with no serial number, when a
   device here is named PC-NB35. Such a second record is often left in Lansweeper by a docking station's or a USB network
   adapter. A record marked as no duplicate (notTwin) has none, unless marked asks for the one it was marked against.
   Retired devices count on neither side; the device may also still wait in Pending devices. The names are indexed
   once per task, so a list of thousands stays quick. */
/* A record of exactly the same name, with no serial number, beside one that has a serial number, is the same: Lansweeper
   keeps a second asset of a notebook it found through a dock's network adapter (its model the adapter's maker). */
let twinIdx = null, serialIdx = null;
let nameN = null;
export function twinOf(o, { marked = false } = {}){
  /* A record already decided on (ignored or merged in Pending devices) is no open question. */
  if (!o || (o.notTwin && !marked) || (o.review && o.review.ignored) || o.serial || o.status === 'retired' || !o.name || /^\d{1,3}(\.\d{1,3}){3}$/.test(o.name)) return null;
  if (!twinIdx){
    twinIdx = new Map(); serialIdx = new Map(); nameN = new Map();
    for (const x of [...objs, ...REVIEW.filter(r => !r.review.ignored)]) if (x.status !== 'retired' && x.name) {
      const k = String(x.name).toLowerCase();
      nameN.set(k, (nameN.get(k) || 0) + 1);
      if (!twinIdx.has(k)) twinIdx.set(k, x);
      if (x.serial && !isPlaceholderSerial(x.serial) && !x.review && !serialIdx.has(k)) serialIdx.set(k, x);
    }
    queueMicrotask(() => { twinIdx = serialIdx = nameN = null; });
  }
  const name = String(o.name).toLowerCase();
  if (/^[^.\s]+\.[^.\s]+/.test(name)) { const t = twinIdx.get(name.split('.')[0]); return t && t.id !== o.id ? t : null; }
  const t = serialIdx.get(name);
  return t && t.id !== o.id && sameNameTwin(o, t, nameN.get(name) || 0) ? t : null;
}
/* How a twin was found, for the notes: 'dns' (named by a DNS name) or 'name' (the same name). */
export const twinHow = o => /^[^.\s]+\.[^.\s]+/.test(String((o && o.name) || '')) ? 'dns' : 'name';
export const twinWhy = o => {
  if (twinHow(o) === 'dns') return 'it has a DNS name and no serial number, as a docking station or USB network adapter leaves in Lansweeper';
  const t = twinOf(o, { marked: true });
  if (!t || TWIN_COMPUTERS.includes(t.type)) return 'it has the same name and no serial number, as Lansweeper leaves when it finds a notebook again through a dock or USB network adapter';
  const same = [o.ip && o.ip === t.ip ? 'IP address' : '', o.mac && String(o.mac).toLowerCase() === String(t.mac || '').toLowerCase() ? 'MAC address' : ''].filter(Boolean);
  return `it has the same name${same.length ? ` and ${same.join(' and ')}` : ''} and no serial number: most likely the same device, recorded twice`;
};
/* The other way round: the probable second records of a device (pc-nb35.corp.example for PC-NB35), in the inventory or
   still waiting in Pending devices. Indexed once per task, like twinOf. */
let twinsIdx = null;
export function twinsOf(o){
  if (!o) return [];
  if (!twinsIdx){
    twinsIdx = new Map();
    for (const x of [...objs, ...REVIEW.filter(r => !r.review.ignored)]){ const t = twinOf(x); if (t) twinsIdx.set(t.id, [...(twinsIdx.get(t.id) || []), x]); }
    queueMicrotask(() => { twinsIdx = null; });
  }
  return twinsIdx.get(o.id) || [];
}
/* Whether field k of o is fixed to one source: the source picked for it, or 'hand' for a value kept as typed here. */
export const fieldFixed = (o, k) => (o.pick && o.pick[k]) || '';
const LOCK = '<svg class="fsrc-lock" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="5.5" width="8" height="5.5" rx="1.2"/><path d="M4 5.5V4a2 2 0 0 1 4 0v1.5"/></svg>';
/* The source as a small monochrome mark beside the field, the one place that says where the value comes from and whether
   it follows its sources: a lock when it is fixed to one, a dot when the sources differ. Click it to compare and pick.
   An empty field has an empty slot of the same width, unless it is fixed (emptied by hand): then the lock shows. */
export function sourceMark(o, k){
  const src = sourceOf(o, k), fixed = FIELD_LABEL[k] ? fieldFixed(o, k) : '';
  if (!src && !fixed) return '<span class="fsrc-slot" aria-hidden="true"></span>';
  const shown = src || 'hand', others = sourcesDisagree(o, k);
  const t = src ? sourceText(o, k, src) : 'Emptied here: no source fills it in';
  const tip = t + (fixed === 'hand' ? ' · Kept as typed: the syncs leave it as it is' : fixed ? ` · Fixed: only ${{ ls: 'Lansweeper', graph: 'Entra & Intune', ad: 'Active Directory' }[fixed] || fixed} writes it` : '') + (others ? ' · The sources differ: click to compare and pick one' : ' · Click to see each source');
  return `<span class="fsrc${others ? ' fsrc-multi' : ''}${fixed ? ' fsrc-picked' : ''}${src ? '' : ' fsrc-empty'}" data-src="${shown}" data-fk="${esc(k)}" data-oid="${esc(o.id)}" role="button" tabindex="0" aria-label="${esc(tip)}" title="${esc(tip)}"><svg viewBox="0 0 24 24" aria-hidden="true">${SRC_ICON[shown]}</svg>${fixed ? LOCK : ''}</span>`;
}
/* Whether the sources give field k of o different values (or a value other than the one in use): worth a look. */
/* Once the field is fixed to a source (or kept as typed), the person has decided: no dot. A value kept from by hand does not count. */
export function sourcesDisagree(o, k){
  const f = o.vals && o.vals[k]; if (!f || fieldFixed(o, k)) return false;
  const list = Object.entries(f).filter(([src]) => src !== 'hand').map(([, [v]]) => String(v));
  if (!list.length) return false;
  if (o[k] != null && o[k] !== '') list.push(String(o[k]));
  /* An operating system is compared by its name without build numbers, and a name that only says less agrees: AD's
     "Windows 11 Pro (10.0.26200)" and Intune's "Windows 11 (10.0.26200.9711)" are one system; Pro and Enterprise are not. */
  if (k === 'os'){
    const n = list.map(osWords);
    return n.some(a => n.some(b => !(a === b || a.startsWith(b + ' ') || b.startsWith(a + ' '))));
  }
  return new Set(list).size > 1;
}
const osWords = v => v.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\b\d+(\.\d+)+\b/g, ' ').replace(/\s+/g, ' ').trim();
export { SRC_ICON };
/* The source picker (srcpick.js) draws what a click on a mark shows when the field has values from the sources. */
let srcPicker = null;
export const setSrcPicker = f => { srcPicker = f; };
/* Whether Lansweeper writes field k of o: for a field the sources set, as its order says (Settings → Data sources);
   else the source picked for it, else the policy (Settings → Lansweeper); the lists
   (software, links) are Lansweeper's unless the policy turns them off. As the server's lsOwns (fill.js). */
export const feedOwns = (o, k, linked = feedLinked(o)) => !!(LS_ON() && st.feedOn && linked && (ORDER_FIELDS.includes(k) ? maySet(st, o, k, 'ls') : o.pick && o.pick[k] ? o.pick[k] === 'ls'
  : ['software', 'links'].includes(k) ? (st.policy || {})[k] !== false : !!(st.policy || {})[k]));
/* A field (or list) set by hand: no sync writes it from then on. */
export const pickHand = (o, k) => { o.pick = {...(o.pick || {}), [k]: 'hand'}; };
/* Field k of o given value v by hand (on the device page, or set back from its history): on a device a sync fills in,
   the value is kept from the syncs; the source mark says set by hand, or, emptied, nothing fills it again. True when it
   was kept from a sync. */
export function setByHand(o, k, v){
  const changed = String(o[k] ?? '') !== String(v ?? ''), kept = changed && !!FIELD_LABEL[k] && (feedLinked(o) || !!(o.graph && o.graph.added));
  if (kept) pickHand(o, k);
  if (changed && (FIELD_LABEL[k] || ['name', 'purpose', 'serial', 'price', 'supplier', 'invoice'].includes(k))){
    if (String(v ?? '') === ''){
      if (o.src && o.src[k]){ delete o.src[k]; if (!Object.keys(o.src).length) delete o.src; pickHand(o, k); }
      /* A serial number emptied on a device a sync knows: no sync fills it in again. */
      else if (k === 'serial' && (o.feed || o.graph)) pickHand(o, k);
    } else o.src = {...(o.src || {}), [k]: 'hand'};
    keepByHand(o, k);
  }
  return kept;
}

/* ---------- helpers ---------- */
/* What a custom type icon's viewBox and a type's colour may be. Checked by the server too (server/state.js). */
export const VIEWBOX_RE = /^-?[\d.]+([\s,]+-?[\d.]+){3}$/;
export const COLOR_RE = /^#[0-9a-f]{3,8}$/i;
/* The elements a selector finds, and the one an event is on. Typed for the type check (tsconfig.json) by what the
   callers use: $ loosely (any), as the callers know what element they look for and set markup from html`` (an Html,
   not a string); $$ and evEl as El, an input whose closest() and querySelector() give an El too, so value, checked,
   dataset and onclick can be used and a misspelt property is still found. */
/** @typedef {{ closest(s: string): El, querySelector(s: string): El, querySelectorAll(s: string): NodeListOf<El> } & HTMLInputElement} El */
/** @param {string} s @returns {any} */
export const $ = s => document.querySelector(s);
/** @param {string} s @returns {NodeListOf<El>} */
export const $$ = s => document.querySelectorAll(s);
/** @param {Event} e @returns {El} */
export const evEl = e => /** @type {El} */ (e.target);
/* Nothing to show for a search or filters, said the same on every list, with Clear filters (02-views.js clears the
   search, the filters on the left and the list's own ones: subnet, assignment, which printers, kind of contact). */
export const noMatchHtml = () => `${st.q && st.q.trim() ? `Nothing matches “${esc(st.q.trim())}”.` : 'Nothing matches these filters.'} <button type="button" class="link" data-clearall>Clear filters</button>`;
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/* A type's colour goes into a style attribute: only a hex colour is used. */
/* The built-in types by kind, as their colours group them (the help on colours and the map's key show it). */
/** @type {[string, string, string[]][]} */
export const TYPE_KINDS = [['Computers', 'blue', ['pc', 'notebook']], ['Servers', 'violet', ['server', 'vm', 'storage', 'bmc']], ['Network', 'teal', ['switch', 'router', 'firewall', 'accesspoint', 'patch']],
  ['Phones', 'green', ['sip', 'pbx', 'android', 'ios', 'mobile']], ['The rest', 'neutral', ['monitor', 'printer', 'camera', 'plc', 'timeclock', 'modem', 'rack', 'other']]];
export const tcol = t => COLOR_RE.test(TYPES[t]?.color || '') ? TYPES[t].color : '#888';
/* A type's icon; hovering it names the type (Notebook, PC, Server …). */
export const tico = (t, cls='tico') => `<span class="${cls}" role="img" aria-label="${esc(TYPES[t]?.label || t)}" title="${esc(TYPES[t]?.label || t)}" style="--tc:${tcol(t)}">${svg(t)}</span>`;
export { pad2 };
/* A switch without a port prefix (some come from Lansweeper) shows its ports as plain numbers, not NaN. */
export const pfxOf = o => o.pfx ?? '';
export const portLabel = (target, p) => {
  if (p == null) return '';
  if (typeof p === 'number' && hasPorts(target)) return pfxOf(target) + p;
  return String(p);
};
/* The relations of every object, built once for a view that draws many objects; relsOf and used take it instead of
   going through all relations for each object. Built fresh for each draw, so it always matches rels. */
export function relIndex(){
  const m = new Map(), add = (id, r) => { const l = m.get(id); if (l) l.push(r); else m.set(id, [r]); };
  for (const r of rels){ add(r.from, r); if (r.to !== r.from) add(r.to, r); }
  return m;
}
export const relsOf = (o, idx) => (idx ? idx.get(o.id) || [] : rels.filter(r => r.from === o.id || r.to === o.id)).map(r => {
  const out = r.from === o.id;
  const other = byId(out ? r.to : r.from);
  return {r, out, other, label: out ? KINDS[r.kind].fwd : KINDS[r.kind].rev, port: r.lag != null ? (out ? 'LAG ' + r.lag : 'LAG ' + r.fromLag) : r.kind === 'patched' ? `${r.fromPort} → ${portLabel(byId(r.to), r.port)}` : portLabel(byId(r.to), r.port)};
});
export const now = () => stamp(new Date());
/* A short message at the bottom. The box is a live region that always stays in the page (it fades out, it is never
   hidden), so a screen reader hears each new text. The same message again is changed by an invisible character, so
   it is read again too. */
/* A menu: a button that opens a popover under it. The browser closes it on a click beside it or Escape and tells a
   screen reader whether it is open. id names the wrapper; the popover gets an id of its own. */
let menuSeq = 0;
export const menuHtml = (label, body, { id = '', cls = '', boxCls = '', btn = '' } = {}) => {
  const pop = 'mnu' + ++menuSeq;
  return `<div class="menu${cls ? ' ' + cls : ''}"${id ? ` id="${id}"` : ''}><button type="button" class="menu-btn" popovertarget="${pop}" ${btn}>${label}</button><div class="menubox${boxCls ? ' ' + boxCls : ''}" id="${pop}" popover>${body}</div></div>`;
};
/* Over a modal dialog the page is inert and drawn below it, so the toast moves into the open dialog while there is one
   (leaving: the dialog is about to go). */
export function keepToastOnTop(leaving = false){
  const t = $('#toast'), host = (!leaving && $('#mdl:modal')) || document.body;
  if (!t) return;
  if (t.parentNode !== host) host.append(t);
  /* Over a dialog: under the dialog's box where there is room, else above it, else at the top; never on its buttons, and
     not on the top bar when it can be helped. On the page: where the styles put it. */
  t.style.top = t.style.bottom = '';
  const box = host !== document.body ? host.querySelector('.box') : null;
  if (box){
    const r = box.getBoundingClientRect(), room = 56;
    if (innerHeight - r.bottom >= room){ t.style.top = 'auto'; t.style.bottom = Math.max(8, (innerHeight - r.bottom - 40) / 2) + 'px'; }
    else if (r.top >= room){ t.style.bottom = 'auto'; t.style.top = Math.max(8, (r.top - 40) / 2) + 'px'; }
  }
}
/* The timer that hides the message at the bottom: a new message starts it again. */
let toastTimer;
/* A short message at the bottom. One that says a change was not saved is red and stays longer (a click hides it). */
/* A message belongs to the view shown once the step that said it is done (it may open another view, as New device
   does): changing view after that closes a plain message (07-render.js). */
const toastView = t => { t.dataset.fresh = '1'; setTimeout(() => { t.dataset.tab = String(st.tab); delete t.dataset.fresh; }, 0); };
export function toast(msg, kind = /^Not saved/.test(msg) ? 'err' : ''){
  const t = $('#toast'); keepToastOnTop(); toastView(t);
  t.textContent = t.textContent === msg ? msg + '\u200b' : msg;
  t.classList.toggle('err', kind === 'err');
  t.onclick = () => t.classList.add('off');
  t.classList.remove('off'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('off'), kind === 'err' ? 8000 : 2800);
}
/* A message with Undo: for a change made to many devices at once, or one hard to set back by hand (retire, a bulk move,
   a room renamed). Undo is offered for 10 seconds; the page that made the change says what undoing does. */
/* A reload from the server replaces every record (applyState counts them in epoch): an Undo offered before it would write
   into records that are no longer the page's, so it is refused instead. */
export const UNDO = { epoch: 0 };
/* anyEpoch: an Undo that finds its records again by id, so a reload in between does not stop it. */
/* A link put back by an Undo whose port another device has taken in the meantime: the port's other link, else null. */
export function portTakenBy(r){
  return r.port == null ? null : rels.find(x => x !== r && x.to === r.to && x.port != null && String(x.port) === String(r.port)) || null;
}
export function toastUndo(msg, undo, { anyEpoch = false } = {}){
  const t = $('#toast'), epoch = UNDO.epoch; keepToastOnTop();
  t.innerHTML = html`<span>${msg}</span><button type="button" class="t-undo">Undo</button>`;
  t.classList.remove('err', 'off');
  t.onclick = e => {
    t.classList.add('off'); clearTimeout(toastTimer);
    if (!e.target.closest('.t-undo')) return;
    if (!anyEpoch && UNDO.epoch !== epoch){ toast('The inventory was reloaded since, so this can no longer be undone. Change it back by hand.'); return; }
    undo(); toast('Undone');
    /* Whatever the undo touched, the page shows it: the view (and Settings, when open) is drawn again. */
    document.dispatchEvent(new CustomEvent('ni:undone'));
  };
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('off'), 10000);
}
/* The devices as they are now, to put back on Undo: every field, so what the change touched is set back and nothing else. */
export const snapshot = list => list.filter(Boolean).map(o => [o, JSON.parse(JSON.stringify(o))]);
export function restoreSnapshot(snap, why = 'Undone'){
  for (const [o, was] of snap){
    /* The user is read from uid (and hotdesk); writing its name back would look the person up again, or make one. */
    const rest = { ...was }; delete rest.user;
    /* Nor its software: read after the inventory (server-load.js), a snapshot taken before has none, which is not none. */
    for (const k of Object.keys(o)) if (k !== 'user' && k !== 'software' && !(k in rest)) delete o[k];
    Object.assign(o, rest);
    hist(o, now(), why);
  }
}
/* A port held only by retired devices is free for a new connection: their connection to it is removed, with a note in their history. */
export const releaseRetiredPort = (to, port) => {
  const holders = rels.filter(r => r.to === to.id && String(r.port) === String(port));
  if (!holders.length || holders.some(r => byId(r.from) && byId(r.from).status !== 'retired')) return false;
  for (const r of holders) {
    const d = byId(r.from); rels.splice(rels.indexOf(r), 1);
    hist(d, now(), `Connection to ${to.name} port ${port} removed: the port was taken over`);
  }
  return true;
};
/* A patch panel port is written P01, P02 ... whatever the person typed. */
export const patchPort = v => { const t = String(v ?? '').trim(); const m = /^p?(\d+)$/i.exec(t); return m ? 'P' + m[1].padStart(2, '0') : t.toUpperCase(); };
/* The LAG a numbered port of a device belongs to, or undefined: such a port is linked through its LAG, never alone. */
export const lagOfPort = (o, port) => typeof port === 'number' ? (o.portGroups || []).find(g => g.lag && port >= g.from && port <= g.to) : undefined;
/* The link that uses a LAG of this device, on either end, or undefined. */
export const lagLinkOf = (o, g, list = rels) => list.find(r => (r.to === o.id && r.lag === g.name) || (r.from === o.id && r.fromLag === g.name));
/* Ports in use: those with a device on them, and every member of a LAG that is linked. */
export const used = (o, idx) => {
  const list = idx ? idx.get(o.id) || [] : rels;
  const lags = (o.portGroups || []).filter(g => g.lag && lagLinkOf(o, g, list)).reduce((n, g) => n + g.to - g.from + 1, 0);
  return list.filter(r => r.to === o.id && r.port != null).length + lags;
};
export const isUplink = k => k === 'uplink';
/* A monitor or other peripheral on a PC: not a path to the network, so it is listed and drawn apart. */
export const isAttached = k => k === 'attached';

/* The devices the sidebar's filters and the search leave. A Microsoft Graph filter left from before Graph was removed
   passes every device, except the join filters: AD joined only comes from the LDAP sync, so they still apply. */
/* Whether an object has the search text in one of the fields a search looks at. */
/* Outlet names a search finds: a panel's own, and the one a device is plugged into. Built once per search pass (the
   index is dropped after the current task), so a list of thousands does not go through the relations for each device. */
let OUTLET_Q = null;
const outletWords = o => {
  if (!OUTLET_Q){
    OUTLET_Q = new Map();
    const panels = new Map(objs.filter(x => x.type === 'patch' && x.outlets).map(x => [x.id, x]));
    if (panels.size) for (const r of rels){ const p = r.kind === 'connected' && panels.get(r.to), x = p && p.outlets[r.port]; if (x) OUTLET_Q.set(r.from, [...(OUTLET_Q.get(r.from) || []), x.name]); }
    queueMicrotask(() => { OUTLET_Q = null; });
  }
  return o.type === 'patch' ? Object.values(o.outlets || {}).map(x => x && x.name) : OUTLET_Q.get(o.id) || [];
};
/* Text as a search compares it: lower case, without accents, and ä/ö/ü written ae/oe/ue the same, so "zurich",
   "zuerich" and "Zürich" are one, as are "Buero" and "Büro". */
/* ae/oe/ue only in words of letters: DESKTOP-4AE2F1 and DESKTOP-4A2F1 stay two. */
export const fold = (/** @type {any} */ v) => String(v ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[\p{L}\p{N}]+/gu, w => /^\p{L}+$/u.test(w) ? w.replace(/([aou])e/g, '$1') : w);
/* The fields a search with accents left out (or written out) still finds: place, user, name, model. */
const foldedMatch = (o, q) => { const f = fold(q); return f.split(/\s+/).filter(Boolean).every(w => [o.loc, o.user, o.name, o.model, o.code, o.purpose, ...dirTexts(o)].some(v => v && fold(v).includes(w))); };
/* What the directory says of a device's place, as the list shows it ("AD: Verkauf"): its location text (or its print
   queue's, or its user's office), and its computer account's location in AD. */
const dirTexts = o => [dirLocText(o).text, o.ad && o.ad.location];
/* "ad:" before the words searches only what AD says: the location text and the description (all words, accents left out). */
const adOnly = (o, rest) => { const ws = fold(rest).split(/\s+/).filter(Boolean); const vals = [...dirTexts(o), o.purpose].filter(Boolean).map(fold);
  return !ws.length ? vals.length > 0 : ws.every(w => vals.some(v => v.includes(w))); };
/* A person's name in any order: "graf finn" is Finn Graf (every word typed in the user's name). */
const userInAnyOrder = (o, q) => /\s/.test(q) && !!o.user && q.split(/\s+/).filter(Boolean).every(w => String(o.user).toLowerCase().includes(w));
export const matchesQ = (o, q) => !q || (/^ad:/.test(q) ? adOnly(o, q.slice(3)) : userInAnyOrder(o, q) || foldedMatch(o, q) || outletWords(o).some(v => v && String(v).toLowerCase().includes(q)) || [o.code,o.name,o.notes,o.ip,o.ip6,o.mac,o.serial,o.user,o.model,o.ext,...(o.nics || []).flatMap(n => [n.ip, n.mac]),...(o.accessories || []).flatMap(a => [a.name, a.serial, a.mac, a.seenAs]),...(o.adGroups || []),(contactOf(o.respIn) || {}).name,(contactOf(o.respEx) || {}).name,...(o.urls || []).flatMap(l => [l.label, l.url]),...(o.graph ? [o.graph.aadId, o.graph.entraId, o.graph.intuneId] : []),o.purpose,...dirTexts(o)].some(v => v && String(v).toLowerCase().includes(q)));
/* The filters picked on the left (type, place, status and the others), in words, for a message: "PC", "PC in Bern". */
export const leftFilters = () => !!(st.newWeek || st.supFilter || st.type || (st.type === 'server' && st.srvKind) || st.loc || st.status || st.warranty || st.seen || st.gone || st.where || st.scanOld || st.ipOnly || st.twins || st.intune || st.osFam || st.live || st.resp || st.person || st.adGroup || st.quality || st.ids || st.handField);
/* Why a device waits (15-review.js waitReason), set there: Pending devices is filtered by it. */
let whyOf = null;
export const setWhyOf = f => { whyOf = f; };
/* Whether a device's Windows or SQL Server support is in a state (support-view.js), set there: the Support filter. */
let supportIs = null;
export const setSupportIs = f => { supportIs = f; };
/* What Cards, Table and the sidebar show: the inventory, or (st.scope) the devices a sync found that wait in Pending devices,
   one source of them (st.rvSrc), or the ones ignored there. */
export const scopePool = () => st.scope === 'ignored' ? REVIEW.filter(o => o.review && o.review.ignored)
  : st.scope === 'review' ? REVIEW.filter(o => o.review && !o.review.ignored && (!st.rvSrc || o.review.src === st.rvSrc) && (!st.rvKnown || o.inAd || !!o.graph) && (!st.rvOld || reviewStale(o)) && (!st.rvWhy || !whyOf || whyOf(o).kind === st.rvWhy)) : objs;
/* The objects a search finds when the filters on the left are left out: shown when those filters hide every hit, so a
   search for something that is there never ends in "nothing matches". */
export const searchAll = () => { const q = st.q.trim().toLowerCase(); return q && leftFilters() ? scopePool().filter(o => notHiddenRetired(o) && matchesQ(o, q)) : []; };
/* The label of a toolbar's one menu (export, print, save view, import, report): three dots, named for screen readers. */
export const MORE_DOTS = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/></svg>';
/* A pick in a toolbar's ⋯ menu closes it, so the dialog or page it opens is not under a menu still open. The focus goes
   to ⋯ first (before the pick's own handler runs): a dialog opened from the pick gives the focus back there. */
export function closeMoreOnPick(){
  document.querySelectorAll('#toolbar .tb-more .menubox').forEach(box => box.addEventListener('click', e => {
    if (!(e.target instanceof Element && e.target.closest('button'))) return;
    const btn = /** @type {HTMLElement|null} */ (box.closest('.menu')?.querySelector('.menu-btn') || null);
    if (btn) btn.focus();
    try { /** @type {HTMLElement} */ (box).hidePopover(); } catch { /* not open */ }
  }, true));
}
/* A list's count is said while something narrows it (a filter, a search) and in Pending devices; the whole inventory
   unfiltered says nothing (the status bar has the number). */
export const listCountShown = (n, total) => (n !== total || !!st.scope) ? listCount(n, total) : '';
/* The count over a device list, said the same in Cards and Table: "7 of 48 devices" (or waiting, ignored in Pending devices). */
export const listCount = (n, total) => `${n} of ${total} ${st.scope === 'review' ? 'pending' : st.scope ? 'ignored' : st.status === 'retired' && !st.scope ? (total === 1 ? 'retired device' : 'retired devices') : total === 1 ? 'device' : 'devices'}`;
/* Pending devices lists the devices a source saw last first: those are the ones to act on; never seen and Old ones last. */
const seenDays = o => { const s = lastSeenOf(o); return s ? s.days : Infinity; };
const byRecentlySeen = list => list.map(o => [seenDays(o), o]).sort((a, b) => a[0] - b[0] || String(a[1].name || '').localeCompare(String(b[1].name || ''))).map(x => x[1]);
export function filtered(){
  const q = st.q.trim().toLowerCase();
  const list = filteredAsIs(q);
  return st.scope === 'review' || st.scope === 'ignored' ? byRecentlySeen(list) : list;
}
/* Whether retired devices are left out now: unless shown, picked under Status (Retired), in Pending devices, or in a list
   of devices named one by one (the computers using a printer, ...). */
export const retiredHidden = () => !st.showRetired && st.status !== 'retired' && !st.scope && !st.ids && !retiredForNow();
/* Shown for one search (or one set of column filters) only, from its hint: while that search is the one in the box, in
   that view. */
const retiredForNow = () => !!st.retiredFor && st.retiredFor.tab === st.tab && st.retiredFor.q === st.q.trim() && st.retiredFor.cols === (st.retiredCols || '');
/* The total a device list counts against: the devices not retired (or, shown, all of them); Status → Retired, the retired. */
export const listTotal = () => st.status === 'retired' ? scopePool().filter(o => o.status === 'retired').length : scopePool().filter(notHiddenRetired).length;
/* A device the lists show as far as being retired goes. */
export const notHiddenRetired = o => o.status !== 'retired' || !retiredHidden();
/* The retired devices the filters and the search would show if retired devices were shown: for the switch's count and
   the hint under a search. [] while they are shown. */
export const retiredLeftOut = () => retiredHidden() ? filteredAsIs(st.q.trim().toLowerCase(), true).filter(o => o.status === 'retired') : [];
/* The filters on the left, one test per section (a section's own filter left out, its counts say what each choice
   would give with all the others: see facetPool). Each passes every device while its filter is off. */
const FILTER_TESTS = {
  type: o => ofTypeSel(o, st.type) && (!st.srvKind || st.type !== 'server' || kindOf(o) === st.srvKind),
  loc: o => !st.loc || (st.loc.includes(' / ') ? o.loc === st.loc : String(o.loc || '').split(' / ')[0] === st.loc),
  /* The devices whose AD location (or print queue's, or user's office) says this text: a click on it in the list. */
  dirLoc: o => !st.dirLoc || String((dirLocOf(o) || {}).text || '').toLowerCase() === String(st.dirLoc).toLowerCase(),
  status: o => (!st.status || o.status === st.status) && (!st.live || o.status !== 'retired'),
  newWeek: o => !st.newWeek || addedRecently(o),
  warranty: o => !st.warranty || warrantyState(o) === st.warranty,
  supFilter: o => !st.supFilter || !supportIs || supportIs(o, st.supFilter),
  seen: o => !st.seen || !SEEN_FILTERS[st.seen] || SEEN_FILTERS[st.seen][1](o),
  gone: o => !st.gone || !GONE_FILTERS[st.gone] || GONE_FILTERS[st.gone][1](o),
  where: o => !st.where || !!whereSignOf(o),
  scanOld: o => !st.scanOld || scanOld(o),
  ipOnly: o => !st.ipOnly || ipOnlyDevice(o),
  twins: o => !st.twins || !!twinOf(o),
  intune: o => !st.intune || !GRAPH_FILTERS[st.intune] || (!SYNC.graph && GRAPH_FILTERS[st.intune][1] !== 'join') || GRAPH_FILTERS[st.intune][2](o),
  osFam: o => !st.osFam || osFamily(o) === st.osFam,
  resp: o => !st.resp || o.respIn === st.resp || o.respEx === st.resp,
  person: o => !st.person || !personOf(st.person) || o.uid === st.person,
  ids: o => !st.ids || st.ids.ids.includes(o.id),
  handField: o => !st.handField || (o.pick && o.pick[st.handField] === 'hand') || (o.src && o.src[st.handField] === 'hand'),
  adGroup: o => !st.adGroup || (o.adGroups || []).some(g => g.toLowerCase() === st.adGroup.toLowerCase()),
  quality: o => !st.quality || !QUALITY[st.quality] || QUALITY[st.quality][2](o),
};
const FILTER_KEYS = Object.keys(FILTER_TESTS);
/* Whether o passes the filters on the left, but the one of section except (a key of FILTER_TESTS). */
const passesLeft = (o, except = '') => FILTER_KEYS.every(k => k === except || FILTER_TESTS[k](o));
/* The table's column filters, given by the Table (views-table.js) while it is the view: a list in, the rows they keep out. */
let colsFilter = /** @type {null | ((list: any[]) => any[])} */ (null);
export const setColsFilter = f => { colsFilter = f; };
/* The column filters in force, for the chips over the list: [column index, column name, text], given by the Table. */
let colChipsNow = /** @type {[string, string, string][]} */ ([]);
export const setColChips = l => { colChipsNow = l; };
export const colChips = () => st.tab === 'table' ? colChipsNow : [];
/* What the sidebar counts for a section: the devices the list would show with every other filter as it is (the search,
   the table's column filters, retired devices left out or not), its own filter left out. withRetired: retired devices
   counted too (for Status, whose Retired choice shows them). Returns a function of the section, each computed once. */
export function facetPool(every){
  const q = st.q.trim().toLowerCase();
  let base = every.filter(o => matchesQ(o, q));
  if (colsFilter && st.tab === 'table') base = colsFilter(base);
  const memo = new Map();
  return (except, withRetired = false) => {
    const key = except + (withRetired ? '+r' : '');
    if (!memo.has(key)) memo.set(key, base.filter(o => (withRetired || notHiddenRetired(o)) && passesLeft(o, except)));
    return memo.get(key);
  };
}
function filteredAsIs(q, withRetired = false){
  const live = withRetired ? () => true : notHiddenRetired;
  /* A search looks within the type, place and status picked on the left; with All objects it looks through every object. */
  return scopePool().filter(o => live(o) && passesLeft(o) && matchesQ(o, q));
}

/* The way up from a device to the core: follow outgoing relations; through a patch panel, the cord of the port it came
   in on, else the panel's trunk (cabling.js). */
export const pathUp = o => netChain(o, rels, byId);
/* Whether a device reaches this switch port along its path up (directly, behind a phone, through a panel's cord). */
export const reachesPort = (o, swId, port) => pathUp(o).some(s => s.o.id === swId && s.via && String(s.via.port) === String(port));

/* Days since a stamp ("dd.mm.yyyy hh:mm"); 0 when it is not one. */
export function daysSince(s){ const t = stampTime(s); return t ? (Date.now() - t) / 864e5 : 0; }

/* A click (or Enter) on a source mark shows what its tooltip says, so it can be read on a touch screen and without
   waiting for the hover. Another click, a click elsewhere or Escape closes it. */
let srcPopAt = 0, srcPopMark = null;
/* Closing puts the focus back on the mark it came from (found again after a redraw by its device and field). */
function closeSrcPop(refocus = false){
  const p = document.getElementById('fsrcPop'); if (p) p.remove();
  if (refocus && srcPopMark){
    const { oid, fk } = srcPopMark;
    const m = $(`.fsrc[data-oid="${CSS.escape(oid)}"][data-fk="${CSS.escape(fk)}"]`);
    if (m) m.focus();
  }
}
/* Opens the popover of a source mark: the value picker when srcPicker offers one, else the mark's tooltip text. A click
   on the mark whose popover is open only closes it. */
function openSrcPop(mark){
  const was = document.getElementById('fsrcPop');
  closeSrcPop();
  if (was && was.dataset.for === mark.dataset.popId) return;
  mark.dataset.popId ||= 'f' + Math.random().toString(36).slice(2);
  const p = document.createElement('div');
  p.id = 'fsrcPop'; p.className = 'fsrc-pop'; p.setAttribute('role', 'status'); p.dataset.for = mark.dataset.popId;
  srcPopMark = { oid: mark.dataset.oid || '', fk: mark.dataset.fk || '' };
  const picker = srcPicker && srcPicker(mark, () => closeSrcPop(true));
  if (picker){ p.classList.add('pick'); p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Where this value comes from'); p.append(picker); }
  else p.textContent = mark.getAttribute('aria-label') || mark.title;
  document.body.append(p); srcPopAt = Date.now();
  /* Under the mark, or above it when there is no room below; never past the window (a long list scrolls). */
  const r = mark.getBoundingClientRect(), room = window.innerHeight - 8;
  p.style.maxHeight = `${Math.max(160, room - 8)}px`;
  const h = p.offsetHeight, below = r.bottom + 6, above = r.top - 6 - h;
  const top = below + h <= room ? below : above >= 8 ? above : Math.max(8, room - h);
  p.style.top = `${top + window.scrollY}px`;
  p.style.left = `${Math.max(8, Math.min(window.innerWidth - p.offsetWidth - 8, r.left + r.width / 2 - p.offsetWidth / 2)) + window.scrollX}px`;
  /* The picker takes the focus on the value in use, so it works from the keyboard: arrows move, Enter picks. */
  if (picker){ const cur = /** @type {HTMLElement} */ (p.querySelector('[role=radio][aria-checked=true]') || p.querySelector('[role=radio]')); if (cur) cur.focus(); }
}
if (typeof document !== 'undefined'){
  document.addEventListener('click', e => { if (evEl(e).closest && evEl(e).closest('#fsrcPop')) return; const m = evEl(e).closest && evEl(e).closest('.fsrc'); if (m) openSrcPop(m); else closeSrcPop(); });
  document.addEventListener('keydown', e => {
    const pop = document.getElementById('fsrcPop');
    if (e.key === 'Escape' && pop){ e.preventDefault(); closeSrcPop(pop.classList.contains('pick') || document.activeElement === document.body || !!(evEl(e).closest && evEl(e).closest('#fsrcPop'))); return; }
    if (pop && evEl(e).closest && evEl(e).closest('#fsrcPop')){
      const items = [.../** @type {NodeListOf<HTMLElement>} */ (pop.querySelectorAll('[role=radio], .sp-foot button'))];
      const i = items.indexOf(/** @type {HTMLElement} */ (document.activeElement));
      if (['ArrowDown', 'ArrowUp'].includes(e.key) && items.length){ e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); return; }
      /* Tab stays in the picker; leaving it is Escape. */
      if (e.key === 'Tab' && items.length){ e.preventDefault(); items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus(); return; }
    }
    else if ((e.key === 'Enter' || e.key === ' ') && evEl(e).classList && evEl(e).classList.contains('fsrc')){ e.preventDefault(); openSrcPop(evEl(e)); }
  });
  /* On a phone, More in the top bar opens the account, sign-out and display buttons (a popover: a click elsewhere or
     Escape closes it); any choice closes it too. The search hint for Ctrl+K is left out where there is no keyboard. */
  const more = document.getElementById('barMore');
  if (more) more.addEventListener('click', e => { if (evEl(e).closest('button, a') && more.matches(':popover-open')) more.hidePopover(); });
  if (window.matchMedia && matchMedia('(hover:none)').matches){ const q = /** @type {HTMLInputElement} */ (document.getElementById('search')); if (q) q.placeholder = 'Search…'; }
  /* A file button (a label around a hidden file field) opens the file dialog from the keyboard too. */
  document.addEventListener('keydown', e => {
    const l = (e.key === 'Enter' || e.key === ' ') && evEl(e).matches && evEl(e).matches('label.btnlike[role=button]') ? evEl(e) : null;
    if (!l || l.classList.contains('disabled')) return;
    e.preventDefault(); const f = l.querySelector('input[type=file]'); if (f && !f.disabled) f.click();
  });
  /* Scrolling closes it, except the scroll that brought the mark into view just before (it arrives after the click). */
  document.addEventListener('scroll', e => { if (Date.now() - srcPopAt > 400 && !(evEl(e).closest && evEl(e).closest('#fsrcPop'))) closeSrcPop(); }, true);
}
/* Tab brings a control fully into view, ring and all: the browser stops at a control half in a box that scrolls sideways
   (the tab bars on a phone, a wide table). Only for the keyboard; nothing moves when it shows already. Once more after
   the next frame: rows of a long table are drawn as they come into view (content-visibility) and can be taller than
   their estimate, which pushes the control out again. */
let pointerAt = 0;
if (typeof document !== 'undefined') document.addEventListener('pointerdown', () => { pointerAt = Date.now(); }, true);
if (typeof document !== 'undefined') document.addEventListener('focusin', e => {
  const t = evEl(e);
  /* A click puts the focus where the pointer is: nothing to bring into view (and the box must not move under it). */
  if (!t || !t.matches || Date.now() - pointerAt < 500 || !t.matches(':focus-visible') || t.closest('#fsrcPop')) return;
  const show = () => { if (document.activeElement === t) t.scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
  show(); requestAnimationFrame(() => requestAnimationFrame(show));
});

/* A field set by hand anywhere but its own field (a bulk move, a rack, a plan, a refused save applied again) is noted as
   the page's, so a sync that filled it does not put its value back. */
export function markHand(o, k){
  if (o.src && o.src[k] && o.src[k] !== 'hand') o.src = {...o.src, [k]: 'hand'};
  keepByHand(o, k);
  /* Lansweeper writes a field it owns whatever its source note says: a linked device keeps the value as set here. */
  if (feedLinked(o)) pickHand(o, k);
}
/* A value set by hand over a source picked for the field: the field is the page's from then on, no sync writes it. */
export function keepByHand(o, k){ if (o.pick && o.pick[k] && o.pick[k] !== 'hand') o.pick = {...o.pick, [k]: 'hand'}; }

/* The one way to edit a row or a card: a pencil button at its end, the same in every list (contacts, contracts, licences).
   attr says what it opens (data-…="id"); a viewer gets Show (an eye, not a pencil) instead of Edit. */
/* Delete at the end of a row or card, next to Edit: a monochrome bin; what it does is asked first (confirmModal). */
export const deleteButton = (attr, name) => `<button type="button" class="icon ghost delbtn" ${attr} aria-label="Delete ${esc(name)}" title="Delete"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg></button>`;
export const editButton = (attr, name, edit = true) => `<button type="button" class="icon ghost editbtn" ${attr} aria-label="${edit ? 'Edit' : 'Show'} ${esc(name)}" title="${edit ? 'Edit' : 'Show'}"><svg class="i" viewBox="0 0 24 24" aria-hidden="true">${edit ? '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>' : '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'}</svg></button>`;

/* On a phone a wide table (class "stack") shows each row as a card: every cell gets the name of its column, set here
   once the table is on the page, from its header. */
const labelStack = t => {
  const heads = [...t.querySelectorAll(':scope>thead>tr>th')].map(th => th.textContent.trim());
  t.querySelectorAll(':scope>tbody>tr').forEach(tr => [...tr.children].forEach((td, i) => { if (!td.hasAttribute('data-label')) td.setAttribute('data-label', heads[i] || ''); }));
};
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  let queued = false;
  new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; $$('table.stack').forEach(labelStack); }); })
    .observe(document.documentElement, { childList: true, subtree: true });
}
