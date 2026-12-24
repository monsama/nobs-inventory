/* Printers on a device page: a computer lists the printers Lansweeper found on it (only real ones), each linked to its
   printer device where one is found; a USB printer is added as a device attached to the computer in one click; a
   printer lists the computers that use it. Devices → Print queues: every queue, one row each (the print server's own,
   its share on the computers and AD's entry are one), with its printer, location and comment; the computers using it
   in a card; a queue linked to its printer by hand or added as one. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until, storedBy } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-prn-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
saveState(db, { ...loadState(db), locs: ['HQ / Floor 2'],
  adPrintQueues: [{ name: 'Drucker Fuhr', server: 'PRINTSRV', port: 'Fuhr_Port', location: 'Packmittel AP Fuhr' }],
  objs: [
    { id: 'pc', code: 'INV-1', type: 'pc', name: 'PC-1', status: 'active', loc: 'HQ / Floor 2', feed: { sys: 'Lansweeper', ref: '1' },
      lsPrinters: [{ name: 'Floor 2 MFP', port: 'IP_10.0.0.9', kind: 'ip', ip: '10.0.0.9', driver: 'Universal PCL6' }, { name: 'Desk label printer', port: 'USB001', kind: 'usb', driver: 'Label 4' }, { name: 'Plotter', port: 'WSD-1', kind: 'net' }] },
    { id: 'p3', code: 'INV-3', type: 'printer', name: 'ET788C77A68F42', ip: '10.0.0.24', status: 'active', feed: null },
    { id: 'p2', code: 'INV-2', type: 'printer', name: 'PRN-2OG', ip: '10.0.0.9', status: 'active', feed: null, adQueue: { name: 'Floor 2 MFP', server: 'PRINTSRV', location: 'Printer corner 2nd floor' } },
    /* the print server, with its queue of PRN-2OG (and the comment set there), and a computer printing to its share */
    { id: 'srv', code: 'INV-4', type: 'server', name: 'PRINTSRV', os: 'Windows Server 2022 Standard', status: 'active', feed: { sys: 'Lansweeper', ref: '4' },
      lsPrinters: [{ name: 'Colour A3', port: 'IP_10.0.0.9', kind: 'ip', ip: '10.0.0.9', driver: 'Universal PCL6', location: 'Printer corner 2nd floor', comment: 'Colour, A3, tray 2 labels' }] },
    { id: 'pc2', code: 'INV-5', type: 'notebook', name: 'NB-7', user: 'Anna Muster', status: 'active', feed: { sys: 'Lansweeper', ref: '5' },
      lsPrinters: [{ name: '\\\\PRINTSRV\\Colour A3', port: '', kind: 'share', host: 'printsrv', share: 'Colour A3' }] },
  ],
  rels: [], history: {} });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
const shots = process.env.NI_SHOTS;
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-list-view', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ } });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length > 0);
  await p.evaluate(async () => (await import('/js/02-views.js')).openObj('pc'));
  await p.waitForSelector('table.prn-table');
  const rows = () => p.$$eval('table.prn-table tbody tr', trs => trs.map(tr => [...tr.cells].map(c => c.textContent.replace(/\s+/g, ' ').trim())));
  let r = await rows();
  assert.deepEqual(r.map(x => x[1]), ['Network', 'USB', 'Network']);
  assert.equal(r[0][3], 'PRN-2OG', 'the network printer is not matched by its address');
  assert.equal(r[2][3], 'Add as device', 'a network printer not in the inventory can be added too');
  // the USB printer: added as a device, attached to the computer, in its room
  await p.click('[data-prnadd="1"]');
  await storedBy(() => loadState(db), s => s.objs.some(o => o.type === 'printer' && o.name === 'Desk label printer'));
  const s = loadState(db), d = s.objs.find(o => o.name === 'Desk label printer');
  assert.deepEqual([d.model, d.loc], ['Label 4', 'HQ / Floor 2']);
  assert.ok(s.rels.some(x => x.from === d.id && x.to === 'pc' && x.kind === 'attached'), 'not attached to the computer');
  await until(p, () => /Desk label printer/.test(document.querySelectorAll('table.prn-table tbody tr')[1].cells[3].textContent));
  // the printer's page: the computers that use it
  await p.click('table.prn-table a[data-open="p2"]');
  await p.waitForSelector('table.prn-table');
  r = await rows();
  assert.deepEqual(r.map(x => x[0]).sort(), ['NB-7', 'PC-1', 'PRINTSRV']);
  // Devices, printers shown (Network → Printers before 0.9.209: a link to it lands here)
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'prn'; (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('#cards .lrow');
  assert.deepEqual(await p.evaluate(async () => { const c = await import('/js/01-core.js'); return [c.st.tab, c.st.type]; }), ['cards', 'printer']);
  const row = id => p.locator(`#cards .lrow[data-open="${id}"]`);
  //    a printer's row: how many computers use it; resting on it shows them in a card, with how each prints and its queues
  assert.match(await row('p2').locator('[data-prnusers]').textContent(), /^3 computers$/);
  assert.equal(await row('p2').locator('[data-prnusers]').getAttribute('aria-label'), 'Used by 3 computers');
  await row('p2').locator('[data-prnusers]').hover();
  await p.waitForSelector('#usedByPop');
  assert.match(await p.textContent('#usedByPop .ub-hdr'), /PRN-2OG: used by 3 computers.*Print queues: Floor 2 MFP, Colour A3/s);
  assert.deepEqual(await p.$$eval('#usedByPop .ub-name', l => l.map(x => x.textContent).sort()), ['NB-7', 'PC-1', 'PRINTSRV']);
  assert.match(await p.textContent('#usedByPop'), /\\\\printsrv\\Colour A3/, 'how NB-7 prints to it: the share');
  assert.match(await p.textContent('#usedByPop'), /Anna Muster/, 'with the user');
  assert.match(await p.textContent('#usedByPop .ub-foot'), /Show them in the Table/);
  assert.match(await p.textContent('#usedByPop'), /PRINTSRV\s*Print server \(queue Colour A3\)/, 'the print server is said to be one');
  { const b = await p.$eval('#usedByPop', e => { const r = e.getBoundingClientRect(); return [r.left, r.right, innerWidth, r.top, r.bottom, innerHeight]; });
    assert.ok(b[0] >= 8 && b[1] <= b[2] - 8 && b[3] >= 0 && b[4] <= b[5], `the card is not in the window: ${b}`); }
  if (shots) await p.screenshot({ path: path.join(shots, 'printers-used-by.png') });
  await p.mouse.move(5, 5);
  await until(p, () => !document.getElementById('usedByPop'));
  //    its print queues: a chip with how many, a card with each (server, location, comment, how it was found); a click
  //    opens Print queues with the printer's queues
  assert.equal(await row('p2').locator('.chip-q').textContent(), '2 queues');
  assert.equal(await row('p2').locator('.chip-q').getAttribute('aria-label'), '2 queues: show the print queues in Print queues');
  await row('p2').locator('.chip-q').hover(); await p.waitForSelector('#usedByPop');
  assert.match(await p.textContent('#usedByPop .ub-hdr'), /PRN-2OG: 2 print queues/);
  assert.deepEqual(await p.$$eval('#usedByPop .ub-name', l => l.map(x => x.textContent)), ['Colour A3', 'Floor 2 MFP']);
  const qc = await p.textContent('#usedByPop');
  for (const t of ['All matched by IP address 10.0.0.9', 'on PRINTSRV', 'Location: Printer corner 2nd floor', 'Colour, A3, tray 2 labels', '1 computer prints to it']) assert.ok(qc.includes(t), `the queue card lacks ${t}: ${qc}`);
  assert.equal(await p.locator('#usedByPop [data-ubi="0"]').getAttribute('aria-label'), 'Colour A3 on PRINTSRV - show in Print queues');
  await p.keyboard.press('Escape'); await p.mouse.move(5, 5);
  await until(p, () => !document.getElementById('usedByPop'));
  await row('p2').locator('.chip-q').click();
  await until(p, async () => { const c = await import('/js/01-core.js'); return c.st.tab === 'queues' && c.st.qOnly && c.st.qOnly.label === 'Queues of PRN-2OG' && c.st.q === ''; });
  assert.match(await p.textContent('#toolbar .q-only'), /Queues of PRN-2OG/);
  await p.waitForSelector('table.q-table');
  assert.equal(await p.locator('table.q-table tbody tr').count(), 2, 'its two queues');
  //    back to the List: its own search (none) and the Printer filter are as they were
  await p.click('#toolbar [data-vsw="cards"]');
  await p.waitForSelector('#cards .lrow');
  assert.deepEqual(await p.evaluate(async () => { const c = await import('/js/01-core.js'); return [c.st.q, c.st.type]; }), ['', 'printer']);
  assert.match(await row('p2').locator('.c-lsrc').textContent(), /Queue location: Printer corner 2nd floor/);
  //    the text is offered in Settings → Locations, as AD's are
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.setTab = 'locations'; (await import('/js/04-settings.js')).openSettings(); });
  await p.waitForSelector('#adLocs select[aria-label="Use Printer corner 2nd floor as"]');
  await p.evaluate(async () => (await import('/js/19-modal.js')).closeModal());
  //    above the printers: one line, how many queues no printer here stands for (the WSD plotter, the queue in AD with a
  //    port of its own); it leads to Devices → Print queues, showing them
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'cards'; c.st.type = 'printer'; (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('#prnNotice');
  assert.match(await p.textContent('#prnNotice'), /2 print queues not linked to a printer/);
  assert.equal(await p.locator('#toolbar .vswitch [data-vsw="queues"]').count(), 1, 'Print queues is a view of Devices');
  await p.click('#prnNoticeGo');
  await p.waitForSelector('table.q-table');
  assert.deepEqual(await p.evaluate(async () => { const c = await import('/js/01-core.js'); return [c.st.tab, c.st.qShow]; }), ['queues', 'open']);
  assert.match(await p.textContent('#tabsbar .tab.active'), /Devices/);
  const qrows = () => p.$$eval('table.q-table tbody tr', trs => trs.map(tr => tr.cells[0].querySelector('.mono').textContent.trim()));
  const qrow = t => p.locator('table.q-table tbody tr', { hasText: t });
  assert.deepEqual(await qrows(), ['Drucker Fuhr', 'Plotter']);
  assert.match(await qrow('Drucker Fuhr').textContent(), /Packmittel AP Fuhr/);
  assert.match(await qrow('Drucker Fuhr').textContent(), /No computer \(AD only\)/, 'no computer uses it');
  assert.equal(await qrow('Drucker Fuhr').locator('[data-qadd]').count(), 1, 'no computer uses it: added from the queue all the same');
  assert.equal(await qrow('Drucker Fuhr').locator('button[data-qlink]').isDisabled(), true, 'Link waits for a printer to be chosen');
  { const g = await p.evaluate(() => { const tr = [...document.querySelectorAll('table.q-table tbody tr')].find(t => /Plotter/.test(t.cells[0].textContent));
      const a = tr.querySelector('[data-qadd]').getBoundingClientRect(), sl = tr.querySelector('[data-qpick]').getBoundingClientRect(); return sl.left - a.right; });
    assert.ok(g >= 8, `Add as device and the choice touch: ${g}px`); }
  //    linked by hand: it leaves the queues not linked, the printer shows its queue's location
  /* choosing alone links nothing (the arrow keys change a closed choice); Link does */
  await qrow('Drucker Fuhr').locator('select[data-qpick]').selectOption('p3');
  await p.waitForTimeout(300);
  assert.ok(!(loadState(db).objs.find(o => o.id === 'p3').queues), 'linked by the choice alone');
  await qrow('Drucker Fuhr').locator('button[data-qlink]').click();
  await storedBy(() => loadState(db), st => (st.objs.find(o => o.id === 'p3').queues || []).includes('printsrv\\druckerfuhr'));
  await until(p, () => document.querySelectorAll('table.q-table tbody tr').length === 1);
  //    all the queues: the print server's queue is one row (its share on NB-7 and its own entry), with its comment
  await p.selectOption('#qShow', '');
  await until(p, () => document.querySelectorAll('table.q-table tbody tr').length === 5);
  assert.deepEqual(await qrows(), ['Colour A3', 'Desk label printer', 'Drucker Fuhr', 'Floor 2 MFP', 'Plotter']);
  const a3 = await qrow('Colour A3').textContent();
  for (const t of ['PRN-2OG', 'by its address', 'on PRINTSRV', '10.0.0.9', 'Printer corner 2nd floor', 'Colour, A3, tray 2 labels', '1 computer']) assert.ok(a3.includes(t), `the print server's queue lacks ${t}: ${a3}`);
  assert.match(await qrow('Drucker Fuhr').textContent(), /ET788C77A68F42\s*linked by hand/);
  assert.equal(await qrow('Drucker Fuhr').locator('[data-qunlink]').count(), 1, 'a link by hand can be undone here');
  //    Where: on a print server, or set up on a computer alone
  await p.selectOption('#qWhere', 'server');
  await until(p, () => document.querySelectorAll('table.q-table tbody tr').length === 2);
  assert.deepEqual(await qrows(), ['Colour A3', 'Drucker Fuhr']);
  await p.selectOption('#qWhere', 'pc');
  await until(p, () => document.querySelectorAll('table.q-table tbody tr').length === 3);
  await p.selectOption('#qWhere', '');
  //    the search box narrows the queues too (by name, comment, location, computer)
  await p.fill('#search', 'tray 2'); await until(p, () => document.querySelectorAll('table.q-table tbody tr').length === 1);
  await p.fill('#search', ''); await p.locator('#search').press('Escape');
  await until(p, () => document.querySelectorAll('table.q-table tbody tr').length === 5);
  //    its computers in the card, beside the button (the rows under it stay free); a click shows them in the Table
  await qrow('Colour A3').locator('[data-usedby]').hover();
  await p.waitForSelector('#usedByPop');
  assert.match(await p.textContent('#usedByPop'), /NB-7.*Anna Muster.*\\\\printsrv\\Colour A3/s);
  { const [b, c] = await p.evaluate(() => [document.querySelector('table.q-table [data-usedby]').getBoundingClientRect(), document.getElementById('usedByPop').getBoundingClientRect()].map(r => [r.left, r.right]));
    assert.ok(c[0] >= b[1] || c[1] <= b[0], `the card is beside its button: ${b} ${c}`); }
  if (shots) await p.screenshot({ path: path.join(shots, 'print-queues.png') });
  await p.keyboard.press('Escape');
  await until(p, () => !document.getElementById('usedByPop'));
  await qrow('Colour A3').locator('[data-usedby]').click();
  await until(p, async () => (await import('/js/01-core.js')).st.tab === 'table');
  assert.match(await p.textContent('#fbar'), /Computers using the print queue Colour A3/);
  //    the printer's page: its queues (linked by hand, with Unlink), where its location comes from
  await p.evaluate(async () => (await import('/js/02-views.js')).openObj('p3'));
  await p.waitForSelector('#prnQueues');
  assert.match(await p.textContent('#prnQueues'), /Drucker Fuhr\s*Linked by hand/);
  assert.match(await p.textContent('#prnQueues'), /Location on the print server: Packmittel AP Fuhr \(AD, Drucker Fuhr on PRINTSRV\)/);
  await p.click('#prnQueues [data-qunlink]');
  await storedBy(() => loadState(db), st => !st.objs.find(o => o.id === 'p3').queues);
  //    and linked again from the printer's page, a queue that is this printer
  await p.waitForSelector('#qLinkHere');
  await p.selectOption('#qLinkHere', { label: 'Drucker Fuhr on PRINTSRV · Packmittel AP Fuhr' });
  await p.click('#qLinkHereGo');
  await storedBy(() => loadState(db), st => (st.objs.find(o => o.id === 'p3').queues || []).includes('printsrv\\druckerfuhr'));
  //    PRN-2OG's page: its queues with the comment of the print server's
  await p.evaluate(async () => (await import('/js/02-views.js')).openObj('p2'));
  await p.waitForSelector('#prnQueues');
  assert.match(await p.textContent('#prnQueues'), /Colour A3\s*Colour, A3, tray 2 labels/);
  //    the plotter added from Print queues: a network printer, attached to nobody, linked to its queue; then every queue
  //    has its printer, and the line above the printers goes
  await p.evaluate(async () => (await import('/js/printer-queues.js')).openUnlinked());
  await p.waitForSelector('table.q-table');
  await qrow('Plotter').locator('[data-qadd]').click();
  await storedBy(() => loadState(db), s => s.objs.some(o => o.type === 'printer' && o.name === 'Plotter'));
  const pl = loadState(db).objs.find(o => o.name === 'Plotter');
  assert.ok(!loadState(db).rels.some(x => x.from === pl.id), 'a network printer is attached to nobody');
  assert.deepEqual(pl.queues, ['pc-1\\plotter'], 'linked to its queue, so it is found for sure');
  await until(p, () => /Every print queue is linked to a printer/.test(document.querySelector('table.q-table tbody').textContent));
  await p.evaluate(async () => { (await import('/js/02-views.js')).resetFilters(); const c = await import('/js/01-core.js'); c.st.tab = 'cards'; c.st.type = 'printer'; (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('#cards .lrow');
  assert.equal(await p.locator('#prnNotice').count(), 0);
  //    the computers using a printer: a click shows them in the Table, as before the card (its foot says so)
  await row('p2').locator('[data-prnusers]').click();
  await until(p, async () => (await import('/js/01-core.js')).st.tab === 'table');
  assert.match(await p.textContent('#fbar'), /Computers using PRN-2OG/);
  assert.deepEqual(errors, [], 'page errors');
  console.log('printers: all checks passed');
} finally { await browser.close(); await new Promise(r => server.close(r)); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
