import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, signIn } from './helpers.js';
import { loadState, saveState, checkState } from '../server/state.js';
import { typeFor } from '../server/feed.js';
import { DEFAULT_TYPE_RULES, ruleMatches, typeByRules } from '../public/js/type-rules.js';

/* The type rules: the shipped ones, an edited list, and Apply to existing devices (preview, then only the ticked ones;
   a type set by hand is never changed). */
test('the shipped rules tell notebooks, cameras, controllers and switches from what Lansweeper calls them', () => {
  const t = (type, model, name = '', chassis = '', role = '') => typeFor({}, type, model, role, name, chassis);
  assert.equal(t('Windows', 'HP EliteDesk 800 G9', '', 'desktop', 'workstation'), 'pc');
  // firewalls, hypervisor hosts and iPhones by their name or model, whatever Lansweeper's type says
  assert.equal(t('Web', 'Fortinet, Inc. FortiGate 40F', 'FortiGate_40F_Office'), 'firewall');
  assert.equal(t('', 'FortiSwitch 108F', 'FSW-01'), 'switch', 'a Fortinet switch stays a switch');
  assert.equal(t('', 'FortiAP 231F', 'AP-01'), 'accesspoint');
  assert.equal(t('', 'VMware, Inc.', 'VMware 172.21.103.100'), 'server', 'a hypervisor host is a server');
  assert.equal(t('', 'Wistron', 'acmeesxi21.corp.local'), 'server');
  assert.equal(t('Windows', 'VMware Virtual Platform', 'srv-app01'), 'server', 'its virtual machines are servers (their Kind says virtual)');
  assert.equal(t('VMware Guest', '', 'vm-x'), 'server');
  assert.equal(t('', 'Wistron Infocomm', 'jdoe-iphone'), 'ios');
  assert.equal(t('', 'Avaya Inc', 'Avaya Inc 172.21.103.112'), 'sip');
  // naming schemes: NB for a notebook, PC for a desktop, with a number after it
  assert.equal(t('', 'Wistron InfoComm(Kunshan)Co.,Ltd.', 'ACMENB29.corp.local'), 'notebook');
  assert.equal(t('', 'INVENTEC Corporation', 'acmenb35.corp.local'), 'notebook');
  assert.equal(t('', 'Siemens AG', 'acmepc11.corp.local'), 'pc');
  assert.equal(t('', '', 'ZH-PC-0151'), 'pc');
  assert.equal(t('', '', 'ipc2-cam'), 'other', 'an IP camera named ipc is not a PC');
  assert.equal(t('', '', 'acmenb-ljEFsMk9'.toLowerCase()), 'notebook', 'an Autopilot name: prefix, nb, a hyphen and random letters');
  assert.equal(t('', '', 'acmepc-x7k2'), 'pc');
  assert.equal(t('', '', 'inb-x7k2'), 'other', 'one letter before it makes another word');
  assert.equal(t('Windows', '', 'acmepc05', '', 'server'), 'server', 'Windows saying server still wins');
  assert.equal(t('', '', 'acmepc07', 'laptop'), 'notebook', 'the chassis goes before the name');
  assert.equal(t('Windows', 'HP EliteBook 840 G10', '', '', 'workstation'), 'notebook', 'by the model');
  assert.equal(t('Windows', 'Some OEM board', '', 'notebook', 'workstation'), 'notebook', 'by the chassis');
  assert.equal(t('Windows', 'Dell Latitude 5440', '', 'laptop', 'server'), 'server', 'Windows says server: a server');
  assert.equal(t('Network device', 'Hikvision DS Series', 'DS-2CD2643G1-IZS20210301AAWR'), 'camera');
  assert.equal(t('Network device', 'Hikvision DS-7716NI-K4', 'Hikvision 172.21.103.16'), 'camera');
  assert.equal(t('WebServer', 'Saia-Burgess Controls Saia', 'Saia PCD Web-Server'), 'plc');
  assert.equal(t('Network device', 'HMS Industrial Networks', 'HMS Industrial Networks 172.21.103.102'), 'plc');
  assert.equal(t('Network device', '', 'NETGEAR GS108Ev3'), 'switch');
  assert.equal(t('Windows', 'Feller HomeServer 4', 'Feller HomeServer 4'), 'plc', 'a KNX home server is building automation');
  assert.equal(t('Windows CE', 'Microsoft Corporation Windows CE', 'HMI_Panel'), 'plc', 'an operator panel');
  assert.equal(t('Network device', 'Novar GmbH', 'Novar GmbH 172.21.103.109'), 'plc', 'Novar (Honeywell) building automation');
  assert.equal(t('Windows', 'Dell OptiPlex 7010', 'pc-hmilton'), 'pc', 'hmi as a whole word only');
  assert.equal(t('Network device', 'TAS TELEFONBAU A. SCHWABE GMBH & CO. KG', 'TAS TELEFONBAU A. SCHWABE GMBH & CO. KG'), 'pbx', 'a TAS phone system');
  assert.equal(t('Remote Access Controller', 'HPE iLO 5', 'srv01-ilo'), 'bmc', 'an iLO');
  assert.equal(t('Windows', 'VMware, Inc. VMware Virtual Platform', 'acmeapp01', '', 'server'), 'server', 'a VMware guest is a server, also with the server role');
  assert.equal(t('Windows', 'Microsoft Corporation Virtual Machine', 'acmehv-vm1', '', 'workstation'), 'pc', 'a Hyper-V guest that Windows calls a workstation: a virtual desktop, a PC');
  assert.equal(t('Remote Access Controller', 'VMware, Inc. nginx', 'HPE SimpliVity OmniStack'), 'server', 'the OmniStack controller is a (virtual) server, not an iLO');
  assert.equal(t('Network device', 'Dell iDRAC9', 'srv02-idrac'), 'bmc', 'an iDRAC');
  assert.equal(t('Network device', 'IBM IBM Integrated Management Module', 'acmeimm04.corp.local'), 'bmc', 'an IBM IMM');
  assert.equal(t('Windows', 'Dell OptiPlex 7010', 'pc-silo'), 'pc', 'ilo as a whole word only');
  assert.equal(t('Windows', 'HPE ProLiant DL380 Gen10', 'bmc-app01', '', 'server'), 'server', 'bmc in a name is not a BMC');
  assert.equal(t('Windows', 'HP EliteDesk 800 G9', 'imm-buchhaltung', 'desktop', 'workstation'), 'pc', 'imm in a name is not an IMM');
  assert.equal(t('Network device', 'Supermicro BMC', 'host7-mgmt'), 'bmc', 'BMC in the model is');
  assert.equal(t('Network device', 'Raritan Dominion KX III', 'KVM-RZ1'), 'other', 'a KVM switch');
  assert.equal(t('Network device', 'ATEN CN8000A KVM over IP', ''), 'other', 'a KVM-over-IP box');
  assert.equal(t('Windows', 'KVM', 'app-vm03', '', 'server'), 'server', 'a KVM virtual machine');
  assert.equal(t('Linux', 'Standard PC (Q35 + ICH9, 2009)', 'pve-guest'), 'server', 'a Proxmox virtual machine');
  assert.equal(t('VoIP', 'ALE International OXO050/042.001 GW_050/042', 'ALE International 172.21.103.5'), 'pbx', 'an OmniPCX Office is a phone system');
  assert.equal(t('VoIP', 'PATTON ELECTRONICS CO.', 'PATTON ELECTRONICS CO. 172.21.103.6'), 'pbx', 'a Patton VoIP gateway belongs to the phone system');
  assert.equal(t('Network device', 'Hewlett-Packard 8360-24XF2C v2 (JL722C)', 'core-sw'), 'switch', 'an Aruba CX 8360 is a switch');
  assert.equal(t('WebServer', '', '403 Forbidden'), 'other');
  assert.equal(t('Windows', '', 'acmepc11'), 'pc');
  // a short word matches a whole word only
  assert.equal(ruleMatches({ field: 'type', words: 'pc' }, { type: 'Windows PC' }), true);
  assert.equal(ruleMatches({ field: 'type', words: 'pc' }, { type: 'Saia PCD' }), false);
});

test('an edited list decides instead of the shipped one; a rule switched off is skipped; a wrong list is refused', () => {
  const rules = [{ field: 'name', words: 'acmenb', to: 'notebook', on: true }, { field: 'name', words: 'acme', to: 'server', on: false }, ...DEFAULT_TYPE_RULES];
  assert.equal(typeFor({ typeRules: rules }, 'Windows', 'INVENTEC Corporation', 'workstation', 'acmenb35.corp.local'), 'notebook');
  assert.equal(typeFor({ typeRules: rules }, 'Windows', '', 'workstation', 'acmepc11'), 'pc', 'the rule that is off is skipped');
  assert.equal(typeByRules([], { type: 'Windows' }).type, 'other', 'no rules at all: other');
  const base = { objs: [], rels: [], users: [], locs: [], types: {}, history: {} };
  checkState({ ...base, typeRules: rules });
  checkState({ ...base, typeRules: null });
  assert.throws(() => checkState({ ...base, typeRules: [{ field: 'colour', words: 'x', to: 'pc' }] }), /looks at colour/);
  assert.throws(() => checkState({ ...base, typeRules: [{ field: 'model', words: ' , ', to: 'pc' }] }), /needs words/);
  assert.throws(() => checkState({ ...base, typeRules: [{ field: 'model', words: 'x', to: 'spaceship' }] }), /does not exist/);
});

test('Apply to existing devices: a preview first, then only the ticked ones change; a type set by hand stays', async () => {
  const srv = await startServer();
  try {
    const a = await signIn(srv, 'admin', 'adminpass123');
    const dev = (id, name, type, model, assetType, extra = {}) => ({ id, code: 'INV-' + id, name, type, model, status: 'active', loc: '', ovr: {}, feed: { sys: 'Lansweeper', ref: id, assetType }, ...extra });
    const s = loadState(srv.db);
    saveState(srv.db, { ...s, objs: [
      dev('1', 'NB-1', 'pc', 'Lenovo ThinkPad T14', 'Windows'),
      dev('2', 'CAM-1', 'other', 'Hikvision DS-2CD2643G1-IZS', 'Network device'),
      dev('3', 'NB-2', 'pc', 'HP EliteBook 840', 'Windows', { pick: { type: 'hand' } }),
      dev('4', 'NB-3', 'pc', 'Dell Latitude 5440', 'Windows'),
      dev('5', 'PC-HAND', 'pc', 'Dell Latitude 7440', 'Windows'),
      { id: '6', code: 'INV-6', name: 'NB-OWN', type: 'pc', model: 'Dell Latitude 5440', status: 'active', loc: '', ovr: {}, feed: null },
      { id: '7', code: 'INV-7', name: 'ACMENB-NNpy4Omo', type: 'pc', os: 'Windows 11 Enterprise', status: 'active', loc: '', ovr: {}, feed: null, inAd: true },
    ], history: { 5: [{ t: '2026-10-01 10:00', msg: 'Type changed from Notebook to PC by Anna' }] } });
    const preview = (await srv.call('POST', '/api/feed/retype', { cookie: a.cookie, body: {} })).json.changes;
    assert.deepEqual(preview.map(x => [x.name, x.from, x.to]), [['NB-1', 'pc', 'notebook'], ['CAM-1', 'other', 'camera'], ['NB-3', 'pc', 'notebook'], ['ACMENB-NNpy4Omo', 'pc', 'notebook']],
      'set by hand (marked, or in the history) and in no source are left out; one only in Active Directory is in, by its name');
    assert.equal(preview.find(x => x.id === '7').assetType, 'Active Directory');
    assert.equal(loadState(srv.db).objs.find(o => o.id === '1').type, 'pc', 'the preview changes nothing');
    const done = (await srv.call('POST', '/api/feed/retype', { cookie: a.cookie, body: { ids: ['1', '2', '5'] } })).json;
    assert.equal(done.changed, 2, 'only ticked devices from the preview change; one set by hand does not');
    const after = loadState(srv.db);
    assert.deepEqual(after.objs.map(o => [o.name, o.type]), [['NB-1', 'notebook'], ['CAM-1', 'camera'], ['NB-2', 'pc'], ['NB-3', 'pc'], ['PC-HAND', 'pc'], ['NB-OWN', 'pc'], ['ACMENB-NNpy4Omo', 'pc']]);
    assert.match(after.history['1'][0].msg, /^Type changed from pc to notebook by the type rules/);
    assert.ok(srv.db.prepare("SELECT 1 FROM backups WHERE reason = 'before applying the type rules'").get(), 'a backup first');
    // a change by the rules does not count as set by hand: the next preview may change it again
    assert.ok(!(await srv.call('POST', '/api/feed/retype', { cookie: a.cookie, body: {} })).json.changes.some(x => x.id === '1'));
  } finally { await srv.close(); }
});

test('a push gives a device still filed as Other the type the rules now find, unless a person chose it', async () => {
  const { mergeRecords } = await import('../server/feed.js');
  const dev = (id, name, model, extra = {}) => ({ id, code: 'INV-' + id, type: 'other', name, model, status: 'active', ovr: {}, feed: { sys: 'Lansweeper', ref: id, assetType: 'WebServer' }, ...extra });
  const s = { objs: [dev('a', 'FortiGate_40F', 'Fortinet FortiGate 40F'), dev('b', 'ILOX01', 'HP iLO 5'), dev('c', 'Redirect to Login', 'nginx'),
    dev('d', 'ILOX02', 'HP iLO 5', { pick: { type: 'hand' } }), { ...dev('e', 'ACMENB29', 'HP EliteBook 840'), type: 'pc' }], rels: [], users: [], locs: [], types: {}, history: {}, policy: {} };
  mergeRecords(s, ['a', 'b', 'c', 'd', 'e'].map(id => { const o = s.objs.find(x => x.id === id); return { name: o.name, model: o.model, ref: id, assetType: 'WebServer' }; }), new Date('2026-10-27T10:00:00Z'));
  assert.deepEqual(s.objs.map(o => o.type), ['firewall', 'bmc', 'other', 'other', 'pc']);
  assert.match(s.history.a[0].msg, /Type changed from other to firewall by the type rules/);
});

test('printers by name or model line, Instant On as access points (its 1930 / 1960 switches as switches)', async () => {
  const { typeByRules: t } = await import('../public/js/type-rules.js');
  const ty = d => t(null, d).type;
  for (const d of [{ name: 'MFP-2OG', type: 'Web server' }, { name: 'ZH-PRN-04' }, { name: 'Drucker Empfang' }, { name: 'MFP01' }, { name: 'x', model: 'HP LaserJet Pro M404' }, { name: 'y', model: 'Konica Minolta bizhub C300i' }])
    assert.equal(ty(d), 'printer', JSON.stringify(d));
  assert.equal(ty({ name: 'srv-print01', model: 'ProLiant DL360 Gen10', type: 'Windows' }), 'server', 'a print server stays a server');
  assert.equal(ty({ name: 'PRINTSRV01', type: 'Windows' }), 'pc');
  assert.equal(ty({ name: 'prtg-server', type: 'Windows' }), 'pc', 'prt only as a word of its own');
  assert.equal(ty({ name: 'Instant On - Hewlett Packard Enterprise', type: 'Network device' }), 'accesspoint');
  assert.equal(ty({ name: 'sw01', model: 'Aruba Instant On 1930 24G 4SFP+' }), 'switch');
  assert.equal(ty({ name: 'Instant On', type: 'Switch' }), 'switch', 'Lansweeper says switch');
  for (const type of ['Network device', 'Access point', 'Wireless'])
    assert.equal(ty({ name: 'sw-01', model: 'Aruba Networks 6100 48G CL4 4SFP+ (JL675A)', type }), 'switch', 'an Aruba CX switch by its model, whatever Lansweeper calls it');
  assert.equal(ty({ name: 'x', model: 'Aruba Instant On Switch 24p 1930' }), 'switch');
  // a computer named like a printer stays a computer
  assert.equal(ty({ name: 'SRV-DRUCKER01', type: 'Windows' }), 'pc');
  assert.equal(ty({ name: 'blueprinter-app', type: 'Linux' }), 'server');
  assert.equal(ty({ name: 'PRT-LIS-NB05', chassis: 'notebook' }), 'notebook');
});

test('time clocks by maker or name', async () => {
  const { typeByRules: t } = await import('../public/js/type-rules.js');
  const ty = d => t(null, d).type;
  for (const d of [{ name: 'Zeiterfassung Eingang' }, { name: 'ZE-01', model: 'dormakaba terminal 97 00' }, { name: 'x', model: 'PCS INTUS 5600' }, { name: 'x', model: 'Interflex IF-6040' }, { name: 'x', model: 'ZKTeco SpeedFace' }, { name: 'x', type: 'Network device', model: 'TimeMoto TM-626' }, { name: 'x', type: 'Time clock' }])
    assert.equal(ty(d), 'timeclock', JSON.stringify(d));
  assert.equal(ty({ name: 'ZH-PC-0142', type: 'Windows' }), 'pc');
  // servers and PCs named after the time clocks' software stay computers
  assert.equal(ty({ name: 'SRV-ZEITERFASSUNG', type: 'Windows', model: 'VMware Virtual Platform' }), 'vm');
  assert.equal(ty({ name: 'SRV-ZEITERFASSUNG', type: 'Windows', model: 'HP ProLiant DL380 Gen10' }), 'server');
  assert.equal(ty({ name: 'INTERFLEX-APP', type: 'Windows' }), 'pc');
  assert.equal(ty({ name: 'SRV-DATAFOX', type: 'Windows Server' }), 'server');
});
