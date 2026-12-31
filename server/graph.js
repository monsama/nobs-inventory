/* Microsoft Graph as a second source: the join status, Intune enrolment and compliance of each device, and the values
   the inventory does not have yet. It signs in with a certificate, so no password is kept, and it only reads. */
import { historyLens, noteChanges } from './sync-changes.js';
import { GRAPH_FILL } from '../public/js/sync-map.js';
import crypto from 'node:crypto';
import { HttpError } from './errors.js';
import { MAX_BYTES, freeUserId, loadState, saveState, intakeOf, newDevices } from './state.js';
import { autoBackup } from './backup.js';
import { readSecret } from './secrets.js';
import { stamp, typeFor, typeSetByHand, typesByOs, modelFor } from './feed.js';
import { putSoftware } from './software-changes.js';
import { settleWaiting } from './settle.js';
import { stockToInUse } from './stock-auto.js';
import { checkAddress } from './validate.js';
import { fillField, officeLocations, profileFields, noteValue, pickOf } from './fill.js';
import { graphOsName, managedBy } from '../public/js/intune.js';
import { isIntuneTempName, isPlaceholderSerial } from '../public/js/serials.js';
import { loginCore, mergeSamePeople } from '../public/js/people-match.js';
import { dnsHost, hostLike } from '../public/js/name-twin.js';
/* A Graph request that hangs gives up after a minute, so it does not hold up the other syncs and the sheet clean-up. */
const GRAPH_TIMEOUT_MS = 60000;

/* Intune writes a MAC as twelve hex digits with no separators (00155D012345). It is stored the way the inventory writes
   one, 00:15:5d:01:23:45; a value that is not a MAC is left out, so it cannot make the whole sync fail its checks. */
export const macOf = raw => {
  const v = String(raw || '').trim();
  const r = checkAddress('mac', /^[0-9a-f]{12}$/i.test(v) ? v.match(/../g).join(':') : v);
  return v && r.ok ? r.value : '';
};

export const GRAPH = 'https://graph.microsoft.com/v1.0';
const GRAPH_ORIGIN = 'https://graph.microsoft.com';

/* The tenant and the app are named in the environment; the certificate and its private key come from secrets (or files). */
export function graphConfigOf(env) {
  const tenant = (env.NI_GRAPH_TENANT || '').trim(), clientId = (env.NI_GRAPH_CLIENT_ID || '').trim();
  const keyPem = readSecret(env, 'NI_GRAPH_KEY'), certPem = readSecret(env, 'NI_GRAPH_CERT');
  if (!tenant || !clientId || !keyPem || !certPem) return null;
  return { tenant, clientId, keyPem, certPem };
}

/* The thumbprint Entra shows for an uploaded certificate: SHA-1, upper-case hex. */
export const entraThumbprintOf = certPem => crypto.createHash('sha1').update(new crypto.X509Certificate(certPem).raw).digest('hex').toUpperCase();
/* The thumbprint Microsoft matches the certificate by: the SHA-256 of the certificate, base64url. */
export const thumbprintOf = certPem => crypto.createHash('sha256').update(new crypto.X509Certificate(certPem).raw).digest('base64url');

/* A signed assertion that proves the app holds the private key. It is valid for five minutes. */
export function clientAssertion(cfg, now = new Date()) {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const t = Math.floor(+now / 1000);
  const head = b64({ alg: 'RS256', typ: 'JWT', 'x5t#S256': thumbprintOf(cfg.certPem) });
  const body = b64({ aud: `https://login.microsoftonline.com/${cfg.tenant}/oauth2/v2.0/token`, iss: cfg.clientId, sub: cfg.clientId, jti: crypto.randomUUID(), nbf: t, exp: t + 300 });
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), cfg.keyPem).toString('base64url');
  return `${head}.${body}.${sig}`;
}

/* An app-only access token from Entra, signed in with the certificate (clientAssertion). scope is Graph's by default. A
   refusal becomes a 502 that says, in the setup's words, what to fix. */
export async function graphToken(cfg, now = new Date(), fetchImpl = fetch, scope = `${GRAPH_ORIGIN}/.default`) {
  const body = new URLSearchParams({
    client_id: cfg.clientId, scope, grant_type: 'client_credentials',
    client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer', client_assertion: clientAssertion(cfg, now),
  });
  const r = await fetchImpl(`https://login.microsoftonline.com/${cfg.tenant}/oauth2/v2.0/token`, { method: 'POST', signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS), headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    const why = String(j.error_description || j.error || r.status).split('\r')[0].slice(0, 200);
    throw new HttpError(502, (signInHint(why) || 'Microsoft did not give a token.') + ' (' + why + ')');
  }
  return j.access_token;
}

/* What the usual sign-in errors mean, in the words of the setup steps. */
/** @type {[RegExp, string][]} */
const SIGN_IN_HINTS = [
  [/AADSTS700027|AADSTS700023|certificate|Client assertion contains an invalid signature/i, 'Entra does not know this certificate. Upload the .cer to the app registration, under Certificates & secrets, and check the thumbprint.'],
  [/AADSTS700016|application with identifier .* was not found/i, 'There is no app with this application (client) ID in this tenant. Copy it from the app registration\'s Overview page.'],
  [/AADSTS90002|AADSTS900023|tenant .* not found|invalid tenant/i, 'There is no tenant with this directory (tenant) ID. Copy it from the app registration\'s Overview page.'],
  [/AADSTS7000112|disabled/i, 'The app registration is disabled in Entra.'],
];
const signInHint = why => (SIGN_IN_HINTS.find(([re]) => re.test(why)) || [])[1];

/* Signs in and reads one device from each list the sync reads. A list that answers 403 lacks its permission or the admin
   consent for it. */
export async function testGraph(cfg, fetchImpl = fetch) {
  const token = await graphToken(cfg, new Date(), fetchImpl);
  const lists = [['devices', 'Device.Read.All', `${GRAPH}/devices?$top=1&$select=id`], ['managedDevices', 'DeviceManagementManagedDevices.Read.All', `${GRAPH}/deviceManagement/managedDevices?$top=1&$select=id`]];
  const out = { signedIn: true, missing: [] };
  for (const [name, permission, url] of lists) {
    const r = await fetchImpl(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS) });
    out[name] = r.ok;
    if (!r.ok) out.missing.push(r.status === 403 || r.status === 401 ? permission : `${permission} (Microsoft Graph answered ${r.status})`);
  }
  /* Defender for Endpoint is read only when Settings asks for it: its own API, with its own permission. */
  if (cfg.defender === 'on') {
    try {
      const dt = await graphToken(cfg, new Date(), fetchImpl, `${DEFENDER_ORIGIN}/.default`);
      const r = await fetchImpl(`${DEFENDER_ORIGIN}/api/machines?$top=1`, { headers: { authorization: `Bearer ${dt}` }, signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS) });
      out.defender = r.ok;
      if (!r.ok) out.missing.push(r.status === 403 || r.status === 401 ? DEFENDER_PERMISSION : `${DEFENDER_PERMISSION} (Defender answered ${r.status})`);
    } catch (e) { out.defender = false; out.missing.push(`${DEFENDER_PERMISSION} (${e.message})`); }
  }
  if (cfg.autopilot === 'on') {
    const r = await fetchImpl(`${GRAPH}/deviceManagement/windowsAutopilotDeviceIdentities?$top=1`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS) });
    out.autopilot = r.ok;
    if (!r.ok) out.missing.push(r.status === 403 || r.status === 401 ? AUTOPILOT_PERMISSION : `${AUTOPILOT_PERMISSION} (Microsoft Graph answered ${r.status})`);
  }
  /* People are read only when Settings asks for them; then their permission is checked too. */
  if (cfg.people && cfg.people !== 'off') {
    const r = await fetchImpl(`${GRAPH}/users?$top=1&$select=id`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS) });
    out.users = r.ok;
    if (!r.ok) out.missing.push(r.status === 403 || r.status === 401 ? 'User.Read.All' : `User.Read.All (Microsoft Graph answered ${r.status})`);
  }
  return out;
}

/* Every page of a list. A next link is only followed while it stays on Microsoft Graph. */
export async function graphAll(token, url, fetchImpl = fetch, origin = GRAPH_ORIGIN, what = 'Microsoft Graph') {
  const out = [];
  let next = url;
  for (let pages = 0; next; pages++) {
    /* A list cut short would make every device not read look gone: the sync stops instead. */
    if (pages >= 1000) throw new HttpError(502, `${what} returned more than 1000 pages; the sync was stopped so no device is marked as gone by mistake.`);
    if (new URL(next).origin !== origin) throw new HttpError(502, `${what} gave a link to somewhere else.`);
    const r = await fetchImpl(next, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS) });
    if (!r.ok) { const e = Object.assign(new HttpError(502, `${what} answered ${r.status} for ${new URL(url).pathname}.`), { upstream: r.status }); throw e; }
    const j = await r.json();
    out.push(...(j.value || []));
    next = j['@odata.nextLink'] || null;
  }
  return out;
}

/* Microsoft Defender for Endpoint: its machines, read with the same app and certificate, from its own API. */
const DEFENDER_ORIGIN = 'https://api.securitycenter.microsoft.com';
const DEFENDER_PERMISSION = 'Machine.Read.All (WindowsDefenderATP)';
const AUTOPILOT_PERMISSION = 'DeviceManagementServiceConfig.Read.All';
const DEVICE_SELECT = 'id,deviceId,displayName,operatingSystem,trustType,isManaged,approximateLastSignInDateTime,accountEnabled';
const MANAGED_BASE = 'id,azureADDeviceId,deviceName,serialNumber,manufacturer,model,operatingSystem,osVersion,userPrincipalName,totalStorageSpaceInBytes,freeStorageSpaceInBytes,physicalMemoryInBytes,wiFiMacAddress,ethernetMacAddress,lastSyncDateTime,enrolledDateTime,complianceState,isEncrypted,managementAgent,userDisplayName,imei,phoneNumber,managedDeviceOwnerType';
/* Category, jailbroken and supervised: v1.0 has them. A tenant or API version that refuses one of them (Graph answers 400
   for a property it does not know) gets the list without them, so the sync never fails over an extra. Whether a device
   was set up with Autopilot comes from the Autopilot list (Settings), as v1.0 has no autopilotEnrolled. */
/* deviceEnrollmentType in words (the common ones; others are left out). */
const ENROLL = { userEnrollment: 'By the user', deviceEnrollmentManager: 'Device enrollment manager', appleBulkWithUser: 'Apple Business Manager, with user',
  appleBulkWithoutUser: 'Apple Business Manager, without user', windowsAzureADJoin: 'Entra join', windowsBulkUserless: 'Provisioning package',
  windowsAutoEnrollment: 'Automatic (MDM)', windowsBulkAzureDomainJoin: 'Provisioning package, Entra join', windowsCoManagement: 'Co-management',
  windowsAzureADJoinUsingDeviceAuth: 'Autopilot (self-deploying or pre-provisioned)', appleUserEnrollment: 'Apple User Enrollment', appleUserEnrollmentWithServiceAccount: 'Apple User Enrollment' };
const MANAGED_SELECT = MANAGED_BASE + ',deviceCategoryDisplayName,jailBroken,isSupervised,enrollmentProfileName,managementCertificateExpirationDate,androidSecurityPatchLevel,subscriberCarrier,deviceEnrollmentType,chassisType';
/* How a join type reads in the inventory. Graph's ServerAd is a device joined to the on-premises AD and registered in Entra
   from there: hybrid joined. A device joined to the on-premises AD only is not in Graph at all. */
export const JOIN = { AzureAd: 'Entra joined', ServerAd: 'Hybrid joined', Workplace: 'Entra registered' };
const clean = v => String(v ?? '').trim();
const at0 = now => stamp(now);
/* Intune's chassis type in the words of the type rules' chassis rule (a laptop is a notebook); others say nothing. */
const CHASSIS = { laptop: 'laptop', desktop: 'desktop', worksWorkstation: 'desktop', enterpriseServer: 'server' };
/* The model with its maker in front, unless the model already starts with it: Intune gives "HP" and "HP ProDesk 600"
   for the same device, which would read "HP HP ProDesk 600". */
export const makerModel = (maker, model) => {
  const mk = clean(maker), md = clean(model);
  if (!mk) return md; if (!md) return mk;
  return md.toLowerCase() === mk.toLowerCase() || md.toLowerCase().startsWith(mk.toLowerCase() + ' ') ? md : mk + ' ' + md;
};
const OWNERSHIP = { company: 'Company', personal: 'Personal' };
const gb = bytes => (Number(bytes) > 0 ? `${Math.round(Number(bytes) / 2 ** 30)} GB` : '');

/* One record per device: the Intune view where there is one, otherwise the Entra view, matched by the Entra device id. */
export function toRecords(devices, managed) {
  const byAad = new Map(devices.map(d => [d.deviceId, d]));
  const seen = new Set();
  const out = managed.map(m => {
    const d = byAad.get(m.azureADDeviceId) || {};
    seen.add(m.azureADDeviceId);
    return {
      /* Intune only when its agent says so: the list also holds devices Defender or Configuration Manager alone knows. */
      graphId: m.id, aadId: m.azureADDeviceId, entraId: clean(d.id), intuneId: clean(m.id), intune: managedBy(m.managementAgent) === 'Intune', name: clean(m.deviceName || d.displayName),
      /* A placeholder serial ("To be filled by O.E.M.") names no device: kept, it would tie unrelated devices together. */
      serial: isPlaceholderSerial(clean(m.serialNumber)) ? '' : clean(m.serialNumber),
      join: JOIN[d.trustType] || clean(d.trustType), managed: managedBy(m.managementAgent), ...(d.accountEnabled === false ? { disabled: true } : {}),
      enrolled: clean(m.enrolledDateTime), lastSync: clean(m.lastSyncDateTime || d.approximateLastSignInDateTime),
      compliance: clean(m.complianceState), encrypted: m.isEncrypted === true ? 'yes' : m.isEncrypted === false ? 'no' : '',
      owner: clean(m.userPrincipalName), ownerName: clean(m.userDisplayName), os: clean(graphOsName(m.operatingSystem, m.osVersion, d.operatingSystem)),
      platform: clean(m.operatingSystem), chassis: CHASSIS[clean(m.chassisType)] || '', lastCheckIn: clean(m.lastSyncDateTime), lastSignIn: clean(d.approximateLastSignInDateTime),
      model: makerModel(m.manufacturer, m.model), mac: macOf(m.wiFiMacAddress) || macOf(m.ethernetMacAddress),
      ram: gb(m.physicalMemoryInBytes), disk: gb(m.totalStorageSpaceInBytes), free: gb(m.freeStorageSpaceInBytes),
      /* A phone's number and IMEI, and whether the company or the person owns it. */
      imei: clean(m.imei).replace(/\s+/g, ''), phone: clean(m.phoneNumber), ownership: OWNERSHIP[m.managedDeviceOwnerType] || '',
      /* Its category in Intune, whether Autopilot set it up, a jailbroken or rooted phone, a supervised iPhone or iPad. */
      category: /^unknown$/i.test(clean(m.deviceCategoryDisplayName)) ? '' : clean(m.deviceCategoryDisplayName).slice(0, 60),
      jailbroken: /^true$/i.test(clean(m.jailBroken)) ? 'yes' : '', supervised: m.isSupervised === true ? 'yes' : '',
      /* How it was enrolled and with which profile, when its Intune certificate ends (renewed when it checks in), the
         security patch level of an Android phone and its carrier. */
      enrollProfile: clean(m.enrollmentProfileName).slice(0, 120), enrollType: ENROLL[m.deviceEnrollmentType] || '',
      certExpires: /^\d{4}-\d{2}-\d{2}/.test(clean(m.managementCertificateExpirationDate)) && !/^0001/.test(clean(m.managementCertificateExpirationDate)) ? clean(m.managementCertificateExpirationDate).slice(0, 10) : '',
      patch: /^\d{4}-\d{2}-\d{2}$/.test(clean(m.androidSecurityPatchLevel)) ? clean(m.androidSecurityPatchLevel) : '', carrier: clean(m.subscriberCarrier).slice(0, 60),
    };
  });
  /* Devices Entra knows but Intune does not: they have no serial here, so they are matched by name. */
  for (const d of devices) if (!seen.has(d.deviceId)) out.push({
    graphId: d.id, aadId: d.deviceId, entraId: clean(d.id), name: clean(d.displayName), serial: '', join: JOIN[d.trustType] || clean(d.trustType), ...(d.accountEnabled === false ? { disabled: true } : {}),
    /* Entra's isManaged is true for any MDM or Configuration Manager: not Intune's word, as Intune does not list it. */
    managed: d.isManaged ? 'Another MDM or Configuration Manager' : '', enrolled: '', lastSync: clean(d.approximateLastSignInDateTime), compliance: '', encrypted: '',
    owner: '', ownerName: '', os: '', platform: '', lastCheckIn: '', lastSignIn: clean(d.approximateLastSignInDateTime), model: '', mac: '', ram: '', disk: '',
  });
  return out;
}

/* The devices, and the people when Settings asks for them (cfg.people). users is null when people are not read, and
   peopleError says why when the app may not read them: the devices are synced all the same. */
export async function fetchGraphAll(cfg, now = new Date(), fetchImpl = fetch) {
  const token = await graphToken(cfg, now, fetchImpl);
  const devices = await graphAll(token, `${GRAPH}/devices?$select=${DEVICE_SELECT}`, fetchImpl);
  let fallback = false;
  const managed = await graphAll(token, `${GRAPH}/deviceManagement/managedDevices?$select=${MANAGED_SELECT}`, fetchImpl)
    .catch(e => { if (e.upstream !== 400) throw e; fallback = true; return graphAll(token, `${GRAPH}/deviceManagement/managedDevices?$select=${MANAGED_BASE}`, fetchImpl); });
  let users = null, peopleError = '';
  if (cfg.people && cfg.people !== 'off') {
    try {
      /* With each person's manager when Graph gives it with the list; without, when it will not (the rest is the same). */
      const list = await graphAll(token, `${GRAPH}/users?$select=${USER_SELECT}&$expand=manager($select=displayName)`, fetchImpl)
        .catch(e => (e.upstream === 400 ? graphAll(token, `${GRAPH}/users?$select=${USER_SELECT}`, fetchImpl) : Promise.reject(e)));
      users = list.filter(u => u.userType !== 'Guest');
    }
    catch (e) { peopleError = /answered 40[13]/.test(e.message) ? 'People were not read: the app needs the permission User.Read.All (Application), with admin consent.' : 'People were not read: ' + e.message; }
  }
  let machines = null, defenderError = '';
  if (cfg.defender === 'on') {
    try {
      const dt = await graphToken(cfg, now, fetchImpl, `${DEFENDER_ORIGIN}/.default`);
      machines = await graphAll(dt, `${DEFENDER_ORIGIN}/api/machines`, fetchImpl, DEFENDER_ORIGIN, 'Defender for Endpoint');
    } catch (e) {
      defenderError = [401, 403].includes(e.upstream)
        ? `Defender was not read: the app needs the permission ${DEFENDER_PERMISSION}, type Application, with admin consent.`
        : 'Defender was not read: ' + e.message;
    }
  }
  /* Windows Autopilot: the devices registered for it, read only when Settings asks for it, with its own permission. */
  let autopilot = null, autopilotError = '';
  if (cfg.autopilot === 'on') {
    try { autopilot = await graphAll(token, `${GRAPH}/deviceManagement/windowsAutopilotDeviceIdentities`, fetchImpl, GRAPH_ORIGIN, 'Windows Autopilot'); }
    catch (e) { autopilotError = [401, 403].includes(e.upstream) ? `Autopilot was not read: the app needs the permission ${AUTOPILOT_PERMISSION}, type Application, with admin consent.` : 'Autopilot was not read: ' + e.message; }
  }
  const records = toRecords(devices, managed);
  /* Secure Boot, from Intune's health attestation of each Windows device: read only when Settings asks for it. */
  let secureBootError = '';
  if (cfg.secureBoot === 'on') {
    try { addSecureBoot(records, await fetchSecureBoot(token, managed, fetchImpl)); }
    catch (e) { secureBootError = 'Secure Boot was not read: ' + e.message; }
  }
  /* Microsoft Defender Antivirus as Intune reports it on each Windows device: for the Antivirus field beside Lansweeper. */
  let protectionError = '';
  try { addProtection(records, await fetchProtection(token, managed, fetchImpl)); }
  catch (e) { protectionError = 'The antivirus state was not read: ' + e.message; }
  return { records, users, peopleError, machines, defenderError, autopilot, autopilotError, fallback, secureBootError, protectionError };
}

/* ---------- Secure Boot ----------
   Graph gives a device's health attestation (deviceHealthAttestationState) only when that one device is asked for, not
   in the list. The Windows devices Intune manages are asked in batches of 20 ($batch), with the permission the sync has
   already (DeviceManagementManagedDevices.Read.All). A device that has not reported it yet stays unknown. */
const BATCH = 20;
export const secureBootOf = v => (/^(enabled|on|true)$/i.test(clean(v)) ? 'on' : /^(disabled|off|false)$/i.test(clean(v)) ? 'off' : '');
/* Returns a Map of Intune device id to { secureBoot: 'on' or 'off', at: the day reported }, for the Windows devices
   Intune manages. Throws when Graph refuses the batch, or every device (the permission is missing). */
export async function fetchSecureBoot(token, managed, fetchImpl = fetch) {
  const ids = (managed || []).filter(m => managedBy(m.managementAgent) === 'Intune' && /windows/i.test(clean(m.operatingSystem)) && m.id).map(m => m.id);
  const out = new Map();
  let refused = 0;
  for (let i = 0; i < ids.length; i += BATCH) {
    const part = ids.slice(i, i + BATCH);
    const body = { requests: part.map((id, n) => ({ id: String(n), method: 'GET', url: `/deviceManagement/managedDevices/${encodeURIComponent(id)}?$select=id,deviceHealthAttestationState` })) };
    const r = await fetchImpl(`${GRAPH}/$batch`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS) });
    if (!r.ok) throw new HttpError(502, `Microsoft Graph answered ${r.status} for the device health.`);
    const j = await r.json();
    for (const x of j.responses || []) {
      const id = part[Number(x.id)];
      if (!id) continue;
      if (x.status === 401 || x.status === 403) { refused++; continue; }
      /* Throttled or failed for this one device: what it had is kept, not taken away. */
      if (x.status === 429 || x.status >= 500) { out.set(id, { keep: true }); continue; }
      const h = x.status === 200 && x.body && x.body.deviceHealthAttestationState;
      const v = h ? secureBootOf(h.secureBoot) : '';
      if (v) out.set(id, { secureBoot: v, at: /^\d{4}-\d{2}-\d{2}/.test(clean(h.lastUpdateDateTime)) && !/^0001/.test(clean(h.lastUpdateDateTime)) ? clean(h.lastUpdateDateTime).slice(0, 10) : '' });
    }
  }
  if (refused && !out.size) throw new HttpError(502, 'Microsoft Graph refused the device health (the app needs DeviceManagementManagedDevices.Read.All).');
  return out;
}
export function addSecureBoot(records, found) {
  for (const r of records) { const x = r.intuneId && found.get(r.intuneId); if (x && x.keep) r.secureBootKeep = true; else if (x) { r.secureBoot = x.secureBoot; if (x.at) r.secureBootAt = x.at; } }
}

/* ---------- Microsoft Defender Antivirus from Intune ----------
   Intune reports each Windows device's protection (windowsProtectionState) only when that one device is asked for:
   asked in batches of 20, with the permission the sync has. It knows Microsoft Defender Antivirus only, not another
   product; a device where Defender is off (another product protects it) gets no value from Intune. The text is the one
   the Lansweeper push writes ("Windows Defender, scanning on, up to date"), with "reboot pending" when Intune says so. */
export function protectionText(p) {
  if (!p || typeof p !== 'object' || p.malwareProtectionEnabled !== true) return '';
  const state = clean(p.deviceState).toLowerCase();
  const parts = ['Windows Defender', p.realTimeProtectionEnabled === true ? 'scanning on' : 'scanning OFF', p.signatureUpdateOverdue === true ? 'out of date' : 'up to date'];
  if (p.rebootRequired === true || /rebootpending/.test(state)) parts.push('reboot pending');
  return parts.join(', ');
}
/* Returns a Map of Intune device id to { av } (empty when Defender is off), or { keep: true } when Graph could not
   answer for the device this time. Throws when Graph refuses the batch, or every device (the permission is missing). */
export async function fetchProtection(token, managed, fetchImpl = fetch) {
  const ids = (managed || []).filter(m => managedBy(m.managementAgent) === 'Intune' && /windows/i.test(clean(m.operatingSystem)) && m.id).map(m => m.id);
  const out = new Map();
  let refused = 0;
  for (let i = 0; i < ids.length; i += BATCH) {
    const part = ids.slice(i, i + BATCH);
    const body = { requests: part.map((id, n) => ({ id: String(n), method: 'GET', url: `/deviceManagement/managedDevices/${encodeURIComponent(id)}/windowsProtectionState` })) };
    const r = await fetchImpl(`${GRAPH}/$batch`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS) });
    if (!r.ok) throw new HttpError(502, `Microsoft Graph answered ${r.status} for the antivirus state.`);
    const j = await r.json();
    for (const x of j.responses || []) {
      const id = part[Number(x.id)];
      if (!id) continue;
      if (x.status === 401 || x.status === 403) { refused++; continue; }
      if (x.status === 429 || x.status >= 500) { out.set(id, { keep: true }); continue; }
      /* A device that has not reported its protection yet (404) has no value from Intune. */
      out.set(id, { av: x.status === 200 ? protectionText(x.body) : '' });
    }
  }
  if (refused && !out.size) throw new HttpError(502, 'Microsoft Graph refused the antivirus state (the app needs DeviceManagementManagedDevices.Read.All).');
  return out;
}
export function addProtection(records, found) {
  for (const r of records) { const x = r.intuneId && found.get(r.intuneId); if (x && x.keep) r.avKeep = true; else if (x && x.av) r.av = x.av; }
}

/* ---------- installed apps from Intune ----------
   The apps Intune detects on a device (detectedApps), as the software of devices Lansweeper sends no software for (a
   Mac, a phone, a laptop that never reaches the scanner): one source per device, so a package is never there twice.
   Read with the permission the sync has (DeviceManagementManagedDevices.Read.All), device by device in batches of 20,
   at most once a day for each device. Intune lists no apps of a personal device. */
export const APPS_EVERY_MS = 20 * 3600e3;
/* Windows' own packages and the parts programs need, which Intune lists by their package names: left out. */
/* By name: Windows' parts (Windows.*, MicrosoftWindows.*), the Microsoft packages Windows comes with (Microsoft.Windows…,
   Xbox, Bing, the media extensions, the frameworks other apps need), runtimes and updates. Other apps with a dotted name
   (Docker.Desktop, KeePass2.x, Microsoft.PowerToys) stay. */
const SYSTEM_APP = /^(?:(?:MicrosoftWindows|Windows|MicrosoftCorporationII)\..+|Microsoft\.(?:Windows[A-Za-z]*|Xbox[A-Za-z.]*|Gaming[A-Za-z.]*|Bing[A-Za-z]*|VCLibs.*|NET\.Native.*|UI\.Xaml.*|Services\.Store.*|WindowsAppRuntime.*|DesktopAppInstaller|StorePurchaseApp|GetHelp|Getstarted|MicrosoftOfficeHub|People|Zune[A-Za-z]*|YourPhone|Paint|ScreenSketch|SecHealthUI|MicrosoftEdge(?:\..*)?|Photos|Todos|549981C3F5F10|LanguageExperiencePack.*|[A-Za-z0-9]*(?:Image|Video|Media)Extensions?|MicrosoftStickyNotes|MicrosoftSolitaireCollection|Messaging|OneConnect|Print3D|MixedReality\.Portal|Microsoft3DViewer|Wallet|ApplicationCompatibilityEnhancements|OutlookForWindows|Copilot|StartExperiencesApp|WidgetsPlatformRuntime)|Microsoft Visual C\+\+ .*Redistributable.*|Microsoft \.NET .*(?:Runtime|Host).*|Microsoft Edge WebView2 Runtime|Microsoft Windows Desktop Runtime.*|Windows Software Development Kit.*|(?:Security )?Update for .*|Hotfix for .*)$/i;
export const isSystemApp = name => SYSTEM_APP.test(String(name || '').trim());
/* A device's apps as its software: named, without Windows' own, once each (name and version), at most 500. */
export function cleanApps(list) {
  const seen = new Set(), out = [];
  for (const a of list || []) {
    const name = clean(a && a.displayName).slice(0, 200), version = clean(a && a.version).slice(0, 100);
    if (!name || isSystemApp(name)) continue;
    const k = name.toLowerCase() + '|' + version.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k); out.push({ name, version });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 500);
}
/* Lansweeper sends this device's software: it is the source, Intune is not asked. */
export const hasLsSoftware = o => (o.software || []).some(p => p && p.src === 'Lansweeper');
/* The devices whose apps are read now: matched to an Intune device, not retired, no software from Lansweeper, not read
   in the last 20 hours. */
export function appsWanted(s, now = new Date()) {
  /* Not one in Pending devices, kept out of the syncs (excluded, detached) or whose software is kept by hand; and an Intune
     device two records here name (a retired one and its successor) is asked for the live one only. */
  const live = s.objs.filter(o => o.status !== 'retired' && !o.review && !o.excluded && !o.detached && o.graph && !o.graph.gone && o.graph.intuneId
    && !hasLsSoftware(o) && !(pickOf(o, 'software') && pickOf(o, 'software') !== 'graph'));
  const n = new Map(); for (const o of live) n.set(o.graph.intuneId, (n.get(o.graph.intuneId) || 0) + 1);
  return live.filter(o => n.get(o.graph.intuneId) === 1 && !(o.appsAt && now.getTime() - Date.parse(o.appsAt) < APPS_EVERY_MS));
}
/* Returns a Map of Intune device id to { apps } (each app as Graph names it), or { keep: true } when Graph could not
   answer for that device now. Throws when Graph refuses the batch, or every device (the permission is missing). */
export async function fetchApps(token, ids, fetchImpl = fetch) {
  const out = new Map();
  let refused = 0;
  for (let i = 0; i < ids.length; i += BATCH) {
    const part = ids.slice(i, i + BATCH);
    const body = { requests: part.map((id, n) => ({ id: String(n), method: 'GET', url: `/deviceManagement/managedDevices/${encodeURIComponent(id)}/detectedApps?$select=displayName,version` })) };
    const r = await fetchImpl(`${GRAPH}/$batch`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS) });
    if (!r.ok) throw new HttpError(502, `Microsoft Graph answered ${r.status} for the installed apps.`);
    const j = await r.json();
    for (const x of j.responses || []) {
      const id = part[Number(x.id)];
      if (!id) continue;
      if (x.status === 401 || x.status === 403) { refused++; continue; }
      if (x.status !== 200 || !x.body) { out.set(id, { keep: true }); continue; }
      let apps = Array.isArray(x.body.value) ? x.body.value : [];
      /* More than one page: the rest is read from Graph's next link (on Graph's own address only). */
      const next = x.body['@odata.nextLink'];
      if (next) { try { apps = apps.concat(await graphAll(token, next, fetchImpl)); } catch { out.set(id, { keep: true }); continue; } }
      out.set(id, { apps });
    }
  }
  if (refused && !out.size) throw new HttpError(502, 'Microsoft Graph refused the installed apps (the app needs DeviceManagementManagedDevices.Read.All).');
  return out;
}
/* Puts the apps found on the devices: the Intune software of each is replaced, software added by hand stays; a device
   Lansweeper sends software for loses Intune's (one source each). Returns how many devices changed. */
export function applyApps(s, found, now = new Date(), wanted = null) {
  let n = 0;
  const at = now.toISOString();
  for (const o of s.objs) {
    if (hasLsSoftware(o)) {
      if ((o.software || []).some(p => p && p.src === 'Intune')) { o.software = o.software.filter(p => p && p.src !== 'Intune'); n++; }
      continue;
    }
    /* Only the devices that were asked for (by id), and those still fit (not retired, excluded or kept by hand since). */
    if (wanted && !wanted.has(o.id)) continue;
    if (o.status === 'retired' || o.review || o.excluded || o.detached || (pickOf(o, 'software') && pickOf(o, 'software') !== 'graph')) continue;
    const x = o.graph && o.graph.intuneId && found.get(o.graph.intuneId);
    if (!x || x.keep) continue;
    o.appsAt = at;
    if (putSoftware(s, o, 'Intune', cleanApps(x.apps), (o.software || []).filter(p => p && p.src !== 'Intune'), stamp(now), now)) n++;
  }
  return n;
}

/* ---------- people from Entra ----------
   Entra's members (guests left out) beside the inventory's people. Settings → Entra & Intune decides how far it goes:
   off; match (the default): a person whose login is an Entra user's on-premises login (sAMAccountName) or user
   principal name gets a note of it (p.entra), so the Users list shows who is in AD, in Entra, or in both; add: as
   match, and the primary users Intune names on the inventory's devices who are nobody here yet are added (source
   entra). Entra never takes over a person from LDAP, Lansweeper or by hand: it fills in an empty name or department of
   one from Lansweeper, as Lansweeper does, and keeps the ones it added in step (name, department, switched off with the
   Entra account). The LDAP sync takes over a person from Entra with the same login, as one from Lansweeper. */
const USER_SELECT = 'id,userPrincipalName,displayName,department,accountEnabled,onPremisesSamAccountName,onPremisesSyncEnabled,userType,jobTitle,officeLocation,businessPhones,mobilePhone,mail';
const profileOfEntra = u => {
  const f = profileFields({ title: u.jobTitle, phone: (u.businessPhones || [])[0], mobile: u.mobilePhone, office: u.officeLocation, manager: u.manager && u.manager.displayName, mail: u.mail });
  return Object.keys(f).length ? { ...f, from: 'entra' } : null;
};
/* Applies Entra's users, as the sync read them, to s.users as said above, in place, then binds devices to their Intune
   primary user. mode is off, match or add. Returns the counts { inEntra, added, gone, bound }. */
export function applyGraphPeople(s, users, mode = 'match', now = new Date()) {
  const at = stamp(now), counts = { inEntra: 0, added: 0, gone: 0, bound: 0 };
  if (!users || mode === 'off') return counts;
  const byId = new Map(users.map(u => [u.id, u])), bySam = new Map(), byUpn = new Map();
  for (const u of users) { if (u.onPremisesSamAccountName) bySam.set(low(u.onPremisesSamAccountName), u); if (u.userPrincipalName) byUpn.set(low(u.userPrincipalName), u); }
  const ref = u => ({ id: u.id, upn: clean(u.userPrincipalName), enabled: u.accountEnabled !== false, synced: u.onPremisesSyncEnabled === true, seen: at });
  const taken = new Set();
  for (const p of s.users) {
    /* By any login of the person, without a domain (CORP\amuster is amuster). */
    const u = (p.entra && byId.get(p.entra.id)) || [p.login, ...(p.aliases || [])].filter(Boolean).map(a => bySam.get(loginCore(a)) || byUpn.get(loginCore(a))).find(Boolean) || null;
    if (u && !taken.has(u.id)) {
      /* Switched off by Entra before: entraOff true. false says an admin switched the person off, and stays so. With no
         mark (from before it), inactive while Entra said disabled counts as Entra's doing. */
      const entraOff = p.entraOff === true || (p.entraOff === undefined && p.active === false && !!p.entra && p.entra.enabled === false);
      taken.add(u.id); p.entra = freshen(p.entra, ref(u)); counts.inEntra++;
      /* Title, phones, office, manager and e-mail: Entra's, unless the directory gave them (it is where Entra got them). */
      if (!p.profile || p.profile.from === 'entra') { const pr = profileOfEntra(u); if (pr) p.profile = pr; else delete p.profile; }
      const name = clean(u.displayName).slice(0, 120), dept = clean(u.department).slice(0, 120);
      if (p.source === 'entra') {
        if (name) p.name = name; if (dept) p.dept = dept; else delete p.dept;
        /* Disabled in Entra: switched off here, marked as Entra's doing. Enabled again: back on only when Entra switched it
           off; a person an admin switched off stays off, whatever Entra says. */
        const on = u.accountEnabled !== false;
        if (!on && p.active !== false) { p.active = false; p.entraOff = true; p.leftAt = now.toISOString(); delete p.leftBy; }
        else if (!on) p.entraOff = entraOff;
        else if (entraOff) { p.active = true; delete p.entraOff; delete p.leftAt; delete p.leftBy; }
        else if (p.active === false) p.entraOff = false;
        else delete p.entraOff;
      }
      else {
        if (p.source === 'lansweeper' && name && low(p.name) === low(p.login)) p.name = name;
        /* Anyone else without a department (from the directory, Lansweeper or typed) gets Entra's, noted as Entra's, so it
           follows Entra until another source or a person sets one. */
        if (dept && (!p.dept || p.deptFrom === 'entra') && p.dept !== dept) { p.dept = dept; p.deptFrom = 'entra'; }
      }
    } else if (p.entra && !p.entra.gone) {
      p.entra = { ...p.entra, gone: at }; counts.gone++;
      /* Someone added from Entra and deleted there has left, as one disabled there has. */
      if (p.source === 'entra' && p.active !== false) { p.active = false; p.entraOff = true; p.leftAt = now.toISOString(); delete p.leftBy; }
    }
  }
  if (mode === 'add') {
    const owners = new Set(s.objs.filter(o => o.status !== 'retired' && o.graph && !o.graph.gone && o.graph.owner).map(o => low(o.graph.owner)));
    for (const upn of owners) {
      const u = byUpn.get(upn); if (!u || taken.has(u.id)) continue;
      const login = clean(u.onPremisesSamAccountName) || clean(u.userPrincipalName);
      if (!login || s.users.some(x => low(x.login) === low(login) || (x.aliases || []).some(a => low(a) === low(login) || low(a) === upn))) continue;
      s.users.push({ id: freeUserId(s.users, 'entra-' + low(login).replace(/[^a-z0-9._-]+/g, '-').slice(0, 40)), login, name: clean(u.displayName).slice(0, 120) || login,
        ...(clean(u.department) ? { dept: clean(u.department).slice(0, 120) } : {}), role: 'none', groups: [], source: 'entra', active: u.accountEnabled !== false, entra: ref(u),
        ...(profileOfEntra(u) ? { profile: profileOfEntra(u) } : {}) });
      taken.add(u.id); counts.added++;
    }
  }
  /* A device whose primary user in Intune is one of the people, and that has nobody else yet (or that person's name, as
     the device sync filled it in), is bound to them, so it moves with a rename. */
  const byOwner = new Map(s.users.filter(p => p.entra && !p.entra.gone && p.entra.upn).map(p => [low(p.entra.upn), p]));
  for (const o of s.objs) {
    /* Only a device in use, or in stock by itself (nobody was known when it came in): one taken back into stock by a
       person, or retired, keeps nobody, whatever Intune still says. */
    if (!(o.status === 'active' || (o.status === 'stock' && o.stockAuto)) || o.uid || o.hotdesk || !o.graph || o.graph.gone || !o.graph.owner || pickOf(o, 'user') === 'hand') continue;
    const p = byOwner.get(low(o.graph.owner));
    if (p && (!o.user || low(o.user) === low(p.name) || low(o.user) === low(o.graph.ownerName))) { o.uid = p.id; o.user = p.name; counts.bound++; }
  }
  return counts;
}

/* A record read again with nothing new but the time it was read keeps the one saved, the same day: a sync that finds
   nothing changed does not write every device and person again. Read shows the first read of the day then. */
const sameDay = (a, b) => String(a || '').slice(0, 10) === String(b || '').slice(0, 10);
export function freshen(old, next) {
  if (!old || typeof old !== 'object' || !sameDay(old.seen, next.seen)) return next;
  const strip = x => JSON.stringify({ ...x, seen: undefined });
  return strip(old) === strip(next) ? old : next;
}
/* What Graph keeps on a device: how it is joined and managed, its compliance, encryption, primary user and when it was
   last seen, as Graph reports them. Shown on the device; never edited there. */
/* aadId is Entra's device ID (the one on the device: dsregcmd /status), entraId the object ID of its record in Entra,
   intuneId the device's ID in Intune. */
const graphOf = (r, at, added) => ({ id: r.graphId, aadId: r.aadId, ...(r.entraId ? { entraId: r.entraId } : {}), ...(r.intuneId ? { intuneId: r.intuneId } : {}), join: r.join, managed: r.managed, enrolled: r.enrolled, lastSync: r.lastSync,
  lastCheckIn: r.lastCheckIn || '', lastSignIn: r.lastSignIn || '', compliance: r.compliance, encrypted: r.encrypted, owner: r.owner,
  ownerName: r.ownerName || '', os: r.os || '', seen: at, ...(added ? { added: true } : {}), ...(r.disabled ? { disabled: true } : {}),
  ...Object.fromEntries(['free', 'imei', 'phone', 'ownership', 'category', 'autopilot', 'jailbroken', 'supervised', 'enrollProfile', 'enrollType', 'certExpires', 'patch', 'carrier', 'secureBoot', 'secureBootAt'].map(k => [k, r[k]]).filter(([, v]) => v)) });
/* The fields Graph can give a device, with their names for the history. */
/* The fields Intune fills in: one list with Settings → Data sources (public/js/sync-map.js). */
const FILL = GRAPH_FILL;
/* When a record was last heard of: its last Intune check-in or Entra sign-in. */
const activity = r => Math.max(Date.parse(r.lastCheckIn) || 0, Date.parse(r.lastSignIn) || 0, Date.parse(r.lastSync) || 0);
const JOIN_RANK = { 'Entra joined': 2, 'Hybrid joined': 2, 'Entra registered': 1 };
const RECENT_MS = 30 * 864e5;
/* Of several records Graph has for one device (a stale record left by a reinstall, or a hybrid-joined PC that is also
   Entra registered), the one that is the device now: one heard of in the 30 days before the newest, then the one Intune
   manages, then the stronger join (joined before registered, as Microsoft resolves a dual state), then the newest. */
export function pickPrimary(list) {
  const newest = Math.max(...list.map(activity));
  const recent = r => newest - activity(r) <= RECENT_MS;
  /* A record disabled in Entra is never the device now while an enabled one is there. */
  return [...list].sort((a, b) => Number(!!a.disabled) - Number(!!b.disabled) || Number(recent(b)) - Number(recent(a)) || Number(!!b.intune) - Number(!!a.intune)
    || (JOIN_RANK[b.join] || 0) - (JOIN_RANK[a.join] || 0) || activity(b) - activity(a))[0];
}
const lastOf = r => { const t = activity(r); return t ? new Date(t).toISOString() : ''; };
/* The other records of a device, newest first, to be cleaned up in Entra. */
const othersOf = (list, primary) => list.filter(r => r !== primary).sort((a, b) => activity(b) - activity(a)).slice(0, 10)
  .map(r => ({ id: r.graphId, join: r.join, managed: r.managed, serial: r.serial, last: lastOf(r), ...(r.disabled ? { disabled: true } : {}) }));
const low = v => clean(v).toLowerCase();
const groupBy = (list, key) => { const m = new Map(); for (const x of list) { const k = key(x); if (k) m.set(k, [...(m.get(k) || []), x]); } return m; };

const realAadId = v => !!v && !/^[0-]+$/.test(String(v));
/* A device added from Intune while Intune had no name for it: its name is still Intune's placeholder, and no other
   source (Lansweeper) has taken it over. */
export const isStray = o => !!(o && o.graph && o.graph.added && !o.feed && isIntuneTempName(o.name));
/* The places on a device a person fills in, taken over from a stray when the device has them empty. */
const STRAY_KEEP = ['loc', 'purpose', 'purchased', 'warranty', 'price', 'supplier', 'invoice', 'notes', 'respIn', 'respEx', 'u', 'rack'];
/* Folds a stray into the device it turned out to be: what was typed on it fills the device's empty fields, its user
   goes to a device with nobody, its relations, contracts and history go to the device, and the stray goes. Its
   photos follow in the sync (strayMoves). */
export const strayMoves = new WeakMap();
function mergeStray(s, p, t, at) {
  for (const k of STRAY_KEEP) if ((t[k] === undefined || t[k] === '' || t[k] === null) && p[k] !== undefined && p[k] !== '' && p[k] !== null) t[k] = p[k];
  if (p.custom && typeof p.custom === 'object') t.custom = { ...p.custom, ...(t.custom || {}) };
  if ((p.uid || p.user) && !t.uid && !t.user && !t.hotdesk) { if (p.uid) t.uid = p.uid; if (p.user) t.user = p.user; }
  const seen = new Set((s.rels || []).filter(r => r.from !== p.id && r.to !== p.id).map(r => `${r.from}|${r.to}|${r.kind}`));
  s.rels = (s.rels || []).flatMap(r => {
    if (r.from !== p.id && r.to !== p.id) return [r];
    const n = { ...r, from: r.from === p.id ? t.id : r.from, to: r.to === p.id ? t.id : r.to }, k = `${n.from}|${n.to}|${n.kind}`;
    if (n.from === n.to || seen.has(k)) return [];
    seen.add(k); return [n];
  });
  for (const c of s.contracts || []) if (Array.isArray(c.devices) && c.devices.includes(p.id)) c.devices = [...new Set(c.devices.map(id => id === p.id ? t.id : id))];
  const h = s.history || (s.history = {});
  h[t.id] = [{ t: at, msg: `${p.code || p.name} merged in: Intune's record of this device from before Intune knew its name and serial number (${p.name})` },
    ...[...(h[t.id] || []), ...(h[p.id] || [])].sort((a, b) => String(b.t).localeCompare(String(a.t)))];
  delete h[p.id];
  strayMoves.set(s, [...(strayMoves.get(s) || []), { from: p.id, to: t.id }]);
}

/* Puts the records on the devices. All records of one device are taken together: the one that is the device now gives
   the join, enrolment and compliance, and the others are listed on it as duplicates. A record that fits two devices of
   the inventory (the same serial number or name twice) is put on neither and listed, so nothing is guessed. A device
   Graph had and no longer has is marked as gone from it. Values the device does not have yet are filled in, the primary
   user and the serial number among them; values it has are never replaced here, except on a device that was added from
   Graph, which Graph keeps up to date. A change of compliance is logged. The devices Graph has that the inventory does
   not are kept as a list, to be added from Settings. */
export function applyGraph(s, records, now = new Date()) {
  const at = stamp(now);
  const counts = { records: records.length, devices: 0, matched: 0, unmatched: 0, filled: 0, duplicates: 0, ambiguous: 0, gone: 0 };
  /* A model renamed in Settings is that name here too, as it is for Lansweeper: Graph does not put the old one back. */
  for (const r of records) if (r.model) r.model = modelFor(s, r.model);
  /* A record merged into a device (kept, ignored, with the same serial number or name) is not a second device. */
  const live = s.objs.filter(o => o.status !== 'retired' && !(o.excluded && o.review && o.review.merged));
  const retired = s.objs.filter(o => o.status === 'retired');
  /* A stray: a device added from Intune's record of a machine Intune had no name or serial number for yet (enrolled
     again, say). It is found again by the ids of that record, which stay when Intune names it, not by name or serial. */
  const strays = live.filter(isStray), strayBy = new Map();
  for (const o of strays) for (const id of [o.graph.id, o.graph.intuneId, realAadId(o.graph.aadId) ? o.graph.aadId : '']) if (id && !strayBy.has(low(id))) strayBy.set(low(id), o);
  const usual = live.filter(o => !strays.includes(o));
  const bySerial = groupBy(usual, o => low(o.serial)), byName = groupBy(usual, o => low(o.name));
  /* A device named by a DNS name (mac-07.corp.local), also by its first part: Intune names it MAC-07. */
  /* Never a DNS name of another domain, nor a name with spaces cut at a dot ("iPhone von J. Muster"). */
  const byShortName = groupBy(usual.filter(o => dnsHost(o.name)), o => dnsHost(o.name));
  const nameList = n => { const k = low(n), exact = byName.get(k) || []; if (exact.length) return exact;
    const dh = dnsHost(k); return dh ? byName.get(dh) || [] : hostLike(k) ? byShortName.get(k) || [] : []; };
  /* Entra's device id finds the device whatever its name says today, also one with no serial number (hybrid joined). */
  /* Not the empty id Intune gives a device that is not in Entra (all zeros), and only one device per id. */
  const realAad = realAadId;
  const aadCount = groupBy(usual.filter(o => o.graph && realAad(o.graph.aadId)), o => low(o.graph.aadId));
  const byAad = new Map([...aadCount].filter(([, l]) => l.length === 1).map(([k, l]) => [k, l[0]]));
  /* A retired device is known by its serial number, or by its name when the record has no other serial number: a new
     machine that took the name of a retired one is offered, not dropped. */
  const retiredHas = r => retired.some(o => (r.serial && o.serial && low(o.serial) === low(r.serial)) || (r.name && low(o.name) === low(r.name) && !(r.serial && o.serial && low(o.serial) !== low(r.serial))));
  const onDevice = new Map(), unmatched = [], ambiguous = new Map(), held = new Set(), mergedInto = new Map();
  for (const r of records) {
    /* By serial number first; by name only when the serial number does not find the device. */
    /* By name only a device with no serial number or the same one: another serial number is another machine, as in the Lansweeper sync. */
    /* Another serial number is another machine, whatever id it reports. */
    const aad0 = realAad(r.aadId) && byAad.get(low(r.aadId));
    const aad = aad0 && !(r.serial && aad0.serial && low(aad0.serial) !== low(r.serial)) ? aad0 : null;
    const found = (aad && [aad]) || (r.serial && bySerial.get(low(r.serial)))
      || (r.name && nameList(r.name).filter(o => !(o.serial && r.serial && low(o.serial) !== low(r.serial)))) || [];
    /* Another serial number is another machine, also for a stray. */
    const stray0 = [r.graphId, r.intuneId, realAad(r.aadId) ? r.aadId : ''].map(id => id && strayBy.get(low(id))).find(Boolean);
    const stray = stray0 && !(stray0.serial && r.serial && low(stray0.serial) !== low(r.serial)) ? stray0 : null;
    const put = (o, list) => onDevice.set(o, [...(onDevice.get(o) || []), ...list]);
    /* Another record of a stray merged in this sync (a stale enrolment, say): it goes with the device it was merged into. */
    if (stray && mergedInto.has(stray)) { put(mergedInto.get(stray), [r]); continue; }
    if (stray) {
      /* The machine is one the inventory has (its serial number, Entra id or name): the stray goes into it, with the
         records already put on the stray in this sync. */
      if (found.length === 1 && found[0] !== stray) {
        const t = found[0], queued = onDevice.get(stray) || [];
        mergeStray(s, stray, t, at); mergedInto.set(stray, t); onDevice.delete(stray); put(t, [...queued, r]);
        counts.strays = (counts.strays || 0) + 1; continue;
      }
      /* Otherwise the stray is that machine (also when the record fits two devices: it is the stray's own record). Once
         Intune names it, it takes the name, unless another device has it. */
      if (r.name && !isIntuneTempName(r.name) && low(r.name) !== low(stray.name) && !s.objs.some(x => x !== stray && x.status !== 'retired' && low(x.name) === low(r.name))) {
        (s.history[stray.id] ??= []).unshift({ t: at, msg: `Name changed from ${stray.name} to ${r.name}: Intune knows its name now (Microsoft Graph)` });
        stray.name = r.name;
      }
      put(stray, [r]); continue;
    }
    if (found.length > 1) {
      const k = found.map(o => o.id).join('|');
      const a = ambiguous.get(k) || { name: r.name, serial: r.serial, by: r.serial && bySerial.has(low(r.serial)) ? 'serial' : 'name', devices: found.map(o => o.id), records: 0 };
      a.records++; ambiguous.set(k, a);
      found.forEach(o => held.add(o.id));
      continue;
    }
    if (found.length) { onDevice.set(found[0], [...(onDevice.get(found[0]) || []), r]); continue; }
    /* A device the inventory has as retired is known: it is not offered to be added again. */
    if (retiredHas(r)) { counts.retired = (counts.retired || 0) + 1; continue; }
    unmatched.push(r);
  }
  for (const [o, list] of onDevice) {
    /* Records disabled in Entra (kept there before they are deleted) are counted apart, not as duplicates. */
    counts.matched++; counts.devices++; counts.duplicates += Math.max(0, list.filter(x => !x.disabled).length - 1); counts.disabled = (counts.disabled || 0) + list.filter(x => x.disabled).length;
    const r = pickPrimary(list);
    const before = o.graph || {};
    if (before.compliance && r.compliance && before.compliance !== r.compliance && !before.gone) {
      (s.history[o.id] ??= []).unshift({ t: at, msg: `Compliance changed from ${before.compliance} to ${r.compliance} (Microsoft Graph)` });
    }
    /* Graph keeps a device it added up to date, until Lansweeper takes it over; then Graph only fills gaps, like everywhere. */
    const owns = !!before.added && !o.feed;
    /* Graph could not answer for the antivirus this time: what Intune said before stays. */
    if (r.avKeep && o.vals && o.vals.av && o.vals.av.graph) r.av = o.vals.av.graph[0];
    if (r.secureBootKeep && o.graph && o.graph.secureBoot) { r.secureBoot = o.graph.secureBoot; if (o.graph.secureBootAt) r.secureBootAt = o.graph.secureBootAt; }
    { const g = graphOf(r, at, owns); if (list.length > 1) g.others = othersOf(list, r); o.graph = freshen(o.graph, g); }
    /* What Intune says of each field, as of its last check-in, beside the field (o.vals), to pick from on the page. */
    for (const k of Object.keys(FILL)) noteValue(o, k, 'graph', r[k], r.lastCheckIn || r.lastSync || at);
    /* A device excluded from sync, or detached, keeps its fields: only what Graph reports about it is updated. */
    if (o.excluded || o.detached) continue;
    /* A device Autopilot brought in before it was set up is named by its serial number: its name in Intune replaces it,
       unless another device already has that name (the directory sync may have added it meanwhile). */
    /* The directory sync may have added the machine meanwhile by its name (a hybrid join): that device, from AD alone and
       without a serial number, waits in Pending devices as a second record of this one, to be merged. */
    const adTwin = o.autopilot && o.serial && o.name === o.serial && r.name && low(r.name) !== low(o.serial)
      ? s.objs.filter(x => x !== o && x.status !== 'retired' && low(x.name) === low(r.name)) : [];
    /* Only an AD account nobody worked on yet: no person, place or link given, nothing set by hand. */
    const untouched = x => !x.uid && !x.loc && !x.rack && !Object.values(x.pick || {}).includes('hand') && !(s.rels || []).some(l => l.from === x.id || l.to === x.id);
    if (adTwin.length === 1 && !adTwin[0].review && adTwin[0].inAd && !adTwin[0].feed && !adTwin[0].graph && !adTwin[0].serial && !adTwin[0].excluded && !adTwin[0].detached && untouched(adTwin[0])) {
      const x = adTwin[0];
      x.review = { src: 'ad', at };
      (s.history[x.id] ??= []).unshift({ t: at, msg: `Waits in Pending devices: ${r.name} is ${o.code}, set up with Autopilot (serial number ${o.serial}, Microsoft Graph)` });
    }
    if (o.autopilot && o.serial && o.name === o.serial && r.name && low(r.name) !== low(o.serial)
      && !s.objs.some(x => x !== o && x.status !== 'retired' && !x.review && low(x.name) === low(r.name))) {
      (s.history[o.id] ??= []).unshift({ t: at, msg: `Name changed from ${o.name} to ${r.name}: set up with Autopilot (Microsoft Graph)` });
      o.name = r.name;
    }
    /* Empty fields are filled in (fill.js says who wins), unless Settings turned that off. A device Graph added is Graph's
       and kept up to date in full, whatever the setting. */
    for (const [k, label] of Object.entries(FILL)) {
      const picked = pickOf(o, k);
      if (picked && picked !== 'graph') continue;
      if (!picked && s.fillGraph === false && !owns) continue;
      if (!r[k] || o[k] === r[k]) continue;
      if (owns && o[k] && !(o.src && o.src[k])) (o.src ??= {})[k] = 'graph';
      if (fillField(s, o, k, r[k], 'graph', at, label)) counts.filled++;
    }
    /* Matched by name: the serial number Intune knows is taken over. */
    if (!o.serial && r.serial && pickOf(o, 'serial') !== 'hand') { o.serial = r.serial; counts.filled++; }
    /* The primary user, on a device that has nobody yet; a person chosen by hand is never replaced. Graph gives the
       display name (Lansweeper gives a login): the page binds either to the person, by login first, then by name. */
    if (r.ownerName && (o.status === 'active' || (o.status === 'stock' && o.stockAuto)) && !o.uid && !o.user && !o.hotdesk && pickOf(o, 'user') !== 'hand') { o.user = r.ownerName; counts.filled++; }
  }
  /* Graph had the device and has it no more (deleted in Entra, or renamed): what it said is kept, marked as gone, so the
     device no longer counts as joined. A device that fits a record twice keeps what it had. */
  if (mergedInto.size) s.objs = s.objs.filter(o => !mergedInto.has(o));
  for (const o of live) {
    if (mergedInto.has(o) || !o.graph || onDevice.has(o) || held.has(o.id)) continue;
    if (!o.graph.gone) { o.graph = { ...o.graph, gone: at }; counts.gone++; }
    /* What Intune said of its fields goes with it: it is not offered to pick any more. */
    for (const k of Object.keys(FILL)) noteValue(o, k, 'graph', '');
  }
  /* The devices not in the inventory, one entry for each: records with the same serial number, or without one and with
     the same name, are one device, shown by its current record. */
  const groups = new Map();
  for (const r of unmatched) { const k = r.serial ? 's:' + low(r.serial) : 'n:' + low(r.name); groups.set(k, [...(groups.get(k) || []), r]); }
  const list = [];
  for (const g of groups.values()) {
    const r = pickPrimary(g);
    /* A device only disabled records stand for is switched off in Entra: not offered to be added. */
    if (r.disabled) { counts.disabled = (counts.disabled || 0) + g.length; continue; }
    counts.unmatched++; counts.devices++; counts.duplicates += g.filter(x => !x.disabled).length - 1; counts.disabled = (counts.disabled || 0) + g.filter(x => x.disabled).length;
    list.push({ id: r.graphId, ...(r.intuneId ? { intuneId: r.intuneId } : {}), ...(realAadId(r.aadId) ? { aadId: r.aadId } : {}), name: r.name, serial: r.serial, model: r.model, os: r.os, platform: r.platform || '', ...(r.chassis ? { chassis: r.chassis } : {}), owner: r.ownerName || r.owner,
      join: r.join, managed: r.managed, compliance: r.compliance, lastSync: r.lastSync, ...(g.length > 1 ? { others: g.length - 1 } : {}) });
  }
  counts.ambiguous = ambiguous.size;
  s.graphUnmatched = list.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 2000);
  s.graphAmbiguous = [...ambiguous.values()].sort((a, b) => String(a.name).localeCompare(String(b.name))).slice(0, 500);
  return counts;
}
/* The type of a device Graph has, from its platform: a phone or tablet by its system, a Windows device by the type
   rules on its model (a notebook model is a notebook), anything else from the rules or Other. */
/* A PC that its Graph record shows to be a notebook (Intune's chassis says laptop, or the type rules know its name or
   model as one): a Notebook. Added from Graph, from AD, or by Lansweeper when its scan gave no chassis (one that did
   said what it is). Never one whose type was chosen by hand, nor any other change of type. Returns how many changed. */
export function notebooksFromGraph(s, records, at) {
  const byId = new Map((records || []).filter(r => r && r.graphId).map(r => [r.graphId, r]));
  let n = 0;
  for (const o of s.objs || []) {
    if (!o || o.type !== 'pc' || !o.graph || o.status === 'retired' || o.excluded || o.detached || (o.feed && o.feed.chassis)) continue;
    const r = byId.get(o.graph.id); if (!r) continue;
    if (typeSetByHand(s, o) || (s.history && s.history[o.id] || []).some(e => e && e.f === 'type')) continue;
    if (graphType(s, { platform: r.platform, os: r.os, model: r.model, name: r.name, chassis: r.chassis }) !== 'notebook') continue;
    o.type = 'notebook'; n++;
    ((s.history ??= {})[o.id] ??= []).unshift({ t: at, msg: `Type set to Notebook (${r.chassis === 'laptop' ? 'Intune says laptop' : 'its name or model'})` });
  }
  return n;
}
export function graphType(s, d) {
  const p = String(d.platform || d.os || '').toLowerCase();
  if (/ipados|ios/.test(p)) return 'ios';
  if (/android/.test(p)) return 'android';
  /* Intune names a Windows server's platform Windows (one managed by Defender, say): its system's name says Server. */
  const server = /windows server|\bserver 20\d\d\b/.test(`${p} ${String(d.os || '').toLowerCase()}`);
  const t = typeFor(s, '', d.model, server ? 'server' : '', d.name, d.chassis === 'laptop' ? 'laptop' : '');
  if (/macos|mac os/.test(p)) return t === 'other' || t === 'pc' ? 'notebook' : t;
  if (/windows/.test(p)) return t === 'other' ? (server ? 'server' : 'pc') : t;
  return t;
}
/* Adds devices from the list of those Graph has and the inventory does not. Each gets the next code, its type from its
   platform, what Graph knows of it, and is kept up to date by Graph from then on. */
/* A device Graph has not heard from for this many days (or never) is likely gone: it always waits in Pending devices. */
export const GRAPH_INTAKE_STALE_DAYS = 90;
/* The devices Graph has and the inventory does not become devices: pending, or straight in when Settings
   says so (one not heard from for long still waits). The list is used up. */
export function intakeFromGraph(s, now = new Date()) {
  const list = s.graphUnmatched || [], direct = intakeOf(s, 'graph') === 'direct';
  const stale = d => !Date.parse(d.lastSync) || (+now - Date.parse(d.lastSync)) / 864e5 > GRAPH_INTAKE_STALE_DAYS;
  /* One Intune has no name for yet waits too: the next syncs name it, then it is matched or added. */
  const unnamed = d => isIntuneTempName(d.name);
  const n = addFromGraph(s, list.filter(d => direct && !stale(d) && !unnamed(d)).map(d => d.id), 'the Microsoft Graph sync', now).length;
  const m = addFromGraph(s, 'all', 'the Microsoft Graph sync', now, { review: true }).length;
  s.graphUnmatched = [];
  return { direct: n, review: m };
}
/* ids are Graph device ids from s.graphUnmatched, or 'all'; who is named in the history; review: true puts them in To
   review. A name or serial number the inventory has already is skipped. The ones added leave the list. Returns their
   ids. */
export function addFromGraph(s, ids, who, now = new Date(), { review = false } = {}) {
  const at = stamp(now), want = ids === 'all' ? null : new Set(ids);
  const list = (s.graphUnmatched || []).filter(d => !want || want.has(d.id));
  const added = [];
  /* The list is from the last sync: a device the inventory got since (from Lansweeper, say), or one listed twice in Graph
     (enrolled again), is not added a second time. Retired devices count, so they are not brought back as new ones. */
  const names = new Set(s.objs.map(o => low(o.name)).filter(Boolean)), serials = new Set(s.objs.map(o => low(o.serial)).filter(Boolean));
  const codes = new Set(s.objs.map(o => o.code)), taken = new Set(s.objs.map(o => o.id));
  for (const d of list) {
    if (!d.name || names.has(low(d.name)) || (d.serial && serials.has(low(d.serial)))) continue;
    names.add(low(d.name)); if (d.serial) serials.add(low(d.serial));
    /* The next free code and id: one taken by hand (or an older counter) is passed over. */
    do { s.codeN = (s.codeN || 0) + 1; } while (codes.has('INV-' + String(s.codeN).padStart(4, '0')));
    do { s.seq = (s.seq || 100) + 1; } while (taken.has('o' + s.seq));
    codes.add('INV-' + String(s.codeN).padStart(4, '0')); taken.add('o' + s.seq);
    const o = { id: 'o' + s.seq, code: 'INV-' + String(s.codeN).padStart(4, '0'), type: graphType(s, d), name: d.name, serial: d.serial || '', status: 'active',
      loc: '', feed: null, ...(d.model ? { model: d.model } : {}), ...(d.os ? { os: d.os } : {}), ...(d.owner ? { user: d.owner } : {}),
      graph: { id: d.id, ...(d.intuneId ? { intuneId: d.intuneId } : {}), ...(d.aadId ? { aadId: d.aadId } : {}), join: d.join, managed: d.managed, compliance: d.compliance, lastSync: d.lastSync, seen: at, added: true },
      src: { name: 'graph', ...(d.serial ? { serial: 'graph' } : {}), ...(d.model ? { model: 'graph' } : {}), ...(d.os ? { os: 'graph' } : {}) },
      ...(review ? { review: { src: 'graph', at } } : { added: now.toISOString() }) };
    s.objs.push(o);
    (s.history[o.id] ??= []).unshift({ t: at, msg: review ? 'Found in Microsoft Entra or Intune: pending' : `Added from Microsoft Graph by ${who}` });
    added.push(o.id);
  }
  const done = new Set(list.map(d => d.id));
  s.graphUnmatched = (s.graphUnmatched || []).filter(d => !done.has(d.id));
  return added;
}

/* Windows Autopilot: what it says of a device it has registered (its group tag, the order number it was bought under,
   whether it is set up yet, when it last called in), kept as o.autopilot, matched by serial number. A device it has
   that the inventory does not is one bought and not set up yet: it is added by its serial number (as its name, until
   Intune names it) and waits in Pending devices, or goes straight in when Settings says so for Graph. */
export function applyAutopilot(s, list, now = new Date()) {
  const at = stamp(now), counts = { autopilot: 0, autopilotNew: 0 };
  const bySerial = new Map(s.objs.filter(o => o.serial).map(o => [low(o.serial), o]));
  const codes = new Set(s.objs.map(o => o.code)), ids = new Set(s.objs.map(o => o.id)), hit = new Set();
  for (const a of list) {
    const serial = clean(a.serialNumber);
    if (!serial) continue;
    const info = Object.fromEntries(Object.entries({ groupTag: clean(a.groupTag).slice(0, 60), order: clean(a.purchaseOrderIdentifier).slice(0, 60),
      state: clean(a.enrollmentState).slice(0, 40), lastContact: clean(a.lastContactedDateTime).slice(0, 40) }).filter(([, v]) => v));
    const o = bySerial.get(low(serial));
    if (o) { o.autopilot = freshen(o.autopilot, { ...info, seen: at }); hit.add(o); counts.autopilot++; continue; }
    do { s.codeN = (s.codeN || 0) + 1; } while (codes.has('INV-' + String(s.codeN).padStart(4, '0')));
    do { s.seq = (s.seq || 100) + 1; } while (ids.has('o' + s.seq));
    const code = 'INV-' + String(s.codeN).padStart(4, '0'), id = 'o' + s.seq;
    codes.add(code); ids.add(id);
    const model = modelFor(s, makerModel(a.manufacturer, a.model));
    const t = typeFor(s, '', model, '', serial, '');
    const wait = intakeOf(s, 'graph') !== 'direct';
    const n = { id, code, type: t === 'other' ? 'pc' : t, name: serial, serial, status: 'active', loc: '', feed: null,
      ...(model ? { model, src: { model: 'graph', serial: 'graph' } } : { src: { serial: 'graph' } }), autopilot: { ...info, seen: at },
      ...(wait ? { review: { src: 'graph', at } } : { added: now.toISOString() }) };
    s.objs.push(n); bySerial.set(low(serial), n); hit.add(n);
    (s.history[id] ??= []).unshift({ t: at, msg: wait ? 'Registered in Windows Autopilot, not set up yet: pending' : 'Added from Windows Autopilot (Microsoft Graph)' });
    counts.autopilotNew++;
  }
  /* A device taken out of Autopilot loses what Autopilot said. */
  for (const o of s.objs) if (o.autopilot && !hit.has(o)) delete o.autopilot;
  return counts;
}

/* What Defender says of a machine, kept on the device as o.defender. */
const defenderOf = (m, at) => ({ health: clean(m.healthStatus), onboarding: clean(m.onboardingStatus), risk: clean(m.riskScore),
  exposure: clean(m.exposureLevel), av: clean(m.defenderAvStatus), lastSeen: clean(m.lastSeen), seen: at });
/* Each device gets the Defender machine that is it: by its Entra device id (from Graph), else by its name or the first
   part of the machine's DNS name. Of two machines with one name, the one seen last. A device named by a DNS name
   (pc-nb35.corp.example, a docking station's second record) gets it by name only when no device is named by its
   first part: like AD, Defender belongs to PC-NB35 itself. A device Defender does not have any more loses what Defender said.
   Returns how many devices Defender has. */
export function applyDefender(s, machines, now = new Date()) {
  const at = stamp(now), byAad = new Map(), byName = new Map();
  const newer = (a, b) => !a || (Date.parse(b.lastSeen) || 0) > (Date.parse(a.lastSeen) || 0);
  for (const m of machines) {
    if (m.aadDeviceId && newer(byAad.get(low(m.aadDeviceId)), m)) byAad.set(low(m.aadDeviceId), m);
    for (const k of [low(m.computerDnsName), low(m.computerDnsName).split('.')[0]]) if (k && newer(byName.get(k), m)) byName.set(k, m);
  }
  let n = 0;
  /* The devices a DNS-named one may be a second record of: in use, not excluded and not ignored in Pending devices. */
  const names = new Set(s.objs.filter(o => o.status !== 'retired' && !o.excluded && !(o.review && o.review.ignored)).map(o => low(o.name)));
  for (const o of s.objs) {
    if (o.status === 'retired') continue;
    const name = low(o.name), short = name.split('.')[0];
    const m = (o.graph && o.graph.aadId && byAad.get(low(o.graph.aadId))) || (name && !(short !== name && names.has(short) && !o.notTwin) && (byName.get(name) || byName.get(short)));
    if (m) { o.defender = freshen(o.defender, defenderOf(m, at)); n++; } else delete o.defender;
  }
  return n;
}
/* Which of Intune's fields the last sync brought, and for how many of the devices Intune manages: so it shows what this
   tenant gives (some fields only exist for some platforms), and when Graph refused the extra fields (fallback). */
export const FIELD_REPORT = { category: 'Category', enrollType: 'How enrolled', enrollProfile: 'Enrollment profile', certExpires: 'Intune certificate end',
  patch: 'Android security patch', carrier: 'Carrier', imei: 'IMEI', phone: 'Phone number', ownership: 'Ownership', free: 'Free storage', jailbroken: 'Jailbroken', supervised: 'Supervised' };
export function graphFieldReport(records, fallback = false, now = new Date()) {
  const managed = (records || []).filter(r => r.intune);
  return { at: now.toISOString(), managed: managed.length, fallback: !!fallback, fields: Object.fromEntries(Object.keys(FIELD_REPORT).map(k => [k, managed.filter(r => r[k]).length])) };
}
/* One Microsoft Graph sync: reads Graph (devices, and Entra's people, Defender and Autopilot when turned on), applies
   it, notes what changed for Settings → Data sources, takes the daily automatic backup and saves. Returns the counts; a
   part Graph refused is named in them (peopleError and the like) instead of failing the sync. */
/* dryRun: everything is read and worked out on a copy, nothing is saved and no backup is taken (Preview sync). */
export async function syncGraph(db, cfg, now = new Date(), fetchImpl = fetch, { dryRun = false } = {}) {
  /* Installed apps are read first, from the devices as they are now: the inventory is loaded after every read is done, so
     nothing saved in between (a change on the page, a push) is written over. */
  let apps = null, appsError = '';
  if (cfg.apps === 'on') {
    try {
      const want = appsWanted(loadState(db), now);
      apps = { wanted: new Set(want.map(o => o.id)), found: want.length ? await fetchApps(await graphToken(cfg, now, fetchImpl), want.map(o => o.graph.intuneId), fetchImpl) : new Map() };
    } catch (e) { appsError = 'Installed apps were not read: ' + e.message; }
  }
  const { records, users, peopleError, machines, defenderError, autopilot, autopilotError, fallback, secureBootError, protectionError } = await fetchGraphAll(cfg, now, fetchImpl);
  const s = loadState(db);
  const idsBefore = new Set(s.objs.map(o => o.id));
  s.graphFields = graphFieldReport(records, fallback, now);
  const lens = historyLens(s);
  const counts = applyGraph(s, records, now);
  { const n = notebooksFromGraph(s, records, at0(now)) + typesByOs(s, stamp(now)); if (n) counts.retyped = n; }
  const added = intakeFromGraph(s, now);
  if (added.review) counts.review = added.review;
  if (added.direct) counts.added = added.direct;
  if (users) {
    counts.people = applyGraphPeople(s, users, cfg.people, now);
    /* Entra now names a Lansweeper record by its UPN: the records that are one person become one. */
    const merged = mergeSamePeople(s, stamp(now));
    if (merged) counts.merged = merged;
  }
  /* Devices without a location take their user's office, when Settings → Locations says so. */
  { const office = officeLocations(s, stamp(now)); if (office) counts.office = office; }
  if (peopleError) counts.peopleError = peopleError;
  if (machines) counts.defender = applyDefender(s, machines, now);
  if (defenderError) counts.defenderError = defenderError;
  if (autopilot) Object.assign(counts, applyAutopilot(s, autopilot, now));
  if (autopilotError) counts.autopilotError = autopilotError;
  if (cfg.secureBoot === 'on' && !secureBootError) counts.secureBoot = records.filter(r => r.secureBoot).length;
  if (secureBootError) counts.secureBootError = secureBootError;
  if (protectionError) counts.protectionError = protectionError; else counts.antivirus = records.filter(r => r.av).length;
  /* Installed apps, for the devices Lansweeper sends no software for (Settings → Entra & Intune). An inventory they would
     make too large to keep gets none of them, and the sync says so; the rest of the sync is saved all the same. */
  if (apps) {
    const before = new Map(s.objs.map(o => [o, { software: o.software, appsAt: o.appsAt, swBase: o.swBase, lines: ((s.history || {})[o.id] || []).length }]));
    counts.apps = applyApps(s, apps.found, now, apps.wanted); counts.appsRead = [...apps.found.values()].filter(x => !x.keep).length;
    if (JSON.stringify({ ...s, history: undefined }).length > MAX_BYTES * 0.9) {
      for (const [o, b] of before) {
        o.software = b.software; if (b.appsAt === undefined) delete o.appsAt; else o.appsAt = b.appsAt;
        if (b.swBase === undefined) delete o.swBase; else o.swBase = b.swBase;
        /* the lines the apps added (at the top of the history) go with them */
        const h = (s.history || {})[o.id]; if (h && h.length > b.lines) h.splice(0, h.length - b.lines);
      }
      delete counts.apps; delete counts.appsRead;
      counts.appsError = 'Installed apps were not read: the inventory would be too large with them. Leave apps off, or keep fewer devices without Lansweeper.';
    }
  }
  if (appsError) counts.appsError = appsError;
  { const used = stockToInUse(s, stamp(now)); if (used) counts.inUse = used; }
  { const settled = settleWaiting(s, stamp(now), now); if (settled) counts.settled = settled; }
  noteChanges(s, 'graph', lens, now);
  { const nw = newDevices(s, idsBefore); if (nw.length) counts.newDevices = nw; }
  if (dryRun) return counts;
  autoBackup(db, 'before a Microsoft Graph sync', { daily: true });
  saveState(db, s);
  for (const m of strayMoves.get(s) || []) { try { db.prepare('UPDATE device_images SET obj_id = ? WHERE obj_id = ?').run(m.to, m.from); } catch { /* no photos table */ } }
  return counts;
}
