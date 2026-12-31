import { test } from 'node:test';
import assert from 'node:assert/strict';
import { graphFieldReport, toRecords, applyGraph, applyGraphPeople, intakeFromGraph, applyAutopilot } from '../server/graph.js';
import { applyComputers, listAdUnmatched, addFromAd, adType, intakeFromAd } from '../server/ldap-sync.js';
import { adDay, adOs, computerOf, COMPUTER_ATTRS, COMPUTER_FILTER, profileOf, cnOf } from '../server/ldap.js';
import { createThrottle } from '../server/throttle.js';
import { checkState } from '../server/state.js';
import { fillField } from '../server/fill.js';
import { mergeRecords } from '../server/feed.js';

const NOW = new Date('2026-10-27T10:00:00Z');
const state = objs => ({ objs, rels: [], users: [], locs: [], types: {}, history: {}, policy: { os: true, domain: true, model: true } });
const rec = over => ({ graphId: 'g1', aadId: 'a1', name: 'PC-1', serial: 'S1', join: 'Hybrid joined', managed: 'mdm', enrolled: '', lastSync: '', lastCheckIn: '', lastSignIn: '',
  compliance: 'compliant', encrypted: 'yes', owner: '', ownerName: '', os: 'Windows 11 Enterprise 10.0.22631', platform: 'Windows', model: 'HP EliteBook', mac: '', ram: '16 GB', disk: '', ...over });

test('AD times and operating systems read the way the page shows them', () => {
  assert.equal(adDay('133430688000000000'), '2023-10-29', 'Windows file time');
  assert.equal(adDay('20211005123456.0Z'), '2021-10-05', 'generalized time');
  assert.equal(adDay('0'), '', 'never logged on');
  assert.equal(adDay(''), '');
  assert.equal(adOs('Windows Server 2019 Standard', '10.0 (17763)'), 'Windows Server 2019 Standard (10.0.17763)');
  assert.equal(adOs('Windows 10 Enterprise', ''), 'Windows 10 Enterprise');
  assert.equal(adOs('', '10.0 (19045)'), '');
  const c = computerOf({ cn: ['SRV-01'], dnshostname: ['srv-01.Corp.Example.ch'], operatingsystem: ['Windows Server 2022 Datacenter'], operatingsystemversion: ['10.0 (20348)'],
    lastlogontimestamp: ['133430688000000000'], whencreated: ['20211005123456.0Z'], pwdlastset: ['133430688000000000'], memberof: [] });
  assert.deepEqual(c, { name: 'SRV-01', dns: 'srv-01.Corp.Example.ch', groups: [], os: 'Windows Server 2022 Datacenter (10.0.20348)', domain: 'corp.example.ch', logon: '2023-10-29', created: '2021-10-05', changed: '', pwdSet: '2023-10-29', ou: '', disabled: false,
    description: '', managedBy: '', location: '', services: [], guid: '' });
  const d = computerOf({ cn: ['NB-7'], useraccountcontrol: ['4098'] }, 'CN=NB-7,OU=Notebooks,OU=Clients,DC=corp,DC=ch');
  assert.equal(d.disabled, true, 'userAccountControl 4098 has ACCOUNTDISABLE (2)');
  assert.equal(d.ou, 'Clients / Notebooks', 'the OUs, outermost first');
  assert.equal(computerOf({ cn: ['PC-1'], useraccountcontrol: ['4096'] }).disabled, false);
});

test('the computer lookup names what it reads: no LAPS password or BitLocker key is asked for', () => {
  assert.ok(!COMPUTER_ATTRS.includes('*'));
  for (const secret of ['ms-mcs-admpwd', 'mslaps-password', 'mslaps-encryptedpassword', 'msfve-recoverypassword']) assert.ok(!COMPUTER_ATTRS.includes(secret), secret);
});

test('AD fills empty OS and domain, notes the source and the history, and never replaces a value typed or from Lansweeper', () => {
  const s = state([
    { id: 'a', name: 'SRV-01', status: 'active' },
    { id: 'b', name: 'SRV-02', status: 'active', os: 'Windows Server 2016 (typed)' },
    { id: 'c', name: 'SRV-03', status: 'active', pick: { os: 'hand' } },
    { id: 'd', name: 'SRV-04', status: 'active', excluded: true },
  ]);
  const comp = (name, os) => ({ name, dns: name.toLowerCase() + '.corp.ch', groups: [], os, domain: 'corp.ch', logon: '2026-10-20', created: '2020-01-02' });
  const list = ['SRV-01', 'SRV-02', 'SRV-03', 'SRV-04'].map(n => comp(n, 'Windows Server 2019 Standard (10.0.17763)'));
  assert.equal(applyComputers(s, list, NOW), 4);
  const [a, b, c, d] = s.objs;
  assert.equal(a.os, 'Windows Server 2019 Standard (10.0.17763)'); assert.equal(a.domain, 'corp.ch');
  assert.deepEqual(a.src, { os: 'ad', domain: 'ad' });
  assert.deepEqual(a.ad, { logon: '2026-10-20', created: '2020-01-02' });
  assert.match(s.history.a.map(h => h.msg).join('\n'), /Active Directory: Operating system filled in: Windows Server 2019/);
  assert.equal(b.os, 'Windows Server 2016 (typed)', 'a typed value stays'); assert.equal(b.src.os, undefined);
  assert.equal(c.os, undefined, 'cleared by hand: never filled');
  assert.equal(d.os, undefined, 'excluded: fields stay'); assert.deepEqual(d.ad, { logon: '2026-10-20', created: '2020-01-02' }, 'what AD says is still kept');
  assert.equal(applyComputers(s, list, NOW), 0, 'nothing changes the second time');
  // Settings turned AD filling off: the account is still read, no field is filled
  const s2 = { ...state([{ id: 'e', name: 'SRV-01', status: 'active' }]), fillAd: false };
  applyComputers(s2, list, NOW);
  assert.equal(s2.objs[0].os, undefined); assert.equal(s2.objs[0].inAd, true);
});

test('who wins: hand, then Lansweeper, then Graph, then AD', () => {
  const s = state([{ id: 'p', name: 'PC-1', serial: 'S1', status: 'active' }]);
  const o = s.objs[0];
  applyComputers(s, [{ name: 'PC-1', dns: '', groups: [], os: 'Windows 10 Enterprise (10.0.22631)', domain: '', logon: '', created: '' }], NOW);
  assert.equal(o.src.os, 'ad');
  // Graph knows better than AD
  applyGraph(s, [rec()], NOW);
  assert.equal(o.os, 'Windows 11 Enterprise 10.0.22631'); assert.equal(o.src.os, 'graph');
  assert.match(s.history.p.map(h => h.msg).join('\n'), /Intune: Operating system changed from Windows 10 Enterprise/);
  // AD does not take it back
  applyComputers(s, [{ name: 'PC-1', dns: '', groups: [], os: 'Windows 10 Enterprise (10.0.22631)', domain: '', logon: '', created: '' }], NOW);
  assert.equal(o.src.os, 'graph');
  // Lansweeper's value is Lansweeper's, and noted so
  mergeRecords(s, [{ name: 'PC-1', serial: 'S1', os: 'Windows 11 Enterprise (10.0.22631)', ref: '7' }], NOW);
  assert.equal(o.os, 'Windows 11 Enterprise (10.0.22631)'); assert.equal(o.src.os, 'ls');
  // and Graph only fills gaps on a field Lansweeper fills in (the same build; a higher one is the newer OS, sync-map.test.js)
  applyGraph(s, [rec({ os: 'Windows 11 Enterprise 10.0.22631.4460' })], NOW);
  assert.equal(o.os, 'Windows 11 Enterprise (10.0.22631)');
  // a field Lansweeper does not fill in (policy off) on a linked device: Graph still replaces AD and refreshes its own
  const s2 = { ...state([{ id: 'q', name: 'PC-1', serial: 'S1', status: 'active', feed: { sys: 'Lansweeper', ref: '8' } }]), policy: { os: false } };
  applyComputers(s2, [{ name: 'PC-1', dns: '', groups: [], os: 'Windows 10 Enterprise (10.0.19045)', domain: '', logon: '', created: '' }], NOW);
  applyGraph(s2, [rec()], NOW);
  assert.equal(s2.objs[0].os, 'Windows 11 Enterprise 10.0.22631'); assert.equal(s2.objs[0].src.os, 'graph');
  applyGraph(s2, [rec({ os: 'Windows 11 Enterprise 10.0.26100' })], NOW);
  assert.equal(s2.objs[0].os, 'Windows 11 Enterprise 10.0.26100');
  // a value typed by hand: fillField leaves it
  const t = { id: 't', os: 'typed' };
  assert.equal(fillField(null, t, 'os', 'Windows 11', 'graph', 'now'), false);
  assert.equal(fillField(null, { id: 'h', os: 'typed', src: { os: 'hand' } }, 'os', 'Windows 11', 'graph', 'now'), false, 'noted as typed by hand');
  assert.equal(fillField(null, { id: 'l', os: 'from LS', src: { os: 'ls' } }, 'os', 'Windows 11', 'ad', 'now'), false, 'Lansweeper\'s value');
  // a device Lansweeper brings in: every value it came with is noted as Lansweeper's
  const n = { objs: [], rels: [], policy: {}, feedOn: true, locs: ['HQ'], seq: 100, codeN: 0, rseq: 0, intake: { lansweeper: 'direct' }, history: {} };
  mergeRecords(n, [{ name: 'PC-9', serial: 'S9', os: 'Windows 11', ip: '10.0.0.9', location: 'HQ', ref: '9' }], NOW);
  assert.deepEqual(n.objs[0].src, { ip: 'ls', os: 'ls', loc: 'ls' });
});

test('Graph: a value typed that matches it stays the page\'s, phone details are kept, and Settings can turn filling off', () => {
  const s = state([{ id: 'p', name: 'PC-1', serial: 'S1', status: 'active', model: 'HP EliteBook' }]);
  applyGraph(s, [rec()], NOW);
  assert.equal(s.objs[0].src && s.objs[0].src.model, undefined, 'the same value as Graph has: not marked as Graph\'s');
  const records = toRecords([{ id: 'e1', deviceId: 'a9', displayName: 'iPhone Ana', trustType: 'Workplace' }],
    [{ id: 'm9', azureADDeviceId: 'a9', deviceName: 'iPhone Ana', serialNumber: 'F2', operatingSystem: 'iOS', osVersion: '18.1', imei: '35 123456 789012 3', phoneNumber: '+41 79 123 45 67',
      managedDeviceOwnerType: 'company', freeStorageSpaceInBytes: 32 * 2 ** 30, totalStorageSpaceInBytes: 128 * 2 ** 30 }]);
  assert.equal(records[0].imei, '351234567890123'); assert.equal(records[0].phone, '+41 79 123 45 67'); assert.equal(records[0].ownership, 'Company'); assert.equal(records[0].free, '32 GB');
  const s2 = state([{ id: 'i', name: 'iPhone Ana', serial: 'F2', status: 'active' }]);
  applyGraph(s2, records, NOW);
  const g = s2.objs[0].graph;
  assert.deepEqual([g.imei, g.phone, g.ownership, g.free], ['351234567890123', '+41 79 123 45 67', 'Company', '32 GB']);
  // how it was enrolled, its Intune certificate, an Android phone's patch level and its carrier
  const [r2] = toRecords([{ id: 'e2', deviceId: 'a8', displayName: 'Pixel Ben', trustType: 'Workplace' }],
    [{ id: 'm8', azureADDeviceId: 'a8', deviceName: 'Pixel Ben', serialNumber: 'G1', operatingSystem: 'Android', deviceEnrollmentType: 'windowsAzureADJoinUsingDeviceAuth', enrollmentProfileName: 'Kiosk',
      managementCertificateExpirationDate: '2027-03-01T10:00:00Z', androidSecurityPatchLevel: '2026-06-01', subscriberCarrier: 'Swisscom' },
     { id: 'm7', azureADDeviceId: 'a7', deviceName: 'Odd', serialNumber: 'G2', managementCertificateExpirationDate: '0001-01-01T00:00:00Z', androidSecurityPatchLevel: 'unknown', deviceEnrollmentType: 'somethingNew' }]);
  assert.deepEqual([r2.enrollType, r2.enrollProfile, r2.certExpires, r2.patch, r2.carrier], ['Autopilot (self-deploying or pre-provisioned)', 'Kiosk', '2027-03-01', '2026-06-01', 'Swisscom']);
  const s4 = state([{ id: 'x', name: 'Pixel Ben', serial: 'G1', status: 'active' }]);
  applyGraph(s4, [r2], NOW);
  assert.equal(s4.objs[0].graph.patch, '2026-06-01');
  const rep = graphFieldReport([{ ...r2, intune: true }, { intune: true, category: '' }, { intune: false, carrier: 'x' }], true);
  assert.equal(rep.managed, 2); assert.equal(rep.fields.patch, 1); assert.equal(rep.fields.carrier, 1); assert.equal(rep.fallback, true);
  const s3 = { ...state([{ id: 'q', name: 'PC-1', serial: 'S1', status: 'active' }]), fillGraph: false };
  applyGraph(s3, [rec()], NOW);
  assert.equal(s3.objs[0].os, undefined); assert.equal(s3.objs[0].graph.compliance, 'compliant', 'what Graph reports is still kept');
});

test('department from Entra for anyone without one, and it gives way to the directory and Lansweeper', () => {
  const s = state([]);
  s.users = [{ id: 'u1', login: 'ana', name: 'Ana', source: 'ldap' }, { id: 'u2', login: 'ben', name: 'Ben', source: 'local', dept: 'Typed' }];
  applyGraphPeople(s, [{ id: 'e1', userPrincipalName: 'ana@x.ch', onPremisesSamAccountName: 'ana', displayName: 'Ana', department: 'Finance' },
    { id: 'e2', userPrincipalName: 'ben@x.ch', onPremisesSamAccountName: 'ben', displayName: 'Ben', department: 'Sales' }], 'match', NOW);
  assert.equal(s.users[0].dept, 'Finance'); assert.equal(s.users[0].deptFrom, 'entra');
  assert.equal(s.users[1].dept, 'Typed', 'a department typed here stays');
});

test('computer accounts the inventory does not have are listed, and added on request with what AD knows', () => {
  const s = { ...state([{ id: 'a', name: 'PC-1', status: 'active' }, { id: 'r', name: 'OLD-PC', status: 'retired' }, { id: 'f', name: 'srv-9.corp.ch', status: 'active' }]), typeRules: undefined, seq: 100, codeN: 3 };
  const comp = (name, over) => ({ name, dns: name.toLowerCase() + '.corp.ch', groups: [], os: 'Windows 11 Enterprise (10.0.22631)', domain: 'corp.ch', logon: '2026-10-20', created: '2024-01-02', ou: 'Clients', disabled: false, ...over });
  const counts = listAdUnmatched(s, [comp('PC-1'), comp('OLD-PC'), comp('SRV-9', { os: 'Windows Server 2022 Standard' }), comp('NB-20', { groups: ['GPO-Laptops'] }),
    comp('PC-OFF', { disabled: true }), comp('SRV-NEW', { os: 'Windows Server 2022 Standard (10.0.20348)', ou: 'Servers' })]);
  assert.deepEqual(s.adUnmatched.map(d => d.name), ['NB-20', 'SRV-NEW'], 'in the inventory (also retired, also by DNS name) or disabled: not listed');
  assert.deepEqual(counts, { adUnmatched: 2, adDisabled: 1 });
  assert.equal(adType(s, { name: 'NB-20', os: 'Windows 11 Enterprise' }), 'notebook', 'the type rules on the name');
  assert.equal(adType(s, { name: 'SRV-NEW', os: 'Windows Server 2022 Standard' }), 'server', 'a server by its system');
  assert.equal(adType(s, { name: 'WS-17', os: 'Windows 10 Pro' }), 'pc', 'another Windows computer is a PC');

  const added = addFromAd(s, ['nb-20'], 'Ana', NOW);
  assert.equal(added.length, 1);
  const o = s.objs.find(x => x.id === added[0]);
  assert.equal(o.name, 'NB-20'); assert.equal(o.type, 'notebook'); assert.equal(o.code, 'INV-0004');
  assert.equal(o.os, 'Windows 11 Enterprise (10.0.22631)'); assert.equal(o.domain, 'corp.ch');
  assert.deepEqual(o.src, { name: 'ad', os: 'ad', domain: 'ad' }, 'marked as from AD (its name too), so Lansweeper and Intune can replace the values');
  assert.equal(o.inAd, true); assert.deepEqual(o.ad, { logon: '2026-10-20', created: '2024-01-02' }); assert.deepEqual(o.adGroups, ['GPO-Laptops']);
  assert.match(s.history[o.id][0].msg, /Added from Active Directory by Ana/);
  assert.deepEqual(s.adUnmatched.map(d => d.name), ['SRV-NEW'], 'an added one leaves the list');
  // the device Lansweeper brought in since the sync is not added a second time
  s.objs.push({ id: 'x', name: 'srv-new', status: 'active' });
  assert.equal(addFromAd(s, 'all', 'Ana', NOW).length, 0);
  assert.equal(s.adUnmatched.length, 0);
});

test('found devices go straight in by default, except ones not seen for long; a source set to wait makes them all wait in Pending devices', () => {
  const comp = (name, logon) => ({ id: name.toLowerCase(), name, os: 'Windows 11 Enterprise', domain: 'corp.ch', ...(logon ? { logon } : {}) });
  const s = { ...state([]), seq: 100, codeN: 0, intake: { ad: 'review' }, adUnmatched: [comp('PC-NEW', '2026-10-20'), comp('PC-OLD', '2025-01-01'), comp('PC-NEVER')] };
  assert.deepEqual(intakeFromAd(s, NOW), { direct: 0, review: 3 });
  assert.deepEqual(s.objs.map(o => [o.name, o.review && o.review.src]), [['PC-NEW', 'ad'], ['PC-OLD', 'ad'], ['PC-NEVER', 'ad']]);
  assert.match(s.history[s.objs[0].id][0].msg, /: pending$/);
  assert.deepEqual(s.adUnmatched, [], 'the list is used up');

  const t = { ...state([]), seq: 100, codeN: 0, adUnmatched: [comp('PC-NEW', '2026-10-20'), comp('PC-OLD', '2025-01-01')] };
  assert.deepEqual(intakeFromAd(t, NOW), { direct: 1, review: 1 });
  assert.equal(t.objs.find(o => o.name === 'PC-NEW').review, undefined, 'straight in');
  assert.ok(Date.parse(t.objs.find(o => o.name === 'PC-NEW').added), 'with the date it was added');
  assert.equal(t.objs.find(o => o.name === 'PC-OLD').review.src, 'ad', 'no logon for long: still waits');

  const g = { ...state([]), seq: 100, codeN: 0, intake: { graph: 'review' }, graphUnmatched: [{ id: 'm1', name: 'iPhone Ana', platform: 'iOS', lastSync: '2026-10-26T08:00:00Z' }, { id: 'm2', name: 'OLD-TAB', platform: 'Android', lastSync: '2025-02-01T08:00:00Z' }] };
  assert.deepEqual(intakeFromGraph(g, NOW), { direct: 0, review: 2 });
  assert.deepEqual(g.objs.map(o => [o.name, o.type, o.review.src]), [['iPhone Ana', 'ios', 'graph'], ['OLD-TAB', 'android', 'graph']]);
  const h = { ...state([]), seq: 100, codeN: 0, graphUnmatched: g.objs.length ? [{ id: 'm1', name: 'iPhone Ana', platform: 'iOS', lastSync: '2026-10-26T08:00:00Z' }, { id: 'm2', name: 'OLD-TAB', platform: 'Android', lastSync: '2025-02-01T08:00:00Z' }] : [] };
  assert.deepEqual(intakeFromGraph(h, NOW), { direct: 1, review: 1 });
  // a device that waits (or was ignored) is in the inventory's list, so no sync offers it again
  g.graphUnmatched = [{ id: 'm1', name: 'iPhone Ana', platform: 'iOS', lastSync: '2026-10-26T08:00:00Z' }];
  assert.deepEqual(intakeFromGraph(g, NOW), { direct: 0, review: 0 });
});

test('a computer account tells who manages it, where it is and what it runs, and its description fills the purpose', () => {
  const c = computerOf({ cn: ['SQL-01'], description: ['ERP database'], managedby: ['CN=Anna Muster,OU=IT,DC=corp,DC=ch'], location: ['Server room'],
    serviceprincipalname: ['MSSQLSvc/sql-01.corp.ch:1433', 'HOST/SQL-01', 'TERMSRV/SQL-01', 'RestrictedKrbHost/SQL-01', 'HTTP/sql-01.corp.ch'] });
  assert.equal(c.description, 'ERP database');
  assert.equal(c.managedBy, 'Anna Muster');
  assert.equal(c.location, 'Server room');
  assert.deepEqual(c.services, ['Remote Desktop', 'SQL Server', 'Web']);
  const s = state([{ id: 'a', name: 'SQL-01', status: 'active' }, { id: 'b', name: 'SQL-02', status: 'active', purpose: 'typed' }]);
  s.locs = ['Server room'];
  applyComputers(s, [{ ...c, groups: [], logon: '2026-10-20' }, { ...c, name: 'SQL-02', location: 'Somewhere new', groups: [] }], NOW);
  const [a, b] = s.objs;
  assert.equal(a.purpose, 'ERP database'); assert.equal(a.src.purpose, 'ad');
  assert.equal(a.loc, 'Server room', 'a location the inventory knows by that name');
  assert.equal(b.purpose, 'typed', 'a purpose typed is kept');
  assert.equal(b.loc, undefined, 'a location the inventory does not know is not made up');
  assert.deepEqual(a.ad, { logon: '2026-10-20', managedBy: 'Anna Muster', location: 'Server room', description: 'ERP database', services: ['Remote Desktop', 'SQL Server', 'Web'] });
  assert.doesNotThrow(() => checkState(JSON.parse(JSON.stringify({ ...s, objs: s.objs.map(o => ({ ...o, type: 'server' })) }))));
});

test('a person gets title, phones, office, manager and e-mail from the directory, or from Entra when the directory has none', () => {
  const p = profileOf({ samaccountname: ['amu'], displayname: ['Anna Muster'], title: ['IT lead'], telephonenumber: ['+41 44 000 00 00'], mobile: [''],
    physicaldeliveryofficename: ['B2.14'], manager: ['CN=Ben Boss,OU=Staff,DC=corp,DC=ch'], mail: ['anna@corp.ch'] }, { loginAttr: 'sAMAccountName' });
  assert.deepEqual(p.profile, { title: 'IT lead', phone: '+41 44 000 00 00', office: 'B2.14', manager: 'Ben Boss', mail: 'anna@corp.ch' });
  const s = { users: [{ id: 'u1', login: 'amu', name: 'Anna Muster', source: 'ldap', profile: { ...p.profile, from: 'ldap' } }, { id: 'u2', login: 'cco', name: 'Carl Co', source: 'local' }], objs: [] };
  const entra = [
    { id: 'e1', userPrincipalName: 'amu@corp.ch', displayName: 'Anna Muster', onPremisesSamAccountName: 'amu', jobTitle: 'Other title', mobilePhone: '+41 79 1' },
    { id: 'e2', userPrincipalName: 'cco@corp.ch', displayName: 'Carl Co', onPremisesSamAccountName: 'cco', jobTitle: 'Accountant', businessPhones: ['+41 44 2'], manager: { displayName: 'Ben Boss' } },
  ];
  applyGraphPeople(s, entra, 'match', NOW);
  assert.equal(s.users[0].profile.title, 'IT lead', 'the directory wins: Entra has it from there');
  assert.deepEqual(s.users[1].profile, { title: 'Accountant', phone: '+41 44 2', manager: 'Ben Boss', from: 'entra' });
  applyGraphPeople(s, [{ ...entra[0] }, { ...entra[1], jobTitle: '', businessPhones: [], manager: null }], 'match', NOW);
  assert.equal(s.users[1].profile, undefined, 'what Entra no longer says goes');
});

test('Autopilot: a known serial gets its group tag; an unknown one waits in Pending devices until Intune names it', () => {
  const s = state([{ id: 'a', name: 'NB-1', serial: 'SER1', status: 'active', type: 'notebook' }]);
  s.intake = { graph: 'review' };   /* set to wait: an unknown serial waits until Intune names it */
  s.seq = 100; s.codeN = 0;
  const r = applyAutopilot(s, [
    { serialNumber: 'SER1', groupTag: 'Sales', purchaseOrderIdentifier: 'PO-7', enrollmentState: 'enrolled', model: 'HP', lastContactedDateTime: '2026-10-20T08:00:00Z' },
    { serialNumber: 'SER2', groupTag: 'Lab', model: 'Surface Laptop 5', manufacturer: 'Microsoft', enrollmentState: 'notContacted' },
  ], NOW);
  assert.equal(r.autopilot, 1, 'devices the inventory had'); assert.equal(r.autopilotNew, 1);
  assert.equal(s.objs[0].autopilot.groupTag, 'Sales');
  assert.equal(s.objs[0].autopilot.order, 'PO-7');
  const n = s.objs[1];
  assert.equal(n.name, 'SER2'); assert.equal(n.serial, 'SER2'); assert.equal(n.review.src, 'graph');
  applyAutopilot(s, [{ serialNumber: 'SER2', groupTag: 'Lab' }], NOW);
  assert.equal(s.objs.length, 2, 'not added twice');
  assert.equal(s.objs[0].autopilot, undefined, 'out of Autopilot: what it said goes');
});

test('a name with a comma in a DN is read whole', () => {
  assert.equal(cnOf('CN=Doe\\, John,OU=Staff,DC=corp'), 'Doe, John');
  assert.equal(cnOf('CN=Sales\\2C Zurich,OU=Groups'), 'Sales, Zurich');
  assert.equal(computerOf({ cn: ['PC'], managedby: ['CN=Smith\\, Ann,OU=IT'] }).managedBy, 'Smith, Ann');
});

test('a directory entry without title or phones keeps what Entra gave: the two syncs do not take it from each other', () => {
  const s = { users: [{ id: 'u1', login: 'amu', name: 'Anna', source: 'ldap', profile: { title: 'Lead', from: 'entra' } }], objs: [] };
  applyGraphPeople(s, [{ id: 'e1', userPrincipalName: 'amu@corp.ch', displayName: 'Anna', onPremisesSamAccountName: 'amu', jobTitle: 'Lead' }], 'match', NOW);
  assert.deepEqual(s.users[0].profile, { title: 'Lead', from: 'entra' });
});

test('Autopilot: Intune\'s name is not given when another device has it; a model renamed in Settings stays renamed', () => {
  const s = state([{ id: 'a', name: 'SER9', serial: 'SER9', status: 'active', type: 'pc', autopilot: { groupTag: 'X' } }, { id: 'b', name: 'PC-9', status: 'active', type: 'pc', inAd: true }]);
  s.modelMap = { 'HP EliteBook': 'EliteBook 840' };
  applyGraph(s, [rec({ name: 'PC-9', serial: 'SER9' })], NOW);
  // the AD account of a hybrid join: it waits in Pending as this device's second record, and Intune's name is given
  assert.equal(s.objs[0].name, 'PC-9', 'named as in Intune');
  assert.ok(s.objs[1].review && s.objs[1].review.src === 'ad', 'the AD-only device waits, to be merged');
  assert.ok(s.history.b.some(h => /set up with Autopilot/.test(h.msg)), 'said why');
  assert.equal(s.objs[0].model, 'EliteBook 840', 'the renamed model, not Intune\'s');
  // a device of that name another sync knows (Lansweeper) is another machine: the name is not given, nothing waits
  const u = state([{ id: 'a', name: 'SER8', serial: 'SER8', status: 'active', type: 'pc', autopilot: { groupTag: 'X' } }, { id: 'b', name: 'PC-8', status: 'active', type: 'pc', inAd: true, feed: { sys: 'Lansweeper', ref: '7' } }]);
  applyGraph(u, [rec({ name: 'PC-8', serial: 'SER8' })], NOW);
  assert.equal(u.objs[0].name, 'SER8', 'not a second PC-8');
  assert.ok(!u.objs[1].review);
});

test('sign-in lock: an address that signed in to a login before is not locked out by failures from elsewhere', () => {
  const t = createThrottle(), now = Date.now();
  t.rememberSuccess(['login:admin', 'ip:10.0.0.5']);
  for (let i = 0; i < 20; i++) t.recordFailure(['login:admin', `ip:198.51.100.${i % 4}`], now);
  assert.equal(t.blocked(['login:admin', 'ip:198.51.100.9'], now), true, 'a new address is held off');
  assert.equal(t.blocked(['login:admin', 'ip:10.0.0.5'], now), false, 'the owner\'s address is not');
});

test('each source\'s value is kept beside the field, and a source picked for it is the only one that writes it', () => {
  const s = state([{ id: 'a', name: 'PC-1', serial: 'S1', status: 'active', type: 'pc', os: 'Win 10 (typed)', src: { os: 'hand' }, pick: { os: 'hand' } }]);
  applyGraph(s, [rec({ name: 'PC-1', serial: 'S1', os: 'Windows 11 Enterprise', lastCheckIn: '2026-10-28T07:00:00Z' })], NOW);
  applyComputers(s, [{ name: 'PC-1', dns: 'pc-1.corp.ch', groups: [], os: 'Windows 11 Enterprise (10.0.26100)', domain: 'corp.ch', logon: '2026-10-24' }], NOW);
  const o = s.objs[0];
  assert.equal(o.os, 'Win 10 (typed)', 'a value set by hand stays');
  assert.deepEqual(o.vals.os, { graph: ['Windows 11 Enterprise', '2026-10-28T07:00:00Z'], ad: ['Windows 11 Enterprise (10.0.26100)', '2026-10-24'] });
  // picked: AD writes it from now on, Intune does not
  o.pick = { os: 'ad' };
  applyGraph(s, [rec({ name: 'PC-1', serial: 'S1', os: 'Windows 11 Enterprise', lastCheckIn: '2026-10-28T08:00:00Z' })], NOW);
  assert.equal(o.os, 'Win 10 (typed)', 'Intune is not the picked source');
  applyComputers(s, [{ name: 'PC-1', dns: 'pc-1.corp.ch', groups: [], os: 'Windows 11 Enterprise (10.0.26100)', domain: 'corp.ch', logon: '2026-10-24' }], NOW);
  assert.equal(o.os, 'Windows 11 Enterprise (10.0.26100)'); assert.equal(o.src.os, 'ad');
  assert.doesNotThrow(() => checkState(JSON.parse(JSON.stringify(s))));
});

test('a location picked from AD is not taken back by Lansweeper; Intune\'s values go when the device leaves Intune', () => {
  const s = state([{ id: 'a', name: 'PC-1', serial: 'S1', status: 'active', type: 'pc', loc: 'Zurich', src: { loc: 'ad' }, pick: { loc: 'ad' }, feed: { sys: 'Lansweeper', ref: '7' }, ovr: {} }]);
  s.locs = ['Zurich', 'Bern']; s.policy = { ...s.policy, loc: true };
  mergeRecords(s, [{ name: 'PC-1', serial: 'S1', location: 'Bern', ref: '7' }], NOW);
  assert.equal(s.objs[0].loc, 'Zurich', 'the picked source keeps it');
  assert.deepEqual(s.objs[0].vals.loc.ls[0], 'Bern', 'Lansweeper\'s location is on offer');
  applyGraph(s, [rec({ name: 'PC-1', serial: 'S1', os: 'Windows 11' })], NOW);
  assert.ok(s.objs[0].vals.os.graph);
  applyGraph(s, [], NOW);
  assert.equal((s.objs[0].vals.os || {}).graph, undefined, 'gone from Intune: not offered any more');
});

test('an AD location text fills the location of a device when it names a room here or is mapped to one, never as free text', () => {
  const s = { ...state([{ id: 'a', name: 'PC-A', status: 'active' }, { id: 'b', name: 'PC-B', status: 'active' }, { id: 'c', name: 'PC-C', status: 'active' }]), locs: ['Bern / EG', 'Bern / 3. OG'], adLocMap: { 'Raum 3.12': 'Bern / 3. OG' } };
  const comp = (name, location) => ({ name, dns: name.toLowerCase() + '.corp.example', groups: [], os: '', domain: '', logon: '2026-10-22', created: '', location });
  applyComputers(s, [comp('PC-A', 'bern / eg'), comp('PC-B', 'Raum 3.12'), comp('PC-C', 'Lager hinten')], NOW);
  assert.deepEqual(s.objs.map(o => o.loc || ''), ['Bern / EG', 'Bern / 3. OG', '']);
  assert.equal(s.objs[2].ad.location, 'Lager hinten', 'kept on the account, to be used in Settings');
  assert.throws(() => checkState({ objs: [], rels: [], users: [], locs: [], types: {}, history: {}, adLocMap: { x: 5 } }), /Location texts map to rooms/);
});

test('a second record named by the DNS name: the AD account stays with the device of its own name, and Lansweeper puts the record in Pending devices', () => {
  const s = state([
    { id: 'n', name: 'NB-35', serial: 'MP2V76BR', status: 'active', type: 'notebook' },
    { id: 'd', name: 'nb-35.corp.example', status: 'active', type: 'other', mac: '64:c9:01:e3:9c:d1' },
    { id: 'x', name: 'nb-99.corp.example', status: 'active', type: 'other' },
  ]);
  const comp = name => ({ name, dns: name.toLowerCase() + '.corp.example', groups: ['G_Clients'], os: 'Windows 11 Business (10.0.26200)', domain: 'corp.example', logon: '2026-10-22', created: '2026-10-02', description: 'Desk 4' });
  applyComputers(s, [comp('NB-35'), comp('NB-99')], NOW);
  const [n, d, x] = s.objs;
  assert.equal(n.inAd, true); assert.deepEqual(n.adGroups, ['G_Clients']); assert.equal(n.purpose, 'Desk 4');
  assert.equal(d.inAd, undefined, 'the DNS-named record does not get the account of NB-35');
  assert.equal(d.adGroups, undefined); assert.equal(d.os, undefined); assert.equal(d.purpose, undefined);
  assert.equal(x.inAd, true, 'with no device named NB-99, the DNS name still finds its account');

  // Lansweeper: a new record named nb-35.corp.example with no serial waits in Pending devices, even when new devices go straight in
  const t = { ...state([{ id: 'n', name: 'NB-35', serial: 'MP2V76BR', status: 'active', type: 'notebook' }]), intake: { lansweeper: 'direct' }, feedOn: true, codeN: 1, seq: 100 };
  mergeRecords(t, [{ name: 'nb-35.corp.example', serial: '', ip: '10.1.2.104', mac: '64:c9:01:e3:9c:d1', model: 'INVENTEC Corporation', ref: '18257' },
    { name: 'nb-77.corp.example', serial: '', ip: '10.1.2.105', ref: '18258' },
    { name: 'NB-36', serial: 'S36', ip: '10.1.2.106', ref: '18259' }], NOW);
  const by = name => t.objs.find(o => o.name === name);
  assert.equal(by('nb-35.corp.example').review.src, 'lansweeper', 'a probable second record of NB-35 waits');
  assert.equal(by('nb-77.corp.example').review, undefined, 'no device named nb-77: added as Settings says');
  assert.equal(by('NB-36').review, undefined);

  // after Clear inventory both are new: the DNS-named record comes first in the push and is still known as the second one
  const u = { ...state([]), intake: { lansweeper: 'direct' }, feedOn: true, codeN: 1, seq: 100 };
  mergeRecords(u, [{ name: 'nb-35.corp.example', serial: '', ip: '10.1.2.104', ref: '18257' }, { name: 'NB-35', serial: 'MP2V76BR', ip: '10.1.2.107', ref: '18200' }], NOW);
  assert.equal(u.objs.find(o => o.name === 'nb-35.corp.example').review.src, 'lansweeper', 'in Pending devices, whatever the order of the push');
  assert.equal(u.objs.find(o => o.name === 'NB-35').review, undefined, 'the device itself goes in as Settings says');

  // with "Merge second records" on, the record is no device: it is NB-35's docking station, an attachment kept by its MAC
  // address (not its changing IP address); the next push changes nothing, a new MAC is noted
  const w = { ...state([]), feedOn: true, mergeTwins: true, codeN: 1, seq: 100, policy: { ip: true } };
  mergeRecords(w, [{ name: 'nb-35.corp.example', serial: '', ip: '10.1.2.104', mac: '64:c9:01:e3:9c:d1', ref: '18257' }, { name: 'NB-35', serial: 'MP2V76BR', ip: '10.1.2.107', ref: '18200' }], NOW);
  assert.deepEqual(w.objs.map(o => o.name), ['NB-35'], 'no second device');
  assert.deepEqual(w.objs[0].accessories, [{ name: 'Docking station', kind: 'Dock', mac: '64:c9:01:e3:9c:d1', seenAs: 'nb-35.corp.example', ref: '18257' }]);
  assert.equal(w.objs[0].nics, undefined, 'no adapter of the device');
  const before = (w.history[w.objs[0].id] || []).length;
  mergeRecords(w, [{ name: 'NB-35', serial: 'MP2V76BR', ip: '10.1.2.107', ref: '18200' }, { name: 'nb-35.corp.example', serial: '', ip: '10.1.2.110', mac: '64:c9:01:e3:9c:d1', ref: '18257' }], NOW);
  assert.equal(w.history[w.objs[0].id].length, before, 'a new address alone changes nothing');
  mergeRecords(w, [{ name: 'nb-35.corp.example', serial: '', ip: '10.1.2.111', mac: '64:c9:01:e3:9c:ff', ref: '18257' }], NOW);
  assert.equal(w.objs[0].accessories[0].mac, '64:c9:01:e3:9c:ff');
  // a dock merged in as an adapter by 0.9.61 moves to the attachments with the next push of its record
  w.objs[0].nics = [{ name: 'Dock / USB adapter', ip: '10.1.2.104', merged: 'nb-35.corp.example' }];
  mergeRecords(w, [{ name: 'nb-35.corp.example', serial: '', ip: '10.1.2.111', mac: '64:c9:01:e3:9c:ff', ref: '18257' }], NOW);
  assert.equal(w.objs[0].nics, undefined); assert.equal(w.objs[0].accessories.length, 1);
  // an adapter merged in before (merged) stays when Lansweeper sends the device's own adapters
  w.objs[0].nics = [{ name: 'Second record', ip: '10.1.2.120', merged: 'old' }];
  mergeRecords(w, [{ name: 'NB-35', serial: 'MP2V76BR', ip: '10.1.2.107', ref: '18200', nics: [{ name: 'Wi-Fi', ip: '10.1.3.9' }] }], NOW);
  assert.deepEqual(w.objs[0].nics.map(n => [n.name, n.ip]), [['Wi-Fi', '10.1.3.9'], ['Second record', '10.1.2.120']]);
  // a device the sync leaves alone (detached) gets no dock; one that takes it gets a history line
  const v = { ...state([{ id: 'n', name: 'NB-50', serial: 'S50', status: 'active', detached: true }, { id: 'm', name: 'NB-51', serial: 'S51', status: 'active' }]), feedOn: true, mergeTwins: true, codeN: 1, seq: 100, policy: { ip: true } };
  mergeRecords(v, [{ name: 'nb-50.corp.example', serial: '', ip: '10.1.2.150', ref: '1' }, { name: 'nb-51.corp.example', serial: 'To be filled by O.E.M.', ip: '10.1.2.151', ref: '2' }], NOW);
  assert.equal(v.objs.find(o => o.id === 'n').accessories, undefined, 'detached: left alone');
  assert.deepEqual(v.objs.find(o => o.id === 'm').accessories.map(a => a.seenAs), ['nb-51.corp.example'], 'a placeholder serial is no serial');
  assert.match(v.history.m[0].msg, /nb-51\.corp\.example merged in as a docking station/);
  // a retired device of that name in the push makes no record a second one of it
  const rx = { ...state([{ id: 'r9', name: 'PC9', serial: 'S9', status: 'retired' }]), intake: { lansweeper: 'direct' }, feedOn: true, codeN: 1, seq: 100 };
  mergeRecords(rx, [{ name: 'PC9', serial: 'S9', ref: '9' }, { name: 'pc9.corp.example', serial: '', ip: '10.1.2.9', ref: '10' }], NOW);
  assert.equal(rx.objs.find(o => o.name === 'pc9.corp.example').review, undefined);
  const ok = { objs: [], rels: [], users: [], locs: [], types: {}, history: {} };
  checkState({ ...ok, mergeTwins: true, objs: [{ id: 'x', code: 'INV-0001', type: 'pc', name: 'nb-1.corp.example', status: 'active', excluded: true, notTwin: true, review: { src: 'lansweeper', at: '2026-10-27 10:00', ignored: '2026-10-27 10:05', merged: 'o1' } }] });
  assert.throws(() => checkState({ ...ok, objs: [{ id: 'x', code: 'INV-0001', type: 'pc', name: 'nb-1.corp.example', status: 'active', notTwin: 'no' }] }), /not a duplicate/);
  assert.throws(() => checkState({ ...ok, mergeTwins: 'yes' }), /mergeTwins is on or off/);
});

test('a device\'s old overrides (o.ovr) become picks: false is By hand, true is Lansweeper only where the policy says otherwise', async () => {
  const { liftOvr } = await import('../server/fill.js');
  const policy = { os: true, user: false, software: true, links: false };
  const o = { id: 'x', name: 'PC-1', ovr: { os: false, user: true, ip: true, type: false, software: false, links: true }, pick: { ip: 'graph' } };
  assert.equal(liftOvr(o, policy), true);
  assert.equal(o.ovr, undefined, 'o.ovr goes');
  assert.deepEqual(o.pick, { ip: 'graph', os: 'hand', user: 'ls', type: 'hand', software: 'hand', links: 'ls' },
    'a pick already there stays; true only where the policy would not give the field to Lansweeper');
  const p = { id: 'y', name: 'PC-2', ovr: { os: true } };
  liftOvr(p, policy);
  assert.equal(p.pick, undefined, 'true where the policy says so already: automatic, nothing to keep');
  assert.equal(liftOvr({ id: 'z', name: 'PC-3' }, policy), false, 'nothing to do');
});

test('managed service accounts are no computers: the computer search leaves them out', () => {
  assert.match(COMPUTER_FILTER, /^\(&\(objectClass=computer\)/);
  for (const c of ['msDS-GroupManagedServiceAccount', 'msDS-ManagedServiceAccount', 'msDS-DelegatedManagedServiceAccount']) assert.ok(COMPUTER_FILTER.includes(`(!(objectClass=${c}))`), c);
});

test('AD objectGUID: read as AD writes it; a computer renamed in AD stays one device, renamed, and is not offered again', async () => {
  const { guidText } = await import('../server/ldap.js');
  const { applyComputers, listAdUnmatched } = await import('../server/ldap-sync.js');
  const { checkState } = await import('../server/state.js');
  // 2b1a0c5f-4d3e-... : the first three parts are stored in reverse byte order
  assert.equal(guidText(Buffer.from('5f0c1a2b3e4d1f60a1b2c3d4e5f60718', 'hex')), '2b1a0c5f-4d3e-601f-a1b2-c3d4e5f60718');
  assert.equal(guidText(Buffer.from('00', 'hex')), '');
  const G = '2b1a0c5f-4d3e-601f-a1b2-c3d4e5f60718';
  assert.equal(computerOf({ cn: ['PC-1'], objectguid: [G.toUpperCase()] }).guid, G);
  assert.equal(computerOf({ cn: ['PC-1'], objectguid: ['\u0000garbage'] }).guid, '', 'only a GUID');
  const s = state([{ id: 'o1', code: 'INV-0001', type: 'pc', name: 'OLD-01', serial: 'SN9', status: 'active', feed: { sys: 'Lansweeper', ref: '9' } }]);
  applyComputers(s, [computerOf({ cn: ['OLD-01'], objectguid: [G] })], NOW);
  assert.equal(s.objs[0].adGuid, G, 'tied to the account by its id');
  // renamed in AD: the same device, now named NEW-01; the account is not offered as a new device
  const renamed = [computerOf({ cn: ['NEW-01'], dnshostname: ['new-01.corp.example'], objectguid: [G] })];
  applyComputers(s, renamed, NOW);
  assert.equal(s.objs[0].name, 'NEW-01'); assert.ok(s.objs[0].inAd && !s.objs[0].adGone);
  assert.ok(s.history.o1.some(h => /Active Directory: Name changed from OLD-01 to NEW-01: the computer account was renamed/.test(h.msg)));
  assert.equal(listAdUnmatched(s, renamed).adUnmatched, 0);
  checkState(s);
  // a name a person gave is kept; still one device, and still not offered
  const t = state([{ id: 'o1', code: 'INV-0001', type: 'pc', name: 'Reception PC', serial: '', status: 'active', adGuid: G, pick: { name: 'hand' } }]);
  applyComputers(t, renamed, NOW);
  assert.equal(t.objs[0].name, 'Reception PC'); assert.ok(t.objs[0].inAd);
  assert.equal(listAdUnmatched(t, renamed).adUnmatched, 0);
  // a device added from the renamed account before: the old device keeps its name and the account; the namesake has none
  const u = state([{ id: 'o1', code: 'INV-0001', type: 'pc', name: 'OLD-01', serial: '', status: 'active', adGuid: G, inAd: true },
    { id: 'o2', code: 'INV-0002', type: 'pc', name: 'NEW-01', serial: '', status: 'active', inAd: true }]);
  applyComputers(u, renamed, NOW);
  assert.equal(u.objs[0].name, 'OLD-01', 'not a second NEW-01'); assert.ok(u.objs[0].inAd);
  assert.ok(!u.objs[1].inAd, 'the account is the other device\'s');
  // a re-joined computer (a new account of the same name, a new id): found by its name, tied to the new id
  const v = state([{ id: 'o1', code: 'INV-0001', type: 'pc', name: 'PC-5', serial: '', status: 'active', adGuid: G }]);
  applyComputers(v, [computerOf({ cn: ['PC-5'], objectguid: ['11111111-2222-3333-4444-555555555555'] })], NOW);
  assert.equal(v.objs[0].adGuid, '11111111-2222-3333-4444-555555555555');
});
