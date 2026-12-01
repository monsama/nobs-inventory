/* Where a printer is, from its print queue: the location set on the print server, as published in AD (a printQueue) and
   as Lansweeper scans the server. The same way as a computer's location: a room of that name or mapped to one fills
   the printer's location, as its source's order allows; any other text is offered in Settings → Locations. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyComputers, queuesOnPrinters } from '../server/ldap-sync.js';
import { printQueueOf } from '../server/ldap.js';
import { mergeRecords, recordsFromJson } from '../server/feed.js';

const printers = () => [
  { id: 'p1', code: 'INV-1', type: 'printer', name: 'MFP-SPED', ip: '10.0.5.21', status: 'active', loc: '' },
  { id: 'p2', code: 'INV-2', type: 'printer', name: 'LABEL-AVOR', status: 'active', loc: '' },
  { id: 'srv', code: 'INV-3', type: 'server', name: 'PRINTSRV', status: 'active', loc: 'Bern / Serverraum' },
];
const state = more => ({ objs: printers(), rels: [], users: [], locs: ['Bern / Büro Spedition', 'Bern / AVOR', 'Bern / Serverraum'], sites: ['Bern'], history: {}, ...more });
const queue = (name, port, location) => ({ name, server: 'PRINTSRV', port, driver: '', location });

test('a printQueue of AD is read by its name, server, port, driver and location', () => {
  const q = printQueueOf({ printername: ['MFP Spedition'], servername: ['printsrv.corp.example'], portname: ['IP_10.0.5.21'], drivername: ['KONICA'], location: ['Büro Spedition'] });
  assert.deepEqual(q, { name: 'MFP Spedition', server: 'printsrv', port: 'IP_10.0.5.21', driver: 'KONICA', location: 'Büro Spedition' });
});

test('AD: a queue is matched to its printer by the port, else by the name; its location fills a room and is kept on the printer', () => {
  const s = state({ locMap: { 'Büro Spedition': 'Bern / Büro Spedition' } });
  const qs = [queue('MFP Spedition', 'IP_10.0.5.21', 'Büro Spedition'), queue('LABEL-AVOR', 'label-avor.corp.example', 'Werkhalle Ost'), queue('Microsoft Print to PDF', 'PORTPROMPT:', 'x')];
  assert.equal(queuesOnPrinters(s, qs).size, 2, 'by address and by host name; the PDF printer is none');
  applyComputers(s, [], new Date(), qs);
  const [p1, p2] = s.objs;
  assert.equal(p1.loc, 'Bern / Büro Spedition', 'mapped text: the room');
  assert.deepEqual(p1.adQueue, { name: 'MFP Spedition', server: 'PRINTSRV', location: 'Büro Spedition' });
  assert.equal(p1.src.loc, 'ad');
  assert.equal(p2.loc, '', 'a text naming no room fills nothing');
  assert.equal(p2.adQueue.location, 'Werkhalle Ost', 'kept, to be offered in Settings → Locations');
  // the location set on the server changes: the printer follows; a location set by hand stays
  applyComputers(s, [], new Date(), [queue('MFP Spedition', 'IP_10.0.5.21', 'AVOR'), queue('LABEL-AVOR', 'label-avor.corp.example', 'AVOR')].map(q => ({ ...q, location: q.location })));
  assert.equal(s.objs[0].loc, 'Bern / Büro Spedition', 'AVOR names no room ("Bern / AVOR" is the room): nothing changes');
  applyComputers(s, [], new Date(), [queue('MFP Spedition', 'IP_10.0.5.21', 'Bern / AVOR')]);
  assert.equal(s.objs[0].loc, 'Bern / AVOR');
  s.objs[0].loc = 'Bern / Serverraum'; s.objs[0].pick = { loc: 'hand' };
  applyComputers(s, [], new Date(), [queue('MFP Spedition', 'IP_10.0.5.21', 'Bern / Büro Spedition')]);
  assert.equal(s.objs[0].loc, 'Bern / Serverraum', 'set by hand: never replaced');
  // the queue gone from AD: its note goes; a read that failed (null) leaves it
  applyComputers(s, [], new Date(), null);
  assert.ok(s.objs[0].adQueue);
  applyComputers(s, [], new Date(), []);
  assert.equal(s.objs[0].adQueue, undefined);
});

test('with "Rooms from AD\'s location" on, a queue\'s text makes a room as a computer\'s does', () => {
  const s = state({ adLocAuto: 'Bern' });
  applyComputers(s, [], new Date(), [queue('LABEL-AVOR', 'label-avor.corp.example', 'Werkhalle Ost')]);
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
  applyComputers(s, [], new Date(), [queue('MFP Spedition', 'IP_10.0.5.21', 'Bern / Büro Spedition')]);
  assert.equal(s.objs[0].loc, 'Bern / Büro Spedition', 'AD first: it replaces Lansweeper\'s');
  assert.equal(s.objs[1].loc, 'Bern / AVOR', 'no queue in AD: Lansweeper\'s stays');
});

test('a queue linked to its printer by hand: found whatever its port says, also by the syncs, and listed once', async () => {
  const { printerMatch, printerRows } = await import('../public/js/printers.js');
  const s = state({ locMap: { 'Packmittel AP Fuhr': 'Bern / AVOR' } });
  // a port with a name of its own: no address, no host the printer has; nothing found …
  const q = queue('Drucker Fuhr', 'Fuhr_Port', 'Packmittel AP Fuhr');
  applyComputers(s, [], new Date(), [q]);
  assert.equal(s.objs[1].loc, '');
  const rows0 = printerRows(s.objs, s.rels, s.adPrintQueues);
  assert.ok(rows0.some(r => !r.d && r.p.name === 'Drucker Fuhr' && r.p.location === 'Packmittel AP Fuhr'), 'listed as a queue without a printer');
  // … linked by hand to LABEL-AVOR: found, by the link
  s.objs[1].queues = ['druckerfuhr'];
  assert.equal(printerMatch({ name: 'Drucker Fuhr', port: 'Fuhr_Port', kind: 'net', host: 'fuhr_port' }, null, s.objs, s.rels).by, 'link');
  assert.equal(printerMatch({ name: '\\\\PRINTSRV\\Drucker Fuhr', port: '', kind: 'share', host: 'printsrv', share: 'Drucker Fuhr' }, null, s.objs, s.rels).d, s.objs[1], 'shared to a computer: the same');
  applyComputers(s, [], new Date(), [q]);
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
  applyComputers(s, [], new Date(), qs);
  assert.equal(s.objs[0].loc, 'Bern / Büro Spedition');
  assert.equal(s.objs[0].adQueue.name, 'MFP Spedition Farbe');
  assert.equal(printerRows(s.objs, s.rels, s.adPrintQueues).filter(r => r.d === s.objs[0]).length, 1, 'one row for the printer');
  // by hand: two queues with ports of their own, both linked to LABEL-AVOR
  const own = [queue('Etiketten gross', 'Port_A', ''), queue('Etiketten klein', 'Port_B', 'Bern / AVOR')];
  s.objs[1].queues = ['etikettengross', 'etikettenklein'];
  applyComputers(s, [], new Date(), own);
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
  assert.deepEqual(u.queues, ['MFP Spedition', 'MFP-SPED', 'MFP Spedition Farbe']);
  assert.equal(adQueueOf(s.objs[0], [{ name: 'MFP Spedition', server: 'PRINTSRV', port: 'X', location: 'Büro Spedition' }]).location, 'Büro Spedition');
  s.objs[0].adQueue = { name: 'Q', location: 'Kept' };
  assert.equal(adQueueOf(s.objs[0], []).location, 'Kept', 'what the sync put on it comes first');
});
