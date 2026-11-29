/* Sweep 0.9.196: the server refuses a port the page would refuse (not a whole number, past the ports, on a switch whose
   ports are not set up, a patch panel port past its count) and a port used twice; a viewer limited to sites hears of
   no device or link of another site; a device's switch port as Lansweeper sees it is cut when that switch is not seen. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadState, saveState } from '../server/state.js';
import { scopeState } from '../server/scope.js';
import { startServer, signIn } from './helpers.js';

const dev = (id, type, more) => ({ id, code: 'INV-' + id, type, name: 'N-' + id, status: 'active', loc: 'A / 1', ...more });
test('a port the page would refuse is refused by the server too', async () => {
  const srv = await startServer();
  try {
    const s = loadState(srv.db);
    saveState(srv.db, { ...s, objs: [dev('sw', 'switch', { ports: 24 }), dev('bare', 'switch'), dev('pp', 'patch', { ports: 12 }), dev('pc', 'pc'), dev('pc2', 'pc')], rels: [] });
    const a = await signIn(srv, 'admin', 'adminpass123');
    const put = (id, to, port) => srv.call('POST', '/api/changes', { cookie: a.cookie, body: { puts: [{ kind: 'rel', id, value: { id, from: 'pc', to, kind: 'connected', port }, base: 0 }], dels: [] } });
    for (const [to, port] of [['sw', 2.5], ['sw', '99'], ['sw', '-3'], ['sw', 25], ['bare', 3], ['pp', 'P13'], ['pp', 'X1']]) assert.equal((await put('x', to, port)).status, 400, `${to} ${port}`);
    assert.equal((await put('ok', 'sw', 5)).status, 200);
    const twice = await srv.call('POST', '/api/changes', { cookie: a.cookie, body: { puts: [{ kind: 'rel', id: 'y', value: { id: 'y', from: 'pc2', to: 'sw', kind: 'connected', port: 5 }, base: 0 }], dels: [] } });
    assert.equal(twice.status, 400);
  } finally { await srv.close(); }
});

test("a Lansweeper switch port on a switch the viewer does not see is cut", () => {
  const s = { objs: [dev('pc', 'pc', { feed: { plug: { to: 'swB', port: 3 } } }), dev('swB', 'switch', { loc: 'B / 1' })], rels: [] };
  const out = scopeState(structuredClone(s), { sites: ['A'] });
  assert.equal(out.objs[0].feed.plug, undefined);
  assert.equal(s.objs[0].feed.plug.to, 'swB', 'the stored device is not changed');
});
