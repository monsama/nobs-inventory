/* Fields per type: a field added under Object types appears on the object page of that type, and is saved when it is left. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState } from '../../server/state.js';
import { seedBasics } from '../helpers.js';
import { until, openSetTab } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-tf-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
seedBasics(db);
const server = await new Promise(r => { const s = createApp({ db }).listen(0, '127.0.0.1', () => r(s)); });
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const p = await (async () => { const c = await browser.newContext({ viewport: { width: 1300, height: 900 } }); await c.addInitScript(() => { try { localStorage.setItem('ni-all-fields', '1'); } catch { /* none */ } }); return c.newPage(); })();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(base + '/'); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length > 0);
  // Object types: add a text field for PCs.
  await p.click('#setBtn');
  await openSetTab(p, 'types');
  await p.waitForSelector('[data-tsel]');
  await p.click(`[data-tsel=${'pc'}]`); await p.waitForSelector(`[data-tsel=${'pc'}].on`);
  await p.fill('#tfLabel', 'Asset tag');
  await p.click('#tfAdd');
  await until(p, async () => (await import('/js/01-core.js')).TYPE_FIELDS.pc?.[0]?.key === 'asset_tag');
  // A field dragged onto another takes its place: Model above Name.
  await p.evaluate(() => {
    const row = k => document.querySelector(`.tf-row[data-drag]:has([data-flab=${k}])`), dt = new DataTransfer();
    row('model').querySelector('.tf-grip').dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true }));
    row('name').dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
    row('name').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await until(p, async () => ((await import('/js/01-core.js')).FIELD_LAYOUT.pc?.order || [])[0] === 'model');
  await p.click('.tf-row[data-drag]:has([data-flab=model]) [data-fdown]');
  await until(p, async () => ((await import('/js/01-core.js')).FIELD_LAYOUT.pc?.order || [])[0] === 'name');
  // The fields are listed in the page's groups; a field moves only within its own group.
  assert.deepEqual(await p.$$eval('.tf-group', e => e.map(x => x.textContent.trim())), ['Device', 'Network', 'System', 'Purchase', 'Own fields']);
  assert.ok(await p.$eval('.tf-row[data-drag]:has([data-flab=user]) [data-fdown]', b => b.disabled), 'the last field of a group does not move down into the next');
  await p.evaluate(() => {
    const row = k => document.querySelector(`.tf-row[data-drag]:has([data-flab=${k}])`), dt = new DataTransfer();
    row('cpu').querySelector('.tf-grip').dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true, cancelable: true }));
    row('name').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await p.waitForFunction(() => /moves within its group \(System\)/.test(document.body.textContent));
  assert.equal(((await p.evaluate(async () => (await import('/js/01-core.js')).FIELD_LAYOUT.pc?.order)) || [])[0], 'name', 'not moved into another group');
  // Domains are defined once in Settings and picked from a dropdown on the PC.
  await openSetTab(p, 'domains'); await p.waitForSelector('#dmName');
  await p.fill('#dmName', 'corp.test'); await p.click('#dmAdd');
  await until(p, async () => (await import('/js/01-core.js')).DOMAINS.some(d => d.name === 'corp.test'));
  await p.click('#setClose');
  // The PC's page shows the field; a value entered there is saved when the field is left.
  await p.evaluate(async () => { const views = await import('/js/02-views.js'); views.openObj('o2'); });
  await p.waitForSelector('[data-k="custom.asset_tag"]');
  // The page shows the fields in groups, each under its heading, the own fields last.
  const groups = await p.$$eval('.form.props [data-fgroup]', e => e.map(x => x.dataset.fgroup));
  assert.equal(groups[0], 'device'); assert.equal(groups.at(-1), 'own');
  assert.ok(await p.$eval('[data-k="custom.asset_tag"]', i => { let e = i.closest('.ctlrow').previousElementSibling; while (e && !e.matches('[data-fgroup]')) e = e.previousElementSibling; return e && e.dataset.fgroup === 'own'; }), 'the own field is under Own fields');
  assert.equal(await p.$eval('#f_o2_type', e => e.tagName), 'SELECT', 'the type of an object is a dropdown');
  assert.ok(await p.$eval('#f_o2_domain', e => e.tagName === 'SELECT' && [...e.options].some(o => o.value === 'corp.test')), 'the domain is picked from the list');
  await p.fill('[data-k="custom.asset_tag"]', 'AT-42'); await p.press('[data-k="custom.asset_tag"]', 'Tab');
  for (let i = 0; i < 150 && (loadState(db).objs.find(o => o.id === 'o2').custom || {}).asset_tag !== 'AT-42'; i++) await new Promise(r => setTimeout(r, 100));
  assert.equal((loadState(db).objs.find(o => o.id === 'o2').custom || {}).asset_tag, 'AT-42', 'the value is saved when the field is left');
  // Built-in fields: a PC's Firmware is renamed BIOS and its Disks are hidden; the object page shows that.
  await p.click('#setBtn'); await openSetTab(p, 'types'); await p.waitForSelector('[data-tsel]');
  await p.click(`[data-tsel=${'pc'}]`); await p.waitForSelector(`[data-tsel=${'pc'}].on`);
  await p.fill('[data-flab="fw"]', 'BIOS'); await p.press('[data-flab="fw"]', 'Tab');
  await until(p, async () => (await import('/js/01-core.js')).FIELD_LAYOUT.pc?.labels?.fw === 'BIOS');
  await p.uncheck('[data-fhide="disk"]');
  await until(p, async () => (await import('/js/01-core.js')).FIELD_LAYOUT.pc?.hidden?.includes('disk'));
  await p.click('#setClose');
  await p.evaluate(async () => { const v = await import('/js/02-views.js'); v.openObj('o2'); });
  await p.waitForSelector('#f_o2_fw');
  assert.equal((await p.textContent('label[for="f_o2_fw"]')).trim(), 'BIOS', 'the renamed field shows its new name');
  assert.equal(await p.locator('#f_o2_disk').count(), 0, 'the hidden field is not shown');
  // A PC has CPU and Memory as its own fields; Per type notes the rows whose tick is not the whole story, lists a field
  // Lansweeper fills in that the type does not have, and a phone starts with only its MAC address of the network fields.
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); const o = c.byId('o2');
    o.cpu = 'Intel Core i5-8500'; o.feed = { sys: 'Lansweeper', ref: 'x' }; o.patch = 'KB5034441 (2026-10-01)';
    c.objs.push({ id: 'ph1', code: 'INV-9301', type: 'android', name: 'Phone 1', status: 'active', loc: o.loc, ovr: {}, feed: null, ip: '10.9.9.9', mac: 'aa:bb:cc:dd:ee:ff' });
    (await import('/js/02-views.js')).openObj('o2'); });
  await p.waitForSelector('#f_o2_cpu');
  assert.equal((await p.textContent('label[for="f_o2_cpu"]')).trim(), 'CPU', 'CPU is a PC field');
  assert.equal(await p.locator('#f_o2_ram').count(), 1, 'and Memory');
  await p.evaluate(async () => (await import('/js/02-views.js')).openObj('ph1'));
  await p.waitForSelector('#f_ph1_mac');
  assert.equal(await p.locator('#f_ph1_ip').count(), 0, 'a phone starts without its IP address');
  await p.click('#setBtn'); await openSetTab(p, 'types'); await p.waitForSelector('[data-tsel]');
  await p.click(`[data-tsel=${'pc'}]`); await p.waitForSelector(`[data-tsel=${'pc'}].on`);
  const row = k => p.locator(`.tf-row:has([data-flab="${k}"])`);
  assert.match(await row('boot').textContent(), /Only while Lansweeper is on/);
  assert.match(await row('ports').textContent(), /Only on devices with ports/);
  assert.match(await row('patch').textContent(), /From Lansweeper/, 'a field Lansweeper fills in is listed');
  await p.click(`[data-tsel=${'android'}]`); await p.waitForSelector(`[data-tsel=${'android'}].on`);
  assert.equal(await p.isChecked('[data-fhide="ip"]'), false, 'phones: IP address unticked');
  assert.equal(await p.isChecked('[data-fhide="mac"]'), true, 'phones: MAC address ticked');
  await p.check('[data-fhide="ip"]');
  await until(p, async () => { const l = (await import('/js/01-core.js')).FIELD_LAYOUT.android; return l && !l.hidden.includes('ip') && l.hidden.includes('gateway'); });
  // a type's name saved on Tab: the focus goes on to Short name, also after the form is drawn again
  await p.fill('[data-tl="android"]', 'Phone'); await p.press('[data-tl="android"]', 'Tab');
  await until(p, async () => (await import('/js/01-core.js')).TYPES.android.label === 'Phone');
  assert.equal(await p.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-ts')), 'android', 'the focus was lost');
  await p.click('#setClose');

  // a viewer can look at a type but change nothing, also after picking another type
  const s0 = loadState(db); s0.users.push({ id: 'v1', name: 'Viewer', login: 'viewer', role: 'viewer', active: true });
  const { saveState } = await import('../../server/state.js'); saveState(db, s0);
  const { setPassword } = await import('../../server/auth.js'); setPassword(db, 'v1', 'viewerpass123');
  const v = await (await browser.newContext({ viewport: { width: 1300, height: 900 } })).newPage();
  v.on('pageerror', e => errors.push(e.message));
  await v.goto(base + '/'); await v.waitForSelector('#lgUser');
  await v.fill('#lgUser', 'viewer'); await v.fill('#lgPw', 'viewerpass123'); await v.click('#lgOk');
  await v.waitForSelector('#setBtn'); await v.click('#setBtn'); await openSetTab(v, 'types'); await v.waitForSelector('[data-tsel]');
  await v.click('[data-tsel="notebook"]'); await v.waitForSelector('[data-tsel="notebook"].on');
  assert.equal(await v.isDisabled('[data-tl="notebook"]'), true, 'a viewer can rename a type');
  assert.equal(await v.locator('#tpDetail [data-fhide]:not([disabled])').count(), 0, 'a viewer can hide fields');

  assert.deepEqual(errors, [], 'page errors');
  console.log('type fields: all checks passed');
} finally { await browser.close(); await new Promise(r => server.close(r)); db.close(); }
