// Supabase-backed API mode. Enable by setting SUPABASE_URL,
// SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY in the server environment.
// The secret key is used only by this server and is never sent to the browser.
const { isLimited, recordFail, clearFails, loginKey } = require('./limiter');
const CONFIG = { rate: 2, maxHours: 24, dailyBonus: 10, referralBonus: 25, referralMinPxs: 2, launchDate: '2027-03-27' };

const json = async (url, options = {}) => {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.msg || data.message || data.error_description || data.error || 'Supabase request failed');
    error.status = response.status;
    error.code = data.error_code;
    throw error;
  }
  return data;
};

// An error whose message is written for the browser and may be shown as-is
const exposed = (status, message) => Object.assign(new Error(message), { status, expose: true });

const createSupabaseApi = ({ url, publishableKey, secretKey, appUrl }) => {
  const base = url.replace(/\/$/, '');
  const authHeaders = (key, token) => ({
    apikey: key,
    Authorization: `Bearer ${token || key}`,
    'Content-Type': 'application/json'
  });
  const adminHeaders = () => ({
    ...authHeaders(secretKey),
    'Accept-Profile': 'pxs_coin',
    'Content-Profile': 'pxs_coin'
  });
  const rest = async (table, query = '') => json(`${base}/rest/v1/${table}${query}`, { headers: adminHeaders() });
  const adminPatch = async (table, query, body) => json(`${base}/rest/v1/${table}${query}`, {
    method: 'PATCH', headers: { ...adminHeaders(), Prefer: 'return=representation' }, body: JSON.stringify(body)
  });
  const adminPost = async (table, body) => json(`${base}/rest/v1/${table}`, {
    method: 'POST', headers: { ...adminHeaders(), Prefer: 'return=representation' }, body: JSON.stringify(body)
  });
  const userAuth = async token => {
    if (!token) return null;
    try { return await json(`${base}/auth/v1/user`, { headers: authHeaders(publishableKey, token) }); }
    catch { return null; }
  };
  const callRpc = (name, token) => json(`${base}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { ...authHeaders(publishableKey, token), 'Content-Profile': 'pxs_coin', 'Accept-Profile': 'pxs_coin' },
    body: '{}'
  });
  const profileFor = async id => (await rest('profiles', `?id=eq.${encodeURIComponent(id)}&select=*`))[0] || null;
  const userView = async (authUser) => {
    const p = await profileFor(authUser.id);
    if (!p) throw exposed(503, 'Your PXS profile is still being created. Please try again.');
    const [walletRows, activeRows, dailyRows, referralRows] = await Promise.all([
      rest('wallets', `?user_id=eq.${authUser.id}&select=available_balance,pending_balance`),
      rest('mining_sessions', `?user_id=eq.${authUser.id}&status=eq.active&select=started_at,ends_at&order=started_at.desc&limit=1`),
      rest('daily_reward_claims', `?user_id=eq.${authUser.id}&select=claimed_at&order=claimed_at.desc&limit=1`),
      rest('referrals', `?referrer_id=eq.${authUser.id}&select=id`)
    ]);
    const w = walletRows[0] || {};
    return {
      username: p.username || authUser.user_metadata?.username || authUser.email?.split('@')[0] || 'member',
      email: authUser.email || '',
      balance: Number(w.available_balance || 0),
      pendingBalance: Number(w.pending_balance || 0),
      miningSince: activeRows[0] ? Date.parse(activeRows[0].started_at) : null,
      miningEndsAt: activeRows[0] ? Date.parse(activeRows[0].ends_at) : null,
      lastDaily: dailyRows[0] ? Date.parse(dailyRows[0].claimed_at) : 0,
      referrals: referralRows.length,
      referralCode: p.referral_code,
      emailVerified: !!authUser.email_confirmed_at
    };
  };
  // Checks the password. Returns the Supabase session, or null for an unknown account or a wrong password.
  // Other failures throw, so the caller reports them as server errors.
  const signIn = async (name, password) => {
    const profiles = await rest('profiles', `?username=eq.${encodeURIComponent(name)}&select=id&limit=1`);
    if (!profiles.length) return null;
    let authUser;
    try {
      authUser = await json(`${base}/auth/v1/admin/users/${profiles[0].id}`, { headers: authHeaders(secretKey) });
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
    try {
      return await json(`${base}/auth/v1/token?grant_type=password`, {
        method: 'POST', headers: authHeaders(publishableKey), body: JSON.stringify({ email: authUser.email, password })
      });
    } catch (e) {
      if (e.code === 'email_not_confirmed') throw exposed(403, 'Please confirm your email first. Check your inbox for the link.');
      if (e.status === 429) throw exposed(429, 'Too many attempts. Try again in 15 minutes.');
      if (e.status >= 400 && e.status < 500) return null;
      throw e;
    }
  };
  const response = async (res, status, data) => {
    res.writeHead(status, {
      'Content-Type': 'application/json', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin'
    });
    res.end(JSON.stringify(data));
  };
  return async (req, res, url, body, token) => {
    const route = `${req.method} ${url.pathname}`;
    try {
      if (route === 'POST /api/register') {
        const username = String(body.username || '').trim().toLowerCase();
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        if (!/^[a-z0-9_]{3,20}$/.test(username)) return response(res, 400, { error: 'Username: 3-20 letters, numbers or _' });
        if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return response(res, 400, { error: 'Enter a valid email' });
        if (password.length < 8 || password.length > 128) return response(res, 400, { error: 'Password needs 8-128 characters' });
        const existing = await rest('profiles', `?username=eq.${encodeURIComponent(username)}&select=id&limit=1`);
        if (existing.length) return response(res, 409, { error: 'Username already taken' });
        const signup = await json(`${base}/auth/v1/signup?redirect_to=${encodeURIComponent(appUrl + '/')}`, {
          method: 'POST', headers: authHeaders(publishableKey),
          body: JSON.stringify({ email, password, data: { username } })
        });
        if (signup.user?.id && body.referral) {
          const ref = (await rest('profiles', `?referral_code=eq.${encodeURIComponent(String(body.referral).trim())}&select=id&limit=1`))[0];
          if (ref && ref.id !== signup.user.id) {
            await adminPatch('profiles', `?id=eq.${signup.user.id}`, { referred_by: ref.id });
            await adminPost('referrals', { referrer_id: ref.id, referred_user_id: signup.user.id, status: 'pending', reward_amount: CONFIG.referralBonus });
          }
        }
        if (!signup.session?.access_token) return response(res, 201, { pendingVerification: true, message: 'Check your email to confirm your account, then log in.' });
        const u = await userView(signup.user, signup.session.access_token);
        return response(res, 201, { token: signup.session.access_token, user: u, config: CONFIG });
      }
      if (route === 'POST /api/login') {
        const name = String(body.username || '').trim().toLowerCase();
        const key = loginKey(req, name);
        if (isLimited(key)) return response(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' });
        const session = await signIn(name, String(body.password || ''));
        if (!session) {
          recordFail(key);
          return response(res, 401, { error: 'Wrong username or password' });
        }
        clearFails(key);
        return response(res, 200, { token: session.access_token, user: await userView(session.user), config: CONFIG });
      }
      if (route === 'POST /api/forgot') {
        const email = String(body.email || '').trim().toLowerCase();
        if (email) await json(`${base}/auth/v1/recover`, { method: 'POST', headers: authHeaders(publishableKey), body: JSON.stringify({ email, redirect_to: appUrl + '/' }) });
        return response(res, 200, { ok: true });
      }
      if (route === 'POST /api/logout') {
        if (token) { try { await json(`${base}/auth/v1/logout`, { method: 'POST', headers: authHeaders(publishableKey, token) }); } catch {} }
        return response(res, 200, { ok: true });
      }
      const authUser = await userAuth(token);
      if (!authUser) return response(res, 401, { error: 'Please log in' });
      if (route === 'GET /api/me') return response(res, 200, { user: await userView(authUser), config: CONFIG });
      if (route === 'POST /api/reset') {
        const password = String(body.password || '');
        if (password.length < 8 || password.length > 128) return response(res, 400, { error: 'Password needs 8-128 characters' });
        await json(`${base}/auth/v1/user`, { method: 'PUT', headers: authHeaders(publishableKey, token), body: JSON.stringify({ password }) });
        return response(res, 200, { ok: true });
      }
      if (route === 'POST /api/resend-verification') {
        if (authUser.email_confirmed_at) return response(res, 200, { ok: true });
        await json(`${base}/auth/v1/resend`, { method: 'POST', headers: authHeaders(publishableKey), body: JSON.stringify({ type: 'signup', email: authUser.email, options: { emailRedirectTo: appUrl + '/' } }) });
        return response(res, 200, { ok: true });
      }
      if (route === 'POST /api/mine') {
        const active = await rest('mining_sessions', `?user_id=eq.${authUser.id}&status=eq.active&select=id&limit=1`);
        if (active.length) {
          const claimed = await callRpc('claim_mining', token);
          return response(res, 200, { user: await userView(authUser), collected: Number(claimed.amount || 0) });
        }
        await callRpc('start_mining', token);
        return response(res, 200, { user: await userView(authUser), collected: 0 });
      }
      if (route === 'POST /api/daily') {
        await callRpc('claim_daily_reward', token);
        return response(res, 200, { user: await userView(authUser) });
      }
      return response(res, 404, { error: 'Not found' });
    } catch (e) {
      // Only messages written for the browser, or upstream 4xx responses, reach the client.
      // Anything else (network failures, 5xx, bugs) is logged and returned as a generic error.
      if (e.expose || (e.status >= 400 && e.status < 500)) return response(res, e.status || 400, { error: e.message });
      console.error(`[supabase] ${route} failed:`, e.message);
      return response(res, 500, { error: 'Server error' });
    }
  };
};
module.exports = { createSupabaseApi };
