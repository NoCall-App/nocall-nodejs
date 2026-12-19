import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { NoCall, NoCallError } from '../src/index.js';

let server;
let client;
let seen;
let answers;
before(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      const [status, headers, json] = answers.shift();
      res.writeHead(status, headers).end(JSON.stringify(json));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  client = new NoCall({ apiKey: 'test-key', baseUrl: `http://127.0.0.1:${server.address().port}` });
});
beforeEach(() => { seen = []; });
after(() => server.close());

const ok = [200, {}, { data: { tool: 'who-calls', result: { found: true } }, meta: { requestId: 'r1', unitsCharged: 1 } }];

test('sends the lookup and returns result and meta', async () => {
  answers = [ok];
  const { result, meta } = await client.whoCalls('+12025550123', 'US');
  assert.deepEqual([result, meta.unitsCharged], [{ found: true }, 1]);
  assert.deepEqual([seen[0].method, seen[0].url, seen[0].headers.authorization], ['POST', '/v2/who-calls', 'Bearer test-key']);
  assert.deepEqual(JSON.parse(seen[0].body), { phone: '+12025550123', country: 'US' });
});

test('a retry keeps the same idempotency key', async () => {
  answers = [[503, { 'Retry-After': '0' }, { error: { code: 'tool_warming' } }], ok];
  await client.whoCalls('+12025550123');
  assert.equal(seen.length, 2);
  assert.ok(seen[0].headers['idempotency-key'].length >= 8);
  assert.equal(seen[0].headers['idempotency-key'], seen[1].headers['idempotency-key']);
});

test('does not retry invalid input or an exhausted quota', async () => {
  answers = [[422, {}, { error: { code: 'invalid_phone', message: 'Bad phone', requestId: 'r2' } }]];
  await assert.rejects(client.whoCalls('x'), (e) => e instanceof NoCallError && e.status === 422 && e.code === 'invalid_phone' && e.requestId === 'r2');
  answers = [[429, { 'Retry-After': '90000' }, { error: { code: 'quota_exceeded' } }]];
  await assert.rejects(client.whoCalls('x'), (e) => e.code === 'quota_exceeded' && e.retryAfter === 90000);
  assert.equal(seen.length, 2);
});

test('bulk, account and tool names', async () => {
  answers = [[200, {}, { data: { items: [] }, meta: {} }], [200, {}, { data: { key: {} }, meta: {} }]];
  assert.deepEqual((await client.bulk('phone-risk', [{ phone: '+12025550123' }])).result, { items: [] });
  assert.deepEqual((await client.account()).result, { key: {} });
  assert.deepEqual(seen.map((r) => `${r.method} ${r.url}`), ['POST /v1/data/bulk-lookups', 'GET /v1/data/account']);
  await assert.rejects(client.call('../v1/data/account'), TypeError);
});
