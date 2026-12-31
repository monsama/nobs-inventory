/* Installed apps from Intune as the software of the devices Lansweeper sends none for: one source per device, Windows'
   own packages left out, read in batches of 20 at most once a day per device; Lansweeper's software takes over. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cleanApps, isSystemApp, applyApps, appsWanted, fetchApps, syncGraph } from '../server/graph.js';
import { mergeRecords, recordsFromJson } from '../server/feed.js';
import { loadState, saveState } from '../server/state.js';
import { startServer } from './helpers.js';

const certPem = fs.readFileSync(new URL('./fixtures/graph/test.crt', import.meta.url), 'utf8');
const keyPem = fs.readFileSync(new URL('./fixtures/graph/test.key', import.meta.url), 'utf8');
const cfg = { tenant: 'contoso.onmicrosoft.com', clientId: 'app-1', keyPem, certPem };
const NOW = new Date('2026-11-30T10:00:00Z');
const reply = (status, json) => ({ ok: status === 200, status, json: async () => json });

test("Windows' own packages and runtimes are left out; each app once, sorted", () => {
  for (const n of ['Microsoft.WindowsCalculator', 'Microsoft.VCLibs.140.00', 'MicrosoftWindows.Client.WebExperience', 'Microsoft Visual C++ 2015-2022 Redistributable (x64) - 14.38', 'Microsoft Edge WebView2 Runtime', 'Update for Windows 10 (KB123)']) assert.equal(isSystemApp(n), true, n);
  for (const n of ['Google Chrome', 'Microsoft 365 Apps for enterprise - de-de', 'Adobe Acrobat (64-bit)', 'Slack', '7-Zip 23.01 (x64)', 'Microsoft Teams']) assert.equal(isSystemApp(n), false, n);
  assert.deepEqual(cleanApps([{ displayName: 'Slack', version: '4.1' }, { displayName: 'Microsoft.WindowsStore', version: '1' }, { displayName: ' Google Chrome ', version: '120' }, { displayName: 'Slack', version: '4.1' }, { displayName: '', version: '1' }]),
    [{ name: 'Google Chrome', version: '120' }, { name: 'Slack', version: '4.1' }]);
});

test('one source per device: a device with Lansweeper software is not asked, and loses any from Intune', () => {
  const s = { objs: [
    { id: 'mac', status: 'active', graph: { intuneId: 'm1' }, software: [{ name: 'Notes', version: '', src: undefined }] },
    { id: 'pc', status: 'active', graph: { intuneId: 'm2' }, software: [{ name: 'Office', version: '16', src: 'Lansweeper' }, { name: 'Old', version: '1', src: 'Intune' }] },
    { id: 'fresh', status: 'active', graph: { intuneId: 'm3' }, appsAt: new Date(NOW.getTime() - 3600e3).toISOString() },
    { id: 'gone', status: 'active', graph: { intuneId: 'm4', gone: '2026-11-01' } },
    { id: 'retired', status: 'retired', graph: { intuneId: 'm5' } }] };
  assert.deepEqual(appsWanted(s, NOW).map(o => o.id), ['mac'], 'not Lansweeper\'s, not read within a day, not gone or retired');
  const n = applyApps(s, new Map([['m1', { apps: [{ displayName: 'Slack', version: '4' }, { displayName: 'Microsoft.Photos', version: '1' }] }]]), NOW);
  assert.equal(n, 2);
  assert.deepEqual(s.objs[0].software, [{ name: 'Notes', version: '', src: undefined }, { name: 'Slack', version: '4', src: 'Intune' }], 'added by hand stays, Intune\'s added');
  assert.equal(s.objs[0].appsAt, NOW.toISOString());
  assert.deepEqual(s.objs[1].software, [{ name: 'Office', version: '16', src: 'Lansweeper' }], 'Lansweeper\'s device loses Intune\'s');
  //    read again: Intune's are replaced, not added twice
  applyApps(s, new Map([['m1', { apps: [{ displayName: 'Slack', version: '5' }] }]]), NOW);
  assert.deepEqual(s.objs[0].software.map(p => p.name + ' ' + p.version), ['Notes ', 'Slack 5']);
  //    a device Graph could not answer for now keeps what it had
  applyApps(s, new Map([['m1', { keep: true }]]), NOW);
  assert.equal(s.objs[0].software.length, 2);
});

test('apps are asked in batches of 20, a further page is followed, a refusal says which permission', async () => {
  const ids = Array.from({ length: 25 }, (_, i) => `m${i}`);
  const batches = [];
  const fake = (refuse = false) => async (url, opts) => {
    url = String(url);
    if (url.endsWith('/$batch')) {
      const b = JSON.parse(opts.body); batches.push(b.requests.length);
      assert.ok(b.requests.every(r => r.method === 'GET' && /\/detectedApps\?/.test(r.url)), 'only reads');
      return reply(200, { responses: b.requests.map(r => {
        const id = /managedDevices\/([^/]+)\//.exec(r.url)[1];
        if (refuse) return { id: r.id, status: 403, body: {} };
        if (id === 'm1') return { id: r.id, status: 429, body: {} };
        if (id === 'm2') return { id: r.id, status: 200, body: { value: [{ displayName: 'A', version: '1' }], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/next-m2' } };
        return { id: r.id, status: 200, body: { value: [{ displayName: 'App ' + id, version: '1' }] } };
      }) });
    }
    if (url.includes('next-m2')) return reply(200, { value: [{ displayName: 'B', version: '2' }] });
    return reply(404, {});
  };
  const found = await fetchApps('T', ids, fake());
  assert.deepEqual(batches, [20, 5]);
  assert.deepEqual(found.get('m1'), { keep: true });
  assert.deepEqual(found.get('m2').apps.map(a => a.displayName), ['A', 'B']);
  await assert.rejects(fetchApps('T', ['x'], fake(true)), /DeviceManagementManagedDevices\.Read\.All/);
});

test('Lansweeper sending software for a device takes over from Intune\'s; an empty list leaves Intune\'s', () => {
  const s = { objs: [], rels: [], policy: {}, feedOn: true, locs: [], seq: 100, codeN: 0, rseq: 0 };
  mergeRecords(s, recordsFromJson([{ name: 'NB1', serial: 'NB1', assetType: 'Laptop', ref: 'nb1' }]));
  const o = s.objs[0];
  o.software = [{ name: 'Slack', version: '4', src: 'Intune' }, { name: 'Tool', version: '', src: undefined }];
  mergeRecords(s, recordsFromJson([{ name: 'NB1', serial: 'NB1', assetType: 'Laptop', ref: 'nb1', software: [] }]));
  assert.ok(o.software.some(p => p.src === 'Intune'), 'nothing from Lansweeper: Intune\'s stays');
  mergeRecords(s, recordsFromJson([{ name: 'NB1', serial: 'NB1', assetType: 'Laptop', ref: 'nb1', software: [{ name: 'Slack', version: '4.1' }] }]));
  assert.deepEqual(o.software.map(p => `${p.name}|${p.src || 'hand'}`), ['Tool|hand', 'Slack|Lansweeper']);
});

test('the sync reads the apps only when Settings says so, and only for the devices that need them', async () => {
  const srv = await startServer();
  try {
    const s0 = loadState(srv.db);
    saveState(srv.db, { ...s0, locs: ['A / 1'], objs: [
      { id: 'mac', code: 'INV-1', type: 'notebook', name: 'MAC-1', serial: 'MAC1', status: 'active', loc: 'A / 1' },
      { id: 'pc', code: 'INV-2', type: 'pc', name: 'PC-2', serial: 'PC2', status: 'active', loc: 'A / 1', software: [{ name: 'Office', version: '16', src: 'Lansweeper' }] }] });
    const asked = [];
    const fake = async (url, opts) => {
      url = String(url);
      if (url.includes('/oauth2/')) return reply(200, { access_token: 'T' });
      if (url.endsWith('/$batch') && JSON.parse(opts.body).requests[0].url.includes('windowsProtectionState')) return reply(200, { responses: JSON.parse(opts.body).requests.map(r => ({ id: r.id, status: 404, body: {} })) });
      if (url.endsWith('/$batch')) { const b = JSON.parse(opts.body); asked.push(...b.requests.map(r => /managedDevices\/([^/]+)\//.exec(r.url)[1])); return reply(200, { responses: b.requests.map(r => ({ id: r.id, status: 200, body: { value: [{ displayName: 'Slack', version: '4' }, { displayName: 'Microsoft.Photos', version: '1' }] } })) }); }
      if (url.includes('/deviceManagement/managedDevices')) return reply(200, { value: [
        { id: 'im1', azureADDeviceId: 'a1', deviceName: 'MAC-1', serialNumber: 'MAC1', operatingSystem: 'macOS', managementAgent: 'mdm' },
        { id: 'im2', azureADDeviceId: 'a2', deviceName: 'PC-2', serialNumber: 'PC2', operatingSystem: 'Windows', managementAgent: 'mdm' }] });
      return reply(200, { value: [] });
    };
    let c = await syncGraph(srv.db, { ...cfg, apps: 'off' }, NOW, fake);
    assert.deepEqual(asked, [], 'off: not asked'); assert.equal(c.apps, undefined);
    c = await syncGraph(srv.db, { ...cfg, apps: 'on' }, NOW, fake);
    assert.deepEqual(asked, ['im1'], 'only the device without Lansweeper software');
    assert.equal(c.appsRead, 1);
    const st = loadState(srv.db);
    assert.deepEqual(st.objs.find(o => o.id === 'mac').software, [{ name: 'Slack', version: '4', src: 'Intune' }]);
    assert.deepEqual(st.objs.find(o => o.id === 'pc').software, [{ name: 'Office', version: '16', src: 'Lansweeper' }]);
    //    the same day again: not asked again
    await syncGraph(srv.db, { ...cfg, apps: 'on' }, new Date(NOW.getTime() + 3600e3), fake);
    assert.deepEqual(asked, ['im1']);
  } finally { await srv.close(); }
});

test("other apps with a dotted name stay; Windows' and Microsoft's preinstalled packages go", () => {
  for (const n of ['Node.js', 'draw.io', 'Paint.NET', 'KeePass2.x', 'Docker.Desktop', 'Foxit.PDFReader', 'SpotifyAB.SpotifyMusic', 'Microsoft.PowerToys', 'com.whatsapp', 'Notepad++']) assert.equal(isSystemApp(n), false, n);
  for (const n of ['Microsoft.WindowsTerminal', 'Microsoft.XboxGamingOverlay', 'Microsoft.BingWeather', 'Microsoft.HEIFImageExtension', 'Microsoft.UI.Xaml.2.8', 'Windows.PrintDialog', 'MicrosoftCorporationII.QuickAssist']) assert.equal(isSystemApp(n), true, n);
});

test('no apps for a device kept by hand, retired, pending, excluded or one of two with the same Intune id', () => {
  const live = (id, more) => ({ id, status: 'active', graph: { intuneId: id }, ...more });
  const s = { objs: [live('a'), live('hand', { pick: { software: 'hand' } }), live('ret', { status: 'retired' }), live('rev', { review: { src: 'graph' } }), live('exc', { excluded: true }),
    { id: 'old', status: 'active', graph: { intuneId: 'twin' } }, { id: 'new', status: 'active', graph: { intuneId: 'twin' } }] };
  assert.deepEqual(appsWanted(s, NOW).map(o => o.id), ['a']);
  const found = new Map(s.objs.map(o => [o.graph.intuneId, { apps: [{ displayName: 'Zoom', version: '6' }] }]));
  applyApps(s, found, NOW, new Set(appsWanted(s, NOW).map(o => o.id)));
  assert.deepEqual(s.objs.filter(o => o.software).map(o => o.id), ['a'], 'only the device asked for');
});

test('a change saved while the apps are read is not written over by the sync', async () => {
  const srv = await startServer();
  try {
    const s0 = loadState(srv.db);
    saveState(srv.db, { ...s0, locs: ['A / 1'], objs: [{ id: 'mac', code: 'INV-1', type: 'notebook', name: 'MAC-1', serial: 'MAC1', status: 'active', loc: 'A / 1', graph: { intuneId: 'im1' } }] });
    const fake = async (url, opts) => {
      url = String(url);
      if (url.includes('/oauth2/')) return reply(200, { access_token: 'T' });
      if (url.endsWith('/$batch')) {
        /* Someone saves a note on the device while Graph is asked. */
        const s = loadState(srv.db); s.objs.find(o => o.id === 'mac').notes = 'Saved meanwhile'; saveState(srv.db, s);
        const b = JSON.parse(opts.body); return reply(200, { responses: b.requests.map(r => ({ id: r.id, status: 200, body: { value: [{ displayName: 'Slack', version: '4' }] } })) });
      }
      if (url.includes('/deviceManagement/managedDevices')) return reply(200, { value: [{ id: 'im1', azureADDeviceId: 'a1', deviceName: 'MAC-1', serialNumber: 'MAC1', operatingSystem: 'macOS', managementAgent: 'mdm' }] });
      return reply(200, { value: [] });
    };
    await syncGraph(srv.db, { ...cfg, apps: 'on' }, NOW, fake);
    const o = loadState(srv.db).objs.find(x => x.id === 'mac');
    assert.equal(o.notes, 'Saved meanwhile');
    assert.deepEqual(o.software, [{ name: 'Slack', version: '4', src: 'Intune' }]);
  } finally { await srv.close(); }
});
