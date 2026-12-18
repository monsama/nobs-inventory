/* Everything as one Excel workbook, for someone who stops using the inventory or wants it all in one file to read: a
   sheet each for the devices in use and the retired ones (every field, custom fields too), people, locations, contracts, licences, software,
   connections, contacts, VLANs, subnets, domains and the history. Plain values only: no passwords, keys or connection
   settings (they are not in the state the sheets are made of). The full backup (JSON) stays the complete copy a program
   reads; this is the one people read. */
import { typeLabelOf } from '../public/js/type-labels.js';
import { CONTRACT_KINDS, PERIODS } from '../public/js/costs.js';

const STATUS = { active: 'In use', stock: 'In stock', retired: 'Retired' };
const ROLE = { admin: 'Admin', viewer: 'Viewer', none: 'No access' };
const SOURCE = { ldap: 'Active Directory', entra: 'Entra', lansweeper: 'Lansweeper', manual: 'By hand' };
const KIND = { connected: 'plugged into', uplink: 'uplink to', attached: 'attached to', hosted: 'runs on', patched: 'patched to' };
const str = v => (v == null ? '' : typeof v === 'object' ? '' : String(v));
const day = v => (/^\d{4}-\d{2}-\d{2}/.test(str(v)) ? str(v).slice(0, 10) : str(v));
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : str(v) === '' ? '' : Number.isFinite(+v) ? +v : str(v));

/* The device fields beyond the first ones, with their names; a field a device has that is none of these is left out
   only when it is no plain value (lists and the sync's own records). */
const FIELDS = [['purpose', 'Description'], ['model', 'Model'], ['serial', 'Serial number'], ['purchased', 'Purchased', 'date'], ['warranty', 'Warranty ends', 'date'],
  ['price', 'Price', 'money'], ['supplier', 'Supplier'], ['invoice', 'Invoice no.'], ['ip', 'IP address'], ['ip6', 'IPv6 address'], ['mac', 'MAC address'], ['dhcp', 'IP assignment'],
  ['os', 'Operating system'], ['domain', 'Domain'], ['cpu', 'CPU'], ['ram', 'Memory'], ['disk', 'Disks'], ['fw', 'Firmware'], ['av', 'Antivirus'], ['patch', 'Last Windows update'],
  ['gateway', 'Gateway'], ['dns', 'DNS servers'], ['mask', 'Subnet mask'], ['subnet', 'Subnet'], ['ssid', 'Wi-Fi networks'], ['ext', 'Extension'], ['imei', 'IMEI'], ['phone', 'Phone number'],
  ['ports', 'Ports', 'number'], ['sfp', 'SFP ports', 'number'], ['pfx', 'Port naming'], ['units', 'Height (U)', 'number'], ['cap', 'Capacity'], ['proto', 'Protocol'], ['notes', 'Notes']];

/* s: the state (with its history). Returns [{ name, columns: [{ label, kind }], rows: [[…]] }]. */
export function exportSheets(s) {
  const byId = new Map((s.objs || []).map(o => [o.id, o])), people = new Map((s.users || []).map(u => [u.id, u]));
  const contacts = new Map((s.contacts || []).map(c => [c.id, c]));
  const name = id => (byId.get(id) || {}).name || '';
  const sheets = [];
  const add = (sheetName, cols, rows) => sheets.push({ name: sheetName, columns: cols.map(([label, kind]) => ({ label, kind: kind || '' })), rows });
  const objs = [...(s.objs || [])].filter(o => !o.review).sort((a, b) => str(a.name).localeCompare(str(b.name)));

  /* Devices: the first columns, every field, then each type's own fields (named "Field (Type)" when two types share a name). */
  const custom = [];
  for (const [t, list] of Object.entries(s.typeFields || {})) for (const f of list || []) custom.push({ t, key: f.key, label: f.label, kind: f.kind === 'number' ? 'number' : '' });
  const dupe = new Set(custom.map(f => f.label).filter((l, i, a) => a.indexOf(l) !== i));
  const contractsOf = new Map();
  for (const c of s.contracts || []) for (const id of c.devices || []) contractsOf.set(id, [...(contractsOf.get(id) || []), c.name]);
  const devCols = [['Code'], ['Name'], ['Type'], ['Status'], ['Location'], ['User'], ['Department'], ...FIELDS.map(([, l, k]) => [l, k]), ['Rack'], ['Responsible (internal)'], ['Contact (external)'], ['Contracts'],
    ...custom.map(f => [dupe.has(f.label) ? `${f.label} (${typeLabelOf({ type: f.t }, s.types)})` : f.label, f.kind])];
  const devRow = o => {
    const u = o.uid ? people.get(o.uid) : null, rack = o.rack ? byId.get(o.rack) : null;
    return [str(o.code), str(o.name), typeLabelOf(o, s.types), STATUS[o.status] || str(o.status), str(o.loc), str(o.user), str(u && u.dept),
      ...FIELDS.map(([k, , kind]) => kind === 'date' ? day(o[k]) : kind === 'money' || kind === 'number' ? num(o[k]) : str(o[k])),
      rack ? `${rack.name}${o.u ? ' · U' + o.u : ''}` : '', str((contacts.get(o.respIn) || {}).name), str((contacts.get(o.respEx) || {}).name), (contractsOf.get(o.id) || []).join(', '),
      ...custom.map(f => o.type === f.t ? (f.kind === 'number' ? num((o.custom || {})[f.key]) : str((o.custom || {})[f.key])) : '')];
  };
  add('Devices', devCols, objs.filter(o => o.status !== 'retired').map(devRow));
  /* The retired devices on a sheet of their own (kept for the record, out of the list in use): when and why, from their
     history (the newest line that retired it: the Retire dialog, a status set to Retired, retired with the gone ones),
     then the same columns. */
  const retiredNote = o => (((s.history || {})[o.id] || []).find(h => h && ((h.f === 'status' && h.to === 'retired') || /^Retired\b/.test(str(h.msg)) || /^Status (set to|changed from .* to) Retired\b/.test(str(h.msg)))) || null);
  add('Retired devices', [['Retired on'], ['Retirement'], ...devCols], objs.filter(o => o.status === 'retired').map(o => { const h = retiredNote(o); return [h ? str(h.t) : '', h ? str(h.msg).slice(0, 500) : '', ...devRow(o)]; }));

  /* People: who they are, their access and how many devices are theirs. No sign-in secrets: there are none here. */
  const devicesOf = new Map(); for (const o of objs) if (o.uid && o.status !== 'retired') devicesOf.set(o.uid, (devicesOf.get(o.uid) || 0) + 1);
  add('People', [['Name'], ['Login'], ['E-mail'], ['Department'], ['Role'], ['Active'], ['Source'], ['Devices', 'number']],
    [...(s.users || [])].sort((a, b) => str(a.name).localeCompare(str(b.name))).map(u => [str(u.name), str(u.login), str((u.profile || {}).mail), str(u.dept), ROLE[u.role] || str(u.role),
      u.active === false ? 'No' : 'Yes', SOURCE[u.source] || str(u.source), devicesOf.get(u.id) || 0]));

  /* Locations: each room with its site, whether it is the site's store room, and how many devices are in it. */
  const inLoc = new Map(); for (const o of objs) if (o.loc && o.status !== 'retired') inLoc.set(o.loc, (inLoc.get(o.loc) || 0) + 1);
  const stores = new Set(Object.values(s.stockRooms || {}));
  add('Locations', [['Site'], ['Room'], ['Store room'], ['Devices', 'number']],
    [...(s.locs || [])].sort().map(l => { const [site, ...room] = String(l).split(' / '); return [site, room.join(' / '), stores.has(l) ? 'Yes' : '', inLoc.get(l) || 0]; }));

  add('Contracts', [['Name'], ['Number'], ['Kind'], ['Supplier'], ['Cost', 'money'], ['Per'], ['Start', 'date'], ['End', 'date'], ['Notice (months)', 'number'], ['Renews by (months)', 'number'], ['Devices'], ['Note']],
    [...(s.contracts || [])].sort((a, b) => str(a.name).localeCompare(str(b.name))).map(c => [str(c.name), str(c.ref), CONTRACT_KINDS[c.kind] || str(c.kind), str(c.supplier), num(c.cost),
      (PERIODS[c.per || 'year'] || '').replace(/^per /, ''), day(c.start), day(c.end), num(c.notice), num(c.renew), (c.devices || []).map(name).filter(Boolean).join(', '), str(c.note)]));

  /* Licences: the devices not retired with a package whose name holds the licence's name, as the page counts them. */
  /* As the app counts a licence (licenceUse in costs.js): devices not retired with a package whose name holds the
     licence's name, trimmed; none for a licence without a name. Each device's package names are joined once, so a big
     inventory with many licences is still quick. */
  const pkgs = objs.filter(o => o.status !== 'retired').map(o => (Array.isArray(o.software) ? o.software : []).map(p => str(p?.name).toLowerCase()));
  const joined = pkgs.map(list => '\n' + list.join('\n') + '\n');
  const usedBy = l => { const q = str(l.name).trim().toLowerCase(); if (!q) return 0;
    return q.includes('\n') ? pkgs.filter(list => list.some(n => n.includes(q))).length : joined.filter(j => j.includes(q)).length; };
  add('Licences', [['Software'], ['Seats', 'number'], ['Used by devices', 'number'], ['Cost', 'money'], ['Per'], ['Ends', 'date'], ['Note']],
    [...(s.licences || [])].sort((a, b) => str(a.name).localeCompare(str(b.name))).map(l => [str(l.name), num(l.seats), usedBy(l), num(l.cost), (PERIODS[l.per || 'year'] || '').replace(/^per /, ''), day(l.end), str(l.note)]));

  const sw = [];
  for (const o of objs) for (const p of o.software || []) if (p && p.name) sw.push([str(o.name), str(o.code), str(p.name), str(p.version), p.src === 'Lansweeper' || p.src === 'Intune' ? p.src : 'By hand']);
  add('Software', [['Device'], ['Code'], ['Package'], ['Version'], ['Source']], sw);

  const vlan = vid => { const v = (s.vlans || []).find(x => x.vid === vid); return vid == null ? '' : v ? `${vid} · ${v.name}` : String(vid); };
  const port = (o, p) => (p == null || p === '' ? '' : typeof p === 'number' && o && o.pfx ? o.pfx + p : String(p));
  add('Connections', [['Device'], ['Code'], ['Relation'], ['To'], ['To code'], ['Port'], ['From port'], ['VLAN'], ['LAG']],
    (s.rels || []).filter(r => byId.has(r.from) && byId.has(r.to)).map(r => { const f = byId.get(r.from), t = byId.get(r.to);
      return [str(f.name), str(f.code), KIND[r.kind] || str(r.kind), str(t.name), str(t.code), port(t, r.port), str(r.fromPort), vlan(r.vlan), str(r.lag ?? r.fromLag)]; })
      .sort((a, b) => a[0].localeCompare(b[0])));

  add('Contacts', [['Name'], ['Internal or external'], ['Company'], ['Role'], ['E-mail'], ['Phone'], ['Mobile'], ['Note']],
    [...(s.contacts || [])].sort((a, b) => str(a.name).localeCompare(str(b.name))).map(c => [str(c.name), c.kind === 'internal' ? 'Internal' : 'External', str(c.company), str(c.role), str(c.email), str(c.phone), str(c.mobile), str(c.note)]));

  add('VLANs', [['ID', 'number'], ['Name'], ['Description']], (s.vlans || []).map(v => [num(v.vid), str(v.name), str(v.desc)]));
  add('Subnets', [['Name'], ['Range'], ['VLAN'], ['Description']], (s.subnets || []).map(n => [str(n.name), str(n.cidr), vlan(n.vid), str(n.desc)]));
  add('Domains', [['Name'], ['Description']], (s.domains || []).map(d => [str(d.name), str(d.desc)]));

  /* The history, newest first for each device. */
  const hist = [];
  for (const o of objs) for (const h of (s.history || {})[o.id] || []) if (h) hist.push([str(o.name), str(o.code), str(h.t), str(h.msg)]);
  /* Not "History": Excel keeps that sheet name for itself. */
  add('Device history', [['Device'], ['Code'], ['When'], ['Entry']], hist);
  return sheets;
}
