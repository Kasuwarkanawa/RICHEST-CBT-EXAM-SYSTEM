export const SUPABASE_URL = 'https://qqvbsykhkxwarsdjantc.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_ptmQ6_b7pR3dOK07BdU3Dw_kUTxFtJZ';
export const CBT_API = SUPABASE_URL + '/functions/v1/richest-cbt';

async function request(path: string, body?: unknown, token?: string) {
  const response = await fetch(SUPABASE_URL + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.msg || data.message || data.error_description || data.error || 'Secure cloud request failed.');
  return data;
}

export async function getAdminStatus() {
  const response = await fetch(CBT_API + '/status', { headers: { apikey: SUPABASE_KEY }, cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Could not check cloud administrator status.');
  return Boolean(data.adminConfigured);
}

export async function signInAdmin(email: string, password: string, setup: boolean) {
  let session: any;
  if (setup) {
    try {
      session = await request('/auth/v1/signup', { email, password });
    } catch (signupError) {
      try { session = await request('/auth/v1/token?grant_type=password', { email, password }); }
      catch { throw signupError; }
    }
    if (!session.access_token) {
      try { session = await request('/auth/v1/token?grant_type=password', { email, password }); }
      catch { throw new Error('Confirm the email verification link sent to the authorised administrator mailbox, then return and select Create Secure Admin Account again. No OTP is used.'); }
    }
    const response = await fetch(CBT_API + '/setup', { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' }, body: '{}' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Administrator setup failed.');
  } else {
    session = await request('/auth/v1/token?grant_type=password', { email, password });
  }
  if (!session.access_token) throw new Error('Cloud sign-in did not return a valid session.');
  return { token: session.access_token, user: session.user };
}

export async function cloudRequest(path: string, token: string, body?: unknown, method: 'POST' | 'PUT' | 'DELETE' = 'POST') {
  const response = await fetch(CBT_API + path, {
    method: body === undefined && method === 'POST' ? 'GET' : method,
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: 'no-store'
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'RICHEST CBT cloud request failed.');
  return data;
}

export async function studentRequest(path: string, body?: unknown, accessToken?: string) {
  const response = await fetch(CBT_API + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...(accessToken ? { 'x-cbt-access': accessToken } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: 'no-store'
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) { const error = new Error(data.error || 'Student CBT cloud request failed.'); (error as any).status = response.status; throw error; }
  return data;
}
