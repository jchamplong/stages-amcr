'use strict';
const settings = window.AMCR_CONFIG;
const authKey = 'stages-amcr-session:' + settings.url;
let session;
try { session = JSON.parse(localStorage.getItem(authKey)); } catch {}
function remember(value) {
  session = value;
  if (value) localStorage.setItem(authKey, JSON.stringify(value));
  else localStorage.removeItem(authKey);
}
async function supabase(path, body, method = body === undefined ? 'GET' : 'POST', authenticated = true, prefer) {
  const headers = { apikey: settings.key };
  if (prefer) headers.Prefer = prefer;
  if (authenticated && session) headers.Authorization = 'Bearer ' + session.access_token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(new URL(path, settings.url), {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store', signal: AbortSignal.timeout(10000)
  });
  const result = await response.text();
  if (!response.ok) throw Object.assign(new Error('Supabase : accès refusé ou enregistrement impossible.'), { status: response.status });
  return result ? JSON.parse(result) : null;
}
async function restoreSession() {
  const params = new URLSearchParams(location.hash.slice(1));
  if (params.get('access_token') && params.get('refresh_token')) {
    remember({access_token:params.get('access_token'),refresh_token:params.get('refresh_token'),expires_at:Number(params.get('expires_at'))});
    history.replaceState(null,'',location.pathname+location.search);
  }
  if (session?.refresh_token && !(session.expires_at * 1000 > Date.now() + 30000)) {
    try {
      remember(await supabase('/auth/v1/token?grant_type=refresh_token',{refresh_token:session.refresh_token},'POST',false));
    } catch (error) {
      if ([400,401,403].includes(error.status)) remember(null);
      throw error;
    }
  }
  return session;
}
async function membership() {
  const user = await supabase('/auth/v1/user');
  const query = new URLSearchParams({select:'role',email:'eq.'+user.email.toLowerCase(),limit:'1'});
  return (await supabase('/rest/v1/directory_members?'+query))[0]?.role;
}
