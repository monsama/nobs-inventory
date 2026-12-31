import { dateText } from '../public/js/dates.js';
import { Client, InvalidCredentialsError } from 'ldapts';
import fs from 'node:fs';
import { HttpError } from './errors.js';
import { profileFields } from './fill.js';
import tls, { rootCertificates as tlsRootCertificates } from 'node:tls';
import { X509Certificate } from 'node:crypto';
import { isIP } from 'node:net';

/* Directory access: sign-in checks a user's own password against the directory and never stores it. Sync reads
   the users with a service account. Both use the same connection settings. */
export const ldapEnabled = config => !!config?.url;
/* All user attributes: asking for a named list made some directory stand-ins drop values, and the page reads only what it needs. */
/* What is read of a person, by name: never everything, so a user filter that also matches computer accounts never
   asks for their LAPS password or BitLocker keys. The login attribute (set in Settings) is added to it. */
const USER_ATTRS = ['displayname', 'department', 'mail', 'samaccountname', 'userprincipalname', 'memberof', 'title', 'telephonenumber', 'mobile', 'physicaldeliveryofficename', 'manager', 'useraccountcontrol'];
const userAttrs = config => [...new Set([...USER_ATTRS, String(config.loginAttr || 'sAMAccountName').toLowerCase()])].filter(a => !SECRET_ATTR.test(a));
/* The LAPS password and the BitLocker recovery data are never asked for: not as the login attribute, not in a filter. The
   settings are an admin's, but a stolen session must not turn them into a way to read those secrets. */
export const SECRET_ATTR = /ms-?mcs-?admpwd|mslaps-|msfve-/i;
export function ldapSettingsProblem(config) {
  const attr = String(config.loginAttr || '');
  if (attr && !/^[A-Za-z][A-Za-z0-9-]{0,63}$/.test(attr)) return 'The login attribute is the name of one attribute, such as sAMAccountName.';
  /* An attribute named by its number (OID) in the filter could be one of them under another name. */
  if (/\(\s*!?\s*(?:oid\.)?\d[\d.]*\s*[;:~<>=]/i.test(String(config.userFilter || ''))) return 'The user filter names an attribute by its number. Name attributes by name, such as department.';
  if (SECRET_ATTR.test(attr) || SECRET_ATTR.test(String(config.userFilter || '')) || SECRET_ATTR.test(String(config.computerBase || ''))) return 'The directory settings name a LAPS or BitLocker attribute. The inventory never reads those.';
  return '';
}
const LOGIN_OK = /^[\w.@-]{1,64}$/;
export const DEFAULT_USER_FILTER = '(&(objectClass=person)(!(objectClass=computer)))';
/* The computer accounts: not the managed service accounts, whose classes derive from computer in AD (a gMSA such as
   Entra Connect's ADSyncMSA…, a standalone MSA, a delegated MSA of Windows Server 2025). They are no devices. */
export const COMPUTER_FILTER = '(&(objectClass=computer)(!(objectClass=msDS-GroupManagedServiceAccount))(!(objectClass=msDS-ManagedServiceAccount))(!(objectClass=msDS-DelegatedManagedServiceAccount)))';

const escapeFilter = v => String(v).replace(/[\\*()\0]/g, c => '\\' + c.charCodeAt(0).toString(16).padStart(2, '0'));
/* The name in a DN's first part: CN=Doe\, John,OU=Staff → Doe, John. A comma written \, (or as \2C) is part of the name. */
export const cnOf = dn => {
  const first = (String(dn).match(/^(?:[^,\\]|\\.)*/) || [''])[0];
  return first.replace(/^CN=/i, '').replace(/\\([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\(.)/g, '$1');
};
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
/* A group given as a distinguished name (CN=…,OU=…) is matched with its nested groups too. */
const isDn = g => /=/.test(String(g || ''));
/* Active Directory's "in chain" rule: true when the user is in the group directly or through groups nested in it. */
const chain = dn => `(memberOf:1.2.840.113556.1.4.1941:=${escapeFilter(dn)})`;

/* Opens the connection. An ldaps:// address is encrypted from the start. An ldap:// address is upgraded with StartTLS
   when that is chosen, before anything else is sent; unencrypted it needs an explicit choice (in Settings, or
   NI_LDAP_ALLOW_PLAIN=1), since it sends the passwords readable. The certificate is checked against the server's name. */
export const LEGACY_CIPHERS = 'DEFAULT@SECLEVEL=1';
export const PLAIN_LDAP_ERROR = 'The directory address starts with ldap://, which sends passwords unencrypted. Choose StartTLS under Connection security in Settings, or use ldaps://. Unencrypted can be allowed there too (or with NI_LDAP_ALLOW_PLAIN=1).';
/* Checks the settings first (port, no LAPS or BitLocker attribute, no plain ldap:// unless chosen) and returns a client
   that is connected but not signed in. The caller binds and closes it. */
async function connect(config) {
  if (config.portProblem) throw new Error(config.portProblem);
  const settingsProblem = ldapSettingsProblem(config);
  if (settingsProblem) throw new Error(settingsProblem);
  const plain = /^ldap:\/\//i.test(config.url);
  const startTls = plain && config.security === 'starttls';
  if (plain && !startTls && !config.allowPlain) throw new Error(PLAIN_LDAP_ERROR);
  /* The CA added in Settings and the one named by NI_LDAP_CA, on top of the public ones Node trusts. */
  const ca = [config.caFile ? fs.readFileSync(config.caFile) : null, config.caPem || null].filter(Boolean);
  const tlsOpts = {
    ...(ca.length ? { ca: [...tlsRootCertificates, ...ca] } : {}),
    /* Old certificates, only when chosen in Settings: RSA keys from 1024 bits (security level 1 instead of 2). The
       certificate is still checked against the CA and the name; the connection stays encrypted. */
    ...(config.legacyTls === 'on' ? { ciphers: LEGACY_CIPHERS } : {}),
  };
  const opts = { url: config.url, timeout: 8000, connectTimeout: 8000 };
  if (!plain && Object.keys(tlsOpts).length) opts.tlsOptions = tlsOpts;
  const client = (config.createClient || newClient)(opts);
  if (startTls) {
    const host = new URL(config.url).hostname.replace(/^\[|\]$/g, '');
    /* An address is no TLS server name: it is sent only for a host name (an address is still checked against the certificate). */
    try { await client.startTLS({ ...tlsOpts, host, ...(isIP(host) ? {} : { servername: host }) }); }
    catch (e) { close(client); throw readable(e); }
  }
  return client;
}
/* The directory client (ldapts): one connection per sign-in or sync, closed after it. */
const newClient = opts => new Client(opts);
function close(client) { Promise.resolve().then(() => client.unbind()).catch(() => { /* already closed */ }); }
/* A directory's answer said in words the hints below know: its result name and number, and the reason the server gave
   (Active Directory's "data 52e" and the like). */
const readable = e => {
  if (e && typeof e.code === 'number' && /Error$/.test(e.name || '') && e.name !== 'Error' && !e.readable) {
    const why = String(e.message || '').replace(/\s*Code: 0x[0-9a-f]+\s*$/i, '').trim();
    e.message = `${e.name.replace(/Error$/, '').replace(/([a-z])([A-Z])/g, '$1 $2')} (LDAP result ${e.code})${why ? `: ${why}` : ''}`;
    e.readable = true;
  }
  return e;
};
const bind = (client, dn, password) => client.bind(dn, password).catch(e => { throw readable(e); });

/* An entry as { dn, attrs }, the attribute names in lower case, each with its values as a list. */
/* AD's objectGUID as it writes it (5f0c1a2b-…): 16 bytes, the first three parts in reverse byte order. */
export function guidText(b) {
  if (!Buffer.isBuffer(b) || b.length !== 16) return '';
  const h = b.toString('hex'), r = s => s.match(/../g).reverse().join('');
  return `${r(h.slice(0, 8))}-${r(h.slice(8, 12))}-${r(h.slice(12, 16))}-${h.slice(16, 20)}-${h.slice(20)}`;
}
function normalize(entry) {
  const attrs = {};
  for (const [k, v] of Object.entries(entry)) if (k !== 'dn') attrs[k.toLowerCase()] = [].concat(v).map(x => Buffer.isBuffer(x) ? (k.toLowerCase() === 'objectguid' ? guidText(x) : x.toString()) : x);
  return { dn: String(entry.dn ?? ''), attrs };
}
/* Paged, so a directory with more users than one answer holds is read in full. A directory that does not page answers in
   one piece instead. */
export async function ldapSearch(client, base, filter, attributes = USER_ATTRS) {
  try {
    /* objectGUID is bytes: read as such, or it would come as broken text. */
    const { searchEntries } = await client.search(base, { scope: 'sub', filter, attributes, paged: { pageSize: 500 }, explicitBufferAttributes: ['objectGUID', 'objectguid'] });
    return searchEntries.map(normalize);
  } catch (e) { throw readable(e); }
}

/* A person from their directory entry (attribute names in lower case, as normalize gives them); config.loginAttr picks
   the login. Gives both AD logins, the groups by name and by DN, and the profile fields. */
export function profileOf(attrs, config) {
  const first = k => attrs[k.toLowerCase()]?.[0] ?? '';
  const login = first(config.loginAttr);
  return {
    login,
    /* AD's two logins, whatever the sign-in uses: Lansweeper names a device's user by the first, Entra by the second. */
    sam: first('sAMAccountName'), upn: first('userPrincipalName'),
    /* An account disabled in Active Directory (userAccountControl bit 2): a leaver, even while still in the group. */
    ...((Number(first('userAccountControl')) & 2) ? { disabled: true } : {}),
    name: first('displayName') || login,
    dept: first('department'),
    mail: first('mail'),
    groups: (attrs.memberof ?? []).map(cnOf),
    /* The full names too: a role rule given as a DN matches only that group, not one of the same name in another OU. */
    groupDns: (attrs.memberof ?? []).map(String).slice(0, 500),
    profile: profileFields({ title: first('title'), phone: first('telephoneNumber'), mobile: first('mobile'), office: first('physicalDeliveryOfficeName'),
      manager: first('manager') ? cnOf(first('manager')) : '', mail: first('mail') })
  };
}
/* Membership of the groups the user is directly in. Used when a group is given by name. */
export const inGroup = (profile, group) => !group || profile.groups.some(g => same(g, group));
/* A group given by name is matched against memberOf. A directory that does not send memberOf (OpenLDAP needs its memberof
   overlay) matches nobody, which looks the same as a wrong group, so the server says so once in its log. */
let warnedNoMemberOf = false;

/* Whether the user is in a group: by distinguished name, nested groups count; by name, only direct membership. */
async function isMember(client, config, login, profile, group) {
  if (!group) return true;
  if (!isDn(group)) {
    if (!warnedNoMemberOf && !profile.groups.length) { warnedNoMemberOf = true; console.warn('directory: the group is given by name, but no user came with memberOf. Give the group as its full DN, or make the directory send memberOf.'); }
    return inGroup(profile, group);
  }
  const hit = await ldapSearch(client, config.searchBase, `(&(${config.loginAttr}=${escapeFilter(login)})${chain(group)})`, ['cn']);
  return hit.length > 0;
}

/* Checks the login and password. Returns the profile with allowed (may sign in) and admin (is an admin), or null
   when the password is wrong. Throws when the directory cannot be reached, so the caller can tell the two apart. */
export async function ldapLogin(config, login, password) {
  if (!password || !LOGIN_OK.test(login)) return null;
  const client = await connect(config);
  try {
    /* With a service account, the login is looked up first: one that is not in the directory, or not in the sign-in
       group (given as a DN), is refused without trying its password, so wrong guesses at any domain account cannot lock
       it out in AD. */
    if (config.serviceDn && config.servicePassword) {
      let found = null, inGroupDn = true;
      try {
        await bind(client, config.serviceDn, config.servicePassword);
        found = (await ldapSearch(client, config.searchBase, `(${config.loginAttr}=${escapeFilter(login)})`, ['cn'])).length > 0;
        if (found && config.group && isDn(config.group)) inGroupDn = (await ldapSearch(client, config.searchBase, `(&(${config.loginAttr}=${escapeFilter(login)})${chain(config.group)})`, ['cn'])).length > 0;
      } catch (e) {
        /* Not reachable: said as it is. The service account cannot look (wrong password, no rights): the user's password
           decides, as without one. */
        if (isUnreachable(e.message) || /connect|ECONN|socket/i.test(String(e.message))) throw e;
        found = null;
      }
      if (found === false) return null;
      if (found && !inGroupDn) return { login, name: login, dept: '', mail: '', groups: [], allowed: false, admin: false };
    }
    await bind(client, config.bindTemplate.replace('{login}', login), password);
    const [entry] = await ldapSearch(client, config.searchBase, `(${config.loginAttr}=${escapeFilter(login)})`, userAttrs(config));
    if (!entry) return null;
    const profile = /** @type {any} */ (profileOf(entry.attrs, config));
    profile.allowed = await isMember(client, config, login, profile, config.group);
    profile.admin = !!config.adminGroup && await isMember(client, config, login, profile, config.adminGroup);
    return profile;
  } catch (err) {
    if (err instanceof InvalidCredentialsError) return null;
    throw err;
  } finally { close(client); }
}

/* For a sign-in that did not go through the directory's password (sign in with Microsoft): whether the login is still
   in the directory, in the sign-in group and in the admin group, looked up with the service account. null when there is
   no service account to look with; throws when the directory cannot be reached. */
export async function ldapMembership(config, login) {
  if (!config.serviceDn || !config.servicePassword || !LOGIN_OK.test(login)) return null;
  const client = await connect(config);
  try {
    await bind(client, config.serviceDn, config.servicePassword);
    const [entry] = await ldapSearch(client, config.searchBase, `(${config.loginAttr}=${escapeFilter(login)})`, userAttrs(config));
    if (!entry) return { found: false, allowed: false, admin: false };
    const profile = profileOf(entry.attrs, config);
    return { found: true, allowed: await isMember(client, config, login, profile, config.group),
      admin: !!config.adminGroup && await isMember(client, config, login, profile, config.adminGroup) };
  } finally { close(client); }
}

/* The directory server's certificate, read without trusting it, to say why it is not trusted: who it is for, who issued
   it, until when, and whether the CA added in Settings issued it. So nobody has to run openssl on the server. */
const cnOf2 = name => (String(name || '').match(/CN=([^\n,]+)/) || [])[1] || String(name || '').split('\n')[0];
const day = t => t ? dateText(t) || String(t) : '';
export const isCertError = message => /certificate|self[- ]signed|UNABLE_TO_VERIFY|CERT_|altnames|unable to (verify|get)/i.test(String(message || ''));
/* The certificate the directory server presents, with its issuers, read without trusting it (and with any cipher, so an
   old key still answers): over ldaps:// directly, over ldap:// only with StartTLS. null without TLS. */
async function peerChain(config) {
  if (config.portProblem) return null;
  const u = new URL(config.url), host = u.hostname.replace(/^\[|\]$/g, ''), servername = isIP(host) ? undefined : host;
  if (/^ldaps:/i.test(config.url)) {
    return new Promise((resolve, reject) => {
      const s = tls.connect({ host, port: Number(u.port) || 636, servername, rejectUnauthorized: false, ciphers: 'DEFAULT@SECLEVEL=0' }, () => { const c = s.getPeerCertificate(true); s.end(); resolve(c); });
      s.setTimeout(8000, () => { s.destroy(); reject(new Error('timed out')); });
      s.on('error', reject);
    });
  }
  if (config.security !== 'starttls') return null;
  /* The upgraded connection is kept here as it is made, to read the certificate the server presented on it. */
  let secured = null;
  const client = (config.createClient || newClient)({ url: config.url, timeout: 8000, connectTimeout: 8000, createSecureConnection: o => (secured = tls.connect(o)) });
  try {
    await client.startTLS({ host, servername, rejectUnauthorized: false, ciphers: 'DEFAULT@SECLEVEL=0' });
    return secured && secured.getPeerCertificate ? secured.getPeerCertificate(true) : null;
  } finally { close(client); }
}
/* Returns { text, subject, issuer, validTo, names, matches, expired, bits, weak, trustedByAdded }, the text saying what
   to fix, or null when no certificate could be read. Used when a test or sync fails on a certificate. */
export async function ldapCertReport(config, now = new Date()) {
  const peer = await peerChain(config);
  if (!peer || !peer.raw) return null;
  /* The chain as the server sent it: its own certificate first, then any CA certificates it sent along. */
  const chain = [];
  for (let c = peer, n = 0; c && c.raw && n < 6; n++) { chain.push(new X509Certificate(c.raw)); if (c.issuerCertificate === c) break; c = c.issuerCertificate; }
  const leaf = chain[0], host = new URL(config.url).hostname;
  const names = String(leaf.subjectAltName || '').split(/,\s*/).map(x => x.replace(/^(DNS|IP Address):/, '')).filter(Boolean);
  const pems = [config.caPem || '', config.caFile ? fs.readFileSync(config.caFile, 'utf8') : ''].join('\n').match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
  const cas = pems.map(p => { try { return new X509Certificate(p); } catch { return null; } }).filter(Boolean);
  const issued = c => cas.some(ca => c.checkIssued(ca) && c.verify(ca.publicKey));
  const byAdded = chain.some(issued);
  const matches = !!(isIP(host) ? leaf.checkIP(host) : leaf.checkHost(host));
  const expired = new Date(leaf.validTo) < now;
  /* Current TLS refuses RSA keys under 2048 bits ("key too weak"): the certificate has to be renewed with a longer key. */
  const key = leaf.publicKey.asymmetricKeyDetails || {}, type = leaf.publicKey.asymmetricKeyType;
  const bits = key.modulusLength || 0, weak = type === 'rsa' && bits > 0 && bits < 2048;
  const parts = [`The server presented the certificate of ${cnOf2(leaf.subject)}, issued by ${cnOf2(leaf.issuer)}, valid until ${day(leaf.validTo)}${bits ? `, with a ${bits}-bit ${String(type).toUpperCase()} key` : ''}.`];
  if (weak) parts.push(`That key is too short: TLS today needs at least 2048 bits. Renew the domain controller's certificate with a 2048-bit key (a template duplicated from Kerberos Authentication, minimum key size 2048).${config.legacyTls === 'on' ? '' : ' Until then, "Accept old certificates" in Settings lets the inventory connect.'}`);
  if (expired) parts.push(`It has expired: the domain controller needs a new one.`);
  if (!matches) parts.push(`It is made for ${names.join(', ') || cnOf2(leaf.subject)}, not for ${host}: use ${names.length > 1 ? "one of these names" : "that name"} in the server address.`);
  if (cas.length && !byAdded) parts.push(`The CA certificate in Settings (${cas.map(c => cnOf2(c.subject)).join(', ')}) did not issue it: add the certificate of ${cnOf2(chain[chain.length - 1].issuer)} instead.`);
  if (!cas.length) parts.push(`Add the certificate of ${cnOf2(chain[chain.length - 1].issuer)} under CA certificate in Settings.`);
  return { text: parts.join(' '), subject: cnOf2(leaf.subject), issuer: cnOf2(leaf.issuer), validTo: leaf.validTo, names, matches, expired, bits, weak, trustedByAdded: byAdded };
}

/* What the usual directory errors mean, in the words of the settings. Active Directory puts the reason of a failed bind
   in the message (data 52e, 775, …). */
/** @type {[RegExp, string][]} */
const LDAP_HINTS = [
  [/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ETIMEDOUT|timed? ?out|connect/i, 'The directory server cannot be reached. Check the server address and port (ldaps:// uses 636, ldap:// 389) and that the firewall lets this server through.'],
  [/key too (weak|small)/i, 'The domain controller\'s certificate has a key that is too short (TLS today needs at least 2048 bits): renew it with a 2048-bit key. Until then, "Accept old certificates" in Settings lets the inventory connect.'],
  [/certificate|self[- ]signed|UNABLE_TO_VERIFY|CERT_|altnames/i, 'The directory server\'s certificate is not trusted, or does not match the address. Add the certificate of the CA that issued it under CA certificate in Settings (on Windows: the root CA certificate from AD Certificate Services, exported as .cer), and use the name the certificate is made for (dc01.example.ch, not an IP address).'],
  [/data 775/i, 'The service account is locked out.'],
  [/data 533/i, 'The service account is disabled.'],
  [/data (532|773)/i, 'The service account\'s password has expired or must be changed.'],
  [/data 701/i, 'The service account has expired.'],
  [/\b49\b|Invalid ?Credentials|data 52e/i, 'The service account\'s sign-in name or password is wrong.'],
  [/\b32\b|No ?Such ?Object/i, 'The search base does not exist. Copy it from the directory, e.g. OU=Users,DC=example,DC=ch.'],
  [/NI_LDAP_SERVICE_DN/, 'Give the service account in Settings (and its password on the server) so the directory can be read.'],
];
export const isUnreachable = message => /ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|timed? ?out|socket hang up|closed/i.test(String(message || '')) && !isCertError(message);
export const ldapHint = message => (LDAP_HINTS.find(([re]) => re.test(String(message || ''))) || [])[1] || null;

/* Where the computer accounts are: the base set in Settings, else the whole domain the user search base is in (its DC= parts),
   since computers usually sit outside the users' OU. */
export const computerBaseOf = config => {
  if (config.computerBase) return config.computerBase;
  const dcs = String(config.searchBase || '').split(',').map(x => x.trim()).filter(x => /^DC=/i.test(x));
  return dcs.length ? dcs.join(',') : config.searchBase;
};
/* The computer accounts with the groups each is a direct member of, by group name. */
/* What is read of a computer account, by name: never everything, so a service account with more rights than it needs
   is not sent the LAPS password (ms-Mcs-AdmPwd, msLAPS-Password) or BitLocker recovery keys, which live on or under it.
   Written in lower case: AD does not mind, and a directory stand-in that compares names as written still answers. */
export const COMPUTER_ATTRS = ['cn', 'dnshostname', 'memberof', 'operatingsystem', 'operatingsystemversion', 'lastlogontimestamp', 'whencreated', 'whenchanged', 'useraccountcontrol',
  'description', 'managedby', 'location', 'serviceprincipalname', 'pwdlastset', 'objectguid'];
/* What a computer runs, as its service principal names tell: MSSQLSvc/db1.corp:1433 is SQL Server. Only the kinds
   known here are named; the rest (HOST, RestrictedKrbHost and the like every computer has) are left out. */
/** @type {[RegExp, string][]} */
const SERVICES = [[/^MSSQLSvc$/i, 'SQL Server'], [/^HTTP$/i, 'Web'], [/^TERMSRV$/i, 'Remote Desktop'], [/^Microsoft Virtual (System Migration Service|Console Service)$/i, 'Hyper-V'],
  [/^exchange/i, 'Exchange'], [/^SMTP(SVC)?$/i, 'Mail (SMTP)'], [/^ldap$/i, 'Domain controller'], [/^GC$/i, 'Global catalog'], [/^DNS$/i, 'DNS'],
  [/^WSMAN$/i, 'Remote management'], [/^MSServerCluster(MgmtAPI)?$/i, 'Failover cluster'], [/^MSOMSdkSvc$|^MSOMHSvc$/i, 'SCOM'], [/^SAP/i, 'SAP'], [/^FIMService$/i, 'Identity Manager']];
export function servicesOf(spns) {
  const out = new Set();
  for (const spn of spns || []) {
    const cls = String(spn).split('/')[0];
    for (const [re, name] of SERVICES) if (re.test(cls)) out.add(name);
  }
  return [...out].sort((a, b) => a.localeCompare(b));
}
/* AD writes a time as Windows file time (100 ns since 1601) or as generalized time (20231005123456.0Z); the day of it. */
export function adDay(v) {
  const t = String(v ?? '').trim();
  if (/^\d{15,19}$/.test(t)) { const ms = Number(BigInt(t) / 10000n) - 11644473600000; return ms > 0 ? new Date(ms).toISOString().slice(0, 10) : ''; }
  const m = /^(\d{4})(\d{2})(\d{2})\d{0,6}(?:\.\d+)?Z?$/.exec(t);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}
/* The operating system as AD has it, with its build the way Windows writes it: Windows Server 2019 Standard (10.0.17763). */
export function adOs(name, version) {
  const n = String(name ?? '').trim(), v = String(version ?? '').trim();
  if (!n) return '';
  const build = /^(\d+\.\d+)\s*\((\d+)\)/.exec(v);
  const ver = build ? `${build[1]}.${build[2]}` : v;
  return ver && !n.includes(ver) ? `${n} (${ver})` : n;
}
/* The OUs a computer account sits in, outermost first: CN=PC-1,OU=Notebooks,OU=Clients,DC=corp → Clients / Notebooks. */
export function ouOf(dn) {
  return String(dn || '').split(/,(?=\s*[A-Za-z]+=)/).map(x => x.trim()).filter(x => /^OU=/i.test(x)).map(x => x.slice(3).trim()).reverse().join(' / ');
}
/* A computer account: its name, DNS name, groups, operating system, domain, last logon and creation day, its OU, and
   whether it is disabled (userAccountControl flag 2, ACCOUNTDISABLE). */
export function computerOf(a, dn = '') {
  const dns = a.dnshostname?.[0] || '';
  return { name: a.cn?.[0] || '', dns, groups: [...new Set((a.memberof ?? []).map(cnOf))].sort((x, y) => x.localeCompare(y)),
    os: adOs(a.operatingsystem?.[0], a.operatingsystemversion?.[0]), domain: dns.includes('.') ? dns.slice(dns.indexOf('.') + 1).toLowerCase() : '',
    logon: adDay(a.lastlogontimestamp?.[0]), created: adDay(a.whencreated?.[0]), changed: adDay(a.whenchanged?.[0]), pwdSet: adDay(a.pwdlastset?.[0]), ou: ouOf(dn), disabled: (Number(a.useraccountcontrol?.[0]) & 2) === 2,
    description: String(a.description?.[0] || '').trim().slice(0, 400), managedBy: a.managedby?.[0] ? cnOf(a.managedby[0]).slice(0, 200) : '',
    location: String(a.location?.[0] || '').trim().slice(0, 200), services: servicesOf(a.serviceprincipalname),
    /* The account's own id: it stays when the computer is renamed, so the device is found again by it. */
    guid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(a.objectguid?.[0] || '')) ? String(a.objectguid[0]).toLowerCase() : '' };
}

/* Every computer account under the computer base, read with the service account, as computerOf gives them (one without
   a name is left out). The directory sync uses it for the devices. */
export async function ldapListComputers(config) {
  if (!config.serviceDn) throw new Error('NI_LDAP_SERVICE_DN is not set, so the directory cannot be read.');
  /* No password is never sent: an empty one is an anonymous sign-in to Active Directory. */
  if (config.passwordProblem) throw new HttpError(400, config.passwordProblem);
  if (!config.servicePassword) throw new HttpError(400, 'The service account has no password: save it in Settings, or set NI_LDAP_SERVICE_PASSWORD on the server.');
  const client = await connect(config);
  try {
    await bind(client, config.serviceDn, config.servicePassword);
    const list = await ldapSearch(client, computerBaseOf(config), COMPUTER_FILTER, COMPUTER_ATTRS);
    return list.map(e => computerOf(e.attrs, e.dn)).filter(c => c.name);
  } finally { close(client); }
}

/* A print queue a print server published in AD (a printQueue under its computer account): its name, the server, its
   port (the printer's address or host name), driver and the location set on the server. Only these are read. */
/* The Comment of a shared printer is published as its description; the name it is shared by as printShareName. */
export const PRINTER_ATTRS = ['printername', 'servername', 'shortservername', 'portname', 'drivername', 'location', 'description', 'printsharename'];
const cut = (v, n = 200) => String(v ?? '').trim().slice(0, n);
export function printQueueOf(a) {
  return { name: cut(a.printername?.[0]), server: cut(a.shortservername?.[0] || String(a.servername?.[0] || '').split('.')[0]), port: cut(a.portname?.[0]),
    driver: cut(a.drivername?.[0]), location: cut(a.location?.[0]), comment: cut(a.description?.[0]), share: cut(a.printsharename?.[0]) };
}
/* Every published print queue under the computer base (where the print servers' accounts are), at most 5000. */
export async function ldapListPrinters(config) {
  if (!config.serviceDn || config.passwordProblem || !config.servicePassword) return [];
  const client = await connect(config);
  try {
    await bind(client, config.serviceDn, config.servicePassword);
    const list = await ldapSearch(client, computerBaseOf(config), '(objectClass=printQueue)', PRINTER_ATTRS);
    return list.map(e => printQueueOf(e.attrs)).filter(q => q.name).slice(0, 5000);
  } finally { close(client); }
}

/* Every user the sync covers, read with the service account: the members of the sign-in group, each with admin set
   when they are in the admin group. */
export async function ldapListUsers(config) {
  if (!config.serviceDn) throw new Error('NI_LDAP_SERVICE_DN is not set, so the directory cannot be read.');
  /* No password is never sent: an empty one is an anonymous sign-in to Active Directory. */
  if (config.passwordProblem) throw new HttpError(400, config.passwordProblem);
  if (!config.servicePassword) throw new HttpError(400, 'The service account has no password: save it in Settings, or set NI_LDAP_SERVICE_PASSWORD on the server.');
  const client = await connect(config);
  try {
    await bind(client, config.serviceDn, config.servicePassword);
    /* In Active Directory a computer account is a person too: it is left out, so PC01$ never becomes a user. */
    const userFilter = config.userFilter || DEFAULT_USER_FILTER;
    const members = async group => (await ldapSearch(client, config.searchBase, `(&${userFilter}${chain(group)})`, userAttrs(config)))
      .map(e => profileOf(e.attrs, config)).filter(p => p.login);
    const everyone = (await ldapSearch(client, config.searchBase, userFilter, userAttrs(config))).map(e => profileOf(e.attrs, config)).filter(p => p.login);
    const sameLogin = (a, list) => { const set = new Set(list.map(p => p.login.toLowerCase())); return p => set.has(p.login.toLowerCase()); };
    const people = isDn(config.group) ? everyone.filter(sameLogin(null, await members(config.group)))
      : everyone.filter(p => inGroup(p, config.group));
    const isAdmin = !config.adminGroup ? () => false
      : isDn(config.adminGroup) ? sameLogin(null, await members(config.adminGroup))
      : p => inGroup(p, config.adminGroup);
    /* A disabled account is not one of them: the sync switches the person off, as one who left the group. */
    return people.filter(p => !p.disabled).map(p => ({ ...p, admin: isAdmin(p) }));
  } finally { close(client); }
}
