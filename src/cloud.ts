export const SUPABASE_URL = 'https://qqvbsykhkxwarsdjantc.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_ptmQ6_b7pR3dOK07BdU3Dw_kUTxFtJZ';
export const CBT_API = SUPABASE_URL + '/functions/v1/richest-cbt';

import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
});

export function subscribeAcademicChanges(accessToken: string, onChange: () => void) {
  supabase.realtime.setAuth(accessToken);
  const channel = supabase.channel('richest-academic-dashboard');
  ['cbt_candidates','cbt_courses','cbt_assessments','cbt_assessment_scores','cbt_academic_results','cbt_admission_letters']
    .forEach(table => channel.on('postgres_changes', { event: '*', schema: 'public', table }, onChange));
  channel.subscribe();
  return () => { void supabase.removeChannel(channel); };
}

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
    const response = await fetch(CBT_API + '/setup', {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim().toLowerCase(), password })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Secure administrator setup failed.');
  }
  session = await request('/auth/v1/token?grant_type=password', { email, password });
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

export async function uploadOfficerAvatar(userId: string, file: File, token: string) {
  const response = await fetch(CBT_API + '/admin/academic/admins/' + encodeURIComponent(userId) + '/avatar', {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token, 'Content-Type': file.type },
    body: file,
    cache: 'no-store'
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Officer photo upload failed.');
  return data as { photoPath: string; photoUrl: string | null };
}

export async function getExamOfficerPreview(identifier: string) {
  const response = await fetch(CBT_API + '/public/exam-officer-preview?identifier=' + encodeURIComponent(identifier), {
    headers: { apikey: SUPABASE_KEY }, cache: 'no-store'
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Could not load officer identity.');
  return data as { matched: boolean; fullName?: string; staffId?: string; photoUrl?: string | null; status?: string; role?: string; loginEmail?: string };
}

export async function signInExamOfficerById(identifier: string, password: string) {
  const response = await fetch(CBT_API + '/public/exam-officer-login', {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
    cache: 'no-store'
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error(data.error || 'Exam Officer sign-in failed.');
  return { token: data.access_token, user: data.user };
}

export async function staffRequest(path: string, payload: unknown) {
  const response = await fetch(CBT_API + path, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    cache: 'no-store'
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Staff registration request failed.');
  return data;
}
export async function getStaffInvite(token: string) {
  const response = await fetch(CBT_API + '/public/staff-invite?token=' + encodeURIComponent(token), {
    headers: { apikey: SUPABASE_KEY }, cache: 'no-store'
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.valid) throw new Error('This staff registration link is invalid, expired, or already used.');
  return data as {valid:boolean;role:string;department?:string;expiresAt?:string};
}
