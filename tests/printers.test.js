import { test } from 'node:test';
import assert from 'node:assert/strict';
import { printerKind, realPrinters, printerDevice } from '../public/js/printers.js';
import { mergeRecords, recordsFromJson } from '../server/feed.js';

/* The printers Lansweeper finds on a Windows machine: only the real ones are kept, each by how it is connected. */
test('real printers by their port: USB, network by address, shared, network by name; virtual ones left out', () => {
  assert.deepEqual(printerKind('HP LaserJet M404', 'USB001'), { kind: 'usb' });
  assert.deepEqual(printerKind('Label printer', 'DOT4_001'), { kind: 'usb' });
  assert.deepEqual(printerKind('Floor 2', 'IP_10.1.0.25'), { kind: 'ip', ip: '10.1.0.25' });
  assert.deepEqual(printerKind('Floor 2', '10.1.0.26_1'), { kind: 'ip', ip: '10.1.0.26' });
  assert.deepEqual(printerKind('\\\\PRINTSRV01\\Floor-2', 'Floor-2'), { kind: 'share', host: 'printsrv01', share: 'Floor-2' });
  assert.deepEqual(printerKind('Plotter', 'WSD-1234-abcd'), { kind: 'net' });
  assert.deepEqual(printerKind('Plotter', 'plotter-2og.corp.example'), { kind: 'net', host: 'plotter-2og.corp.example' });
  for (const [n, p] of [['Microsoft Print to PDF', 'PORTPROMPT:'], ['Microsoft XPS Document Writer', 'XPSPort:'], ['OneNote (Desktop)', 'nul:'], ['Fax', 'SHRFAX:'], ['HP (redirected 2)', 'TS001'], ['Adobe PDF', 'Documents\\*.pdf'], ['Something', '']]) {
    assert.equal(printerKind(n, p), null, `${n} on ${p} is no real printer`);
  }
  const list = realPrinters([{ name: 'Microsoft Print to PDF', port: 'PORTPROMPT:' }, { name: 'HP', port: 'USB001', driver: 'HP Universal' }, { name: 'HP', port: 'USB001' }, null, { name: 'Floor', port: 'IP_10.0.0.9' }]);
  assert.deepEqual(list.map(p => [p.name, p.kind]), [['HP', 'usb'], ['Floor', 'ip']], 'virtual and repeated ones are dropped');
});

test('a printer on a computer is matched to the printer device: by address, share, name, or attached by USB', () => {
  const pc = { id: 'pc', type: 'pc', name: 'PC-1', status: 'active' };
  const net = { id: 'n', type: 'printer', name: 'PRN-2OG', ip: '10.0.0.9', status: 'active' };
  const shared = { id: 's', type: 'printer', name: 'Floor-2', status: 'active' };
  const usb = { id: 'u', type: 'printer', name: 'HP', status: 'active' };
  const old = { id: 'o', type: 'printer', name: 'OLD', ip: '10.0.0.8', status: 'retired' };
  const objs = [pc, net, shared, usb, old], rels = [{ from: 'u', to: 'pc', kind: 'attached' }];
  assert.equal(printerDevice({ kind: 'ip', ip: '10.0.0.9' }, pc, objs, rels), net);
  assert.equal(printerDevice({ kind: 'ip', ip: '10.0.0.8' }, pc, objs, rels), null, 'a retired printer is not matched');
  assert.equal(printerDevice({ kind: 'share', host: 'printsrv01', share: 'Floor-2', name: '\\\\PRINTSRV01\\Floor-2' }, pc, objs, rels), shared);
  assert.equal(printerDevice({ kind: 'net', host: 'prn-2og.corp.example' }, pc, objs, rels), net);
  assert.equal(printerDevice({ kind: 'usb', name: 'HP' }, pc, objs, rels), usb);
  assert.equal(printerDevice({ kind: 'usb', name: 'HP' }, { ...pc, id: 'pc2' }, objs, rels), null, 'a USB printer is matched only on its own computer');
});

test('a push brings the real printers onto the device; a push without them keeps the list', () => {
  const s = { objs: [{ id: 'a', code: 'INV-1', type: 'pc', name: 'PC-1', serial: 'S1', status: 'active', feed: { sys: 'Lansweeper', ref: '1' } }], rels: [], users: [], policy: {}, feedOn: true, intake: 'direct', locs: [], seq: 10, codeN: 1, rseq: 0, types: {}, history: {} };
  const c = mergeRecords(s, recordsFromJson([{ name: 'PC-1', serial: 'S1', ref: '1', printers: [{ name: 'Microsoft Print to PDF', port: 'PORTPROMPT:' }, { name: 'HP', port: 'USB001' }] }]), new Date(), []);
  assert.deepEqual(s.objs[0].lsPrinters.map(p => p.name), ['HP']);
  assert.equal(c.printers, 1);
  const again = mergeRecords(s, recordsFromJson([{ name: 'PC-1', serial: 'S1', ref: '1' }]), new Date(), []);
  assert.equal(again.printers, 0); assert.deepEqual(s.objs[0].lsPrinters.map(p => p.name), ['HP'], 'kept when not sent');
  mergeRecords(s, recordsFromJson([{ name: 'PC-1', serial: 'S1', ref: '1', printers: [] }]), new Date(), []);
  assert.equal(s.objs[0].lsPrinters, undefined, 'an empty list sent clears it');
});

test('a printer on a WSD port, a share named a little differently, a port with an old address, and the list of all printers', async () => {
  const { printerMatch, printerRows } = await import('../public/js/printers.js');
  const pr = (id, name, more = {}) => ({ id, type: 'printer', name, status: 'active', ...more });
  const color = pr('p1', 'Floor 2 Colour', { ip: '10.0.0.7', model: 'Example ColorJet 400' }), mono = pr('p2', 'PRN-MONO-1', { ip: '10.0.0.20' });
  const srv = { id: 's1', type: 'server', name: 'PRINTSRV01', status: 'active' };
  const pc = { id: 'pc1', type: 'pc', name: 'PC-1', status: 'active', lsPrinters: [
    { name: 'Floor 2 Colour (WSD)', port: 'WSD-1234', kind: 'net' },
    { name: '\\\\printsrv01\\floor2-colour', port: '', kind: 'share', host: 'printsrv01', share: 'floor2-colour' },
    { name: 'PRN-MONO-1', port: 'IP_10.0.0.5', kind: 'ip', ip: '10.0.0.5' },
    { name: 'Lobby', port: 'WSD-9', kind: 'net', driver: 'Example ColorJet 400' },
    { name: 'Unknown one', port: '10.0.0.99', kind: 'ip', ip: '10.0.0.99' }] };
  const objs = [color, mono, srv, pc], [wsd, share, old, byModel, none] = pc.lsPrinters;
  assert.equal(printerMatch(wsd, pc, objs, []).d, color, 'a WSD port is found by the printer\'s name');
  const m = printerMatch(share, pc, objs, []);
  assert.equal(m.d, color, 'a share is found by its name written another way'); assert.equal(m.via, srv, 'the print server');
  const s = printerMatch(old, pc, objs, []);
  assert.equal(s.d, mono); assert.deepEqual(s.stale, { port: '10.0.0.5', now: '10.0.0.20' }, 'a port with an old address');
  assert.equal(printerMatch(byModel, pc, objs, []).by, 'model');
  assert.equal(printerMatch(none, pc, objs, []).d, null);
  const twin = pr('p3', 'Floor 2 Colour');
  assert.equal(printerMatch(wsd, pc, [...objs, twin], []).d, null, 'two printers with the name: none is guessed');
  const rows = printerRows([...objs, pr('p4', 'Unused')], []);
  const of = id => rows.find(r => r.d && r.d.id === id);
  assert.equal(of('p1').users.length, 1, 'one row for the colour printer: the computer that reaches it three ways counts once');
  assert.deepEqual([...of('p1').kinds].sort(), ['net', 'share'], 'with each way it is reached');
  assert.equal(of('p2').stale.length, 1);
  assert.equal(of('p4').users.length, 0, 'a printer no computer uses is listed');
  assert.equal(rows.filter(r => !r.d).length, 1, 'the printer not in the inventory once');
});

/* A computer's share of a print server's queue (\\server\name) is the printer at the port of that queue on the server:
   from Lansweeper's scan of the server, else from AD. Devices → Print queues lists each queue once. */
test('a share is found by the port of its queue on the print server; the queues are one row each', async () => {
  const { printerMatch, printerIndex, queueRows } = await import('../public/js/printers.js');
  const prn = { id: 'p', type: 'printer', name: 'PRN-2OG', ip: '10.0.0.9', status: 'active' };
  const srv = { id: 's', type: 'pc', name: 'PRINTSRV', os: 'Windows Server 2022 Standard', status: 'active',
    lsPrinters: realPrinters([{ name: 'Colour A3', port: 'IP_10.0.0.9', location: 'Floor 2', comment: 'Colour, A3' }]) };
  const nb = { id: 'n', type: 'notebook', name: 'NB-7', status: 'active', lsPrinters: realPrinters([{ name: '\\\\printsrv.corp.example\\Colour A3', port: '' }]) };
  const nb2 = { id: 'n2', type: 'notebook', name: 'NB-8', status: 'active', lsPrinters: realPrinters([{ name: '\\\\PRINTSRV\\Colour A3', port: '' }, { name: 'Home printer', port: 'WSD-1' }]) };
  const objs = [prn, srv, nb, nb2];
  const m = printerMatch(nb.lsPrinters[0], nb, objs, []);
  assert.equal(m.d, prn, 'by the port of the queue on PRINTSRV, though no printer has the queue\'s name');
  assert.equal(m.by, 'server');
  /* a workstation's own queue of that name is no print server's: its share elsewhere is not found by it */
  const ws = { ...srv, id: 'w', name: 'WS-1', os: 'Windows 11 Pro' };
  assert.equal(printerMatch(nb.lsPrinters[0], nb, [prn, ws, nb], []).d, null);
  /* AD's queue, when Lansweeper has not scanned the server */
  const ad = [{ name: 'Colour A3', server: 'PRINTSRV', port: 'IP_10.0.0.9' }];
  assert.equal(printerMatch(nb.lsPrinters[0], nb, [prn, nb], [], printerIndex([prn, nb], [], ad)).d, prn);
  const rows = queueRows(objs, [], ad).sort((a, b) => a.name.localeCompare(b.name));
  assert.deepEqual(rows.map(r => r.name), ['Colour A3', 'Home printer'], 'the server\'s own entry, two shares and AD\'s: one queue');
  const [a3, home] = rows;
  assert.equal(a3.d, prn);
  assert.equal(a3.server, 'PRINTSRV');
  assert.deepEqual(a3.users.map(u => u.pc.name), ['NB-7', 'NB-8'], 'the computers printing to it, not the server');
  assert.deepEqual([a3.p.ip, a3.p.location, a3.p.comment], ['10.0.0.9', 'Floor 2', 'Colour, A3']);
  assert.deepEqual([...a3.src].sort(), ['ad', 'ls']);
  assert.equal(home.d, null);
  assert.equal(home.server, '', 'set up on NB-8 alone');
});

/* Sweep 0.9.216: a share merged with AD's entry keeps the share's link; "(Copy 1)" is another queue; a queue at one
   address on several computers is linked for each. */
test('queue rows: link keys of every entry, exact names before names as compared, AD\'s port shown on a share', async () => {
  const { printerMatch, queueRows, rowKeys, queueKey } = await import('../public/js/printers.js');
  const nb = { id: 'n', type: 'notebook', name: 'NB-7', status: 'active', lsPrinters: realPrinters([{ name: '\\\\PRINTSRV\\Colour A3', port: '' }]) };
  const ad = [{ name: 'Colour A3', server: 'PRINTSRV', port: '10.0.0.50' }];
  let [r] = queueRows([nb], [], ad);
  assert.equal(r.p.kind, 'share', 'the share stays what links it');
  assert.equal(r.port, '10.0.0.50', 'AD\'s port is shown');
  assert.deepEqual(rowKeys(r), ['printsrv\\coloura3'], 'one link, the share\'s and AD\'s alike, not NB-7\'s');
  /* linked by hand with that key: the row has its printer */
  const prn = { id: 'p', type: 'printer', name: 'Colour', status: 'active', queues: rowKeys(r) };
  [r] = queueRows([nb, prn], [], ad);
  assert.equal(r.d, prn); assert.equal(r.by, 'link');
  /* two queues on one server, "Kyocera Floor 3" and its "(Copy 1)" at another address: the share of the copy is the copy */
  const p31 = { id: 'a', type: 'printer', name: 'K31', ip: '10.0.0.31', status: 'active' }, p32 = { id: 'b', type: 'printer', name: 'K32', ip: '10.0.0.32', status: 'active' };
  const srv = { id: 's', type: 'server', name: 'PRINTSRV', status: 'active', lsPrinters: realPrinters([{ name: 'Kyocera Floor 3', port: 'IP_10.0.0.31' }, { name: 'Kyocera Floor 3 (Copy 1)', port: 'IP_10.0.0.32' }]) };
  const ws = { id: 'w', type: 'pc', name: 'PC-9', status: 'active', lsPrinters: realPrinters([{ name: '\\\\PRINTSRV\\Kyocera Floor 3 (Copy 1)', port: '' }]) };
  const objs = [p31, p32, srv, ws];
  assert.equal(printerMatch(ws.lsPrinters[0], ws, objs, []).d, p32);
  const rows = queueRows(objs, []);
  assert.equal(rows.length, 2, 'two queues, not one');
  assert.equal(rows.find(x => x.name === 'Kyocera Floor 3 (Copy 1)').users[0].pc, ws);
  /* one address on two computers, named differently: Link keeps a link for each */
  const a = { id: 'x', type: 'pc', name: 'PC-A', status: 'active', lsPrinters: realPrinters([{ name: 'Office HP', port: 'IP_10.0.0.77' }]) };
  const b = { id: 'y', type: 'pc', name: 'PC-B', status: 'active', lsPrinters: realPrinters([{ name: 'HP Office', port: '10.0.0.77' }]) };
  const [ipRow] = queueRows([a, b], []);
  assert.deepEqual(rowKeys(ipRow).sort(), [queueKey(a.lsPrinters[0], a), queueKey(b.lsPrinters[0], b)].sort());
});

/* A queue shared by another name than its own (\\PRINTSRV\MFP-SPED for "MFP Spedition"): the computers' share is found
   through it, from AD's printShareName or from Lansweeper's ShareName of the server's printer. */
test('a share by another name than the queue\'s is found by the share name, from AD or from Lansweeper', async () => {
  const { printerMatch, printerIndex, queueRows } = await import('../public/js/printers.js');
  const prn = { id: 'p', type: 'printer', name: 'PRN-SPED', ip: '10.0.5.21', status: 'active' };
  const nb = { id: 'n', type: 'notebook', name: 'NB-7', status: 'active', lsPrinters: realPrinters([{ name: '\\\\printsrv\\MFP-SPED', port: '' }]) };
  /* from AD */
  const ad = [{ name: 'MFP Spedition', server: 'PRINTSRV', port: 'IP_10.0.5.21', share: 'MFP-SPED', location: 'Büro Spedition' }];
  const m = printerMatch(nb.lsPrinters[0], nb, [prn, nb], [], printerIndex([prn, nb], [], ad));
  assert.equal(m.d, prn); assert.equal(m.by, 'server');
  const rows = queueRows([prn, nb], [], ad);
  assert.equal(rows.length, 1, 'the share and AD\'s queue are one row');
  assert.deepEqual([rows[0].name, rows[0].users.map(u => u.pc.name), rows[0].p.location], ['MFP Spedition', ['NB-7'], 'Büro Spedition']);
  /* from Lansweeper's scan of the server */
  const srv = { id: 's', type: 'server', name: 'PRINTSRV', status: 'active', lsPrinters: realPrinters([{ name: 'MFP Spedition', port: 'IP_10.0.5.21', shareName: 'MFP-SPED' }]) };
  assert.equal(srv.lsPrinters[0].shareName, 'MFP-SPED');
  assert.equal(printerMatch(nb.lsPrinters[0], nb, [prn, srv, nb], []).d, prn);
  assert.equal(queueRows([prn, srv, nb], []).length, 1);
  /* without the share name: not found through the server (another name), its own row */
  const bare = { ...srv, lsPrinters: realPrinters([{ name: 'MFP Spedition', port: 'IP_10.0.5.21' }]) };
  assert.equal(printerMatch(nb.lsPrinters[0], nb, [prn, bare, nb], []).d, null);
});

/* Sweep 0.9.220: \\server\F2 is the queue shared as F2, also where another queue is named F2 (in either order); a share
   of a queue counts once with the queue (not under its share name as well). */
test('a share name before another queue\'s name; a shared queue counted once', async () => {
  const { printerMatch, printerUse } = await import('../public/js/printers.js');
  const a = { id: 'a', type: 'printer', name: 'PRN-A', ip: '10.0.0.21', status: 'active' }, b = { id: 'b', type: 'printer', name: 'PRN-B', ip: '10.0.0.22', status: 'active' };
  const q = [{ name: 'F2', server: 'PRINTSRV', port: 'IP_10.0.0.22', share: 'F2B' }, { name: 'Floor2', server: 'PRINTSRV', port: 'IP_10.0.0.21', share: 'F2' }];
  const pc = { id: 'w', type: 'pc', name: 'PC-1', status: 'active', lsPrinters: realPrinters([{ name: '\\\\printsrv\\F2', port: '' }]) };
  for (const order of [q, [...q].reverse()]) assert.equal(printerMatch(pc.lsPrinters[0], pc, [a, b, pc], [], (await import('../public/js/printers.js')).printerIndex([a, b, pc], [], order)).d, a, 'the queue shared as F2');
  const nb = { id: 'n', type: 'notebook', name: 'NB-7', status: 'active', lsPrinters: realPrinters([{ name: '\\\\printsrv\\MFP-SPED', port: '' }]) };
  const prn = { id: 'p', type: 'printer', name: 'PRN-SPED', ip: '10.0.5.21', status: 'active' };
  const u = printerUse([prn, nb], [], [{ name: 'MFP Spedition', server: 'PRINTSRV', port: 'IP_10.0.5.21', share: 'MFP-SPED' }]).get('p');
  assert.deepEqual(u.queues.map(x => x.name), ['MFP Spedition'], 'one queue, by its name on the server');
  assert.deepEqual(u.queues[0].keys.sort(), ['printsrv\\mfpsped', 'printsrv\\mfpspedition'], 'known by both keys, for a link by hand');
});
