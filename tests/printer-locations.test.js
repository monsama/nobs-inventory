/* Where a printer is, from its print queue: the location set on the print server, as published in AD (a printQueue) and
   as Lansweeper scans the server. The same way as a computer's location: a room of that name or mapped to one fills
   the printer's location, as its source's order allows; any other text is offered in Settings → Locations. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyComputers, queuesOnPrinters } from '../server/ldap-sync.js';
import { printQueueOf } from '../server/ldap.js';
import { realPrinters } from '../public/js/printers.js';
import { mergeRecords, recordsFromJson } from '../server/feed.js';

const printers = () => [
  { id: 'p1', code: 'INV-1', type: 'printer', name: 'MFP-SPED', ip: '10.0.5.21', status: 'active', loc: '' },
  { id: 'p2', code: 'INV-2', type: 'printer', name: 'LABEL-AVOR', status: 'active', loc: '' },
  { id: 'srv', code: 'INV-3', type: 'server', name: 'PRINTSRV', status: 'active', loc: 'Bern / Serverraum' },
];
const state = more => ({ objs: printers(), rels: [], users: [], locs: ['Bern / Büro Spedition', 'Bern / AVOR', 'Bern / Serverraum'], sites: ['Bern'], history: {}, ...more });
/* The print server's computer account: only a server's queues count. */
const SRV = [{ name: 'PRINTSRV', dns: 'printsrv.corp.example', os: 'Windows Server 2022 Standard', groups: [] }];
const queue = (name, port, location) => ({ name, server: 'PRINTSRV', port, driver: '', location });

test('a printQueue of AD is read by its name, server, port, driver, location and comment (its description)', () => {
  const q = printQueueOf({ printername: ['MFP Spedition'], servername: ['printsrv.corp.example'], portname: ['IP_10.0.5.21'], drivername: ['KONICA'], location: ['Büro Spedition'], description: ['Colour, A3, tray 2 labels'], printsharename: ['MFP-SPED'] });
  assert.deepEqual(q, { name: 'MFP Spedition', server: 'printsrv', port: 'IP_10.0.5.21', driver: 'KONICA', location: 'Büro Spedition', comment: 'Colour, A3, tray 2 labels', share: 'MFP-SPED' });
  /* kept with the queues AD has; and from Lansweeper's push, with the printers of a computer */
  const s = state();
  applyComputers(s, SRV, new Date(), [{ ...queue('MFP Spedition', 'IP_10.0.5.21', ''), comment: 'Colour, A3' }]);
  assert.equal(s.adPrintQueues[0].comment, 'Colour, A3');
  /* the name it is shared by, kept when it is another than the queue's */
  applyComputers(s, SRV, new Date(), [{ ...queue('MFP Spedition', 'IP_10.0.5.21', ''), share: 'MFP-SPED' }, { ...queue('Plotter', 'IP_10.0.5.22', ''), share: 'Plotter' }]);
  assert.deepEqual(s.adPrintQueues.map(x => x.share), ['MFP-SPED', undefined]);
  assert.equal(realPrinters([{ name: 'MFP', port: '10.0.5.21', comment: '  Colour  ' }, { name: 'Other', port: '10.0.5.22', comment: ' ' }]).map(p => p.comment).join('|'), 'Colour|');
  /* a push with an object or a list where a text belongs: left out, the push goes on */
  assert.deepEqual(realPrinters([{ name: 'MFP', port: '10.0.5.21', comment: { toString: 1 }, location: ['a', 'b'], driver: 5 }]).map(p => [p.comment, p.location, p.driver]), [[undefined, undefined, '5']]);
});

test('AD: a queue is matched to its printer by the port, else by the name; its location fills a room and is kept on the printer', () => {
  const s = state({ locMap: { 'Büro Spedition': 'Bern / Büro Spedition' } });
  const qs = [queue('MFP Spedition', 'IP_10.0.5.21', 'Büro Spedition'), queue('LABEL-AVOR', 'label-avor.corp.example', 'Werkhalle Ost'), queue('Microsoft Print to PDF', 'PORTPROMPT:', 'x')];
  assert.equal(queuesOnPrinters(s, qs).size, 2, 'by address and by host name; the PDF printer is none');
  applyComputers(s, SRV, new Date(), qs);
  const [p1, p2] = s.objs;
  assert.equal(p1.loc, 'Bern / Büro Spedition', 'mapped text: the room');
  assert.deepEqual(p1.adQueue, { name: 'MFP Spedition', server: 'PRINTSRV', location: 'Büro Spedition' });
  assert.equal(p1.src.loc, 'ad');
  assert.equal(p2.loc, '', 'a text naming no room fills nothing');
  assert.equal(p2.adQueue.location, 'Werkhalle Ost', 'kept, to be offered in Settings → Locations');
  // the location set on the server changes: the printer follows; a location set by hand stays
  applyComputers(s, SRV, new Date(), [queue('MFP Spedition', 'IP_10.0.5.21', 'AVOR'), queue('LABEL-AVOR', 'label-avor.corp.example', 'AVOR')].map(q => ({ ...q, location: q.location })));
  assert.equal(s.objs[0].loc, 'Bern / Büro Spedition', 'AVOR names no room ("Bern / AVOR" is the room): nothing changes');
  applyComputers(s, SRV, new Date(), [queue('MFP Spedition', 'IP_10.0.5.21', 'Bern / AVOR')]);
  assert.equal(s.objs[0].loc, 'Bern / AVOR');
  s.objs[0].loc = 'Bern / Serverraum'; s.objs[0].pick = { loc: 'hand' };
  applyComputers(s, SRV, new Date(), [queue('MFP Spedition', 'IP_10.0.5.21', 'Bern / Büro Spedition')]);
  assert.equal(s.objs[0].loc, 'Bern / Serverraum', 'set by hand: never replaced');
  // the queue gone from AD: its note goes; a read that failed (null) leaves it
  applyComputers(s, SRV, new Date(), null);
  assert.ok(s.objs[0].adQueue);
  applyComputers(s, SRV, new Date(), []);
  assert.equal(s.objs[0].adQueue, undefined);
});

test('with "Rooms from AD\'s location" on, a queue\'s text makes a room as a computer\'s does', () => {
  const s = state({ adLocAuto: 'Bern' });
  applyComputers(s, SRV, new Date(), [queue('LABEL-AVOR', 'label-avor.corp.example', 'Werkhalle Ost')]);
  assert.equal(s.objs[1].loc, 'Bern / Werkhalle Ost');
});

test('Lansweeper: the location of a printer\'s queue on a print server it scans, after its own location of the printer', () => {
  /* Lansweeper sets locations when Settings → Lansweeper lets it (policy), as for every device. */
  const s = { ...state(), policy: { loc: true }, feedOn: true, intake: 'direct', seq: 10, codeN: 3, rseq: 0, types: {} };
  s.objs[2].feed = { sys: 'Lansweeper', ref: '9' }; s.objs[2].serial = 'SRV1';
  mergeRecords(s, recordsFromJson([{ name: 'PRINTSRV', serial: 'SRV1', ref: '9', printers: [
    { name: 'MFP Spedition', port: 'IP_10.0.5.21', location: 'Bern / Büro Spedition' }, { name: 'LABEL-AVOR', port: 'IP_10.0.5.40', location: 'Halle' }] }]), new Date(), []);
  const [p1, p2] = s.objs;
  assert.deepEqual(p1.lsQueue, { name: 'MFP Spedition', server: 'PRINTSRV', location: 'Bern / Büro Spedition' });
  assert.equal(p1.loc, 'Bern / Büro Spedition'); assert.equal(p1.src.loc, 'ls');
  assert.match(s.history.p1[0].msg, /its queue MFP Spedition on PRINTSRV/);
  assert.equal(p2.lsQueue.location, 'Halle', 'matched by name, offered'); assert.equal(p2.loc, '');
  // Lansweeper's own location of the printer comes first
  p1.feed = { sys: 'Lansweeper', ref: '1', location: 'Bern / AVOR' }; p1.loc = 'Bern / AVOR'; p1.src.loc = 'ls';
  mergeRecords(s, recordsFromJson([{ name: 'PRINTSRV', serial: 'SRV1', ref: '9', printers: [{ name: 'MFP Spedition', port: 'IP_10.0.5.21', location: 'Bern / Büro Spedition' }] }]), new Date(), []);
  assert.equal(s.objs[0].loc, 'Bern / AVOR');
});

test('AD before Lansweeper when Settings puts it first; Lansweeper fills a printer AD says nothing of', () => {
  const s = { ...state({ fieldOrder: { loc: ['ad', 'ls'] } }), policy: {}, feedOn: true, intake: 'direct', seq: 10, codeN: 3, rseq: 0, types: {} };
  s.objs[2].feed = { sys: 'Lansweeper', ref: '9' }; s.objs[2].serial = 'SRV1';
  mergeRecords(s, recordsFromJson([{ name: 'PRINTSRV', serial: 'SRV1', ref: '9', printers: [{ name: 'MFP Spedition', port: 'IP_10.0.5.21', location: 'Bern / AVOR' }, { name: 'LABEL-AVOR', port: 'label-avor.corp.example', location: 'Bern / AVOR' }] }]), new Date(), []);
  assert.equal(s.objs[0].loc, 'Bern / AVOR');
  applyComputers(s, SRV, new Date(), [queue('MFP Spedition', 'IP_10.0.5.21', 'Bern / Büro Spedition')]);
  assert.equal(s.objs[0].loc, 'Bern / Büro Spedition', 'AD first: it replaces Lansweeper\'s');
  assert.equal(s.objs[1].loc, 'Bern / AVOR', 'no queue in AD: Lansweeper\'s stays');
});

test('a queue linked to its printer by hand: found whatever its port says, also by the syncs, and listed once', async () => {
  const { printerMatch, printerRows } = await import('../public/js/printers.js');
  const s = state({ locMap: { 'Packmittel AP Fuhr': 'Bern / AVOR' } });
  // a port with a name of its own: no address, no host the printer has; nothing found …
  const q = queue('Drucker Fuhr', 'Fuhr_Port', 'Packmittel AP Fuhr');
  applyComputers(s, SRV, new Date(), [q]);
  assert.equal(s.objs[1].loc, '');
  const rows0 = printerRows(s.objs, s.rels, s.adPrintQueues);
  assert.ok(rows0.some(r => !r.d && r.p.name === 'Drucker Fuhr' && r.p.location === 'Packmittel AP Fuhr'), 'listed as a queue without a printer');
  // … linked by hand to LABEL-AVOR: found, by the link
  s.objs[1].queues = ['druckerfuhr'];
  assert.equal(printerMatch({ name: 'Drucker Fuhr', port: 'Fuhr_Port', kind: 'net', host: 'fuhr_port' }, null, s.objs, s.rels).by, 'link');
  assert.equal(printerMatch({ name: '\\\\PRINTSRV\\Drucker Fuhr', port: '', kind: 'share', host: 'printsrv', share: 'Drucker Fuhr' }, null, s.objs, s.rels).d, s.objs[1], 'shared to a computer: the same');
  applyComputers(s, SRV, new Date(), [q]);
  assert.equal(s.objs[1].loc, 'Bern / AVOR', 'its location comes with the next sync');
  const rows = printerRows(s.objs, s.rels, s.adPrintQueues);
  assert.equal(rows.filter(r => r.p && r.p.name === 'Drucker Fuhr').length, 1);
  const r = rows.find(r => r.d === s.objs[1]);
  assert.equal(r.by, 'link'); assert.equal(r.p.location, 'Packmittel AP Fuhr');
  assert.deepEqual(s.adPrintQueues.map(x => x.name), ['Drucker Fuhr'], 'AD\'s queues are kept for the page');
});

test('one printer, two queues (colour, black and white): both found for it, one row, a location from either', async () => {
  const { printerRows } = await import('../public/js/printers.js');
  const s = state({ locMap: { 'Büro Spedition': 'Bern / Büro Spedition' } });
  // by the port: both go to the address of MFP-SPED; the one with a location gives it
  const qs = [queue('MFP Spedition SW', 'IP_10.0.5.21', ''), queue('MFP Spedition Farbe', '10.0.5.21', 'Büro Spedition')];
  applyComputers(s, SRV, new Date(), qs);
  assert.equal(s.objs[0].loc, 'Bern / Büro Spedition');
  assert.equal(s.objs[0].adQueue.name, 'MFP Spedition Farbe');
  assert.equal(printerRows(s.objs, s.rels, s.adPrintQueues).filter(r => r.d === s.objs[0]).length, 1, 'one row for the printer');
  // by hand: two queues with ports of their own, both linked to LABEL-AVOR
  const own = [queue('Etiketten gross', 'Port_A', ''), queue('Etiketten klein', 'Port_B', 'Bern / AVOR')];
  s.objs[1].queues = ['etikettengross', 'etikettenklein'];
  applyComputers(s, SRV, new Date(), own);
  assert.equal(s.objs[1].loc, 'Bern / AVOR');
  const rows = printerRows(s.objs, s.rels, s.adPrintQueues);
  assert.equal(rows.filter(r => r.d === s.objs[1]).length, 1);
  assert.ok(!rows.some(r => !r.d && /Etiketten/.test(r.p.name)), 'neither listed as a queue without a printer');
});

test('printerUse: the computers, queues and old addresses of each printer; adQueueOf: a queue linked since the last sync', async () => {
  const { printerUse, adQueueOf } = await import('../public/js/printers.js');
  const s = state();
  s.objs.push({ id: 'pc1', type: 'pc', name: 'PC-1', status: 'active', lsPrinters: [{ name: '\\\\PRINTSRV\\MFP Spedition', port: '', kind: 'share', host: 'printsrv', share: 'MFP Spedition' }, { name: 'MFP direct', port: 'IP_10.0.5.99', kind: 'ip', ip: '10.0.5.99' }] },
    { id: 'pc2', type: 'pc', name: 'PC-2', status: 'active', lsPrinters: [{ name: 'MFP-SPED', port: 'IP_10.0.5.21', kind: 'ip', ip: '10.0.5.21' }] });
  s.objs[0].queues = ['mfpspedition'];
  const u = printerUse(s.objs, s.rels, [{ name: 'MFP Spedition Farbe', server: 'PRINTSRV', port: 'IP_10.0.5.21', location: 'Büro' }]).get('p1');
  assert.deepEqual(u.users.map(pc => pc.id), ['pc1', 'pc2']);
  assert.deepEqual(u.queues.map(q => q.name), ['MFP Spedition', 'MFP-SPED', 'MFP Spedition Farbe']);
  assert.deepEqual(u.queues.map(q => q.key), ['printsrv\\mfpspedition', 'pc-2\\mfpsped', 'printsrv\\mfpspeditionfarbe'], 'each by its server and name');
  assert.equal(adQueueOf(s.objs[0], [{ name: 'MFP Spedition', server: 'PRINTSRV', port: 'X', location: 'Büro Spedition' }]).location, 'Büro Spedition');
  s.objs[0].adQueue = { name: 'Q', location: 'Kept' };
  assert.equal(adQueueOf(s.objs[0], []).location, 'Kept', 'what the sync put on it comes first');
});

test('only a print server\'s queues place printers: not a workstation\'s, in AD or as Lansweeper scans it', () => {
  const s = state({ locMap: { 'Büro Spedition': 'Bern / Büro Spedition' } });
  const pcQueue = { ...queue('MFP Spedition', 'IP_10.0.5.21', 'Büro Spedition'), server: 'PC-17' };
  applyComputers(s, [...SRV, { name: 'PC-17', os: 'Windows 11 Pro', groups: [] }], new Date(), [pcQueue]);
  assert.equal(s.objs[0].loc, ''); assert.equal(s.objs[0].adQueue, undefined);
  assert.deepEqual(s.adPrintQueues, [], 'not listed either');
  const f = { ...state({ locMap: { 'Büro Spedition': 'Bern / Büro Spedition' } }), policy: { loc: true }, feedOn: true, intake: 'direct', seq: 10, codeN: 3, rseq: 0, types: {} };
  f.objs.push({ id: 'pc', code: 'INV-9', type: 'pc', name: 'PC-17', serial: 'P17', status: 'active', feed: { sys: 'Lansweeper', ref: '17' } });
  mergeRecords(f, recordsFromJson([{ name: 'PC-17', serial: 'P17', ref: '17', printers: [{ name: 'MFP Spedition', port: 'IP_10.0.5.21', location: 'Büro Spedition' }] }]), new Date(), []);
  assert.equal(f.objs[0].loc, ''); assert.equal(f.objs[0].lsQueue, undefined);
});

test('a link by hand never beats the address; queues of one name on two servers stay apart', async () => {
  const { printerMatch, printerRows, queueKey } = await import('../public/js/printers.js');
  const objs = [{ id: 'A', type: 'printer', name: 'PRN-A', ip: '10.0.0.5', status: 'active' }, { id: 'B', type: 'printer', name: 'PRN-B', ip: '10.0.0.6', status: 'active' }];
  const pc1 = { id: 'pc1', type: 'pc', name: 'PC-1', status: 'active', lsPrinters: [{ name: 'HP LaserJet M404', port: 'IP_10.0.0.6', kind: 'ip', ip: '10.0.0.6' }] };
  const pc3 = { id: 'pc3', type: 'pc', name: 'PC-3', status: 'active', lsPrinters: [{ name: 'HP LaserJet M404', port: '10.0.0.9', kind: 'ip', ip: '10.0.0.9' }] };
  objs.push(pc1, pc3);
  // PC-3's printer (an address no printer has) linked by hand to A: PC-1's printer of the same name stays B's
  objs[0].queues = [queueKey(pc3.lsPrinters[0], pc3)];
  assert.equal(objs[0].queues[0], 'pc-3\\hplaserjetm404');
  assert.equal(printerMatch(pc3.lsPrinters[0], pc3, objs, []).d.id, 'A');
  assert.equal(printerMatch(pc1.lsPrinters[0], pc1, objs, []).d.id, 'B', 'its address wins');
  // even a link kept by name alone (before 0.9.210) does not take what an address finds
  objs[0].queues = ['hplaserjetm404'];
  assert.equal(printerMatch(pc1.lsPrinters[0], pc1, objs, []).d.id, 'B');
  // "Floor2" on two print servers, neither found: two rows, linked one by one
  delete objs[0].queues;
  const ad = [{ name: 'Floor2', server: 'PS1', port: 'P1' }, { name: 'Floor2', server: 'PS2', port: 'P2' }];
  const rows = printerRows(objs, [], ad).filter(r => !r.d);
  assert.deepEqual(rows.filter(r => r.p.name === 'Floor2').map(r => r.p.server), ['PS1', 'PS2']);
  objs[0].queues = ['ps1\\floor2'];
  const after = printerRows(objs, [], ad);
  assert.equal(after.find(r => r.d && r.d.id === 'A').p.server, 'PS1');
  assert.ok(after.some(r => !r.d && r.p.server === 'PS2'), 'the other server\'s queue still to link');
});
