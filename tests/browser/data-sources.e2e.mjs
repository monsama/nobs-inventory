/* Settings → Data sources: the page lists every field a sync knows (from sync-map.js, the lists the syncs use) and says
   what each source does with it under the current settings, changing as they change. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { AD_FILL, GRAPH_FILL, LS_FIELDS, LS_FILL } from '../../public/js/sync-map.js';
import { until, storedBy, openSetTab } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-ds-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
/* Newest value wins starts off here (it is on for the operating system by default), so the order shows; checked below. */
saveState(db, { ...loadState(db), fieldNewest: [], policy: { ...(loadState(db).policy || {}), ip: true, disk: false }, intake: { lansweeper: 'direct' },
  sites: ['Bern'], locs: ['Bern / EG'], history: {},
  syncChanges: { ls: { at: '2026-10-30T10:00:00.000Z', changed: { 'IP address': 1 }, filled: {}, ids: ['d'], n: 1,
    earlier: [{ at: '2026-10-20T10:00:00.000Z', changed: { Model: 2 }, filled: {}, ids: ['a', 'b'], n: 2 }] } },
  objs: [{ id: 'a', code: 'INV-0001', type: 'pc', name: 'PC-A', status: 'active', feed: null, inAd: true, ad: { location: 'Raum 3.12' } },
    { id: 'b', code: 'INV-0002', type: 'pc', name: 'PC-B', status: 'active', feed: null, inAd: true, ad: { location: 'Raum 3.12' } },
    { id: 'c', code: 'INV-0003', type: 'pc', name: 'PC-C', status: 'active', feed: null, inAd: true, ad: { location: 'bern / eg' } },
    { id: 'd', code: 'INV-0004', type: 'pc', name: 'PC-D', status: 'active', feed: { sys: 'Lansweeper', ref: '4', location: 'HQ / Lager' } },
    { id: 'e', code: 'INV-0005', type: 'pc', name: 'PC-E', status: 'active', feed: { sys: 'Lansweeper', ref: '5' }, os: 'Windows 11 (LS)', src: { os: 'ls' },
      vals: { os: { ls: ['Windows 11 (LS)', '2026-10-28'], ad: ['Windows 11 Pro (AD)', '2026-10-27'] } } }] });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-list-view', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ } });
  const p = await ctx.newPage();
  /* The field-by-field table is under Advanced: opened once, it stays open while Settings is. */
  const openAdv = async () => { await p.waitForSelector('#dsAdv'); if (!(await p.$eval('#dsAdv', d => d.open))) await p.click('#dsAdv > summary'); await p.waitForSelector('.ds-matrix', { state: 'visible' }); };
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => !!(await import('/js/01-core.js')).st.meId);
  await p.click('#setBtn'); await openSetTab(p, 'sources'); await openAdv();
  // one row per field any sync knows
  const fields = new Set([...LS_FIELDS, ...Object.keys(LS_FILL), ...Object.keys(GRAPH_FILL), ...Object.keys(AD_FILL), 'loc']);
  assert.equal(await p.locator('.ds-matrix tbody tr:not(.ds-grp)').count(), fields.size);
  const row = label => p.locator('.ds-matrix tbody tr', { has: p.locator(`th:text-is("${label}")`) });
  /* What a row says: the sources in their order, with those only shown, and the sentence. */
  const chain = label => row(label).locator('.ds-chain').evaluate(td => td.textContent.replace(/\s*›\s*/g, ' › ').replace(/\s+/g, ' ').trim());
  /* The sentence without what it adds while a source is not set up (none is here), checked once on its own. */
  const bare = t => t.replace(/ [^.]* (is|are) not set up: (it writes|they write) nothing yet\.$/, '');
  const how = async label => bare(await row(label).locator('.ds-how').textContent());
  assert.equal(await row('IP address').locator('.ds-how').textContent(), 'Lansweeper keeps it up to date at every scan.', 'a source not set up is not repeated in every row');
  assert.match(await p.textContent('.ds-legend'), /Dashed, like this: not set up yet \(Lansweeper, Entra & Intune and AD\)/);
  assert.equal(await row('IP address').locator('.ds-src.ds-dim').count(), 1, 'the chip of a source not set up is dashed');
  assert.deepEqual(await p.locator('.ds-srccard button').allTextContents(), ['Set up', 'Set up', 'Set up']);
  assert.equal(await chain('IP address'), '1Lansweeper');
  assert.equal(await how('IP address'), 'Lansweeper keeps it up to date at every scan.');
  assert.equal(await chain('Disks'), '1Entra & Intune shown only: Lansweeper', 'Intune comes first where Lansweeper only shows its value');
  assert.equal(await chain('Operating system'), '1Lansweeper › 2Entra & Intune › 3AD');
  assert.equal(await how('Operating system'), 'Lansweeper keeps it up to date at every scan; Entra & Intune keeps it up to date where Lansweeper has no value; AD keeps it up to date where Lansweeper and Entra & Intune have no value.');
  assert.equal(await chain('Description'), '1AD', 'only AD knows it');
  assert.deepEqual(await p.locator('.ds-grp').allTextContents(), ['Network', 'Hardware', 'System', 'Place and description', 'Purchase and warranty']);
  assert.match(await p.textContent('.ds-srcs'), /Lansweeper\s*Not connected yet[\s\S]*Active Directory\s*Not connected yet[\s\S]*Entra & Intune\s*Not connected yet/);
  assert.match(await p.textContent('#setSources'), /LAPS passwords and BitLocker recovery keys are never read/);
  const stored = (check, ms = 8000) => storedBy(() => loadState(db), check, ms);
  // each source's page: the status header, its connection, and only its own fields
  await p.click('[data-dstab=directory]'); await p.waitForSelector('#srcFields .ds-matrix');
  assert.match(await p.textContent('[data-srcstatus=ad]'), /Active Directory\s*Not connected yet[\s\S]*Set up below, then sync/);
  assert.equal(await p.locator('[data-srcstatus=ad] .dot.off').count(), 1, 'a source not set up has the grey ring');
  assert.equal(await p.locator('#srcFields .ds-matrix tbody tr:not(.ds-grp)').count(), Object.keys(AD_FILL).length);
  assert.equal(await p.isDisabled('[data-srchist=ad]'), true, 'no history yet');
  // AD and Entra have a switch in the header, as Lansweeper has: off stops the sync only, sign-in keeps working
  assert.equal(await p.isChecked('#useAd'), true, 'on by default');
  assert.equal(await p.locator('#ldapSync').count(), 1);
  await p.uncheck('#useAd');
  await stored(st => st.useAd === false);
  await p.waitForSelector('[data-srcstatus=ad] .src-offtext');
  assert.match(await p.textContent('[data-srcstatus=ad]'), /Active Directory\s*Off[\s\S]*Sync now and the scheduled sync do not run[\s\S]*Sign-in with AD accounts keeps working/);
  assert.equal(await p.locator('#ldapSync').count(), 0, 'no Sync now while off');
  assert.equal(await p.evaluate(() => document.activeElement && document.activeElement.id), 'useAd', 'the focus stays on the switch');
  await p.check('#useAd');
  await stored(st => st.useAd === true);
  assert.equal(await p.locator('[data-srcstatus=ad] .src-offtext').count(), 0);
  await openSetTab(p, 'entra'); await p.waitForSelector('#useGraph');
  /* The setup as four numbered steps, the one to do now marked, and how far it is; the optional reads apart. */
  const steps = () => p.evaluate(() => [...document.querySelectorAll('.graph-steps:not(.gs-opt)>li')].map(l => l.className || '-'));
  assert.deepEqual(await steps(), ['gs-now', '-', '-', '-']);
  assert.equal((await p.textContent('.gs-progress')).trim(), 'Setup: 0 of 4 steps done');
  assert.equal(await p.locator('.graph-steps.gs-opt>li').count(), 5, 'Autopilot, Secure Boot, installed apps, sign-in and the like');
  await p.fill('#gTenant', '11111111-2222-3333-4444-555555555555'); await p.fill('#gClient', '66666666-7777-8888-9999-000000000000');
  await p.click('#gSave');
  await p.waitForFunction(() => document.querySelector('.graph-steps>li')?.classList.contains('gs-ok'));
  assert.deepEqual(await steps(), ['gs-ok', 'gs-now', '-', '-'], 'the IDs saved: on to the certificate');
  assert.equal((await p.textContent('.gs-progress')).trim(), 'Setup: 1 of 4 steps done');
  await p.uncheck('#useGraph');
  await stored(st => st.useGraph === false);
  await p.waitForSelector('[data-srcstatus=graph] .src-offtext');
  assert.match(await p.textContent('[data-srcstatus=graph]'), /Entra & Intune\s*Off[\s\S]*Sign-in with Microsoft keeps working/);
  await openSetTab(p, 'sources'); await p.waitForSelector('.ds-srcs');
  assert.match(await p.textContent('.ds-srcs'), /Entra & Intune\s*Off/);
  await openSetTab(p, 'entra'); await p.waitForSelector('#useGraph');
  await p.check('#useGraph');
  await stored(st => st.useGraph === true);
  await openSetTab(p, 'feed'); await p.waitForSelector('#srcFields .ds-matrix');
  assert.equal(await p.inputValue('#intake_lansweeper'), 'direct');
  assert.equal(await p.locator('#srcFields .ds-matrix tbody tr:not(.ds-grp)').count(), new Set([...LS_FIELDS, ...Object.keys(LS_FILL), 'loc']).size);
  // what the syncs changed, run by run (the History of changes in the header), each opening its devices
  await p.click('[data-srchist=ls]'); await p.waitForSelector('.src-hist');
  assert.match(await p.textContent('.src-hist'), /Changed IP address on 1\s*Show the device[\s\S]*Changed Model on 2\s*Show the 2 devices/);
  await p.click('[data-histrun="1"]');
  await p.waitForSelector('#fbar');
  assert.match(await p.textContent('#fbar'), /Changed by Lansweeper on/);
  assert.equal(await p.locator('table.grid tbody tr').count(), 2);
  await p.click('#setBtn'); await openSetTab(p, 'sources'); await openAdv();
  // a setting changed on the Lansweeper tab shows here at once
  /* "Writes it" on a source's tab, with the preview when it changes devices */
  const writes = async k => { await p.check(`[data-dswrite=${k}]`); await p.waitForTimeout(150); if (await p.locator('#dpOk').count()) await p.click('#dpOk'); };
  await openSetTab(p, 'feed'); await p.waitForSelector('[data-dswrite=disk]');
  assert.equal(await p.locator('[data-pol=ip]').count(), 0, 'a field in the table has no second box below it');
  assert.equal(await p.locator('[data-pol=user]').count(), 1, 'the user has no row: its box stays');
  await writes('disk');
  /* Undo puts back only its own field: a box changed meanwhile on the same tab stays as it is */
  const userWas = await p.isChecked('[data-pol=user]');
  await p.setChecked('[data-pol=user]', !userWas);
  await p.click('#toast .t-undo');
  await stored(st => !st.policy.disk && !!st.policy.user === !userWas);
  await p.setChecked('[data-pol=user]', userWas);
  await writes('disk');
  await openSetTab(p, 'sources'); await openAdv();
  assert.equal(await chain('Disks'), '1Lansweeper › 2Entra & Intune');
  // Change: the sources open under the row (no dialog), each change applied at once with Undo, what it means said under them
  const openEd = async label => { await row(label).locator('[data-dsedit]').click(); await p.waitForSelector('.ds-edrow [data-dsfield]'); };
  const flipEd = x => p.locator(`.ds-edrow [data-dson="${x}"]`).locator('xpath=..').click();
  const edSays = async () => bare(await p.textContent('.ds-edrow .ds-ed-says'));
  const edOrder = () => p.$$eval('.ds-edrow .ls-item.on .ls-name b', b => b.map(x => x.textContent));
  await openEd('Operating system');
  assert.equal(await p.getAttribute(`[data-dsedit="os"]`, 'aria-expanded'), 'true');
  assert.deepEqual(await edOrder(), ['Lansweeper', 'Entra & Intune', 'Active Directory']);
  await p.click('[data-dsmv="ad|-1"]'); await stored(st => JSON.stringify((st.fieldOrder || {}).os) === '["ls","ad","graph"]');
  await p.click('[data-dsmv="ad|-1"]'); await stored(st => JSON.stringify((st.fieldOrder || {}).os) === '["ad","ls","graph"]');
  await p.click('[data-dsmv="graph|-1"]'); await stored(st => JSON.stringify((st.fieldOrder || {}).os) === '["ad","graph","ls"]');
  assert.equal(await p.evaluate(() => !!document.querySelector('#dpOk')), false, 'no dialog to confirm');
  assert.deepEqual(await edOrder(), ['Active Directory', 'Entra & Intune', 'Lansweeper']);
  assert.match(await edSays(), /^AD keeps it up to date; Entra & Intune keeps it up to date where AD has no value; Lansweeper keeps it up to date where AD and Entra & Intune have no value\. 1 device gets another value at the next sync\.$/);
  assert.equal(await chain('Operating system'), '1AD › 2Entra & Intune › 3Lansweeper');
  assert.match(await row('Operating system').locator('th').textContent(), /Custom/, 'a field set here is marked');
  /* the focus stays on the arrow used, after the redraw */
  assert.equal(await p.evaluate(() => document.activeElement && document.activeElement.closest('.ds-edrow') !== null), true);
  // Undo takes back the last change; Back to the default all of them
  await p.click('#toast .t-undo');
  await stored(st => JSON.stringify((st.fieldOrder || {}).os) === '["ad","ls","graph"]');
  await p.click('[data-dsdef="os"]');
  await stored(st => !(st.fieldOrder || {}).os && JSON.stringify(st.fieldNewest) === '["os"]');
  assert.equal(await chain('Operating system'), '1Lansweeper › 2Entra & Intune › 3AD newest wins', 'its default: newest value wins');
  // Close puts it away; another field's Change opens that one instead
  await p.click('[data-dsedit="os"]'); await until(p, () => !document.querySelector('.ds-edrow'));
  // a source switched off is only shown, and Lansweeper's box on its tab follows
  await openEd('IP address');
  await flipEd('ls');
  await stored(st => !(st.fieldOrder || {}).ip && st.policy.ip === false);
  assert.match(await edSays(), /No source writes it: it is kept as typed\. Lansweeper is shown beside the field\./);
  /* Lansweeper out is what its box off means anyway: the field is not marked as set here (Custom), only the box is off */
  assert.doesNotMatch(await row('IP address').locator('th').textContent(), /Custom/);
  assert.equal(await chain('IP address'), 'Kept as typed shown only: Lansweeper');
  await openSetTab(p, 'feed'); await p.waitForSelector('[data-dswrite=ip]');
  assert.equal(await p.isChecked('[data-dswrite=ip]'), false);
  await writes('ip');
  await openSetTab(p, 'sources'); await openAdv();
  assert.equal(await chain('IP address'), '1Lansweeper');
  await stored(st => !(st.fieldOrder || {}).ip && st.policy.ip === true);
  // one field back to its default; then all of them
  await stored(st => !(st.fieldOrder || {}).disk && st.policy.disk === true);   // Lansweeper on Disks by its box, not as Custom
  if (!(await p.locator('.ds-edrow [data-dsfield="disk"]').count())) await openEd('Disks');
  await flipEd('graph');
  await stored(st => JSON.stringify((st.fieldOrder || {}).disk) === '["ls"]');
  await p.click('[data-dsdef="disk"]');
  await stored(st => !(st.fieldOrder || {}).disk && !st.policy.disk);
  await flipEd('ls'); await stored(st => (st.fieldOrder || {}).disk || st.policy.disk);
  if (await p.locator('.ds-edrow [data-dson="graph"]:checked').count()) await flipEd('graph');
  await stored(st => JSON.stringify((st.fieldOrder || {}).disk) === '["ls"]');
  await p.click('#dsReset');
  await stored(st => !Object.keys(st.fieldOrder || {}).length && JSON.stringify(st.fieldNewest) === '["os"]');
  assert.match(await chain('Operating system'), /newest wins$/);
  assert.equal(await p.locator('#dsReset').count(), 0);
  // Only if empty: AD then fills the field only while it is empty; the row says so, Back to the default clears it
  if (!(await p.locator('.ds-edrow [data-dsfield="os"]').count())) await openEd('Operating system');
  await p.selectOption('[data-dsmode=ad]', 'fill');
  await stored(st => ((st.fieldMode || {}).os || {}).ad === 'fill');
  assert.match(await edSays(), /AD writes it only while it is empty\./);
  assert.match(await row('Operating system').locator('.ds-chain').textContent(), /only if empty/);
  await p.click('[data-dsdef="os"]');
  await stored(st => !(st.fieldMode || {}).os);
  // Newest value wins (on for the operating system by default): turned off, the order decides and the row is Custom;
  // Back to the default turns it on again
  if (!(await p.locator('.ds-edrow [data-dsfield="os"]').count())) await openEd('Operating system');
  assert.equal(await p.isChecked('[data-dsnew=os]'), true);
  assert.match(await edSays(), /^The newest value wins: Lansweeper, Entra & Intune and AD each keep it up to date/);
  assert.doesNotMatch(await row('Operating system').locator('th').textContent(), /Custom/);
  await p.click('.ds-newest-row');
  if (await p.locator('#dpOk').count()) await p.click('#dpOk');
  await stored(st => JSON.stringify(st.fieldNewest) === '[]');
  assert.doesNotMatch(await edSays(), /newest/);
  assert.doesNotMatch(await row('Operating system').locator('.ds-chain').textContent(), /newest wins/);
  assert.match(await row('Operating system').locator('th').textContent(), /Custom/);
  assert.equal(await p.isChecked('[data-dsnew=os]'), false);
  await p.click('[data-dsdef="os"]');
  await stored(st => JSON.stringify(st.fieldNewest) === '["os"]');
  assert.match(await row('Operating system').locator('.ds-chain').textContent(), /newest wins/);
  // a value set by hand: counted on its row, opened as a list, given back to the sources (with Undo)
  saveState(db, { ...loadState(db), objs: loadState(db).objs.map(o => o.id === 'e' ? { ...o, os: 'Typed', src: { os: 'hand' } } : o) });
  await p.reload(); await until(p, async () => !!(await import('/js/01-core.js')).st.meId);
  /* Settings was open on reload: it opens again where it was (the address names its page). */
  if (!(await p.locator('#setPane').count())) await p.click('#setBtn'); await openSetTab(p, 'sources'); await openAdv();
  await p.click('[data-dshand=os]');
  await p.waitForSelector('[data-handback]');
  assert.match(await p.textContent('body'), /Set by hand: Operating system/);
  await p.click('[data-handback]');
  await stored(st => st.objs.find(o => o.id === 'e').src?.os !== 'hand');
  await p.click('#toast .t-undo');
  await stored(st => st.objs.find(o => o.id === 'e').src?.os === 'hand');
  await p.click('#setBtn'); await openSetTab(p, 'sources'); await openAdv();
  // Settings → Locations lists the location texts of the sources; one used as a new room places its devices there, Undo takes it back
  await openSetTab(p, 'locations'); await p.waitForSelector('#adLocs');
  assert.match(await p.textContent('#adLocs'), /Raum 3\.12\s*AD\s*2/);
  /* a text that names a room here is no new text: it is that room (not listed below) */
  assert.doesNotMatch(await p.textContent('#adLocs'), /bern \/ eg/);
  // Lansweeper does not fill the location by default: its texts are listed once it is switched on, here
  assert.doesNotMatch(await p.textContent('#adLocs'), /HQ \/ Lager/);
  await p.locator('[data-locon="ls"]').locator('xpath=..').click();
  await until(p, () => /HQ \/ Lager\s*Lansweeper\s*1/.test(document.querySelector('#adLocs').textContent));
  // the office of a device's user: off until turned on, kept on the server
  assert.equal(await p.isChecked('#locOffice'), false);
  await p.locator('#locOffice').locator('xpath=..').click();
  await stored(st => st.locFromOffice === true);
  await p.selectOption('#adLocs .lrow:has-text("Raum 3.12") [data-admap]', 'site:Bern');
  await stored(st => st.locs.includes('Bern / Raum 3.12') && (st.locMap || {})['Raum 3.12'] === 'Bern / Raum 3.12' && st.objs.filter(o => o.loc === 'Bern / Raum 3.12').length === 2);
  /* given a room, the text leaves the list of new texts and is one of the room's names in the sources */
  assert.equal(await p.locator('#adLocs .adloc-text', { hasText: 'Raum 3.12' }).count(), 0);
  await p.click('[data-plsel="room:Bern / Raum 3.12"]');
  await p.waitForSelector('[data-plroom="Bern / Raum 3.12"] .lc-chip');
  assert.match(await p.textContent('[data-plroom="Bern / Raum 3.12"] .lc-chips'), /Raum 3\.12/);
  await p.click('#toast .t-undo');
  await stored(st => !st.locs.includes('Bern / Raum 3.12') && !(st.locMap || {})['Raum 3.12'] && st.objs.every(o => !o.loc));
  // the order the sources fill the location in, shown over the list
  assert.deepEqual(await p.$$eval('.locsrc .ls-item.on:not(.ls-fallback) .ls-name b', b => b.map(x => x.textContent)), ['Active Directory', 'Lansweeper']);
  // ticked texts become rooms of a site at once, with one Undo
  await p.check('#adPickAll');
  await p.waitForSelector('#adBulkGo');
  assert.match(await p.textContent('#adBulkGo'), /Create 2 rooms/);
  await p.selectOption('#adBulkSite', 'Bern');
  // a ticked text says the room it becomes, in place of Use as…
  await p.waitForSelector('#adLocs .lrow:has-text("Raum 3.12") .adloc-will');
  assert.match(await p.textContent('#adLocs .lrow:has-text("Raum 3.12") .adloc-will'), /Bern \/ Raum 3\.12\s*new room/);
  assert.equal(await p.locator('#adLocs .lrow:has-text("Raum 3.12") [data-admap]').count(), 0);
  await p.click('#adBulkGo');
  await stored(st => st.locs.includes('Bern / Raum 3.12') && st.locs.includes('Bern / Lager'));
  await p.click('#toast .t-undo');
  await stored(st => !st.locs.includes('Bern / Raum 3.12') && !st.locs.includes('Bern / Lager'));
  // rooms from AD's location: off by default, a site when chosen
  assert.equal(await p.inputValue('#adLocAuto'), '');
  await p.selectOption('#adLocAuto', 'Bern');
  await stored(st => st.adLocAuto === 'Bern');
  assert.deepEqual(errors, []);
  console.log('data sources: all checks passed');
} finally { await browser.close(); server.close(); }
