/* Browser test of round 197: a viewer gets no Edit or × on port groups; a port's description saved on the device page's
   Ports tab leaves the page saved; Enter on a tab of the views bar does what a click does; Undo of a hand-out to a new
   person takes that person away again; the printers of the inventory are listed before Lansweeper sends any. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until, storedBy } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-r197-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const d = (id, type, name, more) => ({ id, code: 'INV-' + id, type, name, status: 'active', loc: 'Zürich / IT', ovr: {}, serial: 'S-' + id, model: 'M', ...more });
const s0 = loadState(db);
saveState(db, { ...s0, locs: ['Zürich / IT'], history: {},
  users: [...s0.users, { id: 'v1', name: 'Vera', login: 'vera', role: 'viewer', active: true, source: 'manual', groups: [] }],
  objs: [d('core', 'switch', 'SW-CORE', { ports: 24, portGroups: [{ name: 'Uplinks', from: 23, to: 24 }] }), d('pc', 'pc', 'PC-SPARE', { status: 'stock' }), d('prn', 'printer', 'PRN-1')], rels: [] });
const stored = check => storedBy(() => loadState(db), check);
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
const open = async (login, pw) => {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-list-view', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ } });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(base); await p.waitForSelector('#lgUser'); await p.fill('#lgUser', login); await p.fill('#lgPw', pw); await p.click('#lgOk'); await p.waitForSelector('#cards .lrow');
  return p;
};
try {
  const login = await fetch(base + 'api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: 'admin', password: 'adminpass123' }) });
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  assert.equal((await fetch(base + 'api/users/v1/password', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ password: 'viewerpass123' }) })).status, 200);
  const p = await open('admin', 'adminpass123');

  // 1. a port's description saved on the Ports tab: the page stays saved
  await p.evaluate(async () => (await import('/js/views-ports.js')).openPorts('core', 3)); await p.waitForSelector('#pnDesc');
  await p.fill('#pnDesc', 'Printer 3rd floor'); await p.press('#pnDesc', 'Tab');
  await stored(st => (st.objs.find(o => o.id === 'core').portNotes || {})[3] === 'Printer 3rd floor');
  assert.notEqual((await p.textContent('#objSaved')).trim(), 'Not saved yet');
  assert.equal(await p.isHidden('#saveBtn'), true);

  // 2. Enter on a tab of the views bar does what a click does: from the switch's page, Network opens its ports
  await p.focus('#tabsbar [data-tab=net]'); await p.keyboard.press('Enter');
  await until(p, () => document.querySelector('#portsDevice')?.value === 'core');

  // 3. the printers of the inventory are listed, before Lansweeper sends any
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'prn'; (await import('/js/07-render.js')).view(); });
  await p.waitForSelector('#view [data-open="prn"]');

  // 4. Undo of a hand-out to a new person takes the person away again
  await p.evaluate(async () => (await import('/js/27-handout.js')).handOutModal(['pc'])); await p.waitForSelector('#hoQ');
  await p.fill('#hoQ', 'Zelda Neu'); await p.click('#hoList [data-honew]'); await p.click('#hoOk');
  await stored(st => st.users.some(u => u.name === 'Zelda Neu') && st.objs.find(o => o.id === 'pc').status === 'active');
  await p.click('#toast .t-undo');
  await stored(st => !st.users.some(u => u.name === 'Zelda Neu') && st.objs.find(o => o.id === 'pc').status === 'stock');

  // 5. a viewer: no Edit or × on port groups, in Network → Ports and on the Ports tab
  const v = await open('vera', 'viewerpass123');
  await v.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'net'; c.st.portsDevice = 'core'; (await import('/js/07-render.js')).view(); });
  await v.waitForSelector('#view .port');
  assert.equal(await v.$$eval('[data-delgroup], [data-editgroup]', b => b.length), 0);
  await v.evaluate(async () => (await import('/js/views-ports.js')).openPorts('core')); await v.waitForSelector('#objPorts .port');
  assert.equal(await v.$$eval('#objPorts [data-delgroup], #objPorts [data-editgroup]', b => b.length), 0);

  assert.deepEqual(errors, []);
  console.log('round 197: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
