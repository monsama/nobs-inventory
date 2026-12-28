/* Hypervisor host, a server's fourth Kind: in the sidebar under Server, in the Kind field, and as the list's detail. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-kindhost-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const srv = (id, name, kind) => ({ id, code: 'INV-' + id, type: 'server', name, status: 'active', loc: '', ovr: {}, ...(kind ? { kind } : {}) });
saveState(db, { ...loadState(db), objs: [srv('h1', 'ESX-01', 'host'), srv('v1', 'APP-01', 'vm'), srv('p1', 'BACKUP-01', 'physical'), srv('n1', 'OLD-01')],
  rels: [{ id: 'r1', kind: 'hosted', from: 'v1', to: 'h1' }], history: {} });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const p = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length === 4);
  await p.evaluate(async () => { (await import('/js/01-core.js')).st.tab = 'cards'; (await import('/js/07-render.js')).render(); });
  // the sidebar: Server → Virtual / Hypervisor host / Physical / Not known, one each
  const sub = await p.locator('#side [data-srvkind]').allTextContents();
  assert.deepEqual(sub.map(t => t.replace(/\s+/g, '').trim()), ['Virtual1', 'Hypervisorhost1', 'Physical1', 'Notknown1']);
  await p.click('#side [data-srvkind="host"]');
  await until(p, () => document.querySelectorAll('#cards .lrow').length === 1);
  assert.match(await p.textContent('#cards .lrow'), /ESX-01/);
  // its page: the Kind field offers it
  await p.evaluate(async () => (await import('/js/02-views.js')).openObj('h1'));
  await p.waitForSelector('#f_h1_kind');
  assert.equal(await p.inputValue('#f_h1_kind'), 'host');
  assert.deepEqual(await p.locator('#f_h1_kind option').allTextContents(), ['Physical', 'Hypervisor host', 'Virtual machine']);
  assert.deepEqual(errors, [], 'page errors');
  console.log('hypervisor host: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
