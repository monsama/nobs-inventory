import { test } from 'node:test';
import { backupFileText } from '../server/backup-store.js';
import assert from 'node:assert/strict';
import ldap from 'ldapjs';
import { InvalidCredentialsError } from 'ldapts';
import { startServer, signIn } from './helpers.js';
import { syncLdapUsers } from '../server/ldap-sync.js';
import { ldapListUsers, ldapLogin } from '../server/ldap.js';
import { loadState, saveState } from '../server/state.js';
import { setPassword } from '../server/auth.js';

/* A directory stand-in. It checks passwords, applies the requested filter and returns every attribute. */
function startDirectory(people) {
  const dir = ldap.createServer();
  const accounts = { 'cn=svc,ou=service,dc=test': 'svc-secret' };
  dir.bind('dc=test', (req, res, next) => {
    const dn = req.dn.toString().toLowerCase();
    const p = people[dn];
    const ok = (p && p.pw === req.credentials) || accounts[dn] === req.credentials;
    if (!ok) return next(new ldap.InvalidCredentialsError());
    res.end(); return next();
  });
  dir.search('dc=test', (req, res, next) => {
    dir.asked = req.attributes;   /* what the last search asked for */
    for (const [dn, p] of Object.entries(people)) if (req.filter.matches(p.attrs)) res.send({ dn, attributes: p.attrs });
    res.end(); return next();
  });
  return new Promise(resolve => dir.listen(0, '127.0.0.1', () => resolve(dir)));
}

const person = (login, name, dept, groups, pw) => ({
  pw,
  attrs: { sAMAccountName: [login], displayName: [name], department: [dept], memberOf: groups.map(g => `CN=${g},OU=Groups,DC=test`), mail: [login + '@test.ch'], objectClass: ['person'] }
});

const cfg = url => ({
  url, allowPlain: true, bindTemplate: 'cn={login},ou=people,dc=test', searchBase: 'dc=test', loginAttr: 'sAMAccountName',
  adminGroup: 'IT-Inventory', group: 'Inventory-Users', serviceDn: 'cn=svc,ou=service,dc=test', servicePassword: 'svc-secret', userFilter: '(objectClass=person)'
});

test('directory sign-in: password checked by the directory, role from the admin group, group required', async () => {
  const people = {
    'cn=anna,ou=people,dc=test': person('anna', 'Anna Test', 'IT', ['IT-Inventory', 'Inventory-Users'], 'annas-secret'),
    'cn=ben,ou=people,dc=test': person('ben', 'Ben Test', 'Sales', ['Sales'], 'bens-secret'),
    'cn=cla,ou=people,dc=test': person('cla', 'Cla Test', 'Sales', ['Inventory-Users'], 'clas-secret')
  };
  const dir = await startDirectory(people);
  const srv = await startServer({ ldap: cfg(`ldap://127.0.0.1:${dir.address().port}`) });
  try {
    assert.equal((await signIn(srv, 'anna', 'wrong')).status, 401, 'a wrong password is refused');
    assert.equal((await signIn(srv, 'anna', '')).status, 401, 'an empty password is refused');
    assert.equal((await signIn(srv, 'ben', 'bens-secret')).status, 401, 'a user outside the inventory group is refused, with the same answer as a wrong password');
    const anna = await signIn(srv, 'anna', 'annas-secret');
    assert.equal(anna.status, 200);
    assert.equal(anna.user.role, 'admin');
    assert.equal(anna.user.name, 'Anna Test');
    setPassword(srv.db, 'ls1', 'old-local-pass'); setPassword(srv.db, 'ls2', 'old-local-pass');
    const first = await signIn(srv, 'cla', 'clas-secret');
    assert.equal(first.status, 403, 'someone new from the directory has no access until an admin gives a role');
    assert.match(first.error || '', /no access to the inventory yet/);
    const st0 = loadState(srv.db); const c0 = st0.users.find(u => u.login === 'cla');
    assert.equal(c0.role, 'none', 'known to the inventory, with no role');
    c0.role = 'viewer'; saveState(srv.db, st0);
    const cla = await signIn(srv, 'cla', 'clas-secret');
    assert.equal(cla.user.role, 'viewer', 'a viewer given by hand signs in, and the directory keeps the role');
    assert.equal(srv.db.prepare("SELECT COUNT(*) AS n FROM credentials WHERE user_id = 'ldap-anna'").get().n, 0, 'no password is stored');
  } finally {
    await srv.close(); await new Promise(r => dir.close(r));
  }
});

test('directory sync: adds people, follows role changes, deactivates people who left, keeps their devices', async () => {
  const people = {
    'cn=anna,ou=people,dc=test': person('anna', 'Anna Test', 'IT', ['IT-Inventory', 'Inventory-Users'], 'x'),
    'cn=cla,ou=people,dc=test': person('cla', 'Cla Test', 'Sales', ['Inventory-Users'], 'x'),
    'cn=ben,ou=people,dc=test': person('ben', 'Ben Test', 'Sales', ['Inventory-Users'], 'x')
  };
  const dir = await startDirectory(people);
  const srv = await startServer({ ldap: cfg(`ldap://127.0.0.1:${dir.address().port}`) });
  try {
    saveState(srv.db, { objs: [{ id: 'o1', code: 'INV-0001', type: 'pc', name: 'PC-BEN', user: '', uid: 'ldap-ben', ovr: {}, feed: null }],
      rels: [], users: [{ id: 'u-admin', login: 'admin', name: 'Administrator', role: 'admin', active: true, source: 'manual' }],
      types: {}, history: {}, locs: [], policy: {}, feedOn: true, feedSync: true, ldap: null, mapPos: {}, seq: 101, codeN: 1, rseq: 0 });
    const first = await syncLdapUsers(srv.db, cfg(`ldap://127.0.0.1:${dir.address().port}`));
    assert.equal(first.created, 3);
    let st = loadState(srv.db);
    assert.equal(st.users.find(u => u.login === 'anna').role, 'admin');
    assert.equal(st.users.find(u => u.login === 'cla').role, 'none', 'no access until an admin gives a role');
    st.users.find(u => u.login === 'ben').role = 'viewer'; saveState(srv.db, st);
    await syncLdapUsers(srv.db, cfg(`ldap://127.0.0.1:${dir.address().port}`));
    assert.equal(loadState(srv.db).users.find(u => u.login === 'ben').role, 'viewer', 'a viewer given by hand stays one');

    // Ben leaves the directory; Anna moves out of the admin group.
    delete people['cn=ben,ou=people,dc=test'];
    people['cn=anna,ou=people,dc=test'].attrs.memberOf = ['CN=Inventory-Users,OU=Groups,DC=test'];
    people['cn=cla,ou=people,dc=test'].attrs.memberOf = ['CN=IT-Inventory,OU=Groups,DC=test', 'CN=Inventory-Users,OU=Groups,DC=test'];
    const second = await syncLdapUsers(srv.db, cfg(`ldap://127.0.0.1:${dir.address().port}`));
    assert.equal(second.deactivated, 1);
    st = loadState(srv.db);
    assert.equal(st.users.find(u => u.login === 'ben').active, false, 'a user who left is deactivated, not deleted');
    assert.ok(Date.parse(st.users.find(u => u.login === 'ben').leftAt), 'with when: the Overview lists the hand-backs open, the oldest first');
    assert.equal(st.objs[0].uid, 'ldap-ben', 'their device still points at them');
    assert.equal(st.users.find(u => u.login === 'anna').role, 'none', 'out of the admin group: no access, until given a role');
    assert.equal(st.users.find(u => u.login === 'cla').role, 'admin');
    // roles from groups: a group by name gives viewer and its sites; out of it again, No access; admins left alone
    st.groupRoles = [{ group: 'Inventory-Users', role: 'viewer', sites: ['Bern'] }]; st.sites = ['Bern']; saveState(srv.db, st);
    await syncLdapUsers(srv.db, cfg(`ldap://127.0.0.1:${dir.address().port}`));
    st = loadState(srv.db);
    const anna = st.users.find(u => u.login === 'anna');
    assert.deepEqual([anna.role, anna.sites, anna.roleBy], ['viewer', ['Bern'], 'Inventory-Users']);
    assert.equal(st.users.find(u => u.login === 'cla').role, 'admin', 'the admin group wins');
    st.groupRoles = [{ group: 'CN=Other,OU=Groups,DC=test', role: 'viewer' }]; saveState(srv.db, st);
    await syncLdapUsers(srv.db, cfg(`ldap://127.0.0.1:${dir.address().port}`));
    assert.equal(loadState(srv.db).users.find(u => u.login === 'anna').role, 'none', 'no rule matches any more');
  } finally {
    await srv.close(); await new Promise(r => dir.close(r));
  }
});

test('a person Lansweeper named by a login becomes the directory user, by sync and by sign-in, and keeps their devices', async () => {
  const people = {
    'cn=anna,ou=people,dc=test': person('anna', 'Anna Test', 'IT', ['IT-Inventory', 'Inventory-Users'], 'annas-secret'),
    'cn=cla,ou=people,dc=test': person('cla', 'Cla Test', 'Sales', ['Inventory-Users'], 'clas-secret'),
    'cn=ben,ou=people,dc=test': person('ben', 'Ben Test', 'Sales', ['Inventory-Users'], 'x')
  };
  const dir = await startDirectory(people);
  const config = cfg(`ldap://127.0.0.1:${dir.address().port}`);
  const srv = await startServer({ ldap: config });
  try {
    saveState(srv.db, { objs: [{ id: 'o1', code: 'INV-0001', type: 'pc', name: 'PC-ANNA', user: 'anna', uid: 'ls1', ovr: {}, feed: null }],
      rels: [], users: [{ id: 'u-admin', login: 'admin', name: 'Administrator', role: 'admin', active: true, source: 'manual' },
        { id: 'ls1', login: 'anna', name: 'anna', dept: '', role: 'viewer', active: true, source: 'lansweeper' },
        { id: 'ls2', login: 'cla', name: 'cla', dept: '', role: 'viewer', active: true, source: 'lansweeper' },
        { id: 'ls3', login: 'ben', name: 'ben', dept: '', role: 'viewer', active: false, source: 'lansweeper' }],
      types: {}, history: {}, locs: [], policy: {}, feedOn: true, feedSync: true, ldap: null, mapPos: {}, seq: 101, codeN: 1, rseq: 0 });
    setPassword(srv.db, 'ls1', 'old-local-pass'); setPassword(srv.db, 'ls2', 'old-local-pass');
    const cla = await signIn(srv, 'cla', 'clas-secret');
    assert.equal(cla.status, 200, 'a person Lansweeper named signs in through the directory');
    assert.equal(cla.user.id, 'ls2');
    assert.equal(loadState(srv.db).users.find(u => u.id === 'ls2').source, 'ldap');
    const counts = await syncLdapUsers(srv.db, config);
    assert.equal(counts.created, 0, 'no second record is made for a login Lansweeper named');
    assert.equal(counts.linked, 2);
    assert.equal(srv.db.prepare("SELECT COUNT(*) AS n FROM credentials WHERE user_id IN ('ls1', 'ls2')").get().n, 0, 'a password set here is removed: the directory checks it now');
    const st = loadState(srv.db);
    const anna = st.users.find(u => u.login === 'anna');
    assert.deepEqual([anna.id, anna.name, anna.dept, anna.role, anna.source], ['ls1', 'Anna Test', 'IT', 'admin', 'ldap']);
    assert.equal(st.objs[0].uid, 'ls1', 'the device is still theirs');
    assert.equal(st.users.find(u => u.id === 'ls3').active, false, 'a person an admin switched off stays off');
  } finally {
    await srv.close(); await new Promise(r => dir.close(r));
  }
});

test('directory sync refuses a change that would leave no active admin, and changes nothing', async () => {
  const people = { 'cn=anna,ou=people,dc=test': person('anna', 'Anna Test', 'IT', ['Inventory-Users'], 'x') };
  const dir = await startDirectory(people);
  const config = cfg(`ldap://127.0.0.1:${dir.address().port}`);
  const srv = await startServer({ ldap: config });
  try {
    saveState(srv.db, { objs: [], rels: [], users: [{ id: 'ldap-anna', login: 'anna', name: 'Anna', role: 'admin', active: true, source: 'ldap' }],
      types: {}, history: {}, locs: [], policy: {}, feedOn: true, feedSync: true, ldap: null, mapPos: {}, seq: 100, codeN: 0, rseq: 0 });
    await assert.rejects(syncLdapUsers(srv.db, config), /no active admin/);
    assert.equal(loadState(srv.db).users[0].role, 'admin');
  } finally {
    await srv.close(); await new Promise(r => dir.close(r));
  }
});

test('directory sign-in keeps the last active admin an admin, when the admin group no longer has them', async () => {
  const people = { 'cn=anna,ou=people,dc=test': person('anna', 'Anna Test', 'IT', ['Inventory-Users'], 'annas-secret') };
  const dir = await startDirectory(people);
  const srv = await startServer({ ldap: cfg(`ldap://127.0.0.1:${dir.address().port}`) });
  try {
    const s = loadState(srv.db);
    saveState(srv.db, { ...s, users: [...s.users.map(u => ({ ...u, active: false })), { id: 'ldap-anna', login: 'anna', name: 'Anna', role: 'admin', active: true, source: 'ldap' }] });
    const anna = await signIn(srv, 'anna', 'annas-secret');
    assert.equal(anna.status, 200);
    assert.equal(anna.user.role, 'admin', 'not demoted: nobody else is an active admin');
    /* With another active admin, the directory decides. */
    const t = loadState(srv.db);
    saveState(srv.db, { ...t, users: t.users.map(u => u.login === 'admin' ? { ...u, active: true } : u) });
    assert.equal((await signIn(srv, 'anna', 'annas-secret')).status, 403, 'out of the admin group: no access until given a role');
    assert.equal(loadState(srv.db).users.find(u => u.login === 'anna').role, 'none');
  } finally {
    await srv.close(); await new Promise(r => dir.close(r));
  }
});

test('a plain ldap:// address is refused unless it is allowed, so passwords are not sent unencrypted', async () => {
  await assert.rejects(ldapListUsers({ ...cfg('ldap://127.0.0.1:1'), allowPlain: false }), /unencrypted/);
});

/* A stand-in for the directory client that evaluates the filters the server sends, including the nested-group rule
   ("memberOf in chain"), so the queries and how their answers are used are both tested. */
const DIR = { group: 'CN=Inventory-Users,OU=Groups,DC=test', admin: 'CN=IT-Inventory,OU=Groups,DC=test', nested: 'CN=Field-Team,OU=Groups,DC=test', other: 'CN=Canteen,OU=Groups,DC=test' };
const fakePeople = [
  { login: 'anna', pw: 'pw-anna', groups: [DIR.admin], chain: [DIR.admin, DIR.group] },   /* admin group, which is inside the sign-in group */
  { login: 'ben', pw: 'pw-ben', groups: [DIR.nested], chain: [DIR.nested, DIR.group] },   /* in a group nested in the sign-in group */
  { login: 'carl', pw: 'pw-carl', groups: [DIR.other], chain: [DIR.other] },
];
const matchesFilter = (filter, p) => {
  const login = /\(sAMAccountName=([^()]*)\)/.exec(filter)?.[1];
  if (login !== undefined && p.login !== login.toLowerCase()) return false;
  const g = /memberOf:1\.2\.840\.113556\.1\.4\.1941:=([^()]*)\)/.exec(filter)?.[1];
  if (g !== undefined && !p.chain.some(x => x.toLowerCase() === g.toLowerCase())) return false;
  return true;
};
const fakeDirectory = () => {
  const dn = p => `cn=${p.login},ou=people,dc=test`;
  return {
    unbind: async () => {},
    bind: async (name, pw) => {
      const p = fakePeople.find(x => dn(x) === name);
      const ok = p ? p.pw === pw : name === 'cn=svc,ou=service,dc=test' && pw === 'svc-secret';
      await new Promise(r => setImmediate(r));
      if (!ok) throw new InvalidCredentialsError();
    },
    search: async (base, o) => {
      await new Promise(r => setImmediate(r));
      return { searchEntries: fakePeople.filter(x => matchesFilter(o.filter, x)).map(p => ({ dn: dn(p), sAMAccountName: p.login, displayName: p.login.toUpperCase(), memberOf: p.groups })), searchReferences: [] };
    },
  };
};
const nestedCfg = { ...cfg('ldaps://fake'), group: DIR.group, adminGroup: DIR.admin, createClient: fakeDirectory };

test('nested groups: a member of a group inside the sign-in group may sign in; an admin is recognised the same way', async () => {
  assert.equal((await ldapLogin(nestedCfg, 'ben', 'pw-ben')).allowed, true, 'the nested member was refused');
  assert.equal((await ldapLogin(nestedCfg, 'ben', 'pw-ben')).admin, false);
  assert.equal((await ldapLogin(nestedCfg, 'anna', 'pw-anna')).admin, true, 'the admin was not recognised');
  assert.equal((await ldapLogin(nestedCfg, 'carl', 'pw-carl')).allowed, false, 'someone outside the group was let in');
  assert.equal(await ldapLogin(nestedCfg, 'ben', 'wrong'), null, 'a wrong password was accepted');
});

test('nested groups: the sync covers the members of the sign-in group, with admins flagged', async () => {
  const people = await ldapListUsers(nestedCfg);
  assert.deepEqual(people.map(p => [p.login, p.admin]).sort(), [['anna', true], ['ben', false]]);
});

test('an unreachable directory: the directory sign-in is refused with an answer, local accounts still sign in, and the sync reports the failure', async () => {
  const srv = await startServer({ ldap: cfg('ldap://127.0.0.1:1') });
  try {
    const admin = await signIn(srv, 'admin', 'adminpass123');
    assert.equal(admin.status, 200, 'the local administrator cannot sign in while the directory is down');
    const r = await srv.call('POST', '/api/login', { body: { login: 'anna', password: 'whatever-1' } });
    assert.equal(r.status, 503, 'a directory sign-in while the directory is down did not say the directory is unavailable: ' + r.status);
    assert.match(r.json.error, /directory/i, 'the answer does not name the directory');
    assert.ok(!/stack|ECONNREFUSED|at /.test(r.text || ''), 'the answer shows internal details');
    const sync = await srv.call('POST', '/api/ldap/sync', { body: {}, cookie: admin.cookie });
    assert.ok(sync.status >= 400, 'a sync against a down directory reported success');
    assert.ok(!/stack|at /.test(sync.text || ''), 'the sync answer shows internal details');
  } finally { await srv.close(); }
});

test('a directory user with the same login as a local account cannot sign in as it, nor change it', async () => {
  /* The directory has an "admin" in the sign-in group but not the admin group; the local admin is the only admin. */
  const people = { 'cn=admin,ou=people,dc=test': person('admin', 'Directory Admin', 'IT', ['Inventory-Users'], 'directory-pw') };
  const dir = await startDirectory(people);
  const srv = await startServer({ ldap: cfg(`ldap://127.0.0.1:${dir.address().port}`) });
  try {
    assert.equal((await signIn(srv, 'admin', 'directory-pw')).status, 401, 'the directory password opened the local account');
    const local = loadState(srv.db).users.find(u => u.login === 'admin');
    assert.equal(local.source, 'manual', 'the local account was turned into a directory account');
    assert.equal(local.role, 'admin', 'the local admin was demoted');
    assert.equal((await signIn(srv, 'admin', 'adminpass123')).status, 200, 'the local password still works');
  } finally {
    await srv.close(); await new Promise(r => dir.close(r));
  }
});

test('an empty sign-in name is the login at the domain of the search base; one set by hand is kept', async () => {
  const { defaultBindTemplate, ldapConfigOf } = await import('../server/ldap-config.js');
  assert.equal(defaultBindTemplate('OU=Users,DC=example,DC=ch'), '{login}@example.ch');
  assert.equal(defaultBindTemplate('ou=people, dc=corp , dc=example,dc=com'), '{login}@corp.example.com');
  assert.equal(defaultBindTemplate('OU=Users'), '{login}', 'without a domain the login is used as it is');
  const srv = await startServer();
  try {
    saveState(srv.db, { ...loadState(srv.db), ldap: { url: 'ldaps://dc01.example.ch:636', searchBase: 'OU=Users,DC=example,DC=ch' } });
    let c = ldapConfigOf(srv.db, {});
    assert.equal(c.bindTemplate, '{login}@example.ch');
    assert.equal(c.loginAttr, 'sAMAccountName');
    saveState(srv.db, { ...loadState(srv.db), ldap: { url: 'ldaps://dc01.example.ch:636', searchBase: 'OU=Users,DC=example,DC=ch', bindTemplate: 'EXAMPLE\\{login}' } });
    c = ldapConfigOf(srv.db, {});
    assert.equal(c.bindTemplate, 'EXAMPLE\\{login}');
  } finally { await srv.close(); }
});

test('a failed directory test says what to fix, in the words of the settings', async () => {
  const { ldapHint } = await import('../server/ldap.js');
  assert.match(ldapHint('connect ECONNREFUSED 10.0.0.5:636'), /cannot be reached/);
  assert.match(ldapHint('self-signed certificate in certificate chain'), /certificate is not trusted/);
  assert.match(ldapHint('80090308: LdapErr: DSID-0C09044E, comment: AcceptSecurityContext error, data 52e, v4563'), /sign-in name or password is wrong/);
  assert.match(ldapHint('AcceptSecurityContext error, data 775, v4563'), /locked out/);
  assert.match(ldapHint('0000208D: NameErr: DSID-03100241, problem 2001 (NO_OBJECT)  No Such Object'), /search base does not exist/);
  assert.equal(ldapHint('something else'), null);
});

test('computer groups: the sync reads the computer accounts and gives each device of the same name its groups', async () => {
  const { ldapListComputers, computerBaseOf } = await import('../server/ldap.js');
  const { applyComputerGroups } = await import('../server/ldap-sync.js');
  assert.equal(computerBaseOf({ searchBase: 'OU=Users,DC=example,DC=ch' }), 'DC=example,DC=ch', 'the whole domain by default');
  assert.equal(computerBaseOf({ searchBase: 'OU=Users,DC=example,DC=ch', computerBase: 'OU=Clients,DC=example,DC=ch' }), 'OU=Clients,DC=example,DC=ch');
  const computer = (cn, groups) => ({ attrs: { cn: [cn], dNSHostName: [cn.toLowerCase() + '.test.ch'], memberOf: groups.map(g => `CN=${g},OU=Groups,DC=test`), objectClass: ['computer'] } });
  const dir = await startDirectory({
    'cn=zh-pc-0151,ou=clients,dc=test': { attrs: { ...computer('ZH-PC-0151', ['SW-Office365', 'GPO-Kiosk']).attrs, objectGUID: [Buffer.from('5f0c1a2b3e4d1f60a1b2c3d4e5f60718', 'hex')] } },
    'cn=zh-pc-0152,ou=clients,dc=test': computer('ZH-PC-0152', []),
    'cn=anna,ou=people,dc=test': person('anna', 'Anna Test', 'IT', ['IT-Inventory'], 'x'),
  });
  try {
    const list = await ldapListComputers(cfg(`ldap://127.0.0.1:${dir.address().port}`));
    assert.deepEqual(list.map(c => [c.name, c.groups]), [['ZH-PC-0151', ['GPO-Kiosk', 'SW-Office365']], ['ZH-PC-0152', []]], 'only computers, groups by name');
    assert.deepEqual(list.map(c => c.guid), ['2b1a0c5f-4d3e-601f-a1b2-c3d4e5f60718', ''], 'the account\'s id read as bytes, written as AD does');
    assert.ok(dir.asked.length && !dir.asked.includes('*') && !dir.asked.some(a => /admpwd|laps|fve/i.test(a)), 'named attributes only, no LAPS or BitLocker: ' + dir.asked.join(','));
    const s = { objs: [
      { id: 'a', name: 'zh-pc-0151', status: 'active' }, { id: 'b', name: 'ZH-PC-0152.test.ch', status: 'active', adGroups: ['Old'] },
      { id: 'c', name: 'SW-01', status: 'active' }, { id: 'd', name: 'ZH-PC-0151', status: 'retired' },
    ] };
    assert.equal(applyComputerGroups(s, list), 2);
    assert.deepEqual(s.objs[0].adGroups, ['GPO-Kiosk', 'SW-Office365'], 'matched by name, whatever the case');
    assert.equal(s.objs[1].adGroups, undefined, 'an account in no group: none');
    assert.equal(s.objs[3].adGroups, undefined, 'a retired device is left alone');
    assert.equal(applyComputerGroups(s, list), 0, 'nothing changes the second time');
  } finally { await new Promise(r => dir.close(r)); }
});

test('the service account password can be saved in Settings: it is used, never shown, not in state, backups or the log, and the server setting wins', async () => {
  const { takeBackup } = await import('../server/backup.js');
  const people = { 'cn=anna,ou=people,dc=test': person('anna', 'Anna Test', 'IT', ['IT-Inventory', 'Inventory-Users'], 'annas-secret') };
  const dir = await startDirectory(people);
  const conf = { ...cfg(`ldap://127.0.0.1:${dir.address().port}`), servicePassword: '' };
  const srv = await startServer({ ldap: conf });
  try {
    const a = await signIn(srv, 'admin', 'adminpass123');
    assert.deepEqual((await srv.call('GET', '/api/ldap/password', { cookie: a.cookie })).json, { source: null, setAt: null });
    assert.notEqual((await srv.call('POST', '/api/ldap/test', { cookie: a.cookie })).status, 200, 'without a password the directory cannot be read');
    assert.equal((await srv.call('POST', '/api/ldap/password', { cookie: a.cookie, body: { password: '' } })).status, 400);
    assert.equal((await srv.call('POST', '/api/ldap/password', { cookie: a.cookie, body: { password: 'svc-secret' } })).status, 200);
    const st = (await srv.call('GET', '/api/ldap/password', { cookie: a.cookie })).json;
    assert.equal(st.source, 'app'); assert.ok(st.setAt);
    const test = await srv.call('POST', '/api/ldap/test', { cookie: a.cookie });
    assert.equal(test.status, 200, 'the saved password is used');
    // it is nowhere to be read: not in the state, a backup, the log, nor in clear in its table
    const state = (await srv.call('GET', '/api/state', { cookie: a.cookie })).text;
    const backup = await backupFileText(srv.db, takeBackup(srv.db, 'test'));
    const log = JSON.stringify(srv.db.prepare('SELECT * FROM audit').all());
    const table = JSON.stringify(srv.db.prepare('SELECT * FROM app_secrets').all());
    for (const [where, text] of [['state', state], ['backup', backup], ['log', log], ['table', table]]) assert.ok(!text.includes('svc-secret'), 'the password in the ' + where);
    // removed, it is no longer used
    assert.equal((await srv.call('DELETE', '/api/ldap/password', { cookie: a.cookie })).status, 200);
    assert.notEqual((await srv.call('POST', '/api/ldap/test', { cookie: a.cookie })).status, 200, 'removed, it is no longer used');
  } finally { await srv.close(); await new Promise(r => dir.close(r)); }
  // the server's own setting takes precedence
  const srv2 = await startServer({ ldap: { ...cfg('ldap://127.0.0.1:1'), servicePassword: 'from-env' } });
  try {
    const a = await signIn(srv2, 'admin', 'adminpass123');
    assert.equal((await srv2.call('GET', '/api/ldap/password', { cookie: a.cookie })).json.source, 'server');
  } finally { await srv2.close(); }
});

test('directory sign-in goes only to the directory it was set up with: a changed address pauses it until the service password is saved for it', async () => {
  const people = { 'cn=anna,ou=people,dc=test': person('anna', 'Anna Test', 'IT', ['IT-Inventory', 'Inventory-Users'], 'annas-secret') };
  const dir = await startDirectory(people), port = dir.address().port;
  let current = { ...cfg(`ldap://127.0.0.1:${port}`), servicePassword: '' };
  const srv = await startServer({ ldapConfig: () => current });
  try {
    assert.equal((await signIn(srv, 'anna', 'annas-secret')).status, 200, 'the first directory sign-in sets it up');
    // the address changed in Settings (here the same directory under another name): users' passwords do not go there
    current = { ...current, url: `ldap://localhost:${port}` };
    const paused = await signIn(srv, 'anna', 'annas-secret');
    assert.equal(paused.status, 503);
    assert.match(paused.error || '', /Directory sign-in is paused/);
    assert.ok(!/127\.0\.0\.1|localhost/.test(paused.error || ''), 'the sign-in page names the directory servers');
    assert.match(JSON.stringify(srv.db.prepare('SELECT * FROM audit').all()), /127\.0\.0\.1[\s\S]*localhost/, 'the log has the detail');
    // a local admin still signs in, and saving the service password for the new server sets sign-in up for it
    const admin = await signIn(srv, 'admin', 'adminpass123');
    assert.equal(admin.status, 200, 'a local admin is not held off');
    // moving sign-in to the new server needs the admin's own password, not just their session
    const bare = await srv.call('POST', '/api/ldap/password', { body: { password: 'svc-secret' }, cookie: admin.cookie });
    assert.equal(bare.status, 403); assert.equal(bare.json.confirm, true);
    assert.equal((await srv.call('POST', '/api/ldap/password', { body: { password: 'svc-secret', confirm: 'wrong-pass' }, cookie: admin.cookie })).status, 403);
    assert.equal((await signIn(srv, 'anna', 'annas-secret')).status, 503, 'still paused');
    assert.equal((await srv.call('POST', '/api/ldap/password', { body: { password: 'svc-secret', confirm: 'adminpass123' }, cookie: admin.cookie })).status, 200);
    assert.equal((await signIn(srv, 'anna', 'annas-secret')).status, 200, 'sign-in goes to the server the service password was saved for');
    // clearing the connections keeps which server sign-ins were set up for
    assert.equal((await srv.call('POST', '/api/connections/clear', { cookie: admin.cookie })).status, 200);
    assert.ok(srv.db.prepare("SELECT name FROM app_secrets WHERE name = 'ldapLoginHost'").get(), 'the sign-in pin went with the connections');
  } finally { await srv.close(); dir.close(); }
});

test('wrong passwords for one directory login stop being sent to the directory after four, so its account there is not locked', async () => {
  const people = { 'cn=anna,ou=people,dc=test': person('anna', 'Anna Test', 'IT', ['IT-Inventory', 'Inventory-Users'], 'annas-secret') };
  const dir = await startDirectory(people), port = dir.address().port;
  const srv = await startServer({ ldapConfig: () => ({ ...cfg(`ldap://127.0.0.1:${port}`), servicePassword: '' }) });
  try {
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await signIn(srv, 'anna', 'wrong-' + i)).status);
    assert.deepEqual(codes, [401, 401, 401, 401, 429], 'the fifth wrong password still went to the directory');
    assert.equal((await signIn(srv, 'anna', 'annas-secret')).status, 429, 'held back for this login for a while');
  } finally { await srv.close(); dir.close(); }
});
