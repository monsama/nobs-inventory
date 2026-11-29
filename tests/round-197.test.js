/* Sweep 0.9.197: a link whose port is changed is held to the port rule as a new one ("99", "abc", or "05" where 5 is
   taken are refused). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadState, saveState } from '../server/state.js';
import { startServer, signIn } from './helpers.js';

const dev = (id, type, more) => ({ id, code: 'INV-' + id, type, name: 'N-' + id, status: 'active', loc: 'A / 1', ...more });
test('changing the port of a link follows the port rule', async () => {
  const srv = await startServer();
  try {
    const s = loadState(srv.db);
    saveState(srv.db, { ...s, objs: [dev('sw', 'switch', { ports: 24 }), dev('pc', 'pc'), dev('pc2', 'pc')],
      rels: [{ id: 'r1', from: 'pc', to: 'sw', kind: 'connected', port: 5 }, { id: 'r2', from: 'pc2', to: 'sw', kind: 'connected', port: 7 }] });
    const a = await signIn(srv, 'admin', 'adminpass123');
    const put = (id, from, port) => { const revs = loadState(srv.db).revs; return srv.call('POST', '/api/changes', { cookie: a.cookie, body: { puts: [{ kind: 'rel', id, value: { id, from, to: 'sw', kind: 'connected', port }, base: revs['rel|' + id] ?? 0 }], dels: [] } }); };
    for (const port of ['99', 'abc', 30, 2.5]) assert.equal((await put('r1', 'pc', port)).status, 400, String(port));
    assert.equal((await put('r2', 'pc2', '05')).status, 400, 'port 5 is taken, also written 05');
    assert.equal((await put('r1', 'pc', 9)).status, 200, 'a free port');
    assert.equal(loadState(srv.db).rels.find(r => r.id === 'r1').port, 9);
  } finally { await srv.close(); }
});
