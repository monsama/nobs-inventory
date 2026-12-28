import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, signIn } from './helpers.js';
import { checkIn, feedRequestOf, pushArrived, requestPush, PICK_RETRY_MS } from '../server/feed-request.js';

/* Sync now for Lansweeper by push: the page asks, the script checks in and pushes, the push ends the request. */
const adminUser = { id: 'u-admin', login: 'admin', name: 'Administrator', role: 'admin', active: true };
const state = extra => ({ objs: [], rels: [], users: [adminUser], types: {}, history: {}, lsSource: 'push', ...extra });
const script = (srv, path, token, body = {}) => fetch(srv.base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) });

test('a request is given to one check-in, again after a quarter of an hour without a push, and ends with a push', async () => {
  const srv = await startServer();
  try {
    const db = srv.db, t0 = new Date('2026-12-28T10:00:00Z'), at = m => new Date(+t0 + m * 60e3);
    assert.deepEqual(checkIn(db, 2, t0), { push: false }, 'nothing asked for');
    assert.equal(feedRequestOf(db).every, 2);
    const r = requestPush(db, 'Administrator', at(1));
    assert.equal(r.by, 'Administrator');
    assert.equal(requestPush(db, 'Someone', at(1.5)).requestedAt, r.requestedAt, 'a second click brings no second request');
    assert.deepEqual(checkIn(db, 2, at(2)), { push: true });
    assert.deepEqual(checkIn(db, 2, at(4)), { push: false }, 'taken once');
    assert.deepEqual(checkIn(db, 2, at(2 + PICK_RETRY_MS / 60e3 + 1)), { push: true }, 'given again when its push never came');
    pushArrived(db, at(20));
    assert.deepEqual(checkIn(db, 2, at(22)), { push: false }, 'done');
    assert.ok(feedRequestOf(db).doneAt);
    assert.deepEqual(checkIn(db, 99, at(24)), { push: false });
    assert.equal(feedRequestOf(db).every, 2, 'a round outside 1 to 60 minutes is not kept');
    // later check-ins reach open pages at most every 5 minutes: the revision moves then, not each time
    const rev = () => (db.prepare("SELECT rev FROM revs WHERE kind = 'setting' AND id = 'feedRequest'").get() || {}).rev;
    checkIn(db, 2, at(40)); const r0 = rev();
    checkIn(db, 2, at(42)); checkIn(db, 2, at(44));
    assert.equal(rev(), r0, 'quiet within 5 minutes');
    checkIn(db, 2, at(46));
    assert.equal(rev(), r0 + 1, 'shown after 5 minutes');
    assert.equal(feedRequestOf(db).checkedAt, at(46).toISOString());
  } finally { await srv.close(); }
});

test('the routes: an admin asks, the script checks in with its token, a push ends the request', async () => {
  const srv = await startServer({ feedToken: 'req-token-123' });
  try {
    const admin = await signIn(srv, 'admin', 'adminpass123');
    await srv.call('PUT', '/api/state', { body: state(), cookie: admin.cookie });
    // the check-in needs the token
    assert.equal((await script(srv, '/api/feed/check-in', 'wrong', { every: 2 })).status, 401);
    let res = await script(srv, '/api/feed/check-in', 'req-token-123', { every: 2 });
    assert.deepEqual(await res.json(), { push: false });
    // the page sees that the script checks in
    assert.ok((await srv.call('GET', '/api/state', { cookie: admin.cookie })).json.feedRequest.checkedAt);
    // an admin asks
    const asked = await srv.call('POST', '/api/feed/request', { cookie: admin.cookie });
    assert.equal(asked.status, 200);
    assert.equal(asked.json.request.by, 'Administrator');
    res = await script(srv, '/api/feed/check-in', 'req-token-123', { every: 2 });
    assert.deepEqual(await res.json(), { push: true });
    // the push brings it; an empty one (the script's token check) does not
    await script(srv, '/api/feed/push', 'req-token-123', { records: [] });
    assert.equal((await srv.call('GET', '/api/feed/request', { cookie: admin.cookie })).json.request.doneAt, undefined);
    // a part with more to come does not end it; the last part does
    await script(srv, '/api/feed/push', 'req-token-123', { records: [{ name: 'PC-REQ0', serial: 'RQ0', assetType: 'Windows' }], more: true });
    assert.equal((await srv.call('GET', '/api/feed/request', { cookie: admin.cookie })).json.request.doneAt, undefined);
    await script(srv, '/api/feed/push', 'req-token-123', { records: [{ name: 'PC-REQ', serial: 'RQ1', assetType: 'Windows' }] });
    assert.ok((await srv.call('GET', '/api/feed/request', { cookie: admin.cookie })).json.request.doneAt);
    // only admins ask; not while the API is the source
    assert.equal((await fetch(srv.base + '/api/feed/request', { method: 'POST' })).status, 401);
    { const { loadState, saveState } = await import('../server/state.js'); const s = loadState(srv.db); s.lsSource = 'api'; saveState(srv.db, s); }
    assert.equal((await srv.call('POST', '/api/feed/request', { cookie: admin.cookie })).status, 403);
    assert.equal((await script(srv, '/api/feed/check-in', 'req-token-123', { every: 2 })).status, 403);
  } finally { await srv.close(); }
});

test('what the page says: waiting, pushing, done, and a server that stopped checking in', async () => {
  const { requestLine, checkInLate, canRequest } = await import('../public/js/feed-request.js');
  const t = Date.parse('2026-12-28T10:00:00Z'), iso = m => new Date(t + m * 60e3).toISOString();
  assert.equal(requestLine({}), '', 'the script does not check in: nothing to say');
  assert.equal(canRequest({}), false);
  assert.match(requestLine({ checkedAt: iso(0), every: 2 }, t + 60e3), /^On request: the Lansweeper server checks in every 2 minutes, last at/);
  assert.match(requestLine({ checkedAt: iso(0), every: 2, requestedAt: iso(1) }, t + 90e3), /^Requested at .*within 2 minutes$/);
  assert.match(requestLine({ checkedAt: iso(2), every: 2, requestedAt: iso(1), pickedAt: iso(2) }, t + 150e3), /^Pushing since/);
  assert.match(requestLine({ checkedAt: iso(2), requestedAt: iso(1), pickedAt: iso(2), doneAt: iso(3) }, t + 200e3), /^On request/);
  assert.equal(checkInLate({ checkedAt: iso(0), every: 2 }, t + 9 * 60e3), false, 'ten minutes at least');
  assert.equal(checkInLate({ checkedAt: iso(0), every: 2 }, t + 11 * 60e3), true);
  assert.equal(checkInLate({ checkedAt: iso(0), every: 5 }, t + 14 * 60e3), false, 'three of its rounds');
  assert.match(requestLine({ checkedAt: iso(0), every: 2 }, t + 11 * 60e3), /has not checked in since .*scheduled task running\?$/);
});
