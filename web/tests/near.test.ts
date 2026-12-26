// The client's file comes from this PC when it can, from Backblaze whenever anything is wrong there.
import assert from 'node:assert/strict';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import { clientFile } from '../src/cloud/near.ts';
const open: Server[] = [];
const serve = (f: RequestListener) => new Promise<string>(ok => { const s = createServer(f); open.push(s); s.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${(s.address() as AddressInfo).port}/x`)); });
after(() => open.forEach(s => { s.closeAllConnections(); s.close(); }));
const until = { toMillis: () => Date.now() + 1e6 }, over = { toMillis: () => 0 };
test('client file: this PC first, else Backblaze', async () => {
  let far = 0;
  const source = await serve((_, r) => { far++; r.end('from far'); }), near = await serve((_, r) => { r.end('near'); });
  const text = async (l: Parameters<typeof clientFile>[0], wait = 2000) => (await clientFile(l, wait)).text();
  assert.equal(await text({ source, until, near: { url: near, size: 4 } }), 'near'); assert.equal(far, 0);
  assert.equal(await text({ source, until: over, near: { url: near, size: 4 } }), 'near'); // the link may be over: not needed
  const gone = await serve((_, r) => { r.statusCode = 404; r.end(); }), silent = await serve(() => {}), cut = await serve((_, r) => { r.writeHead(200, { 'Content-Length': '9' }); r.write('ab'); setTimeout(() => r.destroy(), 20); });
  const bad = [null, undefined, { url: near, size: 5 }, { url: gone, size: 4 }, { url: silent, size: 4 }, { url: cut, size: 9 }, { url: 'http://127.0.0.1:1/x', size: 4 }, { url: source.replace('127.0.0.1', 'localhost'), size: 8 }];
  for (const [i, n] of bad.entries()) { assert.equal(await text({ source, until, near: n }, 200), 'from far'); assert.equal(far, i + 1); }
  await assert.rejects(clientFile({ source, until: over }), /cannot be reached/); await assert.rejects(clientFile(undefined), /cannot be reached/);
});
