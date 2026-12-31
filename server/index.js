import { runRecorded } from './sync-runs.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { openDb, audit } from './db.js';
import { createApp } from './app.js';
import { HISTORY_KEEP, loadState, saveState, settingOf, trimHistory } from './state.js';
import { setPassword, hasPassword, passwordProblem } from './auth.js';
import { feedChanged, mergeFeed } from './feed.js';
import { syncLansweeper, lansweeperConfigOf } from './lansweeper.js';
import { graphConfigOf, syncGraph } from './graph.js';
import { isDue, scheduleOf } from '../public/js/schedule.js';
import { autoBackup, takeBackup } from './backup.js';
import { migrateState } from './migrate.js';
import { settleWaiting } from './settle.js';
import { stamp } from '../public/js/dates.js';
import { exportSet, exportSettings, lastExport, runExport } from './backup-export.js';
import { digestSettings, smtpConfig } from './digest.js';
import { viewsDue } from './view-mail.js';
import { purgeOrphanImages } from './device-images.js';
import { collectParts, convertOldBackups } from './backup-store.js';
import { purgePasswords, sheetKeyOf } from './sheets.js';
import { readSecret } from './secrets.js';
import { syncLdapUsers } from './ldap-sync.js';
import { ldapConfigOf } from './ldap-config.js';
import { startWatchdog } from './watchdog.js';
/* Starting the server: the first admin account, the scheduler (syncs, backups, digest, mail of saved views, restore
   test) and the HTTP server itself. */

/* First start: one admin account, so someone can sign in and add the rest. Its password comes from
   NI_ADMIN_PASSWORD; without that a random one is printed once. An inventory that has an admin under another login
   (the first one deleted or renamed) gets no new account and no password: nothing is made that is not saved. */
export function bootstrap(db, env, log = console.log) {
  /* History kept longer than it is now (HISTORY_KEEP) is cut once, before anything reads it. */
  { const cut = trimHistory(db); if (cut) log(`History: ${cut} device(s) had more than ${HISTORY_KEEP} lines; the oldest were removed.`); }
  const s = loadState(db);
  /* An upgrade that changes the saved data keeps what was there first, as a backup. */
  /* Pending devices with nothing unclear go into the inventory (server/settle.js): the ones that waited from
     before new devices went straight in, and any whose question went away since the last sync. */
  const migrated = migrateState(s), settled = settleWaiting(s, stamp(new Date()));
  if (settled) log(`Pending devices: ${settled} waiting device(s) with nothing unclear were added to the inventory.`);
  if (migrated) { try { takeBackup(db, 'before upgrading the data'); } catch (e) { log(`Warning: no backup before the upgrade (${e.message}).`); } }
  else if (settled) autoBackup(db, 'before adding waiting devices with nothing unclear', { daily: true });
  if (migrated || settled) saveState(db, s);
  /* Photos of devices removed some other way (a sync, an older version) go at the start. */
  purgeOrphanImages(db);
  /* Backups from before 0.9.75 are stored as parts once (server/backup-store.js). */
  try { if (convertOldBackups(db)) collectParts(db); } catch (e) { log(`Warning: the older backups could not be converted (${e.message}).`); }
  /* Only the built-in admin account gets the first password: an account of a sync that is called admin (the built-in one
     renamed) never does, or it could sign in with the deployment's first password. */
  let admin = s.users.find(u => u.login === 'admin');
  if (admin && (admin.id !== 'u-admin' || (admin.source && admin.source !== 'manual'))) return;
  if (!admin) {
    admin = { id: 'u-admin', login: 'admin', name: 'Administrator', dept: '', groups: [], source: 'manual', active: true, role: 'admin' };
    if (s.users.some(u => u.role === 'admin')) return;
    s.users.push(admin); saveState(db, s);
  }
  if (!hasPassword(db, admin.id)) {
    const pw = env.NI_ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
    const weak = env.NI_ADMIN_PASSWORD ? passwordProblem(pw, admin.login) : null;
    if (weak) log(`Warning: NI_ADMIN_PASSWORD does not meet the password rules (${weak}). Change it under Settings → Users.`);
    setPassword(db, admin.id, pw);
    audit(db, null, 'admin account created');
    if (!env.NI_ADMIN_PASSWORD) log(`First start: admin password is ${pw} (change it under Settings → Users).`);
  }
}

/* Nightly Lansweeper import from a report file, when one is configured and the feed is on. */
export function runFeedFile(db, file, now = new Date()) {
  const s = loadState(db);
  if (s.feedOn === false || s.feedSync === false) return { skipped: true };
  const counts = mergeFeed(s, fs.readFileSync(file, 'utf8'), now);
  if (feedChanged(counts)) { autoBackup(db, 'before the nightly feed file sync', { daily: true }); saveState(db, s); }
  audit(db, null, 'feed sync: ' + JSON.stringify(counts));
  return counts;
}

/* The syncs the server runs by itself, each on its schedule from Settings (scheduleOf): the Lansweeper API when a token
   is set, otherwise the report file; the directory users; Microsoft Graph. Due in the same minute, they run in that order,
   so the devices Lansweeper adds are there for Graph to match. Kept passwords on entry sheets are cleared daily at 06:00. */
export function startScheduler(db, env, { lansweeperConfig = null, ldapConfig = null, sheetKey = null, graphConfig = null, digest = null, restoreTest = null, smtpOn = null, viewMail = null } = {}, log = console.log) {
  if (!restoreTest && !viewMail && !lansweeperConfig && !env.NI_FEED_CSV && !ldapConfig && !sheetKey && !graphConfig && !exportSet(env) && !smtpConfig(env)) return null;
  const done = {};
  const once = (key, t) => { const k = `${t.toDateString()} ${t.getHours()}:${t.getMinutes()}`; if (done[key] === k) return false; done[key] = k; return true; };
  /* One run at a time: a tick while a sync is still going is skipped, and the next one also looks at the minutes it
     missed (up to three hours back), so a job that fell due meanwhile still runs, after the one before it. */
  let running = false, last = null;
  const minutesTo = now => {
    const end = Math.floor(now.getTime() / 60000);
    const start = last === null ? end : Math.max(Math.floor(last / 60000) + 1, end - 180);
    const out = []; for (let m = start; m <= end; m++) out.push(new Date(m * 60000));
    return out;
  };
  return setInterval(async () => {
    if (running) return;
    running = true;
    const now = new Date(), mins = minutesTo(now);
    last = now.getTime();
    /* Anything that throws here (a secret file that can no longer be read, say) is logged; it must not stop the server. */
    try {
      /* The copy of the backups outside the server, when the server names a folder and it is on: nightly at 02:30. */
      if (exportSet(env) && exportSettings(db).on && mins.some(t => t.getHours() === 2 && t.getMinutes() === 30 && once('export', t))) {
        try { const r = await runExport(db, sheetKey, env, now); log('backup copied outside the server:', r.file); audit(db, null, `backup copied outside the server: ${r.file}`); }
        catch (e) { log('copy of the backups outside the server failed:', e.message); audit(db, null, 'copy of the backups outside the server failed: ' + ((lastExport(db) || {}).error || e.message)); }
      }
      /* The restore test: the newest backup restored into memory, each Sunday at 03:30 (server/restore-test.js). */
      if (restoreTest && mins.some(t => t.getDay() === 0 && t.getHours() === 3 && t.getMinutes() === 30 && once('restoreTest', t))) {
        try { const r = await restoreTest(now); log('restore test: the backup came back whole,', r.objects, 'devices'); }
        catch (e) { log('restore test failed:', e.message); audit(db, null, 'restore test failed: ' + e.message); }
      }
      /* The weekly e-mail to the admins, on its day and hour (Settings → System → E-mail). */
      const dg = digestSettings(db);
      if (digest && dg.on && (smtpOn ? smtpOn() : smtpConfig(env)) && mins.some(t => t.getDay() === dg.day && t.getHours() === dg.hour && t.getMinutes() === 0 && once('digest', t))) {
        try { await digest(now); log('weekly e-mail sent'); } catch (e) { log('weekly e-mail failed:', e.message); audit(db, null, 'weekly e-mail failed: ' + e.message); }
      }
      /* Saved views sent by mail, each on its own schedule (server/view-mail.js); a failure is in the log. */
      if (viewMail && (smtpOn ? smtpOn() : smtpConfig(env))) for (const v of viewsDue(db, mins, once)) {
        try { await viewMail(v.id, now); log('saved view sent by mail:', v.name); } catch (e) { log('saved view by mail failed:', v.name, e.message); }
      }
      if (sheetKey && mins.some(t => t.getHours() === 6 && t.getMinutes() === 0 && once('sheets', t))) { const n = purgePasswords(db, sheetKey, now); if (n) log('entry sheets: password removed from', n); }
      /* Only the few settings the schedule needs: reading the whole inventory twice a minute held the server up. */
      const cur = Object.fromEntries(['syncSchedule', 'useLansweeper', 'lsSource', 'useAd', 'useGraph'].map(k => [k, settingOf(db, k)])), plan = scheduleOf(cur);
      const due = job => mins.some(t => isDue(plan[job], t) && once(job, t));
      const lsOn = cur.useLansweeper !== false;
      if (due('lansweeper')) {
        const ls = lansweeperConfig && lsOn && cur.lsSource === 'api' ? lansweeperConfig() : null;
        if (ls) {
          try { log('lansweeper sync', await runRecorded(db, 'lansweeper', () => syncLansweeper(db, ls, now), 'api')); } catch (e) { log('lansweeper sync failed:', e.message); audit(db, null, 'Lansweeper sync failed: ' + e.message); }
        } else if (env.NI_FEED_CSV && lsOn && cur.lsSource !== 'api') {
          try { log('feed sync', runFeedFile(db, env.NI_FEED_CSV, now)); } catch (e) { log('feed sync failed:', e.message); audit(db, null, 'feed file sync failed: ' + e.message); }
        }
      }
      /* AD and Entra switched off in Settings are skipped; their sign-in is not the scheduler's business. */
      if (due('ldap') && cur.useAd !== false) {
        const lc = ldapConfig ? ldapConfig() : null;
        if (lc) {
          try { log('ldap sync', await runRecorded(db, 'ldap', () => syncLdapUsers(db, lc))); } catch (e) { log('ldap sync failed:', e.message); audit(db, null, 'LDAP sync failed: ' + e.message); }
        }
      }
      if (due('graph') && cur.useGraph !== false) {
        const gc = graphConfig ? graphConfig() : null;
        if (gc) {
          try { const c = await runRecorded(db, 'graph', () => syncGraph(db, gc, now)); log('graph sync', c); audit(db, null, 'Microsoft Graph sync: ' + JSON.stringify(c)); } catch (e) { log('graph sync failed:', e.message); audit(db, null, 'Microsoft Graph sync failed: ' + e.message); }
        }
      }
    } catch (e) { log('scheduled sync failed:', e.message); try { audit(db, null, 'Scheduled sync failed: ' + e.message); } catch { /* the log is best effort */ } }
    finally { running = false; }
  }, 30_000);
}

export { configFromEnv } from './ldap-config.js';


/* Starts the server from the environment: opens the database in NI_DATA, prepares it (bootstrap: the first admin, older
   data upgraded), builds the app, listens on NI_PORT (8080) and starts the scheduler. Closing the server stops the
   scheduler and closes the database. Returns { server, db }. */
export function start(env = process.env) {
  const dataDir = env.NI_DATA || path.resolve('data');
  fs.mkdirSync(dataDir, { recursive: true });
  const db = openDb(path.join(dataDir, 'inventory.db'));
  const resolved = { ...env, NI_ADMIN_PASSWORD: readSecret(env, 'NI_ADMIN_PASSWORD'), NI_LDAP_SERVICE_PASSWORD: readSecret(env, 'NI_LDAP_SERVICE_PASSWORD'), NI_LS_TOKEN: readSecret(env, 'NI_LS_TOKEN'), NI_FEED_TOKEN: readSecret(env, 'NI_FEED_TOKEN') };
  bootstrap(db, resolved);
  const ldapConfig = () => ldapConfigOf(db, resolved);
  const lansweeperConfig = () => lansweeperConfigOf(db, resolved);
  /* Secure cookies by default in production (the Docker image); off only when NI_SECURE_COOKIE=0 for plain-HTTP testing. */
  const secure = env.NI_SECURE_COOKIE ? env.NI_SECURE_COOKIE === '1' : env.NODE_ENV === 'production';
  const graphConfig = () => graphConfigOf(resolved);
  const sheetKey = sheetKeyOf(env, dataDir);
  /* The proxy whose forwarded client address is believed: the shared Caddy (its container name), unless NI_TRUSTED_PROXY
     names another (or is empty, behind no proxy). */
  const trustedProxy = env.NI_TRUSTED_PROXY !== undefined ? env.NI_TRUSTED_PROXY : env.NODE_ENV === 'production' ? 'nobs-proxy' : '';
  const app = createApp({ db, ldapConfig, lansweeperConfig, graphConfig, feedToken: resolved.NI_FEED_TOKEN, secureCookie: secure, sheetKey, trustedProxy, loginFailMs: 1000, healthExit: code => process.exit(code) });
  const port = Number(env.NI_PORT || 8080);
  const server = app.listen(port, () => console.log(`NOBS Inventory on http://localhost:${port}`));
  const timer = startScheduler(db, env, { lansweeperConfig, ldapConfig: () => app.locals.ldapConfig(), sheetKey, graphConfig: () => app.locals.graphConfig(), digest: now => app.locals.sendDigest(now), smtpOn: () => app.locals.smtpOn(), restoreTest: now => app.locals.restoreTest(now), viewMail: (id, now) => app.locals.sendViewMail(id, now) });
  const stopWatchdog = startWatchdog(env);
  server.on('close', () => { if (timer) clearInterval(timer); stopWatchdog(); db.close(); });
  return { server, db };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) start();
