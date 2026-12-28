/* The Sync button at the right of the tab bar, beside Pending devices: runs a sync by hand (all at once, or one of them) and
   says when each last ran and how it went. Admins only; a source not set up or switched off is not offered. Lansweeper by
   its API runs here; by its push script, Sync asks for a push, which the script on the Lansweeper server brings at its
   next check-in (feed-request.js). A script that does not check in shows only its last push. */
import { evEl, $, esc, st, toast } from './01-core.js';
import { isAdmin } from './04-settings.js';
import { SERVER, reloadFromServer, render, flushSave } from './07-render.js';
import { canRequest, requestAndWait, requestLine } from './feed-request.js';

export const SOURCES = {
  lansweeper: { label: 'Lansweeper', url: 'api/feed/sync', settings: 'feed' },
  ldap: { label: 'Active Directory', url: 'api/ldap/sync', settings: 'directory' },
  graph: { label: 'Entra & Intune', url: 'api/graph/sync', settings: 'entra' },
};
let running = '';   /* the source being synced now, or 'all' */
let waitingLs = false;   /* a Lansweeper push asked for and not here yet */

/* Which sources are set up here, and whether each can be run from the page. */
export function sources(){
  const out = [];
  if (st.useLansweeper !== false) out.push(['lansweeper', st.lsSource === 'api' ? !!SERVER.lansweeper : canRequest()]);
  if (st.useAd !== false && (SERVER.ldap || (st.ldap && st.ldap.url))) out.push(['ldap', true]);
  if (st.useGraph !== false && SERVER.graph) out.push(['graph', true]);
  return out;
}
export const runOf = src => (st.syncRuns || {})[src] || null;
/* "today 06:00", "yesterday 14:12", "12.10.2026 06:00" */
export function when(iso){
  const d = new Date(iso); if (isNaN(+d)) return '';
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()), t = new Date(), today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
  const diff = Math.round((+today - +day) / 864e5);
  return diff === 0 ? `today ${hm}` : diff === 1 ? `yesterday ${hm}` : `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()} ${hm}`;
}
/* What a run brought, in a few words: "4 updated · 3 new in Pending devices". */
export function summary(src, c){
  if (!c) return '';
  const parts = [];
  const updated = src === 'ldap' ? (c.updated || 0) + (c.created || 0) : src === 'graph' ? c.filled || 0 : (c.updated || 0);
  if (src === 'lansweeper' && c.created) parts.push(`${c.created - (c.review || 0)} added`);
  if (updated) parts.push(`${updated} updated`);
  if (c.added) parts.push(`${c.added} added`);
  if (c.review) parts.push(`${c.review} new in Pending devices`);
  if (c.newFull || c.reviewFull) parts.push(`${(c.newFull || 0) + (c.reviewFull || 0)} new left out: no more than 5000 in one push`);
  if (c.settled) parts.push(`${c.settled} from Pending devices added (nothing unclear)`);
  return parts.filter(p => !/^0 /.test(p)).join(' · ') || 'nothing new';
}
export function syncButtonHtml(){
  const list = sources();
  if (!isAdmin() || !list.length) return '';
  const failed = list.some(([src]) => runOf(src) && !runOf(src).ok);
  return `<button type="button" id="syncBtn" class="tab sync-btn${running ? ' spinning' : ''}${failed ? ' failed' : ''}" aria-haspopup="dialog" title="${failed ? 'A sync failed: open for details' : 'Sync now, and when each sync last ran'}"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 0 1-14.3 4.9M4 12a8 8 0 0 1 14.3-4.9"/><path d="M18.5 3v4.2h-4.2M5.5 21v-4.2h4.2"/></svg><span class="tlbl">Sync</span></button>`;
}
/* The Sync menu's rows: Sync all (when more than one source can run), each source with its last run, failure and a
   Sync button (Lansweeper by push has none), and Reload for this page. */
function menuHtml(){
  const list = sources();
  const line = ([src, canRun]) => {
    const r = runOf(src), s = SOURCES[src];
    const status = !r ? '<span class="muted">not run yet</span>'
      : r.ok ? `<span class="muted">${esc(when(r.at))}${r.how === 'push' ? ' · push' : ''} · ${esc(summary(src, r.counts))}</span>`
      : `<span class="sync-err">${esc(when(r.at))} · failed: ${esc(r.error || '')}</span> <button type="button" class="link" data-syncset="${s.settings}">Settings</button>`;
    const byPush = src === 'lansweeper' && st.lsSource !== 'api', busy = running === src || (running === 'all' && waitingLs);
    const btn = canRun ? `<button type="button" data-sync="${src}" ${running ? 'disabled' : ''}>${busy ? (byPush ? 'Waiting…' : 'Syncing…') : 'Sync'}</button>`
      : '<span class="muted" title="Lansweeper sends its data with the push script on its own server. To sync it from here, run the script of this version once with -RegisterTask: it then checks in every 2 minutes.">by push</span>';
    const req = byPush ? requestLine() : '';
    return `<div class="sync-row"><div class="sync-what"><b>${s.label}</b>${status}${req ? `<span class="muted sync-req">${esc(req)}</span>` : ''}</div>${btn}</div>`;
  };
  const runnable = list.filter(([, c]) => c).length;
  return `${runnable > 1 ? `<button type="button" class="primary sync-all" data-sync="all" ${running ? 'disabled' : ''}>${running === 'all' ? 'Syncing…' : 'Sync all'}</button>` : ''}${list.map(line).join('')}<div class="sync-row sync-reload"><div class="sync-what"><b>This page</b><span class="muted">what others changed since it loaded</span></div><button type="button" id="reloadBtn">Reload</button></div>`;
}
function closeMenu(){ const m = $('#syncMenu'); if (m) m.remove(); }
/* The menu is a popover under the button (the tab bar scrolls sideways, so a menu inside it would be cut off). A click
   beside it or Escape closes it, and it is then gone; the button it came from gets the focus back. */
function openMenu(){
  closeMenu();
  const b = $('#syncBtn'); if (!b) return;
  const m = /** @type {import('./01-core.js').El} */ (document.createElement('div'));
  m.id = 'syncMenu'; m.className = 'sync-menu'; m.popover = 'auto'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', 'Sync');
  m.innerHTML = menuHtml();
  document.body.append(m);
  m.addEventListener('toggle', e => { if (e.newState === 'closed') m.remove(); });
  m.showPopover({ source: b });
  const r = b.getBoundingClientRect();
  m.style.top = `${r.bottom + 4}px`;
  m.style.left = `${Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth))}px`;
  m.querySelectorAll('[data-sync]').forEach(x => x.onclick = () => run(x.dataset.sync));
  m.querySelectorAll('[data-syncset]').forEach(x => x.onclick = async () => { closeMenu(); st.setTab = x.dataset.syncset; (await import('./04-settings.js')).openSettings(); });
  /* From the keyboard the menu is used at once: the focus moves into it. */
  const first = m.querySelector('button:not([disabled])'); if (first) first.focus();
}
async function syncOne(src){
  /* Lansweeper by push: asked for, then waited for (the menu, if open, says how far it is). */
  if (src === 'lansweeper' && st.lsSource !== 'api') {
    waitingLs = true;
    try {
      /* Only its line changes while it waits: the menu, and where the focus is in it, stay. */
      const r = await requestAndWait(() => { const el = $('#syncMenu .sync-req'); if (el) el.textContent = requestLine(); });
      if (r.timedOut) return { ok: false, text: `${SOURCES[src].label}: the Lansweeper server did not push. Is its scheduled task running?` };
      await reloadFromServer().catch(() => {});
      return { ok: true, text: `${SOURCES[src].label}: ${summary(src, (runOf(src) || {}).counts)}` };
    } finally { waitingLs = false; }
  }
  const r = await fetch(SOURCES[src].url, { method: 'POST', credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  return r.ok ? { ok: true, text: `${SOURCES[src].label}: ${summary(src, j.counts)}` } : { ok: false, text: `${SOURCES[src].label}: ${j.error || 'failed'}` };
}
/* Runs one sync, or all ('all') in the server's order, after saving what is pending. The button spins meanwhile; then
   the inventory is loaded again, the menu redrawn if it was open, and a toast says what each sync found. */
async function run(which){
  if (running) return;
  running = which;
  const open = !!$('#syncMenu');
  render({ save: false }); if (open) openMenu();
  /* All of them in the order the server runs them by itself: Lansweeper first, so Graph finds the devices it adds. */
  const order = which === 'all' ? sources().filter(([, c]) => c).map(([s]) => s) : [which];
  const results = [];
  /* A dropped connection or a server restart ends the run with a message: the button never stays busy. */
  try {
    await flushSave();
    const one = src => syncOne(src).catch(e => ({ ok: false, text: `${SOURCES[src].label}: ${e.message || 'no answer from the server'}` }));
    /* Lansweeper by push comes when its server checks in: asked for first, and the others run meanwhile. */
    const ls = order[0] === 'lansweeper' && st.lsSource !== 'api' && order.length > 1 ? one('lansweeper') : null;
    for (const src of ls ? order.slice(1) : order) results.push(await one(src));
    if (ls) results.unshift(await ls);
  } finally { running = ''; }
  /* The menu shown again only when it is still open: a wait of minutes never pops it back up. */
  const still = !!$('#syncMenu');
  await reloadFromServer().catch(() => {});
  render({ save: false });
  if (still) openMenu();
  const bad = results.filter(x => !x.ok);
  toast(results.map(x => x.text).join(' · '), bad.length ? 'err' : '');
}
/* Bound once: the button is drawn again with the tab bar. */
document.addEventListener('click', e => {
  const b = evEl(e).closest('#syncBtn');
  if (!b) return;
  if ($('#syncMenu')) closeMenu(); else openMenu();
});
