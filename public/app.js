/* FY_FULL_REAL_READ_20261224 */
/* REALTIME_CLEANUP_GUARD */
window.__liveoverStopMedia = function(videoEl){
  try{
    if(videoEl && videoEl.srcObject && typeof videoEl.srcObject.getTracks === 'function'){
      videoEl.srcObject.getTracks().forEach(function(t){ try{ t.stop(); }catch(_){} });
      videoEl.srcObject = null;
    }
  }catch(_){}
  try{
    if(typeof liveStream !== 'undefined' && liveStream){
      liveStream.getTracks().forEach(function(t){ try{ t.stop(); }catch(_){} });
      liveStream = null;
    }
  }catch(_){}
};
document.addEventListener('visibilitychange', function(){
  if(document.hidden&&!document.querySelector('#view-active.active')){
    var v = document.getElementById('live-preview');
    window.__liveoverStopMedia(v);
    document.querySelectorAll('video').forEach(function(el){ window.__liveoverStopMedia(el); });
  }
});
window.addEventListener('pagehide', function(){
  document.querySelectorAll('video').forEach(function(el){ window.__liveoverStopMedia(el); });
});

"use strict";
const $ = s => document.querySelector(s);
const feedEl = $("#feed");
let posts = [];
let currentIndex = -1;
let currentTab = "for-you";
const state = { liked:new Set(), saved:new Set(), following:new Set(), comments:new Map() };

function toast(msg){
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast._h);
  toast._h = setTimeout(()=>t.classList.remove("show"), 2200);
}
function fmt(n){
  if(n == null || isNaN(n)) return "";
  if(n >= 1e6) return (n/1e6).toFixed(1).replace(/\.0$/,"") + "M";
  if(n >= 1e3) return (n/1e3).toFixed(1).replace(/\.0$/,"") + "K";
  return String(n);
}
const fyPublicUsers=new Map();

let fySession=null,fyAuthAvailable=false,fyReplyTo=null,fyBusy=new Set();
let fySessionEpoch=0;
function fyAcceptSession(u){const next=u&&u.id&&!fyDemo(u.username||u.id)?u:null;if(String(fySession?.id||'')!==String(next?.id||''))fySessionEpoch++;fySession=next;try{if(fySession)localStorage.setItem('lo_user',fySession.username);else localStorage.removeItem('lo_user');}catch{}}

/* AUTH PHASE 1 — shared form, native cookie session; remembered usernames only. */
function fyIsMobileAuth(){return (matchMedia('(pointer:coarse)').matches&&!matchMedia('(hover:hover)').matches)||/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);}
const fyRememberKey='lo_auth_accounts_v1';
function fyRemembered(){try{const v=JSON.parse(localStorage.getItem(fyRememberKey)||'[]');return Array.isArray(v)?v.filter(x=>typeof x==='string'&&/^[a-z0-9_.]{3,24}$/i.test(x)).slice(0,8):[];}catch{return [];}}
function fyRememberAccount(name,remember){try{const rows=fyRemembered().filter(x=>x!==name);if(remember)rows.unshift(name);localStorage.setItem(fyRememberKey,JSON.stringify(rows.slice(0,8)));}catch{}}
async function fyAuthRequest(path,body){
 const r=await fetch('/api/auth/'+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});let j;try{j=await r.json()}catch{throw Error('Authentication service unavailable');}if(!r.ok||!j.ok)throw Error(j.error||'Authentication failed');return j;
}
function fyAuthIdentifier(s){return /^[a-z0-9_.]{3,24}$/i.test(s)&&!fyDemo(s)||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)||/^\+[1-9]\d{7,14}$/.test(s.replace(/[\s()-]/g,''));}
async function fyAuthRefresh(after){
 ++fyLoadSeq;
 await loadFeed(currentTab);
 window.__loRefreshOutsideRoute?.();window.__loLegacyInboxRefresh?.();if(after)after();
}
/* AUTH PHASE 2: provider capability gating + native WebAuthn JSON transport. */
const fyPhase2Origin='https://liveover.net';
const fyPhase2Names={passkey:'Sign in with passkey',google:'Continue with Google',apple:'Continue with Apple',facebook:'Continue with Facebook',sms:'SMS code (+359)'};
const fyPhase2Canonical=()=>location.origin===fyPhase2Origin;
async function fyPhase2Capabilities(){try{const j=await fyAuthRequest('capabilities');return j.capabilities||{};}catch{return {};}}
function fyPhase2B64(buf){return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');}
function fyPhase2Bytes(value){const s=value.replace(/-/g,'+').replace(/_/g,'/');return Uint8Array.from(atob(s+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));}
function fyPhase2Options(options,create){
 const C=window.PublicKeyCredential;if(create&&C?.parseCreationOptionsFromJSON)return C.parseCreationOptionsFromJSON(options);if(!create&&C?.parseRequestOptionsFromJSON)return C.parseRequestOptionsFromJSON(options);
 const o={...options,challenge:fyPhase2Bytes(options.challenge)};
 if(create){o.user={...o.user,id:fyPhase2Bytes(o.user.id)};if(o.excludeCredentials)o.excludeCredentials=o.excludeCredentials.map(x=>({...x,id:fyPhase2Bytes(x.id)}));}
 else if(o.allowCredentials)o.allowCredentials=o.allowCredentials.map(x=>({...x,id:fyPhase2Bytes(x.id)}));
 return o;
}
function fyPhase2Credential(c,create){
 if(typeof c.toJSON==='function')return c.toJSON();
 const response={clientDataJSON:fyPhase2B64(c.response.clientDataJSON)};
 if(create){response.attestationObject=fyPhase2B64(c.response.attestationObject);response.transports=c.response.getTransports?.()||[];}
 else{response.authenticatorData=fyPhase2B64(c.response.authenticatorData);response.signature=fyPhase2B64(c.response.signature);response.userHandle=c.response.userHandle?fyPhase2B64(c.response.userHandle):null;}
 return {id:c.id,rawId:fyPhase2B64(c.rawId),type:c.type,response,clientExtensionResults:c.getClientExtensionResults(),authenticatorAttachment:c.authenticatorAttachment||undefined};
}
function fyPhase2Available(caps,name){return fyPhase2Canonical()&&caps[name]===true&&(name!=='passkey'||(!!window.PublicKeyCredential&&!!navigator.credentials&&window.isSecureContext));}
function fyPhase2PasskeyError(e){
 return e?.name==='NotAllowedError'?'Passkey не е намерен или достъпът е отказан. Влез с парола и добави Face ID / Touch ID от профила си.':String(e?.message||'Passkey unavailable');
}
function fyPhase2PrepareLogin(begin,remember){
 const o=begin?.options,challenge=o?.challenge;
 if(!begin?.requestId||o?.rpId!=='liveover.net'||typeof challenge!=='string'||!/^[A-Za-z0-9_-]+$/.test(challenge)||fyPhase2Bytes(challenge).byteLength<16)throw Error('Invalid passkey challenge or RP ID');
 return {requestId:begin.requestId,publicKey:fyPhase2Options(o,false),remember:!!remember,expires:Date.now()+240000};
}
function fyPhase2LoginPrepared(prepared){
 if(!fyPhase2Canonical()||!window.PublicKeyCredential||!navigator.credentials)throw Error('Passkeys require a supported device at https://liveover.net');
 if(!prepared||Date.now()>=prepared.expires||prepared.publicKey?.rpId!=='liveover.net')throw Error('Passkey challenge expired. Tap again.');
 // Start the native request directly in the click stack, before any fetch/await.
 const nativeRequest=navigator.credentials.get({publicKey:prepared.publicKey});
 return Promise.resolve(nativeRequest).then(credential=>{
  if(!credential)throw new DOMException('Passkey cancelled','NotAllowedError');
  return fyAuthRequest('passkey/login/verify',{requestId:prepared.requestId,credential:fyPhase2Credential(credential,false)});
 });
}
async function fyPhase2Passkey(create,password='',remember=true,prepared=null){
 if(!create)return fyPhase2LoginPrepared(prepared);
 if(!fyPhase2Canonical()||!window.PublicKeyCredential||!navigator.credentials)throw Error('Passkeys require a supported device at https://liveover.net');
 const begin=await fyAuthRequest('passkey/register/options',{password});
 const publicKey=fyPhase2Options(begin.options,true);
 const credential=await navigator.credentials.create({publicKey});
 if(!credential)throw Error('Passkey cancelled');
 return fyAuthRequest('passkey/register/verify',{requestId:begin.requestId,credential:fyPhase2Credential(credential,true)});
}
async function fyPhase2SignedIn(user,after){if(!user)throw Error('Authenticated account missing');fyAcceptSession(user);document.getElementById('lo-auth-mobile')?.close();const d=document.getElementById('lo-fy-drawer');if(d?.open)d.close();await fyAuthRefresh(after);}
async function fyPhase2OAuth(provider,link,password='',remember=true){const x=await fyAuthRequest('oauth/start',{provider,link,password,remember});const url=new URL(x.url);if(!['https://accounts.google.com','https://appleid.apple.com','https://www.facebook.com'].includes(url.origin))throw Error('Unapproved provider URL');try{sessionStorage.setItem('lo_auth_return_hash',location.hash);}catch{}location.assign(url.href);}
function fyPhase2Signup(after=null){
 const old=document.getElementById('lo-auth-mobile');if(old?.open)old.close();
 fyDrawer('Finish registration',(b,d)=>{b.append(fyEl('p','Identity verified. Choose a username, birthday and password for liveOVER.'));
 const form=fyEl('form');form.className='auth-recovery-form';const name=fyEl('input');name.placeholder='Username';name.autocomplete='username';name.required=true;name.pattern='[A-Za-z0-9_.]{3,24}';name.maxLength=24;const date=fyEl('input');date.type='date';date.required=true;date.autocomplete='bday';date.max=new Date().toISOString().slice(0,10);date.setAttribute('aria-label','Birthday');const pass=fyEl('input');pass.type='password';pass.autocomplete='new-password';pass.placeholder='Password (10+ characters)';pass.required=true;pass.minLength=10;pass.maxLength=128;const submit=fyEl('button','Create account');submit.type='submit';const status=fyEl('p');status.setAttribute('role','status');form.append(name,date,pass,submit,status);b.append(form);
 form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{const x=await fyAuthRequest('phase2/signup',{username:name.value.trim(),birthday:date.value,password:pass.value});pass.value='';d.close();await fyPhase2SignedIn(x.user,after);}catch(e){pass.value='';status.textContent=e.message;}finally{submit.disabled=false;}};});
}
function fyPhase2SMS(link=false,password='',remember=true,after=null){
 fyDrawer(link?'Link verified phone':'Sign in with SMS',(b,d)=>{const form=fyEl('form');form.className='auth-recovery-form';const phone=fyEl('input');phone.type='tel';phone.value='+359';phone.autocomplete='tel';phone.required=true;phone.setAttribute('aria-label','Phone');const code=fyEl('input');code.type='text';code.inputMode='numeric';code.autocomplete='one-time-code';code.placeholder='Verification code';code.hidden=true;code.disabled=true;const submit=fyEl('button','Send code');submit.type='submit';const status=fyEl('p');status.setAttribute('role','status');form.append(phone,code,submit,status);b.append(form);let requestId=null;
 form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{if(!requestId){const x=await fyAuthRequest('sms/start',{phone:phone.value,link,password,remember});password='';requestId=x.requestId;phone.readOnly=true;code.hidden=false;code.disabled=false;code.required=true;submit.textContent='Verify code';status.textContent='Code sent. Enter the code.';code.focus();return;}const x=await fyAuthRequest('sms/verify',{requestId,code:code.value});code.value='';d.close();if(x.linked){toast('Phone linked');return;}if(x.needsRegistration)return fyPhase2Signup(after);await fyPhase2SignedIn(x.user,after);}catch(e){status.textContent=e.message;if(requestId){requestId=null;phone.readOnly=false;code.hidden=true;code.disabled=true;code.required=false;code.value='';submit.textContent='Send new code';}}finally{submit.disabled=false;}};});
}
function fyPhase2ProviderButtons(container,caps,handler){
 container.replaceChildren();for(const name of Object.keys(fyPhase2Names)){if(!fyPhase2Available(caps,name))continue;const button=fyEl('button',fyPhase2Names[name],'auth-phase2-provider');button.type='button';button.dataset.provider=name;button.onclick=()=>handler(name,button);container.append(button);}
}
function fyPhase2Manage(){
 fyDrawer('Passkeys and sign-in methods',(b,d)=>{const status=fyEl('p','Loading methods...');status.setAttribute('role','status');b.append(status);const methods=fyEl('div',undefined,'auth-phase2-methods');b.append(methods);
 Promise.all([fyPhase2Capabilities(),fyAuthRequest('phase2/accounts')]).then(([caps,account])=>{if(!d.open)return;status.textContent='Add a sign-in method using your current password.';if(!fyPhase2Canonical()){status.textContent='Open https://liveover.net to manage passkeys or linked methods.';return;}
 const pass=fyEl('input');pass.type='password';pass.autocomplete='current-password';pass.placeholder='Current password';pass.className='auth-phase2-password';pass.setAttribute('aria-label','Current password');methods.append(pass);
 const providers=fyEl('div',undefined,'auth-phase2-providers');methods.append(providers);fyPhase2ProviderButtons(providers,caps,async(name,button)=>{if(!pass.value){status.textContent='Enter your current password.';pass.focus();return;}button.disabled=true;const password=pass.value;pass.value='';try{if(name==='passkey'){await fyPhase2Passkey(true,password);d.close();toast('Passkey added');return;}if(name==='sms'){d.close();fyPhase2SMS(true,password);return;}await fyPhase2OAuth(name,true,password);}catch(e){status.textContent=e.message;}finally{button.disabled=false;}});
 for(const name of account.providers||[])methods.append(fyEl('p','Linked: '+name));for(const key of account.passkeys||[]){const row=fyEl('div',undefined,'auth-phase2-key');row.append(fyEl('span','Passkey · '+new Date(key.createdAt).toLocaleDateString()));const remove=fyEl('button','Remove');remove.type='button';remove.onclick=async()=>{if(!pass.value){status.textContent='Enter current password to remove this passkey.';pass.focus();return;}remove.disabled=true;try{await fyAuthRequest('passkey/remove',{id:key.id,password:pass.value});pass.value='';row.remove();status.textContent='Passkey removed';}catch(e){status.textContent=e.message;}finally{remove.disabled=false;}};row.append(remove);methods.append(row);}
 }).catch(e=>status.textContent=e.message);});
}
function fyPhase2Return(){const url=new URL(location.href),state=url.searchParams.get('auth');if(!['signup','complete','linked','failed'].includes(state))return;url.searchParams.delete('auth');let prev='';try{prev=sessionStorage.getItem('lo_auth_return_hash')||'';sessionStorage.removeItem('lo_auth_return_hash');}catch{}if(/^#(?:feed\/(?:for-you|friends|following)|inbox|profile|shop)$/.test(prev))url.hash=prev;history.replaceState(null,'',url.pathname+url.search+url.hash);if(state==='signup')fyAuthRequest('phase2/pending').then(x=>{if(x.pending)fyPhase2Signup();else toast('Registration expired');}).catch(()=>toast('Registration unavailable'));else if(state==='failed')toast('Provider sign in could not be completed');else{fyAuthRequest('me').then(j=>{if(j.user){fyAcceptSession(j.user);fyAuthRefresh(()=>window.dispatchEvent(new Event('hashchange')));}}).catch(()=>{});toast(state==='linked'?'Sign-in method linked':'Signed in');}}

function fyMobileAuth(register=false,after=null,initial='',force=false){
 const prev=document.getElementById('lo-auth-mobile');if(prev?.open)return;
 const drawer=document.getElementById('lo-fy-drawer');if(drawer?.open)drawer.close();
 const invoker=document.activeElement,dlg=fyEl('dialog');dlg.id='lo-auth-mobile';dlg.className='lo-auth-phase1';if(!fyIsMobileAuth())dlg.classList.add('auth-desktop');
 dlg.innerHTML='<section class="lo-auth-stage"><button type="button" class="lo-auth-back" aria-label="Back"><span></span></button><button type="button" class="lo-auth-help" aria-label="Help"><span></span></button><div class="lo-auth-brand" aria-label="LIVE infinity OVER"><span>LIVE</span><svg width="35" height="35" viewBox="70 120 372 272" fill="none" aria-hidden="true"><path d="M256 256C195 170 146 170 114 206c-47 55-1 130 58 110 33-11 60-43 84-60 61-86 110-86 142-50 47 55 1 130-58 110-33-11-60-43-84-60Z" stroke="#26C6BC" stroke-width="28" stroke-linejoin="round" stroke-linecap="round"/></svg><span>OVER</span></div><form class="lo-auth-fields" autocomplete="on"><h2 class="auth-title"></h2><div class="auth-remembered"></div><label class="auth-label">Username / Email / Phone<input type="text" name="username" aria-label="Username / Email / Phone" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="254"></label><label class="auth-label" data-auth-field="birthday">Birthday<input type="date" name="birthday" aria-label="Birthday" autocomplete="bday"></label><label class="auth-label" data-auth-field="email">Email (optional)<input type="email" name="email" autocomplete="email" maxlength="254"></label><label class="auth-label" data-auth-field="phone">Phone (optional, +country code)<input type="tel" name="phone" autocomplete="tel" maxlength="24"></label><label class="auth-label" data-auth-field="code">Recovery code<input type="text" name="code" autocomplete="off" autocapitalize="none" maxlength="35"></label><div class="auth-password" data-auth-field="password"><label class="auth-label">Password<input type="password" name="password" aria-label="Password" maxlength="128" autocomplete="current-password"></label><button type="button" class="auth-show">Show</button></div><label class="auth-check" data-auth-field="remember"><input type="checkbox" name="remember"> Remember login</label><button type="submit" class="lo-auth-primary">Continue</button><button type="button" class="auth-forgot">Forgot password?</button><button type="button" class="lo-auth-switch"></button><p class="lo-auth-error" role="status" aria-live="polite"></p></form></section>';
 document.body.append(dlg);const form=dlg.querySelector('form'),user=form.elements.username,pass=form.elements.password,primary=form.querySelector('.lo-auth-primary'),status=dlg.querySelector('.lo-auth-error'),sw=dlg.querySelector('.lo-auth-switch'),back=dlg.querySelector('.lo-auth-back'),forgot=dlg.querySelector('.auth-forgot'),show=dlg.querySelector('.auth-show'),remember=form.elements.remember,remembered=dlg.querySelector('.auth-remembered');let mode=register?'register':'login',step=0,busy=false,phase=false,caps={};const providerBox=fyEl('div',undefined,'auth-phase2-providers');forgot.before(providerBox);let passkeyReady=null,passkeyPriming=false,passkeyTimer=null;
 const syncPasskeyButton=()=>{const b=providerBox.querySelector('[data-provider=passkey]');if(b)b.disabled=busy||passkeyPriming;};
 const primePasskey=()=>{
  if(!dlg.isConnected||!dlg.open||mode!=='login'||step!==0||!fyPhase2Available(caps,'passkey')||passkeyPriming)return;
  if(passkeyReady&&Date.now()<passkeyReady.expires)return;
  passkeyReady=null;passkeyPriming=true;syncPasskeyButton();const saved=remember.checked;
  fyAuthRequest('passkey/login/options',{remember:saved}).then(begin=>{
   if(!dlg.isConnected||!dlg.open)return;passkeyReady=fyPhase2PrepareLogin(begin,saved);
   clearTimeout(passkeyTimer);passkeyTimer=setTimeout(()=>{passkeyReady=null;primePasskey();},240000);
  }).catch(e=>{if(dlg.isConnected&&!status.textContent)status.textContent=fyPhase2PasskeyError(e);}).finally(()=>{passkeyPriming=false;syncPasskeyButton();});
 };
 const chooseProvider=async(name,button)=>{
  if(busy)return;
  if(name==='passkey'&&(!passkeyReady||Date.now()>=passkeyReady.expires)){primePasskey();status.textContent='Подготвям Passkey. Натисни отново след подготовката.';return;}
  busy=true;button.disabled=true;
  try{
   if(name==='passkey'){
    const prepared=passkeyReady;passkeyReady=null;clearTimeout(passkeyTimer);
    const j=await fyPhase2LoginPrepared(prepared);
    fyRememberAccount(j.user.username,prepared.remember);busy=false;await fyPhase2SignedIn(j.user,after);
   }else if(name==='sms'){fyPhase2SMS(false,'',remember.checked,after);}
   else await fyPhase2OAuth(name,false,'',remember.checked);
  }catch(e){if(dlg.isConnected)status.textContent=name==='passkey'?fyPhase2PasskeyError(e):String(e.message||'Sign in failed');}
  finally{busy=false;button.disabled=false;if(name==='passkey'&&dlg.isConnected){syncPasskeyButton();primePasskey();}}
 };
 user.value=initial;remember.checked=fyRemembered().includes(initial);
 const field=(n,on)=>{const container=form.querySelector('[data-auth-field="'+n+'"]');container.hidden=!on;const input=form.elements[n];if(input)input.disabled=!on;};
 const refreshSaved=()=>{remembered.replaceChildren();if(mode!=='login'||step!==0)return;for(const name of fyRemembered()){const line=fyEl('div',undefined,'auth-saved-row');const choose=fyEl('button','@'+name);choose.type='button';choose.onclick=()=>{user.value=name;remember.checked=true;user.focus()};const remove=fyEl('button','Remove');remove.type='button';remove.setAttribute('aria-label','Remove @'+name);remove.onclick=()=>{fyRememberAccount(name,false);if(user.value===name){user.value='';remember.checked=false;}refreshSaved()};line.append(choose,remove);remembered.append(line)}};
 const update=()=>{const reg=mode==='register',reset=mode==='reset';dlg.setAttribute('aria-label',reg?'Create account':reset?'Forgot password':'Log in');dlg.querySelector('.auth-title').textContent=reg?'Create an account':reset?'Reset password':'Log in';user.closest('label').hidden=mode!=='reset'&&step>0;user.required=!user.closest('label').hidden;user.disabled=false;user.setAttribute('aria-label',reg?'Username':'Username / Email / Phone');user.placeholder=reg?'Username':'Username / Email / Phone';field('birthday',reg&&step===1);field('email',reg&&step===1&&phase);field('phone',reg&&step===1&&phase);field('code',reset);field('password',reset||step===1);field('remember',!reset&&step===1);form.elements.birthday.required=reg&&step===1;form.elements.code.required=reset;pass.required=reset||step===1;pass.minLength=reg||reset?10:1;pass.autocomplete=reg||reset?'new-password':'current-password';primary.textContent=reset?'Reset password':step===0?'Continue':reg?'Create account':'Log in';forgot.hidden=mode!=='login';forgot.disabled=!phase;sw.textContent=mode==='login'?'Create an account':'Back to log in';refreshSaved();if(step===0&&(mode==='login'||mode==='register')){fyPhase2ProviderButtons(providerBox,mode==='register'?{...caps,passkey:false}:caps,chooseProvider);if(mode==='login'){syncPasskeyButton();primePasskey();}}else providerBox.replaceChildren();};
 const viewport=window.visualViewport,resize=()=>{if(viewport){dlg.style.setProperty('--auth-vh',viewport.height+'px');dlg.style.setProperty('--auth-off',viewport.offsetTop+'px');}};
 function clearSecrets(){pass.value='';pass.type='password';show.textContent='Show';form.elements.code.value='';}
 dlg.addEventListener('cancel',e=>{if(busy)e.preventDefault()});dlg.addEventListener('close',()=>{clearTimeout(passkeyTimer);passkeyReady=null;clearSecrets();viewport?.removeEventListener('resize',resize);viewport?.removeEventListener('scroll',resize);dlg.remove();if(invoker?.isConnected)invoker.focus({preventScroll:true});},{once:true});
 back.onclick=()=>{if(busy)return;if(mode==='reset'){clearSecrets();mode='login';step=0;update();return;}if(step){clearSecrets();step=0;update();user.focus();}else dlg.close()};
 sw.onclick=()=>{if(busy)return;clearSecrets();mode=mode==='login'?'register':'login';step=0;status.textContent='';update();user.focus()};
 forgot.onclick=()=>{if(!phase||busy)return;clearSecrets();mode='reset';step=0;update();status.textContent='Use a previously saved recovery code. Email/SMS recovery is not connected.';user.focus()};
 show.onclick=()=>{pass.type=pass.type==='password'?'text':'password';show.textContent=pass.type==='password'?'Show':'Hide';};
 dlg.querySelector('.lo-auth-help').onclick=()=>{status.textContent=phase?'Sign in with your password or a connected sign-in method. Password recovery uses saved recovery codes. Email or SMS verification requires a connected provider.':'The new server authentication routes are not active yet. Existing username login is available.';};
 form.onsubmit=async e=>{e.preventDefault();if(busy)return;const id=user.value.trim();if(mode==='register'?!/^[a-z0-9_.]{3,24}$/i.test(id)||fyDemo(id):!fyAuthIdentifier(id)){status.textContent='Enter a valid '+(mode==='register'?'username.':'username, email or international phone.');return;}
 if(!phase&&(mode==='reset'||!(/^[a-z0-9_.]{3,24}$/i.test(id)))){status.textContent='This method requires the new authentication backend.';return;}
 if(mode!=='reset'&&step===0){step=1;status.textContent='';update();(mode==='register'?form.elements.birthday:pass).focus();return;}
 if(!form.reportValidity())return;if(mode==='register'&&!phase){status.textContent='Registration with server birthday validation is awaiting backend activation.';return;}
 busy=true;primary.disabled=back.disabled=sw.disabled=true;status.textContent='Please wait.';
 try{const data={username:id,identifier:id,password:pass.value,remember:remember.checked};if(mode==='register'){data.birthday=form.elements.birthday.value;data.email=form.elements.email.value;data.phone=form.elements.phone.value;}
 if(mode==='reset'){data.code=form.elements.code.value;await fyAuthRequest('recovery/reset',data);fyAcceptSession(null);clearSecrets();mode='login';step=0;update();status.textContent='Password reset. Log in with your new password.';return;}
 const result=await fyAuthRequest(mode,data);if(!result.user)throw Error('No authenticated account returned');fyRememberAccount(result.user.username,remember.checked);fyAcceptSession(result.user);clearSecrets();busy=false;dlg.close();await fyAuthRefresh(after);toast('Signed in');
 }catch(ex){clearSecrets();status.textContent=String(ex.message||'Sign in failed');}finally{busy=false;primary.disabled=back.disabled=sw.disabled=false;}};
 form.elements.birthday.max=new Date().toISOString().slice(0,10);update();dlg.showModal();resize();viewport?.addEventListener('resize',resize);viewport?.addEventListener('scroll',resize);const initialFocus=dlg.querySelector('.auth-title');initialFocus.tabIndex=-1;initialFocus.style.outline='none';initialFocus.focus({preventScroll:true});
 fyPhase2Capabilities().then(c=>{if(dlg.isConnected){caps=c||{};update();}});fyAuthRequest('me').then(j=>{if(!dlg.isConnected)return;phase=j.authPhase===1;fyAuthAvailable=true;update();if(!phase)status.textContent='New authentication backend not active; username login is available.';}).catch(()=>{if(dlg.isConnected)status.textContent='Authentication service unavailable. Try again.';});
}
function fyAuthDrawer(register=false,after=null){
 if(!fySession)return fyMobileAuth(register,after);
 fyDrawer('@'+fySession.username,(b,d)=>{
 b.append(fyEl('p','Signed in'));
 fyPhase2Capabilities().then(c=>{if(d.open&&fyPhase2Canonical()&&Object.values(c).some(x=>x===true))fyButton(b,'Passkeys and sign-in methods',()=>{d.close();fyPhase2Manage()});});
 fyButton(b,'Switch account',()=>{d.close();fyMobileAuth(false,after,'',true)});
 fyButton(b,'Recovery codes',()=>{d.close();fyDrawer('Recovery codes',(body,dialog)=>{body.append(fyEl('p','Generate new one-time codes with your current password. Save them privately; old codes will stop working.'));const form=fyEl('form');form.className='auth-recovery-form';const pass=fyEl('input');pass.type='password';pass.autocomplete='current-password';pass.placeholder='Current password';pass.required=true;const submit=fyEl('button','Generate codes');submit.type='submit';const status=fyEl('p');status.setAttribute('role','status');form.append(pass,submit,status);body.append(form);form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{const j=await fyAuthRequest('recovery/generate',{password:pass.value});pass.value='';form.replaceChildren(fyEl('p','Store these recovery codes privately. They will only be shown now.'));for(const code of j.codes||[])form.append(fyEl('code',code));}catch(e){pass.value='';status.textContent=e.message;}finally{submit.disabled=false;}}})});
 fyButton(b,'Sign out',async()=>{try{await fyAuthRequest('logout',{});fyAcceptSession(null);d.close();++fyLoadSeq;if(window.__loAfterSignOut)window.__loAfterSignOut();else{await loadFeed('for-you');window.__loLegacyInboxRefresh?.();}}catch{toast('Sign out failed');}});
 });
}

function fyInboxState(list,state,message,action){
 list.replaceChildren();list.dataset.inboxState=state;list.setAttribute('aria-busy',String(state==='loading'));
 const box=fyEl('div',undefined,'lo-inbox-state');const text=fyEl('p',message);text.setAttribute('role','status');box.append(text);
 if(action){const b=fyEl('button',state==='guest'?'Sign in / Register':'Retry','lo-in-auth');b.type='button';b.onclick=action;box.append(b);}list.append(box);
}
async function fyAction(p,type,extra={}){
 if(!fyAuthAvailable){toast('Secure backend is not active yet');return null;}
 if(!fySession){fyAuthDrawer();return null;}
 const key=type+':'+(p?.id||extra.target||'')+':'+(extra.commentId||extra.collectionId||'');if(fyBusy.has(key))return null;fyBusy.add(key);
 try{const r=await fetch('/api/action',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({type,...(p?{postId:p.id}:{}),...extra})});const j=await r.json();if(r.status===401){fyAcceptSession(null);fyAuthDrawer();return null;}if(!r.ok||!j.ok)throw Error(j.error||'Action failed');
 if(p){for(const k of ['likes','liked','saves','saved','shares','comments','commentsCount','following'])if(k in j)p[k]=j[k];const all=fyAllPosts.find(x=>x.id===p.id);if(all&&all!==p)for(const k of ['likes','liked','saves','saved','shares','comments','commentsCount','following'])if(k in j)all[k]=j[k];}
 if(Array.isArray(j.collections))fySession.collections=j.collections;if(Array.isArray(j.following)){fySession.following=j.following;const u=fyPublicUsers.get(fySession.username);if(u)u.following=j.following;const target=fyPublicUsers.get(fyName(extra.target));if(target){if(j.on&&!target.followers.includes(fySession.id))target.followers.push(fySession.id);if(!j.on)target.followers=target.followers.filter(x=>x!==fySession.id);}}
 syncUI();return j;
 }catch(e){toast(String(e.message||'Action failed'));return null;}finally{fyBusy.delete(key);}
}
function fyCollections(post){if(!fySession){fyAuthDrawer();return;}fyDrawer('Favorites and collections',(b,d)=>{for(const col of fySession.collections||[]){const on=(col.postIds||[]).includes(post.id);fyButton(b,(on?'✓ ':'')+col.name,async()=>{if(await fyAction(post,'collection-item',{collectionId:col.id,on:!on})){d.close();fyCollections(post);}});}const inp=fyEl('input');inp.placeholder='Collection name';inp.maxLength=60;inp.style.cssText='min-height:44px;padding:8px;background:#222;color:white;border:1px solid #555;font-size:16px';b.append(inp);fyButton(b,'Create collection',async()=>{const name=inp.value.trim();if(name&&await fyAction(post,'collection-create',{name})){d.close();fyCollections(post);}});fyButton(b,'All Favorites',()=>{d.close();fyFavorites();});});}
async function fyFavorites(){if(!fySession){fyAuthDrawer();return;}try{const r=await fetch('/api/feed?tab=favorites',{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw Error();const d=await r.json();fyDrawer('Favorites',(body,dialog)=>{for(const p of d.posts||[])fyButton(body,p.caption||p.sound||'View post',()=>{dialog.close();fyGo(p.id);});if(!(d.posts||[]).length)body.append(fyEl('p','No saved publications'));});}catch{toast('Favorites unavailable');}}
function fyCaption(cap,text){cap.replaceChildren();let start=0;for(const m of text.matchAll(/#[\p{L}\p{N}_]+/gu)){cap.append(document.createTextNode(text.slice(start,m.index)));const b=fyEl('button',m[0]);b.type='button';b.style.cssText='display:inline;font-weight:700;color:inherit';b.onclick=e=>{e.stopPropagation();$('#search-overlay').classList.add('open');$('#search-input').value=m[0];doSearch();};cap.append(b);start=m.index+m[0].length;}cap.append(document.createTextNode(text.slice(start)));}

let fyAllPosts=[],fyLoadSeq=0,fySpeed=1,fyMuted=true,fySort='newest',fyHidden=new Set();
try{const p=JSON.parse(localStorage.getItem('lo-for-you-device-prefs')||'{}');fySpeed=[0.5,1,1.5,2].includes(p.speed)?p.speed:1;fyMuted=p.muted!==false;fyHidden=new Set(Array.isArray(p.hidden)?p.hidden:[]);}catch{}
const fyName=u=>String(u||'').replace(/^@/,'');
const fyDemo=u=>/^@?(test\d+|demo(?:[-_.]?\d+)?)$/i.test(String(u||''));
function fyMedia(v){try{const u=new URL(String(v||''),location.origin);return v&&u.origin===location.origin&&['http:','https:'].includes(u.protocol)?u.href:'';}catch{return '';}}
function fyAccount(){return fySession;}
function fyPrefs(){try{localStorage.setItem('lo-for-you-device-prefs',JSON.stringify({speed:fySpeed,muted:fyMuted,hidden:[...fyHidden]}));}catch{}}
function fyUnavailable(){fyAuthDrawer();}
function fyVideo(){return feedEl.querySelector('.post[data-index="'+currentIndex+'"] video');}
function fyEmpty(message){const el=document.getElementById('empty');el.replaceChildren(fyEl('span',message));el.style.flexDirection='column';el.style.gap='16px';if(fyAuthAvailable){const b=fyEl('button',fySession?'Create publication':'Sign in / Register');b.type='button';b.style.cssText='min-height:44px;padding:8px 18px;background:var(--lo-premium-accent,#26C6BC);color:var(--lo-premium-accent-text,#00282A);border-radius:10px;font-weight:700';b.onclick=()=>fySession?$('#plus-btn').click():fyAuthDrawer();el.append(b);if(fySession){const f=fyEl('button','Favorites');f.type='button';f.style.cssText='min-height:44px;color:var(--lo-premium-accent,#26C6BC)';f.onclick=fyFavorites;el.append(f);}}}
function fyEl(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
function fyDrawer(title,build){let d=document.getElementById('lo-fy-drawer');if(!d){d=fyEl('dialog');d.id='lo-fy-drawer';document.body.appendChild(d);}d.replaceChildren();d.setAttribute('aria-label',title);const hd=fyEl('header'),x=fyEl('button','×');x.type='button';x.setAttribute('aria-label','Close');x.onclick=()=>d.close();hd.append(fyEl('strong',title),x);const b=fyEl('div',undefined,'fy-drawer-body');d.append(hd,b);build(b,d);if(!d.open)d.showModal();}
function fyButton(b,label,action,disabled=false){const e=fyEl('button',label,'fy-drawer-action');e.type='button';e.disabled=disabled;e.onclick=action;b.append(e);return e;}
function fyGo(id){$('#search-overlay').classList.remove('open');if(currentTab!=='for-you'){document.querySelectorAll('#tabs .tab').forEach(t=>t.classList.toggle('active',t.dataset.tab==='for-you'));loadFeed('for-you',id);}else{let idx=posts.findIndex(p=>p.id===id);if(idx<0){loadFeed('for-you',id);return;}if(idx>=0){feedEl.querySelector('.post[data-index="'+idx+'"]')?.scrollIntoView({block:'start'});setCurrent(idx);}}}
function fyProfile(user){const u=fyName(user),profile=fyPublicUsers.get(u);if(!u||fyDemo(u))return;fyDrawer('@'+u,(b,d)=>{if(profile){const a=fyEl('div',u.slice(0,1).toUpperCase(),'fy-profile-avatar');if(profile.avatar){const im=fyEl('img');im.alt='';im.onerror=()=>a.replaceChildren(document.createTextNode(u.slice(0,1).toUpperCase()));im.src=profile.avatar;a.replaceChildren(im);}b.append(a,fyEl('h3',profile.displayName||'@'+u),fyEl('p',profile.followers.length+' Followers · '+profile.following.length+' Following'));if(profile.bio)b.append(fyEl('p',profile.bio));}if(u!==fySession?.username){const on=!!fySession?.following?.includes(u);fyButton(b,on?'Unfollow':'Follow',async()=>{if(await fyAction(null,'follow',{target:u,on:!on})){d.close();fyProfile(u);}});}const pp=fyAllPosts.filter(p=>p.username===u);b.append(fyEl('h3','Posts ('+pp.length+')'));for(const p of pp)fyButton(b,p.caption||p.sound||'View post',()=>{d.close();fyGo(p.id)});if(!pp.length)b.append(fyEl('p','No published posts'));});}
function fySound(p){if(!p||!p.sound){toast('No sound information');return;}fyDrawer(p.sound,(b,d)=>{const v=fyVideo();if(v)fyButton(b,v.muted?'Unmute':'Mute',()=>{fyMuted=!v.muted;v.muted=fyMuted;fyPrefs();d.close()});for(const x of fyAllPosts.filter(x=>x.sound===p.sound))fyButton(b,x.caption||'View post',()=>{d.close();fyGo(x.id)});});}
function fyOptions(p){if(!p)return;fyDrawer('Video options',(b,d)=>{const v=fyVideo();for(const speed of [0.5,1,1.5,2])fyButton(b,(fySpeed===speed?'✓ ':'')+'Playback speed '+speed+'×',()=>{fySpeed=speed;if(v)v.playbackRate=speed;fyPrefs();d.close()},!v);fyButton(b,fyMuted?'Unmute':'Mute',()=>{fyMuted=!fyMuted;feedEl.querySelectorAll('video').forEach(x=>x.muted=fyMuted);fyPrefs();d.close()},!v);fyButton(b,'Hide on this device',()=>{fyHidden.add(p.id);fyPrefs();d.close();posts=posts.filter(x=>x.id!==p.id);renderFeed();toast('Hidden on this device');});fyButton(b,'Clear display',()=>{d.close();document.body.classList.add('fy-clear');});fyButton(b,'Report — server endpoint unavailable',()=>{},true);fyButton(b,'Captions — no track provided',()=>{},true);fyButton(b,'Favorites and collections',()=>{d.close();fyCollections(p);});});}
function fyStyles(){if(document.getElementById('lo-fy-scoped-style'))return;const st=fyEl('style');st.id='lo-fy-scoped-style';st.textContent='#lo-fy-drawer{position:fixed;inset:auto 0 0;margin:0 auto;width:min(100%,393px);max-width:100%;max-height:72dvh;background:#161618;color:#fff;border:0;border-radius:16px 16px 0 0;padding:0 12px calc(10px + env(safe-area-inset-bottom,0px));overflow:auto}#lo-fy-drawer::backdrop{background:rgba(0,0,0,.4)}#lo-fy-drawer header{display:flex;align-items:center;justify-content:space-between;min-height:50px;border-bottom:1px solid #333}#lo-fy-drawer header button{width:44px;height:44px;font-size:26px}#lo-fy-drawer .fy-drawer-body{padding:10px 0;display:grid;gap:6px}#lo-fy-drawer .fy-drawer-action{min-height:44px;padding:8px;text-align:left;border-bottom:1px solid #333}#lo-fy-drawer button:disabled{opacity:.5}#lo-fy-drawer .fy-profile-avatar{height:64px;width:64px;background:#1f5669;border-radius:50%;display:grid;place-items:center;overflow:hidden;font-size:26px}#lo-fy-drawer .fy-profile-avatar img{width:100%;height:100%;object-fit:cover}#feed .fy-seek{position:absolute;left:8px;right:8px;bottom:calc(67px + env(safe-area-inset-bottom,0px));height:18px;width:calc(100% - 16px);z-index:24;accent-color:#00F2EA;margin:0;touch-action:none}#feed .fy-textpost{position:absolute;inset:30% 16% auto 5%;font-size:24px;line-height:1.35;overflow-wrap:anywhere;white-space:pre-wrap}#post-caption.fy-expanded{-webkit-line-clamp:unset;max-height:160px;overflow:auto}body.fy-clear #topbar,body.fy-clear #rail,body.fy-clear #post-info,body.fy-clear #comment-bar{visibility:hidden!important}#fy-clear-exit{display:none;position:fixed;top:calc(8px + env(safe-area-inset-top,0px));right:max(12px,calc(50% - 184px));z-index:125;min-height:44px;padding:8px;border-radius:8px;background:#161618;color:#fff}body.fy-clear #fy-clear-exit{display:block}#comment-bar:has(#comment-input[readonly]){backdrop-filter:none;-webkit-backdrop-filter:none}#search-overlay.open{z-index:145!important}#search-overlay.open #search-back,#search-overlay.open #search-go{min-height:44px}#comments-sheet.open{z-index:145!important}#comments-sheet.open .sheet-body{overscroll-behavior:contain}';document.head.append(st);const exit=fyEl('button','Exit clear display');exit.id='fy-clear-exit';exit.type='button';exit.onclick=()=>document.body.classList.remove('fy-clear');document.body.append(exit);$('#bottom-nav').addEventListener('click',()=>document.body.classList.remove('fy-clear'),true);}
function currentPost(){ return posts[currentIndex] || null; }

function postElement(p,i){
const el=fyEl('article',undefined,'post');el.dataset.index=i;let v=null;
if(p.type==='photo'&&p.src){const img=fyEl('img',undefined,'media');img.src=p.src;img.alt='';el.append(img);}
else if(p.src){v=fyEl('video');v.src=p.src;v.loop=true;v.muted=fyMuted;v.playsInline=true;v.playbackRate=fySpeed;v.preload='metadata';if(p.poster)v.poster=p.poster;el.append(v);}
else {el.append(fyEl('div',p.caption||'','fy-textpost'));}
el.append(fyEl('div',undefined,'shade-top'),fyEl('div',undefined,'shade-bottom'));
if(v){const seek=fyEl('input',undefined,'fy-seek');seek.type='range';seek.min='0';seek.max='1000';seek.value='0';seek.setAttribute('aria-label','Seek video');seek.disabled=true;el.append(seek);v.addEventListener('loadedmetadata',()=>seek.disabled=!Number.isFinite(v.duration)||v.duration<=0);v.addEventListener('timeupdate',()=>{if(Number.isFinite(v.duration)&&v.duration>0&&document.activeElement!==seek)seek.value=String(Math.round(v.currentTime/v.duration*1000));});seek.addEventListener('input',()=>{if(Number.isFinite(v.duration)&&v.duration>0)v.currentTime=Number(seek.value)/1000*v.duration;});for(const name of ['pointerdown','pointerup','click'])seek.addEventListener(name,e=>e.stopPropagation());v.addEventListener('error',()=>{if(!el.querySelector('.fy-media-error')){const msg=fyEl('p','Video cannot be played','fy-media-error');msg.style.cssText='position:absolute;top:45%;left:10%;right:10%;text-align:center;z-index:2';el.append(msg);}});}
let timer=0,pressed=false,lastTap=0,origin=null;const cancel=()=>{clearTimeout(timer);timer=0;};
el.addEventListener('pointerdown',e=>{origin=[e.clientX,e.clientY];pressed=false;cancel();timer=setTimeout(()=>{pressed=true;fyOptions(p)},560);});el.addEventListener('pointermove',e=>{if(origin&&Math.hypot(e.clientX-origin[0],e.clientY-origin[1])>9){cancel();origin=null;}});el.addEventListener('pointercancel',()=>{cancel();origin=null;});el.addEventListener('contextmenu',e=>{e.preventDefault();cancel();pressed=true;fyOptions(p);});el.addEventListener('pointerup',()=>{cancel();if(pressed||!origin){origin=null;return;}origin=null;const now=Date.now();if(now-lastTap<300){lastTap=0;if(!p.liked)fyAction(p,'like',{on:true});return;}lastTap=now;setTimeout(()=>{if(lastTap===now){lastTap=0;if(v){v.paused?v.play().catch(()=>{}):v.pause();syncDisc();}}},305);});return el;
}
function burst(el, x, y){
  const b = document.createElement("div");
  b.className = "heart-burst go";
  b.style.left = x + "px"; b.style.top = y + "px";
  b.innerHTML = '<svg width="96" height="92" viewBox="0 0 24 23" fill="currentColor"><path d="M12 21.4S2.6 15.5 2.6 8.9C2.6 5.5 5.1 3 8.1 3c1.7 0 3.2.85 3.9 2.1C12.7 3.85 14.2 3 15.9 3c3 0 5.5 2.5 5.5 5.9 0 6.6-9.4 12.5-9.4 12.5Z"/></svg>';
  el.appendChild(b);
  setTimeout(()=>b.remove(), 760);
}

const io = new IntersectionObserver(entries => {
  for(const en of entries){
    const v = en.target.querySelector("video");
    if(en.intersectionRatio >= 0.65){
      setCurrent(Number(en.target.dataset.index));
      if(v) v.play().catch(()=>{});
    }else if(v){ v.pause(); }
  }
  syncDisc();
}, { root: feedEl, threshold: [0, .65, 1] });

function renderFeed(){
  feedEl.querySelectorAll(".post").forEach(el => { io.unobserve(el); el.remove(); });
  posts.forEach((p,i)=>{
    const el = postElement(p,i);
    feedEl.appendChild(el);
    io.observe(el);
  });
  feedEl.classList.toggle("empty", posts.length === 0);
  currentIndex = posts.length ? 0 : -1;
  feedEl.scrollTop = 0;
  syncUI();
  const first = feedEl.querySelector(".post video");
  if(first) first.play().catch(()=>{});
}
function setCurrent(i){
  if(i === currentIndex) return;
  currentIndex = i;
  syncUI();
}
function syncDisc(){
  const el = feedEl.querySelector('.post[data-index="' + currentIndex + '"] video');
  $("#sound-disc").classList.toggle("paused", !el || el.paused);
}
function syncUI(){const p=currentPost(),info=$('#post-info'),av=$('#avatar'),disc=$('#sound-disc');info.hidden=!p;$('#rail').style.setProperty('visibility',p?'visible':'hidden','important');$('#comment-bar').style.setProperty('visibility',p?'visible':'hidden','important');$('#comment-input').readOnly=!fySession||!p||p.commentsEnabled===false;$('#comment-input').placeholder=!p?'No publication':p.commentsEnabled===false?'Comments are disabled':fySession?'Comment...':'Sign in to comment';$('#comment-emoji').disabled=!fySession||!p||p.commentsEnabled===false;$('#comment-send').disabled=!fySession||!p||p.commentsEnabled===false;if(p){$('#post-user').textContent=p.username?'@'+p.username:'';const cap=$('#post-caption');fyCaption(cap,p.type==='text'?'':(p.caption||''));cap.classList.remove('fy-expanded');cap.setAttribute('role','button');cap.tabIndex=0;$('#post-sound').hidden=!p.sound;$('#post-sound-name').textContent=p.sound||'';av.replaceChildren();if(p.avatar){const im=fyEl('img');im.src=p.avatar;im.alt='';av.append(im);}else av.textContent=p.username.slice(0,1).toUpperCase();disc.querySelectorAll('img').forEach(n=>n.remove());if(p.avatar){const im=fyEl('img');im.src=p.avatar;im.alt='';disc.append(im);}}const numbers={'#like-count':p?.likes,'#comments-count':p?.commentsCount,'#bookmark-count':p?.saves,'#share-count':p?.shares};for(const [sel,num]of Object.entries(numbers))$(sel).textContent=p&&Number.isFinite(Number(num))?fmt(Number(num)):'';$('#like-btn').classList.toggle('liked',!!p?.liked);$('#bookmark-btn').classList.toggle('saved',!!p?.saved);$('#like-btn').setAttribute('aria-pressed',String(!!p?.liked));$('#bookmark-btn').setAttribute('aria-pressed',String(!!p?.saved));const account=fyAccount(),following=!!(p&&account?.following.includes(p.username));$('#follow-btn').classList.toggle('following',following);$('#follow-icon').innerHTML=following?'<path d="m4.5 12.5 5 5L19.5 7" stroke="#00F2EA"/>':'<path d="M12 4v16M4 12h16"/>';for(const id of ['#like-btn','#bookmark-btn','#follow-btn'])$(id).setAttribute('aria-disabled',String(!p));syncDisc();}
async function loadFeed(tab,scrollToId){
const seq=++fyLoadSeq;currentTab=tab;fyStyles();
try{const r=await fetch('/api/feed?tab='+encodeURIComponent(tab),{headers:{Accept:'application/json'},cache:'no-store'});if(!r.ok)throw Error('Feed '+r.status);const d=await r.json();if(seq!==fyLoadSeq)return;fyAuthAvailable=Object.prototype.hasOwnProperty.call(d,'me');if(fyAuthAvailable){const before=fySession?.id;fyAcceptSession(d.me);if(before!==fySession?.id)queueMicrotask(()=>{window.__loRefreshOutsideRoute?.();window.__loLegacyInboxRefresh?.();});}fyPublicUsers.clear();
for(const u of (Array.isArray(d.users)?d.users:[])){const name=fyName(u.username||u.id);if(!name||fyDemo(name))continue;fyPublicUsers.set(name,{username:name,displayName:String(u.displayName||name),avatar:fyMedia(u.avatar),bio:String(u.bio||''),following:(Array.isArray(u.following)?u.following:[]).map(fyName).filter(x=>!fyDemo(x)),followers:(Array.isArray(u.followers)?u.followers:[]).map(fyName).filter(x=>!fyDemo(x))});}
const all=Array.isArray(d)?d:(Array.isArray(d.posts)?d.posts:[]);fyAllPosts=all.filter(p=>p&&p.id&&!fyDemo(p.username||p.author)).map(p=>{const name=fyName(p.username||p.author),profile=fyPublicUsers.get(name);return {id:String(p.id),username:name,type:p.type||'text',caption:String(p.caption||''),sound:String(p.sound||''),src:fyMedia(p.src),poster:fyMedia(p.poster),avatar:profile?.avatar||fyMedia(p.avatar),likes:Number(p.likes||0),commentsCount:Number(p.commentsCount??(p.comments?.length||0)),comments:Array.isArray(p.comments)?p.comments.filter(c=>c&&!fyDemo(c.user||c.username)):[],saves:Number(p.saves||0),shares:Number(p.shares||0),liked:!!p.liked,saved:!!p.saved,following:!!p.following,commentsEnabled:p.commentsEnabled!==false}});
const account=fyAccount();posts=fyAllPosts.filter(p=>!fyHidden.has(p.id));if(tab==='following'||tab==='friends'){posts=account?posts.filter(p=>account.following.includes(p.username)&&(tab!=='friends'||account.followers.includes(p.username))):[];}fyEmpty((tab==='following'||tab==='friends')&&!account?'No selected real account':'No published content');renderFeed();
const selected=scrollToId||new URLSearchParams(location.search).get('post');if(selected){const n=posts.findIndex(p=>p.id===selected);if(n>=0){feedEl.querySelector('.post[data-index="'+n+'"]')?.scrollIntoView({block:'start'});setCurrent(n);}}
}catch(e){if(seq!==fyLoadSeq)return;posts=[];fyAllPosts=[];fyPublicUsers.clear();fyEmpty('Feed temporarily unavailable');renderFeed();}}
const fyCommunity=document.querySelector('#tabs .tab[data-tab="community"]');if(fyCommunity){fyCommunity.dataset.tab='friends';fyCommunity.textContent='Friends';}
/* Tabs */
document.querySelectorAll(".tab").forEach(t=>{
  t.addEventListener("click", ()=>{
    document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active", x === t));
    t.scrollIntoView({ behavior:"smooth", inline:"center", block:"nearest" });
    loadFeed(t.dataset.tab);
  });
});

/* Rail actions — real counts, no anonymous writes */
function toggleLike(){const p=currentPost();if(p)fyAction(p,'like',{on:!p.liked});}
$('#like-btn').addEventListener('click',toggleLike);
$('#bookmark-btn').addEventListener('click',async()=>{const p=currentPost();if(p){const r=await fyAction(p,'save',{on:!p.saved});if(r)toast(r.saved?'Saved to Favorites':'Removed from Favorites');}});
$('#follow-btn').addEventListener('click',()=>{const p=currentPost();if(p)fyAction(null,'follow',{target:p.username,on:!fySession?.following?.includes(p.username)});});
$('#avatar').addEventListener('click',()=>{const p=currentPost();if(p)fyProfile(p.username);});
$('#post-user').addEventListener('click',()=>{const p=currentPost();if(p)fyProfile(p.username);});
$('#post-caption').addEventListener('click',()=>$('#post-caption').classList.toggle('fy-expanded'));
$('#post-caption').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('#post-caption').classList.toggle('fy-expanded');}});
$('#share-btn').addEventListener('click',async()=>{const p=currentPost();if(!p)return;const u=new URL('/',location.origin);u.searchParams.set('post',p.id);try{if(navigator.share){await navigator.share({title:'LIVE OVER',url:u.href});}else if(navigator.clipboard){await navigator.clipboard.writeText(u.href);toast('Link copied');}else{toast('Sharing is unavailable');return;}if(fySession)await fyAction(p,'share');}catch(e){if(e.name!=='AbortError')toast('Sharing is unavailable');}});
$('#sound-disc').addEventListener('click',()=>fySound(currentPost()));$('#post-sound').addEventListener('click',()=>fySound(currentPost()));
/* Comments */
function openSheet(id){ $(id).classList.add("open"); }
function closeSheets(){ document.querySelectorAll(".sheet-wrap.open").forEach(s=>s.classList.remove("open")); }
document.querySelectorAll("[data-close]").forEach(el=>el.addEventListener("click", closeSheets));

function renderComments(){const p=currentPost(),list=$('#comments-list');list.replaceChildren();$('#comments-title').textContent='Comments'+(p?' · '+fmt(p.commentsCount):'');if(!p){list.append(fyEl('div','No published comments','sheet-empty'));return;}const sort=fyEl('button',fySort==='newest'?'Newest first':'Oldest first');sort.type='button';sort.style.cssText='min-height:44px;text-align:left;color:#00F2EA';sort.onclick=()=>{fySort=fySort==='newest'?'oldest':'newest';renderComments();};list.append(sort);
const comments=p.comments||[],roots=comments.filter(c=>!c.replyTo),seen=new Set();function add(c,depth){if(seen.has(c.id))return;seen.add(c.id);const user=fyName(c.user||c.username),row=fyEl('div',undefined,'comment-row'),av=fyEl('div',user.slice(0,1).toUpperCase(),'c-avatar'),body=fyEl('div');body.append(fyEl('div','@'+user,'c-name'),fyEl('div',String(c.text||''),'c-text'));const bar=fyEl('div');const like=fyEl('button',(c.liked?'♥ ':'♡ ')+String(c.likes||0)),reply=fyEl('button','Reply');for(const b of [like,reply]){b.type='button';b.style.cssText='min-height:44px;min-width:44px;margin-right:8px;font-size:12px;color:#bbb';}like.onclick=async()=>{if(await fyAction(p,'comment-like',{commentId:c.id,on:!c.liked}))renderComments();};reply.onclick=()=>{if(!fySession){fyAuthDrawer();return;}fyReplyTo=c.id;renderComments();$('#lo-fy-comment')?.focus();};bar.append(like,reply);body.append(bar);row.append(av,body);row.style.marginLeft=Math.min(depth,3)*18+'px';list.append(row);for(const r of comments.filter(x=>x.replyTo===c.id))add(r,depth+1);}
for(const c of (fySort==='newest'?[...roots].reverse():roots))add(c,0);for(const c of comments)if(!seen.has(c.id))add(c,0);if(!comments.length)list.append(fyEl('div','No published comments','sheet-empty'));
if(p.commentsEnabled!==false){const form=fyEl('form');form.style.cssText='display:flex;gap:6px;margin-top:8px;align-items:center';const input=fyEl('input');input.id='lo-fy-comment';input.placeholder=fyReplyTo?'Reply…':'Add comment…';input.maxLength=300;input.style.cssText='min-width:0;flex:1;min-height:44px;color:#fff;background:#222;border:1px solid #444;border-radius:22px;padding:0 12px;font-size:16px';const send=fyEl('button','Send');send.type='submit';send.style.cssText='color:#00F2EA;min-height:44px';form.append(input,send);if(fyReplyTo){const cancel=fyEl('button','Cancel reply');cancel.type='button';cancel.style.cssText='min-height:44px;color:#00F2EA';cancel.onclick=()=>{fyReplyTo=null;renderComments();};list.append(cancel);}form.onsubmit=async e=>{e.preventDefault();const text=input.value.trim();if(text&&await fyAction(p,'comment',{text,replyTo:fyReplyTo})){fyReplyTo=null;renderComments();}};list.append(form);}}
$('#comments-btn').addEventListener('click',()=>{if(currentPost()){fyReplyTo=null;renderComments();openSheet('#comments-sheet');}});
const commentBar=$('#comment-bar'),commentInput=$('#comment-input');
commentInput.addEventListener('input',()=>commentBar.classList.toggle('has-text',commentInput.value.trim().length>0));
commentBar.addEventListener('submit',async e=>{e.preventDefault();const p=currentPost(),text=commentInput.value.trim();if(p&&text&&await fyAction(p,'comment',{text})){commentInput.value='';commentBar.classList.remove('has-text');toast('Comment published');}});
commentInput.addEventListener('click',()=>{if(currentPost()&&!fySession)fyAuthDrawer();});
/* Emoji */
const EMOJI = ["😀","😂","🥰","😍","😎","🤩","😭","🔥","❤️","👏","🙏","💯","🎉","👍","😮","🤔","😴","🥳","💙","✨","🌹","👑","💎","🚀"];
const emojiPanel = $("#emoji-panel");
for(const em of EMOJI){
  const b = document.createElement("button");
  b.type = "button"; b.textContent = em;
  b.addEventListener("click", ()=>{
    commentInput.value += em;
    commentBar.classList.add("has-text");
    commentInput.focus();
  });
  emojiPanel.appendChild(b);
}
$("#comment-emoji").addEventListener("click", ()=>emojiPanel.classList.toggle("open"));
document.addEventListener("pointerdown", e=>{
  if(!emojiPanel.contains(e.target) && !commentBar.contains(e.target))
    emojiPanel.classList.remove("open");
});

/* Search */
$("#search-btn").addEventListener("click", ()=>{
  $("#search-overlay").classList.add("open");
  setTimeout(()=>$("#search-input").focus(), 60);
});
$("#search-back").addEventListener("click", ()=>$("#search-overlay").classList.remove("open"));
async function doSearch(){const q=$('#search-input').value.trim(),box=$('#search-results');box.replaceChildren();if(!q)return;try{const r=await fetch('/api/search?q='+encodeURIComponent(q),{headers:{Accept:'application/json'}});if(!r.ok)throw Error('search');const d=await r.json();const items=(Array.isArray(d)?d:d.results||[]).filter(it=>!fyDemo(it.username));if(!items.length){box.append(fyEl('div','No results','sheet-empty'));return;}for(const it of items){const row=fyEl('button',undefined,'comment-row');row.type='button';row.style.cssText='width:100%;min-height:44px;text-align:left';const av=fyEl('div',fyName(it.username).slice(0,1).toUpperCase(),'c-avatar'),body=fyEl('div');body.append(fyEl('div',it.username?'@'+fyName(it.username):String(it.title||''),'c-name'),fyEl('div',String(it.caption||it.description||''),'c-text'));row.append(av,body);row.onclick=()=>{const p=fyAllPosts.find(x=>x.id===it.postId||(x.username===fyName(it.username)&&it.caption&&x.caption===it.caption));if(it.postId)fyGo(String(it.postId));else if(p)fyGo(p.id);else fyProfile(it.username);};box.append(row);}}catch{box.append(fyEl('div','Search is temporarily unavailable','sheet-empty'));}}
$("#search-go").addEventListener("click", doSearch);
$("#search-input").addEventListener("keydown", e=>{ if(e.key === "Enter") doSearch(); });

/* Create */
$("#plus-btn").addEventListener("click", ()=>openSheet("#create-sheet"));
$("#upload-btn").addEventListener("click", ()=>$("#upload-input").click());
$("#upload-input").addEventListener("change",e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;if(!fyAuthAvailable||!fySession){fyAuthDrawer();return;}if(file.size>60*1024*1024){toast('Maximum video size: 60 MB');return;}const reader=new FileReader();reader.onload=async()=>{try{const caption=prompt('Caption:','');if(caption===null)return;const r=await fetch('/api/upload',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({caption,dataUrl:reader.result})});const d=await r.json();if(r.status===401){fyAcceptSession(null);fyAuthDrawer();return;}if(!r.ok||!d.ok)throw Error(d.error||'Upload failed');closeSheets();await loadFeed('for-you',d.post.id);toast('Published');}catch(ex){toast(String(ex.message||'Upload failed'));}};reader.onerror=()=>toast('Unable to read media');reader.readAsDataURL(file);});
/* Keyboard navigation */
document.addEventListener("keydown", e=>{
  if(e.key === "Escape" && fyIsMobileAuth() && (document.querySelector("#comments-sheet.open") || document.querySelector("#search-overlay.open"))){
    const focused=document.activeElement;
    if(focused?.closest("#comments-sheet, #search-overlay")) focused.blur();
    if(document.querySelector("#comments-sheet.open")) fyReplyTo = null;
    e.preventDefault();closeSheets();$("#search-overlay").classList.remove("open");return;
  }
  if(/INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  if(e.key === "ArrowDown" || e.key === "ArrowUp"){
    e.preventDefault();
    const next = Math.min(posts.length - 1, Math.max(0, currentIndex + (e.key === "ArrowDown" ? 1 : -1)));
    const el = feedEl.querySelector('.post[data-index="' + next + '"]');
    if(el) el.scrollIntoView({ behavior:"smooth" });
  }
  if(e.key === "Escape"){ closeSheets(); $("#search-overlay").classList.remove("open"); }
});

requestAnimationFrame(()=>{ const t=$("#tabs"); t.scrollLeft = 0; });

/* ---------- Real-time state ---------- */
const store = {
  load(){ try{ return JSON.parse(localStorage.getItem('liveover-v47')||'{}'); }catch(e){ return {}; } },
  save(){ try{ localStorage.setItem('liveover-v47', JSON.stringify({
    liked:[...state.liked], bookmarked:[...state.saved], following:[...state.following],
    comments:Object.fromEntries(state.comments), notifs:state.notifs.slice(0,100),
    myPosts:state.myPosts.slice(0,30)
  })); }catch(e){} }
};
const saved = store.load();
function escapeHtml(t){const d=document.createElement('div');d.textContent=String(t);return d.innerHTML;}
state.liked = new Set(saved.liked||[]);
state.saved = new Set(saved.bookmarked||[]);
state.following = new Set(saved.following||[]);
state.comments = new Map(Object.entries(saved.comments||{}));
state.notifs = saved.notifs||[];
state.myPosts = saved.myPosts||[];
function notify(text){
  state.notifs.unshift({text, at:Date.now()});
  store.save();
}
function fmtTime(ts){
  const d=new Date(ts);
  return d.toLocaleDateString('bg-BG')+' '+d.toLocaleTimeString('bg-BG',{hour:'2-digit',minute:'2-digit'});
}

/* ---------- Panels: Friends / Inbox / Profile / LIVE ---------- */
const panel=document.getElementById('panel');
const panelTitle=document.getElementById('panel-title');
const panelBody=document.getElementById('panel-body');
let liveStream=null;
function closePanel(){
  panel.classList.remove('open');
  if(liveStream){ liveStream.getTracks().forEach(t=>t.stop()); liveStream=null; }
}
document.getElementById('panel-back').addEventListener('click', closePanel);
function openPanel(title, html){
  panelTitle.textContent=title;
  panelBody.innerHTML=html;
  panel.classList.add('open');
}
function openFriends(){
  const list=[...state.following];
  openPanel('Friends', list.length
    ? list.map(u=>'<div class="row-item"><div class="ava">'+escapeHtml(u.slice(0,1).toUpperCase())+'</div><div class="grow"><b>@'+escapeHtml(u)+'</b><small>Следваш</small></div></div>').join('')
    : '<div class="panel-empty">Още не следваш никого.<br>Натисни + под аватара на публикация.</div>');
}
function openInbox(){
  openPanel('Inbox', state.notifs.length
    ? state.notifs.map(n=>'<div class="row-item"><div class="ava">∞</div><div class="grow">'+escapeHtml(n.text)+'<small>'+fmtTime(n.at)+'</small></div></div>').join('')
    : '<div class="panel-empty">Няма известия.</div>');
}
function openProfile(){
  const cells=state.myPosts.map(p=>'<div class="cell">'+(p.type==='image'
    ? '<img src="'+p.src+'" alt="">'
    : '<video src="'+p.src+'" muted playsinline preload="metadata"></video>')+'</div>').join('');
  openPanel('Profile',
    '<div class="profile-head"><div class="ava">L</div><b>@liveover</b>'+
    '<div class="profile-stats">'+
    '<div><b>'+state.following.size+'</b><span>Following</span></div>'+
    '<div><b>'+state.myPosts.length+'</b><span>Posts</span></div>'+
    '<div><b>'+state.liked.size+'</b><span>Liked</span></div>'+
    '<div><b>'+state.saved.size+'</b><span>Saved</span></div>'+
    '</div></div>'+
    (cells ? '<div class="grid-posts">'+cells+'</div>' : '<div class="panel-empty">Няма твои публикации.<br>Качи първата от бутона +.</div>'));
}
async function openLive(){if(typeof window.__loLiveEntry==='function')return window.__loLiveEntry();toast('LIVE viewer unavailable');}
/* ---------- Bottom nav real-time ---------- */
document.querySelector('#bottom-nav [data-nav="profile"]')?.addEventListener('click',e=>{if(fyAuthAvailable&&!fySession){e.stopImmediatePropagation();fyAuthDrawer();}},true);
$('#plus-btn').addEventListener('click',e=>{if(fyAuthAvailable&&!fySession){e.stopImmediatePropagation();fyAuthDrawer();}},true);
const navMap={home:()=>{closePanel();loadFeed('for-you');},friends:openFriends,inbox:openInbox,profile:openProfile};
document.querySelectorAll('.nav-item[data-nav]').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    document.querySelectorAll('.nav-item[data-nav]').forEach(b=>b.classList.remove('active'));
    btn.classList.add('active');
    const fn=navMap[btn.dataset.nav];
    if(fn) fn();
  });
});
document.getElementById('live-btn').addEventListener('click', e=>{e.stopImmediatePropagation();openLive();},true);

loadFeed("for-you");














/* ===== LIVEOVER_V55_OFFICIAL_TIKTOK_1TO1 ===== */
(function initOfficialTikTok1to1() {
  const wrap = document.createElement('div');
  wrap.id = 'tt-create';
  wrap.innerHTML =
    '<video id="tt-live-cam" autoplay muted playsinline></video>' +
    '<section id="view-camera" class="tt-view active">' +
      '<header class="cam-top">' +
        '<button type="button" class="icon-round" data-tt-close aria-label="Close">✕</button>' +
        '<button type="button" class="cam-sound">♪ Add sound</button>' +
        '<div></div>' +
      '</header>' +
      '<aside class="cam-tools">' +
        '<button type="button" class="icon-round" id="cam-flip" title="Flip">⟳</button>' +
        '<button type="button" class="icon-round" title="Flash">⚡</button>' +
        '<button type="button" class="icon-round" title="Timer">◷</button>' +
        '<button type="button" class="icon-round" title="Grid">▦</button>' +
        '<button type="button" class="icon-round" id="cam-fx" title="Effects">✦</button>' +
        '<button type="button" class="icon-round" title="More">⌄</button>' +
      '</aside>' +
      '<footer class="cam-controls">' +
        '<div class="cam-modes">' +
          '<span class="mode-item">10m</span>' +
          '<span class="mode-item">60s</span>' +
          '<span class="mode-item">15s</span>' +
          '<span class="mode-item active">PHOTO</span>' +
          '<span class="mode-item">TEXT</span>' +
        '</div>' +
        '<div class="shutter-row">' +
          '<button type="button" class="gallery-btn" id="cam-gal">▦</button>' +
          '<button type="button" class="cam-shutter" id="cam-shutter" aria-label="Shutter"></button>' +
          '<div></div>' +
        '</div>' +
      '</footer>' +
    '</section>' +
    '<section id="view-live" class="tt-view">' +
      '<header class="live-top">' +
        '<button type="button" class="icon-round" data-tt-close aria-label="Close">✕</button>' +
        '<div class="est-pill">Est. $0.13</div>' +
        '<div class="top-right">' +
          '<button type="button" class="icon-round" aria-label="Products">🛍</button>' +
          '<button type="button" class="icon-round" aria-label="LIVE Center">⌂</button>' +
        '</div>' +
      '</header>' +
      '<footer class="live-panel">' +
        '<div class="tools-grid">' +
          '<div class="tool-item" id="gl-flip"><div class="tool-icon">⟳</div><span>Flip</span></div>' +
          '<div class="tool-item" id="gl-enh"><div class="tool-icon">✦</div><span>Enhance</span></div>' +
          '<div class="tool-item" id="gl-fx"><div class="tool-icon">◎</div><span>Effects</span></div>' +
          '<div class="tool-item"><div class="tool-icon">⚙</div><span>Settings</span></div>' +
          '<div class="tool-item"><div class="tool-icon">∞</div><span>Links</span></div>' +
          '<div class="tool-item"><span class="badge-plus">+</span><div class="tool-icon">★</div><span>Service+</span></div>' +
          '<div class="tool-item"><div class="tool-icon">◫</div><span>Design</span></div>' +
          '<div class="tool-item"><div class="tool-icon">♡</div><span>GUILD</span></div>' +
          '<div class="tool-item"><div class="tool-icon">◉</div><span>Interact</span></div>' +
          '<div class="tool-item"><div class="tool-icon">↗</div><span>Share</span></div>' +
          '<div class="tool-item"><div class="tool-icon">📣</div><span>Promote</span></div>' +
        '</div>' +
        '<div class="meta-row">' +
          '<input class="title-input" id="gl-title" type="text" placeholder="Add a title" />' +
          '<button type="button" class="goal-btn" id="gl-goal">LIVE goal</button>' +
        '</div>' +
        '<button type="button" class="go-live-btn" id="gl-go-btn">Go LIVE</button>' +
        '<div class="source-row">' +
          '<span>Voice chat</span>' +
          '<span class="active">Device camera</span>' +
          '<span>LIVE Studio</span>' +
        '</div>' +
      '</footer>' +
    '</section>' +
    '<div class="mode-switch" id="tt-mode-switch">' +
      '<button type="button" class="switch-btn" id="tab-live">LIVE</button>' +
      '<button type="button" class="switch-btn active" id="tab-camera">CAMERA</button>' +
    '</div>' +
    '<section id="view-active" class="tt-view">' +
      '<header class="live-hdr">' +
        '<div class="host-pill">' +
          '<div class="host-av">H</div>' +
          '<div class="host-meta"><span class="host-name">Host</span><span class="host-likes">269.1K</span></div>' +
        '</div>' +
        '<div class="hdr-right">' +
          '<div class="viewer-pill" id="act-viewers">0</div>' +
          '<button type="button" class="icon-round" data-tt-close aria-label="Close">✕</button>' +
        '</div>' +
      '</header>' +
      '<div class="sub-chips"><span class="chip">League D2 No. 41</span><span class="chip">Gallery 0/10</span></div>' +
      '<div class="pk-area">' +
        '<div class="pk-side">Host<div class="win-badge">WIN ×2</div></div>' +
        '<div class="pk-side">Co-host<div class="win-badge">WIN ×2</div></div>' +
      '</div>' +
      '<div class="pk-bar-wrap">' +
        '<div class="pk-bar"><div class="pk-left" id="act-pk-l">12</div><div class="pk-right" id="act-pk-r">8</div><div class="pk-timer" id="act-pk-t">03:36</div></div>' +
      '</div>' +
      '<div class="chat-area" id="act-chat">' +
        '<div class="chat-msg"><strong>System</strong>Random Icy Clash triggered</div>' +
        '<div class="chat-msg"><strong>Viewer</strong>Go Popular</div>' +
        '<div class="chat-msg"><strong>Fan</strong>Guild • fan Lv.13</div>' +
      '</div>' +
      '<form class="live-footer" id="act-form">' +
        '<input class="comment-input" id="act-say" type="text" placeholder="Say something..." />' +
        '<button type="button" class="foot-btn" id="act-enh">Enhance</button>' +
        '<button type="button" class="foot-btn" id="act-fx">Effects</button>' +
        '<button type="button" class="foot-btn" id="act-design">Design</button>' +
        '<button type="button" class="foot-btn" id="act-sounds">Sounds</button>' +
      '</form>' +
    '</section>';
  wrap.querySelector('#view-active').innerHTML="<header class=\"live-hdr\"><div class=\"host-pill\"><button type=\"button\" class=\"host-id-btn\" id=\"act-profile\" aria-label=\"Мини профил на хоста\"><div class=\"host-av\"></div><span class=\"host-name\">Host</span></button><button type=\"button\" class=\"heart-pill\" id=\"act-guild\" aria-label=\"GUILD клубен панел\">GUILD —</button><span class=\"host-likes rt-live-hidden\">0</span></div><div class=\"hdr-right\"><button type=\"button\" class=\"viewer-pill\" id=\"act-viewers-button\" aria-label=\"Top viewers\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 5C6 5 1.7 12 1.7 12S6 19 12 19s10.3-7 10.3-7S18 5 12 5zm0 11.5A4.5 4.5 0 1 1 16.5 12 4.5 4.5 0 0 1 12 16.5zm0-7A2.5 2.5 0 1 0 14.5 12 2.5 2.5 0 0 0 12 9.5z\"></path></svg><span id=\"act-viewers\">0</span></button><button class=\"power-btn\" type=\"button\" data-tt-close aria-label=\"Приключи LIVE\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 3v8\"></path><path d=\"M6.3 6.5a8 8 0 1 0 11.4 0\"></path></svg></button></div></header><div class=\"sub-chips\"><button type=\"button\" class=\"solo-chip\" id=\"act-goal\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 3a7 7 0 1 1-7 7 7 7 0 0 1 7-7zm0 3a4 4 0 1 0 4 4 4 4 0 0 0-4-4zm0 2.5A1.5 1.5 0 1 1 10.5 12 1.5 1.5 0 0 1 12 10.5z\"></path></svg>LIVE goal</button><button type=\"button\" class=\"solo-chip\" id=\"act-rank\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 2s1 3.5-1.5 6C8.8 10.2 7 11.6 7 14a5 5 0 0 0 10 0c0-1.8-.8-3.2-1.8-4.6-.3 1-.9 1.7-1.7 2.2C13.8 8.6 14.5 4.8 12 2z\"></path></svg>Daily Ranking</button></div><div class=\"pk-area\"></div><div class=\"pk-bar-wrap\"><div class=\"pk-bar\"><div class=\"pk-left\" id=\"act-pk-l\">0</div><div class=\"pk-right\" id=\"act-pk-r\">0</div><div class=\"pk-timer\" id=\"act-pk-t\">00:00</div></div></div><div class=\"chat-area\" id=\"act-chat\"></div><form class=\"rt-live-hidden\" id=\"act-form\"><input id=\"act-say\" type=\"text\"></form><div class=\"solo-dock\"><div class=\"solo-dock-group\"><button type=\"button\" class=\"solo-cir\" id=\"act-design\" aria-label=\"Свързване със съдомакин\"><i><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"9\" cy=\"12\" r=\"5.6\" stroke=\"#00F2EA\"></circle><circle cx=\"15\" cy=\"12\" r=\"5.6\" stroke=\"#2ea8ff\"></circle></svg></i></button><button type=\"button\" class=\"solo-cir\" id=\"act-enh\" aria-label=\"Гости\"><i><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"9\" cy=\"8.6\" r=\"3.4\" stroke=\"#00F2EA\"></circle><path d=\"M3.6 19.6c.6-3.2 2.7-4.9 5.4-4.9s4.8 1.7 5.4 4.9\" stroke=\"#00F2EA\"></path><circle cx=\"17\" cy=\"9.6\" r=\"2.7\" stroke=\"#2ea8ff\"></circle><path d=\"M16.8 14.9c2.2.3 3.7 1.8 4.2 4.2\" stroke=\"#2ea8ff\"></path></svg></i></button></div><div class=\"solo-dock-group\"><button type=\"button\" class=\"solo-cir\" id=\"act-links\" aria-label=\"Връзки\"><i><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M10.2 13.8a4.2 4.2 0 0 0 6 0l2.6-2.6a4.24 4.24 0 1 0-6-6L11.4 6.6\"></path><path d=\"M13.8 10.2a4.2 4.2 0 0 0-6 0l-2.6 2.6a4.24 4.24 0 1 0 6 6l1.4-1.4\"></path></svg></i></button><button type=\"button\" class=\"solo-cir\" id=\"act-share\" aria-label=\"Сподели\"><i><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M13.5 5.2V3l7.5 7-7.5 7v-2.4c-4.8 0-8.2 1.6-10.5 4.8.8-6.2 3.9-11 10.5-14.2z\"></path></svg></i></button><button type=\"button\" class=\"solo-cir\" id=\"act-fx\" aria-label=\"Ефекти\"><i><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M5.2 18.8l1-3.8L15.6 5.6a1.9 1.9 0 0 1 2.7 0l.1.1a1.9 1.9 0 0 1 0 2.7L9 17.8l-3.8 1z\"></path><path d=\"M14.6 6.6l2.8 2.8\"></path><path d=\"M19.6 2.6l.5 1.7 1.7.5-1.7.5-.5 1.7-.5-1.7-1.7-.5 1.7-.5.5-1.7zM4.4 3.4l.4 1.3 1.3.4-1.3.4L4 5.5l-1.3-.4L4 4.7l.4-1.3z\"></path></svg></i></button><button type=\"button\" class=\"solo-cir\" id=\"act-sounds\" aria-label=\"Още\"><i><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"5\" cy=\"12\" r=\"1.7\" fill=\"currentColor\" stroke=\"none\"></circle><circle cx=\"12\" cy=\"12\" r=\"1.7\" fill=\"currentColor\" stroke=\"none\"></circle><circle cx=\"19\" cy=\"12\" r=\"1.7\" fill=\"currentColor\" stroke=\"none\"></circle></svg></i></button></div></div>";
  document.body.appendChild(wrap);
  const cam = document.getElementById('tt-live-cam');
  const viewCam = document.getElementById('view-camera');
  const viewLive = document.getElementById('view-live');
  const viewAct = document.getElementById('view-active');
  const tabCam = document.getElementById('tab-camera');
  const tabLive = document.getElementById('tab-live');
  const swBar = document.getElementById('tt-mode-switch');
  let stream=null, facing='user', generation=0, pending=false, recorder=null, recordingChunks=[], recordTimer=0, countdownTimer=0, timerSeconds=0, previewUrl='', captured=null, publishing=false, mode='PHOTO';
  const shutter=wrap.querySelector('#cam-shutter'), go=wrap.querySelector('#gl-go-btn'), title=wrap.querySelector('#gl-title');
  const stopTracks=s=>s?.getTracks().forEach(t=>{try{t.stop()}catch{}});
  const valid=s=>!!s&&s.getVideoTracks().some(t=>t.readyState==='live');
  const alive=()=>valid(cam.srcObject)&&cam.videoWidth>0&&cam.readyState>=2;
  const recActive=()=>!!recorder;
  const status=fyEl('p','','lo-camera-status');status.setAttribute('role','status');wrap.append(status);
  const retry=fyEl('button','Enable camera');retry.type='button';retry.className='lo-camera-retry';retry.onclick=()=>startCam();wrap.append(retry);
  const grid=fyEl('div',undefined,'lo-camera-grid');grid.hidden=true;grid.setAttribute('aria-hidden','true');wrap.append(grid);
  const review=fyEl('section',undefined,'lo-capture-review');review.hidden=true;review.innerHTML='<header><button type="button" class="lo-review-back" aria-label="Back">‹</button><strong>Preview</strong></header><div class="lo-review-media"></div><form><textarea maxlength="200" placeholder="Add a caption" aria-label="Caption"></textarea><label>Who can watch <select aria-label="Audience"><option value="public">Everyone</option><option value="followers">Followers</option><option value="friends">Friends</option><option value="private">Only me</option></select></label><label>Allow comments <input type="checkbox" checked></label><button type="submit">Publish</button><p role="status"></p></form>';wrap.append(review);

  /* TASK 003.02: genuine touch PHOTO editor, separate publish, private local drafts. */
  const photoEditor=fyEl('section',undefined,'lo-photo-editor');photoEditor.hidden=true;
  photoEditor.innerHTML='<img class="lo-photo-main" alt="Captured photo"><button type="button" class="lo-photo-back" aria-label="Back"><span></span></button><button type="button" class="lo-photo-sound">Add sound</button><img class="lo-photo-thumb" alt="Selected photo"><footer><button type="button" class="lo-photo-next">Next</button></footer><div class="lo-photo-discard" hidden><button type="button" class="lo-photo-drop">Discard</button><button type="button" class="lo-photo-save">Save draft</button></div>';
  wrap.append(photoEditor);const photoMenu=photoEditor.querySelector('.lo-photo-discard');
  let photoDraftId=null,photoSaving=false;
  let photoDraftRevision=null;
  const photoTitle=fyEl('input');photoTitle.className='lo-photo-title';photoTitle.placeholder='Add a title';photoTitle.maxLength=200;photoTitle.setAttribute('aria-label','Title');
  const fphoto=review.querySelector('form'),photoText=fphoto.querySelector('textarea'),photoDesc=photoText.getAttribute('placeholder');
  const photoPreview=fyEl('button','Preview','lo-photo-preview');photoPreview.type='button';photoPreview.onclick=()=>{if(!publishing)openPhotoEditor()};review.querySelector('header').append(photoPreview);photoPreview.hidden=true;
  const photoDraft=fyEl('button','Drafts','lo-photo-drafts');photoDraft.type='button';photoDraft.hidden=true;
  const photoFooter=fyEl('div',undefined,'lo-photo-footer');const submit=fphoto.querySelector('button[type=submit]');fphoto.insertBefore(photoTitle,photoText);photoTitle.hidden=true;
  const originalCaption=()=>photoText.value;
  function photoCaption(f){if(!review.classList.contains('lo-photo-publish'))return f.querySelector('textarea').value;const value=[photoTitle.value.trim(),photoText.value.trim()].filter(Boolean).join('\n');if(value.length>200)throw Error('Title and description together must be 200 characters or fewer.');return value;}
  function openPhotoEditor(){review.hidden=true;photoEditor.hidden=false;photoMenu.hidden=true;review.classList.add('lo-photo-publish');refresh();}
  function openPhotoPublish(){photoEditor.hidden=true;photoMenu.hidden=true;review.classList.add('lo-photo-publish');review.hidden=false;photoTitle.hidden=false;photoText.placeholder='Add a description';photoPreview.hidden=false;photoDraft.hidden=false;submit.textContent='Post';if(!photoFooter.isConnected){fphoto.append(photoFooter);photoFooter.append(photoDraft,submit);}refresh();}
  function resetPhotoPublish(){photoTitle.hidden=true;photoPreview.hidden=true;photoDraft.hidden=true;photoText.placeholder=photoDesc;submit.textContent='Publish';if(photoFooter.isConnected){fphoto.insertBefore(submit,photoFooter);photoFooter.remove();}}
  
  // clearReview calls reset below through the shared review lifecycle.
  photoEditor.querySelector('.lo-photo-next').onclick=openPhotoPublish;
  photoEditor.querySelector('.lo-photo-sound').onclick=()=>window.__loOpenLicensedSounds?.();
  photoEditor.querySelector('.lo-photo-back').onclick=()=>{if(!photoSaving)photoMenu.hidden=!photoMenu.hidden;};
  photoEditor.addEventListener('click',e=>{if(!photoMenu.hidden&&!photoMenu.contains(e.target)&&!e.target.closest('.lo-photo-back'))photoMenu.hidden=true;});
  photoEditor.querySelector('.lo-photo-drop').onclick=()=>{if(photoSaving)return;clearReview();showTab('camera');};
  function photoDraftOp(action,value,owner=String(fySession?.id||'')){
    if(!owner)return Promise.reject(Error('Sign in to save or open drafts'));
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('liveover-photo-drafts-v1',1);
      req.onupgradeneeded=()=>{req.result.createObjectStore('drafts',{keyPath:'key'});};
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{
        const db=req.result;
        const tx=db.transaction('drafts',['list','get'].includes(action)?'readonly':'readwrite');
        const st=tx.objectStore('drafts');
        let result;
        let operationError;
        function track(q,callback){
          q.onsuccess=()=>{try{callback(q.result);}catch(e){operationError=e;tx.abort();}};
          q.onerror=()=>{operationError=q.error;};
        }
        tx.oncomplete=()=>{db.close();resolve(result);};
        tx.onabort=()=>{db.close();reject(operationError||tx.error||Error('Draft storage failed'));};
        try{
          switch(action){
            case 'list':
              track(st.getAll(),rows=>{result=rows.filter(d=>d.owner===owner);});
              break;
            case 'get':
              track(st.get(owner+':'+value),row=>{result=row?.owner===owner?row:null;});
              break;
            case 'save':{
              const row={...value,key:owner+':'+value.id,owner,revision:crypto.randomUUID()};
              track(st.put(row),()=>{result=row;});
              break;
            }
            case 'delete':
              track(st.delete(owner+':'+value),()=>{result=true;});
              break;
            case 'deleteIfRevision':{
              const key=owner+':'+value.id;
              track(st.get(key),row=>{
                if(!row){result='missing';return;}
                if(row.owner!==owner||!value.revision||row.revision!==value.revision){result='changed';return;}
                track(st.delete(key),()=>{result='deleted';});
              });
              break;
            }
            default:throw Error('Invalid draft operation');
          }
        }catch(e){operationError=e;tx.abort();}
      };
    });
  }
  async function savePhotoDraft(){
    if(photoSaving||publishing||!captured||!captured.type.startsWith('image/'))return;
    const owner=String(fySession?.id||'');
    const epoch=fySessionEpoch;
    const blob=captured;
    if(!owner){toast('Sign in to save or open drafts');return;}
    const sameEditor=()=>fySessionEpoch===epoch&&String(fySession?.id||'')===owner&&captured===blob;
    photoSaving=true;
    try{
      const draft={id:photoDraftId||crypto.randomUUID(),mime:blob.type,title:photoTitle.value,description:photoText.value,audience:fphoto.querySelector('select').value,comments:fphoto.querySelector('input[type=checkbox]').checked,updated:Date.now()};
      draft.bytes=await blob.arrayBuffer();
      if(!sameEditor()||publishing)return;
      await photoDraftOp('save',draft,owner);
      if(sameEditor()&&!publishing){closeCreate();toast('Draft saved on this device');}
    }catch(e){if(sameEditor())toast(e.message||'Draft could not be saved');}
    finally{photoSaving=false;}
  }
  photoEditor.querySelector('.lo-photo-save').onclick=savePhotoDraft;photoDraft.onclick=savePhotoDraft;
  async function offerPhotoDrafts(){const user=String(fySession?.id||'');if(!user)return;try{const ds=await photoDraftOp('list');if(!ds.length||!wrap.classList.contains('open')||!review.hidden||!photoEditor.hidden||String(fySession?.id)!==user)return;fyDrawer('Drafts',(b,d)=>{fyButton(b,'New photo',()=>d.close());ds.sort((a,b)=>b.updated-a.updated).forEach(item=>fyButton(b,item.title||item.description||new Date(item.updated).toLocaleString(),()=>{if(String(fySession?.id)!==user){d.close();return;}d.close();showReview(new Blob([item.bytes],{type:item.mime}));photoDraftId=item.id;photoDraftRevision=item.revision||null;photoTitle.value=item.title||'';photoText.value=item.description||'';fphoto.querySelector('select').value=item.audience||'public';fphoto.querySelector('input[type=checkbox]').checked=item.comments!==false;}));});}catch{}}

  const gallery=fyEl('input');gallery.type='file';gallery.accept='image/jpeg,image/png,video/mp4,video/webm';gallery.hidden=true;wrap.append(gallery);
  const pause=fyEl('button','Pause');pause.className='lo-record-pause';pause.type='button';pause.hidden=true;wrap.querySelector('.shutter-row').lastElementChild.append(pause);
  const clock=fyEl('span','');clock.className='lo-record-clock';wrap.querySelector('.cam-controls').prepend(clock);
  let deadline=0,afterPause=0;
  const styles=fyEl('style');styles.textContent='#tt-create .lo-camera-status{position:absolute;top:38%;left:10%;width:80%;color:#fff;text-align:center;z-index:11;pointer-events:none;text-shadow:0 1px 3px #000}#tt-create .lo-camera-status:empty{display:none}#tt-create .lo-camera-retry{position:absolute;top:calc(38% + 50px);left:50%;transform:translateX(-50%);min-height:44px;padding:8px 18px;background:#00F2EA;color:#00282A;border-radius:10px;z-index:12}#tt-create .lo-camera-grid{position:absolute;inset:0;pointer-events:none;background-image:linear-gradient(to right,transparent 33.2%,#fff5 33.3%,#fff5 33.55%,transparent 33.65%,transparent 66.3%,#fff5 66.4%,#fff5 66.65%,transparent 66.75%),linear-gradient(to bottom,transparent 33.2%,#fff5 33.3%,#fff5 33.55%,transparent 33.65%,transparent 66.3%,#fff5 66.4%,#fff5 66.65%,transparent 66.75%);z-index:1}#tt-create .lo-capture-review{position:absolute;inset:0;background:#000;z-index:50;display:flex;flex-direction:column;padding:env(safe-area-inset-top,0px) 12px max(12px,env(safe-area-inset-bottom,0px));gap:8px;overflow:auto;color:white}#tt-create [hidden]{display:none!important}#tt-create .lo-capture-review header{display:flex;align-items:center;gap:12px;min-height:44px}#tt-create .lo-review-back{min-width:44px;min-height:44px;font-size:30px}#tt-create .lo-review-media{flex:1;min-height:0;overflow:hidden}#tt-create .lo-review-media img,#tt-create .lo-review-media video{width:100%;height:100%;object-fit:contain;display:block}#tt-create .lo-capture-review form{display:grid;gap:8px;flex-shrink:0}#tt-create .lo-capture-review textarea,#tt-create .lo-capture-review select{background:#242424;color:#fff;border:1px solid #444;border-radius:8px;min-height:44px;padding:8px;font-size:16px}#tt-create .lo-capture-review label{display:flex;justify-content:space-between;align-items:center;min-height:44px;gap:8px}#tt-create .lo-capture-review button[type=submit]{min-height:44px;border-radius:8px;background:#00F2EA;color:#00282A;font-weight:700}#tt-create .lo-record-pause{min-height:44px;min-width:44px;color:white}#tt-create .lo-record-clock{color:white;text-align:center;font-variant-numeric:tabular-nums}#tt-create .lo-record-clock:empty{display:none}#tt-create .cam-shutter.rec{background:#00F2EA;border-radius:18px}#tt-create .mode-item{min-height:44px;min-width:44px;display:inline-flex;align-items:center;justify-content:center;padding:0;white-space:nowrap}#tt-create .cam-modes{gap:4px}#tt-create #view-live .go-live-btn{background:#00F2EA!important;color:#00282A!important}#tt-create .go-live-btn:disabled{opacity:.55}#tt-create #view-camera .shutter-row{display:grid;grid-template-columns:1fr auto 1fr;align-items:center}#tt-create #view-camera .gallery-btn{justify-self:start}#tt-create #view-camera .shutter-row>div:last-child{justify-self:end}#tt-create .lo-capture-review textarea,#tt-create .lo-capture-review select{font-family:inherit}';document.head.append(styles);
  function refresh(){const open=wrap.classList.contains('open'),active=viewLive.classList.contains('active'),recording=!!recActive(),waiting=!!countdownTimer;wrap.querySelector('[title="Flash"]').setAttribute('aria-pressed',String(!!stream?.getVideoTracks()[0]?.getSettings?.().torch));retry.hidden=!open||!review.hidden||!photoEditor.hidden||viewAct.classList.contains('active')||pending||alive();shutter.disabled=pending||!alive()||waiting;pause.hidden=!recording;pause.textContent=recorder?.state==='paused'?'Resume':'Pause';tabCam.disabled=tabLive.disabled=recording||waiting||!!wrap.dataset.starting;go.disabled=!open||!active||pending||!alive()||!cam.srcObject?.getAudioTracks().some(t=>t.readyState==='live')||!title.value.trim()||!!wrap.dataset.starting;}
  window.__loRefreshCameraControls=refresh;
  window.__loCanStart=()=>wrap.classList.contains('open')&&viewLive.classList.contains('active')&&review.hidden&&photoEditor.hidden&&alive()&&!pending;
  function clearRecord(){clearInterval(recordTimer);recordTimer=0;clearInterval(countdownTimer);countdownTimer=0;const r=recorder;recorder=null;if(r&&r.state!=='inactive'){r.ondataavailable=null;r.onstop=null;try{r.stop()}catch{}}recordingChunks=[];clock.textContent='';shutter.classList.remove('rec');pause.hidden=true;}
  function release(){generation++;pending=false;clearRecord();stopTracks(stream);stream=null;cam.srcObject=null;refresh();}
  function clearReview(){captured=null;photoDraftId=null;photoDraftRevision=null;photoEditor.hidden=true;photoMenu.hidden=true;photoEditor.querySelectorAll('img').forEach(e=>e.removeAttribute('src'));review.classList.remove('lo-photo-publish');resetPhotoPublish();review.hidden=true;review.querySelector('.lo-review-media').replaceChildren();if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl='';}
  async function startCam(flip=false){
    if(pending||!wrap.classList.contains('open')||!review.hidden||!photoEditor.hidden||viewAct.classList.contains('active'))return;
    if(recActive()||countdownTimer)return;
    if(!flip&&valid(stream)&&stream.getAudioTracks().some(t=>t.readyState==='live')){cam.srcObject=stream;try{await cam.play()}catch{}refresh();return;}
    const token=++generation;pending=true;status.textContent='Opening camera…';refresh();
    const previous=stream;
    if(flip&&previous){previous.getVideoTracks().forEach(t=>{t.stop();previous.removeTrack(t)});}
    else if(previous){stopTracks(previous);stream=null;}
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw Error('Camera requires HTTPS and permission.');
      const next=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:facing}},audio:!flip||!previous?.getAudioTracks().some(t=>t.readyState==='live')});
      if(token!==generation||!wrap.classList.contains('open')||!review.hidden||!photoEditor.hidden){stopTracks(next);return;}
      if(flip&&previous?.getAudioTracks().some(t=>t.readyState==='live')){next.getVideoTracks().forEach(t=>previous.addTrack(t));stream=previous;}else{stopTracks(previous);stream=next;}
      cam.srcObject=stream;const actual=stream.getVideoTracks()[0]?.getSettings?.().facingMode;cam.style.transform=(actual||facing)==='user'?'scaleX(-1)':'none';cam.muted=true;cam.playsInline=true;await cam.play();
      if(token===generation)status.textContent='';
    }catch(e){if(token===generation){status.textContent=e.name==='NotAllowedError'?'Allow camera and microphone access.':'Camera unavailable. Tap Enable camera.';stopTracks(stream);stream=null;cam.srcObject=null;}}
    finally{if(token===generation){pending=false;refresh();}}
  }
  function showTab(next){if(recActive()||countdownTimer||!!wrap.dataset.starting||!review.hidden||!photoEditor.hidden)return;viewAct.classList.remove('active');swBar.style.display='flex';const live=next==='live';viewLive.classList.toggle('active',live);viewCam.classList.toggle('active',!live);tabLive.classList.toggle('active',live);tabCam.classList.toggle('active',!live);grid.hidden=true;refresh();if(!valid(stream))startCam();}
  async function openCreate(next){if(wrap.classList.contains('open'))return;wrap.classList.add('open');status.textContent='';showTab(next);if(next==='camera'&&matchMedia('(any-pointer:coarse)').matches)offerPhotoDrafts();}
  function closeCreate(){if(publishing||wrap.dataset.starting==='request')return;wrap.classList.remove('open');viewAct.classList.remove('active');clearReview();release();status.textContent='';grid.hidden=true;}
  window.__loCloseCreate=closeCreate;
  document.getElementById('plus-btn').addEventListener('click',e=>{e.stopImmediatePropagation();if(!fySession||!fyAuthAvailable){fyAuthDrawer();return;}openCreate('camera');},true);
  wrap.querySelectorAll('[data-tt-close]').forEach(b=>b.onclick=closeCreate);
  tabCam.onclick=()=>showTab('camera');tabLive.onclick=()=>showTab('live');
  title.addEventListener('input',refresh);cam.addEventListener('loadeddata',refresh);cam.addEventListener('playing',refresh);
  const flip=async()=>{if(pending||recActive()||countdownTimer||wrap.dataset.starting)return;facing=facing==='user'?'environment':'user';await startCam(true);};
  wrap.querySelector('#cam-flip').onclick=flip;wrap.querySelector('#gl-flip').onclick=flip;
  function unavailable(label){toast(label+' is not connected yet');}
  wrap.querySelector('#cam-fx').onclick=()=>unavailable('Published effects');
  wrap.querySelector('#gl-fx').onclick=()=>unavailable('Published effects');
  wrap.querySelector('#gl-enh').onclick=()=>unavailable('Published enhancement');
  wrap.querySelector('.cam-sound').onclick=()=>unavailable('Licensed sound library');
  wrap.querySelector('[title="Grid"]').onclick=()=>grid.hidden=!grid.hidden;
  wrap.querySelector('[title="Timer"]').onclick=()=>fyDrawer('Timer',(b,d)=>{for(const t of [0,3,10])fyButton(b,t?String(t)+' seconds':'Off',()=>{timerSeconds=t;d.close()});});
  wrap.querySelector('[title="Flash"]').onclick=async()=>{const t=stream?.getVideoTracks()[0];if(!t?.getCapabilities?.().torch)return unavailable('Flash on this device');try{await t.applyConstraints({advanced:[{torch:!t.getSettings().torch}]});refresh();}catch{toast('Flash unavailable');}};
  wrap.querySelector('[title="More"]').onclick=()=>fyDrawer('Camera settings',(b,d)=>{const a=stream?.getAudioTracks()[0];if(a)fyButton(b,a.enabled?'Mute microphone':'Unmute microphone',()=>{a.enabled=!a.enabled;d.close()});});
  wrap.querySelectorAll('#view-live .tool-item').forEach(el=>{if(!el.id)el.onclick=()=>unavailable(el.textContent.trim())});
  wrap.querySelector('#gl-goal').onclick=()=>unavailable('LIVE goal catalogue');
  wrap.querySelectorAll('.source-row span').forEach(sp=>{sp.onclick=()=>{if(sp.textContent.trim()!=='Device camera')unavailable(sp.textContent.trim());};});
  wrap.querySelectorAll('.mode-item').forEach(el=>{el.setAttribute('role','button');el.tabIndex=0;el.onclick=()=>{if(recActive()||countdownTimer)return;const next=el.textContent.trim();if(next==='TEXT'){unavailable('Text editor');return;}mode=next;wrap.querySelectorAll('.mode-item').forEach(m=>m.classList.toggle('active',m===el));};el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();el.click();}};});
  function showReview(blob){if(!blob?.size){toast('No media captured');return;}if(blob.size>60*1024*1024){toast('Maximum media size: 60 MB');return;}clearReview();captured=blob;release();review.hidden=false;previewUrl=URL.createObjectURL(blob);const video=blob.type.startsWith('video/'),media=fyEl(video?'video':'img');media.src=previewUrl;if(video){media.autoplay=true;media.loop=true;media.playsInline=true;media.controls=true;media.play().catch(()=>{});}review.querySelector('.lo-review-media').append(media);review.querySelector('form').reset();photoTitle.value='';review.querySelector('[role=status]').textContent='';status.textContent='';if(!video&&matchMedia('(any-pointer:coarse)').matches){photoEditor.querySelectorAll('img').forEach(e=>e.src=previewUrl);openPhotoEditor();}refresh();}
  review.querySelector('.lo-review-back').onclick=()=>{if(publishing)return;if(review.classList.contains('lo-photo-publish')){openPhotoEditor();return;}if(captured?.type.startsWith('video/')&&!window.confirm('Discard unpublished video?'))return;clearReview();showTab('camera');};
  review.querySelector('form').onsubmit=async e=>{
    e.preventDefault();
    if(!captured||publishing||photoSaving)return;
    const owner=String(fySession?.id||'');
    if(!owner||!fyAuthAvailable){fyAuthDrawer();return;}
    const epoch=fySessionEpoch;
    const f=e.currentTarget;
    const button=f.querySelector('button[type=submit]');
    const result=f.querySelector('[role=status]');
    const blob=captured;
    const draftId=photoDraftId;
    const revision=photoDraftRevision;
    const sameOwner=()=>fySessionEpoch===epoch&&String(fySession?.id||'')===owner;
    const sameEditor=()=>sameOwner()&&captured===blob&&photoDraftId===draftId&&photoDraftRevision===revision;
    publishing=true;
    button.disabled=true;
    result.textContent='Uploading…';
    let published=false;
    let notice='Published';
    try{
      const caption=photoCaption(f);
      const audience=f.querySelector('select').value;
      const commentsEnabled=f.querySelector('input[type=checkbox]').checked;
      const mime=blob.type.split(';')[0];
      if(!['image/jpeg','image/png','video/mp4','video/webm'].includes(mime))throw Error('Unsupported media format');
      const normalized=new Blob([blob],{type:mime});
      const dataUrl=await new Promise((resolve,reject)=>{
        const r=new FileReader();
        r.onload=()=>resolve(r.result);
        r.onerror=()=>reject(Error('Read failed'));
        r.onabort=()=>reject(Error('Read cancelled'));
        r.readAsDataURL(normalized);
      });
      if(!sameEditor())return;
      const res=await fetch('/api/upload',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({caption,audience,commentsEnabled,dataUrl})});
      if(res.status===401){
        if(sameOwner()){fyAcceptSession(null);fyAuthDrawer();}
        return;
      }
      const j=await res.json();
      if(!res.ok||!j.ok)throw Error(j.error||'Upload failed');
      published=true;
      if(draftId){
        if(!revision){
          notice='Published; local draft preserved';
        }else{
          try{
            const deletion=await photoDraftOp('deleteIfRevision',{id:draftId,revision},owner);
            if(deletion==='changed')notice='Published; newer draft preserved';
          }catch{notice='Published; local draft could not be removed';}
        }
      }
      if(!sameEditor())return;
      publishing=false;
      closeCreate();
      try{await loadFeed('for-you',j.post?.id);}
      catch{/* Publication already succeeded; refresh error is not upload failure. */}
      if(sameOwner())toast(notice);
    }catch(ex){
      if(sameEditor())result.textContent=published?'Published':(ex.message||'Upload failed');
    }finally{publishing=false;button.disabled=false;}
  };
  gallery.onchange=()=>{const file=gallery.files?.[0];gallery.value='';if(!file)return;if(!['image/jpeg','image/png','video/mp4','video/webm'].includes(file.type)){toast('Unsupported media format');return;}showReview(file);};
  wrap.querySelector('#cam-gal').onclick=()=>{if(!recActive()&&!countdownTimer)gallery.click();};
  function beginCapture(){if(!alive()||!viewCam.classList.contains('active'))return;if(mode==='PHOTO'){const c=document.createElement('canvas');c.width=cam.videoWidth;c.height=cam.videoHeight;const ctx=c.getContext('2d');ctx.drawImage(cam,0,0,c.width,c.height);const token=generation;c.toBlob(b=>{if(token===generation&&wrap.classList.contains('open'))showReview(b)},'image/jpeg',.9);return;}
    if(!window.MediaRecorder)return unavailable('Video recording');if(!stream.getAudioTracks().some(t=>t.readyState==='live')){toast('Enable microphone before recording');return;}
    try{const mime=['video/mp4','video/webm;codecs=vp8,opus','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));const r=new MediaRecorder(stream,mime?{mimeType:mime}:undefined),token=generation;recorder=r;recordingChunks=[];let bytes=0;r.ondataavailable=e=>{if(recorder!==r||!e.data.size)return;bytes+=e.data.size;recordingChunks.push(e.data);if(bytes>60*1024*1024&&r.state!=='inactive')r.stop();};r.onerror=()=>{clearRecord();toast('Recording failed');refresh();};r.onstop=()=>{if(recorder!==r||token!==generation)return;const blob=new Blob(recordingChunks,{type:r.mimeType.split(';')[0]||'video/webm'});clearRecord();if(wrap.classList.contains('open'))showReview(blob);refresh();};const duration=mode==='10m'?600:mode==='60s'?60:15;deadline=Date.now()+duration*1000;afterPause=duration*1000;r.start(1000);shutter.classList.add('rec');recordTimer=setInterval(()=>{if(r.state==='paused')return;const left=Math.max(0,deadline-Date.now());clock.textContent=(left/1000).toFixed(1)+'s';if(!left&&r.state!=='inactive')r.stop();},100);refresh();}catch(ex){clearRecord();toast('Recording unavailable: '+ex.message);refresh();}
  }
  pause.onclick=()=>{const r=recorder;if(!r)return;try{if(r.state==='recording'){afterPause=Math.max(0,deadline-Date.now());r.pause();}else if(r.state==='paused'){deadline=Date.now()+afterPause;r.resume();}refresh();}catch{toast('Pause unavailable');}};
  shutter.onclick=()=>{if(recActive()){if(recorder.state!=='inactive')recorder.stop();return;}if(!alive()||countdownTimer)return;if(!timerSeconds){beginCapture();return;}let n=timerSeconds;clock.textContent=String(n);countdownTimer=setInterval(()=>{n--;if(n<=0){clearInterval(countdownTimer);countdownTimer=0;clock.textContent='';beginCapture();refresh();}else clock.textContent=String(n);},1000);refresh();};
  document.addEventListener('visibilitychange',()=>{if(!wrap.classList.contains('open')||viewAct.classList.contains('active')||!review.hidden||!photoEditor.hidden)return;if(document.hidden){if(recorder){if(recorder.state!=='inactive')recorder.stop();return;}release();status.textContent='Camera paused';}else if(!recorder){startCam();}});
  window.addEventListener('pagehide',()=>{clearReview();release();});
  refresh();

})();
/* ===== LIVEOVER_V56_OFFICIAL_FRIENDS_AND_PROFILE_1TO1 ===== */
(function initOfficialFriendsAndProfile() {
  // 1. Friends Screen (02_friends.html 1:1)
  const fr = document.createElement('section');
  fr.id = 'tt-friends-screen';
  fr.innerHTML =
    '<header class="fr-header">' +
      '<div class="fr-avatars">' +
        '<div class="fr-mini-av">A</div>' +
        '<div class="fr-mini-av">M</div>' +
        '<div class="fr-mini-av">K</div>' +
      '</div>' +
      '<div class="fr-title">Friends</div>' +
      '<button type="button" class="fr-search" id="fr-search-btn" aria-label="Search">⌕</button>' +
    '</header>' +
    '<aside class="fr-rail">' +
      '<div class="fr-av-circle">F</div>' +
      '<button type="button" class="fr-rbtn" id="fr-like"><span class="fr-ricon">♥</span><span id="fr-like-cnt">15</span></button>' +
      '<button type="button" class="fr-rbtn" id="fr-comm"><span class="fr-ricon">💬</span><span>0</span></button>' +
      '<button type="button" class="fr-rbtn" id="fr-save"><span class="fr-ricon">⚑</span><span>0</span></button>' +
      '<button type="button" class="fr-rbtn" id="fr-share"><span class="fr-ricon">↗</span><span>1</span></button>' +
      '<div class="fr-disc">♪</div>' +
    '</aside>' +
    '<section class="fr-meta">' +
      '<div class="fr-author-row"><span class="fr-author">@friend</span><span class="fr-time">59m ago</span></div>' +
      '<p class="fr-cap">بيتي #new #fupシforyou</p>' +
      '<div class="fr-music">♪ original sound</div>' +
    '</section>';
  document.body.appendChild(fr);

  // 2. Profile Screen (05_profile.html 1:1)
  const pr = document.createElement('section');
  pr.id = 'tt-profile-screen';
  pr.innerHTML =
    '<header class="pr-top">' +
      '<button type="button" class="pr-chip" id="pr-rewards">Rewards added</button>' +
      '<div class="pr-name" id="pr-top-name">Profile</div>' +
      '<button type="button" class="pr-menu" id="pr-menu-btn" aria-label="Menu">☰</button>' +
    '</header>' +
    '<section class="pr-head">' +
      '<div class="pr-av-lg" id="pr-av">A</div>' +
      '<div class="pr-handle" id="pr-handle">@username</div>' +
      '<div class="pr-stats">' +
        '<div class="pr-stat"><strong id="pr-following">0</strong><span>Following</span></div>' +
        '<div class="pr-stat"><strong id="pr-followers">0</strong><span>Followers</span></div>' +
        '<div class="pr-stat"><strong id="pr-likes">0</strong><span>Likes</span></div>' +
      '</div>' +
      '<div class="pr-btns">' +
        '<button type="button" class="pr-act-btn" id="pr-edit-btn">Edit profile</button>' +
        '<button type="button" class="pr-act-btn" id="pr-share-btn">Share profile</button>' +
      '</div>' +
      '<p class="pr-bio" id="pr-bio">Bio text</p>' +
    '</section>' +
    '<div class="pr-ctabs">' +
      '<button type="button" class="pr-ctab active">▦</button>' +
      '<button type="button" class="pr-ctab">🔒</button>' +
      '<button type="button" class="pr-ctab">↻</button>' +
      '<button type="button" class="pr-ctab">♡</button>' +
    '</div>' +
    '<div class="pr-grid" id="pr-grid">' +
      '<div class="pr-cell">▷ 0</div>' +
      '<div class="pr-cell">▷ 0</div>' +
      '<div class="pr-cell">▷ 0</div>' +
    '</div>';
  document.body.appendChild(pr);

  function closeOfficialScreens() {
    fr.classList.remove('open');
    pr.classList.remove('open');
  }

  async function syncProfileData() {
    try {
      const r = await fetch('/api/users');
      const d = await r.json();
      const me = (d.users || []).find(u => u.id === 'test1');
      if (me) {
        document.getElementById('pr-av').textContent = me.username.slice(0, 1).toUpperCase();
        document.getElementById('pr-handle').textContent = '@' + me.username;
        document.getElementById('pr-following').textContent = (me.following || []).length;
        document.getElementById('pr-followers').textContent = (me.followers || []).length;
      }
      const frRes = await fetch('/api/feed');
      const fd = await frRes.json();
      const mine = (fd.items || []).filter(p => p.username === 'test1');
      if (mine.length > 0) {
        document.getElementById('pr-grid').innerHTML = mine.map(p =>
          '<div class="pr-cell">' + (p.src ? (p.type === 'photo' ? '<img src="' + p.src + '" alt="">' : '<video src="' + p.src + '" muted playsinline preload="metadata"></video>') : '') + '<span>▷ ' + (p.likes || 0) + '</span></div>'
        ).join('');
      }
    } catch {}
  }

  document.querySelector('[data-nav="home"]').addEventListener('click', e => {
    e.stopImmediatePropagation();
    closeOfficialScreens();
    document.querySelectorAll('.nav-item[data-nav]').forEach(b => b.classList.remove('active'));
    e.currentTarget.classList.add('active');
    if (typeof closePanel === 'function') closePanel();
    if (typeof loadFeed === 'function') loadFeed('for-you');
  }, true);

  document.querySelector('[data-nav="friends"]').addEventListener('click', e => {
    e.stopImmediatePropagation();
    closeOfficialScreens();
    fr.classList.add('open');
    document.querySelectorAll('.nav-item[data-nav]').forEach(b => b.classList.remove('active'));
    e.currentTarget.classList.add('active');
  }, true);

  document.querySelector('[data-nav="profile"]').addEventListener('click', async e => {
    e.stopImmediatePropagation();
    closeOfficialScreens();
    pr.classList.add('open');
    document.querySelectorAll('.nav-item[data-nav]').forEach(b => b.classList.remove('active'));
    e.currentTarget.classList.add('active');
    await syncProfileData();
  }, true);

  document.getElementById('fr-search-btn').onclick = () => document.getElementById('search-btn').click();
  document.getElementById('fr-like').onclick = () => {
    const el = document.getElementById('fr-like-cnt');
    el.textContent = el.textContent === '15' ? '16' : '15';
  };
  document.querySelectorAll('.pr-ctab').forEach(t => t.onclick = () => {
    document.querySelectorAll('.pr-ctab').forEach(x => x.classList.remove('active'));
    t.classList.add('active');
  });
  document.getElementById('pr-edit-btn').onclick = () => {
    const bio = prompt('Bio text:', document.getElementById('pr-bio').textContent);
    if (bio !== null) document.getElementById('pr-bio').textContent = bio;
  };
  document.getElementById('pr-share-btn').onclick = () => {
    if (navigator.clipboard) navigator.clipboard.writeText(location.href).catch(() => {});
    toast('Profile link copied');
  };
})();
/* ===== LIVEOVER_V57_OFFICIAL_LOGIC_PART1_REC_AND_USER ===== */
(function bindOfficialVideoRecordAndUser() {
  window.__me = () => fyAuthAvailable?(fySession?.username||''):(new URLSearchParams(location.search).get('user')||localStorage.getItem('lo_user')||'test1');

  // Switch active user via official Settings / Menu (☰) buttons without invented modals
  const switchUser=()=>fyAuthDrawer();
  const menuBtn = document.getElementById('pr-menu-btn');
  if (menuBtn) menuBtn.onclick = switchUser;
  document.querySelectorAll('#view-live .tool-item').forEach(item => {
    if (item.textContent.trim() === 'Settings') item.onclick = () => fyDrawer('LIVE settings',(b,d)=>{ const a=document.getElementById('tt-live-cam')?.srcObject?.getAudioTracks()[0]; if(a)fyButton(b,a.enabled?'Mute microphone':'Unmute microphone',()=>{a.enabled=!a.enabled;window.__loRefreshCameraControls?.();d.close()}); });
  });


})();
/* Replaced duplicate LIVE handlers with the room-scoped controller below. */
/* ===== LIVEOVER_V57_OFFICIAL_LOGIC_PART3_FRIENDS_PROFILE_REAL ===== */
(function bindOfficialFriendsAndProfileLogic() {
  const me = () => (window.__me ? window.__me() : 'test1');

  // 1. Profile Tabs (▦ Videos, 🔒 Private, ↻ Reposts, ♡ Liked) + Real Stats & Coins/Diamonds on "Rewards added"
  async function loadProfileTab(tabIndex) {
    const grid = document.getElementById('pr-grid');
    if (!grid) return;
    try {
      const [uRes, fRes] = await Promise.all([fetch('/api/users'), fetch('/api/feed')]);
      const ud = await uRes.json();
      const fd = await fRes.json();
      const userObj = (ud.users || []).find(u => u.id === me()) || { username: me(), following: [], followers: [], coins: 0, diamonds: 0 };
      const allPosts = fd.items || [];

      document.getElementById('pr-av').textContent = userObj.username.slice(0, 1).toUpperCase();
      document.getElementById('pr-handle').textContent = '@' + userObj.username;
      document.getElementById('pr-following').textContent = (userObj.following || []).length;
      document.getElementById('pr-followers').textContent = (userObj.followers || []).length;

      const myPosts = allPosts.filter(x => x.username === userObj.username);
      const totalLikes = myPosts.reduce((acc, x) => acc + (x.likes || 0), 0);
      document.getElementById('pr-likes').textContent = totalLikes;

      const rewardsBtn = document.getElementById('pr-rewards');
      if (rewardsBtn) {
        rewardsBtn.textContent = (userObj.coins || 0) + ' Coins · ' + (userObj.diamonds || 0) + ' Diamonds';
        rewardsBtn.onclick = () => window.__openGiftDrawer?.('recharge', me());
      }

      let list = myPosts;
      if (tabIndex === 1) list = [];
      else if (tabIndex === 2) list = allPosts.filter(x => (x.shares || 0) > 0);
      else if (tabIndex === 3) list = allPosts.filter(x => (x.likes || 0) > 0);

      grid.innerHTML = list.length
        ? list.map(x => '<div class="pr-cell">' + (x.src ? (x.type === 'photo' ? '<img src="' + x.src + '" alt="">' : '<video src="' + x.src + '" muted playsinline preload="metadata"></video>') : '') + '<span>▷ ' + (x.likes || 0) + '</span></div>').join('')
        : '<div class="pr-cell">▷ 0</div><div class="pr-cell">▷ 0</div><div class="pr-cell">▷ 0</div>';
    } catch {}
  }

  document.querySelectorAll('.pr-ctab').forEach((btn, idx) => {
    btn.onclick = () => {
      document.querySelectorAll('.pr-ctab').forEach(x => x.classList.remove('active'));
      btn.classList.add('active');
      loadProfileTab(idx);
    };
  });

  const profBtn = document.querySelector('[data-nav="profile"]');
  if (profBtn) profBtn.addEventListener('click', () => setTimeout(() => loadProfileTab(0), 50));

  // 2. Friends Screen real data & server-persisted Like/Save/Share
  let friendPost = null;
  const friendsBtn = document.querySelector('[data-nav="friends"]');
  if (friendsBtn) {
    friendsBtn.addEventListener('click', async () => {
      try {
        const r = await fetch('/api/feed');
        const d = await r.json();
        const other = (d.items || []).find(x => x.username !== me()) || (d.items || [])[0];
        if (other) {
          friendPost = other;
          const au = document.querySelector('#tt-friends-screen .fr-author');
          const cap = document.querySelector('#tt-friends-screen .fr-cap');
          const mus = document.querySelector('#tt-friends-screen .fr-music');
          const av = document.querySelector('#tt-friends-screen .fr-av-circle');
          const lc = document.getElementById('fr-like-cnt');
          if (au) au.textContent = '@' + other.username;
          if (cap) cap.textContent = other.caption || '';
          if (mus) mus.textContent = '♪ ' + (other.sound || 'original sound');
          if (av) av.textContent = other.username.slice(0, 1).toUpperCase();
          if (lc) lc.textContent = other.likes || 0;
        }
      } catch {}
    });
  }

  const frLike = document.getElementById('fr-like');
  if (frLike) {
    frLike.onclick = async () => {
      if (!friendPost) return;
      const r = await fetch('/api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'like', postId: friendPost.id, user: me() }) });
      const d = await r.json();
      if (d.ok) document.getElementById('fr-like-cnt').textContent = d.likes;
    };
  }
})();
/* Legacy local-only stage removed. */
/* ===== LIVEOVER_V59_OFFICIAL_VIEWER_WATCH_LIVE ===== */
(function initOfficialWatchLive() {
  const me = () => (window.__me ? window.__me() : 'test1');
  const watch = document.createElement('section');
  watch.id = 'tt-watch';
  watch.innerHTML =
    '<video id="tt-watch-vid" autoplay playsinline></video>' +
    '<header class="live-hdr">' +
      '<div class="host-pill">' +
        '<div class="host-av" id="w-av">H</div>' +
        '<div class="host-meta"><span class="host-name" id="w-host">@host</span><span class="host-likes" id="w-likes">0</span></div>' +
        '<button type="button" class="w-follow-pill" id="w-follow">+ Follow</button>' +
      '</div>' +
      '<div class="hdr-right">' +
        '<div class="viewer-pill" id="w-viewers">0</div>' +
        '<button type="button" class="icon-round" id="w-close" aria-label="Close">✕</button>' +
      '</div>' +
    '</header>' +
    '<div class="sub-chips"><button type="button" class="lo-guild-viewer" id="w-guild" disabled aria-label="GUILD club">GUILD</button></div>' +
    '<div class="pk-bar-wrap" id="w-pk-wrap" style="display:none;margin-top:auto">' +
      '<div class="pk-bar"><div class="pk-left" id="w-pk-l">0</div><div class="pk-right" id="w-pk-r">0</div><div class="pk-timer" id="w-pk-t">03:00</div></div>' +
    '</div>' +
    '<div class="chat-area" id="w-chat"></div>' +
    '<form class="live-footer" id="w-form">' +
      '<input class="comment-input" id="w-say" type="text" placeholder="Add comment..." />' +
      '<button type="button" class="foot-btn" id="w-rose">Rose</button>' +
      '<button type="button" class="foot-btn" id="w-gift">Gift</button>' +
      '<button type="button" class="foot-btn" id="w-share">Share</button>' +
    '</form>';
  document.body.appendChild(watch);


  // Single realtime controller. Every transition follows the server's authenticated state.
  const cam=document.getElementById('tt-live-cam'),active=document.getElementById('view-active');
  const go=document.getElementById('gl-go-btn'),wrap=document.getElementById('tt-create'),stageArea=active.querySelector('.pk-area'),score=active.querySelector('.pk-bar-wrap'),chat=document.getElementById('act-chat');
  const wvideo=document.getElementById('tt-watch-vid');
  let own=null, watched=null, es=null, snapshot=null, lastSeq=0, queue=Promise.resolve(), localGuest=null, starting=false, stageId=null, currentInvite=null, heartbeat=null;
  const peers=new Map(), earlyIce=new Map();
  let liveEntrySeq=0,liveEntryBusy=false,liveSwipeStart=null;
  let pkViewerMedia=null,pkViewerRetry=null;
  stageArea.id='act-pk-area';stageArea.replaceChildren();stageArea.style.display='none';score.style.display='none';chat.replaceChildren();
  active.querySelector('.host-likes').textContent='0';/* model chips retained *//* GUILD control remains in the verified viewer header. */
  /* original measured SVG dock retained */
  async function api(url,data){const opts={credentials:'same-origin',cache:'no-store'};if(data!==undefined)Object.assign(opts,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const r=await fetch(url,opts);let j;try{j=await r.json()}catch{throw Error('Service unavailable')}if(!r.ok||j.ok===false)throw Error(j.error||('HTTP '+r.status));return j;}
  const err=e=>toast(e?.message||'LIVE connection unavailable');
  const key=()=>crypto.randomUUID();
   let watchConnection=null,watchEpoch=0,watchAttempts=0,watchRetry=null;
   function cancelWatchRetry(){if(watchRetry){clearTimeout(watchRetry);watchRetry=null;}}
   function scheduleWatchRetry(delay=3000){if(!watched||watchRetry)return;if(watchAttempts>=3){stateText('Connection interrupted. Tap video to reconnect');return;}stateText('Reconnecting…');const epoch=watchEpoch;watchRetry=setTimeout(()=>{watchRetry=null;if(watched&&epoch===watchEpoch)requestWatch();},delay);}
   async function requestWatch(reset=false){if(!watched)return;if(reset)watchAttempts=0;cancelWatchRetry();if(watchAttempts>=3){stateText('Tap video to reconnect');return;}watchAttempts++;const room=watched,epoch=watchEpoch,id=key();watchConnection=id;clearPkViewer();clearInterval(heartbeat);heartbeat=null;for(const [pid,p]of peers)if(p.channel==='watch'&&p.roomId===room.id)destroy(pid);wvideo.srcObject=null;stateText(watchAttempts===1?'Connecting…':'Reconnecting…');try{await api('/api/live/signal',{to:room.host,kind:'watch-req',channel:'watch',roomId:room.id,connectionId:id,payload:{}});if(watched?.id===room.id&&watchEpoch===epoch&&watchConnection===id){const p=peers.get(id);if(p?.pc.connectionState!=='connected')scheduleWatchRetry(15000);}}catch(e){if(watched?.id===room.id&&watchEpoch===epoch&&watchConnection===id)scheduleWatchRetry();}}

  function localTracks(){return cam.srcObject||localGuest;}
  function healthy(s){return !!s&&s.getVideoTracks().some(t=>t.readyState==='live')&&s.getAudioTracks().some(t=>t.readyState==='live');}
  const signal=(p,kind,payload)=>api('/api/live/signal',{to:p.target,roomId:p.roomId,channel:p.channel,connectionId:p.id,kind,payload});

  // Multi-Guest only. Module source also kept in indicator.mjs; classic app.js is served by existing static MIME map.
  function speakingIndicator(env=globalThis){
 const entries=new Map();let ctx,raf=null;
 const resume=()=>{
  if(ctx&&ctx.state!=='running'&&ctx.state!=='closed')
   ctx.resume().catch(()=>{});
 };
 const gestures=()=>{
  for(const event of ['pointerdown','keydown']){
   env.removeEventListener(event,resume,true);
   if(ctx&&ctx.state!=='running'&&ctx.state!=='closed')
    env.addEventListener(event,resume,true);
  }
 };
 const paint=(e,on)=>{
  e.target?.classList.toggle('mg-speaking',on);
  e.active=on;
 };
 const release=e=>{
  e.track.removeEventListener?.('mute',e.clear);
  e.track.removeEventListener?.('ended',e.ended);
  paint(e,false);
  e.source?.disconnect();
  e.analyser?.disconnect();
 };
 function remove(id){
  const e=entries.get(id);
  if(e){
   release(e);
   entries.delete(id);
  }
  if(!entries.size){
   if(raf!==null)env.cancelAnimationFrame(raf);
   raf=null;
   if(ctx){
    ctx.removeEventListener('statechange',changed);
    const old=ctx;
    ctx=null;
    gestures();
    old.close().catch(()=>{});
   }
  }
 }
 function changed(){
  gestures();
  if(ctx?.state!=='running')
   for(const e of entries.values()){
    paint(e,false);
    e.last=-Infinity;
   }
 }
 function set(id,stream,target,enabled){
  const track=stream?.getAudioTracks()
   .find(t=>t.readyState==='live');
  let e=entries.get(id);
  if(e&&(e.track!==track||!target)){
   remove(id);
   e=null;
  }
  if(!track||!target)return;
  if(e&&e.target!==target){
   e.target?.classList.remove('mg-speaking');
   e.target=target;
   paint(e,e.active);
  }
  if(!e){
   const C=env.AudioContext||env.webkitAudioContext;
   if(!C)return;
   let source,analyser;
   try{
    if(!ctx){
     ctx=new C();
     ctx.addEventListener('statechange',changed);
     gestures();
    }
    source=ctx.createMediaStreamSource(
     new env.MediaStream([track])
    );
    analyser=ctx.createAnalyser();
    analyser.fftSize=512;
    source.connect(analyser);
    e={
     track,target,source,analyser,
     data:new Float32Array(512),
     last:-Infinity,active:false
    };
    e.clear=()=>{paint(e,false);e.last=-Infinity;};
    e.ended=()=>remove(id);
    track.addEventListener?.('mute',e.clear);
    track.addEventListener?.('ended',e.ended);
    entries.set(id,e);
   }catch{
    try{source?.disconnect();}catch{}
    try{analyser?.disconnect();}catch{}
    if(e){
     track.removeEventListener?.('mute',e.clear);
     track.removeEventListener?.('ended',e.ended);
    }
    if(!entries.size)remove(id);
    return;
   }
  }
  e.enabled=enabled;
  if(!enabled){
   paint(e,false);
   e.last=-Infinity;
  }
  if(raf===null)
   raf=env.requestAnimationFrame(tick);
 }
 function tick(now){
  raf=null;
  for(const [id,e] of entries){
   if(e.target.isConnected===false||
      e.track.readyState!=='live'){
    remove(id);
    continue;
   }
   if(ctx?.state!=='running'||
      !e.enabled||
      !e.track.enabled||
      e.track.muted){
    paint(e,false);
    e.last=-Infinity;
    continue;
   }
   e.analyser.getFloatTimeDomainData(e.data);
   const rms=Math.sqrt(
    e.data.reduce((s,x)=>s+x*x,0)/e.data.length
   );
   if(rms>=(e.active?.02:.035))e.last=now;
   paint(e,now-e.last<=280);
  }
  if(entries.size&&raf===null)
   raf=env.requestAnimationFrame(tick);
 }
 return {
  set,
  remove,
  clear(){
   for(const id of [...entries.keys()])remove(id);
  },
  ids:()=>[...entries.keys()]
 };
}
  const mgIndicator=speakingIndicator(window);
  const mgBindings=new Map();
  let mgViewerHost=null;
  function mgAvatar(cell,user,visible){
    let avatar=cell.querySelector('[data-mg-avatar]');
    if(!avatar&&visible){
      avatar=document.createElement('div');avatar.dataset.mgAvatar='1';avatar.className='mg-camera-avatar';
      const profile=user===me()?fySession:fyPublicUsers.get(fyName(user));
      const initials=document.createElement('span');initials.textContent=String(user||'').replace(/^@/,'').slice(0,2).toUpperCase();
      avatar.append(initials);
      if(profile?.avatar){const img=document.createElement('img');img.alt='';img.onerror=()=>img.replaceWith(initials);img.src=profile.avatar;avatar.replaceChildren(img);}
      cell.append(avatar);
    }
    if(avatar)avatar.hidden=!visible;
    return avatar;
  }
  function mgRemove(id){mgIndicator.remove(id);const old=mgBindings.get(id);old?.avatar?.remove();mgBindings.delete(id);}
  function mgClear(scope){
    for(const [id,entry]of mgBindings)if(!scope||entry.scope===scope)mgRemove(id);
    if(!scope||scope==='viewer'){mgViewerHost?.remove();mgViewerHost=null;}
  }
  function mgReceiver(scope,user,stream){
    const audio=stream?.getAudioTracks().find(t=>t.readyState==='live');
    if(user===me())return true;
    const channel=scope==='host'?'stage':user===watched?.host?'watch':'guest-watch';
    const room=scope==='host'?own?.id:watched?.id;
    return [...peers.values()].some(p=>p.channel===channel&&p.target===user&&p.roomId===room&&p.pc.connectionState==='connected'&&p.pc.getReceivers().some(r=>r.track===audio));
  }
  function mgBind(scope,user,cell,video,media){
    if(!user||!cell||!video)return;
    const id=scope+':'+user,stream=video.srcObject;
    if(user!==me()&&!mgReceiver(scope,user,stream)){mgRemove(id);return;}
    const audioTrack=stream?.getAudioTracks().find(t=>t.readyState==='live');
    const videoTrack=stream?.getVideoTracks().find(t=>t.readyState==='live');
    const audioEnabled=Boolean(audioTrack&&media?.audio?.enabled!==false&&!media?.audio?.hostPaused);
    const cameraOff=Boolean(media?.video?.enabled===false||media?.video?.hostPaused||(videoTrack&&!videoTrack.enabled));
    const previous=mgBindings.get(id);
    if(previous&&previous.cell!==cell)mgRemove(id);
    const avatar=mgAvatar(cell,user,cameraOff);
    mgBindings.set(id,{scope,user,cell,video,avatar});
    mgIndicator.set(id,stream,cameraOff?avatar:cell,audioEnabled);
  }
  function mgSync(){
    const stages=snapshot?.guestStages||[],wanted=new Set();
    if(own&&stageArea.dataset.guestMode==='1'&&stageArea.style.display!=='none'){
      for(const cell of stageArea.children){
        const user=cell.dataset.participant,video=cell.querySelector('video');
        if(!user||!video)continue;
        if(user===me()&&video.srcObject!==cam.srcObject)video.srcObject=cam.srcObject;
        const seat=stages.find(s=>s.peer===user&&s.host===me()&&s.roomId===own.id);
        wanted.add('host:'+user);mgBind('host',user,cell,video,seat?.media);
      }
    }
    if(watched&&!viewerGuestPanel.hidden){
      if(!mgViewerHost){
        mgViewerHost=document.createElement('div');mgViewerHost.className='mg-viewer-host-target';mgViewerHost.setAttribute('aria-hidden','true');wvideo.after(mgViewerHost);
      }
      if(viewerGuestPanel.dataset.fixedGrid9==='1'){for(const prop of ['top','left','width','height'])mgViewerHost.style.setProperty(prop,wvideo.style.getPropertyValue(prop));}else{for(const prop of ['top','left','width','height'])mgViewerHost.style.removeProperty(prop);}wanted.add('viewer:'+watched.host);mgBind('viewer',watched.host,mgViewerHost,wvideo,null);
      for(const cell of viewerGuestPanel.children){
        const user=cell.dataset.participant,video=cell.querySelector('video');if(!user||!video)continue;
        const seat=stages.find(s=>s.peer===user&&s.roomId===watched.id);if(!seat)continue;
        wanted.add('viewer:'+user);mgBind('viewer',user,cell,video,seat.media);
      }
    }else if(mgViewerHost){mgViewerHost.remove();mgViewerHost=null;}
    for(const id of mgBindings.keys())if(!wanted.has(id))mgRemove(id);
  }
  let mgSyncPending=false;
  function mgScheduleSync(){
    if(mgSyncPending)return;mgSyncPending=true;
    queueMicrotask(()=>{mgSyncPending=false;mgSync();});
  }
  const mgCss=document.createElement('style');mgCss.id='mg-speaking-style';mgCss.textContent=".mg-camera-avatar {\n  position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);\n  width:56px;height:56px;border-radius:50%;background:#00F2EA;color:#00282A;\n  display:grid;place-items:center;font-size:20px;font-weight:600;pointer-events:none;z-index:3;overflow:hidden;\n}\n.mg-camera-avatar[hidden]{display:none!important}\n#act-pk-area[data-guest-mode=\"1\"] [data-participant]:has(>.mg-camera-avatar:not([hidden]))>.lo-stage-media-status,.lo-viewer-guest-panel [data-participant]:has(>.mg-camera-avatar:not([hidden]))>[role=status]{clip-path:inset(50%);white-space:nowrap;overflow:hidden}\n#tt-create #view-active .pk-side .mg-camera-avatar>span{position:static;inset:auto;z-index:auto}\n.mg-camera-avatar>img{width:100%;height:100%;object-fit:cover;border-radius:50%}\n.mg-viewer-host-target{position:absolute;top:112px;left:0;width:calc((100% - 2px)/2);height:290px;z-index:2;pointer-events:none}\n.mg-camera-avatar.mg-speaking::after{border-radius:50%}\n@property --mg-angle{syntax:'<angle>';inherits:false;initial-value:0deg}\n@keyframes mg-spin{to{--mg-angle:360deg}}\n.mg-speaking::after{\n  content:'';position:absolute;inset:0;padding:3px;border-radius:inherit;pointer-events:none;z-index:4;\n  background:conic-gradient(from var(--mg-angle),#00F2EA,#008FDD,#00BFFF,#00F2EA);\n  -webkit-mask:linear-gradient(#fff 0 0) content-box,linear-gradient(#fff 0 0);\n  -webkit-mask-composite:xor;\n  mask:linear-gradient(#fff 0 0) content-box,linear-gradient(#fff 0 0);\n  mask-composite:exclude;\n  animation:mg-spin 2s linear infinite;\n}\n@media(prefers-reduced-motion:reduce){.mg-speaking::after{animation:none}}\n";document.head.append(mgCss);

  function destroy(id){const p=peers.get(id);if(p){if(p.channel==='stage')mgRemove('host:'+p.target);if(p.channel==='guest-watch'&&!p.sendLocal)mgRemove('viewer:'+p.target);if(p.channel==='watch'&&!p.sendLocal)mgRemove('viewer:'+p.target);peers.delete(id);p.pc.onconnectionstatechange=null;p.pc.close();}earlyIce.delete(id);}
  function stopAll(){clearPkViewer();mgClear();for(const id of [...peers.keys()])destroy(id);clearInterval(heartbeat);heartbeat=null;}
  let miniRequest=0;
  function closeLiveMini(){miniRequest++;document.getElementById('lo-live-mini')?.close();}
  async function openLiveMini(user){
    const room=own||watched,session=fySession?.id,epoch=fySessionEpoch,seq=++miniRequest;
    if(!room?.id||!session||!user)return;
    const valid=()=>miniRequest===seq&&fySession?.id===session&&fySessionEpoch===epoch&&(own||watched)?.id===room.id;
    try{
      const j=await api('/api/live/mini-profile?roomId='+encodeURIComponent(room.id)+'&user='+encodeURIComponent(user));
      if(!valid()||j.roomId!==room.id||j.profile?.id!==user)return;
      const p=j.profile,perm=j.permissions||{};
      let d=document.getElementById('lo-live-mini');
      if(!d){d=document.createElement('dialog');d.id='lo-live-mini';document.body.append(d);d.addEventListener('cancel',()=>miniRequest++);d.addEventListener('click',e=>{if(e.target===d)closeLiveMini();});}
      d.replaceChildren();d.setAttribute('aria-label','LIVE participant profile');d.dataset.profileHost=j.role==='HOST'?'1':'0';
      const identity=fyEl('div',undefined,'lo-mini-identity'),avatar=fyEl('div',undefined,'lo-mini-avatar');
      const initial=String(p.displayName||p.username||p.id).slice(0,1).toUpperCase();const source=fyMedia(p.avatar);avatar.textContent=initial;if(source){const im=document.createElement('img');im.alt='';im.onerror=()=>avatar.replaceChildren(document.createTextNode(initial));im.src=source;avatar.replaceChildren(im);}
      const labels=fyEl('div',undefined,'lo-mini-labels');labels.append(fyEl('strong',p.displayName||p.username,'lo-mini-name'),fyEl('span',p.username,'lo-mini-user'));
      const close=fyEl('button','×','lo-mini-close');close.type='button';close.setAttribute('aria-label','Close profile');close.onclick=closeLiveMini;
      identity.append(avatar,labels,close);
      const stats=fyEl('div',undefined,'lo-mini-stats');
      if(Number.isSafeInteger(p.followersCount)&&Number.isSafeInteger(p.followingCount))stats.append(fyEl('strong',p.followersCount.toLocaleString()+' followers · '+p.followingCount.toLocaleString()+' following'));
      if(p.bio)stats.append(fyEl('span',p.bio,'lo-mini-bio'));d.append(identity,stats);
      const gb=j.guild?.level?j.guild:(['ACTIVE','PAUSED'].includes(j.guild?.status)?{level:j.guild.currentLevel,tier:j.guild.tier,paused:j.guild.status==='PAUSED'}:null);const shield=guildBadge(gb);if(shield)labels.append(shield);
      const lvl=j.diamond?.level??(j.diamond?.badgeVisible===true?j.diamond.currentLevel:null);
      if(Number.isInteger(lvl)&&lvl>0&&lvl<=50){const card=fyEl('div',undefined,'lo-mini-real-level');card.append(fyEl('strong','Lv.'+lvl));d.append(card);}
      const actions=fyEl('div',undefined,'lo-mini-actions');
      if(perm.mention===true&&watched){const mention=fyEl('button','@');mention.type='button';mention.setAttribute('aria-label','Mention');mention.onclick=()=>{if(!valid())return;const input=document.getElementById('w-say');if(!input||input.disabled)return;input.value='@'+p.username+' '+input.value;closeLiveMini();input.focus();};actions.append(mention);}
      if(perm.follow===true){const follow=fyEl('button',perm.following?'Following':'Follow');follow.type='button';follow.onclick=async()=>{if(!valid()||follow.disabled)return;follow.disabled=true;const res=await fyAction(null,'follow',{target:p.id,on:!perm.following});if(valid()&&res)await openLiveMini(p.id);else if(valid())follow.disabled=false;};actions.append(follow);}
      if(actions.children.length)d.append(actions);
      if(!d.open)d.showModal();
    }catch(e){if(valid())err(e);}
  }
  function renderChat(el,msgs){el.replaceChildren();for(const m of (msgs||[]).slice(-30)){const row=fyEl('div',undefined,'chat-msg'),name=fyEl('button','@'+m.user,'lo-chat-identity');name.type='button';name.onclick=()=>openLiveMini(m.user);const shield=guildBadge(m.guildBadge);if(shield)row.append(shield);row.append(name,document.createTextNode(' '+m.text));el.append(row);}el.scrollTop=el.scrollHeight;}
  function guildBadge(b){if(!b||!Number.isInteger(b.level)||b.level<1||b.level>50||b.tier!==Math.ceil(b.level/10))return null;const el=fyEl('span',undefined,'lo-guild-badge'+(b.paused===true?' is-paused':'')),img=document.createElement('img');img.src='/badges/guild-'+['I','II','III','IV','V'][b.tier-1]+'.png';img.alt='GUILD '+b.tier;el.append(img,fyEl('span','Lv.'+b.level));return el;}
  let guildDialog=null,guildPanelRoom=null,guildPanelContent=null;
  function paintGuild(st){const room=own||watched,c=st?.guildClub,valid=!!room&&c?.hostId===room.host;
    const hostButton=document.getElementById('act-guild'),viewerButton=document.getElementById('w-guild');
    if(own&&hostButton){hostButton.textContent=valid?'GUILD '+c.memberCount:'GUILD';hostButton.disabled=!valid;}
    if(watched&&viewerButton){viewerButton.textContent=valid&&c.member?.currentLevel?'GUILD · Lv.'+c.member.currentLevel:'GUILD';viewerButton.disabled=!valid;}
    if(!guildDialog?.open)return;
    if(!room||room.id!==guildPanelRoom){guildDialog.close();return;}
    const body=guildDialog.querySelector('.fy-drawer-body');if(!body)return;const content=JSON.stringify(valid?c:null);if(content===guildPanelContent)return;guildPanelContent=content;body.replaceChildren();
    if(!valid){body.append(fyEl('p','GUILD temporarily unavailable'));return;}
    body.append(fyEl('p','@'+c.hostId+' · '+c.memberCount+' members · '+c.activeCount+' active','lo-guild-summary'));
    if(own)return;
    const m=c.member;
    if(!m||m.status==='NO_VERIFIED_MEMBERSHIP'){body.append(fyEl('p','Join this creator’s GUILD with a 1 Coin GUILD Shield.'));fyButton(body,'Choose Shield · 1 Coin',()=>{guildDialog.close();window.__openGiftDrawer?.('guild');});return;}
    const shield=guildBadge({level:m.currentLevel,tier:m.tier,paused:m.status==='PAUSED'});if(shield)body.append(shield);
    body.append(fyEl('p',m.totalXP.toLocaleString()+' GUILD XP · '+m.status));
    const progress=document.createElement('progress');progress.max=100;progress.value=m.progressPercent;progress.setAttribute('aria-label','GUILD level progress');body.append(progress,fyEl('p',m.nextThreshold===null?'Maximum level':m.remainingXP.toLocaleString()+' XP to next level'));
    const q=m.missions;
    if(q){for(const [title,detail] of [['Daily Shield',q.heart?'Complete':'25 XP · 1 Coin'],['Watch',Math.floor(q.watchMs/60000)+' / 25 min · '+q.watchXP+' / 40 XP'],['First chat',q.chat?'Complete':'10 XP'],['Gifts to creator',q.giftXP+' / '+q.giftCap+' XP']]){const r=fyEl('div',undefined,'lo-guild-mission');r.append(fyEl('strong',title),fyEl('span',detail));body.append(r);}
      if(!q.heart)fyButton(body,'Choose daily Shield · 1 Coin',()=>{guildDialog.close();window.__openGiftDrawer?.('guild');});}
    body.append(fyEl('p','Daily missions reset at 00:00 UTC. Earn XP to keep your GUILD active.','lo-guild-note'));
  }
  async function openGuildPanel(){const r=own||watched;if(!r)return;try{const st=await api('/api/live/state');if((own||watched)?.id!==r.id)return;let d=document.getElementById('lo-guild-panel');if(!d){d=document.createElement('dialog');d.id='lo-guild-panel';d.setAttribute('aria-label','GUILD');document.body.append(d);}const hd=fyEl('header'),x=fyEl('button','×');x.type='button';x.setAttribute('aria-label','Close GUILD');x.onclick=()=>d.close();hd.append(fyEl('strong','GUILD'),x);d.replaceChildren(hd,fyEl('div',undefined,'fy-drawer-body'));guildDialog=d;guildPanelRoom=r.id;guildPanelContent=null;if(!d.open)d.showModal();paintGuild(st);}catch(e){err(e);}}
  function closeGuildPanel(){guildDialog?.close();guildPanelRoom=null;}
  function stateText(t){let n=document.getElementById('lo-rtc-status');if(!n){n=fyEl('p');n.id='lo-rtc-status';n.style.cssText='position:absolute;top:44%;left:10%;width:80%;color:#fff;text-align:center;pointer-events:none;z-index:20';watch.append(n);}n.textContent=t;n.hidden=!t;}
     function applyGuestMedia(s){if(!s||s.kind!=='guest'||!s.media)return;if(s.peer===me()&&localGuest)for(const kind of ['audio','video']){const t=localGuest.getTracks().find(x=>x.kind===kind);if(t)t.enabled=s.media[kind].enabled&&!s.media[kind].hostPaused;}if(s.host===me()){const cell=[...stageArea.querySelectorAll('[data-participant]')].find(x=>x.dataset.participant===s.peer),v=cell?.querySelector('video'),status=cell?.querySelector('.lo-stage-media-status');if(v){v.muted=!s.media.audio.enabled||s.media.audio.hostPaused;v.style.visibility=s.media.video.enabled&&!s.media.video.hostPaused?'visible':'hidden';}if(status){if(!s.media.video.enabled||s.media.video.hostPaused){status.hidden=false;status.textContent=s.media.video.hostPaused?'Camera paused by HOST':'Camera off';}else if(v?.srcObject&&v.readyState>=2)status.hidden=true;else{status.hidden=false;status.textContent='Connecting…';}}}mgScheduleSync();}
  // Fixed Grid 3x3: native 512x1108 source, visible cross-sections x7..505, y235..709.
  const grid9Scale=(n,extent)=>String(n*100/extent)+'%';
  function grid9Panel(panel){
    Object.assign(panel.style,{left:grid9Scale(7,512),right:'auto',top:grid9Scale(235,1108),width:grid9Scale(498,512),height:grid9Scale(474,1108),gridTemplateColumns:'repeat(3,minmax(0,1fr))',gridTemplateRows:'repeat(3,minmax(0,1fr))',columnGap:grid9Scale(3,498),rowGap:grid9Scale(3,474)});
    panel.dataset.fixedGrid9='1';
  }
  function grid9Fill(panel,occupied,offset){
    for(const cell of [...panel.children])if(cell.dataset.grid9Empty==='1')cell.remove();
    occupied.forEach((cell,index)=>{const slot=index+offset;cell.style.gridColumn=String(slot%3+1);cell.style.gridRow=String(Math.floor(slot/3)+1);if(offset)cell.style.pointerEvents='auto';});
    for(let i=occupied.length+offset;i<9;i++){
      const empty=fyEl('div');empty.dataset.grid9Empty='1';empty.setAttribute('aria-hidden','true');
      Object.assign(empty.style,{gridColumn:String(i%3+1),gridRow:String(Math.floor(i/3)+1),background:'#09182b',minWidth:'0',minHeight:'0',pointerEvents:'none'});
      panel.append(empty);
    }
  }
  function grid9Reset(panel,viewer=false){
    if(panel.dataset.fixedGrid9!=='1')return;
    delete panel.dataset.fixedGrid9;
    for(const cell of [...panel.children]){
      if(cell.dataset.grid9Empty==='1')cell.remove();else{cell.style.removeProperty('grid-column');cell.style.removeProperty('grid-row');if(viewer)cell.style.removeProperty('pointer-events');}
    }
    for(const prop of ['left','right','top','width','height','grid-template-columns','grid-template-rows','column-gap','row-gap','pointer-events'])panel.style.removeProperty(prop);
    if(viewer)Object.assign(panel.style,{top:'112px',left:'calc((100% + 2px)/2)',width:'calc((100% - 2px)/2)',height:'290px',gap:'2px',gridTemplateColumns:'1fr'});
  }
     function guestStageRender(seats,layout){if(!own||!seats.length)return;if(layout!=='grid9')grid9Reset(stageArea);const id='guest:'+seats.map(x=>x.id).join(',');if(stageArea.dataset.guestMode!=='1'){stageArea.replaceChildren();stageArea.dataset.guestMode='1';}stageId=id;stageArea.style.display='grid';stageArea.style.gridTemplateColumns='1fr 1fr';const fixed=layout!=='grid9'&&(layout==='fixed3'||seats.length===2);stageArea.style.gridTemplateRows=fixed?'1fr 1fr':'1fr';stageArea.style.height='290px';cam.style.display='none';const users=[me(),...seats.map(s=>s.peer)];if(fixed&&seats.length===1)users.push('');for(const cell of [...stageArea.children])if(!users.includes(cell.dataset.participant))cell.remove();for(const [pid,p]of peers)if(p.channel==='stage'&&!seats.some(s=>s.peer===p.target&&s.roomId===p.roomId))destroy(pid);for(let n=0;n<users.length;n++){const user=users[n];let cell=[...stageArea.children].find(x=>x.dataset.participant===user);if(!cell){cell=fyEl('div',undefined,'pk-side');cell.dataset.participant=user;if(!user){cell.setAttribute('aria-label','Available guest seat');}else{const v=document.createElement('video');v.autoplay=true;v.playsInline=true;v.muted=user===me();v.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:cover';if(user===me())v.srcObject=cam.srcObject;cell.append(v,fyEl('span','@'+user));if(user!==me()){const status=fyEl('p','Connecting…','lo-stage-media-status');status.setAttribute('role','status');status.style.cssText='position:absolute;inset:45% 4% auto;text-align:center;color:#fff;z-index:2';cell.append(status);v.addEventListener('loadeddata',()=>{if(v.srcObject?.getVideoTracks().some(t=>t.readyState==='live')){status.hidden=true;applyGuestMedia((snapshot?.guestStages||[]).find(x=>x.peer===user));}});}}stageArea.append(cell);}cell.style.gridColumn=n===0?'1':'2';cell.style.gridRow=n===0&&fixed?'1 / span 2':n<=1?'1':'2';}if(layout==='grid9'){grid9Panel(stageArea);grid9Fill(stageArea,users.map(user=>[...stageArea.children].find(cell=>cell.dataset.participant===user)).filter(Boolean),0);}for(const s of seats)applyGuestMedia(s);mgScheduleSync();}
     const guestWatchIds=new Map();
   const viewerGuestPanel=fyEl('div',undefined,'lo-viewer-guest-panel');viewerGuestPanel.hidden=true;viewerGuestPanel.style.cssText='position:absolute;top:112px;left:calc((100% + 2px)/2);width:calc((100% - 2px)/2);height:290px;z-index:2;display:none;gap:2px;grid-template-columns:1fr;overflow:hidden';watch.append(viewerGuestPanel);
   function clearViewerGuests(){grid9Reset(viewerGuestPanel,true);mgClear('viewer');for(const [user,x]of guestWatchIds){destroy(x.id);}guestWatchIds.clear();viewerGuestPanel.replaceChildren();viewerGuestPanel.hidden=true;viewerGuestPanel.style.display='none';for(const prop of ['top','left','width','height','right','bottom'])wvideo.style.removeProperty(prop);}
   function viewerGuestMedia(s){const cell=[...viewerGuestPanel.children].find(x=>x.dataset.participant===s.peer),v=cell?.querySelector('video'),status=cell?.querySelector('[role=status]');if(!v||!s.media)return;v.muted=s.peer===me()||!s.media.audio.enabled||s.media.audio.hostPaused;v.style.visibility=s.media.video.enabled&&!s.media.video.hostPaused?'visible':'hidden';if(status){if(!s.media.video.enabled||s.media.video.hostPaused){status.hidden=false;status.textContent=s.media.video.hostPaused?'Camera paused by HOST':'Camera off';}else if(v.srcObject&&v.readyState>=2)status.hidden=true;else{status.hidden=false;status.textContent='Connecting…';}}mgScheduleSync();}
   async function renderViewerGuests(st){if(!watched)return;const room=watched.id,seats=(st.guestStages||[]).filter(s=>s.roomId===room);if(!seats.length){clearViewerGuests();return;}if(st.guestLayout!=='grid9')grid9Reset(viewerGuestPanel,true);const fixed=st.guestLayout!=='grid9'&&(st.guestLayout==='fixed3'||seats.length===2);wvideo.style.top='112px';wvideo.style.left='0';wvideo.style.width='calc((100% - 2px)/2)';wvideo.style.height='290px';wvideo.style.right='auto';wvideo.style.bottom='auto';viewerGuestPanel.hidden=false;viewerGuestPanel.style.display='grid';viewerGuestPanel.style.gridTemplateRows=fixed?'1fr 1fr':'1fr';const targets=seats.map(s=>s.peer);if(fixed&&seats.length===1)targets.push('');for(const cell of [...viewerGuestPanel.children])if(!targets.includes(cell.dataset.participant))cell.remove();for(const [user,x]of guestWatchIds)if(!targets.includes(user)){destroy(x.id);guestWatchIds.delete(user);}
      for(const user of targets){let cell=[...viewerGuestPanel.children].find(x=>x.dataset.participant===user);if(!cell){cell=fyEl('div');cell.dataset.participant=user;cell.style.cssText='position:relative;overflow:hidden;background:#141414;min-height:0';if(user){const v=document.createElement('video');v.autoplay=true;v.playsInline=true;v.muted=user===me();v.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:cover';const name=fyEl('span','@'+user);name.style.cssText='position:absolute;left:8px;bottom:8px;color:white;z-index:2;text-shadow:0 1px 2px #000';const status=fyEl('p','Connecting…');status.setAttribute('role','status');status.style.cssText='position:absolute;top:44%;left:4%;right:4%;color:white;text-align:center;z-index:2';cell.append(v,name,status);v.addEventListener('loadeddata',()=>{const s=(snapshot?.guestStages||[]).find(x=>x.peer===user);if(s)viewerGuestMedia(s);});}else cell.setAttribute('aria-label','Available guest seat');}viewerGuestPanel.append(cell);if(user===me()){const v=cell.querySelector('video');if(v&&v.srcObject!==localGuest)v.srcObject=localGuest;}const s=seats.find(s=>s.peer===user);if(s)viewerGuestMedia(s);}
       if(st.guestLayout==='grid9'){grid9Panel(viewerGuestPanel);viewerGuestPanel.style.pointerEvents='none';Object.assign(wvideo.style,{left:grid9Scale(7,512),top:grid9Scale(235,1108),width:grid9Scale(164,512),height:grid9Scale(156,1108)});grid9Fill(viewerGuestPanel,targets.map(user=>[...viewerGuestPanel.children].find(cell=>cell.dataset.participant===user)).filter(Boolean),1);}
      mgScheduleSync();
      if(peers.get(watchConnection)?.pc.connectionState!=='connected')return;
      for(const s of seats){if(s.peer===me())continue;const prior=guestWatchIds.get(s.peer),peer=prior&&peers.get(prior.id);if(prior&&((peer&&['connected','connecting','new'].includes(peer.pc.connectionState)&&Date.now()-prior.at<30000)||peer?.pc.connectionState==='connected'||Date.now()-prior.at<15000))continue;if(prior)destroy(prior.id);const id=key();guestWatchIds.set(s.peer,{id,at:Date.now()});try{await api('/api/live/signal',{to:s.peer,kind:'watch-req',channel:'guest-watch',roomId:room,connectionId:id,payload:{}});}catch(e){if(watched?.id===room){const cell=[...viewerGuestPanel.children].find(c=>c.dataset.participant===s.peer),status=cell?.querySelector('[role=status]');if(status)status.textContent='Guest connection unavailable';}}}}
  function pkOpponent(st,room){const m=st?.pk;if(!room||m?.status!=='ACTIVE'||m.endsAt<=Date.now())return null;const user=m.leftHost===room.host?m.rightHost:m.rightHost===room.host?m.leftHost:null;return user&&st.streams?.some(r=>r.host===user)?{user,matchId:m.id,roomId:room.id}:null;}
  function clearPkAudioNotice(){const n=document.getElementById('lo-rtc-status');if(n?.textContent==='Tap opponent video for audio')stateText('');}
  function clearPkViewer(){clearPkAudioNotice();clearTimeout(pkViewerRetry);pkViewerRetry=null;const old=pkViewerMedia;pkViewerMedia=null;if(old){if(old.id)destroy(old.id);old.video.srcObject=null;old.video.remove();for(const prop of ['top','left','width','height','right','bottom'])wvideo.style.removeProperty(prop);}for(const [id,p] of peers)if(p.channel==='pk-watch'&&!p.sendLocal)destroy(id);}
  function pkViewerCurrent(p){return !!pkViewerMedia&&pkViewerMedia.id===p.id&&pkViewerMedia.user===p.target&&pkViewerMedia.roomId===p.roomId&&pkViewerMedia.matchId===p.matchId&&watched?.id===p.roomId&&snapshot?.pk?.id===p.matchId&&snapshot.pk.status==='ACTIVE';}
  function retryPkViewer(delay=3000){if(!pkViewerMedia||pkViewerRetry)return;const ref=pkViewerMedia;pkViewerRetry=setTimeout(()=>{pkViewerRetry=null;if(pkViewerMedia===ref)renderPkViewer(snapshot,true).catch(err);},delay);}
  async function renderPkViewer(st,retry=false){
   const desired=pkOpponent(st,watched);if(!desired){clearPkViewer();return;}
   if(!pkViewerMedia||pkViewerMedia.matchId!==desired.matchId||pkViewerMedia.roomId!==desired.roomId||pkViewerMedia.user!==desired.user){
    clearPkViewer();const v=document.createElement('video');v.id='lo-viewer-pk-opponent';v.autoplay=true;v.playsInline=true;v.setAttribute('aria-label','PK opponent @'+desired.user);
    v.style.cssText='position:absolute;top:var(--lo-pk-video-y,112px);left:auto;right:0;bottom:auto;width:var(--lo-pk-cell-w,calc((100% - 2px)/2));height:var(--lo-pk-video-h,290px);object-fit:cover;background:#141414';v.style.zIndex=getComputedStyle(wvideo).zIndex;wvideo.after(v);
    v.addEventListener('playing',clearPkAudioNotice);v.addEventListener('click',()=>{if(v.srcObject)v.play().then(clearPkAudioNotice).catch(()=>{});else renderPkViewer(snapshot,true).catch(err);});
    pkViewerMedia={...desired,video:v,id:null,at:0};
   }
   const ref=pkViewerMedia;
   wvideo.style.top='var(--lo-pk-video-y,112px)';wvideo.style.left='0';wvideo.style.right='auto';wvideo.style.bottom='auto';wvideo.style.width='var(--lo-pk-cell-w,calc((100% - 2px)/2))';wvideo.style.height='var(--lo-pk-video-h,290px)';
   if(peers.get(watchConnection)?.pc.connectionState!=='connected'){if(ref.id){destroy(ref.id);ref.id=null;ref.video.srcObject=null;}return;}
   const existing=peers.get(ref.id);if(existing?.pc.connectionState==='connected')return;if(ref.id&&!retry&&Date.now()-ref.at<15000)return;
   if(ref.id)destroy(ref.id);ref.video.srcObject=null;ref.id=key();ref.at=Date.now();const id=ref.id;
   try{await api('/api/live/signal',{to:ref.user,kind:'watch-req',channel:'pk-watch',roomId:ref.roomId,connectionId:id,payload:{}});if(pkViewerMedia===ref&&ref.id===id)retryPkViewer(15000);}catch(e){if(pkViewerMedia===ref&&ref.id===id)retryPkViewer();}
  }
  function stageRender(s){grid9Reset(stageArea);mgClear('host');delete stageArea.dataset.guestMode;
   if(!own){if(!s&&localGuest){localGuest.getTracks().forEach(t=>t.stop());localGuest=null;}return;}
   if(!s){if(stageId){for(const [id,p]of peers)if(p.channel==='stage')destroy(id);}stageId=null;stageArea.replaceChildren();stageArea.style.display='none';cam.style.display='block';return;}
   if(stageId===s.id)return;stageId=s.id;stageArea.replaceChildren();stageArea.style.display='grid';stageArea.style.gridTemplateColumns='1fr 1fr';stageArea.style.height='290px';cam.style.display='none';
   for(const user of [me(),s.host===me()?s.peer:s.host]){const cell=fyEl('div',undefined,'pk-side');cell.dataset.participant=user;const v=document.createElement('video');v.autoplay=true;v.playsInline=true;v.muted=user===me();v.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:cover';if(user===me())v.srcObject=cam.srcObject;const label=fyEl('span','@'+user);cell.append(v,label);if(user!==me()){const status=fyEl('p','Connecting…','lo-stage-media-status');status.setAttribute('role','status');status.style.cssText='position:absolute;inset:45% 4% auto;text-align:center;color:#fff;z-index:2';cell.append(status);v.addEventListener('loadeddata',()=>{if(v.srcObject?.getVideoTracks().some(t=>t.readyState==='live')){status.hidden=true;applyGuestMedia(snapshot?.stage);}});}stageArea.append(cell);}
  }
  async function makePeer(data,sendLocal){
   if(peers.has(data.id))return peers.get(data.id);
   const config=await api('/api/rtc/config');if(data.channel==='pk-watch'&&(!snapshot?.pk||snapshot.pk.id!==data.matchId||snapshot.pk.status!=='ACTIVE'||(!sendLocal&&!pkViewerCurrent(data))))throw Error('Stale PK connection');if(data.channel==='watch'&&watched?.id===data.roomId&&data.id!==watchConnection)throw Error('Stale connection');const pc=new RTCPeerConnection({iceServers:config.iceServers||[]});const p={...data,pc,sendLocal,remoteReady:false,localReady:false,outgoingIce:[],candidates:earlyIce.get(data.id)||[]};earlyIce.delete(data.id);peers.set(data.id,p);
   if(sendLocal){const stream=localTracks();if(!healthy(stream)){destroy(p.id);throw Error('Camera and microphone are required');}stream.getTracks().forEach(t=>pc.addTrack(t,stream));}
   pc.onicecandidate=e=>{if(e.candidate){const c=e.candidate.toJSON();if(p.localReady)signal(p,'ice',c).catch(err);else p.outgoingIce.push(c);}};
   pc.ontrack=e=>{const stream=e.streams[0];if(!stream)return;if(p.channel==='watch'&&watched?.id===p.roomId&&watchConnection===p.id){wvideo.srcObject=stream;wvideo.play().catch(()=>stateText('Tap video for audio'));}else if(p.channel==='pk-watch'&&!p.sendLocal&&pkViewerCurrent(p)){const v=pkViewerMedia.video;v.srcObject=stream;v.play().then(clearPkAudioNotice).catch(()=>{if(v.paused&&pkViewerMedia?.video===v)stateText('Tap opponent video for audio');});}else if(p.channel==='guest-watch'&&watched?.id===p.roomId&&guestWatchIds.get(p.target)?.id===p.id){const v=[...viewerGuestPanel.children].find(x=>x.dataset.participant===p.target)?.querySelector('video');if(v){v.srcObject=stream;v.play().catch(()=>{});}}else if(p.channel==='stage'){const v=[...stageArea.querySelectorAll('[data-participant]')].find(x=>x.dataset.participant===p.target)?.querySelector('video');if(v){v.srcObject=stream;v.play().catch(()=>{});}}};
    const mgOriginalOnTrack=pc.ontrack;pc.ontrack=function(event){mgOriginalOnTrack?.call(this,event);mgScheduleSync();};
    pc.onconnectionstatechange=()=>{if(peers.get(p.id)!==p)return;if(p.channel==='watch'&&watched?.id===p.roomId&&watchConnection===p.id){if(pc.connectionState==='connected'){cancelWatchRetry();watchAttempts=0;stateText('');api('/api/live/viewer',{roomId:p.roomId,state:'connected'}).then(()=>{if(watched?.id!==p.roomId||watchConnection!==p.id||pc.connectionState!=='connected')return;clearInterval(heartbeat);heartbeat=setInterval(()=>api('/api/live/viewer',{roomId:p.roomId,state:'heartbeat'}).catch(()=>scheduleWatchRetry()),15000);}).catch(()=>scheduleWatchRetry());}else if(['failed','disconnected','closed'].includes(pc.connectionState)){clearInterval(heartbeat);heartbeat=null;scheduleWatchRetry();}}else if(p.channel==='pk-watch'){if(p.sendLocal&&['failed','disconnected','closed'].includes(pc.connectionState)){destroy(p.id);return;}if(!p.sendLocal&&pkViewerCurrent(p)){if(pc.connectionState==='connected'){clearTimeout(pkViewerRetry);pkViewerRetry=null;}else if(['failed','disconnected','closed'].includes(pc.connectionState)){pkViewerMedia.video.srcObject=null;retryPkViewer();}}}else if(pc.connectionState==='failed'){const cell=[...stageArea.querySelectorAll('[data-participant]')].find(x=>x.dataset.participant===p.target);const status=cell?.querySelector('.lo-stage-media-status');if(status){status.hidden=false;status.textContent='Connection interrupted';}err(Error('Media transport failed'));}};
   const mgOriginalConnectionState=pc.onconnectionstatechange;pc.onconnectionstatechange=function(event){mgOriginalConnectionState?.call(this,event);if(peers.get(p.id)!==p)return;if(['failed','disconnected','closed'].includes(pc.connectionState)){if(p.channel==='stage')mgRemove('host:'+p.target);if((p.channel==='guest-watch'||p.channel==='watch')&&!p.sendLocal)mgRemove('viewer:'+p.target);}if(pc.connectionState==='connected')mgScheduleSync();};
   return p;
  }
  async function setRemote(p,d){await p.pc.setRemoteDescription(d);p.remoteReady=true;for(const c of p.candidates.splice(0)){try{await p.pc.addIceCandidate(c)}catch{}}}
  async function sendDescription(p,kind){await signal(p,kind,p.pc.localDescription.toJSON());p.localReady=true;for(const c of p.outgoingIce.splice(0))await signal(p,'ice',c);} async function offer(p){const d=await p.pc.createOffer();await p.pc.setLocalDescription(d);await sendDescription(p,'offer');}
  async function processSignal(s){
   if(s.seq<=lastSeq)return;lastSeq=s.seq;if(s.to!==me()||!s.connectionId)return;if(s.channel==='watch'&&watched?.id===s.roomId&&watchConnection!==s.connectionId)return;
   const data={id:s.connectionId,target:s.from,roomId:s.roomId,channel:s.channel,...(s.channel==='pk-watch'?{matchId:s.matchId}:{})};
   if(s.channel==='pk-watch'){
    const match=snapshot?.pk;if(!match||match.id!==s.matchId||match.status!=='ACTIVE'||match.endsAt<=Date.now())return;
    if(s.kind==='watch-req'){
     const primary=snapshot.streams?.find(r=>r.id===s.roomId);const expected=pkOpponent(snapshot,primary);
     if(!own||!expected||expected.user!==me()||!healthy(localTracks()))return;
     for(const [id,p]of peers)if(p.channel==='pk-watch'&&p.sendLocal&&p.target===s.from&&p.roomId===s.roomId&&id!==s.connectionId)destroy(id);
     const p=await makePeer(data,true);await offer(p);return;
    }
    if(s.kind==='offer'&&!pkViewerCurrent(data))return;
    if((s.kind==='answer'||s.kind==='ice')&&!peers.has(data.id)&&!pkViewerCurrent(data))return;
   }
   if(s.kind==='watch-req'){if(s.channel==='guest-watch'){if(!localGuest||snapshot?.stage?.kind!=='guest'||snapshot.stage.peer!==me()||snapshot.stage.roomId!==s.roomId||!healthy(localGuest))return;for(const [id,p]of peers)if(p.channel==='guest-watch'&&p.sendLocal&&p.target===s.from&&p.roomId===s.roomId&&id!==s.connectionId)destroy(id);const p=await makePeer(data,true);await offer(p);return;}if(!own||own.id!==s.roomId)return;for(const [id,p] of peers)if(p.channel==='watch'&&p.roomId===s.roomId&&p.target===s.from&&id!==s.connectionId)destroy(id);const p=await makePeer(data,true);await offer(p);}
   else if(s.kind==='offer'){if(s.channel==='guest-watch'&&(watched?.id!==s.roomId||guestWatchIds.get(s.from)?.id!==s.connectionId))return;if(s.channel==='watch'&&watched?.id!==s.roomId)return;if(s.channel==='stage'&&(!snapshot?.stage||snapshot.stage.roomId!==s.roomId||!healthy(localTracks())))return;const p=await makePeer(data,s.channel==='stage');await setRemote(p,s.payload);await p.pc.setLocalDescription(await p.pc.createAnswer());await sendDescription(p,'answer');}
   else if(s.kind==='answer'){const p=peers.get(data.id);if(p)await setRemote(p,s.payload);}
   else if(s.kind==='ice'){const p=peers.get(data.id);if(p&&p.remoteReady)await p.pc.addIceCandidate(s.payload).catch(()=>{});else if(p)p.candidates.push(s.payload);else{const list=earlyIce.get(data.id)||[];if(list.length<100)list.push(s.payload);earlyIce.set(data.id,list);}}
  }
  const liveGiftRenderer=createLiveGiftRenderer({activeRoom:()=>own||watched,activeRoot:()=>own?active:watched?watch:null,onError:m=>console.warn(m),onStats:s=>console.info('liveOVER gift playback',s)});
  const seenGiftEvents=new Map();
  function displayCommittedGifts(st){const room=own||watched;if(!room)return;const now=Date.now();for(const [id,t] of seenGiftEvents)if(now-t>60000)seenGiftEvents.delete(id);for(const g of st.giftEvents||[]){if(g.roomId!==room.id||typeof g.id!=='string'||seenGiftEvents.has(g.id)||!Number.isFinite(g.ts)||g.ts<now-15000||g.ts>now+5000)continue;seenGiftEvents.set(g.id,now);toast('@'+g.from+' sent '+g.name+' to @'+g.to);if(g.sku!=='guild-heart')liveGiftRenderer.enqueue(g);window.dispatchEvent(new CustomEvent('liveover:gift-committed',{detail:g}));}}
  async function handleState(st){
   displayCommittedGifts(st);snapshot=st;paintGuild(st);for(const [id,p]of peers)if(p.channel==='pk-watch'&&p.sendLocal&&(st.pk?.status!=='ACTIVE'||st.pk.id!==p.matchId||st.pk.endsAt<=Date.now()||!st.pkMediaLinks?.includes(id)))destroy(id);if(own){const r=st.streams?.find(x=>x.id===own.id);if(!r){await finishHost(false);return;}active.querySelector('.host-name').textContent=fySession?.displayName||'@'+me();const av=active.querySelector('.host-av');if(!av.childNodes.length){if(fySession?.avatar){const img=document.createElement('img');img.src=fySession.avatar;av.append(img);}else av.textContent=me().slice(0,1).toUpperCase();}active.querySelector('.host-likes').textContent=String(r.likes||0);document.getElementById('act-viewers').textContent=String(r.viewers||0);renderChat(chat,st.chat);const seats=(st.guestStages||[]).filter(x=>x.host===me());if(seats.length)guestStageRender(seats,st.guestLayout);else stageRender(st.stage);}
   if(watched){const r=st.streams?.find(x=>x.id===watched.id);if(!r){await closeWatch(false);toast('LIVE ended');return;}document.getElementById('w-viewers').textContent=String(r.viewers||0);document.getElementById('w-likes').textContent=String(r.likes||0);renderChat(document.getElementById('w-chat'),st.chat);if(pkOpponent(st,watched)){clearViewerGuests();await renderPkViewer(st);}else{clearPkViewer();await renderViewerGuests(st);}const input=document.getElementById('w-say');input.disabled=st.commentPolicy?.enabled===false||!!st.commentPolicy?.muted;input.placeholder=st.commentPolicy?.muted?'Muted by moderation':st.commentPolicy?.enabled===false?'Comments are off':'Add comment…';}
   for(const [w,l,r,t]of [[score,'act-pk-l','act-pk-r','act-pk-t'],[document.getElementById('w-pk-wrap'),'w-pk-l','w-pk-r','w-pk-t']]){w.style.display=st.pk?.status==='ACTIVE'?'block':'none';if(st.pk?.status==='ACTIVE'){const swap=st.pk.rightHost===(own?.host||watched?.host),a=Number((swap?st.pk.rightScore:st.pk.leftScore)||0),b=Number((swap?st.pk.leftScore:st.pk.rightScore)||0),sec=Math.max(0,Math.ceil((st.pk.endsAt-Date.now())/1000));document.getElementById(l).textContent=a;document.getElementById(l).style.width=(a+b?Math.max(10,Math.min(90,a/(a+b)*100)):50)+'%';document.getElementById(r).textContent=b;document.getElementById(t).textContent=String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0');}}
   const s=st.stage;applyGuestMedia(s);for(const g of st.guestStages||[])if(g.host===me())applyGuestMedia(g);if(!s&&!own&&localGuest){localGuest.getTracks().forEach(t=>t.stop());localGuest=null;for(const [id,p] of peers)if(p.channel==='stage'||p.channel==='guest-watch'&&p.sendLocal)destroy(id);}const stages=(st.guestStages||[]).filter(g=>g.host===me());if(!stages.length&&s?.host===me())stages.push(s);for(const g of stages)if(healthy(localTracks())&&![...peers.values()].some(p=>p.channel==='stage'&&p.roomId===g.roomId&&p.target===g.peer)){const p=await makePeer({id:key(),target:g.peer,roomId:g.roomId,channel:'stage'},true);await offer(p);}
   for(const i of st.invites||[]){if(i.to!==me()||i.status!=='PENDING'||currentInvite===i.id)continue;openIncoming(i);break;}
   for(const s of st.signals||[]){try{await processSignal(s)}catch(e){err(e);}}
  }
  function connect(){if(es||!fyAuthAvailable||!fySession)return;es=new EventSource('/api/live/events');es.onmessage=e=>{try{const st=JSON.parse(e.data);queue=queue.then(()=>handleState(st)).catch(err);}catch{}};es.onerror=()=>{if(own||watched)toast('Reconnecting LIVE');};}
  function disconnect(){if(es){es.close();es=null;}lastSeq=0;snapshot=null;}
  setInterval(()=>{if(fyAuthAvailable&&fySession)connect();else if(es){disconnect();stopAll();}},1500);
  async function finishHost(send=true){closeGuildPanel();liveGiftRenderer.stop();if(send&&own){await api('/api/live/end',{roomId:own.id});}own=null;stageId=null;stopAll();stageArea.replaceChildren();stageArea.style.display='none';score.style.display='none';cam.style.display='block';window.__loCloseCreate?.();cam.srcObject=null;}
     go.onclick=async()=>{if(starting||own)return;if(!fyAuthAvailable){toast('Secure backend not active');return;}if(!fySession){fyAuthDrawer();return;}const title=document.getElementById('gl-title').value.trim();if(!title){toast('Add a title');return;}if(!window.__loCanStart?.()||!healthy(cam.srcObject)||!cam.srcObject.getAudioTracks().some(t=>t.enabled)){toast('Enable camera and microphone');return;}starting=true;wrap.dataset.starting='1';window.__loRefreshCameraControls?.();const original=go.textContent;try{for(const t of ['3','2','1']){go.textContent=t;await new Promise(r=>setTimeout(r,1000));if(!window.__loCanStart?.()||!healthy(cam.srcObject))throw Error('LIVE cancelled');}wrap.dataset.starting='request';window.__loRefreshCameraControls?.();const j=await api('/api/live/start',{title});if(!j.stream?.id)throw Error('Room creation failed');own=j.stream;delete wrap.dataset.starting;document.getElementById('view-camera').classList.remove('active');document.getElementById('view-live').classList.remove('active');document.getElementById('tt-mode-switch').style.display='none';active.classList.add('active');connect();await handleState(j.state);}catch(e){err(e);}finally{starting=false;delete wrap.dataset.starting;go.textContent=original;window.__loRefreshCameraControls?.();}};
  active.querySelector('[data-tt-close]').onclick=()=>fyDrawer('End LIVE?',(b,d)=>{fyButton(b,'Cancel',()=>d.close());fyButton(b,'End now',async()=>{try{await finishHost();d.close();loadFeed(currentTab)}catch(e){err(e)}});});
   function openIncoming(i){currentInvite=i.id;fyDrawer(i.kind==='pk'?'PK invitation':i.kind==='cohost'?'Co-Host invitation':i.kind==='guest-request'?'Viewer guest request':'Multi-Guest invitation',(b,d)=>{b.append(fyEl('p','@'+i.from+' invited you.'));const decline=fyButton(b,'Decline',async()=>{if(decline.disabled)return;decline.disabled=accept.disabled=true;try{const j=await api('/api/live/invite/decline',{id:i.id});d.close();currentInvite=null;if(j.state)await handleState(j.state);}catch(e){err(e);decline.disabled=accept.disabled=false;}});const accept=fyButton(b,i.kind==='guest'?'Accept and enable camera/microphone':i.kind==='guest-request'?'Approve request':'Accept',async()=>{if(accept.disabled)return;decline.disabled=accept.disabled=true;try{if(i.kind==='guest'&&!healthy(localTracks())){localGuest=await navigator.mediaDevices.getUserMedia({video:true,audio:true});if(!healthy(localGuest))throw Error('Camera and microphone required');}if(i.kind==='cohost'&&(!own||!healthy(localTracks())))throw Error('Start your LIVE with camera and microphone before accepting');const j=await api('/api/live/invite/accept',{id:i.id});d.close();currentInvite=null;if(j.state)await handleState(j.state);if(i.kind==='guest-request')toast('Waiting for viewer camera/microphone consent');}catch(e){if(i.kind==='guest'&&localGuest){localGuest.getTracks().forEach(t=>t.stop());localGuest=null;}err(e);decline.disabled=accept.disabled=false;}});});}
  async function invite(kind){if(!own)return;try{snapshot=await api('/api/live/state')}catch(e){err(e);return;}const pending=(snapshot.invites||[]).filter(i=>i.status==='PENDING');fyDrawer(kind==='pk'?'PK invitation':kind==='cohost'?'Co-Host':'Multi-Guest',(b,d)=>{for(const i of pending.filter(i=>i.to===me()&&(i.kind===kind||(kind==='cohost'&&i.kind==='pk')||(kind==='guest'&&i.kind==='guest-request'))))fyButton(b,'Incoming '+(i.kind==='pk'?'PK':i.kind==='guest-request'?'Guest request':'Co-Host')+' invitation from @'+i.from,()=>openIncoming(i));for(const i of pending.filter(i=>i.from===me()&&(i.kind===kind||(kind==='cohost'&&i.kind==='pk')))){b.append(fyEl('p','Waiting for @'+i.to+' to accept'));const btn=fyButton(b,'Withdraw invitation to @'+i.to,async()=>{btn.disabled=true;try{await api('/api/live/invite/cancel',{id:i.id});await invite(kind);}catch(e){err(e);btn.disabled=false;}});}if(snapshot?.stage){const s=snapshot.stage,peer=s.host===me()?s.peer:s.host;if((kind==='pk'||kind==='cohost')&&s.kind==='cohost'){b.append(fyEl('p','Connected Co-Host: @'+peer));const pkPending=pending.some(i=>i.kind==='pk'&&(i.from===me()||i.to===me()));const actualPeer=[...peers.values()].find(x=>x.channel==='stage'&&x.target===peer&&x.pc.connectionState==='connected');if(!actualPeer)b.append(fyEl('p','Connecting media…'));if(snapshot.pk?.status==='ENDED'&&snapshot.pk.result){const r=snapshot.pk.result;b.append(fyEl('p','PK result: '+r.leftScore+' – '+r.rightScore+(r.winner?' · @'+r.winner:' · Draw')));}if(snapshot.pk?.status==='ACTIVE'&&snapshot.pk.scoringAvailable===false)b.append(fyEl('p','Gift scoring awaits an approved catalogue and rules.'));const pk=fyButton(b,'Invite @'+peer+' to PK',async()=>{pk.disabled=true;try{await api('/api/live/invite/send',{kind:'pk',target:peer});d.close();toast('Invitation sent. Waiting for acceptance.');}catch(e){err(e);pk.disabled=false;}},!actualPeer||pkPending||snapshot.pk?.status==='ACTIVE');}if(kind==='guest'&&s.kind==='guest'&&s.host===me()){const seats=(snapshot.guestStages||[s]).filter(x=>x.host===me());const capacity=snapshot.guestLayout==='grid9'?8:2;b.append(fyEl('p','Guest seats: '+seats.length+' / '+capacity));for(const [id,label]of [['adaptive','Adaptive'],['fixed3','Fixed HOST + G1 + G2'],['grid9','Fixed Grid 3×3 (8 guests maximum)']])fyButton(b,label+(snapshot.guestLayout===id?' · Active':''),async()=>{try{const j=await api('/api/live/guest/layout',{roomId:own.id,layout:id});if(j.state)await handleState(j.state);await invite('guest');}catch(e){err(e)}},id!=='grid9'&&seats.length>2);for(const g of seats){b.append(fyEl('p','@'+g.peer));for(const [track,label]of [['audio','Microphone'],['video','Camera']]){const m=g.media?.[track];if(m)fyButton(b,(m.hostPaused?'Release ':'Pause ')+label+' @'+g.peer,async()=>{try{const j=await api('/api/live/guest/media',{roomId:g.roomId,target:g.peer,kind:track,action:m.hostPaused?'release':'pause'});if(j.state)await handleState(j.state);await invite('guest');}catch(e){err(e)}});}fyButton(b,'Remove @'+g.peer,async()=>{try{const j=await api('/api/live/guest/remove',{roomId:g.roomId,target:g.peer});if(j.state)await handleState(j.state);await invite('guest');}catch(e){err(e)}});}if(seats.length<capacity){const input=fyEl('input');input.placeholder='Guest username';input.style.cssText='min-height:44px;background:#222;color:white;font-size:16px';b.append(input);fyButton(b,'Invite another guest',async()=>{try{await api('/api/live/invite/send',{kind:'guest',target:input.value});await invite('guest');}catch(e){err(e)}});}}if(kind!=='pk')fyButton(b,'Return to Solo',async()=>{try{await api('/api/live/stage/leave',{});d.close()}catch(e){err(e)}});return;}if(kind==='pk'){b.append(fyEl('p','Connect an accepted Co-Host first.'));return;}if(kind==='cohost'){const list=fyEl('div');const tabs=fyEl('div');tabs.style.cssText='display:flex;flex-wrap:wrap;gap:8px';const quick=fyButton(tabs,'Quick invites',()=>render('all'));const rec=fyButton(tabs,'Recommended',()=>render('recommended'));const friends=fyButton(tabs,'Friends',()=>render('friends'));const mutual=fyButton(tabs,'Mutual followers',()=>render('mutual'));for(const t of [quick,rec,friends,mutual])t.style.flex='1 1 43%';b.append(tabs,list);const friendIds=new Set((fySession?.following||[]).filter(x=>(fySession?.followers||[]).includes(x)));function render(filter){for(const [tab,id]of [[quick,'all'],[rec,'recommended'],[friends,'friends'],[mutual,'mutual']])tab.setAttribute('aria-pressed',String(filter===id));list.replaceChildren();if(filter==='recommended'){list.append(fyEl('p','Creator recommendations are not configured.'));return;}const activeRooms=(snapshot.streams||[]).filter(r=>r.host!==me()&&(filter==='all'||friendIds.has(r.host)));if(!activeRooms.length)list.append(fyEl('p',filter==='all'?'No active Co-Hosts':'No mutual followers currently LIVE'));for(const r of activeRooms){const existing=pending.some(i=>i.kind==='cohost'&&((i.from===me()&&i.to===r.host)||(i.to===me()&&i.from===r.host)));const btn=fyButton(list,'Invite @'+r.host,async()=>{btn.disabled=true;try{await api('/api/live/invite/send',{kind:'cohost',target:r.host});await invite('cohost');}catch(e){err(e);btn.disabled=false;}},existing);btn.style.display='block';btn.style.width='100%';}}render('all');}else{b.append(fyEl('p','Viewer requests: '+(snapshot.guestPolicy||'disabled')));for(const [policy,label]of [['disabled','Requests off'],['everyone','Everyone can request'],['followers','Followers only']])fyButton(b,label,async()=>{try{await api('/api/live/guest/settings',{policy});await invite('guest');}catch(e){err(e)}});const input=fyEl('input');input.placeholder='Guest username';input.style.cssText='min-height:44px;background:#222;color:white;font-size:16px';b.append(input);fyButton(b,'Invite',async()=>{try{await api('/api/live/invite/send',{kind,target:input.value});d.close();toast('Invitation sent. Waiting for acceptance.');}catch(e){err(e)}});}});}
  document.getElementById('act-design').onclick=()=>invite('cohost');document.getElementById('act-enh').onclick=()=>invite('guest');document.getElementById('act-fx').onclick=()=>toast('Published effects not connected');
  const roomLink=()=>location.origin+'/#live/'+encodeURIComponent(own?.id||'');
  const shareRoom=()=>{if(!own)return;if(navigator.share)navigator.share({title:own.title,url:roomLink()}).catch(()=>{});else navigator.clipboard?.writeText(roomLink()).then(()=>toast('LIVE link copied')).catch(err);};
  document.getElementById('act-links').onclick=()=>{if(own)navigator.clipboard?.writeText(roomLink()).then(()=>toast('LIVE link copied')).catch(err);};
  document.getElementById('act-share').onclick=shareRoom;
  document.getElementById('act-profile').onclick=()=>own?openLiveMini(me()):fyProfile(me());
  for(const id of ['w-av','w-host']){const el=document.getElementById(id);el.setAttribute('role','button');el.tabIndex=0;el.onclick=()=>watched&&openLiveMini(watched.host);el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();el.click();}};}
  document.getElementById('act-guild').onclick=openGuildPanel;document.getElementById('w-guild').onclick=openGuildPanel;
  document.getElementById('act-goal').onclick=()=>toast('LIVE goal catalogue unavailable');
  document.getElementById('act-rank').onclick=()=>toast('Ranking data unavailable');
   async function moderationPanel(){const room=own||watched;if(!room)return;try{snapshot=await api('/api/live/state')}catch(e){err(e);return;}const rules=snapshot.commentPolicy;if(!['host','moderator'].includes(snapshot.roomRole)||!rules?.keywords)return toast('Moderation not permitted');fyDrawer('Moderation',(b,d)=>{async function change(action,data={}){try{const j=await api('/api/live/moderation',{roomId:room.id,action,...data});if(j.state)await handleState(j.state);await moderationPanel();}catch(e){err(e);}}
    fyButton(b,rules.enabled?'Turn comments off':'Turn comments on',()=>change('comments',{enabled:!rules.enabled}));const keyword=fyEl('input');keyword.placeholder='Blocked keyword';keyword.maxLength=80;keyword.style.cssText='min-height:44px;background:#222;color:white;font-size:16px';b.append(keyword);fyButton(b,'Block keyword',()=>{if(keyword.value.trim())change('keyword-add',{keyword:keyword.value})});for(const k of rules.keywords)fyButton(b,'Remove keyword: '+k,()=>change('keyword-remove',{keyword:k}));for(const id of snapshot.moderationViewers||[]){if(id===me()||snapshot.moderatorIds?.includes(id))continue;const muted=rules.mutedViewers.includes(id);fyButton(b,(muted?'Unmute @':'Mute @')+id,()=>change(muted?'unmute':'mute',{target:id}));}for(const id of rules.mutedViewers.filter(x=>!(snapshot.moderationViewers||[]).includes(x)))fyButton(b,'Unmute @'+id,()=>change('unmute',{target:id}));});}
   async function viewersPanel(){if(!own)return;try{snapshot=await api('/api/live/state')}catch(e){err(e);return;}fyDrawer('Top viewers',b=>{const ids=snapshot?.viewers||[];if(!ids.length)b.append(fyEl('p','No connected viewers'));for(const id of ids){const mod=snapshot.moderatorIds?.includes(id);const row=fyEl('div');const viewerName=fyEl('p','@'+id+(mod?' · Moderator':''));viewerName.setAttribute('role','button');viewerName.tabIndex=0;viewerName.onclick=()=>openLiveMini(id);viewerName.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();viewerName.click();}};row.append(viewerName);const button=fyButton(row,mod?'Remove moderator':'Make moderator',async()=>{button.disabled=true;try{await api('/api/live/moderator/set',{roomId:own.id,target:id,on:!mod});await viewersPanel();}catch(e){err(e);button.disabled=false;}});b.append(row);}fyButton(b,'Moderation',moderationPanel);});}
   document.getElementById('act-viewers-button').onclick=viewersPanel;
  window.__loSoloMore=()=>fyDrawer('More',(b,d)=>{fyButton(b,'Moderation',moderationPanel);const a=cam.srcObject?.getAudioTracks()[0],v=cam.srcObject?.getVideoTracks()[0];if(a)fyButton(b,a.enabled?'Mute microphone':'Unmute microphone',()=>{a.enabled=!a.enabled;d.close()});if(v)fyButton(b,v.enabled?'Camera off':'Camera on',()=>{v.enabled=!v.enabled;mgScheduleSync();d.close()});const inp=fyEl('input');inp.placeholder='Comment';inp.style.cssText='min-height:44px;background:#222;color:white;font-size:16px';b.append(inp);fyButton(b,'Send comment',async()=>{if(!inp.value.trim())return;try{await api('/api/live/chat',{text:inp.value});d.close()}catch(e){err(e)}});});
  document.getElementById('act-sounds').onclick=window.__loSoloMore;
  let deepOpened='';setInterval(async()=>{if(!fySession||!fyAuthAvailable||watched||own)return;const m=location.hash.match(/^#live\/([a-zA-Z0-9_-]+)$/);if(!m||m[1]===deepOpened)return;deepOpened=m[1];try{const st=await api('/api/live/state');const r=st.streams.find(x=>x.id===m[1]);if(r)window.__loOpenWatch(r);else toast('LIVE unavailable');}catch(e){err(e)}},1200);
   async function closeWatch(send=true){closeGuildPanel();delete watch.dataset.loLiveEntry;stateText('');liveGiftRenderer.stop();closeLiveMini();const id=watched?.id,wasGuest=!!localGuest;watched=null;watchConnection=null;watchEpoch++;watchAttempts=0;cancelWatchRetry();clearPkViewer();clearViewerGuests();for(const [pid,p]of peers)if(p.channel==='watch'||!own)destroy(pid);clearInterval(heartbeat);heartbeat=null;if(localGuest){localGuest.getTracks().forEach(t=>t.stop());localGuest=null;}wvideo.srcObject=null;watch.classList.remove('open');if(send&&wasGuest)await api('/api/live/stage/leave',{}).catch(err);if(send&&id)await api('/api/live/viewer',{roomId:id,state:'leave'}).catch(err);}
  document.getElementById('w-close').onclick=()=>{liveEntrySeq++;liveEntryBusy=false;liveSwipeStart=null;return closeWatch();};wvideo.onclick=()=>{if(!watched)return;if(!wvideo.srcObject||watchAttempts>=3){requestWatch(true);return;}wvideo.muted=false;wvideo.play().catch(err)};
   window.__loOpenWatch=async (room,entrySeq=null)=>{if(!fyAuthAvailable||!fySession){fyAuthDrawer();return;}if(own||!room?.id||room.host===me())return;if(watched)await closeWatch();if(entrySeq!==null&&entrySeq!==liveEntrySeq)return;delete watch.dataset.loLiveEntry;watched=room;watchEpoch++;watchAttempts=0;watch.classList.add('open');const user=fyPublicUsers.get(fyName(room.host)),av=document.getElementById('w-av');av.replaceChildren();if(user?.avatar){const img=document.createElement('img');img.src=fyMedia(user.avatar);img.alt='';img.onerror=()=>{if(watched?.id===room.id)av.textContent=String(room.host).slice(0,1).toUpperCase()};av.append(img);}else av.textContent=room.host.slice(0,1).toUpperCase();document.getElementById('w-host').textContent='@'+room.host;document.getElementById('w-viewers').textContent=String(Number.isSafeInteger(room.viewers)&&room.viewers>=0?room.viewers:'');document.getElementById('w-likes').textContent=String(Number.isSafeInteger(room.likes)&&room.likes>=0?room.likes:'');document.getElementById('w-chat').replaceChildren();document.getElementById('w-follow').textContent=(fySession.following||[]).includes(room.host)?'Following':'+ Follow';connect();await requestWatch();};
  function showLiveEntryState(state,message){watch.dataset.loLiveEntry=state;watch.classList.add('open');stateText(message);const status=document.getElementById('lo-rtc-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');}
  async function liveEntry(direction=0){
    if(own||localGuest||liveEntryBusy)return;
    const seq=++liveEntrySeq,prior=watched?.id||null,epoch=fySessionEpoch;liveEntryBusy=true;
    const current=()=>seq===liveEntrySeq&&epoch===fySessionEpoch;
    if(!prior)showLiveEntryState('loading','Loading LIVE rooms…');
    try{
      const data=await api('/api/live/state');if(!current())return;
      const rooms=(Array.isArray(data.streams)?data.streams:[]).filter(r=>r&&typeof r.id==='string'&&r.id&&typeof r.host==='string'&&r.host&&!fyDemo(r.host)&&r.host!==me());
      if(!rooms.length){if(watched)await closeWatch(false);if(current())showLiveEntryState('empty','No active LIVE rooms');return;}
      if(!fyAuthAvailable||!fySession){showLiveEntryState('auth','Sign in to watch LIVE');fyAuthDrawer(false,()=>{if(seq===liveEntrySeq&&watch.classList.contains('open'))void liveEntry();});return;}
      const i=rooms.findIndex(r=>r.id===prior);let next=i<0?0:Math.max(0,Math.min(rooms.length-1,i+direction));if(prior&&rooms[next].id===prior)return;
      await window.__loOpenWatch(rooms[next],seq);
    }catch(e){if(!current())return;if(!watched)showLiveEntryState('error','LIVE temporarily unavailable');else toast(e.message||'LIVE unavailable');}
    finally{if(seq===liveEntrySeq)liveEntryBusy=false;}
  }
  window.__loLiveEntry=()=>liveEntry();
  watch.addEventListener('touchstart',e=>{if(own||localGuest||e.touches.length!==1||e.target!==wvideo){liveSwipeStart=null;return;}const t=e.touches[0];liveSwipeStart={x:t.clientX,y:t.clientY,id:watched?.id||null};},{passive:true});
  watch.addEventListener('touchcancel',()=>{liveSwipeStart=null;},{passive:true});
  watch.addEventListener('touchend',e=>{const start=liveSwipeStart;liveSwipeStart=null;if(!start||own||localGuest||!e.changedTouches.length||start.id!==(watched?.id||null))return;const t=e.changedTouches[0],dx=t.clientX-start.x,dy=t.clientY-start.y;if(Math.abs(dy)<watch.clientHeight*0.12||Math.abs(dy)<=Math.abs(dx))return;void liveEntry(dy<0?1:-1);},{passive:true});
  for(const [formId,inputId] of [['act-form','act-say'],['w-form','w-say']])document.getElementById(formId).onsubmit=async e=>{e.preventDefault();const inp=document.getElementById(inputId),text=inp.value.trim();if(!text)return;try{await api('/api/live/chat',{text});inp.value='';}catch(e){err(e)}};
  document.getElementById('w-follow').onclick=async function(){if(!watched)return;const j=await fyAction(null,'follow',{target:watched.host});if(j)this.textContent=j.on?'Following':'+ Follow';};
  window.__loGiftRoomId=()=>watched?.id||null;
  window.__loGiftRecipients=()=>{if(!watched)return [];const users=[watched.host],pk=snapshot?.pk;if(pk?.status==='ACTIVE'){const other=pk.leftHost===watched.host?pk.rightHost:pk.rightHost===watched.host?pk.leftHost:null;if(other&&snapshot.streams?.some(r=>r.host===other))users.push(other);}if(pk?.status!=='ACTIVE')for(const stage of snapshot?.guestStages||[]){if(stage.roomId===watched.id&&stage.host===watched.host&&stage.peer!==me()&&!users.includes(stage.peer))users.push(stage.peer);}return users.map((id,i)=>{const u=fyPublicUsers.get(fyName(id));return {id,name:u?.displayName||u?.username||id,avatar:u?.avatar||'',primary:i===0};});};
  document.getElementById('w-share').onclick=()=>{if(watched)navigator.clipboard?.writeText(location.origin+'/#live/'+encodeURIComponent(watched.id)).then(()=>toast('LIVE link copied')).catch(err);};
  // No money or invented gift data. Existing gift UI is not a real settlement service.
     async function openViewerGuests(){if(!watched)return;try{snapshot=await api('/api/live/state')}catch(e){err(e);return;}fyDrawer('Multi-Guest',(b,d)=>{if(snapshot.roomRole==='moderator')fyButton(b,'Moderation',moderationPanel);if(snapshot?.stage?.kind==='guest'&&snapshot.stage.peer===me()&&localGuest){b.append(fyEl('p','You are a guest'));const v=document.createElement('video');v.srcObject=localGuest;v.muted=true;v.playsInline=true;v.autoplay=true;v.style.cssText='max-width:100%;max-height:160px;object-fit:contain';b.append(v);for(const [kind,label]of [['audio','Microphone'],['video','Camera']]){const track=localGuest.getTracks().find(t=>t.kind===kind);if(track){const m=snapshot.stage.media?.[kind];if(m?.hostPaused)b.append(fyEl('p',label+' paused by HOST'));fyButton(b,label+(track.enabled?' off':' on'),async()=>{try{const j=await api('/api/live/guest/media',{roomId:snapshot.stage.roomId,target:me(),kind,action:'self',enabled:!track.enabled});if(j.state)await handleState(j.state);await openViewerGuests();}catch(e){err(e)}},!!m?.hostPaused);}}fyButton(b,'Leave guest stage',async()=>{try{await api('/api/live/stage/leave',{});if(localGuest){localGuest.getTracks().forEach(t=>t.stop());localGuest=null;}for(const [id,p]of peers)if(p.channel==='stage')destroy(id);d.close();}catch(e){err(e)}});return;}const pending=(snapshot.invites||[]).filter(i=>i.status==='PENDING');for(const i of pending.filter(i=>i.kind==='guest'&&i.to===me()))fyButton(b,'Host invitation — prepare camera and microphone',()=>openIncoming(i));const request=pending.find(i=>i.kind==='guest-request'&&i.from===me()&&i.roomId===watched.id);if(request){b.append(fyEl('p','Waiting for host approval'));fyButton(b,'Cancel request',async()=>{try{await api('/api/live/invite/cancel',{id:request.id});await openViewerGuests();}catch(e){err(e)}});return;}const policy=snapshot.guestPolicy||'disabled';if(policy==='disabled'){b.append(fyEl('p','Host has turned off guest requests.'));return;}if(policy==='followers'&&!(fySession.following||[]).includes(watched.host)){b.append(fyEl('p','Guest requests are for followers only.'));return;}const btn=fyButton(b,'Request to join',async()=>{btn.disabled=true;try{await api('/api/live/invite/request',{roomId:watched.id});await openViewerGuests();}catch(e){err(e);btn.disabled=false;}});});}
   const guestButton=fyEl('button',undefined,'foot-btn');guestButton.type='button';guestButton.id='w-guest';guestButton.setAttribute('aria-label','Multi-Guest');const guestIcon=document.querySelector('#act-enh svg')?.cloneNode(true);if(guestIcon){guestIcon.style.cssText='width:22px;height:22px';guestButton.append(guestIcon);}else guestButton.textContent='Guests';guestButton.style.cssText='min-width:44px;min-height:44px;display:grid;place-items:center';document.getElementById('w-rose').before(guestButton);guestButton.onclick=openViewerGuests;
   document.getElementById('w-rose').onclick=()=>{if(watched)window.__openGiftDrawer?.('rose');};
  window.addEventListener('pagehide',()=>{if(own)fetch('/api/live/end',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({roomId:own.id}),keepalive:true}).catch(()=>{});cancelWatchRetry();if(watched)fetch('/api/live/viewer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({roomId:watched.id,state:'leave'}),keepalive:true}).catch(()=>{});stopAll();});

})();
/* ===== LIVEOVER_V60_OFFICIAL_INBOX_AND_DM ===== */
(function initOfficialInboxAndDm() {
  const me = () => fySession?.id ?? null;
  const inbox = document.createElement('section');
  inbox.id = 'tt-inbox-screen';
  inbox.innerHTML =
    '<header class="in-top">' +
      '<div></div>' +
      '<div>Inbox</div>' +
      '<button type="button" id="in-new-chat" style="font-size:22px;color:#161823">+</button>' +
    '</header>' +
    '<div class="in-stories" id="in-stories"></div>' +
    '<div class="in-list" id="in-list"></div>' +
    '<div id="tt-dm-thread">' +
      '<header class="in-top">' +
        '<button type="button" id="dm-back" style="font-size:22px;color:#161823">‹</button>' +
        '<div id="dm-peer">@user</div>' +
        '<div></div>' +
      '</header>' +
      '<div class="dm-msgs" id="dm-msgs"></div>' +
      '<form class="dm-bar" id="dm-form">' +
        '<input id="dm-in" type="text" placeholder="Send a message..." autocomplete="off" />' +
        '<button type="submit">Send</button>' +
      '</form>' +
    '</div>';
  document.body.appendChild(inbox);

  let activePeer = null;
  let dmPoll = null;

  async function renderThread() {
    if (!me() || !activePeer || !inbox.classList.contains('open')) return;
    try {
      const r = await fetch('/api/dm?user=' + encodeURIComponent(me()));
      const d = await r.json();
      const thread = (d.messages || []).filter(m =>
        (m.from === me() && m.to === activePeer) || (m.from === activePeer && m.to === me())
      );
      const box = document.getElementById('dm-msgs');
      box.innerHTML = thread.length
        ? thread.map(m => '<div class="dm-bubble' + (m.from === me() ? ' mine' : '') + '">' + escapeHtml(m.text) + '</div>').join('')
        : '<div style="text-align:center;color:#6e7075;font-size:13px;margin-top:24px">Say hi to @' + escapeHtml(activePeer) + '</div>';
      box.scrollTop = box.scrollHeight;
    } catch {}
  }

  async function openThread(peer) {
    if (!me()) { fyAuthDrawer(); return; }
    activePeer = peer;
    document.getElementById('dm-peer').textContent = '@' + peer;
    document.getElementById('tt-dm-thread').classList.add('open');
    await renderThread();
    if (dmPoll) clearInterval(dmPoll);
    dmPoll = setInterval(renderThread, 1500);
  }

  document.getElementById('dm-back').onclick = () => {
    document.getElementById('tt-dm-thread').classList.remove('open');
    activePeer = null;
    if (dmPoll) { clearInterval(dmPoll); dmPoll = null; }
    loadInbox();
  };

  document.getElementById('dm-form').onsubmit = async e => {
    e.preventDefault();
    const inp = document.getElementById('dm-in');
    const text = inp.value.trim();
    if (!me()) { fyAuthDrawer(); return; }
    if (!text || !activePeer) return;
    inp.value = '';
    await fetch('/api/dm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: me(), to: activePeer, text })
    });
    await renderThread();
  };

  let legacyInboxSeq=0;
  async function loadInbox() {
    const token=++legacyInboxSeq,account=me(),list=document.getElementById('in-list'),stories=document.getElementById('in-stories');
    stories.replaceChildren();stories.hidden=true;
    if(!account){fyInboxState(list,'guest','Sign in to see messages',()=>fyAuthDrawer());return;}
    fyInboxState(list,'loading','Loading messages...');
    const current=()=>token===legacyInboxSeq&&inbox.classList.contains('open')&&me()===account;
    try{
      const [uRes,mRes]=await Promise.all([fetch('/api/users',{cache:'no-store',credentials:'same-origin'}),fetch('/api/dm',{cache:'no-store',credentials:'same-origin'})]);
      if(!current())return;
      if(uRes.status===401||mRes.status===401){fyAcceptSession(null);fyInboxState(list,'guest','Sign in to see messages',()=>fyAuthDrawer());return;}
      if(!uRes.ok||!mRes.ok)throw Error('Messages unavailable');
      const [ud,md]=await Promise.all([uRes.json(),mRes.json()]);if(!current())return;
      const users=(ud.users||[]).filter(u=>u?.id&&u.username&&u.id!==account&&!fyDemo(u.username));
      const msgs=(md.messages||[]).filter(m=>m&&(m.from===account||m.to===account));
      const parties=new Map();for(const m of msgs){const id=m.from===account?m.to:m.from;const prior=parties.get(id);if(!prior||Number(m.ts)>Number(prior.ts))parties.set(id,m);}
      const rows=[...parties].sort((a,b)=>Number(b[1].ts)-Number(a[1].ts)).filter(([id])=>users.some(u=>u.id===id));
      if(!rows.length){fyInboxState(list,'empty','No messages');return;}
      list.replaceChildren();list.dataset.inboxState='messages';list.setAttribute('aria-busy','false');
      for(const [id,m]of rows){const u=users.find(x=>x.id===id),b=fyEl('button',undefined,'in-row');b.type='button';const av=fyEl('span',u.username.slice(0,1).toUpperCase(),'in-av'),meta=fyEl('span',undefined,'in-meta');meta.append(fyEl('span','@'+u.username,'in-name'),fyEl('span',String(m.text||''),'in-sub'));b.append(av,meta);b.onclick=()=>openThread(id);list.append(b);}
    }catch{if(current())fyInboxState(list,'error','Messages temporarily unavailable',loadInbox);}
  }
  window.__loLegacyInboxRefresh=()=>{if(!document.body.dataset.loOutsideRoute&&inbox.classList.contains('open'))loadInbox();};

  document.getElementById('in-new-chat').onclick = () => { if (!me()) { fyAuthDrawer(); return; } const target=prompt('Message username:', ''); if(target?.trim()) openThread(target.trim().replace(/^@/,'')); };

  const inboxBtn = document.querySelector('[data-nav="inbox"]');
  if (inboxBtn) {
    inboxBtn.addEventListener('click', async e => {
      e.stopImmediatePropagation();
      const fr = document.getElementById('tt-friends-screen');
      const pr = document.getElementById('tt-profile-screen');
      if (fr) fr.classList.remove('open');
      if (pr) pr.classList.remove('open');
      inbox.classList.add('open');
      document.querySelectorAll('.nav-item[data-nav]').forEach(b => b.classList.remove('active'));
      inboxBtn.classList.add('active');
      await loadInbox();
    }, true);
  }

  function closeInbox(){++legacyInboxSeq;inbox.classList.remove('open');document.getElementById('tt-dm-thread')?.classList.remove('open');activePeer=null;if(dmPoll!==null){clearInterval(dmPoll);dmPoll=null;}}
  document.addEventListener('click',e=>{const b=e.target.closest?.('#bottom-nav [data-nav]');if(b&&b.dataset.nav!=='inbox')closeInbox();},true);
})();
/* TASK 003.01: licensed sound catalogue, no fabricated oscillators or upload monkey patch. */
(function bindLicensedSound(){const soundPill=document.querySelector('#view-camera .cam-sound');if(!soundPill)return;const open=()=>fyDrawer('Add sound',b=>{b.append(fyEl('p','No licensed liveOVER tracks are available. Original camera audio remains unchanged.'));});window.__loOpenLicensedSounds=open;soundPill.onclick=open;})();
/* ===== LIVEOVER_V64_EXACT_JOIN_BANNER_SAFE_ZONES ===== */
(function initExactJoinBanner() {
  ['act-chat', 'w-chat'].forEach(chatId => {
    const chat = document.getElementById(chatId);
    if (!chat || chat.previousElementSibling?.classList.contains('join-banner-slot')) return;
    const slot = document.createElement('div');
    slot.className = 'join-banner-slot';
    chat.parentNode.insertBefore(slot, chat);
  });

  window.__showJoinBanner = function (username, tier) {
    const t = Math.min(5, Math.max(1, Number(tier || 3)));
    const lv = t * 6;
    document.querySelectorAll('.join-banner-slot').forEach(slot => {
      slot.innerHTML =
        '<div class="join-banner" data-tier="' + t + '">' +
          '<span class="tier-level">🛡️ ' + lv + '</span>' +
          '<strong>@' + escapeHtml(username) + '</strong>' +
          '<span>се присъедини</span>' +
        '</div>';
      clearTimeout(slot._timer);
      slot._timer = setTimeout(() => { slot.innerHTML = ''; }, 4200);
    });
  };

  // Trigger initial join banner when entering LIVE or Watch LIVE
  const goBtn = document.getElementById('gl-go-btn');
  // Join animations require an actual participant event; no simulated account.
  const liveBtn = document.getElementById('live-btn');
  // Opening the LIVE directory is not a participant join.
})();
/* No synthetic level badges, rankings or score events. */
/* ===== LIVEOVER_V67_EXACT_GIFT_DRAWER_AND_RECHARGE ===== */
(function initExactGiftDrawerAndRecharge() {
  const me = () => (window.__me ? window.__me() : 'test1');
  const sheet = document.createElement('section');
  sheet.id = 'lo-gift-sheet';
  document.body.appendChild(sheet);

  let mode = 'gifts';

  const masterBase = '/gifts/master-160/';
  const masterThumbIds=new Set(['master-001','master-002','master-003','master-004']);
  let selectedMaster = null, masterLoading = null, giftSending=false;
  const pendingGifts=new Map();
  function pendingGiftKey(id){return 'lo:gift-pending:v1:'+id;}
  function readPendingGift(id){if(pendingGifts.has(id))return pendingGifts.get(id);try{const p=JSON.parse(localStorage.getItem(pendingGiftKey(id))||'null');if(p){pendingGifts.set(id,p);return p;}}catch{}return null;}
  function savePendingGift(id,p){pendingGifts.set(id,p);try{localStorage.setItem(pendingGiftKey(id),JSON.stringify(p));}catch{pendingGifts.delete(id);throw Error('Safe gift retry storage unavailable');}}
  function clearPendingGift(id){pendingGifts.delete(id);try{localStorage.removeItem(pendingGiftKey(id));}catch{}}

  const giftTabs = ['Gifts', 'LIVE FEST', 'Songs', 'Interactive', 'Exclusive'];
  async function masterSlots() {
    if (!masterLoading) masterLoading = fetch(masterBase + 'catalog.json', {credentials:'same-origin'})
      .then(r => { if (!r.ok) throw Error('Gift catalogue unavailable'); return r.json(); })
      .then(rows => {
        if (!Array.isArray(rows) || rows.length !== 160 || rows.filter(s=>s.status==='active').length !== 4 ||
            rows.filter(s=>s.status==='empty_slot').length !== 156 ||
            rows.some(s=>s.status==='active' && (!s.name || typeof s.asset_source !== 'string' || !s.asset_source.startsWith('assets/'))))
          throw Error('Gift catalogue unavailable');
        return rows;
      }).catch(e => { masterLoading = null; throw e; });
    return masterLoading;
  }
  function giftElement(tag, cls, label) {
    const e=document.createElement(tag); if (cls) e.className=cls;
    if (label!=null) e.textContent=label;
    if (tag==='button') e.type='button';
    return e;
  }
  async function renderMasterGifts() {
    sheet.dataset.mode='master-gifts';
    const head=giftElement('div','gd-master-head'),grid=giftElement('div','gd-master-grid'),foot=giftElement('div','gd-master-foot');
    const icon=(name)=>{const i=document.createElement('img');i.src=masterBase+'assets/'+name+'.png';i.alt='';i.draggable=false;return i;};
    const avatar=(u)=>{const box=giftElement('span','gd-master-avatar');if(u?.avatar){const img=document.createElement('img');img.src=u.avatar;img.alt='';img.onerror=()=>box.replaceChildren(document.createTextNode(String(u.name||u.id||'').slice(0,1).toUpperCase()));box.append(img);}else if(u)box.textContent=String(u.name||u.id||'').slice(0,1).toUpperCase();return box;};
    const blocked=(className,label,reason)=>{const b=giftElement('button',className,label);b.disabled=true;b.title=reason;return b;};
    const list=window.__loGiftRecipients?.()||[];let recipient=list[0]||null;let guildOnly=mode==='guild';if(guildOnly)selectedMaster='guild-heart';
    const chip=giftElement('div','gd-master-recipient');chip.hidden=!recipient;
    const sessionId=fySession?.id,epoch=fySessionEpoch,giftRoom=window.__loGiftRoomId?.();let progressRequest=0,quote=null,quoteSeq=0,redraw=()=>{};
    const isCurrent=()=>fySession?.id===sessionId&&fySessionEpoch===epoch&&window.__loGiftRoomId?.()===giftRoom&&sheet.contains(grid)&&sheet.classList.contains('open');
    async function refreshQuote(){const seq=++quoteSeq;quote=null;redraw();if(!sessionId||!giftRoom||!recipient)return;try{const r=await fetch('/api/live/gift/quote?roomId='+encodeURIComponent(giftRoom)+'&recipient='+encodeURIComponent(recipient.id),{credentials:'same-origin',cache:'no-store'});if(!r.ok)return;const q=await r.json();if(!isCurrent()||seq!==quoteSeq||q.roomId!==giftRoom||q.recipient!==recipient?.id)return;quote=q;const label=text.querySelector('.gd-master-balance');if(Number.isSafeInteger(q.coins)&&q.coins>=0){if(label)label.textContent=q.coins.toLocaleString('bg-BG')+' Coins';else text.prepend(giftElement('span','gd-master-balance',q.coins.toLocaleString('bg-BG')+' Coins'));}else label?.remove();redraw();}catch{}}

    async function showProgress(){const request=++progressRequest;head.replaceChildren();const group=giftElement('div','gd-master-progress-avatar'),av=avatar(fySession?{id:fySession.id,name:fySession.displayName||fySession.username,avatar:fySession.avatar}:null),level=giftElement('span','gd-master-level');group.append(av,level);const details=giftElement('div','gd-master-progress-details'),title=giftElement('div','gd-master-progress-title','Diamond progress unavailable'),track=giftElement('div','gd-master-progress-track'),bar=giftElement('span','gd-master-progress-bar');track.hidden=true;track.append(bar);details.append(title,track);head.append(group,details,icon('gift-chevron'));
      if(!sessionId||!recipient)return;try{const res=await fetch('/api/progression?host='+encodeURIComponent(recipient.id),{credentials:'same-origin',cache:'no-store'});if(!res.ok)return;const d=(await res.json()).diamond;if(request!==progressRequest||fySession?.id!==sessionId||!sheet.classList.contains('open')||!d||!Number.isInteger(d.currentLevel)||!Number.isFinite(d.progressPercent))return;level.textContent='DIAMOND '+d.currentLevel;title.textContent=d.maxLevel?'Maximum Diamond level':Number.isInteger(d.remainingXP)?d.remainingXP.toLocaleString('en-US')+' more experience points to level up':'Diamond progress unavailable';track.hidden=false;bar.style.width=Math.max(0,Math.min(100,d.progressPercent))+'%';track.setAttribute('role','progressbar');track.setAttribute('aria-label','Diamond progress');track.setAttribute('aria-valuenow',String(d.progressPercent));track.setAttribute('aria-valuemin','0');track.setAttribute('aria-valuemax','100');}catch{}}
    function drawRecipient(){chip.replaceChildren();if(!recipient){chip.hidden=true;return;}chip.hidden=false;chip.append(avatar(recipient),giftElement('span','gd-master-recipient-name',recipient.name));if(recipient.primary)chip.append(giftElement('span','gd-master-this-live','This LIVE'));const swap=giftElement('button','gd-master-swap');swap.setAttribute('aria-label','Switch recipient');swap.append(icon('gift-switch'));swap.disabled=guildOnly||list.length<2;swap.onclick=()=>{recipient=list[(list.indexOf(recipient)+1)%list.length];drawRecipient();showProgress();refreshQuote();};chip.append(swap);}
    drawRecipient();showProgress();
    const tabs=giftElement('nav','gd-master-tabs');tabs.setAttribute('aria-label','Gift categories');
    giftTabs.forEach((name,n)=>{const b=giftElement('button','gd-master-tab'+((guildOnly?n===4:n===0)?' active':''),n===4?'GUILD':name);b.disabled=n!==0&&n!==4;if((guildOnly?n===4:n===0))b.setAttribute('aria-current','page');else if(b.disabled)b.title='Category catalogue unavailable';b.onclick=()=>{mode=n===4?'guild':'gifts';selectedMaster=n===4?'guild-heart':null;renderDrawer();};tabs.append(b);});
    const help=blocked('gd-master-help',null,'Gift help unavailable');help.setAttribute('aria-label','Gift help');help.append(icon('gift-help'));
    const crown=blocked('gd-master-crown',null,'Gift rankings unavailable');crown.setAttribute('aria-label','Gift rankings');crown.append(icon('gift-crown'));
    const balance=fySession?.coins,recharge=giftElement('button','gd-master-recharge');recharge.onclick=()=>{mode='recharge';renderDrawer();};recharge.setAttribute('aria-label','Recharge');const text=giftElement('span','gd-master-recharge-text');text.append(giftElement('span','gd-master-recharge-label','Recharge'));recharge.append(icon('gift-recharge'),text,icon('gift-chevron'));
    foot.append(tabs,help,crown,recharge);sheet.replaceChildren(chip,head,grid,foot);
    grid.setAttribute('aria-busy','true');
    try {
      const slots=await masterSlots();
      if(!isCurrent())return;
      grid.setAttribute('aria-busy','false');
      function draw() {
        const scroll=grid.scrollTop;
        grid.replaceChildren();
        for(const slot of (guildOnly?[{id:'guild-heart',status:'active',name:'GUILD SHIELD',coins:1}]:slots)) {
          const tile=giftElement('div','gd-master-tile');tile.dataset.slot=slot.id;
          if(slot.status!=='active') {tile.classList.add('empty');tile.setAttribute('aria-hidden','true');grid.append(tile);continue;}
          const pick=giftElement('button','gd-master-pick');
          pick.setAttribute('aria-label',slot.name);pick.setAttribute('aria-pressed',String(selectedMaster===slot.id));
          const asset=giftElement('span','gd-master-asset');
          if(slot.id==='guild-heart'){const image=document.createElement('img');image.src='/badges/guild-I.png';image.alt='GUILD Shield';image.draggable=false;asset.append(image);}else if(masterThumbIds.has(slot.id)){
            const image=document.createElement('img');image.src=masterBase+'assets/thumb-'+slot.id+'.png';image.alt='';image.draggable=false;asset.append(image);
          }
          const label=giftElement('span','gd-master-name',slot.name);
          pick.append(asset,label);
          if(Number.isFinite(slot.coins)&&slot.coins>=0)pick.append(giftElement('span','gd-master-coins',slot.coins.toLocaleString('en-US')+' Coins'));
          pick.onclick=()=>{selectedMaster=slot.id;draw();};tile.append(pick);
          if(selectedMaster===slot.id){
            tile.classList.add('selected');
            const pending=sessionId?readPendingGift(sessionId):null,price=slot.id==='guild-heart'?quote?.guildHeart:quote?.prices?.find(p=>p.id===slot.id&&p.coins===slot.coins),available=slot.id==='guild-heart'?price?.available===true:quote?.available===true;
            const send=giftElement('button','gd-master-send',pending?'Resolve previous send':'Send');
            send.disabled=giftSending||!isCurrent()||(!pending&&(!available||!price||quote.coins<price.coins));
            send.title=send.disabled?(quote?.reason||'Insufficient Coins or gift unavailable'):pending?'Resolve the existing gift request without a new debit':'Send '+slot.name+' — '+price.coins+' Coins';
            send.setAttribute('aria-label',send.title);
            send.onclick=async()=>{if(send.disabled||giftSending||!isCurrent())return;giftSending=true;send.disabled=true;let body=pending;try{
              if(!body){if(!available||!price)throw Error('Gift unavailable');body={requestId:crypto.randomUUID(),roomId:giftRoom,recipient:recipient.id,sku:slot.id,version:slot.id==='guild-heart'?price.version:quote.version,coins:price.coins};savePendingGift(sessionId,body);}
              const response=await fetch('/api/live/gift',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const result=await response.json();
              if(!response.ok||!result.ok){if(result.settlementRejected===true&&fySession?.id===sessionId&&fySessionEpoch===epoch)clearPendingGift(sessionId);throw Error(result.error||'Gift send unavailable; resolve previous send');}
              clearPendingGift(sessionId);if(fySession?.id===sessionId&&fySessionEpoch===epoch&&Number.isSafeInteger(result.coins)){fyAcceptSession({...fySession,coins:result.coins});const label=text.querySelector('.gd-master-balance');if(label)label.textContent=result.coins.toLocaleString('bg-BG')+' Coins';else text.prepend(giftElement('span','gd-master-balance',result.coins.toLocaleString('bg-BG')+' Coins'));}if(isCurrent()){toast(result.replayed?'Gift already sent':'Gift sent');showProgress();}
            }catch(e){if(isCurrent())toast(e.message||'Resolve previous send');}finally{giftSending=false;if(isCurrent())refreshQuote();}};
            tile.append(send);
          }
          grid.append(tile);
        }
        grid.scrollTop=scroll;
      }
      redraw=draw;draw();refreshQuote();
    }catch(e){if(sheet.dataset.mode==='master-gifts'){grid.replaceChildren(giftElement('p','gd-master-error',e.message||'Gift catalogue unavailable'));grid.setAttribute('aria-busy','false');}}
  }

  const rechargeKey=id=>'lo:recharge-pending:v1:'+id;
  let checkoutBusy=false,rechargeReturn=null;
  function readRecharge(id){try{return JSON.parse(localStorage.getItem(rechargeKey(id))||'null');}catch{return null;}}
  function writeRecharge(id,p){localStorage.setItem(rechargeKey(id),JSON.stringify(p));}
  function clearRecharge(id){try{localStorage.removeItem(rechargeKey(id));}catch{}}
  const money=n=>new Intl.NumberFormat('en-IE',{style:'currency',currency:'EUR'}).format(n/100);
  async function rechargeAPI(path,body){const options={credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}};if(body){options.method='POST';options.headers['Content-Type']='application/json';options.body=JSON.stringify(body);}const r=await fetch('/api/wallet/'+path,options),j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||'Recharge unavailable');return j;}
  async function renderDrawer() {
    if(mode!=='recharge') return renderMasterGifts();
    delete sheet.dataset.mode;
    const head=giftElement('div','gd-head'), title=giftElement('span',null,'Recharge'), close=giftElement('button',null,'✕');
    close.id='gd-x';close.setAttribute('aria-label','Close');close.onclick=()=>sheet.classList.remove('open');head.append(title,close);
    const info=giftElement('p','gd-master-error','Checking verified payment options…');info.setAttribute('role','status');
    const packs=giftElement('div','rc-packs'),send=giftElement('button','gd-send','Recharge'),back=giftElement('button','gd-combo','Gifts');Object.assign(send.style,{minHeight:'44px',backgroundColor:'var(--lo-premium-accent,#26C6BC)',color:'var(--lo-premium-accent-text,#00282A)',border:'0',borderRadius:'10px'});send.disabled=true;back.id='rc-back';back.onclick=()=>{mode='gifts';renderDrawer();};
    sheet.replaceChildren(head,info,packs,send,back);
    const user=fySession?.id,epoch=fySessionEpoch,current=()=>mode==='recharge'&&sheet.contains(info)&&sheet.classList.contains('open')&&fySession?.id===user&&fySessionEpoch===epoch;
    if(!user){info.textContent='Sign in to recharge your wallet.';send.textContent='Sign in';send.disabled=false;send.onclick=()=>{sheet.classList.remove('open');fyAuthDrawer();};return;}
    let pending=readRecharge(user), selected=null, opt=null, terminal=false;
    const showStatus=async id=>{if(!/^[a-f0-9]{64}$/i.test(id||''))return false;const t=await rechargeAPI('recharge/status?orderId='+encodeURIComponent(id));if(!current())return true;
      if(t.status==='PAID'){if(Number.isSafeInteger(t.balance)&&t.balance>=0)fyAcceptSession({...fySession,coins:t.balance});if(pending?.orderId===id){clearRecharge(user);pending=null;}rechargeReturn=null;terminal=true;info.textContent='Payment verified. '+t.coins.toLocaleString('en-US')+' Coins added.';send.disabled=true;return true;}
      if(t.status==='REVIEW'){terminal=true;info.textContent='Payment requires reconciliation. No new charge.';send.disabled=true;return true;}
      if(t.status==='EXPIRED'){if(pending?.orderId===id)clearRecharge(user);pending=null;rechargeReturn=null;return false;}
      info.textContent='Payment pending confirmation. Coins are added only after verified payment.';return false;
    };
    async function pollReturn(id){for(let i=0;i<10&&current();i++){if(await showStatus(id))return;await new Promise(r=>setTimeout(r,2000));}if(current())info.textContent='Payment still pending. Reopen Recharge to check again.';}
    try{opt=await rechargeAPI('recharge/options');if(!current())return;
      const id=rechargeReturn||pending?.orderId;if(id){try{if(await showStatus(id))return;}catch(e){if(rechargeReturn){info.textContent=e.message;return;}}if(rechargeReturn){rechargeReturn=null;void pollReturn(id).catch(e=>{if(current())info.textContent=e.message;});return;}}
      if(!opt.available){info.textContent=opt.reason||'Recharge unavailable.';return;}
      if(!Array.isArray(opt.packs)||opt.currency!=='eur'||opt.packs.some(p=>!Number.isSafeInteger(p.coins)||p.amount!==p.coins))throw Error('Verified EUR price list unavailable');
      if(Number.isSafeInteger(opt.coins))info.textContent='Balance: '+opt.coins.toLocaleString('en-US')+' Coins';else info.textContent='Select Coins';
      selected=opt.packs.find(p=>p.coins===(pending?.coins||700))||opt.packs[0];
      function draw(){packs.replaceChildren();for(const pack of opt.packs){const b=giftElement('button','rc-pack'+(pack===selected?' active':''));Object.assign(b.style,{color:'var(--lo-premium-text,#E8EDF2)',backgroundColor:'var(--lo-premium-raised,#1B2C40)',borderColor:pack===selected?'var(--lo-premium-accent,#26C6BC)':'var(--lo-premium-divider,#243549)'});b.append(giftElement('strong',null,pack.coins.toLocaleString('en-US')+' Coins'),giftElement('span',null,money(pack.amount)));b.setAttribute('aria-pressed',String(pack===selected));b.disabled=checkoutBusy||!!pending&&pending.coins!==pack.coins;b.onclick=()=>{selected=pack;draw();};packs.append(b);}send.textContent=pending?'Resume checkout — '+money(selected.amount):'Recharge '+money(selected.amount);send.disabled=terminal||checkoutBusy||!selected;}
      send.onclick=async()=>{if(terminal||checkoutBusy||!current()||!selected)return;checkoutBusy=true;draw();try{if(!pending){pending={requestId:crypto.randomUUID(),coins:selected.coins,version:opt.version};writeRecharge(user,pending);}const result=await rechargeAPI('topup',{requestId:pending.requestId,coins:pending.coins,version:pending.version});if(!current())return;if(result.orderId){pending.orderId=result.orderId;writeRecharge(user,pending);}if(result.status==='EXPIRED'){clearRecharge(user);pending=null;info.textContent='Checkout expired. Select a new order.';return;}if(result.status==='PAID'){await showStatus(result.orderId);return;}if(!result.url){void pollReturn(result.orderId).catch(e=>{if(current())info.textContent=e.message;});return;}const url=new URL(result.url);if(url.protocol!=='https:'||url.hostname!=='checkout.stripe.com'||url.username||url.password||url.port)throw Error('Invalid Checkout destination');location.assign(url.href);}catch(e){if(current())info.textContent=e.message||'Checkout unavailable. Resume the same order.';}finally{checkoutBusy=false;if(current()&&!terminal)draw();}};draw();
    }catch(e){if(current())info.textContent=e.message||'Recharge unavailable';}
  }
  // The return URL is not payment confirmation. Only server-verified status/credit is displayed.
  {const u=new URL(location.href),id=u.searchParams.get('lo_recharge_order');if(/^[a-f0-9]{64}$/i.test(id||'')){rechargeReturn=id;u.searchParams.delete('lo_recharge_order');u.searchParams.delete('lo_cancel');history.replaceState(null,'',u.href);let tries=0;const timer=setInterval(()=>{if(++tries>60){clearInterval(timer);return;}if(fySession?.id){clearInterval(timer);mode='recharge';sheet.classList.add('open');void renderDrawer();}},500);}}

  window.__openGiftDrawer = function (initialMode, target) {
    mode = initialMode==='rose'?'gifts':initialMode||'gifts';if(initialMode==='rose')selectedMaster='master-004';if(mode==='gifts'&&selectedMaster==='guild-heart')selectedMaster=null;
    sheet.classList.add('open');
    renderDrawer();
  };

  const sndBtn = document.getElementById('act-sounds');
  if (sndBtn) sndBtn.onclick = window.__loSoloMore;
  const wGiftBtn = document.getElementById('w-gift');
  if (wGiftBtn) wGiftBtn.onclick = () => window.__openGiftDrawer('gifts');
  document.addEventListener('click',e=>{if(sheet.classList.contains('open')&&sheet.dataset.mode==='master-gifts'&&!sheet.contains(e.target)){sheet.classList.remove('open');e.preventDefault();e.stopPropagation();}},true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&sheet.classList.contains('open')&&sheet.dataset.mode==='master-gifts'){sheet.classList.remove('open');e.preventDefault();e.stopPropagation();}},true);
  const masterWatch=document.getElementById('tt-watch');
  if(masterWatch) new MutationObserver(()=>{if(!masterWatch.classList.contains('open')&&sheet.dataset.mode==='master-gifts') sheet.classList.remove('open');}).observe(masterWatch,{attributes:true,attributeFilter:['class']});
  const profRewards = document.getElementById('pr-rewards');
  if (profRewards) profRewards.onclick = () => window.__openGiftDrawer('recharge', me());
})();

/* Legacy fabricated badges, viewer lists and rankings removed; real APIs required. */


/* CRITICAL ROUTING — a single mobile OUTSIDE controller; existing desktop handlers are preserved. */
(function loMobileOutside(){
 if(!fyIsMobileAuth())return;
 const nav=document.getElementById('bottom-nav'),inbox=document.getElementById('tt-inbox-screen'),profile=document.getElementById('tt-profile-screen'),legacyFriends=document.getElementById('tt-friends-screen');
 if(!nav||!inbox||!profile||!legacyFriends)return;
 const oldFriends=nav.querySelector('[data-nav=friends]'),inboxIcon=nav.querySelector('[data-nav=inbox] svg');
 if(oldFriends){oldFriends.dataset.nav='shop';oldFriends.setAttribute('aria-label','SHOP');oldFriends.replaceChildren(fyEl('span',undefined,'lo-shop-glyph'),fyEl('span','SHOP'));}
 const shop=fyEl('section',undefined,'lo-mobile-shop');shop.id='lo-mobile-shop';shop.hidden=true;shop.append(fyEl('header','SHOP','in-top-title'),fyEl('p','SHOP catalogue unavailable.','lo-outside-empty'));document.body.append(shop);
 const friendsSVG='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 21"><circle cx="12" cy="7" r="4.5" fill="none" stroke="#FFFFFF" stroke-width="2"/><path d="M3 19c1-4.5 4.5-7 9-7s8 2.5 9 7" fill="none" stroke="#FFFFFF" stroke-width="2"/><circle cx="23" cy="8" r="3.5" fill="none" stroke="#FFFFFF" stroke-width="2"/><path d="M23.5 12.5c3 .4 5.5 2.6 6.5 6.5" fill="none" stroke="#FFFFFF" stroke-width="2"/></svg>';
 inbox.innerHTML='<header class="in-top"><div></div><div>Inbox</div><button type="button" id="in-new-chat" aria-label="New message"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button></header><div class="in-stories" id="in-stories" hidden></div><div class="in-list" id="in-list"></div><div id="tt-dm-thread"><header class="in-top"><button type="button" id="dm-back" aria-label="Back"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="m15 6-6 6 6 6"/></svg></button><div id="dm-peer"></div><div></div></header><div class="dm-msgs" id="dm-msgs"></div><form class="dm-bar" id="dm-form"><input id="dm-in" type="text" placeholder="Send a message..." aria-label="Message" maxlength="500" autocomplete="off"><button type="submit">Send</button></form><p id="dm-status" role="status"></p></div>';
 const list=inbox.querySelector('#in-list'),stories=inbox.querySelector('#in-stories'),thread=inbox.querySelector('#tt-dm-thread'),msgBox=inbox.querySelector('#dm-msgs'),msgInput=inbox.querySelector('#dm-in'),dmStatus=inbox.querySelector('#dm-status'),newChat=inbox.querySelector('#in-new-chat');
 let routeName='home',seq=0,peer=null,poll=null,users=[],messages=[],currentAccount=null,sending=false,threadRequest=0;
 const isFeed=()=>['home','friends','following'].includes(routeName);
 const get=async url=>{const res=await fetch(url,{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});const j=await res.json();if(!res.ok||j.ok===false){const ex=Error(j.error||'Unavailable');ex.status=res.status;throw ex;}return j};
 const validUser=u=>u?.id&&u.username&&!fyDemo(u.username);
 function avatar(u,large=false){const av=fyEl('span',undefined,large?'in-story-ring':'in-av');const src=fyMedia(u?.avatar);if(src){const img=fyEl('img');img.src=src;img.alt='';av.append(img);img.onerror=()=>{img.remove();av.textContent=String(u?.displayName||u?.username||'?').slice(0,1).toUpperCase()};}else av.textContent=String(u?.displayName||u?.username||'?').slice(0,1).toUpperCase();return av;}
 function clearThread(){threadRequest++;peer=null;if(poll){clearInterval(poll);poll=null;}thread.classList.remove('open');msgBox.replaceChildren();msgInput.value='';dmStatus.textContent='';}
 function allClosed(){clearThread();inbox.classList.remove('open');profile.classList.remove('open');legacyFriends.classList.remove('open');shop.hidden=true;closePanel();for(const v of feedEl.querySelectorAll('video'))v.pause();}
 function signinButton(){const b=fyEl('button','Sign in / Register','lo-in-auth');b.type='button';b.onclick=()=>fyAuthDrawer();return b}
 function row(title,subtitle,icon,action){const b=fyEl('button',undefined,'in-row');b.type='button';const av=fyEl('span',undefined,'in-av sys-blue');if(icon==='friends')av.innerHTML=friendsSVG;else if(inboxIcon)av.append(inboxIcon.cloneNode(true));const meta=fyEl('span',undefined,'in-meta');meta.append(fyEl('span',title,'in-name'),fyEl('span',subtitle,'in-sub'));b.append(av,meta);b.onclick=action;return b;}
 function userRow(u,last,action){const b=fyEl('button',undefined,'in-row');b.type='button';const meta=fyEl('span',undefined,'in-meta');meta.append(fyEl('span',String(u.displayName||u.username),'in-name'),fyEl('span',last||'@'+u.username,'in-sub'));b.append(avatar(u),meta);b.onclick=action;return b;}
 function renderInbox(){list.replaceChildren();stories.replaceChildren();stories.hidden=true;if(!currentAccount){fyInboxState(list,'guest','Sign in to see messages',()=>fyAuthDrawer());return;}list.dataset.inboxState='messages';list.setAttribute('aria-busy','false');
 const ids=new Set((currentAccount.followers||[]).map(fyName)),following=new Set((currentAccount.following||[]).map(fyName)),mutual=users.filter(u=>ids.has(fyName(u.username))&&following.has(fyName(u.username)));
 // Current backend has no Stories endpoint. These are actual mutual friends, never story/live badges.
 if(mutual.length){stories.hidden=false;stories.setAttribute('aria-label','Friends');for(const u of mutual){const b=fyEl('button',undefined,'in-story');b.type='button';b.append(avatar(u,true),fyEl('span',u.username));b.onclick=()=>openThread(u);stories.append(b)}}
 list.append(row('New followers',ids.size+' followers','friends',()=>fyDrawer('Followers',(body,d)=>{const followers=users.filter(u=>ids.has(fyName(u.username)));if(!followers.length)body.append(fyEl('p','No available follower profiles'));for(const u of followers)fyButton(body,'@'+u.username,()=>{d.close();openThread(u)})})));
 const ownPosts=fyAllPosts.filter(p=>p.username===currentAccount.username);
 list.append(row('Activities','Activity history unavailable','activity',()=>fyDrawer('Activities',b=>{b.append(fyEl('p','The activity event service is not connected.'));if(ownPosts.length)b.append(fyEl('p','Visible posts: '+ownPosts.length+' · Likes: '+ownPosts.reduce((n,p)=>n+(p.likes||0),0)+' · Comments: '+ownPosts.reduce((n,p)=>n+(p.commentsCount||0),0)));})));
 const parties=new Map();for(const m of messages){const other=m.from===currentAccount.id?m.to:m.to===currentAccount.id?m.from:null;if(!other)continue;const prior=parties.get(other);if(!prior||Number(m.ts)>Number(prior.ts))parties.set(other,m);}
 const rows=[...parties].sort((a,b)=>Number(b[1].ts)-Number(a[1].ts));
 const visibleRows=rows.filter(([id])=>users.some(x=>x.id===id));if(!visibleRows.length){list.dataset.inboxState='empty';list.append(fyEl('p','No messages','lo-outside-empty'));}
 for(const [id,m]of visibleRows){const u=users.find(x=>x.id===id);list.append(userRow(u,String(m.text||''),()=>openThread(u)));}
 }
 async function loadInbox(){const token=++seq;clearThread();fyInboxState(list,'loading','Loading messages...');stories.hidden=true;currentAccount=fySession;users=[];messages=[];if(!currentAccount){renderInbox();return;}
 try{const id=currentAccount.id,[u,m]=await Promise.all([get('/api/users'),get('/api/dm')]);if(routeName!=='inbox'||seq!==token||fySession?.id!==id)return;users=(u.users||[]).filter(x=>validUser(x)&&x.id!==id);messages=(m.messages||[]).filter(x=>x&&((x.from===id)||(x.to===id)));renderInbox();}catch(e){if(routeName==='inbox'&&seq===token){if(e.status===401){fyAcceptSession(null);currentAccount=null;users=[];messages=[];renderInbox();}else fyInboxState(list,'error','Messages temporarily unavailable',loadInbox);}}}
 async function renderThread(){if(!peer||routeName!=='inbox'||!fySession)return;const user=peer,account=fySession.id,threadToken=++threadRequest;try{const m=await get('/api/dm');if(threadToken!==threadRequest||peer?.id!==user.id||routeName!=='inbox'||fySession?.id!==account)return;const rows=(m.messages||[]).filter(x=>(x.from===account&&x.to===user.id)||(x.from===user.id&&x.to===account));const oldTop=msgBox.scrollTop,nearBottom=!msgBox.children.length||msgBox.scrollHeight-msgBox.clientHeight-oldTop<48;msgBox.replaceChildren();if(!rows.length)msgBox.append(fyEl('p','No messages yet','lo-outside-empty'));for(const item of rows){msgBox.append(fyEl('div',String(item.text||''),'dm-bubble'+(item.from===account?' mine':'')));}msgBox.scrollTop=nearBottom?msgBox.scrollHeight:oldTop;}catch(e){if(threadToken===threadRequest&&peer?.id===user.id){if(e.status===401){clearThread();fyAcceptSession(null);currentAccount=null;users=[];messages=[];renderInbox();}else dmStatus.textContent='Messages temporarily unavailable';}}}
 function openThread(u){if(!fySession){fyAuthDrawer();return;}if(routeName!=='inbox'||!validUser(u)||!users.some(x=>x.id===u.id))return;clearThread();peer=u;inbox.querySelector('#dm-peer').textContent='@'+u.username;thread.classList.add('open');renderThread();poll=setInterval(renderThread,4500);}
 inbox.querySelector('#dm-back').onclick=()=>{clearThread();loadInbox()};
 newChat.onclick=()=>{if(!fySession){fyAuthDrawer();return;}fyDrawer('New message',(body,d)=>{if(!users.length)body.append(fyEl('p','No available users'));for(const u of users)fyButton(body,'@'+u.username,()=>{d.close();openThread(u)});});};
 inbox.querySelector('#dm-form').onsubmit=async e=>{e.preventDefault();if(!peer||!fySession||sending||routeName!=='inbox')return;const text=msgInput.value.trim();if(!text)return;const target=peer.id,user=fySession.id;sending=true;dmStatus.textContent='Sending…';try{const response=await fetch('/api/dm',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({to:target,text})}),j=await response.json();if(!response.ok||!j.ok)throw Error(j.error||'Cannot send');if(peer?.id===target&&fySession?.id===user){msgInput.value='';dmStatus.textContent='';await renderThread();}}catch(e){if(peer?.id===target)dmStatus.textContent=e.message||'Cannot send';}finally{sending=false;}};
 function renderProfile(){const token=++seq;if(!fySession){profile.classList.remove('open');fyAuthDrawer();return;}
 const account=fySession,id=account.id;
 const av=profile.querySelector('#pr-av');const initial=String(account.displayName||account.username||account.id).slice(0,1).toUpperCase(),src=fyMedia(account.avatar);av.textContent=initial;if(src){const im=fyEl('img');im.alt='';im.onerror=()=>av.replaceChildren(document.createTextNode(initial));im.src=src;av.replaceChildren(im);}profile.querySelector('#pr-top-name').textContent=account.displayName||'Profile';profile.querySelector('#pr-handle').textContent='@'+account.username;profile.querySelector('#pr-following').textContent=String((account.following||[]).length);profile.querySelector('#pr-followers').textContent=String((account.followers||[]).length);profile.querySelector('#pr-bio').textContent=account.bio||'';
 profile.querySelector('#pr-menu-btn').onclick=()=>fyAuthDrawer();const edit=profile.querySelector('#pr-edit-btn');edit.disabled=true;edit.title='Profile editing is unavailable';const reward=profile.querySelector('#pr-rewards');reward.textContent='Wallet';reward.onclick=()=>fyDrawer('Wallet',(body,dialog)=>{const bal=fyEl('p','Checking wallet…'),diamonds=fyEl('p','Diamond balance unavailable');body.append(bal,diamonds);fyAuthRequest('me').then(j=>{if(dialog.open&&fySession?.id===id&&j.user?.id===id&&Number.isFinite(j.user.diamonds)&&j.user.diamonds>=0)diamonds.textContent=j.user.diamonds.toLocaleString('en-US')+' Diamonds';}).catch(()=>{});fyButton(body,'Recharge',()=>{dialog.close();window.__openGiftDrawer?.('recharge');});fetch('/api/wallet/recharge/options',{credentials:'same-origin',cache:'no-store'}).then(r=>r.ok?r.json():null).then(q=>{if(!dialog.open||fySession?.id!==id)return;bal.textContent=Number.isSafeInteger(q?.coins)?q.coins.toLocaleString('en-US')+' Coins':'Verified Coins balance unavailable';}).catch(()=>{if(dialog.open)bal.textContent='Verified Coins balance unavailable';});});const grid=profile.querySelector('#pr-grid');grid.replaceChildren(fyEl('p','Loading publications…','lo-outside-empty'));
 const share=profile.querySelector('#pr-share-btn');share.disabled=true;share.title='Public profile share link not connected';
 get('/api/feed?tab=for-you').then(d=>{if(routeName!=='profile'||seq!==token||fySession?.id!==id)return;if(!d.me||d.me.id!==id){fyAcceptSession(null);setRoute('home');return;}const mine=(d.posts||[]).filter(x=>x.username===account.username);profile.querySelector('#pr-likes').textContent=String(mine.reduce((n,x)=>n+Number(x.likes||0),0));const tabs=[...profile.querySelectorAll('.pr-ctab')];function show(i){if(routeName!=='profile')return;tabs.forEach((v,j)=>v.classList.toggle('active',i===j));grid.replaceChildren();const rows=i===0?mine:i===1?mine.filter(p=>p.audience==='private'):i===3?(d.posts||[]).filter(p=>p.liked):[];if(i===2){grid.append(fyEl('p','Reposts unavailable','lo-outside-empty'));return;}if(!rows.length){grid.append(fyEl('p','No publications','lo-outside-empty'));return;}for(const x of rows){const cell=fyEl('div',undefined,'pr-cell'),src=fyMedia(x.src);if(src){const media=fyEl(x.type==='photo'?'img':'video');media.src=src;media.muted=true;media.playsInline=true;media.preload='metadata';cell.append(media);}else cell.textContent=x.caption||'';grid.append(cell);}}tabs.forEach((v,i)=>{v.onclick=()=>show(i)});show(0);}).catch(()=>{if(routeName==='profile'&&seq===token)grid.replaceChildren(fyEl('p','Publications unavailable','lo-outside-empty'))});
 }
 const hashes={home:'#feed/for-you',friends:'#feed/friends',following:'#feed/following',inbox:'#inbox',profile:'#profile',shop:'#shop'};
 function setRoute(next,writeHistory=true){if(!hashes[next])return;if(document.querySelector('#tt-create.open,#tt-watch.open'))return;if(next==='profile'&&!fySession){fyAuthDrawer(false,()=>setRoute('profile',writeHistory));return;}
 ++seq;allClosed();routeName=next;document.body.dataset.loOutsideRoute=next;const active=isFeed()?'home':next;
 nav.querySelectorAll('[data-nav]').forEach(b=>{b.classList.toggle('active',b.dataset.nav===active);if(b.dataset.nav===active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
 if(writeHistory&&location.hash!==hashes[next])history.pushState({loOutside:next},'',hashes[next]);
 if(isFeed()){const tab=next==='home'?'for-you':next;document.querySelectorAll('#tabs .tab').forEach(t=>t.classList.toggle('active',t.dataset.tab===tab));loadFeed(tab);}
 else if(next==='inbox'){inbox.classList.add('open');loadInbox();}
 else if(next==='profile'){profile.classList.add('open');renderProfile();}
 else if(next==='shop'){shop.hidden=false;}
 }
 let resolveTimer=null,resolveAttempts=0;function resolveRoute(){const next=Object.keys(hashes).find(k=>hashes[k]===location.hash);if(!next||next===routeName)return;if(!fyAuthAvailable&&resolveAttempts<20){if(resolveTimer)clearTimeout(resolveTimer);resolveAttempts++;resolveTimer=setTimeout(resolveRoute,200);return;}resolveAttempts=0;setRoute(next,false);}
 document.addEventListener('click',e=>{const b=e.target.closest?.('#bottom-nav .nav-item[data-nav],#topbar #tabs .tab');if(!b)return;if(b.dataset.nav){e.preventDefault();e.stopImmediatePropagation();setRoute(b.dataset.nav);return;}const t=b.dataset.tab;if(['for-you','friends','following'].includes(t)){e.preventDefault();e.stopImmediatePropagation();setRoute(t==='for-you'?'home':t);}},true);
 window.addEventListener('popstate',resolveRoute);window.addEventListener('hashchange',resolveRoute);window.addEventListener('pageshow',()=>{resolveRoute();if(routeName==='inbox')loadInbox();if(routeName==='profile')renderProfile();});document.addEventListener('visibilitychange',()=>{if(document.hidden){if(poll){clearInterval(poll);poll=null;}}else if(routeName==='inbox'){if(peer){renderThread();poll=setInterval(renderThread,4500)}else loadInbox();}});
 window.__loRefreshOutsideRoute=()=>{if(routeName==='inbox')loadInbox();if(routeName==='profile')renderProfile();};window.__loAfterSignOut=()=>{currentAccount=null;users=[];messages=[];setRoute('home');};
 document.body.dataset.loOutsideRoute='home';if(location.hash&&Object.values(hashes).includes(location.hash)){setTimeout(resolveRoute,200);}
})();

if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',fyPhase2Return,{once:true});else queueMicrotask(fyPhase2Return);

/* liveOVER LIVE gift renderer — only committed room events. Original assets untouched. */
function createLiveGiftRenderer({activeRoom,activeRoot,onError=()=>{},onStats=()=>{}}){
 const PH_TOP=0,PH_HEIGHT=910-PH_TOP; // Measured across all 300 original alpha frames.
 const base='/gifts/master-160/', sprites={
  'master-002':{duration:3200,frames:[{opacity:0,transform:'translate(-75%,10%) scale(.82)'},{opacity:1,transform:'translate(-18%,0) scale(1)',offset:.28},{opacity:1,transform:'translate(18%,-2%) scale(1)',offset:.72},{opacity:0,transform:'translate(75%,-8%) scale(.9)'}]},
  'master-003':{duration:3200,frames:[{opacity:0,transform:'translate(-90%,30%) scale(.55)'},{opacity:1,transform:'translate(-10%,4%) scale(1)',offset:.33},{opacity:1,transform:'translate(16%,-9%) scale(1.02)',offset:.7},{opacity:0,transform:'translate(90%,-32%) scale(.63)'}]},
  'master-004':{duration:2800,frames:[{opacity:0,transform:'translateY(12%) scale(.45)'},{opacity:1,transform:'translateY(0) scale(1.08)',offset:.28},{opacity:1,transform:'translateY(-2%) scale(1)',offset:.78},{opacity:0,transform:'translateY(-8%) scale(.9)'}]}
 };
 const ids=new Set(['master-001',...Object.keys(sprites)]),seen=new Map(),queue=[];let current=null;
 const boundedError=msg=>{try{onError(msg)}catch{}};
 const valid=e=>e&&typeof e.id==='string'&&/^[a-f0-9]{64}$/i.test(e.id)&&ids.has(e.sku)&&typeof e.roomId==='string'&&e.roomId===activeRoom()?.id;
 const live=job=>!job.controller.signal.aborted&&activeRoom()?.id===job.event.roomId&&activeRoot()===job.root&&job.root.isConnected&&!document.hidden;
 function clean(job){if(!job)return;job.controller.abort();job.observer?.disconnect();window.removeEventListener('resize',job.layout);job.overlay?.remove();if(current===job)current=null;}
 function stop(){queue.length=0;clean(current);}
 function layout(job){if(!live(job)){stop();return false;}const r=job.root.getBoundingClientRect();const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none';let top=r.top,bottom=r.bottom;for(const e of job.root.querySelectorAll('.live-hdr,.sub-chips,.pk-bar-wrap'))if(visible(e))top=Math.max(top,e.getBoundingClientRect().bottom);for(const e of job.root.querySelectorAll('.chat-area,.live-footer,.solo-dock'))if(visible(e))bottom=Math.min(bottom,e.getBoundingClientRect().top);let h=Math.min(r.height*.45,bottom-top), w=Math.min(r.width*.9,h*(job.event.sku==='master-001'?512/PH_HEIGHT:1));if(!(h>0&&w>0)){stop();return false;}if(job.event.sku==='master-001')h=w*PH_HEIGHT/512;else{w=Math.min(w,220);h=w;}Object.assign(job.overlay.style,{left:(r.left+(r.width-w)/2)+'px',top:(bottom-h)+'px',width:w+'px',height:h+'px'});return true;}
 const delay=(ms,signal)=>new Promise((resolve,reject)=>{if(signal.aborted)return reject(Error('aborted'));const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve()},ms);function cancel(){clearTimeout(timer);reject(Error('aborted'));}signal.addEventListener('abort',cancel,{once:true});});
 const nextPaint=signal=>new Promise((resolve,reject)=>{if(signal.aborted)return reject(Error('aborted'));const rid=requestAnimationFrame(t=>{signal.removeEventListener('abort',cancel);resolve(t)});function cancel(){cancelAnimationFrame(rid);reject(Error('aborted'));}signal.addEventListener('abort',cancel,{once:true});});
 async function blobImage(blob,signal){if(signal.aborted)throw Error('aborted');if(typeof createImageBitmap==='function'){try{const image=await createImageBitmap(blob);if(signal.aborted){image.close();throw Error('aborted');}return {image,release:()=>image.close()};}catch(e){if(signal.aborted)throw e;}}const url=URL.createObjectURL(blob),image=new Image();try{await new Promise((resolve,reject)=>{function finish(err){signal.removeEventListener('abort',cancel);image.onload=image.onerror=null;err?reject(err):resolve();}function cancel(){image.src='';finish(Error('aborted'));}if(signal.aborted){cancel();return;}signal.addEventListener('abort',cancel,{once:true});image.onload=()=>finish();image.onerror=()=>finish(Error('Gift frame decode failed'));image.src=url;});return {image,release:()=>{image.src='';URL.revokeObjectURL(url);}};}catch(e){URL.revokeObjectURL(url);throw e;}}
 async function playPhoenix(job){const signal=job.controller.signal,canvas=document.createElement('canvas');canvas.width=512;canvas.height=PH_HEIGHT;Object.assign(canvas.style,{width:'100%',height:'100%',display:'block'});job.overlay.append(canvas);const ctx=canvas.getContext('2d');if(!ctx)throw Error('Gift canvas unavailable');const pending=new Map(),stats={sku:job.event.sku,frames:0,total:300,peakBuffered:0,elapsedMs:0},owned=new Set();let cursor=0;
  async function decode(i){const r=await fetch(base+'phoenix-frames/frame-'+String(i).padStart(3,'0')+'.webp',{credentials:'same-origin',signal});if(!r.ok||!/^image\/webp(?:;|$)/i.test(r.headers.get('Content-Type')||''))throw Error('PHOENIX frame unavailable');const f=await blobImage(await r.blob(),signal);if(signal.aborted||Number(f.image.width||f.image.naturalWidth)!==512||Number(f.image.height||f.image.naturalHeight)!==910){f.release();throw Error('Invalid PHOENIX frame');}owned.add(f);return f;}
  function fill(i){while(cursor<300&&cursor<i+12){const n=cursor++;const task=decode(n);task.catch(()=>{});pending.set(n,task);}stats.peakBuffered=Math.max(stats.peakBuffered,pending.size);}
  function release(f){if(owned.delete(f))f.release();}
  try{fill(0);await Promise.all([...pending.values()]);let start=null,last=null;for(let i=0;i<300;i++){if(!live(job))throw Error('aborted');const f=await pending.get(i);if(!f)throw Error('PHOENIX frame gap');if(!live(job))throw Error('aborted');pending.delete(i);fill(i+1);let at=await nextPaint(signal);if(start===null)start=at;const target=start+i*1000/30;while(at<target||last!==null&&at<=last)at=await nextPaint(signal);if(!live(job))throw Error('aborted');ctx.clearRect(0,0,512,PH_HEIGHT);ctx.drawImage(f.image,0,PH_TOP,512,PH_HEIGHT,0,0,512,PH_HEIGHT);release(f);stats.frames++;last=at;}let finish=await nextPaint(signal);while(finish<Math.max(start+10000,last+1000/30))finish=await nextPaint(signal);stats.elapsedMs=finish-start;try{onStats(stats)}catch{}}
  finally{for(const f of owned)f.release();owned.clear();for(const task of pending.values())task.then(f=>release(f),()=>{});pending.clear();canvas.remove();}
 }
 async function playSprite(job,id,fallback=false){const signal=job.controller.signal,img=new Image();img.alt='';Object.assign(img.style,{width:'100%',height:'100%',objectFit:'contain',display:'block'});const url=base+'assets/thumb-'+id+'.png';await new Promise((resolve,reject)=>{function finish(e){signal.removeEventListener('abort',cancel);img.onload=img.onerror=null;e?reject(e):resolve();}function cancel(){img.src='';finish(Error('aborted'));}if(signal.aborted){cancel();return;}signal.addEventListener('abort',cancel,{once:true});img.onload=()=>finish();img.onerror=()=>finish(Error('Gift sprite unavailable'));img.src=url;});if(!live(job))throw Error('aborted');job.overlay.append(img);const s=sprites[id]||{duration:2500,frames:[{opacity:0,transform:'scale(.8)'},{opacity:1,transform:'scale(1)',offset:.2},{opacity:1,offset:.8},{opacity:0}]};const a=img.animate?.(s.frames,{duration:s.duration,easing:'ease-in-out',fill:'both'});try{await delay(s.duration,signal);}finally{a?.cancel();img.remove();}try{onStats({sku:id,staticSource:true,animated:true,fallback,duration:s.duration})}catch{}}
 async function run(){if(current||document.hidden)return;let event;while(queue.length){const e=queue.shift();if(valid(e)){event=e;break;}}if(!event)return;const root=activeRoot();if(!root)return;const job={event,root,controller:new AbortController()};current=job;job.overlay=document.createElement('div');job.overlay.setAttribute('aria-hidden','true');job.overlay.dataset.liveoverGift=event.sku;Object.assign(job.overlay.style,{position:'fixed',pointerEvents:'none',zIndex:'100',overflow:'hidden',background:'transparent'});root.append(job.overlay);job.layout=()=>layout(job);window.addEventListener('resize',job.layout);job.observer=new MutationObserver(job.layout);job.observer.observe(root,{attributes:true,attributeFilter:['class']});if(root.parentElement)job.observer.observe(root.parentElement,{attributes:true,attributeFilter:['class'],childList:true});try{if(!layout(job))return;if(event.sku==='master-001'){try{await playPhoenix(job);}catch(e){if(live(job)){boundedError('PHOENIX sequence unavailable; original thumbnail fallback');await playSprite(job,event.sku,true);}else throw e;}}else await playSprite(job,event.sku);}catch(e){if(live(job))boundedError('Gift animation unavailable: '+event.sku);}finally{clean(job);if(queue.length)queueMicrotask(run);}}
 function enqueue(event){if(!valid(event)||document.hidden)return false;const t=Date.now();for(const [id,at]of seen)if(t-at>300000)seen.delete(id);if(seen.has(event.id))return false;seen.set(event.id,t);if(queue.length>=40){boundedError('Gift animation queue at capacity; receipt retained');return false;}queue.push({...event});void run();return true;}
 window.addEventListener('pagehide',stop);document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});return {enqueue,stop};
}


/* liveOVER existing PWA bootstrap: external under production script-src self */
(() => {
  if (!('serviceWorker' in navigator)) return;
  const bar = document.getElementById('liveover-update-bar');
  const reloadBtn = document.getElementById('liveover-reload-btn');
  const dismissBtn = document.getElementById('liveover-dismiss-btn');
  let waitingWorker = null;
  let refreshing = false;

  const showBar = (worker) => {
    waitingWorker = worker || waitingWorker;
    if (bar) bar.classList.add('show');
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  reloadBtn && reloadBtn.addEventListener('click', () => {
    if (waitingWorker) {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  });

  dismissBtn && dismissBtn.addEventListener('click', () => {
    bar && bar.classList.remove('show');
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js?v=51', { updateViaCache: 'none' }).then((reg) => {
      if (reg.waiting) showBar(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            showBar(nw);
          }
        });
      });
      reg.update().catch(() => {});
    }).catch(() => {});
  });
})();
