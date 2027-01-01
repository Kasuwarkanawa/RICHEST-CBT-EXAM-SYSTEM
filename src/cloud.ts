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
  ['cbt_courses','cbt_assessments','cbt_assessment_scores','cbt_academic_results','cbt_admission_letters']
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
  return { token: session.access_token, refreshToken: session.refresh_token || '', user: session.user };
}

let refreshInFlight: Promise<string | null> | null = null;

async function refreshCloudSession(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const refreshToken = localStorage.getItem('richest-cloud-refresh-token') || sessionStorage.getItem('richest-cloud-refresh-token') || '';
  if (!refreshToken) return null;
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    let response: Response;
    try {
      response = await fetch(SUPABASE_URL + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
        cache: 'no-store'
      });
    } catch {
      return null;
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.access_token) {
      if (response.status === 400 || response.status === 401 || response.status === 403) {
        localStorage.removeItem('richest-cloud-token');
        localStorage.removeItem('richest-cloud-refresh-token');
        sessionStorage.removeItem('richest-cloud-token');
        sessionStorage.removeItem('richest-cloud-refresh-token');
        window.dispatchEvent(new Event('richest:auth-expired'));
      }
      return null;
    }
    localStorage.setItem('richest-cloud-token', data.access_token);
    if (data.refresh_token) localStorage.setItem('richest-cloud-refresh-token', data.refresh_token);
    supabase.realtime.setAuth(data.access_token);
    window.dispatchEvent(new CustomEvent('richest:auth-refreshed', { detail: { token: data.access_token } }));
    return data.access_token as string;
  })().finally(() => { refreshInFlight = null; });
  return refreshInFlight;
}

export async function restoreCloudSession(): Promise<string> {
  if (typeof window === 'undefined') return '';
  const savedToken = localStorage.getItem('richest-cloud-token') || sessionStorage.getItem('richest-cloud-token') || '';
  const savedRefresh = localStorage.getItem('richest-cloud-refresh-token') || sessionStorage.getItem('richest-cloud-refresh-token') || '';
  if (savedToken) {
    localStorage.setItem('richest-cloud-token', savedToken);
    if (savedRefresh) localStorage.setItem('richest-cloud-refresh-token', savedRefresh);
    // Return the cached access token immediately. cloudRequest validates it and
    // rotates the refresh token only if the API responds with 401.
    return savedToken;
  }
  if (savedRefresh) {
    const refreshed = await refreshCloudSession();
    return refreshed || '';
  }
  return '';
}

const cloudGetInFlight = new Map<string, Promise<any>>();

export async function cloudRequest(path: string, token: string, body?: unknown, method: 'POST' | 'PUT' | 'DELETE' = 'POST') {
  const requestMethod = body === undefined && method === 'POST' ? 'GET' : method;
  const requestBody = body === undefined ? undefined : JSON.stringify(body);
  const getKey = requestMethod === 'GET' ? (token || 'session-refresh') + ':' + path : '';
  if (getKey) {
    const pending = cloudGetInFlight.get(getKey);
    if (pending) return pending;
  }
  const requestPromise = (async () => {
    const send = (accessToken: string) => fetch(CBT_API + path, {
      method: requestMethod,
      headers: { apikey: SUPABASE_KEY, ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}), 'Content-Type': 'application/json' },
      ...(requestBody === undefined ? {} : { body: requestBody }),
      cache: 'no-store'
    });
    let accessToken = token || await refreshCloudSession() || '';
    let response = await send(accessToken);
    if (response.status === 401) {
      const refreshed = await refreshCloudSession();
      if (refreshed && refreshed !== accessToken) {
        accessToken = refreshed;
        response = await send(accessToken);
      }
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || (response.status === 401 ? 'Your secure session has expired. Sign in again.' : 'RICHEST CBT cloud request failed.'));
    return data;
  })();
  if (!getKey) return requestPromise;
  cloudGetInFlight.set(getKey, requestPromise);
  try {
    return await requestPromise;
  } finally {
    if (cloudGetInFlight.get(getKey) === requestPromise) cloudGetInFlight.delete(getKey);
  }
}

let publicSiteContentCache: { value: any; fetchedAt: number } | null = null;
let publicSiteContentInFlight: Promise<any> | null = null;

/** Share the public CMS request across the homepage, dashboard and notice boards. */
export async function getPublicSiteContent(forceRefresh = false) {
  if (!forceRefresh && publicSiteContentCache && Date.now() - publicSiteContentCache.fetchedAt < 45000) {
    return publicSiteContentCache.value;
  }
  if (publicSiteContentInFlight) return publicSiteContentInFlight;
  publicSiteContentInFlight = studentRequest('/public/site-content')
    .then(value => {
      publicSiteContentCache = { value, fetchedAt: Date.now() };
      return value;
    })
    .finally(() => { publicSiteContentInFlight = null; });
  return publicSiteContentInFlight;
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

export async function studentUploadRequest(path: string, form: FormData) {
  const response = await fetch(CBT_API + path, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY },
    body: form,
    cache: 'no-store'
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) { const error = new Error(data.error || 'Student payment upload failed.'); (error as any).status = response.status; throw error; }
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
  return { token: data.access_token, refreshToken: data.refresh_token || '', user: data.user };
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

export async function studentPortalRequest(path: string, accessToken: string) {
  const response = await fetch(CBT_API + path, {
    method: 'GET',
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
    cache: 'no-store'
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Student portal request failed.');
  return data;
}

export async function uploadStudentPassportPhoto(studentId: string, file: File, token: string) {
  const response = await fetch(CBT_API + '/admin/cmis/student-profiles/' + encodeURIComponent(studentId) + '/photo', {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token, 'Content-Type': file.type },
    body: file,
    cache: 'no-store'
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Passport photo upload failed.');
  return data as { student: any };
}

export type CpanelSampleCategory = 'timetable'|'admission-letter'|'statement-of-results'|'students-results';
export async function uploadCpanelSample(category:CpanelSampleCategory,file:File,token:string){
 const response=await fetch(CBT_API+'/admin/samples/'+category,{
  method:'POST',headers:{apikey:SUPABASE_KEY,Authorization:'Bearer '+token,'Content-Type':file.type,'x-sample-name':encodeURIComponent(file.name)},
  body:file,cache:'no-store'
 });
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.error||'Sample upload failed.');
 return data as {sample:any};
}
export async function getCpanelSamples(token:string){
 return await cloudRequest('/admin/samples',token) as {samples:any[]};
}


export async function requestOfflineInstallerBuild(token: string) {
  return await cloudRequest('/admin/offline-installer/build', token, { mode: 'offline' }) as {
    accepted: boolean;
    message: string;
    mode: 'offline';
  };
}

export async function getOfflineInstallerBuildStatus(token: string) {
  return await cloudRequest('/admin/offline-installer/status', token) as {
    run: null | { id: number; runNumber: number; name: string; status: string; conclusion: string | null; createdAt: string; htmlUrl: string };
    jobs: { id: number; name: string; status: string; conclusion: string | null }[];
    artifacts: { id: number; name: string; sizeInBytes: number; expired: boolean }[];
  };
}

export async function downloadOfflineInstallerArtifact(token: string, artifactId: number) {
  const response = await fetch(CBT_API + '/admin/offline-installer/artifacts/' + encodeURIComponent(String(artifactId)), {
    method: 'GET',
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token },
    cache: 'no-store'
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || 'Could not download the Windows installer package.');
  }
  return await response.blob();
}
