/* A server shows its AD, Entra and Defender marks in the list as a PC does; Intune's place stays empty unless it is managed there. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-dirsrv-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const srv = (id, name, kind) => ({ id, code: 'INV-' + id, type: 'server', name, status: 'active', loc: '', ovr: {}, ...(kind ? { kind } : {}) });
saveState(db, { ...loadState(db), objs: [{ ...srv('d1', 'DC-01', 'vm'), inAd: true }, srv('h1', 'HV-01', 'host'), srv('f1', 'SRV-PHYS', 'physical'), { id: 'p', code: 'INV-p', type: 'pc', name: 'PC-01', status: 'active', loc: '', ovr: {}, inAd: true }], rels: [], history: {} });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const p = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length === 4);
  await p.evaluate(async () => { localStorage.setItem('ni-card-join', '1'); location.reload(); });
  await p.waitForSelector('#cards .lrow');
  const marks = name => p.locator('#cards .lrow', { hasText: name }).locator('.c-dir .jb');
  assert.equal(await marks('DC-01').count(), 2, 'AD and Entra, no empty Intune place');
  assert.match(await marks('DC-01').first().getAttribute('class'), /(^| )on ad( |$)/, 'AD: joined');
  assert.equal(await p.locator('#cards .lrow', { hasText: 'DC-01' }).locator('.jb b[data-k="IN"]').count(), 0, 'no Intune mark (and no gap) for a server');
  // in line with a PC's marks: AD and Entra in the same places
  const x = async (name, i) => (await marks(name).nth(i).boundingBox()).x;
  assert.equal(Math.round(await x('DC-01', 0)), Math.round(await x('PC-01', 0)));
  assert.equal(Math.round(await x('DC-01', 1)), Math.round(await x('PC-01', 1)));
  // no code squeezed to a sliver after the name (it showed as a colon or a 1 before the IP)
  assert.equal(await p.locator('#cards .lrow .c-nl > .code').first().isVisible(), false, 'no code after the name in the List');
  // a virtual machine: an icon in Notes, beside In stock and the others; the Detail column has no "Virtual ·"
  { const r = p.locator('#cards .lrow', { hasText: 'DC-01' });
    assert.equal(await r.locator('.c-st .st-ico.virt').getAttribute('aria-label'), 'Virtual machine');
    assert.doesNotMatch(await r.locator('.c-det').textContent(), /Virtual ·/); }
  // its tip says why: the reason in its history, and the model and Lansweeper type it has
  assert.equal(await p.evaluate(async () => { const [c, v] = await Promise.all([import('/js/01-core.js'), import('/js/views-cards.js')]);
    c.HISTORY.zz = [{ t: '2026-12-28', msg: 'Kind set to Virtual machine (the type rules call it virtual: model Virtual Machine)' }];
    const w = v.virtualWhy({ id: 'zz', model: 'Virtual Machine', feed: { assetType: 'Windows' } }); delete c.HISTORY.zz; return w; }),
    'Virtual machine · the type rules call it virtual: model Virtual Machine · model Virtual Machine, Lansweeper type Windows');
  // a hypervisor host and a physical server have theirs, in the same colour; a PC none
  for (const [name, label] of [['HV-01', 'Hypervisor host'], ['SRV-PHYS', 'Physical server']])
    assert.equal(await p.locator('#cards .lrow', { hasText: name }).locator('.c-st .st-ico.virt').getAttribute('aria-label'), label);
  assert.equal(await p.locator('#cards .lrow', { hasText: 'PC-01' }).locator('.c-st .st-ico.virt').count(), 0);
  // compact rows: the round type icon stays clear of the row's lines
  await p.evaluate(() => document.body.classList.add('dense'));
  { const row = await p.locator('#cards .lrow').first().boundingBox(), ico = await p.locator('#cards .lrow .c-ico .tico').first().boundingBox();
    assert.ok(ico.y >= row.y + 3 && ico.y + ico.height <= row.y + row.height - 3, `icon clear of the lines: ${JSON.stringify([row, ico])}`); }
  if (process.env.SHOT_DIR) await p.screenshot({ path: process.env.SHOT_DIR + '/dense.png', clip: { x: 250, y: 120, width: 700, height: 140 } });
  await p.evaluate(() => document.body.classList.remove('dense'));
  if (process.env.SHOT_DIR) await p.screenshot({ path: process.env.SHOT_DIR + '/dir-server.png', clip: { x: 250, y: 120, width: 1150, height: 200 } });
  assert.deepEqual(errors, [], 'page errors');
  console.log('server directory marks: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
