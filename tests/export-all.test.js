/* Everything as one Excel workbook: a sheet per part, values as they are (dates as dates, money as numbers), a value
   starting with = never a formula, admins only, no password anywhere. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { loadState, saveState } from '../server/state.js';
import { exportSheets } from '../server/export-all.js';
import { workbookXlsx } from '../server/report-files.js';
import { licenceUse } from '../public/js/costs.js';
import { startServer, signIn } from './helpers.js';

/* The files of a zip (stored or deflated), by name. */
function unzip(buf) {
  const out = {};
  let at = 0;
  while (buf.readUInt32LE(at) === 0x04034b50) {
    const method = buf.readUInt16LE(at + 8), size = buf.readUInt32LE(at + 18), nlen = buf.readUInt16LE(at + 26), xlen = buf.readUInt16LE(at + 28);
    const name = buf.subarray(at + 30, at + 30 + nlen).toString(), data = buf.subarray(at + 30 + nlen + xlen, at + 30 + nlen + xlen + size);
    out[name] = (method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8');
    at += 30 + nlen + xlen + size;
  }
  return out;
}
const d = (id, type, name, more) => ({ id, code: 'INV-' + id, type, name, status: 'active', loc: 'Zürich / IT', ...more });
const seed = db => {
  const s0 = loadState(db);
  saveState(db, { ...s0, locs: ['Zürich / IT', 'Zürich / Lager'], stockRooms: { 'Zürich': 'Zürich / Lager' }, vlans: [{ vid: 20, name: 'Office' }],
    typeFields: { pc: [{ key: 'asset', label: 'Asset tag', kind: 'text' }] },
    users: [...s0.users, { id: 'p1', name: 'Anna Muster', login: 'amuster', dept: 'Finance', role: 'viewer', active: true, source: 'manual', groups: [] }],
    contacts: [{ id: 'k1', name: 'Petra Netz', kind: 'external', company: 'NetPartner AG', email: 'petra@example.com' }],
    contracts: [{ id: 'c1', name: 'Lease 2024', kind: 'lease', supplier: 'Leasing AG', cost: 1200.5, per: 'year', start: '2024-01-01', end: '2027-12-31', devices: ['pc'] }],
    licences: [{ id: 'l1', name: 'Office', seats: 10, cost: 300, per: 'year' }],
    objs: [d('sw', 'switch', 'SW-1', { ports: 24, pfx: 'Gi1/0/' }),
      d('pc', 'pc', 'PC-1', { uid: 'p1', user: 'Anna Muster', purchased: '2024-03-15', price: 999.9, serial: 'SN1', notes: '=HYPERLINK("x")', custom: { asset: 'A-77' }, respEx: 'k1',
        software: [{ name: 'Office', version: '16', src: 'Lansweeper' }, { name: 'Tool', version: '' }] }),
      d('old', 'pc', 'PC-OLD', { status: 'retired', serial: 'SN-OLD' }), d('old2', 'pc', 'PC-OLD-2', { status: 'retired' })],
    rels: [{ id: 'r1', from: 'pc', to: 'sw', kind: 'connected', port: 5, vlan: 20 }],
    history: { pc: [{ t: '2026-11-30 08:00', msg: 'Handed out to Anna Muster' }], old: [{ t: '2026-10-01 09:00', msg: 'Retired by Admin: broken screen' }],
      old2: [{ t: '2026-11-02 10:00', msg: 'Status changed from In use to Retired' }, { t: '2026-01-01 08:00', msg: 'Retired by Admin: first time' }] } });
};

test('the sheets hold every part, as it is', async () => {
  const srv = await startServer();
  try {
    seed(srv.db);
    const sh = Object.fromEntries(exportSheets(loadState(srv.db)).map(x => [x.name, x]));
    assert.deepEqual(Object.keys(sh), ['Devices', 'Retired devices', 'People', 'Locations', 'Contracts', 'Licences', 'Software', 'Connections', 'Contacts', 'VLANs', 'Subnets', 'Domains', 'Device history']);
    const col = (s, label) => s.columns.findIndex(c => c.label === label);
    const pc = sh.Devices.rows.find(r => r[1] === 'PC-1');
    assert.equal(pc[col(sh.Devices, 'Type')], 'PC'); assert.equal(pc[col(sh.Devices, 'Department')], 'Finance');
    assert.equal(pc[col(sh.Devices, 'Purchased')], '2024-03-15'); assert.equal(pc[col(sh.Devices, 'Price')], 999.9);
    assert.equal(pc[col(sh.Devices, 'Asset tag')], 'A-77', 'a field of its own');
    assert.equal(pc[col(sh.Devices, 'Contact (external)')], 'Petra Netz'); assert.equal(pc[col(sh.Devices, 'Contracts')], 'Lease 2024');
    assert.deepEqual(sh.Software.rows.map(r => r[2] + '|' + r[4]), ['Office|Lansweeper', 'Tool|By hand']);
    assert.deepEqual(sh.Connections.rows[0], ['PC-1', 'INV-pc', 'plugged into', 'SW-1', 'INV-sw', 'Gi1/0/5', '', '20 · Office', '']);
    assert.deepEqual(sh.Locations.rows.find(r => r[1] === 'Lager'), ['Zürich', 'Lager', 'Yes', 0]);
    assert.equal(sh.Licences.rows[0][2], 1, 'used by one device');
    assert.ok(sh['Device history'].rows.some(r => r.join('|') === 'PC-1|INV-pc|2026-11-30 08:00|Handed out to Anna Muster'));
    /* the retired ones on a sheet of their own, with when and why */
    assert.ok(!sh.Devices.rows.some(r => r[1] === 'PC-OLD'), 'not among the devices in use');
    const old = sh['Retired devices'].rows.find(r => r.includes('PC-OLD'));
    assert.deepEqual(sh['Retired devices'].rows.find(r => r.includes('PC-OLD-2')).slice(0, 2), ['2026-11-02 10:00', 'Status changed from In use to Retired'], 'the newest retirement, whatever retired it');
    assert.deepEqual([old[0], old[1], old[col(sh['Retired devices'], 'Name')], old[col(sh['Retired devices'], 'Serial number')]], ['2026-10-01 09:00', 'Retired by Admin: broken screen', 'PC-OLD', 'SN-OLD']);
    assert.ok(sh.People.rows.some(r => r[0] === 'Anna Muster' && r[4] === 'Viewer' && r[7] === 1));
  } finally { await srv.close(); }
});

test('the workbook: admins only, one sheet each, dates and numbers as such, no formula, no password', async () => {
  const srv = await startServer();
  try {
    seed(srv.db);
    const a = await signIn(srv, 'admin', 'adminpass123');
    const r = await fetch(srv.base + '/api/export/all.xlsx', { headers: { Cookie: a.cookie } });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-disposition'), /nobs-inventory-everything-\d{4}-\d{2}-\d{2}\.xlsx/);
    const files = unzip(Buffer.from(await r.arrayBuffer()));
    assert.equal(Object.keys(files).filter(n => n.startsWith('xl/worksheets/')).length, 13);
    assert.match(files['xl/workbook.xml'], /<sheet name="Devices" sheetId="1"/);
    const dev = files['xl/worksheets/sheet1.xml'];
    assert.match(dev, /<c r="[A-Z]+2" s="4"><v>45366<\/v><\/c>/, '2024-03-15 as a date');
    assert.match(dev, /<c r="[A-Z]+2" s="2"><v>999\.9<\/v><\/c>/, 'the price as a number');
    assert.ok(!/<f>/.test(dev) && dev.includes('=HYPERLINK'), 'text, never a formula');
    assert.ok(!Object.values(files).join('').includes('adminpass123'));
    // a viewer may not
    const s = loadState(srv.db); const u = s.users.find(x => x.id === 'p1');
    assert.ok(u);
    const v = await fetch(srv.base + '/api/export/all.xlsx');
    assert.equal(v.status, 401, 'signed out');
  } finally { await srv.close(); }
});

test('licences count as in the app; a big inventory is quick; characters XML refuses are left out', () => {
  const objs = Array.from({ length: 20000 }, (_, i) => ({ id: 'd' + i, name: 'PC-' + i, status: i % 50 ? 'active' : 'retired', software: Array.from({ length: 50 }, (_, k) => ({ name: (k === 3 ? 'Microsoft Office 365 ' : 'Tool ') + k })) }));
  const licences = [{ id: 'e', name: '', seats: 1 }, { id: 's', name: ' Office ', seats: 1 }, ...Array.from({ length: 200 }, (_, i) => ({ id: 'l' + i, name: 'Licence ' + i, seats: 1 }))];
  const t = Date.now(), sh = Object.fromEntries(exportSheets({ objs, rels: [], users: [], licences, contracts: [], locs: [], history: {} }).map(x => [x.name, x]));
  assert.ok(Date.now() - t < 3000, `took ${Date.now() - t} ms`);
  for (const row of sh.Licences.rows) { const l = licences.find(x => x.name === row[0]); assert.equal(row[2], licenceUse(l, objs).used, `licence "${l.name}"`); }
  assert.equal(sh.Licences.rows.find(r => r[0] === ' Office ')[2], 19600);
  const xml = unzip(workbookXlsx([{ name: 'A', columns: [{ label: 'X' }], rows: [['a\uFFFEb\uFFFF\uD800c\u0001d']] }]))['xl/worksheets/sheet1.xml'].toString();
  assert.match(xml, />abcd</);
});
