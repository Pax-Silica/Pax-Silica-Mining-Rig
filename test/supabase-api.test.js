// Unit tests for the Supabase adapter. Supabase is replaced by a fake fetch, so no network or real keys are needed.
const { test, afterEach } = require('node:test');
const assert = require('node:assert');
const { createSupabaseApi } = require('../supabase-api');

const SECRET = 'sb_secret_TEST_ONLY';
const PUB = 'sb_publishable_TEST_ONLY';
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const ALICE = { id: 'u1', username: 'alice', referral_code: 'REFA' };
const INVALID = { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' };

// Fake Supabase. tokenReply(sentPassword) decides the password-grant response.
function fakeSupabase(tokenReply = pw => (pw === 'right-pass'
  ? reply(200, { access_token: 'access-u1', user: { id: 'u1', email: 'alice@x.com', email_confirmed_at: '2026-01-01' } })
  : reply(400, INVALID))) {
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url, opts });
    if (url.includes('/rest/v1/profiles')) {
      const known = url.includes('username=eq.alice') || url.includes('id=eq.u1') || url.includes('referral_code=eq.REFA');
      return reply(200, known ? [ALICE] : []);
    }
    if (url.includes('/rest/v1/')) return reply(200, []);
    if (url.includes('/auth/v1/admin/users/u1')) return reply(200, { id: 'u1', email: 'alice@x.com' });
    if (url.includes('/auth/v1/token?grant_type=password')) return tokenReply(JSON.parse(opts.body).password);
    if (url.includes('/auth/v1/signup')) return reply(200, { user: { id: 'u2', email: 'bob@x.com' } });
    throw new Error('unmocked request: ' + url);
  };
  return calls;
}

const makeApi = () => createSupabaseApi({ url: 'https://sb.test', publishableKey: PUB, secretKey: SECRET, appUrl: 'http://app.test' });

// Calls the adapter the way server.js does and returns { status, body }
async function run(api, path, body = {}, { ip = '10.0.0.1', method = 'POST' } = {}) {
  let out;
  const req = { method, headers: {}, socket: { remoteAddress: ip } };
  const res = { writeHead(status) { out = { status }; }, end(data) { out.body = JSON.parse(data); } };
  await api(req, res, new URL(path, 'http://x'), body, '');
  return out;
}

test('wrong password returns 401 (not 400) and never exposes the secret key', async () => {
  fakeSupabase();
  const r = await run(makeApi(), '/api/login', { username: 'alice', password: 'nope-nope' }, { ip: '10.1.0.1' });
  assert.equal(r.status, 401);
  assert.equal(r.body.error, 'Wrong username or password');
  assert.ok(!JSON.stringify(r.body).includes(SECRET));
});

test('correct password logs in and returns a session token', async () => {
  fakeSupabase();
  const r = await run(makeApi(), '/api/login', { username: 'alice', password: 'right-pass' }, { ip: '10.1.0.2' });
  assert.equal(r.status, 200);
  assert.equal(r.body.token, 'access-u1');
  assert.equal(r.body.user.username, 'alice');
  assert.equal(r.body.user.emailVerified, true);
});

test('login lockout applies in Supabase mode, even with the right password', async () => {
  fakeSupabase();
  const api = makeApi();
  const ip = '10.1.0.3';
  for (let i = 0; i < 10; i++) {
    assert.equal((await run(api, '/api/login', { username: 'alice', password: 'bad-bad-bad' }, { ip })).status, 401);
  }
  assert.equal((await run(api, '/api/login', { username: 'alice', password: 'bad-bad-bad' }, { ip })).status, 429);
  assert.equal((await run(api, '/api/login', { username: 'alice', password: 'right-pass' }, { ip })).status, 429);
});

test('unconfirmed email is refused with 403 and a clear message', async () => {
  fakeSupabase(() => reply(400, { code: 400, error_code: 'email_not_confirmed', msg: 'Email not confirmed' }));
  const r = await run(makeApi(), '/api/login', { username: 'alice', password: 'right-pass' }, { ip: '10.1.0.4' });
  assert.equal(r.status, 403);
  assert.match(r.body.error, /confirm your email/i);
});

test('upstream outage returns a generic 500 and does not leak the internal message', async () => {
  const errors = console.error;
  console.error = () => {};
  try {
    fakeSupabase(() => reply(503, { msg: 'internal db details' }));
    const r = await run(makeApi(), '/api/login', { username: 'alice', password: 'right-pass' }, { ip: '10.1.0.5' });
    assert.equal(r.status, 500);
    assert.equal(r.body.error, 'Server error');
    assert.ok(!JSON.stringify(r.body).includes('internal db details'));
  } finally {
    console.error = errors;
  }
});

test('referral reward recorded uses the configured bonus (25 PXS)', async () => {
  const calls = fakeSupabase();
  const r = await run(makeApi(), '/api/register', { username: 'bob', email: 'bob@x.com', password: 'password123', referral: 'REFA' }, { ip: '10.1.0.6' });
  assert.equal(r.status, 201);
  assert.equal(r.body.pendingVerification, true);
  const referral = calls.find(c => c.url.endsWith('/rest/v1/referrals'));
  assert.ok(referral, 'referral row written');
  assert.equal(JSON.parse(referral.opts.body).reward_amount, 25);
});

test('unauthenticated protected route still requires login', async () => {
  fakeSupabase();
  const r = await run(makeApi(), '/api/me', {}, { ip: '10.1.0.7', method: 'GET' });
  assert.equal(r.status, 401);
});
