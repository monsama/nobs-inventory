/* Printers on a device page: a computer lists the printers Lansweeper found on it (only real ones), each linked to its
   printer device where one is found; a USB printer is added as a device attached to the computer in one click; a
   printer lists the computers that use it. */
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
  ],
  rels: [], history: {} });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); } catch { /* none */ } });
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
  assert.deepEqual(r.map(x => x[0]), ['PC-1']);
  // Devices, printers shown (Network → Printers before 0.9.209: a link to it lands here)
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'prn'; (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('#cards .lrow');
  assert.deepEqual(await p.evaluate(async () => { const c = await import('/js/01-core.js'); return [c.st.tab, c.st.type]; }), ['cards', 'printer']);
  const row = id => p.locator(`#cards .lrow[data-open="${id}"]`);
  //    a printer's row: how many computers use it (its queues in the tooltip); where its queue on the print server says it is
  assert.match(await row('p2').locator('[data-prnusers]').textContent(), /Used by 1 computer/);
  assert.match(await row('p2').locator('[data-prnusers]').getAttribute('title'), /Floor 2 MFP/);
  assert.match(await row('p2').locator('.c-lsrc').textContent(), /Queue location: Printer corner 2nd floor/);
  //    the text is offered in Settings → Locations, as AD's are
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.setTab = 'locations'; (await import('/js/04-settings.js')).openSettings(); });
  await p.waitForSelector('#adLocs select[aria-label="Use Printer corner 2nd floor as"]');
  await p.evaluate(async () => (await import('/js/19-modal.js')).closeModal());
  //    above the list: what no printer here stands for (the WSD plotter, the queue in AD with a port of its own), folded
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'cards'; c.st.type = 'printer'; (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('#prnNotice');
  assert.match(await p.textContent('#prnNotice summary'), /2 print queues not linked to a printer/);
  assert.equal(await p.isVisible('#prnNotice table'), false, 'folded at first');
  await p.click('#prnNotice summary');
  const nrow = t => p.locator('#prnNotice tbody tr', { hasText: t });
  assert.match(await nrow('Drucker Fuhr').textContent(), /Packmittel AP Fuhr/);
  assert.equal(await nrow('Drucker Fuhr').locator('[data-qadd]').count(), 1, 'no computer uses it: added from the queue all the same');
  assert.equal(await nrow('Drucker Fuhr').locator('button[data-qlink]').isDisabled(), true, 'Link waits for a printer to be chosen');
  { const g = await p.evaluate(() => { const tr = [...document.querySelectorAll('#prnNotice tbody tr')].find(t => /Plotter/.test(t.cells[0].textContent));
      const a = tr.querySelector('[data-qadd]').getBoundingClientRect(), sl = tr.querySelector('[data-qpick]').getBoundingClientRect(); return sl.left - a.right; });
    assert.ok(g >= 8, `Add as device and the choice touch: ${g}px`); }
  //    linked by hand: it leaves the notice, the printer shows its queue's location; the notice stays open while open
  /* choosing alone links nothing (the arrow keys change a closed choice); Link does */
  await nrow('Drucker Fuhr').locator('select[data-qpick]').selectOption('p3');
  await p.waitForTimeout(300);
  assert.ok(!(loadState(db).objs.find(o => o.id === 'p3').queues), 'linked by the choice alone');
  await nrow('Drucker Fuhr').locator('button[data-qlink]').click();
  await storedBy(() => loadState(db), st => (st.objs.find(o => o.id === 'p3').queues || []).includes('printsrv\\druckerfuhr'));
  await until(p, () => /1 print queue not linked/.test(document.querySelector('#prnNotice summary').textContent) && document.querySelector('#prnNotice').open);
  assert.match(await row('p3').locator('.c-lsrc').textContent(), /Queue location: Packmittel AP Fuhr/);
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
  //    the plotter added from the notice: a network printer, attached to nobody; the notice goes when nothing is left
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'cards'; c.st.type = 'printer'; (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('#prnNotice[open]');
  await nrow('Plotter').locator('[data-qadd]').click();
  await storedBy(() => loadState(db), s => s.objs.some(o => o.type === 'printer' && o.name === 'Plotter'));
  const pl = loadState(db).objs.find(o => o.name === 'Plotter');
  assert.ok(!loadState(db).rels.some(x => x.from === pl.id), 'a network printer is attached to nobody');
  await until(p, () => !document.getElementById('prnNotice'));
  //    Overview → Data quality says nothing now; the computers using a printer open in the Table
  await row('p2').locator('[data-prnusers]').click();
  await until(p, async () => (await import('/js/01-core.js')).st.tab === 'table');
  assert.match(await p.textContent('#fbar'), /Computers using PRN-2OG/);
  assert.deepEqual(errors, [], 'page errors');
  console.log('printers: all checks passed');
} finally { await browser.close(); await new Promise(r => server.close(r)); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
