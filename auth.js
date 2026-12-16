'use strict';
const settings = window.AMCR_CONFIG;
const authKey = 'stages-amcr-session:' + settings.url;
let session;
try { session = JSON.parse(localStorage.getItem(authKey)); } catch {}
function remember(value) {
  if(value&&!value.expires_at&&value.expires_in)value.expires_at=Math.floor(Date.now()/1000)+value.expires_in;
  session = value;
  if (value) localStorage.setItem(authKey, JSON.stringify(value));
  else localStorage.removeItem(authKey);
}
let pendingSessionRefresh;
function sessionExpiredError() {
  return Object.assign(new Error('Ta session a expiré. Reconnecte-toi pour enregistrer. La saisie est toujours dans le formulaire.'), {status:401});
}
async function refreshSessionIfNeeded(rejectedToken) {
  if (pendingSessionRefresh) return pendingSessionRefresh;
  if (!session) throw sessionExpiredError();
  if (rejectedToken ? session.access_token !== rejectedToken : session.expires_at * 1000 > Date.now() + 30000) return session;
  if (!session.refresh_token) throw sessionExpiredError();
  const previous = session;
  pendingSessionRefresh = (async () => {
    try {
      const updated = await supabase('/auth/v1/token?grant_type=refresh_token',{refresh_token:previous.refresh_token},'POST',false);
      if (session !== previous) throw sessionExpiredError();
      remember(updated);
      return session;
    } catch (error) {
      if ([400,401,403].includes(error.status)) {
        if (session === previous) remember(null);
        throw sessionExpiredError();
      }
      throw error;
    } finally { pendingSessionRefresh = null; }
  })();
  return pendingSessionRefresh;
}
async function supabase(path, body, method = body === undefined ? 'GET' : 'POST', authenticated = true, prefer) {
  if (authenticated) await refreshSessionIfNeeded();
  const token = authenticated ? session?.access_token : null;
  try {
    return await supabaseRequest(path,body,method,token,prefer);
  } catch (error) {
    if (!token || error.status !== 401) throw error;
    await refreshSessionIfNeeded(token);
    try {
      return await supabaseRequest(path,body,method,session?.access_token,prefer);
    } catch (retryError) {
      if (retryError.status === 401) throw sessionExpiredError();
      throw retryError;
    }
  }
}
async function supabaseRequest(path, body, method, token, prefer) {
  const headers = { apikey: settings.key };
  if (prefer) headers.Prefer = prefer;
  if (token) headers.Authorization = 'Bearer ' + token;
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
  if (session) await refreshSessionIfNeeded();
  return session;
}
async function membership(user) {
  user ||= await supabase('/auth/v1/user');
  const query = new URLSearchParams({select:'role',email:'eq.'+user.email.toLowerCase(),limit:'1'});
  return (await supabase('/rest/v1/directory_members?'+query))[0]?.role;
}

function sessionLevel(){
  try{
    const payload=session.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
    return JSON.parse(atob(payload)).aal;
  }catch{return null;}
}

function configureAccountSecurity(user,role,linkType){
  const panel=document.querySelector('#account-security');
  const passwordForm=document.querySelector('#password-form');
  const passwordMessage=document.querySelector('#password-message');
  const enroll=document.querySelector('#mfa-enroll');
  const mfaForm=document.querySelector('#mfa-form');
  const mfaMessage=document.querySelector('#mfa-message');
  const qr=document.querySelector('#mfa-qr');
  const verified=(user.factors||[]).find(factor=>factor.factor_type==='totp'&&factor.status==='verified');
  const challengeRequired=Boolean(verified&&sessionLevel()!=='aal2');
  let factorId=challengeRequired?verified.id:null;

  panel.hidden=false;
  document.querySelector('#login').hidden=true;
  document.querySelector('#open-login').hidden=true;
  document.querySelector('#logout').hidden=false;
  passwordForm.hidden=challengeRequired;
  enroll.hidden=Boolean(verified);
  mfaForm.hidden=!challengeRequired;
  qr.replaceChildren();
  if(challengeRequired){
    panel.open=true;
    document.querySelector('#admin').hidden=true;
    document.querySelector('#teachers').hidden=true;
    mfaMessage.textContent='Saisis le code à six chiffres de ton application Authenticator.';
    document.querySelector('#sync-info').textContent='Connexion en attente du code Authenticator.';
  }else if(role==='admin'&&!verified){
    panel.open=true;
    mfaMessage.textContent='Configure Authenticator pour gérer les accès enseignants. Si tu perds ton téléphone, récupère l’accès depuis le tableau de bord Supabase.';
  }else if(verified){
    mfaMessage.textContent='Authenticator est configuré.';
  }
  if(linkType==='invite'||linkType==='recovery'){
    panel.open=true;
    passwordMessage.textContent='Choisis un mot de passe d’au moins 12 caractères pour te connecter ensuite.';
  }
  passwordForm.onsubmit=async event=>{
    event.preventDefault();
    const button=passwordForm.querySelector('button');
    button.disabled=true;
    try{
      if(!await restoreSession())throw new Error('Reconnecte-toi avant de modifier ton mot de passe.');
      await supabase('/auth/v1/user',{password: new FormData(passwordForm).get('password')},'PUT');
      passwordForm.reset();
      passwordMessage.textContent='Mot de passe enregistré.';
    }catch{passwordMessage.textContent='Mot de passe non enregistré. Vérifie sa longueur ou reconnecte-toi.';}
    finally{button.disabled=false;}
  };
  enroll.onclick=async()=>{
    enroll.disabled=true;
    try{
      if(!await restoreSession())throw new Error();
      const factor=await supabase('/auth/v1/factors',{factor_type:'totp',issuer:'Stages AMCR'});
      factorId=factor.id;
      const image=document.createElement('img');
      image.alt='QR code à scanner dans Authenticator';
      image.width=200;
      image.height=200;
      image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(factor.totp.qr_code.replace(/^data:image\/svg\+xml;utf-8,/, ''));
      qr.replaceChildren(image);
      mfaForm.hidden=false;
      mfaMessage.textContent='Scanne ce QR code dans Authenticator, puis saisis le code affiché.';
    }catch{
      enroll.disabled=false;
      mfaMessage.textContent='Configuration impossible. Réessaie après t’être reconnecté.';
    }
  };
  mfaForm.onsubmit=async event=>{
    event.preventDefault();
    const button=mfaForm.querySelector('button');
    button.disabled=true;
    try{
      if(!await restoreSession())throw new Error();
      const path='/auth/v1/factors/'+encodeURIComponent(factorId);
      const challenge=await supabase(path+'/challenge',{});
      const code=new FormData(mfaForm).get('code');
      remember(await supabase(path+'/verify',{challenge_id:challenge.id,code}));
      mfaForm.reset();
      await initialize();
    }catch{mfaMessage.textContent='Code non vérifié. Réessaie avec le code actuellement affiché dans Authenticator.';}
    finally{button.disabled=false;}
  };
  return !challengeRequired;
}
