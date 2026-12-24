/* Browser test of Settings on a fresh server: every tab draws, and the admin can clear the inventory. */
import { chromium } from 'playwright';
import { until, openSetTab } from './until.mjs';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-settings-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const app = createApp({ db });
const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
await context.addInitScript(() => { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-list-view', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); });
const page = await context.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
try {
  await page.goto(base + '/'); await page.waitForSelector('#lgUser');
  await page.fill('#lgUser', 'admin'); await page.fill('#lgPw', 'adminpass123'); await page.click('#lgOk');
  await page.waitForFunction(() => /Admin/.test(document.querySelector('#whoBtn').textContent));
  await page.click('#setBtn');
  for (const tab of ['feed', 'directory', 'entra', 'locations', 'types', 'users', 'maintenance', 'log', 'about']) {
    await openSetTab(page, tab); await page.waitForTimeout(120);
    const len = (await page.locator('#setPane').innerHTML()).length;
    assert.ok(len > 100, `Settings tab "${tab}" is empty`);
  }
  assert.equal(errors.length, 0, 'no page errors: ' + errors.join('; '));
  // Active Directory and Entra & Intune have a tab each; Feed and Users do not show them
  await openSetTab(page, 'directory'); await page.waitForSelector('#setLdap #lk_url');
  assert.equal(await page.locator('#setGraph').count(), 0, 'Active Directory does not show Microsoft Graph');
  await openSetTab(page, 'entra'); await page.waitForSelector('#setGraph .panelbox');
  assert.equal(await page.locator('#setLdap').count(), 0, 'Entra & Intune does not show LDAP');
  await openSetTab(page, 'directory'); await page.waitForSelector('#setLdap #lk_url');
  // the setup as a track of three steps; Test connection is kept and said in the header, also after the tab is drawn again
  assert.match(await page.textContent('#setLdap .setup-track'), /Setup: 0 of 3 done\s*1\s*Server and service account \(next\)\s*2\s*Test connection passed\s*3\s*First sync/);
  assert.equal(await page.locator('#setLdap .src-st-test').count(), 0, 'no test yet');
  assert.equal(await page.locator('#setLdap [data-srcpreview="ad"]').count(), 1, 'Preview sync is offered before the first sync');
  // connection security: StartTLS moves the address to ldap:// and port 389, TLS back; a company CA is added and removed
  await page.fill('#lk_url', 'ldaps://dc01.example.test:636'); await page.press('#lk_url', 'Tab');
  await page.waitForFunction(() => document.querySelector('#lk_security') && document.querySelector('#lk_security').value === '');
  await page.click('#ldapTest');
  await page.waitForSelector('#setLdap .src-st-test.bad', { timeout: 25000 });
  assert.match(await page.textContent('#setLdap .src-st-test'), /Last test .*: /);
  await openSetTab(page, 'entra'); await openSetTab(page, 'directory'); await page.waitForSelector('#setLdap .src-st-test.bad');
  await page.selectOption('#lk_security', 'starttls');
  await page.waitForFunction(() => document.querySelector('#lk_url').value === 'ldap://dc01.example.test:389');
  assert.match(await page.textContent('#setLdap'), /Encrypted like ldaps:\/\/, on the usual port 389/);
  await page.selectOption('#lk_security', '');
  await page.waitForFunction(() => document.querySelector('#lk_url').value === 'ldaps://dc01.example.test:636');
  if (process.env.NI_SHOTS) await page.locator('#setLdap').screenshot({ path: process.env.NI_SHOTS + '/ldap-security.png' });
  await page.setInputFiles('#caFile', new URL('../fixtures/ldap/dc.crt', import.meta.url).pathname);
  await page.waitForSelector('text=is a server\'s own certificate, not a CA\'s');
  await page.setInputFiles('#caFile', new URL('../fixtures/ldap/ca.cer', import.meta.url).pathname);
  await page.waitForSelector('#ldapCa .chip:text("Test-Root-CA")');
  assert.equal(await page.inputValue('#lk_url'), 'ldaps://dc01.example.test:636', 'the address typed before is kept');
  if (process.env.NI_SHOTS) await page.locator('#setLdap').screenshot({ path: process.env.NI_SHOTS + '/ldap-ca.png' });
  page.once('dialog', d => d.accept());
  await page.click('#caRemove');
  await page.waitForSelector('#ldapCa:has-text("None: only certificates from public CAs")');
  // the connection in three groups; old certificates (not recommended) under Advanced, which stays open once opened
  assert.deepEqual((await page.locator('#setLdap .form-sec').allTextContents()).map(t => t.split(/\s{2,}| the /)[0].trim()), ['Server', 'Account', 'Who may sign in']);
  assert.equal(await page.isVisible('#lk_legacyTls'), false, 'old certificates are not in the way');
  await page.click('#ldapAdv > summary');
  // old certificates: off by default, on only after confirming, with a warning shown while it is on
  assert.equal(await page.isChecked('#lk_legacyTls'), false);
  page.once('dialog', d => d.dismiss());
  await page.click('#lk_legacyTls');
  assert.equal(await page.isChecked('#lk_legacyTls'), false, 'cancelled: stays off');
  page.once('dialog', d => d.accept());
  await page.check('#lk_legacyTls');
  await page.waitForSelector('#setLdap .chip.warn:text("On")');
  assert.match(await page.textContent('#setLdap'), /Not recommended: a 1024-bit key is no longer considered safe/);
  assert.equal(await page.evaluate(async () => (await import('/js/01-core.js')).st.ldap.legacyTls), 'on');
  await page.uncheck('#lk_legacyTls');
  await page.waitForFunction(() => !document.querySelector('#setLdap .chip.warn'));
  assert.equal(await page.isVisible('#lk_legacyTls'), true, 'Advanced stayed open');
  // the service account password: saved, never shown again, removable
  await page.waitForSelector('#lk_pw');
  await page.fill('#lk_pw', 'svc-secret'); await page.click('#lpSave');
  await page.waitForSelector('#lpReplace');
  assert.equal(await page.locator('#ldapPw input').count(), 0, 'a saved password is not shown');
  assert.ok(!(await page.content()).includes('svc-secret'), 'the password is nowhere in the page');
  page.once('dialog', d => d.accept()); await page.click('#lpRemove');
  await page.waitForSelector('#lk_pw');
  // the schedule of a sync: Graph every 4 hours by default; changed here, saved to the server
  assert.equal(await page.inputValue('[data-sched-every="ldap"]'), '24');
  await openSetTab(page, 'entra'); await page.waitForSelector('[data-sched-every="graph"]');
  assert.equal(await page.inputValue('[data-sched-every="graph"]'), '4');
  await page.selectOption('[data-sched-every="graph"]', '2');
  await page.waitForFunction(() => /every 2 hours from 06:00/.test(document.querySelector('#toast').textContent));
  await until(page, async () => { const r = await fetch('api/state', { credentials: 'same-origin' }); const d = await r.json(); return d.syncSchedule && d.syncSchedule.graph && d.syncSchedule.graph.every === 2; });
  await openSetTab(page, 'directory'); await page.waitForSelector('[data-sched-every="ldap"]');
  await page.selectOption('[data-sched-every="ldap"]', '0');
  assert.equal(await page.isHidden('[data-sched-at="ldap"]'), true, 'off has no start time');
  await openSetTab(page, 'feed'); await page.waitForSelector('#setFeed');
  /* Hover texts: every tab says what it holds, and so does the button that opens Settings. */
  await page.waitForFunction(() => (document.querySelector('#setTabs [data-sg=maintenance]').title || '').includes('backups'));
  assert.match(await page.getAttribute('#setBtn', 'title') || '', /\w/, 'the Settings button has a hover text');
  assert.equal(await page.locator('#setGraph').count(), 0, 'Feed does not show Microsoft Graph');
  await openSetTab(page, 'users'); await page.waitForSelector('#setUsers');
  // a dialog opened from Settings brings Settings back on the same tab, by Cancel as by OK
  await page.locator('#setUsers tr', { has: page.locator('[data-pw]') }).first().locator('.umenu > .menu-btn').click();
  await page.click('#setUsers [data-pw]'); await page.waitForSelector('#pwCancel');
  await page.click('#pwCancel'); await page.waitForSelector('#setUsers');
  assert.equal(await page.locator('#setLdap').count(), 0, 'Users does not show LDAP');
  // Add subnet opens the editor, which spans the box; the device types ticked and the ranges added are saved
  await openSetTab(page, 'subnets'); await page.waitForSelector('#snNew');
  await page.click('#snNew'); await page.waitForSelector('.sn-edit[data-sub="new"]');
  const formW = await page.locator('.sn-edit').evaluate(e => e.getBoundingClientRect().width);
  const boxW = await page.locator('#setSubnets').evaluate(e => e.getBoundingClientRect().width);
  assert.ok(formW > boxW * 0.9, `the subnet editor is ${Math.round(formW)}px wide in a ${Math.round(boxW)}px box`);
  await page.fill('.sn-edit [data-sn]', 'Office'); await page.fill('.sn-edit [data-sc]', '10.10.20.0/24'); await page.fill('.sn-edit [data-sg]', '10.10.20.1');
  await page.check('.sn-edit [data-sty][value=pc]'); await page.check('.sn-edit [data-sty][value=printer]');
  await page.click('.sn-edit [data-radd]');
  await page.fill('.sn-range [data-rf]', '10.10.20.50'); await page.fill('.sn-range [data-rt]', '10.10.20.99'); await page.selectOption('.sn-range [data-ru]', 'DHCP');
  await page.click('.sn-edit [data-ssave]'); await page.waitForSelector('[data-sedit="0"]');
  const saved = async () => page.evaluate(async () => (await import('/js/01-core.js')).SUBNETS[0]);
  assert.deepEqual((await saved()).types, ['pc', 'printer'], 'the ticked device types are kept');
  assert.deepEqual((await saved()).ranges, [{ from: '10.10.20.50', to: '10.10.20.99', use: 'DHCP' }]);
  assert.match(await page.textContent('#setSubnets .sn-item'), /Office.*10\.10\.20\.0\/24.*Gateway 10\.10\.20\.1.*DHCP 10\.10\.20\.50-99.*For PC, Printer/s);
  // a subnet in the list can be edited: Edit opens it, Save keeps the change, Cancel drops it
  await page.click('[data-sedit="0"]'); await page.waitForSelector('.sn-edit[data-sub="0"]');
  await page.fill('.sn-edit [data-sn]', 'Office Bern'); await page.click('.sn-edit [data-tnone]');
  await page.click('.sn-edit [data-ssave]'); await page.waitForSelector('[data-sedit="0"]');
  assert.equal((await saved()).name, 'Office Bern');
  assert.deepEqual((await saved()).types, []);
  await page.click('[data-sedit="0"]'); await page.fill('.sn-edit [data-sn]', 'Not this'); await page.click('.sn-edit [data-scancel]');
  assert.equal((await saved()).name, 'Office Bern', 'Cancel keeps the subnet as it was');
  // Settings sections open and close by their title and stay as they were left, also when the section draws itself again
  await openSetTab(page, 'types'); await page.click('[data-tsel=__models]'); await page.waitForSelector('#setModels .hdr.sechdr');
  await page.click('#setModels .hdr');
  assert.equal(await page.locator('#setModels').evaluate(e => e.classList.contains('collapsed')), true);
  assert.equal(await page.isVisible('#setModels .lrows'), false, 'a closed section hides its content');
  await openSetTab(page, 'users'); await openSetTab(page, 'types'); await page.waitForSelector('#setModels .hdr.sechdr');
  assert.equal(await page.locator('#setModels').evaluate(e => e.classList.contains('collapsed')), true, 'still closed when the tab is opened again');
  await page.click('#setModels .hdr');
  assert.equal(await page.isVisible('#setModels .lrows'), true);
  // Per type: the type is chosen in the title, and the fields say how many objects of it have a value
  await page.click(`[data-tsel=${'pc'}]`); await page.waitForSelector(`[data-tsel=${'pc'}].on`);
  assert.match(await page.textContent('#tpDetail'), /PC.*Look and list.*The Detail column of the list for PC.*Fields.*Add field/s);
  assert.equal(await page.locator('#tpDetail .sechdr').count(), 2, 'two sections: look and list, fields');
  await page.click('[data-tsel=notebook]'); await page.waitForSelector('[data-tsel=notebook].on');
  assert.equal(await page.locator('#tpDetail .panelbox.collapsed').count(), 0, 'choosing the type does not close a section');
  // the list finds a type by its name, Enter picks it
  await page.fill('#tpFind', 'swi'); await page.waitForSelector('.tp-list [data-tsel=switch]');
  assert.equal(await page.locator('.tp-list:not(.tp-more) [data-tsel]').count(), 1, 'only the type found is listed');
  await page.press('#tpFind', 'Enter'); await page.waitForSelector('[data-tsel=switch].on');
  await page.fill('#tpFind', ''); await page.waitForSelector('[data-tsel=pc]');
  // each type lists the fields its own page has: a rack and a patch panel have no network fields, a PC has them and can get ports
  const fieldsOf = async t => { await page.click(`[data-tsel=${t}]`); await page.waitForSelector(`[data-tsel=${t}].on`); await page.waitForTimeout(100); return page.locator('#tfBuiltin [data-flab]').evaluateAll(is => is.map(i => i.dataset.flab)); };
  const rackF = await fieldsOf('rack'), patchF = await fieldsOf('patch'), pcF = await fieldsOf('pc');
  assert.ok(!rackF.includes('ip') && !rackF.includes('ports') && rackF.includes('units'), 'rack: ' + rackF.join(','));
  assert.ok(!patchF.includes('ip') && patchF.includes('ports'), 'patch panel: ' + patchF.join(','));
  assert.ok(pcF.includes('ip') && pcF.includes('ports'), 'pc: ' + pcF.join(','));
  // push token: created in the app, shown once, a download is offered
  await openSetTab(page, 'feed'); await page.waitForSelector('#pushNew:not([disabled])');
  await page.click('#pushNew'); await page.waitForSelector('#pushTok');
  assert.ok((await page.inputValue('#pushTok')).length >= 30, 'a token is shown after creating it');
  assert.equal(await page.isDisabled('#pushScript'), false, 'the script can be downloaded once a token exists');
  // clear the inventory: two clicks, devices gone, admin and settings kept
  saveState(db, { ...loadState(db), objs: [{ id: 'o1', code: 'INV-0001', type: 'pc', name: 'PC-X', ovr: {}, feed: null }], rels: [], history: {} });
  await openSetTab(page, 'feed');
  await openSetTab(page, 'backups'); await page.click('#setReset'); await page.waitForSelector('#clrOk');
  await page.fill('#clrWord', 'clear'); assert.equal(await page.isDisabled('#clrOk'), true, 'lower case confirms');
  await page.fill('#clrWord', 'CLEAR'); await page.click('#clrOk');
  for (let t0 = Date.now(); loadState(db).objs.length && Date.now() - t0 < 8000;) await page.waitForTimeout(100);
  assert.equal(loadState(db).objs.length, 0, 'devices are cleared on the server');
  const kept = db.prepare("SELECT objects FROM backups WHERE reason = 'before clearing the inventory'").get();
  assert.equal(kept?.objects, 1, 'a backup with the device was taken before clearing');
  assert.ok(loadState(db).users.some(u => u.role === 'admin'), 'the admin stays');
  console.log('browser settings: all checks passed');
} finally {
  await browser.close(); await new Promise(r => server.close(r)); db.close();
}
