/* Sync now for Lansweeper by its push script: the page asks the server for a push (POST api/feed/request), and the
   script on the Lansweeper server, checking in every few minutes, brings it. Nothing connects to that server. Here:
   whether the page can ask (the script has checked in), what to say while it waits, and the wait itself. */
import { st } from './01-core.js';

/** @typedef {{ requestedAt?: string, by?: string, pickedAt?: string, checkedAt?: string, every?: number, doneAt?: string }} FeedRequest */
/** @returns {FeedRequest} */
export const feedReq = () => st.feedRequest && typeof st.feedRequest === 'object' ? st.feedRequest : {};
export const reqPending = (r = feedReq()) => !!r.requestedAt && !(r.doneAt && r.doneAt >= r.requestedAt);
/* The script checks in (it was set up with -RegisterTask on a script that knows -CheckIn): Sync now can ask it. */
export const canRequest = (r = feedReq()) => !!r.checkedAt;
const everyOf = r => r.every || 2;
/* No check-in for three of its rounds, and at least ten minutes: its scheduled task does not run. */
export const checkInLate = (r = feedReq(), now = Date.now()) => !!r.checkedAt && now - Date.parse(r.checkedAt) > Math.max(10, 3 * everyOf(r)) * 60e3;
const hm = iso => { const d = new Date(iso); return isNaN(+d) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
/* A line for the Sync menu and Settings → Lansweeper: waiting, taken, late, or when it last checked in. '' when the
   script does not check in. */
export function requestLine(r = feedReq(), now = Date.now()){
  if (!canRequest(r)) return '';
  if (checkInLate(r, now)) return `The Lansweeper server has not checked in since ${hm(r.checkedAt)}: is its scheduled task running?`;
  if (reqPending(r)) return r.pickedAt && r.pickedAt >= r.requestedAt ? `Pushing since ${hm(r.pickedAt)}…`
    : `Requested at ${hm(r.requestedAt)}: the Lansweeper server picks it up within ${everyOf(r)} minutes`;
  return `On request: the Lansweeper server checks in every ${everyOf(r)} minutes, last at ${hm(r.checkedAt)}`;
}
/* Asks for a push and waits for it: done when a push comes in after the request (doneAt), or when it takes longer than
   the script's round plus a quarter of an hour. onWait(request) is called with each look at it. Resolves to the request
   as it ended, with timedOut when it did not come. */
/** @param {(r: FeedRequest) => void} [onWait] */
export async function requestAndWait(onWait = _r => {}){
  const r0 = await fetch('api/feed/request', { method: 'POST', credentials: 'same-origin' });
  const j0 = await r0.json().catch(() => ({}));
  if (!r0.ok) throw new Error(j0.error || 'The push could not be requested.');
  let r = j0.request || {};
  st.feedRequest = r; onWait(r);
  const until = Date.now() + (everyOf(r) + 15) * 60e3;
  while (reqPending(r) && Date.now() < until) {
    await new Promise(ok => setTimeout(ok, 5000));
    const x = await fetch('api/feed/request', { credentials: 'same-origin' }).then(a => a.ok ? a.json() : null).catch(() => null);
    if (x && x.request) { r = x.request; st.feedRequest = r; onWait(r); }
  }
  return reqPending(r) ? { ...r, timedOut: true } : r;
}
