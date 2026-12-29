import { test } from 'node:test';
import assert from 'node:assert/strict';
import { windowsOf, sqlOf, supportOf, supportRows, supportState, supportProblem, supportLabel, SUPPORT_BUILTIN, supportKey } from '../public/js/support.js';

/* Support ends: which Windows and SQL Server a device has, and what their support says on a day. */
const on = d => Date.parse(d + 'T12:00:00Z');

test('Windows from the system text Lansweeper, Intune and AD write', () => {
  const v = t => { const w = windowsOf(t); return w && [w.product, w.version, w.edition, w.guess || ''].join('|'); };
  assert.equal(v('Windows 11 Enterprise (10.0.22631)'), 'win11|23H2|ent|');
  assert.equal(v('Windows 11 Pro (10.0.26100)'), 'win11|24H2|pro|');
  assert.equal(v('Windows 11 (10.0.26200)'), 'win11|25H2|pro|edition', 'Intune names no edition: Home/Pro, said so');
  assert.equal(v('Windows 10 Education (10.0.19045)'), 'win10|22H2|ent|');
  assert.equal(v('Windows 10 Enterprise (10.0.22631)'), 'win11|23H2|ent|', 'AD names some Windows 11 Windows 10; the build says');
  assert.equal(v('Windows 10 Pro'), 'win10|22H2|pro|version');
  assert.equal(v('Windows 10 Enterprise LTSC 2019 (10.0.17763)'), 'win10|LTSC 2019||');
  assert.equal(v('Windows 10 IoT Enterprise LTSC 2021'), 'win10|LTSC 2021|iot|');
  assert.equal(v('Windows 10 Enterprise LTSB (10.0.14393)'), 'win10|LTSB 2016||');
  assert.equal(v('Windows 11 IoT Enterprise LTSC (10.0.26100)'), 'win11|LTSC 2024|iot|');
  assert.equal(v('Windows Server 2019 Standard (10.0.17763)'), 'server|2019||');
  assert.equal(v('Win 2012 R2'), 'server|2012 R2||');
  assert.equal(v('Windows Server (10.0.20348)'), 'server|2022||');
  assert.equal(v('Windows Server 2025 Datacenter (10.0.26100)'), 'server|2025||', 'a server on 26100 is no Windows 11');
  assert.equal(v('Windows Server 2008 R2 Enterprise'), 'server|2008 R2||');
  assert.equal(v('Windows 7 Professional'), 'win|7||');
  assert.equal(v('Windows 8.1 Pro'), 'win|8.1||');
  assert.equal(v('Windows 11 Pro'), null, 'Windows 11 without its version: not known');
  assert.equal(v('Ubuntu 22.04'), null);
  assert.equal(v('FortiOS 7.2'), null);
  assert.equal(v(''), null);
  assert.equal(v('Windows 11 Pro Education (10.0.22631)'), 'win11|23H2|pro|', 'Pro Education goes by Home / Pro');
  assert.equal(v('Windows 11 Pro for Workstations (10.0.26100)'), 'win11|24H2|pro|');
  assert.equal(v('Windows 10 Enterprise 2016 LTSB'), 'win10|LTSB 2016||', 'the year before LTSB, as Microsoft names it');
});

test('SQL Server from the software list: the engine, not its tools', () => {
  const v = sw => sqlOf(sw).map(x => x.version).sort();
  assert.deepEqual(v([{ name: 'Microsoft SQL Server 2019 (64-bit)', version: '15.0.2000.5' }, { name: 'Microsoft SQL Server Management Studio - 19.1', version: '19.1' },
    { name: 'Microsoft SQL Server 2019 Setup (English)', version: '15.0.4013.40' }, { name: 'Microsoft SQL Server 2012 Native Client', version: '11.4.7462.6' }]), ['2019']);
  assert.deepEqual(v([{ name: 'SQL Server 2016 Database Engine Services', version: '13.2.5026.0' }]), ['2016']);
  assert.deepEqual(v([{ name: 'Microsoft SQL Server 2008 (64-bit)', version: '10.50.6000.34' }]), ['2008 R2'], 'the version says R2');
  assert.deepEqual(v([{ name: 'Microsoft SQL Server 2014 (64-bit)' }, { name: 'Microsoft SQL Server 2022 (64-bit)' }]), ['2014', '2022']);
  assert.deepEqual(v([{ name: 'Microsoft SQL Server 2019 T-SQL Language Service', version: '15.0.2000.5' }, { name: 'Microsoft ODBC Driver 17 for SQL Server' }]), []);
  assert.deepEqual(v(null), []);
});

test('the state on a day: ended, soon, regular support ended, ok', () => {
  const r = { regular: '2024-01-09', security: '2029-01-09' };
  assert.equal(supportState(r, on('2023-06-01')), 'ok');
  assert.equal(supportState(r, on('2026-12-29')), 'regular');
  assert.equal(supportState(r, on('2028-10-01')), 'soon');
  assert.equal(supportState(r, on('2029-01-10')), 'ended');
  assert.equal(supportState({ regular: '2027-01-12', security: '' }, on('2027-01-13')), 'ended', 'no security date: regular is the end');
  assert.equal(supportState(null), 'unknown');
  assert.equal(supportState({ regular: '2026-10-13', security: '' }, Date.parse('2026-10-13T20:00:00Z')), 'soon', 'its last day is still supported');
  assert.equal(supportState({ regular: '2026-10-13', security: '' }, Date.parse('2026-10-14T01:00:00Z')), 'ended');
});

test('a device: its Windows and SQL Server, the worst first', () => {
  const o = { os: 'Windows Server 2016 Standard (10.0.14393)', software: [{ name: 'Microsoft SQL Server 2014 (64-bit)', version: '12.0.6024.0' }] };
  const s = supportOf(o, [], on('2026-12-29'));
  assert.equal(s.state, 'ended');
  assert.deepEqual(s.items.map(i => [i.label, i.state]), [['SQL Server 2014', 'ended'], ['Windows Server 2016', 'soon']]);
  assert.equal(supportOf({ os: 'Debian 12' }, [], on('2026-12-29')).state, '');
  // the page without the software list: the versions the server found
  assert.deepEqual(supportOf({ os: 'Debian 12' }, [], on('2026-12-29'), undefined, ['2019']).items.map(i => i.label), ['SQL Server 2019']);
  assert.equal(supportOf({ os: 'Debian 12', software: [] }, [], on('2026-12-29'), undefined, ['2019']).items.length, 0, 'the list itself wins');
  assert.equal(supportOf({ os: 'Windows 11 Enterprise (10.0.26100)' }, [], on('2026-12-29')).state, 'ok');
  assert.equal(supportOf({ os: 'Windows 11 Pro (10.0.26100)' }, [], on('2026-12-29')).state, 'ended', '24H2 Home/Pro ended in October 2026');
});

test('saved rows win over the built-in ones and add new versions (a paid ESU, Windows 11 27H2)', () => {
  const custom = [{ product: 'win10', version: '22H2', edition: 'ent', regular: '2025-10-14', security: '2028-10-10' },
    { product: 'win11', version: '27H2', edition: 'ent', regular: '2030-10-08', security: '' }];
  const rows = supportRows(custom);
  const esu = rows.find(r => supportKey(r) === 'win10|22h2|ent');
  assert.equal(esu.security, '2028-10-10'); assert.equal(esu.changed, true); assert.equal(esu.was.security, '');
  assert.ok(rows.some(r => supportKey(r) === 'win11|27h2|ent' && !r.builtin));
  assert.equal(supportOf({ os: 'Windows 10 Enterprise (10.0.19045)' }, custom, on('2026-12-29')).state, 'regular', 'with ESU: security updates go on');
  assert.equal(supportOf({ os: 'Windows 10 Enterprise (10.0.19045)' }, [], on('2026-12-29')).state, 'ended');
  // a saved row for any edition wins over Microsoft's row for one edition (an ESU for all of them)
  const any = [{ product: 'win10', version: '22H2', edition: '', regular: '2025-10-14', security: '2027-10-12' }];
  assert.equal(supportOf({ os: 'Windows 10 Pro (10.0.19045)' }, any, on('2026-12-29')).state, 'regular');
  assert.equal(supportOf({ os: 'Windows 10' }, any, on('2026-12-29')).state, 'regular');
  // a row for any edition stands for each edition
  assert.equal(supportOf({ os: 'Windows 11 Pro (10.0.29999)' }, [], on('2026-12-29')).items.length, 0, 'a build not known yet: no row');
  assert.equal(supportOf({ os: 'Windows 11 Pro (10.0.28000)' }, [], on('2026-12-29')).items[0].label, 'Windows 11 26H1 Home / Pro');
});

test('every built-in row is well formed and labelled; the saved rows are checked', () => {
  for (const r of SUPPORT_BUILTIN) { assert.match(r.regular, /^\d{4}-\d{2}-\d{2}$/); assert.ok(!r.security || r.security >= r.regular, supportLabel(r)); }
  assert.equal(new Set(SUPPORT_BUILTIN.map(supportKey)).size, SUPPORT_BUILTIN.length, 'no row twice');
  assert.equal(supportLabel({ product: 'win10', version: 'LTSC 2019', edition: '' }), 'Windows 10 Enterprise LTSC 2019');
  assert.equal(supportLabel({ product: 'win11', version: '23H2', edition: 'ent' }), 'Windows 11 23H2 Enterprise / Education');
  assert.equal(supportProblem([{ product: 'sql', version: '2025', edition: '', regular: '2031-01-06', security: '2036-01-06' }]), '');
  assert.match(supportProblem([{ product: 'linux', version: '1', regular: '2030-01-01' }]), /names/);
  assert.match(supportProblem([{ product: 'sql', version: '2025', regular: '31.01.2030' }]), /YYYY-MM-DD/);
  assert.match(supportProblem([{ product: 'sql', version: '2025', regular: '2030-01-01', x: 1 }]), /product, version/);
  assert.equal(supportProblem(undefined), '');
  // what the page never sends is refused too
  assert.notEqual(supportProblem([{ product: 'sql', version: '2030', security: '2031-01-01' }]), '', 'the regular date is needed');
  assert.notEqual(supportProblem([{ product: 'sql', version: '2030', regular: ['2031-01-01'] }]), '', 'a date is text');
  assert.notEqual(supportProblem([{ product: 'toString', version: '1', regular: '2031-01-01' }]), '', 'no inherited name');
  assert.notEqual(supportProblem([{ product: 'sql', version: '1', edition: 'constructor', regular: '2031-01-01' }]), '');
  assert.notEqual(supportProblem([{ product: 'sql', version: '1', regular: '2031-01-01', security: '2030-01-01' }]), '', 'security not before regular');
});

test('the bell and the weekly mail: support ended and ending soon, retired devices left out', async () => {
  const { notices } = await import('../public/js/notices.js');
  const { buildDigest } = await import('../server/digest.js');
  const today = new Date('2026-12-29T10:00:00Z');
  const s = { objs: [
    { id: 'a', name: 'SRV-SQL01', code: 'INV-1', status: 'active', os: 'Windows Server 2016 Standard (10.0.14393)', software: [{ name: 'Microsoft SQL Server 2014 (64-bit)', version: '12.0.6024.0' }] },
    { id: 'b', name: 'SRV-FILE01', status: 'active', os: 'Windows Server 2016 Datacenter (10.0.14393)' },
    { id: 'c', name: 'PC-OLD', status: 'retired', os: 'Windows 7 Professional' },
    { id: 'd', name: 'PC-NEW', status: 'active', os: 'Windows 11 Enterprise (10.0.26100)' },
  ] };
  const n = notices(s, { today });
  const ended = n.find(x => x.id === 'support-ended'), soon = n.find(x => x.id === 'support-soon');
  assert.equal(ended.sev, 'bad'); assert.deepEqual(ended.go, { device: 'a' });
  assert.match(ended.text, /1 device: SRV-SQL01/);
  assert.equal(soon.sev, 'warn'); assert.deepEqual(soon.go, { table: { supFilter: 'soon' } }, 'two devices: the Table, filtered');
  assert.match(soon.text, /2 devices: SRV-FILE01, SRV-SQL01/, 'the first to end first, then by name');
  // a paid ESU (a saved row) ends the notice
  assert.ok(!notices({ ...s, support: [{ product: 'sql', version: '2014', edition: '', regular: '2019-07-09', security: '2027-07-12' }] }, { today }).some(x => x.id === 'support-ended'));
  // the page without the software: the versions the server found
  const lean = { objs: s.objs.map(({ software, ...o }) => o), sql: new Map([['a', ['2014']]]) };
  assert.ok(notices(lean, { today }).some(x => x.id === 'support-ended'));
  const m = buildDigest(s, {}, today);
  assert.match(m.text, /Support ended on 1 device: no more security updates\n {2}- SRV-SQL01 \(INV-1\): SQL Server 2014 \(09\.07\.2024\)/);
  assert.match(m.text, /Support ends within six months on 2 devices\n {2}- SRV-FILE01: Windows Server 2016 \(12\.01\.2027\)\n {2}- SRV-SQL01 \(INV-1\): Windows Server 2016 \(12\.01\.2027\)/);
  assert.ok(!/PC-OLD|PC-NEW/.test(m.text));
});
