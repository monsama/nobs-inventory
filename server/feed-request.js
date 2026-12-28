/* A push asked for from the page (Sync now, for Lansweeper by its push script). Nothing connects to the Lansweeper
   server: its script checks in every few minutes (Lansweeper-Push.ps1 -CheckIn, a scheduled task) and pushes when a
   push is asked for. Kept as the setting feedRequest, written on its own (as syncRuns), with times only:
   requestedAt / by (who asked), pickedAt (when a check-in took it), checkedAt / every (the script's last check-in and how
   often it checks), doneAt (when the push it brought came in). */
const KEY = 'feedRequest';
/* A request a check-in took is given again after this long without a push (the push failed, or the machine restarted). */
export const PICK_RETRY_MS = 15 * 60e3;
const bumpRev = db => db.prepare(`INSERT INTO revs (kind, id, rev) VALUES ('setting', '${KEY}', 1) ON CONFLICT(kind, id) DO UPDATE SET rev = rev + 1`).run();
export function feedRequestOf(db){
  const r = db.prepare(`SELECT data FROM docs WHERE kind = 'setting' AND id = '${KEY}'`).get();
  try { const v = r ? JSON.parse(r.data) : {}; return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
function put(db, v, bump){
  db.prepare(`INSERT INTO docs (kind, id, data) VALUES ('setting', '${KEY}', ?) ON CONFLICT(kind, id) DO UPDATE SET data = excluded.data`).run(JSON.stringify(v));
  if (bump) bumpRev(db);
}
/* Whether a push is asked for and not brought yet. */
export const pending = r => !!r.requestedAt && !(r.doneAt && r.doneAt >= r.requestedAt);
/* Asks for a push. A request already waiting stays as it is (several clicks bring one push). */
export function requestPush(db, by, now = new Date()){
  const r = feedRequestOf(db);
  if (pending(r)) return r;
  const v = { ...r, requestedAt: now.toISOString(), by: String(by || '').slice(0, 80) };
  delete v.pickedAt;
  put(db, v, true);
  return v;
}
/* The script checks in: noted (quietly: no page reloads for it), and told whether to push. A request is given once; a
   request taken but not brought is given again after PICK_RETRY_MS. every: the script's minutes between check-ins. */
const SHOW_MS = 5 * 60e3;
export function checkIn(db, every, now = new Date()){
  const r = feedRequestOf(db), at = now.toISOString();
  const mins = Number.isInteger(every) && every >= 1 && every <= 60 ? every : undefined;
  const give = pending(r) && (!r.pickedAt || r.pickedAt < r.requestedAt || +now - Date.parse(r.pickedAt) > PICK_RETRY_MS);
  /* The first check-in shows on the page at once (the Sync button can ask from then on); later ones reach open pages at
     most every 5 minutes (shownAt), so a page never calls a server late that still checks in (late: 10 minutes or more). */
  const show = !r.checkedAt || !r.shownAt || +now - Date.parse(r.shownAt) >= SHOW_MS || give;
  put(db, { ...r, checkedAt: at, ...(mins ? { every: mins } : {}), ...(give ? { pickedAt: at } : {}), ...(show ? { shownAt: at } : {}) }, show);
  return { push: give };
}
/* A push came in (asked for or the daily one): a request waiting is done. */
export function pushArrived(db, now = new Date()){
  const r = feedRequestOf(db);
  if (!pending(r)) return;
  put(db, { ...r, doneAt: now.toISOString() }, true);
}
